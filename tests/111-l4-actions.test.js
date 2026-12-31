// L4 其他动作：rotate-root-token / revoke-all-access / disable-remote；动作绑定挑战
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startTestServer, apiFetch } from './helpers.js';
test('L4 动作：disable-remote、rotate-root-token、challenge 动作不匹配', async (t) => {
  const s = await startTestServer({ AEGIS_SAFE_MODE: '0' });
  t.after(() => s.stop());
  let r = await apiFetch(s, '/api/remote/enable', { method: 'POST', body: JSON.stringify({ host: '0.0.0.0' }) });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  // challenge 绑定动作：用 disable-remote 的挑战不能执行 rotate-root-token
  r = await apiFetch(s, '/api/l4/disable-remote/challenge', { method: 'POST', body: '{}' });
  assert.equal(r.status, 200); const c1 = r.data; assert.match(c1.phrase, /^DISABLE-REMOTE-/);
  r = await apiFetch(s, '/api/l4/rotate-root-token', { method: 'POST', body: JSON.stringify({ challengeId: c1.challengeId, phrase: c1.phrase }) });
  assert.equal(r.status, 400);
  r = await apiFetch(s, '/api/l4/disable-remote', { method: 'POST', body: JSON.stringify({ challengeId: c1.challengeId, phrase: c1.phrase }) });
  assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.remoteAccess, false);
  // rotate root token：旧主令牌失效，新主令牌可用
  const old = s.token;
  r = await apiFetch(s, '/api/l4/rotate-root-token/challenge', { method: 'POST', body: '{}' });
  assert.equal(r.status, 200); const c2 = r.data; assert.match(c2.phrase, /^ROTATE-ROOT-TOKEN-/);
  r = await apiFetch(s, '/api/l4/rotate-root-token', { method: 'POST', body: JSON.stringify({ challengeId: c2.challengeId, phrase: c2.phrase }) });
  assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.rotated.includes('rotated'), true);
  let resp = await fetch(`${s.url}/api/health`, { headers: { 'X-WH-Token': old } });
  assert.equal(resp.status, 401);
  const newToken = fs.readFileSync(path.join(s.iso.dataDir, 'auth-token'), 'utf8').trim();
  assert.notEqual(newToken, old);
  r = await apiFetch({ ...s, token: newToken }, '/api/health'); assert.equal(r.status, 200);
  // revoke-all-access 不影响主令牌
  r = await apiFetch({ ...s, token: newToken }, '/api/l4/revoke-all-access/challenge', { method: 'POST', body: '{}' });
  assert.equal(r.status, 200); const c3 = r.data;
  r = await apiFetch({ ...s, token: newToken }, '/api/l4/revoke-all-access', { method: 'POST', body: JSON.stringify({ challengeId: c3.challengeId, phrase: c3.phrase }) });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  // rotate-l4-keys
  r = await apiFetch({ ...s, token: newToken }, '/api/l4/rotate-l4-keys/challenge', { method: 'POST', body: '{}' });
  assert.equal(r.status, 200); const c4 = r.data; assert.match(c4.phrase, /^ROTATE-L4-KEYS-/);
  r = await apiFetch({ ...s, token: newToken }, '/api/l4/rotate-l4-keys', { method: 'POST', body: JSON.stringify({ challengeId: c4.challengeId, phrase: c4.phrase }) });
  assert.equal(r.status, 200, JSON.stringify(r.data)); assert.ok(r.data.publicKeyFingerprint);
  // freeze-outbound
  r = await apiFetch({ ...s, token: newToken }, '/api/l4/freeze-outbound/challenge', { method: 'POST', body: '{}' });
  assert.equal(r.status, 200); const c5 = r.data;
  r = await apiFetch({ ...s, token: newToken }, '/api/l4/freeze-outbound', { method: 'POST', body: JSON.stringify({ challengeId: c5.challengeId, phrase: c5.phrase }) });
  assert.equal(r.status, 200, JSON.stringify(r.data)); assert.deepEqual(r.data.frozen, ['network','browser','mcp','process']);
  // reset-permissions 恢复默认可回滚记录
  r = await apiFetch({ ...s, token: newToken }, '/api/l4/reset-permissions/challenge', { method: 'POST', body: '{}' });
  assert.equal(r.status, 200); const c6 = r.data;
  r = await apiFetch({ ...s, token: newToken }, '/api/l4/reset-permissions', { method: 'POST', body: JSON.stringify({ challengeId: c6.challengeId, phrase: c6.phrase }) });
  assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.gates.network, 'allow');
  // release signing
  r = await apiFetch({ ...s, token: newToken }, '/api/l4/sign-release/challenge', { method: 'POST', body: '{}' });
  assert.equal(r.status, 200); const c7 = r.data;
  r = await apiFetch({ ...s, token: newToken }, '/api/l4/sign-release', { method: 'POST', body: JSON.stringify({ challengeId: c7.challengeId, phrase: c7.phrase, payload: { tag: 'v1.0.0-rc.9', sha256: 'abc' } }) });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.ok(r.data.signed.signature);
  const { verifyReleaseSignature } = await import('../server/p0/release-signing.js');
  assert.equal(verifyReleaseSignature(r.data.signed), true);
});
