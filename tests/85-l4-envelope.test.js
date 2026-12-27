// 1.0 审批 L4 envelope（Ed25519）+ 事件哈希链校验 API
import test from 'node:test';
import assert from 'node:assert/strict';
import { useIsolatedEnv, startTestServer, apiFetch } from './helpers.js';

const iso = useIsolatedEnv('wh-l4-');
process.on('exit', () => iso.cleanup());

test('L4 envelope：Ed25519 签名绑定 actor/resource/diffHash/nonce/expires/oneTime；一次性/过期/篡改拒绝', async () => {
  const mod = await import('../server/p0/approval-envelope.js');
  const keys = mod.loadL4Keys();
  const env = mod.signL4Envelope({ actor: 'user:alice', resource: 'config/permissions.json', diffHash: 'sha256:abc', expires: Date.now() + 60000, oneTime: true }, keys);
  const used = new Set();
  assert.equal(mod.verifyL4Envelope(env, { publicKey: keys.publicKey, usedNonces: used }).ok, true);
  const replay = mod.verifyL4Envelope(env, { publicKey: keys.publicKey, usedNonces: used });
  assert.equal(replay.ok, false); assert.equal(replay.reason, 'nonce_replayed');
  const tampered = { ...env, resource: 'config/other.json' };
  assert.equal(mod.verifyL4Envelope(tampered, { publicKey: keys.publicKey, usedNonces: new Set() }).reason, 'bad_signature');
  const expired = mod.signL4Envelope({ actor: 'u', resource: 'r', diffHash: 'd', expires: Date.now() - 1000 }, keys);
  assert.equal(mod.verifyL4Envelope(expired, { publicKey: keys.publicKey, usedNonces: new Set() }).reason, 'expired_or_missing_nonce');
});

test('事件哈希链 verify API 可用', async (t) => {
  const s = await startTestServer();
  t.after(() => s.stop());
  const c = await apiFetch(s, '/api/conversations', { method: 'POST', body: JSON.stringify({ title: 'hash-chain' }) });
  const cid = c.data.conversation.id;
  let r = await apiFetch(s, `/api/conversations/${cid}/events/verify`);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.ok, true, JSON.stringify(r.data));
  r = await apiFetch(s, `/api/conversations/${cid}/events?cursor=0&limit=10`);
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(r.data.events));
});
