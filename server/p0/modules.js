// 最小模块契约（v0.9.21-alpha.1，对应 1.0 路线 9.5）：manifest + actions + permissions + health + enable/disable + audit
// 仅内置 3 个真实模块（文档/研究/浏览器）；禁用模块会真实阻断其工具，不是 UI 假开关。
import fs from 'node:fs';
import path from 'node:path';
import { getWorkspaceRoot } from './workspace.js';
import { auditLog } from './audit-log.js';
import { withFileLockSync } from './file-lock.js';

export const MODULE_MANIFEST_SCHEMA = 1;

const MODULES = [
  {
    id: 'tool.documents', name: 'Documents', version: '1.0.0-rc.5', kind: 'tool', entry: 'server/tools/docs.js',
    actions: [
      { name: 'create_docx', risk: 'L1' }, { name: 'create_xlsx', risk: 'L1' }, { name: 'create_pptx', risk: 'L1' },
      { name: 'create_pdf', risk: 'L1' }, { name: 'convert_document', risk: 'L2' }, { name: 'doc_find_replace', risk: 'L2' },
      { name: 'docx_blocks', risk: 'L0' }, { name: 'xlsx_edit', risk: 'L1' }, { name: 'pptx_edit', risk: 'L1' },
    ],
    permissions: ['files.write'], health: { type: 'local', check: 'tools-registered' }, configSchema: {},
    builtIn: true, patterns: [/^(create_(docx|xlsx|pptx|pdf|html)|convert_document|doc_|docx_|xlsx_|pptx_|pdf_ops$)/],
  },
  {
    id: 'tool.research', name: 'Research', version: '1.0.0-rc.5', kind: 'tool', entry: 'server/tools/web.js',
    actions: [{ name: 'web_fetch', risk: 'L0' }, { name: 'web_search', risk: 'L0' }],
    permissions: ['network.outbound'], health: { type: 'local', check: 'tools-registered' }, configSchema: {},
    builtIn: true, patterns: [/^(web_fetch|web_search)$/],
  },
  {
    id: 'tool.browser', name: 'Browser', version: '1.0.0-rc.5', kind: 'tool', entry: 'server/tools/browser.js',
    actions: [{ name: 'browser_open', risk: 'L2' }, { name: 'browser_snapshot', risk: 'L0' }, { name: 'browser_click', risk: 'L2' }, { name: 'browser_fill', risk: 'L1' }, { name: 'browser_evaluate', risk: 'L3' }],
    permissions: ['browser.control', 'network.outbound'], health: { type: 'local', check: 'tools-registered' }, configSchema: {},
    builtIn: true, patterns: [/^browser_/],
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
    actions: m.actions, permissions: m.permissions, health: m.health, configSchema: m.configSchema,
    builtIn: true, signature: 'builtin:fromalpha', checksum: '', enabled: enabled[m.id] !== false,
  }));
}
export function getModule(id) { return listModules().find((m) => m.id === String(id || '')) || null; }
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
    state[mod.id] = Boolean(enabled);
    saveState();
    try { auditLog(enabled ? 'module.enable' : 'module.disable', { moduleId: mod.id, name: mod.name, previous: prev, enabled: Boolean(enabled) }, { source: 'module-registry' }); } catch { /* ignore */ }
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
