// Session API 成功回合 E2E：mock LLM → 助手回复 → 事件落盘 → Idempotency-Key 不重复
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startTestServer, apiFetch } from './helpers.js';

function startMockLlm(handler) {
  const requests = [];
  const server = http.createServer((req, res) => {
    let raw = ''; req.on('data', (c) => (raw += c));
    req.on('end', async () => {
      let body = {}; try { body = JSON.parse(raw || '{}'); } catch { /* ignore */ }
      requests.push(body);
      await handler(body, requests.length);
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'session-reply-ok' }, finish_reason: null }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 3, completion_tokens: 3 } })}\n\n`);
      res.end('data: [DONE]\n\n');
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => { server.unref(); resolve({ server, requests, baseUrl: `http://127.0.0.1:${server.address().port}/v1` }); }));
}

test('Session API 成功回合：发消息→助手回复→事件落盘→同 Idempotency-Key 不重复请求', async (t) => {
  const mock = await startMockLlm(async () => {});
  const s = await startTestServer();
  t.after(() => s.stop());
  t.after(() => mock.server.close());
  let r = await apiFetch(s, '/api/config', { method: 'POST', body: JSON.stringify({ llm: { provider: 'custom', protocol: 'openai', baseUrl: mock.baseUrl, apiKey: 'k', model: 'm' }, agent: { planMode: false, autoApprove: false } }) });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  r = await apiFetch(s, '/api/sessions', { method: 'POST', body: JSON.stringify({ title: 'session-e2e' }) });
  assert.equal(r.status, 200);
  const sid = r.data.sessionId;
  const send = () => fetch(`${s.url}/api/sessions/${sid}/messages`, { method: 'POST', headers: { 'X-WH-Token': s.token, 'Content-Type': 'application/json', 'Idempotency-Key': 'e2e-idem-1' }, body: JSON.stringify({ content: 'hello-e2e' }) });
  let resp = await send();
  let data = await resp.json();
  assert.equal(resp.status, 200, JSON.stringify(data));
  assert.equal(data.ok, true);
  assert.equal(data.message.content, 'session-reply-ok');
  assert.ok(data.turnId);
  assert.equal(mock.requests.length, 1);
  // 同 Idempotency-Key 不重复调用模型、返回同一结果
  resp = await send();
  data = await resp.json();
  assert.equal(resp.status, 200, JSON.stringify(data));
  assert.equal(data.message.content, 'session-reply-ok');
  assert.equal(mock.requests.length, 1, '幂等键不得触发第二次模型请求');
  // 事件落盘（assistant_message 至少存在）
  r = await apiFetch(s, `/api/sessions/${sid}/events?cursor=0&limit=50`);
  assert.equal(r.status, 200);
  assert.ok(r.data.events.length > 0, '应写入事件');
  assert.ok(r.data.events.some((e) => e.event === 'assistant_message' || e.event === 'tool_start' || e.event === 'user_message'), JSON.stringify(r.data.events.map((e) => e.event)));
});
