// 访问令牌与角色（v0.9.6）：admin/editor/viewer；令牌只存 SHA-256 哈希，支持有效期、每日请求上限、吊销
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR } from '../util.js';
import { withFileLock } from './file-lock.js';

const ROLES = ['admin', 'editor', 'viewer', 'root'];
const file = () => path.join(DATA_DIR, 'access-tokens.json');
let cache = null;
let chain = Promise.resolve();
const usage = new Map(); // tokenId -> {date:'YYYY-MM-DD', count}
function today() { return new Date().toISOString().slice(0, 10); }
function sha(token) { return crypto.createHash('sha256').update(String(token)).digest('hex'); }
function mask(t) { const v = String(t || ''); return v ? v.slice(0, 6) + '****' + v.slice(-4) : ''; }
async function load() {
  try { const raw = JSON.parse(await fs.readFile(file(), 'utf8')); cache = Array.isArray(raw?.tokens) ? raw.tokens : []; } catch { cache = []; }
  return cache;
}
async function save() {
  const list = cache || [];
  chain = chain.then(async () => {
    try { await fs.mkdir(DATA_DIR, { recursive: true }); const tmp = `${file()}.${process.pid}.${Date.now().toString(36)}.tmp`; await fs.writeFile(tmp, JSON.stringify({ version: 1, tokens: list }, null, 2), 'utf8'); try { await fs.chmod(tmp, 0o600); } catch { /* ignore */ } await fs.rename(tmp, file()); } catch { /* ignore */ }
  }).catch(() => {});
  await chain;
}

export async function listAccessTokens() {
  const list = await load();
  return list.map((t) => {
    const u = usage.get(t.id);
    return { id: t.id, name: t.name, role: t.role, prefix: mask(t.tokenPrefix || ''), createdAt: t.createdAt, expiresAt: t.expiresAt || 0, expires: Boolean(t.expiresAt && t.expiresAt <= Date.now()), requestLimitPerDay: t.requestLimitPerDay || 0, projectIds: Array.isArray(t.projectIds) ? t.projectIds : [], requestsToday: u && u.date === today() ? u.count : 0, revokedAt: t.revokedAt || 0 };
  });
}

export async function createAccessToken(args = {}) {
  return withFileLock(file() + '.lock', () => createAccessTokenUnlocked(args));
}
async function createAccessTokenUnlocked({ name = '', role = 'editor', ttlMs = 0, requestLimitPerDay = 0, projectIds = [] } = {}) {
  const r = ROLES.includes(String(role)) ? String(role) : '';
  if (!r) throw new Error(`role 必须是 ${ROLES.join('/')}`);
  const plain = 'wh_' + crypto.randomBytes(24).toString('hex');
  const list = await load();
  const rec = {
    id: 'tok_' + crypto.randomBytes(4).toString('hex'),
    name: String(name || '').slice(0, 60) || `${r}-${list.length + 1}`,
    role: r, hash: sha(plain), tokenPrefix: plain.slice(0, 12),
    createdAt: Date.now(),
    expiresAt: Number(ttlMs) > 0 ? Date.now() + Math.max(60000, Math.min(365 * 24 * 3600 * 1000, Number(ttlMs))) : 0,
    requestLimitPerDay: Math.max(0, Math.min(100000, Number(requestLimitPerDay) || 0)),
    projectIds: Array.isArray(projectIds) ? projectIds.map(String).filter(Boolean).slice(0, 50) : [],
    revokedAt: 0,
  };
  list.push(rec);
  await save();
  return { id: rec.id, name: rec.name, role: rec.role, token: plain, createdAt: rec.createdAt, expiresAt: rec.expiresAt, requestLimitPerDay: rec.requestLimitPerDay, projectIds: rec.projectIds, note: 'token 只显示一次，请妥善保存；文件只存 SHA-256 哈希' };
}

export async function revokeAccessToken(id) {
  return withFileLock(file() + '.lock', async () => {
  const list = await load();
  const rec = list.find((t) => t.id === String(id));
  if (!rec) return { ok: false, message: '令牌不存在' };
  if (!rec.revokedAt) { rec.revokedAt = Date.now(); await save(); }
  return { ok: true, id: rec.id };
  });
}

/** 验证访问令牌；返回身份或 null；验证会记每日请求计数 */
export async function verifyAccessToken(token) {
  const h = sha(token);
  const list = await load();
  const rec = list.find((t) => t.hash === h);
  if (!rec || rec.revokedAt) return null;
  if (rec.expiresAt && rec.expiresAt <= Date.now()) return null;
  if (rec.requestLimitPerDay > 0) {
    const d = today();
    let u = usage.get(rec.id);
    if (!u || u.date !== d) { u = { date: d, count: 0 }; usage.set(rec.id, u); }
    if (u.count >= rec.requestLimitPerDay) return { limited: true, role: rec.role, id: rec.id, name: rec.name };
    u.count += 1;
  }
  return { role: rec.role, id: rec.id, name: rec.name, projectIds: Array.isArray(rec.projectIds) ? rec.projectIds : [], kind: 'token' };
}

export async function revokeAllTokens() { return withFileLock(file() + '.lock', async () => { const list = await load(); for (const t of list) if (!t.revokedAt) t.revokedAt = Date.now(); await save(); }); }
export function resetAccessCacheForTests() { cache = null; usage.clear(); chain = Promise.resolve(); }
