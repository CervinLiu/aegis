// Phase 2：每代理预算/权限元数据（maxTurns 执行门禁；角色只读/读写标注）
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { useIsolatedEnv } from './helpers.js';

const iso = useIsolatedEnv('wh-agent-budget-');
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
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: out.content || 'ok' }, finish_reason: null }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 2, completion_tokens: 2 } })}\n\n`);
      res.end('data: [DONE]\n\n');
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => { server.unref(); resolve({ server, requests, baseUrl: `http://127.0.0.1:${server.address().port}/v1` }); }));
}

test('子代理预算/权限：maxTurns 门禁阻止第二次模型调用；角色 metadata 标注只读/读写', async () => {
  const mock = await startMockLlm(async () => ({ content: 'first-ok' }));
  const { saveConfig } = await import('../server/config.js');
  const store = await import('../server/store.js');
  const agents = await import('../server/p0/agents.js');
  await saveConfig({ llm: { provider: 'custom', protocol: 'openai', baseUrl: mock.baseUrl, apiKey: 'k', model: 'm' }, agent: { planMode: false, autoApprove: false } });
  const parent = await store.createConversation({ title: 'budget-parent' });
  const a = await agents.spawnAgent({ name: 'budget', prompt: 'hello', role: 'general', parentConversationId: parent.id, wait: true, budget: { maxTurns: 1 } });
  assert.equal(a.budget.maxTurns, 1);
  assert.deepEqual(a.permissions, ['read_write']);
  assert.equal(a.turns, 1);
  assert.equal(a.status, 'idle');
  const before = mock.requests.length;
  await agents.sendAgentMessage({ agent: a.id, message: 'second' });
  await agents.waitAgent({ agent: a.id, timeoutMs: 5000 });
  const after = await agents.getAgent(a.id);
  assert.equal(after.turns, 1, '预算耗尽后 turns 不应增加');
  assert.equal(after.status, 'failed');
  assert.match(after.lastError, /预算/);
  assert.equal(mock.requests.length, before, '预算耗尽后不得发起模型请求');
  // 角色权限标注（实际 readOnly 仍由 runAgentTurn 执行）
  const b = await agents.spawnAgent({ name: 'reader', prompt: '', role: 'research', parentConversationId: parent.id, idle: true });
  assert.deepEqual(b.permissions, ['read_only']);
  mock.server.close();
});
