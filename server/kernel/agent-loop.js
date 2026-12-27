// 1.0 Kernel contract: AgentLoop（包装 runAgentTurn + 取消/恢复入口）
import { runAgentTurn } from '../agent.js';
import { getConversation } from '../store.js';
import { readCheckpoint as readCp } from '../p0/checkpoint.js';

const activeTurns = new Map();
export async function run(turn = {}, ctx = {}) {
  const conversation = turn.conversation || (turn.conversationId ? await getConversation(turn.conversationId) : null);
  if (!conversation) throw new Error('AgentLoop.run 需要 conversation 或 conversationId');
  const controller = ctx.controller || new AbortController();
  activeTurns.set(conversation.id, controller);
  try {
    const out = await runAgentTurn({
      conversation, content: turn.content || '', attachments: turn.attachments || [], emit: ctx.emit || (() => {}), signal: controller.signal,
      systemContext: turn.systemContext || '', skipUserTurn: turn.skipUserTurn === true, role: turn.role || 'chat', readOnly: turn.readOnly === true,
    });
    return { conversationId: conversation.id, message: out, status: 'completed' };
  } finally { activeTurns.delete(conversation.id); }
}
export async function cancel(turnId) {
  const c = activeTurns.get(String(turnId || ''));
  if (c) { try { c.abort(new Error('用户取消')); } catch { /* ignore */ } return { ok: true }; }
  return { ok: false, message: '没有正在运行的 turn' };
}
export async function resume(turnId, ctx = {}) {
  const conversation = await getConversation(String(turnId || ''));
  const cp = await readCp(conversation.id).catch(() => null);
  if (!cp) return { ok: false, message: '没有可续跑检查点' };
  const out = await run({ conversation, content: '', skipUserTurn: true, systemContext: `【续跑任务】\n${cp.status || ''}`, ...ctx }, ctx);
  return { ok: true, ...out, checkpoint: cp };
}
