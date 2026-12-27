// 会话分叉与回滚：基于 turnSnapshots 恢复/复制到某一轮之前的状态
import * as store from '../store.js';
import { clearCheckpoint } from './checkpoint.js';
import { HttpError } from '../util.js';

function snapshotList(conv) {
  return Array.isArray(conv.turnSnapshots) ? conv.turnSnapshots : [];
}

/** 新建分支会话：snapshotIndex 指定从第几轮之前分叉；省略则复制当前完整状态 */
export async function forkConversation(conversationId, { snapshotIndex = null, title } = {}) {
  const src = await store.getConversation(conversationId);
  const snaps = snapshotList(src);
  let messages = structuredClone(src.messages || []);
  let llm = structuredClone(src.llm || []);
  let keptSnapshots = snaps.slice();
  if (snapshotIndex !== null && snapshotIndex !== undefined && snapshotIndex !== '') {
    const idx = Number(snapshotIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx >= snaps.length) throw new HttpError(400, '快照序号无效');
    const snap = snaps[idx];
    messages = messages.slice(0, snap.messagesLen);
    llm = llm.slice(0, snap.llmLen);
    keptSnapshots = snaps.slice(0, idx + 1);
  }
  const baseTitle = String(src.title || '新对话').trim().slice(0, 60);
  const conv = await store.createConversation({ title: String(title || `${baseTitle} · 分支`).slice(0, 80) });
  conv.messages = messages;
  conv.llm = llm;
  conv.llmOverride = src.llmOverride ? structuredClone(src.llmOverride) : undefined;
  if (src.llmOverride) conv.llmOverride = src.llmOverride;
  conv.turnSnapshots = keptSnapshots;
  conv.summary = src.summary || '';
  conv.summaryAt = src.summaryAt || 0;
  conv.stats = src.stats ? { ...structuredClone(src.stats), turns: messages.filter((m) => m.role === 'user').length } : conv.stats;
  await store.saveConversation(conv);
  return conv;
}

/** 回滚会话到 snapshotIndex 对应的“该轮开始前”状态 */
export async function rewindConversation(conversationId, snapshotIndex) {
  const conv = await store.getConversation(conversationId);
  const snaps = snapshotList(conv);
  const idx = Number(snapshotIndex);
  if (!Number.isInteger(idx) || idx < 0 || idx >= snaps.length) throw new HttpError(400, '快照序号无效');
  const snap = snaps[idx];
  conv.messages = (conv.messages || []).slice(0, snap.messagesLen);
  conv.llm = (conv.llm || []).slice(0, snap.llmLen);
  conv.turnSnapshots = snaps.slice(0, idx);
  conv.pendingPlan = null;
  delete conv.summary;
  delete conv.summaryAt;
  await clearCheckpoint(conversationId);
  await store.saveConversation(conv);
  return conv;
}

export async function listSnapshots(conversationId) {
  const conv = await store.getConversation(conversationId);
  return snapshotList(conv).map((s, i) => ({
    index: i,
    at: s.at,
    content: s.content || '',
    messageCount: s.messagesLen,
  }));
}
