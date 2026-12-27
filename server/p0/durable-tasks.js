// 统一 durable task 存储/协调（v0.9.19+）：Agent turn / 审批等待 / 子代理 / scheduler run 共用同一任务表
// 状态机与字段见 server/p0/durable-task-schema.js 与 docs/durable-task-schema.md
import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR } from '../util.js';
import { createRequire } from 'node:module';
import { withFileLock } from './file-lock.js';
import { DURABLE_TASK_VERSION, TASK_STATES, TERMINAL_STATES, canTransition, normalizeDurableTask, validateDurableTask } from './durable-task-schema.js';

const file = () => path.join(DATA_DIR, 'durable', 'tasks.json');
const MAX_TASKS = 2000;
let writeChain = Promise.resolve();

async function readStoreFile(f) {
  const raw = JSON.parse(await fs.readFile(f, 'utf8'));
  if (!raw || !Array.isArray(raw.tasks)) throw new Error('durable tasks 格式非法');
  return raw.tasks;
}
async function load() {
  const f = file();
  try { return await readStoreFile(f); } catch (err) {
    if (err?.code === 'ENOENT') return [];
    // P1-6：读失败/解析失败不当作空状态；先尝试 .bak 恢复，绝不让下一次写入覆盖旧任务
    try {
      const recovered = await readStoreFile(f + '.bak');
      await fs.copyFile(f + '.bak', f).catch(() => {});
      return recovered;
    } catch (bakErr) {
      if (bakErr?.code === 'ENOENT') throw new Error('durable tasks 读取失败，且没有可用备份：' + String(err?.message || err));
      throw new Error('durable tasks 与备份均无法读取，拒绝写入：' + String(err?.message || err));
    }
  }
}
async function save(tasks) {
  const dir = path.dirname(file());
  await fs.mkdir(dir, { recursive: true });
  try { await fs.copyFile(file(), file() + '.bak'); } catch (e) { if (e?.code !== 'ENOENT') throw e; }
  const tmp = `${file()}.${process.pid}.${Date.now().toString(36)}.tmp`;
  await fs.writeFile(tmp, JSON.stringify({ version: 1, tasks, savedAt: Date.now() }, null, 2), 'utf8');
  await fs.rename(tmp, file());
}
function prune(tasks) {
  if (tasks.length <= MAX_TASKS) return tasks;
  // 保留非终态 + 最新终态任务
  const active = tasks.filter((t) => !TERMINAL_STATES.has(t.status));
  const terminal = tasks.filter((t) => TERMINAL_STATES.has(t.status)).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  const keep = Math.max(0, MAX_TASKS - active.length);
  return [...active, ...terminal.slice(0, keep)].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}
function withStore(fn) {
  const run = writeChain.then(async () => withFileLock(path.join(DATA_DIR, 'durable', 'tasks.lock'), async () => {
    const tasks = await load();
    const result = await fn(tasks);
    await save(prune(tasks));
    return result;
  }));
  writeChain = run.catch(() => {});
  return run;
}
async function readStore() { await writeChain.catch(() => {}); return load(); }

/** 创建统一任务（幂等：同 idempotencyKey 返回已有任务） */
export async function createTask(input = {}) {
  return withStore(async (tasks) => {
    const key = String(input.idempotencyKey || '').trim();
    if (key) {
      const existing = tasks.find((t) => t.idempotencyKey === key);
      if (existing) return existing;
    }
    const id = String(input.id || '').trim();
    if (id) {
      const sameId = tasks.find((t) => t.id === id);
      if (sameId) return sameId;
    }
    const task = normalizeDurableTask(input);
    const v = validateDurableTask(task);
    if (!v.ok) throw new Error('durable task 非法：' + v.errors.join('; '));
    tasks.push(task);
    return task;
  });
}

export async function getTask(id) {
  const tasks = await readStore();
  return tasks.find((t) => t.id === String(id || '')) || null;
}

export async function listTasks({ kind = '', status = '', conversationId = '', scheduleId = '', limit = 100 } = {}) {
  const tasks = await readStore();
  return tasks
    .filter((t) => (!kind || t.kind === kind) && (!status || t.status === status) && (!conversationId || t.conversationId === String(conversationId)) && (!scheduleId || t.scheduleId === String(scheduleId)))
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    .slice(0, Math.max(1, Math.min(1000, Number(limit) || 100)));
}

function mergePatch(task, patch = {}) {
  const next = { ...task, ...patch };
  if (patch.checkpoint && typeof patch.checkpoint === 'object') next.checkpoint = { ...(task.checkpoint || {}), ...patch.checkpoint };
  if (patch.outputs && typeof patch.outputs === 'object') next.outputs = { ...(task.outputs || {}), ...patch.outputs };
  if (patch.inputs && typeof patch.inputs === 'object') next.inputs = { ...(task.inputs || {}), ...patch.inputs };
  next.updatedAt = Date.now();
  return next;
}
function validateOrThrow(task) {
  const v = validateDurableTask(task);
  if (!v.ok) throw new Error('durable task 非法：' + v.errors.join('; '));
  return task;
}

/** 状态迁移（会校验 canTransition） */
export async function transitionTask(id, to, patch = {}) {
  return withStore(async (tasks) => {
    const idx = tasks.findIndex((t) => t.id === String(id || ''));
    if (idx < 0) throw new Error('任务不存在：' + String(id));
    const cur = tasks[idx];
    if (cur.status === to) {
      const next = mergePatch(cur, patch);
      tasks[idx] = validateOrThrow(next);
      return tasks[idx];
    }
    if (!canTransition(cur.status, to)) throw new Error(`非法任务状态迁移：${cur.status} → ${to}（${cur.id}）`);
    const next = mergePatch(cur, { ...patch, status: to });
    if (TERMINAL_STATES.has(to)) next.finishedAt = Number(patch.finishedAt) || Date.now();
    if (to !== 'interrupted') next.waitingOn = patch.waitingOn === undefined ? null : patch.waitingOn;
    tasks[idx] = validateOrThrow(next);
    return tasks[idx];
  });
}

