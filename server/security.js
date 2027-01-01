// 本机安全边界：访问令牌、Host/Origin 校验、会话 Cookie、WebSocket 鉴权
// 说明：服务默认只监听 127.0.0.1；本模块把"同机其他网页/进程伪造请求"防住。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './util.js';
import { loadConfig } from './config.js';
import { verifyAccessToken } from './p0/access.js';
import { isSafeMode } from './safe-mode.js';

const TOKEN_FILE = path.join(DATA_DIR, 'auth-token');
const COOKIE_NAME = 'wh_session';
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);



/**
 * 能力层（v0.9.21-alpha.1）：授权不再只看角色，路由/工具声明所需能力。
 * admin 拥有全部能力；editor 仅本地内容读写/会话/审批（无系统命令执行/MCP/配对/电脑控制）；
 * viewer 只读。未知角色按无能力处理（fail-closed）。
 */
export const CAPABILITIES = Object.freeze({
  'files.write': ['admin', 'editor'],
  'chat.run': ['admin', 'editor'],
  'project.manage': ['admin', 'editor'],
  'shares.manage': ['admin', 'editor'],
  'process.exec': ['admin'],
  'mcp.manage': ['admin'],
  'schedule.manage': ['admin'],
  'code.run': ['admin'],
  'computer.input': ['admin'],
  'remote.pair': ['admin'],
  'remote.enable': ['admin'],
  'config.write': ['admin'],
  'tokens.manage': ['admin'],
  'root.emergency': ['root'],
});

export function capabilitiesForRole(role) {
  const r = String(role || '');
  // root 是独立应急身份：拥有全部能力（含 root.emergency），但 adminOnly 路径仍只认 admin
  if (r === 'root') return Object.keys(CAPABILITIES);
  const out = [];
  for (const [cap, roles] of Object.entries(CAPABILITIES)) {
    if (roles.includes(r)) out.push(cap);
  }
  return out;
}

export function hasCapability(auth, capability) {
  if (!auth) return false;
  const allowed = CAPABILITIES[capability];
  if (!allowed) return false;
  return allowed.includes(String(auth.role || ''));
}

/** L4 应急路由：仅本机主令牌或 root 身份（远程 admin 令牌不可执行 L4） */
export function requireRootOrLocal(req, res, next) {
  const auth = req.auth;
  if (auth && (auth.kind === 'local' || auth.role === 'root')) { next(); return; }
  res.status(403).json({ error: 'L4 应急动作只允许本机管理会话或 root 应急令牌', code: 'FORBIDDEN_ROOT' });
}

/** 路由能力门禁中间件（必须挂在 apiAuth 之后） */
export function requireCapability(capability) {
  return (req, res, next) => {
    if (!req.auth) {
      res.status(401).json({ error: '未授权', code: 'UNAUTHORIZED' });
      return;
    }
    if (!hasCapability(req.auth, capability)) {
      res.status(403).json({ error: `缺少能力：${capability}（该操作需要 admin 令牌）`, code: 'FORBIDDEN_CAPABILITY', capability });
      return;
    }
    next();
  };
}

/** 安全模式下直接 403（用于明确关闭的能力） */
export function denyInSafeMode(feature = '该能力') {
  return (req, res, next) => {
    if (isSafeMode()) {
      res.status(403).json({ error: `安全模式已禁用 ${feature}（设置 AEGIS_SAFE_MODE=0 可显式开启不安全模式；不建议）`, code: 'SAFE_MODE' });
      return;
    }
    next();
  };
}

let cachedToken = null;

/** 生成/读取本机访问令牌（存放在 data/auth-token，权限 0600） */
export function getAuthToken() {
  if (cachedToken) return cachedToken;
  try {
    const existing = fs.readFileSync(TOKEN_FILE, 'utf8').trim();
    if (existing.length >= 32) {
      cachedToken = existing;
      return cachedToken;
    }
  } catch {
    /* 首次启动 */
  }
  const token = crypto.randomBytes(32).toString('hex');
  fs.mkdirSync(DATA_DIR, { recursive: true });
  // 多实例并发首次启动：wx 独占创建；抢输者读取赢家 token，避免两个实例缓存不同 token
  try {
    fs.writeFileSync(TOKEN_FILE, `${token}\n`, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    try { fs.chmodSync(TOKEN_FILE, 0o600); } catch { /* Windows 上忽略 */ }
    cachedToken = token;
    return cachedToken;
  } catch (err) {
    if (err?.code === 'EEXIST') {
      for (let i = 0; i < 50; i += 1) {
        try { const existing = fs.readFileSync(TOKEN_FILE, 'utf8').trim(); if (existing.length >= 32) { cachedToken = existing; return cachedToken; } } catch { /* retry */ }
        try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10); } catch { /* ignore */ }
      }
    }
    throw err;
  }
}


