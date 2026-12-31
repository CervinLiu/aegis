// Durable task 状态机（P0）：任务/步骤/checkpoint/产物引用持久化，支持中断后从最后 checkpoint 恢复、跳过已完成步骤
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { getWorkspaceRoot } from './workspace.js';
import { withFileLock } from './file-lock.js';

const TASK_VERSION = 1;

function tasksDir() { return path.join(getWorkspaceRoot(), 'tasks'); }
function archiveDir() { return path.join(tasksDir(), 'artifacts'); }
export function taskFilePath(id) { return path.join(tasksDir(), `${String(id).replace(/[^A-Za-z0-9_.-]/g, '_')}.json`); }
function artifactPath(taskId, stepId) { return path.join(archiveDir(), `${String(taskId).replace(/[^A-Za-z0-9_.-]/g, '_')}--${String(stepId).replace(/[^A-Za-z0-9_.-]/g, '_')}.json`); }

function newId() { return 'task_' + Date.now().toString(36) + '_' + crypto.randomBytes(3).toString('hex'); }

function safeJson(v, max = 8000) {
  if (v === undefined || v === null) return '';
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s.length > max ? s.slice(0, max) + `…（共 ${s.length} 字符）` : s;
}

export class DurableTaskStore {
  constructor() {
    this.cache = new Map();
  }

  defaultSteps(scheduleId, steps = []) {
    return (steps || []).map((s) => ({
      id: String(s.id),
      type: String(s.type || ''),
      status: 'pending',
      attempts: 0,
      startedAt: 0,
      endedAt: 0,
      durationMs: 0,
      error: '',
      idempotencyKey: String(s.idempotencyKey || `${scheduleId || 'task'}:${s.id}`),
      irreversible: Boolean(s.irreversible),
      outputRef: '',
      outputPreview: '',
      dataPreview: '',
      files: [],
      childTaskIds: [],
    }));
  }

  createTask({ id, kind = 'scheduler_run', scheduleId = '', runId = '', title = '', steps = [], payload = null, parentTaskId = '', meta = {} } = {}) {
    const now = Date.now();
    const task = {
      id: id || newId(),
      version: TASK_VERSION,
      kind,
      title: String(title || '任务').slice(0, 120),
      scheduleId: scheduleId || '',
      runId: runId || '',
      parentTaskId: parentTaskId || '',
      childTaskIds: [],
      status: 'queued',
      createdAt: now,
      updatedAt: now,
      payload: payload || null,
      steps: this.defaultSteps(scheduleId, steps),
      completedSteps: 0,
      attempts: 0,
      cancelReason: '',
      lastError: '',
      checkpoint: null,
      history: [],
      meta: meta || {},
    };
    this.cache.set(task.id, task);
    return task;
  }

  get(id) {
    return this.cache.get(String(id)) || null;
  }

  load(id) {
    const key = String(id);
    if (this.cache.has(key)) return this.cache.get(key);
    try {
      const raw = JSON.parse(fs.readFileSync(taskFilePath(key), 'utf8'));
      if (raw && raw.id) {
        this.cache.set(raw.id, raw);
        return raw;
      }
    } catch { /* ignore */ }
    return null;
  }

  async save(task) {
    if (!task) return;
    task.updatedAt = Date.now();
    this.cache.set(task.id, task);
    const file = taskFilePath(task.id);
    await fsp.mkdir(path.dirname(file), { recursive: true });
    await withFileLock(file + '.lock', async () => {
      const tmp = `${file}.${process.pid}.${Date.now().toString(36)}.tmp`;
      await fsp.writeFile(tmp, JSON.stringify(task, null, 2), 'utf8');
      await fsp.rename(tmp, file);
    });
  }

  listPersisted() {
    let names = [];
    try { names = fs.readdirSync(tasksDir()).filter((n) => n.endsWith('.json')); } catch { return []; }
    const out = [];
    for (const n of names) {
      try {
        const raw = JSON.parse(fs.readFileSync(path.join(tasksDir(), n), 'utf8'));
        if (raw && raw.id) {
          this.cache.set(raw.id, raw);
          out.push(raw);
        }
      } catch { /* ignore broken */ }
    }
    return out;
  }

