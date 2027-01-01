// Embedding provider 配置 UI：字段存在；保存后 config.embedding 生效（无 key 不泄露）
import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, apiFetch } from './helpers.js';
test('embedding 配置 UI/API', async (t) => {
  const s = await startTestServer(); t.after(() => s.stop());
  const html = await (await fetch(s.url + '/')).text();
  assert.match(html, /embeddingBaseUrl/); assert.match(html, /embeddingModel/); assert.match(html, /embeddingApiKey/);
  let r = await apiFetch(s, '/api/config', { method:'POST', body:JSON.stringify({ embedding:{ baseUrl:'https://emb.example/v1', model:'e1', apiKey:'secret-key' } }) });
  assert.equal(r.status,200,JSON.stringify(r.data));
  r = await apiFetch(s, '/api/config');
  assert.equal(r.data.embedding.baseUrl,'https://emb.example/v1'); assert.equal(r.data.embedding.hasApiKey,true); assert.ok(!JSON.stringify(r.data).includes('secret-key'),'公共配置不得泄露 key');
});
