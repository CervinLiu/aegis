// Agent Teams 共享任务板（v0.9.6）：持久化到 workspace/teams/tasks.json
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { getWorkspaceRoot } from './workspace.js';
import { withFileLock } from './file-lock.js';

const STATUSES = ['pending', 'in_progress', 'completed', 'blocked', 'cancelled'];
const PRIORITIES = ['low', 'normal', 'high', 'urgent'];
function file() { return path.join(getWorkspaceRoot(), 'teams', 'tasks.json'); }
let chain = Promise.resolve();
async function load() {
  try {
    const raw = JSON.parse(await fs.readFile(file(), 'utf8'));
    return Array.isArray(raw?.tasks) ? raw.tasks : [];
  } catch { return []; }
}
async function save(tasks) {
  chain = chain.then(async () => {
    try {
      const f = file();
      await fs.mkdir(path.dirname(f), { recursive: true });
      const tmp = `${f}.${process.pid}.${Date.now().toString(36)}.tmp`;
      await fs.writeFile(tmp, JSON.stringify({ version: 1, tasks }, null, 2), 'utf8');
      await fs.rename(tmp, f);
    } catch { /* ignore */ }
  }).catch(() => {});
  await chain;
}

export async function listTeamTasks({ status = '', assignee = '', limit = 200 } = {}) {
  const tasks = await load();
  return tasks
    .filter((t) => (!status || t.status === status) && (!assignee || t.assignee === assignee))
    .slice(0, Math.max(1, Math.min(1000, Number(limit) || 200)))
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.createdAt - b.createdAt);
}

export async function getTeamTask(id) {
  return (await load()).find((t) => t.id === String(id)) || null;
}

export async function createTeamTask({ title = '', description = '', assignee = '', priority = 'normal', dependsOn = [], tags = [], createdBy = '', status = 'pending' } = {}) {
  const t = String(title || '').trim();
  if (!t) throw new Error('title 不能为空');
  const st = STATUSES.includes(String(status)) ? String(status) : 'pending';
  if (st === 'in_progress' && !String(assignee || '').trim()) throw new Error('in_progress 任务需要 assignee');
  return withFileLock(path.join(getWorkspaceRoot(), 'teams', 'tasks.lock'), async () => {
  const tasks = await load();
  const task = {
    id: 'task_' + crypto.randomBytes(4).toString('hex'),
    title: t.slice(0, 200),
    description: String(description || '').slice(0, 4000),
    status: st,
    assignee: String(assignee || '').slice(0, 80),
    priority: PRIORITIES.includes(String(priority)) ? String(priority) : 'normal',
    dependsOn: Array.isArray(dependsOn) ? dependsOn.map(String) : [],
    tags: Array.isArray(tags) ? tags.map(String).slice(0, 12) : [],
    createdBy: String(createdBy || '').slice(0, 80),
    createdAt: Date.now(),
    updatedAt: Date.now(),
    order: tasks.length,
    result: '',
    notes: '',
  };
  for (const d of task.dependsOn) if (!tasks.some((x) => x.id === d)) throw new Error('依赖任务不存在：' + d);
  tasks.push(task);
  await save(tasks);
  return task;
  });
}


/** 原子认领：文件锁内检查 pending 且依赖完成；同一 task 只能被一个进程/代理认领 */
export async function claimTeamTask({ taskId = '', assignee = '', agentId = '' } = {}) {
  const who = String(assignee || agentId || '').trim();
  if (!who) return { ok: false, reason: 'missing_assignee' };
  const lock = path.join(getWorkspaceRoot(), 'teams', 'tasks.lock');
  return withFileLock(lock, async () => {
    const tasks = await load();
    let t = taskId ? tasks.find((x) => x.id === String(taskId)) : tasks.find((x) => x.status === 'pending' && !x.assignee && !(x.dependsOn || []).some((d) => tasks.find((y) => y.id === d)?.status !== 'completed'));
    if (!t) return { ok: false, reason: 'no_claimable_task' };
    if (t.status !== 'pending') return { ok: false, reason: 'not_pending', task: t };
    if ((t.dependsOn || []).some((d) => tasks.find((y) => y.id === d)?.status !== 'completed')) return { ok: false, reason: 'dependency_not_completed', task: t };
    t.status = 'in_progress'; t.assignee = who; t.updatedAt = Date.now(); t.claimedAt = Date.now();
    await save(tasks);
    return { ok: true, task: t };
  });
}

