// 启动自动恢复：扫描 running/interrupted 的会话 checkpoint，重新进入 AgentLoop 续跑（skipUserTurn，不重复用户消息）
import { listPendingCheckpoints, checkpointSummary } from './checkpoint.js';
import { recordEvent } from './trajectory.js';

function isResumable(cp) {
  return cp && ['running', 'interrupted'].includes(String(cp.status || '')) && cp.conversationId;
}

export async function autoResumePending({ max = 5, signal = null } = {}) {
  if (process.env.AEGIS_AUTO_RESUME === '0') return { ok: true, resumed: 0, skipped: 'disabled' };
  const store = await import('../store.js');
  const { runAgentTurn } = await import('../agent.js');
  const cps = (await listPendingCheckpoints()).filter(isResumable).slice(0, Math.max(1, Number(max) || 5));
  const results = [];
  for (const cp of cps) {
    const id = cp.conversationId;
    try {
      const conv = await store.getConversation(id);
      if (!conv) continue;
      recordEvent(id, 'auto_resume_start', { checkpointRound: cp.round || 0, lastTool: cp.lastTool || '' });
      const msg = await runAgentTurn({
        conversation: conv,
        content: '',
        attachments: [],
        skipUserTurn: true,
        signal,
        systemContext: `【自动续跑】进程重启后检测到未完成的 checkpoint，请从中断处继续完成原始任务，不要重复已完成的步骤。\n${checkpointSummary(cp)}`,
      });
      recordEvent(id, 'auto_resume_done', { chars: String(msg?.content || '').length });
      results.push({ conversationId: id, ok: true });
    } catch (err) {
      try { recordEvent(id, 'auto_resume_failed', { message: String(err?.message || err).slice(0, 300) }); } catch { /* ignore */ }
      results.push({ conversationId: id, ok: false, error: String(err?.message || err).slice(0, 300) });
    }
  }
  return { ok: results.every((r) => r.ok), resumed: results.filter((r) => r.ok).length, results };
}
