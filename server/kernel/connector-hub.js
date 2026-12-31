// 1.0 连接器协议 v0：ConnectorHub + 本地 mock echo connector 全生命周期（真实 OAuth 连接器仍为 C，不在本文件假装实现）
import fs from 'node:fs';
import path from 'node:path';
import { getWorkspaceRoot } from '../p0/workspace.js';
import { auditLog } from '../p0/audit-log.js';
import { withFileLockSync } from '../p0/file-lock.js';
import { oauthStatus, getOAuthAccessToken } from './connector-oauth.js';

const BUILTINS = {
  oauth2: {
    id: 'oauth2', name: 'Generic OAuth2 Data Connector', version: '1.0.0', kind: 'connector',
    auth: { type: 'oauth2' }, tools: [{ name: 'get', risk: 'L1', description: '用 OAuth2 access token 对指定 URL 发起 GET（SSRF 校验）' }],
    permissions: ['network.read'], health: { type: 'local', check: 'oauth2-handler' }, configSchema: { type: 'object', properties: { authUrl: { type: 'string' }, tokenUrl: { type: 'string' }, clientId: { type: 'string' }, scopes: { type: 'string' } } },
    builtIn: true, signature: 'builtin:fromalpha', checksum: '',
  },
  webhook: {
    id: 'webhook', name: 'HTTP Webhook Connector', version: '1.0.0', kind: 'connector',
    auth: { type: 'apiKey' }, tools: [{ name: 'send', risk: 'L1', description: '向指定 https/http URL POST 文本；需要 token；SSRF 校验；本机/私网默认拒绝（测试可显式 WH_ALLOW_PRIVATE_FETCH=1）' }],
    permissions: ['network.outbound'], health: { type: 'local', check: 'webhook-handler' }, configSchema: { type: 'object', properties: { url: { type: 'string' }, token: { type: 'string' } } },
    builtIn: true, signature: 'builtin:fromalpha', checksum: '',
  },
  echo: {
    id: 'echo', name: 'Echo Mock Connector', version: '1.0.0', kind: 'connector',
    auth: { type: 'none' }, tools: [{ name: 'echo', risk: 'L0', description: '原样返回输入文本（本地 mock，用于验证协议）' }],
    permissions: [], health: { type: 'local', check: 'echo-handler' }, configSchema: { type: 'object', properties: {} },
    builtIn: true, signature: 'builtin:fromalpha', checksum: '',
  },
};
function stateFile() { return path.join(getWorkspaceRoot(), 'config', 'connector-hub.json'); }
let cache = null;
function load() {
  try { const raw = JSON.parse(fs.readFileSync(stateFile(), 'utf8')); cache = raw && typeof raw === 'object' && raw.installed && typeof raw.installed === 'object' ? raw : { installed: {} }; } catch { cache = { installed: {} }; }
  if (!cache.installed) cache.installed = {};
  return cache;
}
function save() {
  try { fs.mkdirSync(path.dirname(stateFile()), { recursive: true }); fs.writeFileSync(stateFile(), JSON.stringify({ version: 1, installed: (cache || load()).installed, updatedAt: Date.now() }, null, 2), 'utf8'); } catch { /* ignore */ }
}
function validateManifest(m) {
  const errors = [];
  if (!m || typeof m !== 'object') return ['manifest 必须是对象'];
  if (!/^[A-Za-z0-9_.-]{1,48}$/.test(String(m.id || ''))) errors.push('id 非法');
  if (!m.name) errors.push('缺少 name');
  if (!m.version) errors.push('缺少 version');
  if (m.kind !== 'connector') errors.push('kind 必须是 connector');
  if (!m.auth || !['none', 'oauth2', 'apiKey'].includes(m.auth.type)) errors.push('auth.type 必须是 none/oauth2/apiKey');
  if (!Array.isArray(m.tools) || !m.tools.length) errors.push('至少 1 个 tool'); else {
    for (const t of m.tools) if (!t?.name || !['L0', 'L1', 'L2', 'L3'].includes(String(t.risk || ''))) errors.push('tool 需要 name/risk');
  }
  if (!Array.isArray(m.permissions)) errors.push('permissions 必须是数组');
  if (!m.health || typeof m.health !== 'object') errors.push('缺少 health');
  if (!m.configSchema || typeof m.configSchema !== 'object') errors.push('缺少 configSchema');
  return errors;
}
export function listConnectors() {
  const st = load().installed;
  const out = [];
  for (const [id, b] of Object.entries(BUILTINS)) {
    const rec = st[id];
    out.push({ ...b, available: true, installed: Boolean(rec), enabled: rec ? rec.enabled !== false : false, installedAt: rec?.installedAt || 0, manifest: rec?.manifest || b });
  }
  for (const [id, rec] of Object.entries(st)) {
    if (BUILTINS[id]) continue;
    out.push({ ...rec.manifest, available: true, installed: true, enabled: rec.enabled !== false, installedAt: rec.installedAt || 0, manifest: rec.manifest });
  }
  return out;
}
export function getConnector(id) { return listConnectors().find((c) => c.id === String(id || '')) || null; }
export function installConnector(id, { manifest } = {}) {
  return withFileLockSync(stateFile() + '.lock', () => {
  const key = String(id || manifest?.id || '').trim();
  const base = manifest || BUILTINS[key];
  if (!base) return { ok: false, error: '连接器 manifest 不存在（真实 OAuth 连接器尚未实现）' };
  const m = { ...base, id: base.id || key };
  const errors = validateManifest(m);
  if (errors.length) return { ok: false, error: 'manifest 非法：' + errors.join('; ') };
  const st = load();
  if (st.installed[m.id]) return { ok: false, error: '连接器已安装' };
  st.installed[m.id] = { manifest: m, installedAt: Date.now(), enabled: false };
  save();
  auditLog('connector.install', { connectorId: m.id, name: m.name, auth: m.auth.type }, { source: 'connector-hub' });
  return { ok: true, connector: getConnector(m.id) };
  });
}
export function enableConnector(id) {
  return withFileLockSync(stateFile() + '.lock', () => {
  const st = load(); const rec = st.installed[String(id || '')];
  if (!rec) return { ok: false, error: '连接器未安装' };
  rec.enabled = true; save(); auditLog('connector.enable', { connectorId: id }, { source: 'connector-hub' });
  return { ok: true, connector: getConnector(id) };
  });
}
export function disableConnector(id) {
  return withFileLockSync(stateFile() + '.lock', () => {
  const st = load(); const rec = st.installed[String(id || '')];
  if (!rec) return { ok: false, error: '连接器未安装' };
  rec.enabled = false; save(); auditLog('connector.disable', { connectorId: id }, { source: 'connector-hub' });
  return { ok: true, connector: getConnector(id) };
  });
}
export function uninstallConnector(id) {
  return withFileLockSync(stateFile() + '.lock', () => {
  const st = load(); const key = String(id || '');
  if (!st.installed[key]) return { ok: false, error: '连接器未安装' };
  delete st.installed[key]; save(); auditLog('connector.uninstall', { connectorId: key }, { source: 'connector-hub' });
  return { ok: true, connectorId: key };
  });
}
export function healthConnector(id) {
  const c = getConnector(id);
  if (!c) return { ok: false, error: '连接器未安装' };
  const healthy = c.enabled === true && (c.auth?.type !== 'oauth2' || oauthStatus(c.id).connected);
  auditLog('connector.health', { connectorId: c.id, healthy, enabled: c.enabled }, { source: 'connector-hub' });
  return { ok: true, connectorId: c.id, healthy, enabled: c.enabled, type: c.health.type, installed: c.installed };
}
async function invokeWebhook(args = {}) {
  const url = String(args?.url || '').trim();
  const text = String(args?.text ?? '').slice(0, 8000);
  const token = String(args?.token || '').trim();
  if (!url) return { ok: false, error: 'webhook 需要 url' };
  if (!token) return { ok: false, error: 'webhook 需要 token（apiKey 授权）' };
  try {
    const { assertPublicUrl } = await import('../net-guard.js');
    await assertPublicUrl(url);
    const resp = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ text, source: 'aegis-webhook' }), signal: AbortSignal.timeout(10000) });
    const body = (await resp.text()).slice(0, 2000);
    auditLog('connector.invoke', { connectorId: 'webhook', tool: 'send', status: resp.status, bytes: text.length }, { source: 'connector-hub' });
    if (!resp.ok) return { ok: false, error: `webhook HTTP ${resp.status}: ${body.slice(0, 200)}` };
    return { ok: true, result: { action: 'send', status: resp.status, body, connectorId: 'webhook', risk: 'L1' } };
  } catch (err) { return { ok: false, error: 'webhook 调用失败：' + String(err?.message || err).slice(0, 300) }; }
}

