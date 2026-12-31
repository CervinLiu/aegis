// AgentGroup 成员工具：agent 之间可在群线程发言/读取（不直接操作别的 agent 私有会话）
import { getGroup, listGroupMessages, postGroupMessage } from '../p0/groups.js';
function memberOf(g, context) {
  const cid = String(context.conversationId || context.conversation?.id || '');
  return (g.members || []).find((m) => m.conversationId === cid) || null;
}
export default [
  {
    name: 'group_info',
    description: '读取当前 AgentGroup 的成员/任务（只读）。参数 groupId 可省略，若 system 提示里有群组则自动识别。',
    parameters: { type: 'object', properties: { groupId: { type: 'string' } } },
    async execute(args = {}) {
      try { const g = await getGroup(String(args.groupId || '')); return { ok: true, result: `群组 ${g.name}（${g.id}）成员：${g.members.map((m) => `${m.name}(${m.role})`).join('、')}；任务 ${g.tasks.length}`, data: g }; } catch (err) { return { ok: false, result: '读取群组失败：' + String(err?.message || err) }; }
    },
  },
  {
    name: 'group_messages',
    description: '读取 AgentGroup 群线程最近消息（只读），用于 agent 之间基于同一线程协作。',
    parameters: { type: 'object', properties: { groupId: { type: 'string' }, limit: { type: 'number' } }, required: ['groupId'] },
    async execute(args = {}) {
      try { const list = await listGroupMessages(String(args.groupId || ''), { limit: args.limit || 50 }); return { ok: true, result: list.length ? list.map((m) => `- [${m.sender}] ${m.content}`).join('\n') : '（群线程暂无消息）', data: { messages: list } }; } catch (err) { return { ok: false, result: '读取群消息失败：' + String(err?.message || err) }; }
    },
  },
  {
    name: 'group_send_message',
    description: '以当前成员身份在 AgentGroup 群线程发言（agent-to-agent 通信）。成员身份来自 conversationId；非成员拒绝。',
    parameters: { type: 'object', properties: { groupId: { type: 'string' }, content: { type: 'string' }, mentions: { type: 'array', items: { type: 'string' } }, threadId: { type: 'string' }, artifactRefs: { type: 'array', items: { type: 'string' } } }, required: ['groupId', 'content'] },
    async execute(args = {}, context = {}) {
      try {
        const g = await getGroup(String(args.groupId || ''));
        const m = memberOf(g, context);
        if (!m) return { ok: false, result: '当前会话不是该群成员，拒绝发言' };
        const rec = await postGroupMessage(g.id, { sender: m.name, content: args.content, mentions: args.mentions, threadId: args.threadId, artifactRefs: args.artifactRefs });
        return { ok: true, result: `已以 ${m.name} 在群 ${g.name} 发言（${rec.id}）`, data: rec };
      } catch (err) { return { ok: false, result: '群发言失败：' + String(err?.message || err) }; }
    },
  },
];
