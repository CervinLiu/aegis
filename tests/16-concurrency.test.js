// B1-10：busy 锁不泄漏、队列原子交接（无并发窗口）、排队执行串行、取消生效
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startTestServer, apiFetch, jsonFetch, sleep } from './helpers.js';

function startMockLlm() {
  const calls = [];
  let active = 0;
  let maxActive = 0;
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', async () => {
      let body = {};
      try {
        body = JSON.parse(raw || '{}');
      } catch {
        /* ignore */
      }
      const text = body.messages?.find((m) => m.role === 'user')?.content || '';
      const idx = calls.length + 1;
      const entry = { idx, text: String(text), started: Date.now(), ended: 0 };
      calls.push(entry);
      active += 1;
      maxActive = Math.max(maxActive, active);
      const delay = idx === 1 ? 900 : 80;
      await sleep(delay);
      entry.ended = Date.now();
      active -= 1;
      if (res.writableEnded || res.destroyed) return;
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache' });
      const payload = `用户消息${idx}收到`;
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: payload }, finish_reason: null }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } })}\n\n`);
      res.write('data: [DONE]\n\n');
      res.end();
    });
  });
  return { server, calls, getMaxActive: () => maxActive };
}

async function readSse(resp) {
  const text = await resp.text();
  return text;
}

test('busy 锁：计划校验失败后会话不被锁死；队列消息串行执行且不并发', async (t) => {
  const mock = startMockLlm();
  await new Promise((r) => mock.server.listen(0, '127.0.0.1', r));
  mock.server.unref();
  t.after(() => mock.server.close());
  const mockBase = `http://127.0.0.1:${mock.server.address().port}/v1`;
  const s = await startTestServer();
  t.after(() => s.stop());

  // 配置 mock LLM，关闭 planMode（避免规划调用）
  const cfg = await apiFetch(s, '/api/config', {
    method: 'POST',
    body: JSON.stringify({
      llm: { provider: 'custom', protocol: 'openai', baseUrl: mockBase, apiKey: 'mock-key', model: 'mock-model' },
      agent: { planMode: false, autoApprove: false },
    }),
  });
  assert.equal(cfg.status, 200);

  const convRes = await apiFetch(s, '/api/conversations', { method: 'POST', body: JSON.stringify({ title: 'concurrency' }) });
  const convId = convRes.data.conversation.id;

  // 1) 计划校验失败：必须返回 400 且 busy 锁被释放
  const bad = await apiFetch(s, '/api/chat', {
    method: 'POST',
    body: JSON.stringify({ conversationId: convId, approvalPlanId: 'plan_not_exists' }),
  });
  assert.equal(bad.status, 400);
  const busyAfterBad = await apiFetch(s, `/api/conversations/${convId}/busy`);
  assert.equal(busyAfterBad.data.busy, false, '校验失败后 busy 锁应释放');

  // 2) 第一条消息执行中（900ms），立刻发第二条 → 进入队列
  const p1 = fetch(`${s.url}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-WH-Token': s.token },
    body: JSON.stringify({ conversationId: convId, message: '第一问' }),
  }).then(async (r) => ({ status: r.status, text: await r.text() }));

  await sleep(150);
  const q = await apiFetch(s, '/api/chat', {
    method: 'POST',
    body: JSON.stringify({ conversationId: convId, message: '第二问' }),
  });
  assert.equal(q.status, 202);
  assert.equal(q.data.queued, true);
  assert.equal(q.data.position, 1);

  const r1 = await p1;
  assert.equal(r1.status, 200);
  assert.match(r1.text, /第一问|用户消息1/);

  // 等待排队任务完成
  const deadline = Date.now() + 8000;
  let conv = null;
  while (Date.now() < deadline) {
    const c = await apiFetch(s, `/api/conversations/${convId}`);
    const msgs = c.data.messages || [];
    if (msgs.filter((m) => m.role === 'assistant' && String(m.content || '').trim()).length >= 2) {
      conv = c.data;
      break;
    }
    await sleep(150);
  }
  assert.ok(conv, '第二条消息应被自动执行完成');
  const busy = await apiFetch(s, `/api/conversations/${convId}/busy`);
  assert.equal(busy.data.busy, false, '队列执行完应释放锁');
  assert.equal(busy.data.queue.length, 0);

  // mock 收到两次请求，且串行执行（第二条开始时间不早于第一条结束时间）
  assert.equal(mock.calls.length, 2);
  assert.ok(mock.calls[1].started >= mock.calls[0].ended - 5, '两条消息应串行执行，不能并发');
  assert.equal(mock.getMaxActive(), 1, '同一会话最多一个执行流');

  // 会话消息顺序：第一问 → 第一答 → 第二问 → 第二答
  const all = (conv.messages || []).map((m) => `${m.role}:${String(m.content || '')}`).join('\n');
  assert.match(all, /user:第一问[\s\S]*assistant:.*用户消息1收到[\s\S]*user:第二问[\s\S]*assistant:.*用户消息2收到/);
});

test('取消：正在执行的轮次可被取消并释放锁，排队消息一并清空', async (t) => {
  const mock = startMockLlm();
  await new Promise((r) => mock.server.listen(0, '127.0.0.1', r));
  mock.server.unref();
  t.after(() => mock.server.close());
  const mockBase = `http://127.0.0.1:${mock.server.address().port}/v1`;
  const s = await startTestServer();
  t.after(() => s.stop());
  await apiFetch(s, '/api/config', {
    method: 'POST',
    body: JSON.stringify({
      llm: { provider: 'custom', protocol: 'openai', baseUrl: mockBase, apiKey: 'mock-key', model: 'mock-model' },
      agent: { planMode: false, autoApprove: false },
    }),
  });
  const convRes = await apiFetch(s, '/api/conversations', { method: 'POST', body: JSON.stringify({ title: 'cancel' }) });
  const convId = convRes.data.conversation.id;

  const p = fetch(`${s.url}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-WH-Token': s.token },
    body: JSON.stringify({ conversationId: convId, message: '长任务' }),
  }).then(async (r) => ({ status: r.status, text: await r.text() }));

  await sleep(120);
  const q = await apiFetch(s, '/api/chat', {
    method: 'POST',
    body: JSON.stringify({ conversationId: convId, message: '排队消息' }),
  });
  assert.equal(q.status, 202);

  const cancel = await apiFetch(s, `/api/conversations/${convId}/cancel`, { method: 'POST', body: '{}' });
  assert.equal(cancel.status, 200);
  assert.equal(cancel.data.cancelled, true);

  const r = await p;
  assert.equal(r.status, 200);

  // 等待锁释放（取消后应很快恢复）
  const deadline = Date.now() + 3000;
  let busy = true;
  while (Date.now() < deadline) {
    const b = await apiFetch(s, `/api/conversations/${convId}/busy`);
    busy = b.data.busy;
    if (!busy) break;
    await sleep(80);
  }
  assert.equal(busy, false, '取消后 busy 锁应释放');
  // 排队消息已被清空，不会再触发第二请求
  await sleep(300);
  assert.ok(mock.calls.length <= 1, `取消后不应再执行排队消息，实际调用 ${mock.calls.length} 次`);
});
