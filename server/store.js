// 会话存储：每个会话一个 JSON 文件，包含前端展示消息（messages）与模型上下文消息（llm）
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  CONVERSATIONS_DIR,
  HttpError,
  readJson,
  writeJsonAtomic,
} from './util.js';
import { ensureSessionWorkspace } from './p0/workspace.js';
import { withFileLock } from './p0/file-lock.js';
import { withStateTransaction } from './p0/state-tx.js';

const MAX_CONTEXT_CHARS = 100000; // 送给模型的历史上下文上限（字符数）

/** P1-5：按会话 ID 的进程内互斥队列（HTTP/调度器/心跳/渠道/eval 共用同一把锁） */
const conversationLocks = new Map();
export function withConversationLock(id, fn) {
  const key = String(id || '');
  const prev = conversationLocks.get(key) || Promise.resolve();
  // 进程内队列（prev）+ 跨进程文件锁：HTTP/调度器/心跳/eval 多进程同时写同一会话也不丢更新
  const run = prev.then(async () => withFileLock(path.join(CONVERSATIONS_DIR, `${key}.lock`), async () => fn(), { staleMs: 30000, heartbeatMs: 5000, timeoutMs: 60000 }), fn);
  const next = run.then(() => undefined, () => undefined);
  conversationLocks.set(key, next);
  next.finally(() => { if (conversationLocks.get(key) === next) conversationLocks.delete(key); }).catch(() => {});
  return run;
}

export function newId(prefix) {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
}

function convFile(id) {
  if (!/^c_[a-zA-Z0-9]+$/.test(id)) throw new HttpError(400, '非法的会话 ID');
  return path.join(CONVERSATIONS_DIR, `${id}.json`);
}
function sidecarFile(id, kind) { return path.join(CONVERSATIONS_DIR, `${id}.${kind}.jsonl`); }
function metaLogFile(id) { return path.join(CONVERSATIONS_DIR, `${id}.meta.jsonl`); }
async function readLastMeta(id) {
  try {
    const raw = await fs.promises.readFile(metaLogFile(id), 'utf8');
    const lines = raw.split('\n').filter(Boolean);
    if (lines.length) return JSON.parse(lines[lines.length - 1]);
  } catch { /* ignore */ }
  return null;
}
async function readSidecar(file) {
  try {
    const raw = await fs.promises.readFile(file, 'utf8');
    const out = [];
    for (const line of raw.split('\n')) { if (!line.trim()) continue; try { out.push(JSON.parse(line)); } catch { /* ignore corrupt */ } }
    return out;
  } catch { return []; }
}
function isJsonPrefix(prev, next) {
  if (prev.length > next.length) return false;
  for (let i = 0; i < prev.length; i += 1) if (JSON.stringify(prev[i]) !== JSON.stringify(next[i])) return false;
  return true;
}
async function appendSidecar(file, prev, next, tx = null) {
  if (isJsonPrefix(prev, next)) {
    const delta = next.slice(prev.length);
    if (delta.length) { const body = delta.map((x) => JSON.stringify(x)).join('\n') + '\n'; if (tx) await tx.append(file, body); else await fs.promises.appendFile(file, body, 'utf8'); }
    return;
  }
  // 非追加变更（rewind/fork/编辑/裁剪）：原子重写侧边日志
  const body = next.map((x) => JSON.stringify(x)).join('\n') + (next.length ? '\n' : '');
  if (tx) { await tx.write(file, body); return; }
  const tmp = `${file}.${process.pid}.${Date.now().toString(36)}.tmp`;
  await fs.promises.writeFile(tmp, body, 'utf8');
  await fs.promises.rename(tmp, file);
}

export async function listConversations() {
  let files = [];
  try {
    files = await fs.promises.readdir(CONVERSATIONS_DIR);
  } catch {
    return [];
  }
  const items = [];
  for (const file of files) {
    if (!file.endsWith('.json')) continue;
    let conv = await readJson(path.join(CONVERSATIONS_DIR, file), null);
    if (!conv) continue;
    const metaLatest = await readLastMeta(conv.id);
    if (metaLatest) conv = { ...conv, ...metaLatest };
    items.push({
      id: conv.id,
      title: conv.title || '新对话',
      createdAt: conv.createdAt || 0,
      updatedAt: conv.updatedAt || 0,
      messageCount: Number(conv.messageCount ?? (conv.messages || []).length) || 0,
      projectId: conv.projectId || '',
      projectName: conv.projectName || '',
    });
  }
  items.sort((a, b) => b.updatedAt - a.updatedAt);
  return items;
}

