// 最小模块契约（v0.9.21-alpha.1，对应 1.0 路线 9.5）：manifest + actions + permissions + health + enable/disable + audit
// 仅内置 3 个真实模块（文档/研究/浏览器）；禁用模块会真实阻断其工具，不是 UI 假开关。
import fs from 'node:fs';
import path from 'node:path';
import { getWorkspaceRoot } from './workspace.js';
import { auditLog } from './audit-log.js';
import { withFileLockSync } from './file-lock.js';

export const MODULE_MANIFEST_SCHEMA = 1;
export const LAYER_POLICY = {
  control: { allowed: ['read', 'write', 'execute'], approval: 'action' },
  execution: { allowed: ['read', 'write', 'execute'], approval: 'action' },
  data: { allowed: ['read'], approval: 'L0' },
  external: { allowed: ['read', 'write', 'publish', 'execute'], approval: 'L3', defaultEnabled: false },
};
/** 模块 manifest 分层校验：数据层不能 write/publish；外接层默认 disabled；执行层必须有 actions/health */
export function validateModuleManifest(m) {
  const errors = [];
  if (!m || typeof m !== 'object') return ['manifest 必须是对象'];
  const rule = LAYER_POLICY[m.layer]; if (!rule) errors.push('layer 必须是 control/execution/data/external');
  if (!Array.isArray(m.capabilities) || !m.capabilities.length) errors.push('capabilities 不能为空');
  if (rule && Array.isArray(m.capabilities)) for (const c of m.capabilities) if (!rule.allowed.includes(c)) errors.push(`layer ${m.layer} 不允许 capability ${c}`);
  if (!m.auth || !['none', 'oauth2', 'apiKey'].includes(m.auth.type)) errors.push('auth.type 必须是 none/oauth2/apiKey');
  if (!Array.isArray(m.actions) || !m.actions.length) errors.push('actions 不能为空');
  if (!m.health || !m.health.check) errors.push('health.check 缺失');
  return errors;
}
export function moduleApprovalFor(m, actionRisk) {
  const rule = LAYER_POLICY[m.layer];
  if (!rule) return 'L3';
  if (rule.approval === 'L0') return 'L0';
  if (rule.approval === 'L3') return 'L3';
  return String(actionRisk || m.risk || 'L1');
}

const MODULES = [
  {
    id: 'tool.documents', name: 'Documents', version: '1.0.0-rc.31', kind: 'tool', entry: 'server/tools/docs.js', layer: 'execution', capabilities: ['read', 'write', 'execute'], auth: { type: 'none' }, risk: 'L1', signature: 'builtin:fromalpha', checksum: '',
    actions: [
      { name: 'create_docx', risk: 'L1' }, { name: 'create_xlsx', risk: 'L1' }, { name: 'create_pptx', risk: 'L1' },
      { name: 'create_pdf', risk: 'L1' }, { name: 'convert_document', risk: 'L2' }, { name: 'doc_find_replace', risk: 'L2' },
      { name: 'docx_blocks', risk: 'L0' }, { name: 'xlsx_edit', risk: 'L1' }, { name: 'pptx_edit', risk: 'L1' },
    ],
    permissions: ['files.write'], health: { type: 'local', check: 'tools-registered' }, configSchema: {},
    builtIn: true, patterns: [/^(create_(docx|xlsx|pptx|pdf|html)|convert_document|doc_|docx_|xlsx_|pptx_|pdf_ops$)/],
  },
  {
    id: 'tool.research', name: 'Research', version: '1.0.0-rc.31', kind: 'tool', entry: 'server/tools/web.js', layer: 'data', capabilities: ['read'], auth: { type: 'none' }, risk: 'L0', signature: 'builtin:fromalpha', checksum: '',
    actions: [{ name: 'web_fetch', risk: 'L0' }, { name: 'web_search', risk: 'L0' }],
    permissions: ['network.outbound'], health: { type: 'local', check: 'tools-registered' }, configSchema: {},
    builtIn: true, patterns: [/^(web_fetch|web_search)$/],
  },
  {
    id: 'tool.browser', name: 'Browser', version: '1.0.0-rc.31', kind: 'tool', entry: 'server/tools/browser.js', layer: 'execution', capabilities: ['read', 'execute'], auth: { type: 'none' }, risk: 'L2', signature: 'builtin:fromalpha', checksum: '',
    actions: [{ name: 'browser_open', risk: 'L2' }, { name: 'browser_snapshot', risk: 'L0' }, { name: 'browser_click', risk: 'L2' }, { name: 'browser_fill', risk: 'L1' }, { name: 'browser_evaluate', risk: 'L3' }],
    permissions: ['browser.control', 'network.outbound'], health: { type: 'local', check: 'tools-registered' }, configSchema: {},
    builtIn: true, patterns: [/^browser_/],
  },
  {
    id: 'data.workspace', name: 'Workspace Data', version: '1.0.0-rc.31', kind: 'datasource', entry: 'server/tools/files.js',
    layer: 'data', capabilities: ['read'], auth: { type: 'none' }, risk: 'L0', signature: 'builtin:fromalpha', checksum: '',
    actions: [{ name: 'read_file', risk: 'L0' }, { name: 'list_files', risk: 'L0' }, { name: 'local_search', risk: 'L0' }],
    permissions: ['files.read'], health: { type: 'local', check: 'tools-registered' }, configSchema: {},
    builtIn: true, patterns: [/^(read_file|list_files|local_search)$/],
  },
];

