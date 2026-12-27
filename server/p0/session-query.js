// 会话检索与事件追踪（v0.9.6）：跨会话搜索消息 + 轨迹事件 trace；只读
import { listConversations, getConversation } from '../store.js';
import { readTrajectory } from './trajectory.js';

function snip(text, q, radius = 90) {
  const src = String(text || '').replace(/\s+/g, ' ');
  const idx = src.toLowerCase().indexOf(String(q).toLowerCase());
  if (idx < 0) return src.slice(0, radius * 2);
  const start = Math.max(0, idx - radius);
  return (start > 0 ? '…' : '') + src.slice(start, idx + String(q).length + radius) + (idx + String(q).length + radius < src.length ? '…' : '');
}

/** 跨会话搜索消息（返回引用：conversationId/title/messageId/role/snippet） */
export async function searchSessions({ query = '', limit = 20 } = {}) {
  const q = String(query || '').trim();
  if (!q) throw new Error('query 不能为空');
  const max = Math.max(1, Math.min(100, Number(limit) || 20));
  const list = await listConversations();
  const sorted = [...list].sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0)).slice(0, 200);
  const hits = [];
  for (const meta of sorted) {
    let conv;
    try { conv = await getConversation(meta.id); } catch { continue; }
    for (const m of conv.messages || []) {
      const text = typeof m.content === 'string' ? m.content : JSON.stringify(m.content ?? '');
      if (!text.toLowerCase().includes(q.toLowerCase())) continue;
      hits.push({
        conversationId: conv.id, title: conv.title || '(无标题)', messageId: m.id || '', role: m.role || '', createdAt: m.createdAt || conv.createdAt || 0,
        snippet: snip(text, q), citation: `${conv.id}#${m.id || ''}`,
      });
      if (hits.length >= max * 3) break;
    }
    if (hits.length >= max * 3) break;
  }
  return { query: q, total: hits.length, hits: hits.slice(0, max) };
}

/** 读取某个会话的轨迹事件（含事件序号/类型/时间） */
export async function traceSession({ conversationId = '', event = '', limit = 200 } = {}) {
  const id = String(conversationId || '').trim();
  if (!id) throw new Error('conversationId 不能为空');
  let conv = null;
  try { conv = await getConversation(id); } catch { /* ignore */ }
  const events = await readTrajectory(id, { limit: Math.min(1000, Math.max(1, Number(limit) || 200)) });
  const filtered = events.map((e, i) => ({ seq: i + 1, ...e })).filter((e) => !event || e.event === String(event));
  return { conversationId: id, title: conv?.title || '', total: events.length, events: filtered };
}