export async function createConversation({ title, kind = 'chat', parentSessionId = '', readOnly = false } = {}) {
  const now = Date.now();
  const conv = {
    id: newId('c'),
    title: title?.trim() || '新对话',
    kind: ['chat', 'ask'].includes(kind) ? kind : 'chat',
    parentSessionId: String(parentSessionId || '').slice(0, 80),
    readOnly: Boolean(readOnly || kind === 'ask'),
    createdAt: now,
    updatedAt: now,
    messages: [],
    llm: [],
    stats: {
      turns: 0,
      steps: 0,
      modelCalls: 0,
      promptTokens: 0,
      completionTokens: 0,
      cachedTokens: 0,
      totalTokens: 0,
      estimated: false,
      contextChars: 0,
      contextWindow: 128000,
      durationMs: 0,
      updatedAt: Date.now(),
    },
  };
  ensureSessionWorkspace(conv.id);
  await writeJsonAtomic(convFile(conv.id), conv);
  return conv;
}

export async function getConversation(id) {
  const abs = convFile(id);
  const conv = await readJson(abs, null);
  if (!conv) throw new HttpError(404, '会话不存在');
  if (conv.storageVersion === 2) {
    conv.messages = await readSidecar(sidecarFile(id, 'messages'));
    conv.llm = await readSidecar(sidecarFile(id, 'llm'));
  }
  const metaLatest = await readLastMeta(id);
  if (metaLatest && metaLatest.storageVersion === 2) {
    const keepMessages = conv.messages; const keepLlm = conv.llm;
    Object.assign(conv, metaLatest);
    conv.messages = keepMessages; conv.llm = keepLlm;
  }
  conv.messages ||= [];
  conv.llm ||= [];
  if (!conv.stats) {
    conv.stats = {
      turns: 0,
      steps: 0,
      modelCalls: 0,
      promptTokens: 0,
      completionTokens: 0,
      cachedTokens: 0,
      totalTokens: 0,
      estimated: false,
      contextChars: 0,
      contextWindow: 128000,
      durationMs: 0,
      updatedAt: Date.now(),
    };
  }
  return conv;
}

/** P2-10：把超限的旧回合归档，避免会话 JSON 无界增长；保留最近的 user/assistant/tool 完整配对 */
async function trimConversationHistory(conv) {
  const MAX_LLM_ENTRIES = 1500;
  const MAX_LLM_CHARS = 2 * 1000 * 1000;
  const MAX_UI_MESSAGES = 5000;
  const llm = Array.isArray(conv.llm) ? conv.llm : [];
  const llmChars = llm.reduce((n, m) => n + JSON.stringify(m || {}).length, 0);
  const removedLlm = [];
  if (llm.length > MAX_LLM_ENTRIES || llmChars > MAX_LLM_CHARS) {
    let drop = 0;
    while (drop < llm.length && (llm.length - drop > MAX_LLM_ENTRIES || llmChars > MAX_LLM_CHARS)) {
      drop += 1;
      // 对齐到下一个 user 消息边界，保留 assistant/tool 配对
      while (drop < llm.length && llm[drop]?.role !== 'user') drop += 1;
    }
    removedLlm.push(...llm.slice(0, drop));
    conv.llm = llm.slice(drop);
    conv.llmCharsAfterTrim = undefined;
  }
  const msgs = Array.isArray(conv.messages) ? conv.messages : [];
  const removedMsgs = [];
  if (msgs.length > MAX_UI_MESSAGES) {
    removedMsgs.push(...msgs.slice(0, msgs.length - MAX_UI_MESSAGES));
    conv.messages = msgs.slice(msgs.length - MAX_UI_MESSAGES);
  }
  if (removedLlm.length || removedMsgs.length) {
    try {
      const archive = convFile(conv.id).replace(/\.json$/, '.archive.jsonl');
      const lines = [];
      for (const m of removedLlm) lines.push(JSON.stringify({ kind: 'llm', archivedAt: Date.now(), message: m }));
      for (const m of removedMsgs) lines.push(JSON.stringify({ kind: 'message', archivedAt: Date.now(), message: m }));
      await fs.promises.appendFile(archive, lines.join('\n') + '\n', 'utf8');
    } catch { /* 归档失败不阻塞保存 */ }
  }
}