  staleCache() {
    this.cache.clear();
  }

  async setStatus(task, status, { note = '', reason = '', error = '' } = {}) {
    task.status = status;
    if (error) task.lastError = String(error).slice(0, 1000);
    if (reason) task.cancelReason = String(reason).slice(0, 300);
    this.recordCheckpoint(task, { reason: reason || status, checkpointId: task.checkpoint?.id, note: note || '' });
    await this.save(task);
    return task;
  }

  recordCheckpoint(task, { reason = 'checkpoint', note = '', checkpointId = '' } = {}) {
    const completed = task.steps.filter((s) => s.status === 'success').map((s) => s.id);
    const current = task.steps.find((s) => s.status === 'running')?.id || '';
    const cp = {
      id: checkpointId || `cp_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`,
      at: Date.now(),
      reason: String(reason).slice(0, 80),
      note: String(note || '').slice(0, 300),
      completedSteps: completed,
      currentStep: current,
    };
    task.checkpoint = cp;
    if (!Array.isArray(task.history)) task.history = [];
    task.history.push(cp);
    if (task.history.length > 100) task.history = task.history.slice(-100);
    task.completedSteps = completed.length;
    return cp;
  }

  async markStep(task, stepId, patch = {}) {
    const step = task.steps.find((s) => s.id === String(stepId));
    if (!step) throw new Error(`任务 ${task.id} 缺少步骤 ${stepId}`);
    Object.assign(step, patch);
    step.endedAt = step.endedAt || Date.now();
    task.updatedAt = Date.now();
    await this.save(task);
    return step;
  }

  /** 写入步骤产物（大结果放 artifact，任务文件里只存引用与摘要） */
  async writeArtifact(task, stepId, { output, data, files, attempts, error } = {}) {
    const file = artifactPath(task.id, stepId);
    await fsp.mkdir(path.dirname(file), { recursive: true });
    const payload = {
      taskId: task.id,
      stepId,
      output: output === undefined ? '' : output,
      data: data === undefined ? null : data,
      files: Array.isArray(files) ? files : [],
      attempts: Number(attempts) || 0,
      error: String(error || ''),
      at: Date.now(),
    };
    await withFileLock(file + '.lock', async () => { await fsp.writeFile(file, JSON.stringify(payload, null, 2), 'utf8'); });
    return `tasks/artifacts/${path.basename(file)}`;
  }

  async readArtifact(ref) {
    if (!ref) return null;
    const rel = String(ref).replace(/^tasks\//, '');
    const abs = path.join(tasksDir(), rel);
    try {
      return JSON.parse(await fsp.readFile(abs, 'utf8'));
    } catch {
      return null;
    }
  }

  async readStepOutput(task, stepId) {
    const step = task.steps.find((s) => s.id === String(stepId));
    if (!step?.outputRef) return null;
    return this.readArtifact(step.outputRef);
  }

  listIncomplete() {
    const all = this.listPersisted();
    const live = new Set(all.map((t) => t.id));
    for (const t of this.cache.values()) if (!live.has(t.id)) all.push(t);
    return all.filter((t) => ['queued', 'running', 'interrupted', 'paused'].includes(t.status));
  }

  summarize(task) {
    if (!task) return null;
    return {
      id: task.id,
      kind: task.kind,
      title: task.title,
      status: task.status,
      scheduleId: task.scheduleId,
      runId: task.runId,
      parentTaskId: task.parentTaskId,
      createdAt: task.createdAt,
      updatedAt: task.updatedAt,
      completedSteps: task.steps.filter((s) => s.status === 'success').length,
      totalSteps: task.steps.length,
      checkpoint: task.checkpoint,
      lastError: task.lastError,
      steps: task.steps.map((s) => ({
        id: s.id, type: s.type, status: s.status, attempts: s.attempts, error: s.error,
        outputRef: s.outputRef, irreversible: s.irreversible, idempotencyKey: s.idempotencyKey,
        startedAt: s.startedAt, endedAt: s.endedAt, durationMs: s.durationMs,
      })),
    };
  }
}

export const taskStore = new DurableTaskStore();
export { safeJson };
