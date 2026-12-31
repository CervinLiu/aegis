// 本地更新验证链：sha256 匹配、篡改拒绝、Ed25519 验签
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { useIsolatedEnv } from './helpers.js';
const iso = useIsolatedEnv('wh-update-'); process.on('exit', () => iso.cleanup());
test('更新包验证：SHA/签名/篡改', async () => {
  const { signReleasePayload } = await import('../server/p0/release-signing.js');
  const { verifyUpdatePackage } = await import('../server/p0/update-chain.js');
  const zip = Buffer.from('fake-zip-content'); const sha = crypto.createHash('sha256').update(zip).digest('hex');
  const manifest = { name:'aegis', version:'1.0.0-rc.14', tag:'v1.0.0-rc.14', artifact:{file:'x.zip', sha256:sha}, tests:{total:1}, audit:{high:0} };
  const payload = { ...manifest }; const signed = signReleasePayload(payload);
  manifest.signature = signed.signature; manifest.signaturePayload = payload; manifest.publicKey = signed.publicKey;
  let r = verifyUpdatePackage({ manifest, zipBytes: zip });
  assert.equal(r.ok, true, JSON.stringify(r.checks));
  r = verifyUpdatePackage({ manifest, zipBytes: Buffer.from('tampered') });
  assert.equal(r.ok, false);
  r = verifyUpdatePackage({ manifest: { ...manifest, signature: 'bad' }, zipBytes: zip });
  assert.equal(r.ok, false);
});