export async function saveConversation(conv) {
  conv.updatedAt = Date.now();
  await trimConversationHistory(conv);
  const messages = Array.isArray(conv.messages) ? conv.messages : [];
  const llm = Array.isArray(conv.llm) ? conv.llm : [];
  const prevMessages = await readSidecar(sidecarFile(conv.id, 'messages'));
  const prevLlm = await readSidecar(sidecarFile(conv.id, 'llm'));
  const meta = { ...conv, storageVersion: 2, messageCount: messages.length, llmCount: llm.length, metaSeq: (Number(conv.metaSeq) || 0) + 1 };
  delete meta.messages; delete meta.llm;
  const snapKeys = ['title', 'summary', 'summaryAt', 'llmOverride', 'goal', 'verifier', 'pendingPlan', 'projectId', 'projectName', 'projectRoot', 'kind', 'parentSessionId', 'readOnly', 'status'];
  let oldSnap = {};
  try { oldSnap = JSON.parse(await fs.promises.readFile(convFile(conv.id), 'utf8')); } catch { /* ignore */ }
  const changed = !oldSnap.storageVersion || snapKeys.some((k) => JSON.stringify(oldSnap[k] ?? null) !== JSON.stringify(meta[k] ?? null));
  const files = [sidecarFile(conv.id, 'messages'), sidecarFile(conv.id, 'llm'), metaLogFile(conv.id), convFile(conv.id)];
  await withStateTransaction(files, async (tx) => {
    await appendSidecar(sidecarFile(conv.id, 'messages'), prevMessages, messages, tx);
    await appendSidecar(sidecarFile(conv.id, 'llm'), prevLlm, llm, tx);
    await tx.append(metaLogFile(conv.id), JSON.stringify(meta) + '\n');
    if (changed) await tx.write(convFile(conv.id), JSON.stringify(meta, null, 2));
  });
  conv.metaSeq = meta.metaSeq;
  return conv;
}

export async function deleteConversation(id) {
  const abs = convFile(id);
  const files = [abs, sidecarFile(id, 'messages'), sidecarFile(id, 'llm'), metaLogFile(id), abs.replace(/\.json$/, '.archive.jsonl')];
  await withStateTransaction(files, async (tx) => { for (const file of files) await tx.remove(file); });
}

export async function renameConversation(id, title) {
  const conv = await getConversation(id);
  conv.title = String(title || '').trim().slice(0, 80) || '新对话';
  await saveConversation(conv);
  return conv;
}

export function makeUserMessage(content, attachments = []) {
  return {
    id: newId('m'),
    role: 'user',
    content,
    attachments: attachments.map((a) => ({ path: a.path, name: a.name })),
    createdAt: Date.now(),
  };
}

export function makeAssistantMessage() {
  return {
    id: newId('m'),
    role: 'assistant',
    content: '',
    toolCalls: [],
    files: [],
    createdAt: Date.now(),
  };
}

/**
 * 追加一条用户输入并同步记录到 llm 上下文。
 * 附件说明会作为用户消息的一部分交给模型（文件本体通过 read_file 工具读取）。
 */
export function appendUserTurn(conv, { content, attachments = [] }) {
  const uiMessage = makeUserMessage(content, attachments);
  conv.messages.push(uiMessage);

  let llmContent = content;
  if (attachments.length) {
    const lines = attachments.map((a) => `- ${a.name}（路径：${a.path}）`).join('\n');
    llmContent += `\n\n[用户上传了以下附件，可用 read_file 工具读取]\n${lines}`;
  }
  conv.llm.push({ role: 'user', content: llmContent });

  // 首次对话自动生成标题
  if ((conv.title || '新对话') === '新对话') {
    const firstLine = content.replace(/\s+/g, ' ').trim().slice(0, 24);
    if (firstLine) conv.title = firstLine;
  }
  return uiMessage;
}

/** 保证上下文不超过上限：从最早的消息开始整组丢弃（保留 system） */
export function buildLlmMessages(systemPrompt, conv, maxChars = MAX_CONTEXT_CHARS) {
  const messages = [{ role: 'system', content: systemPrompt }, ...conv.llm];
  let total = JSON.stringify(messages).length;
  if (total <= maxChars) return messages;

  let start = 1;
  while (start < messages.length - 2 && total > maxChars) {
    // 丢弃到下一个 user 消息为止，保证 assistant/tool 配对完整
    let next = start + 1;
    while (next < messages.length && messages[next].role !== 'user') next += 1;
    total -= JSON.stringify(messages.slice(start, next)).length;
    start = next;
  }
  const trimmed = [messages[0], ...messages.slice(start)];
  return trimmed;
}
