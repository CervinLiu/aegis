// 会话检索/轨迹工具（v0.9.6）
import { searchSessions, traceSession } from '../p0/session-query.js';

export default [
  {
    name: 'session_search',
    description: '跨会话搜索历史消息，返回 conversationId/标题/消息 id/角色/片段与引用（只读）。',
    parameters: { type: 'object', properties: { query: { type: 'string' }, limit: { type: 'number' } }, required: ['query'] },
    async execute(args = {}) {
      try {
        const r = await searchSessions({ query: args.query, limit: args.limit });
        return { ok: true, result: r.hits.length ? r.hits.map((h) => `- [${h.role}] ${h.title}（${h.conversationId}#${h.messageId}）：${h.snippet}`).join('\n') : '（没有找到匹配会话消息）', data: r };
      } catch (err) { return { ok: false, result: '会话搜索失败：' + String(err?.message || err) }; }
    },
  },
  {
    name: 'session_trace',
    description: '读取某个会话的轨迹事件（工具/审批/策略/验证等，带 seq 序号），可按事件类型过滤（只读）。',
    parameters: { type: 'object', properties: { conversationId: { type: 'string' }, event: { type: 'string' }, limit: { type: 'number' } }, required: ['conversationId'] },
    async execute(args = {}) {
      try {
        const r = await traceSession({ conversationId: args.conversationId, event: args.event || '', limit: args.limit });
        return { ok: true, result: r.events.length ? r.events.map((e) => `#${e.seq} ${new Date(e.ts).toLocaleString()} ${e.event} ${JSON.stringify(Object.fromEntries(Object.entries(e).filter(([k]) => !['ts', 'event', 'seq'].includes(k)))).slice(0, 300)}`).join('\n') : '（没有轨迹事件）', data: r };
      } catch (err) { return { ok: false, result: '轨迹读取失败：' + String(err?.message || err) }; }
    },
  },
];