/** 更新字段（不改 status；如果 patch 带不同 status 则走 transitionTask） */
export async function updateTask(id, patch = {}) {
  return withStore(async (tasks) => {
    const idx = tasks.findIndex((t) => t.id === String(id || ''));
    if (idx < 0) throw new Error('任务不存在：' + String(id));
    const cur = tasks[idx];
    const want = patch.status && patch.status !== cur.status ? patch.status : '';
    if (want) {
      if (!canTransition(cur.status, want)) throw new Error(`非法任务状态迁移：${cur.status} → ${want}（${cur.id}）`);
      const next = mergePatch(cur, { ...patch, status: want });
      if (TERMINAL_STATES.has(want)) next.finishedAt = Number(patch.finishedAt) || Date.now();
      if (!['waiting_approval', 'waiting_input', 'waiting_subagent'].includes(want)) next.waitingOn = patch.waitingOn === undefined ? null : patch.waitingOn;
      tasks[idx] = validateOrThrow(next);
    } else {
      const next = mergePatch(cur, patch);
      tasks[idx] = validateOrThrow(next);
    }
    return tasks[idx];
  });
}

/** 结束为终态/中断；若当前已是终态则只补证据不改变状态 */
export async function finishTask(id, status, patch = {}) {
  return withStore(async (tasks) => {
    const idx = tasks.findIndex((t) => t.id === String(id || ''));
    if (idx < 0) throw new Error('任务不存在：' + String(id));
    const cur = tasks[idx];
    if (cur.status === status) { tasks[idx] = validateOrThrow(mergePatch(cur, patch)); return tasks[idx]; }
    if (TERMINAL_STATES.has(cur.status)) { tasks[idx] = validateOrThrow(mergePatch(cur, patch)); return tasks[idx]; }
    if (!canTransition(cur.status, status)) throw new Error(`非法任务结束迁移：${cur.status} → ${status}（${cur.id}）`);
    const next = mergePatch(cur, { ...patch, status });
    next.waitingOn = null;
    if (TERMINAL_STATES.has(status)) next.finishedAt = Number(patch.finishedAt) || Date.now();
    tasks[idx] = validateOrThrow(next);
    return tasks[idx];
  });
}


/** 重试：interrupted 复用原任务转 pending；failed/cancelled 创建幂等派生任务（key 固定，重复调用不重复建） */
export async function retryTask(id) {
  const tasks = await readStore();
  const t = tasks.find((x) => x.id === String(id || ''));
  if (!t) return { ok: false, error: '任务不存在' };
  if (t.status === 'interrupted' && canTransition(t.status, 'pending')) {
    const next = await transitionTask(t.id, 'pending', { error: '', attempts: (t.attempts || 0) + 1 });
    return { ok: true, task: next, resumed: true };
  }
  if (!['failed', 'cancelled'].includes(t.status)) return { ok: false, error: `当前状态不可重试：${t.status}` };
  const key = `${t.idempotencyKey || t.id}:retry:${(t.attempts || 0) + 1}`;
  const existing = tasks.find((x) => x.idempotencyKey === key);
  if (existing) return { ok: true, task: existing, reused: true };
  const next = await createTask({
    kind: t.kind, conversationId: t.conversationId, scheduleId: t.scheduleId, agentId: t.agentId, parentId: t.parentId,
    rootId: t.rootId || t.id, idempotencyKey: key, attempts: (t.attempts || 0) + 1,
    status: 'pending', inputs: { ...(t.inputs || {}), retryOf: t.id }, tags: [...(t.tags || []), 'retry'],
  });
  return { ok: true, task: next, retriedOf: t.id };
}

/** 启动恢复：把上次进程遗留的 running/waiting_* 任务标为 interrupted（可续跑） */
export async function recoverInterruptedTasks({ all = false, staleMs = 15 * 60 * 1000, now = Date.now() } = {}) {
  return withStore(async (tasks) => {
    let recovered = 0; const ids = [];
    for (const t of tasks) {
      if (!['running', 'waiting_approval', 'waiting_input', 'waiting_subagent'].includes(t.status)) continue;
      if (!all && now - Number(t.updatedAt || 0) < staleMs) continue;
      t.checkpoint = { ...(t.checkpoint || {}), recoveredFromStatus: t.status, recoveredAt: now };
      t.status = 'interrupted';
      t.waitingOn = null;
      t.updatedAt = now;
      t.error = t.error || '进程重启/租约过期，任务中断，等待恢复';
      validateOrThrow(t);
      recovered += 1; ids.push(t.id);
    }
    return { recovered, ids };
  });
}

export async function taskSummary() {
  const tasks = await readStore();
  const byStatus = {}; const byKind = {};
  for (const t of tasks) { byStatus[t.status] = (byStatus[t.status] || 0) + 1; byKind[t.kind] = (byKind[t.kind] || 0) + 1; }
  return { total: tasks.length, byStatus, byKind, terminal: tasks.filter((t) => TERMINAL_STATES.has(t.status)).length };
}

export async function resetDurableTasksForTests() {
  await writeChain.catch(() => {});
  try { await fs.rm(file(), { force: true }); } catch { /* ignore */ }
}
export { TASK_STATES, TERMINAL_STATES, canTransition, DURABLE_TASK_VERSION };
