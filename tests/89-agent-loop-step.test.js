// Phase 2 内核增量：AgentLoop step 级 checkpoint + 取消传播（不叫彻底重写）
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { useIsolatedEnv } from './helpers.js';

const iso = useIsolatedEnv('wh-loop-step-');
process.on('exit', () => iso.cleanup());

function startMockLlm(handler) {
  const requests = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', async () => {
      let body = {};
      try { body = JSON.parse(raw || '{}'); } catch { /* ignore */ }
      requests.push(body);
      const out = await handler(body, requests.length);
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      if (out.toolCalls) {
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { tool_calls: out.toolCalls.map((c, i) => ({ index: i, id: c.id || `call_${i}`, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args || {}) } })) }, finish_reason: null }] })}\n\n`);
        res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] })}\n\n`);
      } else {
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: out.content || '' }, finish_reason: null }] })}\n\n`);
        res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 4, completion_tokens: 4 } })}\n\n`);
      }
      res.end('data: [DONE]\n\n');
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => { server.unref(); resolve({ server, requests, baseUrl: `http://127.0.0.1:${server.address().port}/v1` }); }));
}

test('AgentLoop step 级落盘与取消：工具结束后 checkpoint 可见 lastTool；取消后不再调用下一轮模型', async () => {
  const mock = await startMockLlm(async (body, n) => {
    if (n === 1) return { toolCalls: [{ id: 'c1', name: 'write_text_file', args: { path: 'workspace/step-check.md', content: 'step-check' } }] };
    // 如果取消传播正确，第二轮不应到达；睡一下让测试读到 step checkpoint
    await new Promise((r) => setTimeout(r, 2000));
    return { content: '不应到达' };
  });
  const { saveConfig } = await import('../server/config.js');
  const store = await import('../server/store.js');
  const { runAgentTurn } = await import('../server/agent.js');
  const { readCheckpoint } = await import('../server/p0/checkpoint.js');
  await saveConfig({ llm: { provider: 'custom', protocol: 'openai', baseUrl: mock.baseUrl, apiKey: 'k', model: 'm' }, agent: { planMode: false, autoApprove: true } });
  const conv = await store.createConversation({ title: 'step-cancel' });
  const ac = new AbortController();
  let sawToolEnd = false;
  const p = runAgentTurn({
    conversation: conv, content: '写 step-check.md', attachments: [], signal: ac.signal,
    emit: (event, data) => { if (event === 'tool_end' && data?.name === 'write_text_file') { sawToolEnd = true; ac.abort(new Error('test-cancel')); } },
  });
  await assert.rejects(p, /取消|已取消/);
  assert.equal(sawToolEnd, true);
  assert.equal(mock.requests.length, 1, '取消后不得发起下一轮模型请求');
  const cp = await readCheckpoint(conv.id);
  assert.ok(cp, '取消后应保留 checkpoint');
  assert.equal(cp.lastTool, 'write_text_file');
  assert.equal(cp.status, 'cancelled');
  assert.ok(fs.existsSync(path.join(iso.workspaceRoot, 'sessions', conv.id, 'step-check.md')) || fs.existsSync(path.join(iso.dataDir, 'workspace', 'sessions', conv.id, 'step-check.md')), '会话工具产物应在 sessions/<id>/ 下');
  mock.server.close();
});
