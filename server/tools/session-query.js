// 会话检索/轨迹工具（v0.9.6）
import { searchSessions, traceSession, searchContextEvents } from '../p0/session-query.js';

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
  {
    name: 'context_search',
    description: '事件级上下文检索：搜索当前会话的 flow 事件（用户/工具/审批/思考/验证）与归档消息，返回 seq/segment/citation（只读，覆盖当前上下文与归档，不依赖压缩摘要）。',
    parameters: { type: 'object', properties: { query: { type: 'string' }, conversationId: { type: 'string' }, limit: { type: 'number' }, includeArchive: { type: 'boolean' }, mode: { type: 'string', enum: ['lexical', 'semantic', 'hybrid', 'vector', 'embedding', 'word2vec', 'provider'] } }, required: ['query'] },
    async execute(args = {}, context = {}) {
      try {
        const r = await searchContextEvents({ conversationId: args.conversationId || context.conversationId || context.conversation?.id || '', query: args.query, limit: args.limit, includeArchive: args.includeArchive !== false, mode: args.mode || 'lexical' });
        return { ok: true, result: r.hits.length ? r.hits.map((h) => `- [${h.source}/${h.event}] ${h.citation} ${new Date(h.ts).toLocaleString()}：${h.snippet}`).join('\n') : '（没有找到匹配上下文事件）', data: r };
      } catch (err) { return { ok: false, result: '上下文检索失败：' + String(err?.message || err) }; }
    },
  },
];