function stateFile() { return path.join(getWorkspaceRoot(), 'config', 'modules.json'); }
let stateCache = null;
function loadState() {
  // 每次读盘：多进程/本进程 API 修改后不会因旧缓存丢更新
  try {
    const raw = JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
    stateCache = raw && typeof raw === 'object' && raw.enabled && typeof raw.enabled === 'object' ? raw.enabled : {};
  } catch { stateCache = {}; }
  return stateCache;
}
function saveState() {
  try {
    fs.mkdirSync(path.dirname(stateFile()), { recursive: true });
    fs.writeFileSync(stateFile(), JSON.stringify({ version: 1, enabled: (stateCache || loadState()), updatedAt: Date.now() }, null, 2), 'utf8');
  } catch { /* 状态写入失败不影响当前进程内存状态 */ }
}
export function resetModuleStateForTests() { stateCache = null; }

export function listModules() {
  const enabled = loadState();
  return MODULES.map((m) => ({
    schema: MODULE_MANIFEST_SCHEMA, id: m.id, name: m.name, version: m.version, kind: m.kind, entry: m.entry,
    layer: m.layer, capabilities: m.capabilities, auth: m.auth, risk: m.risk,
    actions: m.actions, permissions: m.permissions, health: m.health, configSchema: m.configSchema,
    builtIn: true, signature: m.signature || 'builtin:fromalpha', checksum: m.checksum || '', enabled: enabled[m.id] !== false,
  }));
}
export function getModule(id) { return listModules().find((m) => m.id === String(id || '')) || null; }
export function findModuleByTool(toolName) { const n = String(toolName || ''); return MODULES.find((m) => (m.patterns || []).some((re) => re.test(n))) || null; }
export function moduleHealth(id) {
  const m = getModule(id);
  if (!m) return { ok: false, error: '模块不存在' };
  return { ok: true, moduleId: m.id, healthy: m.enabled === true, enabled: m.enabled, checks: [{ name: m.health.check, ok: m.enabled === true }, { name: 'actions', ok: Array.isArray(m.actions) && m.actions.length > 0, count: m.actions.length }], permissions: m.permissions };
}
export function setModuleEnabled(id, enabled) {
  const mod = MODULES.find((m) => m.id === String(id || ''));
  if (!mod) return { ok: false, message: '模块不存在' };
  return withFileLockSync(stateFile() + '.lock', () => {
    const state = loadState();
    const prev = state[mod.id] !== false;
    const rule = LAYER_POLICY[mod.layer] || {};
    if (enabled && rule.defaultEnabled === false && !state[`${mod.id}.authCompleted`]) return { ok: false, message: `${mod.layer} 层模块默认禁用，需先完成授权` };
    state[mod.id] = Boolean(enabled);
    saveState();
    try { auditLog(enabled ? 'module.enable' : 'module.disable', { moduleId: mod.id, name: mod.name, layer: mod.layer, capabilities: mod.capabilities, auth: mod.auth?.type, previous: prev, enabled: Boolean(enabled) }, { source: 'module-registry' }); } catch { /* ignore */ }
    return { ok: true, id: mod.id, enabled: Boolean(enabled) };
  });
}
/** 工具执行前的模块开关门禁；返回 null 表示允许 */
export function moduleBlockingTool(toolName) {
  const name = String(toolName || '');
  const enabled = loadState();
  for (const m of MODULES) {
    if (enabled[m.id] === false && m.patterns.some((re) => re.test(name))) return m;
  }
  return null;
}
