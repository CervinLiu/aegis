// 本地发布/更新验证链：校验 manifest 字段、源码包 SHA256、可选 Ed25519 发布签名；不信任未签名更新
import crypto from 'node:crypto';
import { verifyReleaseSignature } from './release-signing.js';
export function verifyUpdatePackage({ manifest, zipBytes = null, zipSha256 = '', publicKey = '' } = {}) {
  const checks = []; const m = manifest && typeof manifest === 'object' ? manifest : {};
  const required = ['name', 'version', 'tag', 'artifact', 'tests', 'audit']; const missing = required.filter((k) => !(k in m));
  checks.push({ name: 'manifest-required', ok: missing.length === 0, detail: missing.join(',') });
  const versionOk = /^\d+\.\d+\.\d+-rc\.\d+$/.test(String(m.version || '')) || /^\d+\.\d+\.\d+$/.test(String(m.version || ''));
  checks.push({ name: 'version-format', ok: versionOk, detail: String(m.version || '') });
  const expected = String(m.artifact?.sha256 || m.sha256 || '').toLowerCase();
  const actual = zipBytes ? crypto.createHash('sha256').update(zipBytes).digest('hex') : String(zipSha256 || '').toLowerCase();
  const shaOk = Boolean(expected) && expected === actual;
  checks.push({ name: 'sha256', ok: shaOk, detail: shaOk ? 'match' : `expected=${expected.slice(0, 16)} actual=${actual.slice(0, 16)}` });
  let sig = { name: 'signature', ok: false, detail: 'no signature' };
  if (m.signature && m.signaturePayload) {
    const ok = verifyReleaseSignature({ payload: m.signaturePayload, signature: m.signature, publicKey: publicKey || m.publicKey || '' });
    sig = { name: 'signature', ok, detail: ok ? 'ed25519 valid' : 'ed25519 invalid' };
  } else if (publicKey) sig = { name: 'signature', ok: false, detail: 'manifest has no signature' };
  checks.push(sig);
  return { ok: checks.every((c) => c.ok), checks, version: m.version || '', sha256: actual };
}
