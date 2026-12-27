// MCP 动态工具元数据（annotations/来源），供审批风险分层与门禁使用
const meta = new Map();

export function setMcpToolMeta(toolName, info) {
  if (!toolName) return;
  meta.set(String(toolName), { ...(info || {}) });
}

export function getMcpToolMeta(toolName) {
  return meta.get(String(toolName)) || null;
}

export function clearMcpToolMeta(prefix = '') {
  if (!prefix) { meta.clear(); return; }
  for (const k of [...meta.keys()]) if (k.startsWith(prefix)) meta.delete(k);
}

export function listMcpToolMeta() {
  return [...meta.entries()].map(([name, info]) => ({ name, ...info }));
}