/** L4 lockdown 用：轮换本机主令牌（旧 Cookie/旧主令牌立即失效） */
export function rotateAuthToken() {
  const token = crypto.randomBytes(32).toString('hex');
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(TOKEN_FILE, `${token}\n`, { encoding: 'utf8', mode: 0o600 });
  try { fs.chmodSync(TOKEN_FILE, 0o600); } catch { /* ignore */ }
  cachedToken = token;
  return token;
}

/** 清除当前浏览器会话 Cookie（用于强制重新认证） */
export function clearSessionCookie(res, { secure = false } = {}) {
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure ? '; Secure' : ''}`);
}

/** 仅供测试重置内存缓存 */
export function _resetTokenCache() {
  cachedToken = null;
}

export function parseCookies(header) {
  const out = {};
  const str = String(header || '');
  if (!str) return out;
  for (const part of str.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    let value = part.slice(idx + 1).trim();
    try {
      value = decodeURIComponent(value);
    } catch {
      /* keep raw */
    }
    if (key) out[key] = value;
  }
  return out;
}

function hostnameOf(hostHeader) {
  const raw = String(hostHeader || '').trim().toLowerCase();
  if (!raw) return '';
  if (raw.startsWith('[')) {
    const end = raw.indexOf(']');
    return end > 0 ? raw.slice(1, end) : '';
  }
  return raw.split(':')[0];
}

/** Host 头必须是本机回环地址（防 DNS rebinding） */
export function isLocalHost(hostHeader) {
  const host = hostnameOf(hostHeader);
  return LOCAL_HOSTS.has(host) || LOCAL_HOSTS.has(`[${host}]`);
}

function isLocalOrigin(origin) {
  try {
    const u = new URL(String(origin));
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    return isLocalHost(u.host);
  } catch {
    return false;
  }
}

/** 校验 Origin：若有 Origin，必须与 Host 同为本机同一端口（防跨站/跨端口请求） */
export function isOriginAllowed(req) {
  const origin = req.headers?.origin;
  if (origin === undefined) return true;
  if (!isLocalOrigin(origin) && !isRemoteAccessEnabled()) return false;
  try {
    const u = new URL(origin);
    const host = String(req.headers?.host || '').trim().toLowerCase();
    return u.host.toLowerCase() === host;
  } catch {
    return false;
  }
}

/** 取请求携带的令牌：X-WH-Token / Authorization: Bearer / Cookie / ?token= */
export function extractToken(req) {
  const headerToken = req.headers?.['x-wh-token'];
  if (typeof headerToken === 'string' && headerToken) return headerToken.trim();
  const auth = req.headers?.authorization;
  if (typeof auth === 'string') {
    const m = auth.match(/^Bearer\s+(.+)$/i);
    if (m) return m[1].trim();
  }
  const cookies = parseCookies(req.headers?.cookie);
  if (cookies[COOKIE_NAME]) return cookies[COOKIE_NAME];
  try {
    const u = new URL(req.url, 'http://localhost');
    const q = u.searchParams.get('token');
    if (q) return q;
  } catch {
    /* ignore */
  }
  return '';
}

/** 解析请求身份：本机主令牌=admin；否则检查访问令牌（哈希匹配、有效期、每日上限） */
export async function resolveRequestAuth(req) {
  if (req._whAuthResolved) return req._whAuth || null;
  req._whAuthResolved = true;
  const token = String(extractToken(req) || '');
  if (!token) { req._whAuth = null; return null; }
  const expected = getAuthToken();
  const a = Buffer.from(token, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
    req._whAuth = { role: 'admin', id: 'local-admin', name: 'local-admin', kind: 'local' };
    return req._whAuth;
  }
  const id = await verifyAccessToken(token);
  if (id?.limited) { req._whAuth = null; req._whAuthLimited = true; return null; }
  req._whAuth = id || null;
  return req._whAuth;
}

export function isAuthorized(req) {
  // 兼容同步调用：仅主令牌；需要访问令牌的路由请用 apiAuth / resolveRequestAuth
  const token = String(extractToken(req) || '');
  if (!token) return false;
  const expected = getAuthToken();
  const a = Buffer.from(token, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/** 会话 Cookie（HttpOnly + SameSite=Strict；默认 30 天；配对会话可传更短期与 Secure） */
export function sessionCookie(token = getAuthToken(), { secure = false, maxAgeSec = 2592000 } = {}) {
  const maxAge = Math.max(60, Math.min(365 * 24 * 3600, Number(maxAgeSec) || 2592000));
  return `${COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}