export async function updateTeamTask(id, patch = {}) {
  return withFileLock(path.join(getWorkspaceRoot(), 'teams', 'tasks.lock'), async () => {
  const tasks = await load();
  const t = tasks.find((x) => x.id === String(id));
  if (!t) throw new Error('任务不存在：' + String(id));
  if (patch.status !== undefined) {
    if (!STATUSES.includes(String(patch.status))) throw new Error('无效状态：' + patch.status);
    t.status = String(patch.status);
  }
  if (patch.title !== undefined) t.title = String(patch.title).slice(0, 200);
  if (patch.description !== undefined) t.description = String(patch.description).slice(0, 4000);
  if (patch.assignee !== undefined) t.assignee = String(patch.assignee || '').slice(0, 80);
  if (patch.priority !== undefined) t.priority = PRIORITIES.includes(String(patch.priority)) ? String(patch.priority) : t.priority;
  if (patch.dependsOn !== undefined) {
    t.dependsOn = Array.isArray(patch.dependsOn) ? patch.dependsOn.map(String) : [];
    for (const d of t.dependsOn) if (!tasks.some((x) => x.id === d)) throw new Error('依赖任务不存在：' + d);
  }
  if (patch.tags !== undefined) t.tags = Array.isArray(patch.tags) ? patch.tags.map(String).slice(0, 12) : t.tags;
  if (patch.result !== undefined) t.result = String(patch.result || '').slice(0, 8000);
  if (patch.notes !== undefined) t.notes = String(patch.notes || '').slice(0, 4000);
  if (patch.status === 'in_progress' && !t.assignee) throw new Error('in_progress 任务需要 assignee');
  if (patch.status === 'completed') {
    const missing = (t.dependsOn || []).filter((d) => tasks.find((x) => x.id === d)?.status !== 'completed');
    if (missing.length && !patch.force) throw new Error('依赖任务未完成：' + missing.join(', '));
  }
  t.updatedAt = Date.now();
  await save(tasks);
  return t;
  });
}

export async function teamBoardSummary({ all = true } = {}) {
  const tasks = await listTeamTasks({ limit: 500 });
  if (!tasks.length) return '（团队任务板为空）';
  return tasks.map((t) => `- ${t.id} [${t.status}${t.assignee ? ' @' + t.assignee : ''}] ${t.title}${t.priority !== 'normal' ? `（${t.priority}）` : ''}${t.dependsOn?.length ? ` 依赖:${t.dependsOn.join(',')}` : ''}${t.result ? ` 结果:${String(t.result).replace(/\s+/g, ' ').slice(0, 120)}` : ''}`).join('\n');
}


/** 团队自动派发（v0.9.7+）：把 pending 且依赖满足的任务交给已有/新建的持久子代理，可选等待完成 */
export async function dispatchTeamTasks({ context = {}, maxTasks = 5, wait = true, timeoutMs = 180000, spawnWorkers = true } = {}) {
  const { listAgents, spawnAgent, sendAgentMessage, waitAgent, getAgent } = await import('./agents.js');
  const tasks = await load();
  const agents = await listAgents({ all: true });
  const assigned = [];
  let made = 0;
  for (const t of tasks) {
    if (made >= maxTasks) break;
    if (t.status !== 'pending') continue;
    const deps = (t.dependsOn || []).map((id) => tasks.find((x) => x.id === id));
    if (deps.some((d) => d && d.status !== 'completed')) continue;
    let worker = t.assignee ? agents.find((a) => a.name === t.assignee || a.id === t.assignee) : null;
    if (!worker && spawnWorkers) {
      const name = (t.assignee || `team-worker-${tasks.indexOf(t) + 1}`).replace(/[^\w\u4e00-\u9fa5.-]/g, '-').slice(0, 60);
      const existing = await getAgent(name);
      if (existing) worker = existing; else worker = await spawnAgent({ name, prompt: '', role: 'general', parentConversationId: context.conversationId || '', parentDepth: Number(context.conversation?.subagentDepth) || 0, idle: true }).catch(() => null);
      if (!worker) continue;
      // spawnAgent 要求非空 prompt，这里改为直接创建后发送任务；若失败则跳过
    }
    if (!worker) continue;
    const prompt = `【团队任务 ${t.id}】${t.title}\n${t.description || ''}\n\n请独立完成该任务；完成后调用 team_task_update 把 status 设为 completed，并填写 result；若被阻塞设 blocked 并写 notes。`;
    try {
      if (worker.status === 'running') continue;
      if (!t.assignee) { t.assignee = worker.name; }
      t.status = 'in_progress'; t.updatedAt = Date.now();
      await save(tasks);
      await sendAgentMessage({ agent: worker.id, message: prompt });
      assigned.push({ taskId: t.id, title: t.title, agent: worker.name, agentId: worker.id });
      made += 1;
    } catch { /* skip */ }
  }
  const waited = [];
  if (wait && assigned.length) {
    for (const a of assigned) {
      try { const agent = await waitAgent({ agent: a.agentId, timeoutMs }); waited.push({ agent: a.agent, status: agent.status, lastResult: String(agent.lastResult || '').slice(0, 500) }); } catch { /* ignore */ }
    }
  }
  const latest = await load();
  return { assigned, waited, board: latest.map((t) => ({ id: t.id, title: t.title, status: t.status, assignee: t.assignee, result: t.result })) };
}
