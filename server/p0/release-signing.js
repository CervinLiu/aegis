// L4 本地发布签名：Ed25519 release key（独立于审批 L4 key），签名 release manifest payload；旧签名可用公钥校验
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from '../util.js';
const KEY_FILE = path.join(DATA_DIR, 'release-signing-key.json');
let cached = null;
export function loadReleaseKey() {
  if (cached) return cached;
  try { const raw = JSON.parse(fs.readFileSync(KEY_FILE, 'utf8')); if (raw.privateKey && raw.publicKey) { cached = raw; return cached; } } catch { /* generate */ }
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  cached = { publicKey: publicKey.export({ type: 'spki', format: 'pem' }), privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }), createdAt: Date.now() };
  try { fs.mkdirSync(path.dirname(KEY_FILE), { recursive: true }); fs.writeFileSync(KEY_FILE, JSON.stringify(cached, null, 2), { encoding: 'utf8', mode: 0o600 }); } catch { /* ignore */ }
  return cached;
}
export function resetReleaseKeyCacheForTests() { cached = null; }
export function rotateReleaseKey() {
  try { fs.rmSync(KEY_FILE, { force: true }); } catch { /* ignore */ }
  cached = null; const k = loadReleaseKey();
  return { createdAt: k.createdAt, publicKey: k.publicKey, fingerprint: crypto.createHash('sha256').update(k.publicKey).digest('hex').slice(0, 32) };
}
export function signReleasePayload(payload = {}) {
  const k = loadReleaseKey();
  const text = JSON.stringify(payload);
  const sig = crypto.sign(null, Buffer.from(text), k.privateKey).toString('base64');
  return { algorithm: 'ed25519', payload, signature: sig, publicKey: k.publicKey, signedAt: Date.now() };
}
export function verifyReleaseSignature(env = {}) {
  try { const k = env.publicKey || loadReleaseKey().publicKey; return crypto.verify(null, Buffer.from(JSON.stringify(env.payload || {})), k, Buffer.from(String(env.signature || ''), 'base64')); } catch { return false; }
}
