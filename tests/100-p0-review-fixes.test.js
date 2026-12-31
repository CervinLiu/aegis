// rc.3 审阅 P0-02/04/05/06 回归：主循环 tokenizer、会话写锁、summary.md 一致、浏览器/平台提示
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { useIsolatedEnv, startTestServer, apiFetch } from './helpers.js';

const iso = useIsolatedEnv('wh-p0-review-');
process.on('exit', () => iso.cleanup());

function startMockLlm(handler) {
  const requests = [];
  const server = http.createServer((req, res) => {
    let raw = ''; req.on('data', (c) => (raw += c));
    req.on('end', async () => {
      let body = {}; try { body = JSON.parse(raw || '{}'); } catch { /* ignore */ }
      requests.push(body);
      const out = await handler(body, requests.length);
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: out?.content || 'ok' }, finish_reason: null }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 2, completion_tokens: 2 } })}\n\n`);
      res.end('data: [DONE]\n\n');
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => { server.unref(); resolve({ server, requests, baseUrl: `http://127.0.0.1:${server.address().port}/v1` }); }));
}

test('P0-02：主循环调用 ContextEngine/tokenizer，goal 保留且消息 token 在预算内', async () => {
  const mock = await startMockLlm(async () => ({ content: 'token-budget-ok' }));
  const { saveConfig } = await import('../server/config.js');
  const store = await import('../server/store.js');
  const { runAgentTurn } = await import('../server/agent.js');
  const { countTokens } = await import('gpt-tokenizer');
  await saveConfig({ llm: { provider: 'custom', protocol: 'openai', baseUrl: mock.baseUrl, apiKey: 'k', model: 'm', contextWindow: 3000, maxTokens: 500 }, agent: { planMode: false, autoApprove: false } });
  const conv = await store.createConversation({ title: 'p0-02-tokenizer' });
  conv.summary = 'pre-existing-summary'; conv.summaryAt = Date.now();
  conv.goal = { text: 'KEEP-GOAL-TEXT', criteria: ['KEEP-CRITERION'], status: 'active', createdAt: Date.now(), updatedAt: Date.now() };
  const old = [];
  for (let i = 0; i < 80; i += 1) old.push({ role: i % 2 ? 'assistant' : 'user', content: `old-${i}-` + 'x'.repeat(180) });
  conv.llm = [...old, { role: 'user', content: 'what is the goal?' }];
  conv.messages = old.map((m) => ({ id: `m${Math.random()}`, role: m.role, content: m.content, at: Date.now() }));
  await store.saveConversation(conv);
  const msg = await runAgentTurn({ conversation: conv, content: 'what is the goal?', attachments: [], emit: () => {} });
  assert.match(String(msg.content || ''), /token-budget-ok/);
  const req = mock.requests[0];
  assert.ok(req, '应调用模型');
  const tokens = countTokens(JSON.stringify(req.messages || []));
  assert.ok(tokens <= 2000, `主循环消息 token=${tokens} 超过预算`);
  const sys = String((req.messages || []).find((m) => m.role === 'system')?.content || '');
  assert.match(sys, /KEEP-GOAL-TEXT/);
  assert.match(sys, /KEEP-CRITERION/);
  assert.ok(old.length > (req.messages || []).length, '较早消息应被裁剪');
  mock.server.close();
});

test('P0-04：agent turn 与 goal API 并发，goal 不被旧会话覆盖', async (t) => {
  const mock = await startMockLlm(async () => { await new Promise((r) => setTimeout(r, 700)); return { content: 'turn-done' }; });
  const s = await startTestServer();
  t.after(() => s.stop());
  t.after(() => mock.server.close());
  let r = await apiFetch(s, '/api/config', { method: 'POST', body: JSON.stringify({ llm: { provider: 'custom', protocol: 'openai', baseUrl: mock.baseUrl, apiKey: 'k', model: 'm' }, agent: { planMode: false, autoApprove: false } }) });
  assert.equal(r.status, 200);
  r = await apiFetch(s, '/api/sessions', { method: 'POST', body: JSON.stringify({ title: 'p0-04-lock' }) });
  const sid = r.data.sessionId;
  const turn = fetch(`${s.url}/api/sessions/${sid}/messages`, { method: 'POST', headers: { 'X-WH-Token': s.token, 'Content-Type': 'application/json' }, body: JSON.stringify({ content: 'run-turn' }) }).then((x) => x.json());
  await new Promise((resolve) => setTimeout(resolve, 200));
  const goal = apiFetch(s, `/api/conversations/${sid}/goal`, { method: 'POST', body: JSON.stringify({ text: 'GOAL-DURING-TURN', criteria: ['c1'] }) });
  const [msg, gr] = await Promise.all([turn, goal]);
  assert.equal(msg.ok, true, JSON.stringify(msg));
  assert.equal(gr.status, 200, JSON.stringify(gr.data));
  const final = await apiFetch(s, `/api/conversations/${sid}`);
  assert.equal(final.data.goal?.text, 'GOAL-DURING-TURN', '并发 goal 更新不应被 agent turn 旧对象覆盖');
});

test('P0-05：自动摘要同时写 summary.md，GET summary 与 conversation.summary 一致', async () => {
  const server = http.createServer((req, res) => {
    let raw = ''; req.on('data', (c) => (raw += c));
    req.on('end', () => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content: '## 目标\n测试摘要\n## 已完成\n- x\n## 关键结论\n- y\n## 待办\n无' } }], usage: { prompt_tokens: 2, completion_tokens: 2 } }));
    });
  });
  const mock = await new Promise((resolve) => server.listen(0, '127.0.0.1', () => { server.unref(); resolve({ server, baseUrl: `http://127.0.0.1:${server.address().port}/v1` }); }));
  const { saveConfig } = await import('../server/config.js');
  const store = await import('../server/store.js');
  const { maybeAutoCompress } = await import('../server/agent.js');
  const { readSummary } = await import('../server/p0/trajectory.js');
  const { loadConfig } = await import('../server/config.js');
  await saveConfig({ llm: { provider: 'custom', protocol: 'openai', baseUrl: mock.baseUrl, apiKey: 'k', model: 'm' }, agent: { planMode: false, autoApprove: false, contextCompressChars: 10, contextCompressTokens: 10 } });
  const conv = await store.createConversation({ title: 'p0-05-summary' });
  conv.messages = [{ id: 'm1', role: 'user', content: 'x'.repeat(500), at: Date.now() }, { id: 'm2', role: 'assistant', content: 'y'.repeat(500), at: Date.now() }];
  await store.saveConversation(conv);
  await maybeAutoCompress(conv, loadConfig());
  assert.ok(conv.summary && conv.summary.includes('测试摘要'));
  const file = await readSummary(conv.id);
  assert.equal(file, conv.summary, 'summary.md 应等于自动摘要');
  server.close();
});

test('P0-06：Linux 浏览器可被探测；系统提示不再硬编码 Windows', async () => {
  const edge = await import('../server/edge.js');
  const { buildSystemPrompt } = await import('../server/agent.js');
  const prompt = buildSystemPrompt('');
  if (process.platform !== 'win32') assert.ok(!/运行环境：Windows 电脑/.test(prompt), '非 Windows 平台提示不能硬编码 Windows');
  const found = edge.findBrowserExecutable();
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || process.env.DOC_AGENT_BROWSER_PATH) {
    assert.ok(found, '显式浏览器路径应被探测');
  }
});
