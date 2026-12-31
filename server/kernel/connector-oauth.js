// 通用 OAuth2 数据源连接器：授权码 + state + PKCE + token/refresh；token 存 DATA_DIR/connector-tokens.json(0600) 并加锁
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from '../util.js';
import { withFileLockSync } from '../p0/file-lock.js';
import { auditLog } from '../p0/audit-log.js';
const tokensFile = () => path.join(DATA_DIR, 'connector-tokens.json');
const pending = new Map(); // state -> pending request
// 常见 provider 预设（只提供端点/默认 scope；clientId/clientSecret 仍由用户提供，真实凭证外部）
export const OAUTH_PROVIDERS = {
  github: { name: 'GitHub', authUrl: 'https://github.com/login/oauth/authorize', tokenUrl: 'https://github.com/login/oauth/access_token', scopes: 'read:user repo' },
  google: { name: 'Google', authUrl: 'https://accounts.google.com/o/oauth2/v2/auth', tokenUrl: 'https://oauth2.googleapis.com/token', scopes: 'openid email profile https://www.googleapis.com/auth/gmail.readonly' },
  notion: { name: 'Notion', authUrl: 'https://api.notion.com/v1/oauth/authorize', tokenUrl: 'https://api.notion.com/v1/oauth/token', scopes: '' },
  feishu: { name: 'Feishu/Lark', authUrl: 'https://open.feishu.cn/open-apis/authen/v1/index', tokenUrl: 'https://open.feishu.cn/open-apis/authen/v1/oidc/access_token', scopes: '' },
};
let tokenCache = null;
function b64u(buf) { return Buffer.from(buf).toString('base64url'); }
function loadTokens() {
  if (tokenCache) return tokenCache;
  try { tokenCache = JSON.parse(fs.readFileSync(tokensFile(), 'utf8')) || {}; } catch { tokenCache = {}; }
  return tokenCache;
}
function saveTokens(all) {
  try { fs.mkdirSync(DATA_DIR, { recursive: true }); withFileLockSync(tokensFile() + '.lock', () => { const tmp = `${tokensFile()}.${process.pid}.${Date.now().toString(36)}.tmp`; fs.writeFileSync(tmp, JSON.stringify(all, null, 2), { encoding: 'utf8', mode: 0o600 }); try { fs.chmodSync(tmp, 0o600); } catch { /* ignore */ } fs.renameSync(tmp, tokensFile()); }); } catch { /* ignore */ }
}
export function oauthStatus(connectorId) { const rec = loadTokens()[String(connectorId || '')]; return { connected: Boolean(rec && rec.access_token), expiresAt: rec?.expires_at || 0, hasRefresh: Boolean(rec?.refresh_token), scopes: rec?.scopes || '' }; }
export function resetOAuthForTests() { tokenCache = null; pending.clear(); }
export function startOAuth(connectorId, { authUrl = '', tokenUrl = '', clientId = '', clientSecret = '', scopes = '', redirectUri = '', provider = '' } = {}) {
  const preset = OAUTH_PROVIDERS[String(provider || '')]; if (preset) { authUrl = authUrl || preset.authUrl; tokenUrl = tokenUrl || preset.tokenUrl; scopes = scopes || preset.scopes; }
  const id = String(connectorId || ''); const a = String(authUrl || ''); const t = String(tokenUrl || ''); const cid = String(clientId || ''); const ru = String(redirectUri || '');
  if (!id) return { ok: false, error: 'connectorId 必填' };
  if (!/^https?:\/\//.test(a) || !/^https?:\/\//.test(t)) return { ok: false, error: 'authUrl/tokenUrl 必须是 http(s) URL' };
  if (!cid) return { ok: false, error: 'clientId 必填' };
  if (!ru) return { ok: false, error: 'redirectUri 必填' };
  const state = crypto.randomBytes(18).toString('hex');
  const verifier = b64u(crypto.randomBytes(32)); const challenge = b64u(crypto.createHash('sha256').update(verifier).digest());
  pending.set(state, { connectorId: id, tokenUrl: t, clientId: cid, clientSecret: String(clientSecret || ''), scopes: String(scopes || ''), redirectUri: ru, verifier, provider: String(provider || ''), createdAt: Date.now() });
  // 清理过期 pending
  for (const [k, v] of pending) if (Date.now() - v.createdAt > 10 * 60 * 1000) pending.delete(k);
  const u = new URL(a); u.searchParams.set('response_type', 'code'); u.searchParams.set('client_id', cid); u.searchParams.set('redirect_uri', ru); if (scopes) u.searchParams.set('scope', String(scopes)); u.searchParams.set('state', state); u.searchParams.set('code_challenge', challenge); u.searchParams.set('code_challenge_method', 'S256');
  auditLog('connector.oauth.start', { connectorId: id, statePrefix: state.slice(0, 8) }, { source: 'connector-hub' });
  return { ok: true, authorizeUrl: u.toString(), state, redirectUri: ru, codeChallengeMethod: 'S256' };
}
export async function completeOAuth(connectorId, { code = '', state = '' } = {}) {
  const p = pending.get(String(state || '')); if (!p || p.connectorId !== String(connectorId || '')) return { ok: false, error: 'OAuth state 无效或已过期' };
  pending.delete(String(state));
  try {
    const { assertPublicUrl } = await import('../net-guard.js'); await assertPublicUrl(p.tokenUrl);
    const prov = String(p.provider || ''); let headers = { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }; let body;
    if (prov === 'notion') { headers = { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: 'Basic ' + Buffer.from(`${p.clientId}:${p.clientSecret || ''}`).toString('base64') }; body = JSON.stringify({ grant_type: 'authorization_code', code: String(code || ''), redirect_uri: p.redirectUri }); }
    else if (prov === 'feishu') { headers = { 'Content-Type': 'application/json', Accept: 'application/json' }; body = JSON.stringify({ grant_type: 'authorization_code', code: String(code || ''), redirect_uri: p.redirectUri, client_id: p.clientId, client_secret: p.clientSecret || '' }); }
    else { body = new URLSearchParams({ grant_type: 'authorization_code', code: String(code || ''), redirect_uri: p.redirectUri, client_id: p.clientId, code_verifier: p.verifier }); if (p.clientSecret) body.set('client_secret', p.clientSecret); }
    const resp = await fetch(p.tokenUrl, { method: 'POST', headers, body, signal: AbortSignal.timeout(10000) });
    const rawData = await resp.json().catch(() => ({})); const data = rawData.data && typeof rawData.data === 'object' ? rawData.data : rawData;
    if (!resp.ok || !data.access_token) return { ok: false, error: `token 交换失败 HTTP ${resp.status}: ${String(data.error || data.error_description || rawData.msg || '').slice(0, 200)}` };
    const all = loadTokens(); all[p.connectorId] = { access_token: data.access_token, refresh_token: data.refresh_token || '', token_type: data.token_type || 'Bearer', expires_at: (data.expires_in || data.expires_in_seconds) ? Date.now() + Number(data.expires_in || data.expires_in_seconds) * 1000 : 0, scopes: p.scopes, tokenUrl: p.tokenUrl, clientId: p.clientId, clientSecret: p.clientSecret, redirectUri: p.redirectUri, provider: prov, updatedAt: Date.now() };
    tokenCache = all; saveTokens(all);
    auditLog('connector.oauth.connect', { connectorId: p.connectorId, scopes: p.scopes }, { source: 'connector-hub' });
    return { ok: true, connected: true, connectorId: p.connectorId, expiresAt: all[p.connectorId].expires_at, hasRefresh: Boolean(all[p.connectorId].refresh_token) };
  } catch (err) { return { ok: false, error: 'token 交换失败：' + String(err?.message || err).slice(0, 300) }; }
}
export async function refreshOAuth(connectorId) {
  const all = loadTokens(); const rec = all[String(connectorId || '')];
  if (!rec) return { ok: false, error: 'OAuth 连接器尚未连接' };
  if (!rec.refresh_token) return { ok: false, error: '没有 refresh_token' };
  try {
    const { assertPublicUrl } = await import('../net-guard.js'); await assertPublicUrl(rec.tokenUrl);
    let headers = { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }; let body; const prov = String(rec.provider || '');
    if (prov === 'notion') { headers = { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: 'Basic ' + Buffer.from(`${rec.clientId}:${rec.clientSecret || ''}`).toString('base64') }; body = JSON.stringify({ grant_type: 'refresh_token', refresh_token: rec.refresh_token }); }
    else if (prov === 'feishu') { headers = { 'Content-Type': 'application/json', Accept: 'application/json' }; body = JSON.stringify({ grant_type: 'refresh_token', refresh_token: rec.refresh_token, client_id: rec.clientId, client_secret: rec.clientSecret || '' }); }
    else { body = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: rec.refresh_token, client_id: rec.clientId }); if (rec.clientSecret) body.set('client_secret', rec.clientSecret); }
    const resp = await fetch(rec.tokenUrl, { method: 'POST', headers, body, signal: AbortSignal.timeout(10000) });
    const rawData = await resp.json().catch(() => ({})); const data = rawData.data && typeof rawData.data === 'object' ? rawData.data : rawData; if (!resp.ok || !data.access_token) return { ok: false, error: `refresh 失败 HTTP ${resp.status}` };
    rec.access_token = data.access_token; if (data.refresh_token) rec.refresh_token = data.refresh_token; rec.expires_at = (data.expires_in || data.expires_in_seconds) ? Date.now() + Number(data.expires_in || data.expires_in_seconds) * 1000 : 0; rec.updatedAt = Date.now();
    all[rec.clientId && String(connectorId)] = rec; saveTokens(all);
    auditLog('connector.oauth.refresh', { connectorId: String(connectorId || '') }, { source: 'connector-hub' });
    return { ok: true, connected: true, expiresAt: rec.expires_at };
  } catch (err) { return { ok: false, error: 'refresh 失败：' + String(err?.message || err).slice(0, 300) }; }
}
export async function getOAuthAccessToken(connectorId) {
  const all = loadTokens(); let rec = all[String(connectorId || '')]; if (!rec) return { ok: false, error: 'OAuth 连接器尚未连接' };
  if (rec.expires_at && rec.expires_at <= Date.now() + 5000 && rec.refresh_token) { const r = await refreshOAuth(connectorId); if (!r.ok) return r; rec = loadTokens()[String(connectorId || '')]; }
  return { ok: true, token: rec.access_token, rec };
}
