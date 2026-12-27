// 持久子代理/团队代理控制工具（v0.9.6）
import { spawnAgent, listAgents, sendAgentMessage, waitAgent, interruptAgent, agentSummary, getAgent, listAgentInteractions, respondAgentInteraction } from '../p0/agents.js';

function fmt(a) {
  if (!a) return '';
  return `${a.name}（${a.id}｜角色 ${a.role}｜${a.status}｜会话 ${a.conversationId}｜轮次 ${a.turns}）${a.lastResult ? `\n最近结果：${a.lastResult.slice(0, 1200)}` : ''}${a.lastError ? `\n错误：${a.lastError.slice(0, 300)}` : ''}`;
}

export default [
  {
    name: 'subagent_spawn',
    description: '启动一个持久子代理（独立会话、可后续继续对话、后台运行）。支持 role=general/explore/review/research/plan（后四者只读）、name、apiId/model 覆盖模型、wait=true 等待首轮结果。默认立即返回 agent id/name；用 wait_agent 等待、send_message 继续。',
    parameters: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: '首轮任务指令' },
        name: { type: 'string', description: '可选名称（唯一）' },
        role: { type: 'string', enum: ['general', 'explore', 'review', 'research', 'plan'] },
        apiId: { type: 'string', description: '可选：模型 API 配置 id' },
        model: { type: 'string', description: '可选：模型名' },
        wait: { type: 'boolean', description: '是否等待首轮完成（默认 false）' },
      },
      required: ['prompt'],
    },
    async execute(args = {}, context = {}) {
      const parent = context.conversation || {};
      const depth = Number(parent.subagentDepth) || 0;
      try {
        const a = await spawnAgent({ name: args.name, prompt: args.prompt, role: args.role, apiId: args.apiId, model: args.model, parentConversationId: context.conversationId || parent.id || '', parentDepth: depth, parentAgentId: parent.parentAgentId || '', wait: Boolean(args.wait) });
        return { ok: true, result: `已启动子代理：${fmt(a)}`, data: { agent: a } };
      } catch (err) {
        return { ok: false, result: '启动子代理失败：' + String(err?.message || err) };
      }
    },
  },
  {
    name: 'list_agents',
    description: '列出子代理（默认仅当前会话的子代理；all=true 列出全部），显示状态、角色、会话与最近结果。',
    parameters: { type: 'object', properties: { all: { type: 'boolean' } } },
    async execute(args = {}, context = {}) {
      const list = await listAgents({ all: Boolean(args.all), parentConversationId: context.conversationId || '' });
      const own = list.length ? list : await listAgents({ all: true });
      return { ok: true, result: own.length ? own.map(fmt).join('\n\n') : '（没有子代理）', data: { agents: own } };
    },
  },
  {
    name: 'send_message',
    description: '向持久子代理发送后续消息（按 name 或 id）。若它正在运行则排队；空闲/失败/中断时立即开始新一轮。',
    parameters: { type: 'object', properties: { agent: { type: 'string', description: '子代理 name 或 id' }, message: { type: 'string' } }, required: ['agent', 'message'] },
    async execute(args = {}) {
      try {
        const r = await sendAgentMessage({ agent: args.agent, message: args.message });
        return { ok: true, result: `${r.queued ? '已排队（子代理正在运行）' : '已发送并开始执行'}：${fmt(r.agent)}`, data: r };
      } catch (err) { return { ok: false, result: '发送失败：' + String(err?.message || err) }; }
    },
  },
  {
    name: 'wait_agent',
    description: '等待持久子代理完成当前轮次（或队列清空时状态变为 idle/failed/interrupted），返回最终结果；超时返回当前状态。',
    parameters: { type: 'object', properties: { agent: { type: 'string', description: '子代理 name 或 id' }, timeoutMs: { type: 'number' } }, required: ['agent'] },
    async execute(args = {}) {
      try {
        const a = await waitAgent({ agent: args.agent, timeoutMs: args.timeoutMs });
        return { ok: a.status !== 'failed', result: fmt(a), data: { agent: a } };
      } catch (err) { return { ok: false, result: '等待失败：' + String(err?.message || err) }; }
    },
  },
  {
    name: 'agent_interactions',
    description: '列出后台持久子代理待处理的审批/提问（approval_required / ask_user）。用 agent_respond 批准/拒绝/回答；否则 10 分钟后超时自动拒绝/空回答。',
    parameters: { type: 'object', properties: { agent: { type: 'string', description: '可选：只看某个子代理' }, all: { type: 'boolean' } } },
    async execute(args = {}) {
      const list = listAgentInteractions({ agentId: args.agent || '', all: args.all !== false });
      return { ok: true, result: list.length ? list.map((r) => `- ${r.id} [${r.kind}] ${r.agentName} ${r.kind === 'approval' ? `${r.tool}（${r.risk}）：${r.argsPreview}` : r.question}`).join('\n') : '（没有待处理的子代理审批/提问）', data: { interactions: list } };
    },
  },
  {
    name: 'agent_respond',
    description: '处理后台子代理的待审批/提问：decision=approve/deny 或 answer=<回答>。用于让团队/后台代理继续执行需要确认的操作。',
    parameters: { type: 'object', properties: { id: { type: 'string' }, decision: { type: 'string', enum: ['approve', 'deny'] }, answer: { type: 'string' } }, required: ['id'] },
    async execute(args = {}, context = {}) {
      if (context.human !== true) return { ok: false, result: 'agent_respond 仅允许人类 API 调用；模型/side-effect 工具不能批准其他会话的审批' };
      try {
        const r = respondAgentInteraction({ id: args.id, decision: args.decision, answer: args.answer });
        return { ok: true, result: `已处理 ${r.kind} ${r.id}（${r.kind === 'approval' ? (r.decision === 'deny' ? '已拒绝' : '已批准') : '已回答'}）`, data: r };
      } catch (err) { return { ok: false, result: '处理失败：' + String(err?.message || err) }; }
    },
  },
  {
    name: 'interrupt_agent',
    description: '中断持久子代理当前轮次（并默认清空排队消息）。',
    parameters: { type: 'object', properties: { agent: { type: 'string' }, clearQueue: { type: 'boolean' } }, required: ['agent'] },
    async execute(args = {}) {
      try {
        const r = await interruptAgent({ agent: args.agent, clearQueue: args.clearQueue !== false });
        return { ok: true, result: `已中断：${fmt(r.agent)}`, data: r };
      } catch (err) { return { ok: false, result: '中断失败：' + String(err?.message || err) }; }
    },
  },
];
