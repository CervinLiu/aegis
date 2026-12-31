// MCP 动态工具元数据（annotations/来源），供审批风险分层与门禁使用；持久化到 DATA_DIR/mcp-state.json 并加跨进程锁
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from '../util.js';
import { withFileLockSync } from './file-lock.js';
const file = () => path.join(DATA_DIR, 'mcp-state.json');
let meta = new Map();
let loaded = false;
function load() {
  if (loaded) return;
  loaded = true;
  try { const raw = JSON.parse(fs.readFileSync(file(), 'utf8')); const map = new Map(); for (const [k, v] of Object.entries(raw || {})) if (k && v && typeof v === 'object') map.set(k, v); meta = map; } catch { meta = new Map(); }
}
function persist() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    withFileLockSync(file() + '.lock', () => {
      const obj = Object.fromEntries(meta.entries());
      const tmp = `${file()}.${process.pid}.${Date.now().toString(36)}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
      fs.renameSync(tmp, file());
    });
  } catch { /* 状态写失败不影响工具发现 */ }
}
export function setMcpToolMeta(toolName, info) {
  if (!toolName) return; load();
  meta.set(String(toolName), { ...(info || {}) }); persist();
}
export function getMcpToolMeta(toolName) {
  load(); return meta.get(String(toolName)) || null;
}
export function clearMcpToolMeta(prefix = '') {
  load();
  if (!prefix) meta.clear(); else for (const k of [...meta.keys()]) if (k.startsWith(prefix)) meta.delete(k);
  persist();
}
export function listMcpToolMeta() {
  load(); return [...meta.entries()].map(([name, info]) => ({ name, ...info }));
}
export function resetMcpStateCacheForTests() { loaded = false; meta = new Map(); }
