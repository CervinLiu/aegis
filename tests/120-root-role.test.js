// 独立 root 应急身份：root token 可 L4；远程 admin token 不可 L4；本机 admin 仍可
import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, apiFetch } from './helpers.js';
test('root 应急身份层：root token 可 L4，普通 admin token 被 L4 拒绝', async (t) => {
  const s = await startTestServer();
  t.after(() => s.stop());
  let r = await apiFetch(s, '/api/access-tokens', { method: 'POST', body: JSON.stringify({ name: 'root-1', role: 'root' }) });
  assert.equal(r.status, 200, JSON.stringify(r.data)); const rootTok = r.data.token;
  r = await apiFetch(s, '/api/access-tokens', { method: 'POST', body: JSON.stringify({ name: 'admin-1', role: 'admin' }) });
  assert.equal(r.status, 200); const adminTok = r.data.token;
  // root 可 L4 challenge
  r = await apiFetch({ ...s, token: rootTok }, '/api/l4/lockdown/challenge', { method: 'POST', body: '{}' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.match(r.data.phrase, /^LOCKDOWN-/);
  // 普通远程 admin token 不可 L4（只允许本机或 root）
  r = await apiFetch({ ...s, token: adminTok }, '/api/l4/lockdown/challenge', { method: 'POST', body: '{}' });
  assert.equal(r.status, 403);
  // root 不是 admin：/api/access-tokens 仍只认 admin
  r = await apiFetch({ ...s, token: rootTok }, '/api/access-tokens');
  assert.equal(r.status, 403);
});
