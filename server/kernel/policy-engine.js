// 1.0 Kernel contract: PolicyEngine（包装 capabilities/approvals/policy gates/audit）
import { effectivePermissions, needsApproval, classifyToolRisk, requestApproval as requestApprovalRaw, resolveApproval } from '../p0/approvals.js';
import { evaluatePolicyGate } from '../p0/policy-gates.js';
import { recordEvent } from '../p0/trajectory.js';
import { auditLog } from '../p0/audit-log.js';

export function evaluate(action = {}, ctx = {}) {
  const tool = String(action.tool || action.name || '');
  const gate = evaluatePolicyGate(tool);
  const approval = needsApproval(tool, { conversationId: ctx.conversationId, args: action.args });
  const decision = gate.policy === 'deny' || approval.denied ? 'deny' : approval.needed ? 'ask' : 'allow';
  return { decision, tool, risk: classifyToolRisk(tool, action.args), gate, approval, permissions: effectivePermissions() };
}
export function requestApproval(action = {}, ctx = {}) {
  const info = needsApproval(String(action.tool || action.name || ''), { conversationId: ctx.conversationId, args: action.args });
  if (!info.needed) return Promise.resolve({ allowed: true, token: null, reason: info.reason || '' });
  return requestApprovalRaw({ conversationId: ctx.conversationId, tool: action.tool || action.name, args: action.args || {}, risk: info.level, reason: info.reason || '', emit: ctx.emit, signal: ctx.signal });
}
export const requestApprovalFor = requestApproval;
export function decide(id, decision, ctx = {}) { return resolveApproval(id, decision, ctx); }
export function audit(event = {}) {
  try { if (event.conversationId) recordEvent(event.conversationId, event.type || 'audit', event); } catch { /* ignore */ }
  try { auditLog(String(event.type || 'audit'), { ...event, at: Date.now() }, { source: 'kernel' }); } catch { /* ignore */ }
  return { ok: true };
}
