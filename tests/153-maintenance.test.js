// 维护模式：写请求拒绝，读仍可用，root/local 可开关
import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, apiFetch } from './helpers.js';
test('维护模式阻止写、允许读', async (t) => {
  const s = await startTestServer(); t.after(() => s.stop());
  let r = await apiFetch(s, '/api/maintenance', { method:'POST', body:JSON.stringify({ on:true, reason:'test' }) });
  assert.equal(r.status,200,JSON.stringify(r.data));
  r = await apiFetch(s, '/api/sessions', { method:'POST', body:JSON.stringify({ title:'blocked' }) });
  assert.equal(r.status,503);
  assert.equal((await apiFetch(s, '/api/health')).status,200);
  r = await apiFetch(s, '/api/maintenance', { method:'POST', body:JSON.stringify({ on:false }) });
  assert.equal(r.status,200);
  r = await apiFetch(s, '/api/sessions', { method:'POST', body:JSON.stringify({ title:'allowed' }) });
  assert.equal(r.status,200,JSON.stringify(r.data));
});
