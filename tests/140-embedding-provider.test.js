// 可选外部 embedding provider：OpenAI-compatible /embeddings + 本地 mock；未配置返回错误
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { useIsolatedEnv } from './helpers.js';
const iso = useIsolatedEnv('wh-embprov-'); process.on('exit', () => iso.cleanup());
test('provider embedding：配置后检索命中；未配置错误', async () => {
  process.env.WH_ALLOW_PRIVATE_FETCH = '1';
  const seen = [];
  const mock = http.createServer((req, res) => { let raw=''; req.on('data',(c)=>raw+=c); req.on('end',()=>{ const b=JSON.parse(raw||'{}'); seen.push(b); const texts=b.input||[]; res.writeHead(200,{'Content-Type':'application/json'}); res.end(JSON.stringify({ data: texts.map((t,i)=>({ index:i, embedding: /模板|规范/.test(t)?[1,0,0]:[0,1,0] })) })); }); });
  await new Promise((r)=>mock.listen(0,'127.0.0.1',r)); mock.unref();
  const { saveConfig } = await import('../server/config.js'); const store = await import('../server/store.js'); const traj = await import('../server/p0/trajectory.js'); const { executeTool } = await import('../server/tools/index.js');
  const conv = await store.createConversation({ title:'provider' });
  traj.recordEvent(conv.id, 'user_message', { content: '使用蓝色模板生成报告' });
  traj.recordEvent(conv.id, 'user_message', { content: '今天天气不错' });
  let r = await executeTool('context_search', { query: '规范', conversationId: conv.id, mode: 'provider' });
  assert.equal(r.data.mode, 'provider'); assert.match(String(r.data.error || ''), /未配置/);
  await saveConfig({ embedding: { baseUrl: `http://127.0.0.1:${mock.address().port}`, model: 'mock-emb', apiKey: '' } });
  r = await executeTool('context_search', { query: '规范', conversationId: conv.id, mode: 'provider' });
  assert.equal(r.ok, true, r.result);
  assert.equal(r.data.mode, 'provider');
  assert.ok(r.data.hits.some((h) => /蓝色模板/.test(h.snippet)), JSON.stringify(r.data));
  assert.ok(seen.length >= 1);
  mock.close();
});
