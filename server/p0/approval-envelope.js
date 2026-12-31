// 1.0 审批 L4 envelope（Ed25519）：绑定 actor/resource/diffHash/nonce/expires/oneTime；
// 当前没有可直接触发 L4 的工具，先把签名/验证协议与密钥管理做成可测试的独立合同。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from '../util.js';

const KEY_FILE = path.join(DATA_DIR, 'l4-ed25519-keypair.json');
let cached = null;

export function loadL4Keys() {
  if (cached) return cached;
  try {
    const raw = JSON.parse(fs.readFileSync(KEY_FILE, 'utf8'));
    if (raw.privateKey && raw.publicKey) { cached = raw; return cached; }
  } catch { /* generate */ }
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  cached = {
    publicKey: publicKey.export({ type: 'spki', format: 'pem' }),
    privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    createdAt: Date.now(),
  };
  try {
    fs.mkdirSync(path.dirname(KEY_FILE), { recursive: true });
    fs.writeFileSync(KEY_FILE, JSON.stringify(cached, null, 2), { encoding: 'utf8', mode: 0o600 });
    try { fs.chmodSync(KEY_FILE, 0o600); } catch { /* ignore */ }
  } catch { /* 内存密钥仍可用 */ }
  return cached;
}
export function resetL4KeyCacheForTests() { cached = null; }
/** L4 轮换 Ed25519 审批根密钥：旧签名 envelope 全部失效，重新生成并落盘 */
export function rotateL4Keys() {
  try { fs.rmSync(KEY_FILE, { force: true }); } catch { /* ignore */ }
  cached = null;
  const keys = loadL4Keys();
  return { createdAt: keys.createdAt, publicKey: keys.publicKey };
}

export function canonicalEnvelope(env = {}) {
  const fields = {
    v: env.v || 1, actor: String(env.actor || ''), resource: String(env.resource || ''),
    diffHash: String(env.diffHash || ''), nonce: String(env.nonce || ''),
    expires: Number(env.expires || 0), oneTime: env.oneTime !== false,
  };
  return JSON.stringify(fields);
}

export function signL4Envelope(input = {}, keys = loadL4Keys()) {
  const env = {
    v: 1, actor: String(input.actor || ''), resource: String(input.resource || ''),
    diffHash: String(input.diffHash || ''), nonce: String(input.nonce || crypto.randomBytes(18).toString('hex')),
    expires: Number(input.expires || (Date.now() + 10 * 60 * 1000)), oneTime: input.oneTime !== false,
  };
  if (!env.actor || !env.resource || !env.diffHash) throw new Error('L4 envelope 需要 actor/resource/diffHash');
  env.alg = 'ed25519';
  env.signature = crypto.sign(null, Buffer.from(canonicalEnvelope(env)), keys.privateKey).toString('base64');
  return env;
}

/** 验证签名/有效期/一次性 nonce；usedNonces 可由调用方提供 Set 或持久存储 */
export function verifyL4Envelope(env = {}, { publicKey = loadL4Keys().publicKey, usedNonces = new Set(), now = Date.now() } = {}) {
  if (!env || env.alg !== 'ed25519' || !env.signature) return { ok: false, reason: 'missing_signature' };
  if (!env.nonce || !env.expires || Number(env.expires) <= now) return { ok: false, reason: 'expired_or_missing_nonce' };
  if (!env.actor || !env.resource || !env.diffHash) return { ok: false, reason: 'missing_binding_fields' };
  let ok = false;
  try { ok = crypto.verify(null, Buffer.from(canonicalEnvelope(env)), publicKey, Buffer.from(env.signature, 'base64')); } catch { ok = false; }
  if (!ok) return { ok: false, reason: 'bad_signature' };
  if (env.oneTime !== false) {
    if (usedNonces.has(env.nonce)) return { ok: false, reason: 'nonce_replayed' };
    usedNonces.add(env.nonce);
  }
  return { ok: true, envelope: env };
}
