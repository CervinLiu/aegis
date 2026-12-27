// v0.9.9+ 模型自动降级：主模型失败且未输出 delta 时按 fallbackApiIds 重试
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { useIsolatedEnv } from './helpers.js';

const iso = useIsolatedEnv('wh-fallback-');
process.on('exit', () => iso.cleanup());

function sseServer(handler) {
  return http.createServer((req, res) => {
    let raw = ''; req.on('data', (c) => (raw += c));
    req.on('end', () => handler(req, res, raw));
  });
}

test('模型自动降级：主端点 401 → fallback 端点成功，记录 modelFallback', async () => {
  const primary = sseServer((req, res) => { res.writeHead(401, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: { message: 'bad key primary' } })); });
  const backup = sseServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'fallback-ok' }, finish_reason: null }] })}\n\n`);
    res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 5, completion_tokens: 2 } })}\n\n`);
    res.end('data: [DONE]\n\n');
  });
  await new Promise((r) => primary.listen(0, '127.0.0.1', r));
  await new Promise((r) => backup.listen(0, '127.0.0.1', r));
  primary.unref(); backup.unref();
  const { saveConfig } = await import('../server/config.js');
  await saveConfig({
    llm: { provider: 'custom', protocol: 'openai', baseUrl: `http://127.0.0.1:${primary.address().port}/v1`, apiKey: 'bad', model: 'primary-model' },
    apis: [{ id: 'backup', provider: 'custom', protocol: 'openai', baseUrl: `http://127.0.0.1:${backup.address().port}/v1`, apiKey: 'good', model: 'backup-model' }],
    agent: { planMode: false, autoApprove: false, autoMemoryCandidates: false, fallbackApiIds: ['backup'] },
  });
  const store = await import('../server/store.js');
  const { runAgentTurn } = await import('../server/agent.js');
  const conv = await store.createConversation({ title: 'fallback-test' });
  const events = [];
  const msg = await runAgentTurn({ conversation: conv, content: '你好', attachments: [], emit: (e, d) => events.push({ e, d }) });
  assert.match(String(msg.content), /fallback-ok/);
  assert.ok(events.some((x) => x.e === 'model_fallback' && x.d.apiId === 'backup'), JSON.stringify(events.filter((x) => x.e === 'model_fallback')));
  assert.equal(conv.stats.modelFallback, 1);
  primary.close(); backup.close();
});
