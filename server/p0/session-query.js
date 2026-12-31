// 会话检索与事件追踪（v0.9.6）：跨会话搜索消息 + 轨迹事件 trace；只读
import fs from 'node:fs/promises';
import path from 'node:path';
import { listConversations, getConversation } from '../store.js';
import { CONVERSATIONS_DIR } from '../util.js';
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


/** P1-01：事件级上下文检索——当前会话的 flow 事件（user/tool/thinking/approval/verification）与归档消息，带 seq/citation */
export async function searchContextEvents({ conversationId = '', query = '', limit = 20, includeArchive = true } = {}) {
  const id = String(conversationId || '').trim();
  const q = String(query || '').trim();
  if (!id) throw new Error('conversationId 不能为空');
  if (!q) throw new Error('query 不能为空');
  const max = Math.max(1, Math.min(100, Number(limit) || 20));
  const events = await readTrajectory(id, { limit: 2000 });
  const hits = [];
  for (const e of events) {
    const text = JSON.stringify(e);
    if (!text.toLowerCase().includes(q.toLowerCase())) continue;
    hits.push({ source: 'event', conversationId: id, seq: e.seq, event: e.event || '', ts: e.ts || 0, segmentId: e.segmentId || '', snippet: snip(text, q, 110), citation: `${id}#event:${e.seq}` });
    if (hits.length >= max * 3) break;
  }
  if (includeArchive) {
    try {
      const raw = await fs.readFile(path.join(CONVERSATIONS_DIR, `${id}.archive.jsonl`), 'utf8');
      const lines = raw.split('\n').filter(Boolean);
      for (let i = 0; i < lines.length; i += 1) {
        let rec; try { rec = JSON.parse(lines[i]); } catch { continue; }
        const content = String(rec?.message?.content ?? '');
        if (!content.toLowerCase().includes(q.toLowerCase())) continue;
        hits.push({ source: 'archive', conversationId: id, seq: i + 1, event: rec.kind || 'archive', ts: rec.archivedAt || 0, segmentId: 'archive', snippet: snip(content, q, 110), citation: `${id}#archive:${i + 1}` });
        if (hits.length >= max * 3) break;
      }
    } catch { /* no archive */ }
  }
  return { conversationId: id, query: q, total: hits.length, hits: hits.slice(0, max) };
}
