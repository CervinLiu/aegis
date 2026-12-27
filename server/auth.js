// 高级模式（自动化问卷）的本地密码会话管理
// 说明：密码仅用于本机解锁前端「高级模式」页面，不会上传到任何地方。
import crypto from 'node:crypto';
import { passwordEnabled, verifyPassword } from './config.js';

const TOKEN_TTL_MS = 8 * 60 * 60 * 1000; // 8 小时
const COOKIE_NAME = 'da_auth';
/** token -> expiresAt */
const tokens = new Map();

function cleanup() {
  const now = Date.now();
  for (const [token, expiresAt] of tokens) {
    if (expiresAt <= now) tokens.delete(token);
  }
}

export function issueToken() {
  cleanup();
  const token = crypto.randomBytes(24).toString('hex');
  tokens.set(token, Date.now() + TOKEN_TTL_MS);
  return token;
}

export function revokeToken(token) {
  if (token) tokens.delete(token);
}

export function isUnlocked(req) {
  if (!passwordEnabled()) return false;
  const token = parseCookies(req)[COOKIE_NAME];
  if (!token) return false;
  const expiresAt = tokens.get(token);
  if (!expiresAt) return false;
  if (expiresAt <= Date.now()) {
    tokens.delete(token);
    return false;
  }
  return true;
}

export function parseCookies(req) {
  const header = req.headers?.cookie || '';
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(value);
  }
  return out;
}

export function cookieHeader(token) {
  return `${COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(TOKEN_TTL_MS / 1000)}`;
}

export function clearCookieHeader() {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`;
}

export function login(req, password) {
  if (!passwordEnabled()) return { ok: false, status: 400, message: '尚未设置高级模式密码，请先在设置中设置密码' };
  if (!verifyPassword(password)) return { ok: false, status: 401, message: '密码错误' };
  const token = issueToken();
  return { ok: true, token };
}

export function logout(req) {
  const token = parseCookies(req)[COOKIE_NAME];
  revokeToken(token);
}