/** 全局 Host 校验中间件 */
/** 远程模式：环境 WH_REMOTE_ACCESS=1 或 config.app.remoteAccess=true；仍强制令牌/Cookie 鉴权 */
export function isRemoteAccessEnabled() {
  if (isSafeMode()) return false;
  if (process.env.WH_REMOTE_ACCESS === '1') return true;
  try { return loadConfig().app?.remoteAccess === true; } catch { return false; }
}

export function hostGuard(req, res, next) {
  if (!isLocalHost(req.headers.host) && !isRemoteAccessEnabled()) {
    res.status(403).json({ error: '禁止的 Host（仅允许本机访问；局域网/远程访问需开启 remoteAccess 并使用配对码）' });
    return;
  }
  next();
}

/** API 请求的 Origin / Sec-Fetch-Site 校验（无 Origin 的非浏览器客户端由 token 把关） */
export function originGuard(req, res, next) {
  const site = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  if (site && site !== 'same-origin' && site !== 'none') {
    res.status(403).json({ error: '跨站请求被拒绝' });
    return;
  }
  if (!isOriginAllowed(req)) {
    res.status(403).json({ error: '非法的 Origin' });
    return;
  }
  next();
}

/** 全部 /api/* 必须携带有效令牌 */
export async function apiAuth(req, res, next) {
  try {
    const auth = await resolveRequestAuth(req);
    if (!auth) {
      if (req._whAuthLimited) {
        res.status(429).json({ error: '该访问令牌今日请求额度已用完', code: 'RATE_LIMITED' });
        return;
      }
      res.status(401).json({ error: '未授权：需要本机访问令牌或有效访问令牌', code: 'UNAUTHORIZED' });
      return;
    }
    req.auth = { ...auth, capabilities: capabilitiesForRole(auth.role) };
    const method = String(req.method || 'GET').toUpperCase();
    if (auth.role === 'viewer' && !['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      res.status(403).json({ error: 'viewer 令牌为只读，禁止写操作', code: 'FORBIDDEN_ROLE' });
      return;
    }
    if (auth.role !== 'admin') {
      const p = String(req.originalUrl || (req.baseUrl || '') + (req.path || '')).split('?')[0];
      const adminOnly = p.startsWith('/api/access-tokens') || p === '/api/remote/enable' || (method !== 'GET' && ['/api/permissions', '/api/config'].includes(p));
      if (adminOnly) {
        res.status(403).json({ error: '该操作需要 admin 令牌', code: 'FORBIDDEN_ROLE' });
        return;
      }
    }
    next();
  } catch (err) {
    res.status(500).json({ error: '鉴权失败：' + String(err?.message || err) });
  }
}

function isLoopbackPeer(req) {
  const addr = String(req.socket?.remoteAddress || req.ip || '').toLowerCase();
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

/**
 * 给页面响应下发本机主令牌 Cookie：
 * - 仅当请求来自本机回环 socket，且 Host 也是本机、未开启远程访问模式；
 * - 已有 Cookie/令牌的请求绝不被升级覆盖（防止把已配对会话换成主令牌）；
 * - 远程访问/代理请求不再自动下发主令牌（必须走配对短期令牌或访问令牌）。
 */
export function pageCookie(req, res, next) {
  if ((req.method === 'GET' || req.method === 'HEAD') && (req.path === '/' || req.path === '/index.html')) {
    const noExisting = !extractToken(req);
    if (noExisting && isLoopbackPeer(req) && isLocalHost(req.headers.host) && !isRemoteAccessEnabled()) {
      res.setHeader('Set-Cookie', sessionCookie());
    }
  }
  next();
}

/** WebSocket 握手校验：Host + 同源 Origin + 有效令牌 */
export function isWsRequestAllowed(req) {
  if (!isLocalHost(req.headers.host) && !isRemoteAccessEnabled()) return false;
  if (!isOriginAllowed(req)) return false;
  const site = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  if (site && site !== 'same-origin' && site !== 'none') return false;
  return isAuthorized(req);
}
