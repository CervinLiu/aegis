// 远程/局域网访问与配对码（v0.9.6）：一次性配对码换会话 Cookie；配对码只存内存，限时、限次、限尝试
import crypto from 'node:crypto';
import os from 'node:os';

const pairings = new Map(); // code -> {expiresAt, createdAt}
const attempts = new Map(); // ip -> {count, resetAt}
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randomCode(len = 8) {
  let out = '';
  for (let i = 0; i < len; i += 1) out += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
  return out;
}
function prune() {
  const now = Date.now();
  for (const [k, v] of pairings) if (v.expiresAt <= now) pairings.delete(k);
  for (const [k, v] of attempts) if (v.resetAt <= now) attempts.delete(k);
}

export function lanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family === 'IPv4' && !a.internal) out.push({ name, address: a.address });
    }
  }
  return out;
}

export function createPairing({ ttlMs = 10 * 60 * 1000, role = 'editor', projectIds = [] } = {}) {
  prune();
  if (pairings.size >= 5) { const first = [...pairings.keys()][0]; pairings.delete(first); }
  const code = randomCode(8);
  const pairRole = ['viewer', 'editor'].includes(String(role || '')) ? String(role) : 'editor';
  const pairTtlMs = Math.max(5 * 60 * 1000, Math.min(24 * 3600 * 1000, Number(ttlMs) || 10 * 60 * 1000));
  const expiresAt = Date.now() + pairTtlMs;
  const jti = 'pair_' + crypto.randomBytes(6).toString('hex');
  pairings.set(code, { expiresAt, createdAt: Date.now(), role: pairRole, projectIds: Array.isArray(projectIds) ? projectIds.map(String).slice(0, 50) : [], ttlMs: pairTtlMs, jti });
  return { code, expiresAt, ttlMs: pairTtlMs, role: pairRole, projectIds: Array.isArray(projectIds) ? projectIds.map(String).slice(0, 50) : [], jti };
}

export function redeemPairing(code, { ip = '' } = {}) {
  prune();
  const key = String(ip || 'unknown');
  const now = Date.now();
  let rec = attempts.get(key);
  if (!rec || rec.resetAt <= now) { rec = { count: 0, resetAt: now + 5 * 60 * 1000 }; attempts.set(key, rec); }
  rec.count += 1;
  if (rec.count > 12) return { ok: false, error: '尝试过于频繁，请 5 分钟后再试' };
  const c = String(code || '').trim().toUpperCase();
  const p = pairings.get(c);
  if (!p) return { ok: false, error: '配对码无效或已使用' };
  if (p.expiresAt <= now) { pairings.delete(c); return { ok: false, error: '配对码已过期，请重新生成' }; }
  const meta = { role: p.role || 'editor', projectIds: Array.isArray(p.projectIds) ? p.projectIds : [], ttlMs: p.ttlMs || 8 * 3600 * 1000, jti: p.jti || '' };
  pairings.delete(c); // one-time
  return { ok: true, ...meta };
}

export function pendingPairings() { prune(); return pairings.size; }
export function clearPairings() { pairings.clear(); attempts.clear(); }