export async function invokeConnector(id, action, args = {}) {
  const c = getConnector(id);
  if (!c || !c.installed) return { ok: false, error: '连接器未安装' };
  if (!c.enabled) return { ok: false, error: '连接器未启用' };
  const tool = (c.tools || []).find((t) => t.name === String(action || ''));
  if (!tool) return { ok: false, error: '连接器没有该 action' };
  if (c.auth?.type === 'oauth2' && !(c.id === 'oauth2' && tool.name === 'get')) return { ok: false, error: 'OAuth2 连接器真实授权尚未实现（通用 oauth2 连接器请使用 oauth/start + callback）' };
  if (c.auth?.type === 'oauth2' && c.id === 'oauth2' && tool.name === 'get') {
    const tok = await getOAuthAccessToken(c.id); if (!tok.ok) return { ok: false, error: tok.error };
    const url = String(args?.url || '').trim(); if (!/^https?:\/\//.test(url)) return { ok: false, error: 'OAuth2 get 需要 http(s) url' };
    try {
      const { assertPublicUrl } = await import('../net-guard.js'); await assertPublicUrl(url);
      const resp = await fetch(url, { headers: { Authorization: `Bearer ${tok.token}`, Accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
      const body = (await resp.text()).slice(0, 4000); auditLog('connector.invoke', { connectorId: c.id, tool: tool.name, status: resp.status }, { source: 'connector-hub' });
      if (!resp.ok) return { ok: false, error: `OAuth2 GET HTTP ${resp.status}: ${body.slice(0, 200)}` };
      return { ok: true, result: { action: 'get', status: resp.status, body, connectorId: c.id, risk: tool.risk } };
    } catch (err) { return { ok: false, error: 'OAuth2 GET 失败：' + String(err?.message || err).slice(0, 300) }; }
  }
  if (c.id === 'echo' && tool.name === 'echo') {
    const result = { action: 'echo', text: String(args?.text ?? '').slice(0, 4000), connectorId: c.id, risk: tool.risk };
    auditLog('connector.invoke', { connectorId: c.id, tool: tool.name }, { source: 'connector-hub' });
    return { ok: true, result };
  }
  if (c.id === 'webhook' && tool.name === 'send') {
    return invokeWebhook(args);
  }
  return { ok: false, error: '该 connector 没有真实 handler（protocol mock only）' };
}
export function resetConnectorHubForTests() { cache = null; }
