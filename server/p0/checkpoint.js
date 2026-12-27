// 会话执行检查点：每轮工具后落盘，进程中断/达轮数上限后可续跑
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { getWorkspaceRoot, ensureSessionWorkspace } from './workspace.js';

function safeId(conversationId) {
  if (!conversationId || !/^[a-zA-Z0-9_-]+$/.test(String(conversationId))) return null;
  return String(conversationId);
}

export function checkpointFile(conversationId) {
  const id = safeId(conversationId);
  if (!id) throw new Error('非法的会话 ID');
  ensureSessionWorkspace(id);
  return path.join(getWorkspaceRoot(), 'memory', 'conversations', id, 'checkpoint.json');
}

export async function writeCheckpoint(conversationId, data = {}) {
  const id = safeId(conversationId);
  if (!id) return null;
  const file = checkpointFile(id);
  const payload = {
    conversationId: id,
    status: data.status || 'running',
    round: Number(data.round) || 0,
    maxRounds: Number(data.maxRounds) || 0,
    model: data.model || '',
    updatedAt: Date.now(),
    startedAt: data.startedAt || Date.now(),
    lastUserContent: String(data.lastUserContent || '').slice(0, 1000),
    assistantPreview: String(data.assistantPreview || '').slice(0, 2000),
    files: Array.isArray(data.files) ? data.files.slice(0, 50) : [],
    todos: Array.isArray(data.todos) ? data.todos.slice(0, 50) : [],
    lastTool: data.lastTool || '',
    note: String(data.note || '').slice(0, 500),
  };
  try {
    await fsp.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify(payload, null, 2), 'utf8');
    await fsp.rename(tmp, file);
  } catch {
    /* checkpoint 失败不影响主流程 */
  }
  return payload;
}

export async function readCheckpoint(conversationId) {
  const id = safeId(conversationId);
  if (!id) return null;
  try {
    const raw = await fsp.readFile(checkpointFile(id), 'utf8');
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object') return null;
    return data;
  } catch {
    return null;
  }
}

export async function clearCheckpoint(conversationId) {
  const id = safeId(conversationId);
  if (!id) return;
  try {
    await fsp.unlink(checkpointFile(id));
  } catch {
    /* ignore */
  }
}

/** 列出未完成/中断的会话检查点（启动检测用） */
export async function listPendingCheckpoints() {
  const root = path.join(getWorkspaceRoot(), 'memory', 'conversations');
  const out = [];
  let dirs = [];
  try {
    dirs = await fsp.readdir(root, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const d of dirs) {
    if (!d.isDirectory()) continue;
    const data = await readCheckpoint(d.name);
    if (data && !['completed', 'cleared'].includes(String(data.status))) out.push(data);
  }
  return out;
}

export function checkpointSummary(data) {
  if (!data) return '';
  const lines = [
    `会话 ${data.conversationId} 上次执行中断：状态=${data.status}，第 ${data.round || 0}/${data.maxRounds || '?'} 轮`,
    data.lastUserContent ? `原始任务：${String(data.lastUserContent).slice(0, 300)}` : '',
    data.lastTool ? `最后一次工具调用：${data.lastTool}` : '',
    data.note ? `备注：${data.note}` : '',
  ].filter(Boolean);
  return lines.join('\n');
}
