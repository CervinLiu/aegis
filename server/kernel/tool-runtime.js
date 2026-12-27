// 1.0 Kernel contract: ToolRuntime（列表/元数据/受控执行；真实委托 executeTool）
import { ALL_TOOLS, executeTool, getToolNames } from '../tools/index.js';
import { classifyToolRisk } from '../p0/approvals.js';
import { gateForTool } from '../p0/policy-gates.js';
import { isReadOnlyTool, isParallelSafeTool } from '../tools/index.js';

export function list(filter = {}) {
  const all = [...ALL_TOOLS];
  return all.filter((t) => (!filter.name || t.name === filter.name)).map((t) => ({
    name: t.name, schema: t.parameters || { type: 'object', properties: {} },
    risk: classifyToolRisk(t.name), gates: [gateForTool(t.name)],
    readOnly: isReadOnlyTool(t.name), parallelSafe: isParallelSafeTool(t.name),
    idempotent: isReadOnlyTool(t.name), timeoutMs: 120000, outputBudget: 24000,
    description: String(t.description || '').slice(0, 400),
  }));
}
export function execute(call = {}, ctx = {}) {
  const name = String(call.name || '');
  if (!getToolNames().includes(name)) return Promise.resolve({ ok: false, result: `未注册工具：${name}` });
  return executeTool(name, call.args && typeof call.args === 'object' ? call.args : {}, ctx);
}
