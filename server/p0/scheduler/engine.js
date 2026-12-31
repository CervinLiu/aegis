// 调度内核：触发器（interval/cron/once/event/manual/自定义）、工作流 DAG、重试/超时/并发、持久化与运行历史
import crypto from 'node:crypto';
import { isSafeMode } from '../../safe-mode.js';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { getWorkspaceRoot } from '../workspace.js';
import { withFileLock } from '../file-lock.js';
import { loadConfig } from '../../config.js';
import { nextCronTime, nextCronTimeInZone, parseCron, validateTimeZone } from './cron.js';
import { evaluateWhen } from './conditions.js';
import { EventBus } from './events.js';
import { JobRegistry } from './registry.js';
import { taskStore } from '../durable-task.js';

const RISK_ORDER = { L0: 0, L1: 1, L2: 2, L3: 3 };

function rid(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(Object.assign(new Error('已取消'), { name: 'CancelError' })); return; }
    const timer = setTimeout(() => { cleanup(); resolve(); }, Math.max(0, ms));
    const onAbort = () => { cleanup(); reject(Object.assign(new Error('已取消'), { name: 'CancelError' })); };
    function cleanup() { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function getPath(obj, dotted) {
  const parts = String(dotted || '').split('.').filter(Boolean);
  let cur = obj;
  for (const p of parts) {
    if (cur == null) return undefined;
    cur = cur[p];
  }
  return cur;
}

function resolveTemplates(value, ctx, depth = 0) {
  if (depth > 8) return value;
  if (typeof value === 'string') {
    const exact = value.match(/^\$\{([^}]+)\}$/);
    if (exact) {
      const v = getPath(ctx, exact[1].trim());
      return v === undefined ? '' : v;
    }
    return value.replace(/\$\{([^}]+)\}/g, (_, key) => {
      const v = getPath(ctx, key.trim());
      if (v === undefined || v === null) return '';
      return typeof v === 'object' ? JSON.stringify(v) : String(v);
    });
  }
  if (Array.isArray(value)) return value.map((v) => resolveTemplates(v, ctx, depth + 1));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = resolveTemplates(v, ctx, depth + 1);
    return out;
  }
  return value;
}

function normalizeJobResult(r) {
  if (r === undefined || r === null) return { ok: true, output: '', data: null, files: [] };
  if (typeof r === 'string' || typeof r === 'number' || typeof r === 'boolean') return { ok: true, output: r, data: null, files: [] };
  if (typeof r !== 'object') return { ok: true, output: String(r), data: null, files: [] };
  const ok = r.ok !== false;
  let output = r.output !== undefined ? r.output : r.result !== undefined ? r.result : '';
  if (output === undefined || output === null) output = '';
  return {
    ok,
    output,
    data: r.data !== undefined ? r.data : null,
    files: Array.isArray(r.files) ? r.files : [],
    error: r.error !== undefined ? String(r.error) : '',
    timedOut: Boolean(r.timedOut),
  };
}

function truncateVal(v, max = 6000) {
  if (v === undefined || v === null) return '';
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s.length > max ? s.slice(0, max) + `…（共 ${s.length} 字符）` : s;
}

/** 规范化触发器配置（支持旧 API 字段与字符串简写） */
export function normalizeTrigger(input = {}) {
  let t = input.trigger;
  if (typeof t === 'string') {
    if (/^\d+$/.test(t.trim())) t = { type: 'interval', everyMs: Number(t) };
    else t = { type: 'cron', expr: t.trim() };
  }
  if (!t) {
    if (input.everyMs !== undefined) t = { type: 'interval', everyMs: Number(input.everyMs) };
    else if (input.everyMin !== undefined) t = { type: 'interval', everyMin: Number(input.everyMin) };
    else if (input.everySec !== undefined) t = { type: 'interval', everyMs: Number(input.everySec) * 1000 };
    else if (input.cron) t = { type: 'cron', expr: String(input.cron) };
    else if (input.at) t = { type: 'once', at: input.at };
    else if (input.event) t = { type: 'event', event: String(input.event), filter: input.filter || null };
    else t = { type: 'manual' };
  }
  if (!t || typeof t !== 'object') throw new Error('trigger 配置无效');
  const type = String(t.type || 'manual').toLowerCase();
  if (type === 'interval') {
    const everyMs = Number(t.everyMs ?? (Number(t.everyMin) > 0 ? Number(t.everyMin) * 60000 : Number(t.everySec) > 0 ? Number(t.everySec) * 1000 : 0));
    if (!Number.isFinite(everyMs) || everyMs < 100) throw new Error('interval 触发器需要 everyMs（≥100ms）或 everyMin/everySec');
    if (everyMs > 366 * 24 * 3600 * 1000) throw new Error('interval 间隔过大');
    return { type: 'interval', everyMs: Math.floor(everyMs) };
  }
  if (type === 'cron') {
    const expr = String(t.expr || '').trim();
    parseCron(expr); // 校验
    const out = { type: 'cron', expr };
    if (t.tz) out.tz = validateTimeZone(String(t.tz));
    return out;
  }
  if (type === 'once') {
    let at = t.at;
    if (typeof at === 'string') at = /^\d+$/.test(at.trim()) ? Number(at) : Date.parse(at);
    if (!Number.isFinite(Number(at))) throw new Error('once 触发器需要有效的 at（毫秒时间戳或 ISO 时间）');
    return { type: 'once', at: Number(at) };
  }
  if (type === 'event') {
    const event = String(t.event || '').trim();
    if (!event) throw new Error('event 触发器需要事件名 event');
    return {
      type: 'event',
      event,
      filter: t.filter && typeof t.filter === 'object' ? t.filter : null,
      ...(t.dedupeField ? { dedupeField: String(t.dedupeField) } : {}),
      ...(t.dedupeWindowMs ? { dedupeWindowMs: Math.max(1000, Math.min(24 * 3600 * 1000, Number(t.dedupeWindowMs) || 60000)) } : {}),
    };
  }
  if (type === 'manual') return { type: 'manual' };
  return { ...t, type };
}

export function normalizeSteps(input = {}) {
  const prep = (s, i) => {
    const type = String(s.type || s.job?.type || '').trim();
    if (!type) throw new Error(`步骤 ${s.id || i + 1} 缺少任务类型（type/job.type）`);
    return {
      id: String(s.id || `step${i + 1}`),
      type,
      args: s.args !== undefined ? s.args : s.job?.args || {},
      dependsOn: Array.isArray(s.dependsOn) ? s.dependsOn.map(String) : (Array.isArray(s.depends) ? s.depends.map(String) : []),
      timeoutMs: s.timeoutMs !== undefined ? Number(s.timeoutMs) : undefined,
      retries: s.retries !== undefined ? Number(s.retries) : undefined,
      retryDelayMs: s.retryDelayMs !== undefined ? Number(s.retryDelayMs) : undefined,
      runOnFailure: Boolean(s.runOnFailure),
      idempotencyKey: s.idempotencyKey !== undefined ? String(s.idempotencyKey) : undefined,
      irreversible: s.irreversible === true,
      when: s.when !== undefined ? s.when : (s.condition !== undefined ? s.condition : undefined),
    };
  };
  if (Array.isArray(input.workflow) && input.workflow.length) {
    const steps = input.workflow.map(prep);
    validateWorkflow(steps);
    return steps;
  }
  if (input.job && typeof input.job === 'object' && input.job.type) return [prep({ id: 'main', type: input.job.type, args: input.job.args || {} }, 0)];
  if (input.prompt) return [prep({ id: 'main', type: 'agent_prompt', args: { prompt: String(input.prompt) } }, 0)];
  if (input.type) return [prep({ id: 'main', type: input.type, args: input.args || {} }, 0)];
  throw new Error('缺少任务定义：请提供 job:{type,args} / workflow:[...] 或 prompt');
}

export function validateWorkflow(steps) {
  const ids = new Set();
  for (const s of steps) {
    if (!/^[A-Za-z0-9_.-]{1,40}$/.test(s.id)) throw new Error(`步骤 id 非法：${s.id}`);
    if (ids.has(s.id)) throw new Error(`步骤 id 重复：${s.id}`);
    ids.add(s.id);
  }
  for (const s of steps) {
    for (const d of (Array.isArray(s.dependsOn) ? s.dependsOn : [])) {
      if (!ids.has(d)) throw new Error(`步骤 ${s.id} 依赖不存在的步骤：${d}`);
      if (d === s.id) throw new Error(`步骤 ${s.id} 不能依赖自己`);
    }
  }
  // 环检测
  const state = new Map();
  const visit = (id, stack) => {
    if (state.get(id) === 1) throw new Error(`工作流存在循环依赖：${[...stack, id].join(' → ')}`);
    if (state.get(id) === 2) return;
    state.set(id, 1);
    const step = steps.find((s) => s.id === id);
    for (const d of step?.dependsOn || []) visit(d, [...stack, id]);
    state.set(id, 2);
  };
  for (const s of steps) visit(s.id, []);
  return true;
}

function filterMatches(filter, payload) {
  if (!filter || typeof filter !== 'object' || !Object.keys(filter).length) return true;
  for (const [k, expected] of Object.entries(filter)) {
    const actual = getPath(payload, k);
    if (expected && typeof expected === 'object' && !Array.isArray(expected)) {
      if ('equals' in expected && actual !== expected.equals) return false;
      if ('notEquals' in expected && actual === expected.notEquals) return false;
      if ('exists' in expected && (actual !== undefined) !== Boolean(expected.exists)) return false;
      if ('contains' in expected && !String(actual ?? '').includes(String(expected.contains))) return false;
      if (Array.isArray(expected.in) && !expected.in.includes(actual)) return false;
    } else if (Array.isArray(expected)) {
      if (!expected.includes(actual)) return false;
    } else if (actual !== expected) return false;
  }
  return true;
}

export class SchedulerKernel {
  constructor({ registry = new JobRegistry(), bus = new EventBus(), name = 'default' } = {}) {
    this.name = name;
    this.registry = registry;
    this.bus = bus;
    this.schedules = new Map();
    this.runs = [];
    this.runById = new Map();
    this.queue = [];
    this.active = new Map(); // runId -> { controller, promise }
    this.activeBySchedule = new Map();
    this.idleWaiters = [];
    this.timer = null;
    this.ticking = false;
    this.started = false;
    this.paused = false;
    this.runtime = {};
    this.extensions = { loaded: [], errors: [], loadedAt: 0, trusted: null };
    this.dedupe = new Map();
    this.deadLetters = [];
    this.config = {
      tickMs: 1000,
      maxConcurrent: 4,
      defaultTimeoutMs: 120000,
      historyLimit: 200,
      misfirePolicy: 'skip',
      maxCatchUp: 5,
    };
    this.defaultMaxConcurrent = 1;
    this.loaded = false;
  }

  // ── 路径与持久化 ──────────────────────────────────────────────
  schedulesFile() { return path.join(getWorkspaceRoot(), 'config', 'schedules.json'); }
  runsFile() { return path.join(getWorkspaceRoot(), 'config', 'schedule-runs.json'); }
  extensionsDir() { return path.join(getWorkspaceRoot(), 'scheduler-extensions'); }
  dedupeFile() { return path.join(getWorkspaceRoot(), 'config', 'scheduler-dedupe.json'); }
  deadLettersFile() { return path.join(getWorkspaceRoot(), 'config', 'dead-letters.json'); }

  async atomicWrite(file, data) {
    return withFileLock(file + '.lock', async () => {
    await fsp.mkdir(path.dirname(file), { recursive: true });
    try { await fsp.copyFile(file, file + '.bak'); } catch (e) { if (e?.code !== 'ENOENT') throw e; }
    const tmp = `${file}.${process.pid}.${Date.now().toString(36)}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify(data, null, 2), 'utf8');
    await fsp.rename(tmp, file);
    });
  }

  scheduleToDisk(s) {
    const { activeCount, runtime, ...rest } = s;
    return rest;
  }

  async saveSchedules() {
    if (this.schedulesLoadFailed) return; // 读取失败后禁止把空/部分状态写回
    try {
      await this.atomicWrite(this.schedulesFile(), {
        version: 2,
        savedAt: Date.now(),
        schedules: [...this.schedules.values()].map((s) => this.scheduleToDisk(s)),
      });
    } catch { /* 持久化失败不影响内存调度 */ }
  }

  async saveRuns() {
    try {
      const keep = this.runs.slice(-this.config.historyLimit);
      await this.atomicWrite(this.runsFile(), { version: 1, savedAt: Date.now(), runs: keep });
    } catch { /* ignore */ }
  }

  trimRuns() {
    const limit = Math.max(10, Number(this.config.historyLimit) || 200);
    if (this.runs.length <= limit) return;
    const activeIds = new Set(this.active.keys());
    const keep = [];
    let excess = this.runs.length - limit;
    for (const r of this.runs) {
      if (excess > 0 && !activeIds.has(r.id)) { excess -= 1; this.runById.delete(r.id); continue; }
      keep.push(r);
    }
    this.runs = keep;
  }

  applyConfig(cfg = loadConfig()) {
    const s = cfg.scheduler || {};
    if (Number(s.tickMs) >= 50) this.config.tickMs = Math.min(60000, Number(s.tickMs));
    if (Number(s.maxConcurrent) >= 1) this.config.maxConcurrent = Math.min(32, Math.floor(Number(s.maxConcurrent)));
    if (Number(s.defaultTimeoutMs) >= 100) this.config.defaultTimeoutMs = Math.min(3600000, Number(s.defaultTimeoutMs));
    if (Number(s.historyLimit) >= 10) this.config.historyLimit = Math.min(2000, Math.floor(Number(s.historyLimit)));
    if (['skip', 'run_once', 'catch_up'].includes(s.misfirePolicy)) this.config.misfirePolicy = s.misfirePolicy;
    if (Number(s.maxCatchUp) >= 1) this.config.maxCatchUp = Math.min(50, Math.floor(Number(s.maxCatchUp)));
    if (s.tickMs === undefined && Number(this._runtimeTickMs) >= 50) this.config.tickMs = this._runtimeTickMs;
  }

  // ── 初始化 / 迁移 / 恢复 ──────────────────────────────────────
  async init(runtime = {}) {
    if (runtime && typeof runtime === 'object') this.runtime = { ...this.runtime, ...runtime };
    this.applyConfig();
    this.registry.registerTriggerType('interval', { description: '固定间隔触发（everyMs/everyMin）', nextAt: (t, from) => from + t.everyMs, override: true });
    this.registry.registerTriggerType('cron', { description: '5 字段 cron 表达式（本地时区）', nextAt: (t, from) => nextCronTime(t.expr, from), override: true });
    this.registry.registerTriggerType('once', { description: '一次性定时（at 时间戳/ISO）', nextAt: (t, from) => (Number(t.at) > from ? Number(t.at) : null), override: true });
    this.registry.registerTriggerType('event', { description: '事件触发（event + filter）', nextAt: () => null, override: true });
    this.registry.registerTriggerType('manual', { description: '仅手动/API 触发', nextAt: () => null, override: true });

    taskStore.staleCache();
    await this.loadExtensions();
    await this.loadSchedules();
    await this.loadRuns();
    await this.loadDedupe();
    await this.loadDeadLetters();
    await this.recoverMisfires();
    this.resumedTasks = await this.resumeInterruptedTasks();
    this.loaded = true;
    if (this.queue.length) this.processQueue();
    return this.status();
  }

  async loadSchedules() {
    let raw = null;
    let readErr = null;
    try {
      raw = JSON.parse(await fsp.readFile(this.schedulesFile(), 'utf8'));
    } catch (err) {
      if (err?.code !== 'ENOENT') {
        readErr = err;
        // P1-6：读失败/解析失败时先尝试 .bak；两者都不行则拒绝后续覆盖写
        try { raw = JSON.parse(await fsp.readFile(this.schedulesFile() + '.bak', 'utf8')); readErr = null; } catch { /* keep readErr */ }
      }
    }
    if (readErr) {
      this.schedulesLoadFailed = String(readErr?.message || readErr);
      throw new Error('schedules.json 读取失败，拒绝清空并覆盖：' + this.schedulesLoadFailed);
    }
    this.schedulesLoadFailed = '';
    let items = [];
    if (raw && raw.version === 2 && Array.isArray(raw.schedules)) items = raw.schedules;
    else if (raw && Array.isArray(raw.schedules)) items = raw.schedules;
    else if (Array.isArray(raw)) items = raw;
    const next = new Map();
    for (const item of items) {
      try {
        const migrated = this.migrateSchedule(item);
        if (migrated) next.set(migrated.id, migrated);
      } catch { /* 单条损坏不抹掉其它计划 */ }
    }
    this.schedules.clear();
    for (const [id, sch] of next) this.schedules.set(id, sch);
  }

  migrateSchedule(item) {
    if (!item || typeof item !== 'object') return null;
    if (item.version === 2 || (item.trigger && item.steps)) {
      const trigger = normalizeTrigger({ trigger: item.trigger });
      const steps = Array.isArray(item.steps) && item.steps.length ? item.steps.map((s, i) => ({ id: s.id || `step${i + 1}`, type: s.type, args: s.args || {}, dependsOn: s.dependsOn || [], timeoutMs: s.timeoutMs, retries: s.retries, retryDelayMs: s.retryDelayMs, runOnFailure: Boolean(s.runOnFailure), idempotencyKey: s.idempotencyKey, irreversible: s.irreversible === true, when: s.when !== undefined ? s.when : (s.condition !== undefined ? s.condition : undefined) })) : null;
      if (!steps) return null;
      validateWorkflow(steps);
      // 迁移旧版一步 prompt 结构
      if (steps.length === 1 && steps[0].type === 'agent_prompt') steps[0].args.prompt ||= item.prompt || '';
      return this.buildScheduleObject({
        id: item.id, title: item.title, trigger, steps,
        priority: item.priority, enabled: item.enabled !== false,
        retries: item.retries, retryDelayMs: item.retryDelayMs, timeoutMs: item.timeoutMs,
        maxConcurrent: item.maxConcurrent, misfire: item.misfire, allowUnsafe: item.allowUnsafe,
        allowRisk: item.allowRisk, tags: item.tags, meta: item.meta, key: item.key,
        nextAt: item.nextAt, createdAt: item.createdAt, updatedAt: item.updatedAt,
        lastRunAt: item.lastRunAt, lastStatus: item.lastStatus, lastRunId: item.lastRunId,
        finishedAt: item.finishedAt,
      });
    }
    if (item.prompt) {
      const everyMs = Math.max(100, (Number(item.everyMin) || 60) * 60000);
      return this.buildScheduleObject({
        id: item.id || rid('sch'),
        title: item.title || String(item.prompt).slice(0, 40),
        trigger: { type: 'interval', everyMs },
        steps: [{ id: 'main', type: 'agent_prompt', args: { prompt: String(item.prompt) }, dependsOn: [] }],
        nextAt: item.nextAt,
        createdAt: item.createdAt,
        lastRunAt: item.lastAt,
        lastStatus: item.lastStatus,
      });
    }
    return null;
  }

  async loadRuns() {
    this.runs = [];
    this.runById.clear();
    try {
      const raw = JSON.parse(await fsp.readFile(this.runsFile(), 'utf8'));
      const list = Array.isArray(raw?.runs) ? raw.runs : [];
      for (const r of list) {
        if (!r || !r.id) continue;
        // 崩溃前未结束的运行标记为 interrupted
        if (['queued', 'running'].includes(r.status)) { r.status = 'interrupted'; r.endedAt = r.endedAt || Date.now(); r.error = r.error || '进程重启，运行中断'; }
        this.runs.push(r);
        this.runById.set(r.id, r);
      }
      this.trimRuns();
    } catch { /* ignore */ }
  }

  async loadDedupe() {
    this.dedupe = new Map();
    try {
      const raw = JSON.parse(await fsp.readFile(this.dedupeFile(), 'utf8'));
      const now = Date.now();
      for (const [k, v] of Object.entries(raw || {})) {
        if (Number(v) && now - Number(v) < 24 * 3600 * 1000) this.dedupe.set(k, Number(v));
      }
    } catch { /* ignore */ }
  }

  async saveDedupe() {
    try {
      const obj = Object.fromEntries(this.dedupe);
      await this.atomicWrite(this.dedupeFile(), obj);
    } catch { /* ignore */ }
  }

  async loadDeadLetters() {
    this.deadLetters = [];
    try {
      const raw = JSON.parse(await fsp.readFile(this.deadLettersFile(), 'utf8'));
      if (Array.isArray(raw?.deadLetters)) this.deadLetters = raw.deadLetters.slice(-100);
    } catch { /* ignore */ }
  }

  async saveDeadLetters() {
    try {
      await this.atomicWrite(this.deadLettersFile(), { version: 1, savedAt: Date.now(), deadLetters: this.deadLetters.slice(-100) });
    } catch { /* ignore */ }
  }

  listDeadLetters({ scheduleId = '', limit = 50 } = {}) {
    return this.deadLetters
      .filter((d) => !scheduleId || d.scheduleId === scheduleId)
      .slice(-Math.max(1, Math.min(100, Number(limit) || 50)))
      .reverse();
  }

  retryDeadLetter(id) {
    const dl = this.deadLetters.find((d) => d.id === String(id));
    if (!dl) throw new Error('死信不存在：' + id);
    const schedule = this.schedules.get(String(dl.scheduleId || ''));
    if (!schedule) throw new Error('死信对应的计划已删除');
    const run = this.enqueue(schedule, { trigger: 'dead_letter_retry', payload: dl.payload || null, dueAt: Date.now() });
    dl.retriedAt = Date.now();
    dl.retriedRunId = run.id;
    this.saveDeadLetters().catch(() => {});
    this.processQueue();
    return { run, deadLetter: dl };
  }

  /** 启动时处理过期/错过触发时间 */
  async recoverMisfires() {
    const now = Date.now();
    const toQueue = [];
    for (const s of this.schedules.values()) {
      if (!s.enabled) continue;
      if (s.trigger.type === 'event' || s.trigger.type === 'manual') continue;
      if (s.nextAt === null || s.nextAt === undefined) {
        const next = this.computeNextAt(s, now);
        s.nextAt = next;
        continue;
      }
      if (s.nextAt > now) continue;
      const policy = s.misfire || (s.trigger.type === 'once' ? 'run_once' : this.config.misfirePolicy);
      if (policy === 'skip') {
        if (s.trigger.type === 'once') { s.nextAt = null; s.finishedAt = now; s.enabled = false; }
        else s.nextAt = this.computeNextAt(s, now);
        continue;
      }
      if (policy === 'run_once') {
        if (s.trigger.type === 'once') toQueue.push({ schedule: s, payload: { missed: true }, dueAt: s.nextAt });
        else {
          toQueue.push({ schedule: s, payload: { missed: true }, dueAt: s.nextAt });
          s.nextAt = this.computeNextAt(s, now);
        }
        continue;
      }
      if (policy === 'catch_up') {
        let t = s.nextAt;
        let count = 0;
        const maxCatch = Math.max(1, Number(s.maxCatchUp || this.config.maxCatchUp) || 5);
        while (t !== null && t <= now && count < maxCatch) {
          toQueue.push({ schedule: s, payload: { missed: true, occurrence: t }, dueAt: t });
          count += 1;
          if (s.trigger.type === 'once') { t = null; break; }
          t = this.computeNextAt(s, t);
        }
        s.nextAt = t === null ? null : t <= now ? this.computeNextAt(s, now) : t;
        if (s.trigger.type === 'once') { s.finishedAt = now; s.enabled = false; }
      }
    }
    for (const item of toQueue) this.enqueue(item.schedule, { trigger: 'misfire', payload: item.payload, dueAt: item.dueAt });
    if (toQueue.length) { await this.saveSchedules(); await this.saveRuns(); }
  }

  // ── 触发器与下一次时间 ────────────────────────────────────────
  computeNextAt(schedule, fromMs) {
    const t = schedule.trigger;
    if (t.type === 'event' || t.type === 'manual') return null;
    const custom = this.registry.triggerTypes.get(t.type);
    if (custom) {
      try { return custom.nextAt(t, fromMs); } catch { return null; }
    }
    if (t.type === 'interval') return fromMs + t.everyMs;
    if (t.type === 'cron') return t.tz ? nextCronTimeInZone(t.expr, fromMs, t.tz) : nextCronTime(t.expr, fromMs);
    if (t.type === 'once') return Number(t.at) > fromMs ? Number(t.at) : null;
    return null;
  }

  initialNextAt(trigger, now = Date.now()) {
    if (trigger.type === 'interval') return now + trigger.everyMs;
    if (trigger.type === 'cron') return trigger.tz ? nextCronTimeInZone(trigger.expr, now, trigger.tz) : nextCronTime(trigger.expr, now);
    if (trigger.type === 'once') return Number(trigger.at);
    if (trigger.type === 'event' || trigger.type === 'manual') return null;
    const custom = this.registry.triggerTypes.get(trigger.type);
    if (custom) {
      try {
        const next = custom.nextAt(trigger, now);
        return Number.isFinite(Number(next)) ? Number(next) : null;
      } catch {
        return null;
      }
    }
    return null;
  }

  // ── 计划管理 ──────────────────────────────────────────────────
  buildScheduleObject(input = {}) {
    const now = Date.now();
    const trigger = input.trigger || normalizeTrigger(input);
    const steps = Array.isArray(input.steps) ? input.steps : normalizeSteps(input);
    validateWorkflow(steps);
    const id = String(input.id || rid('sch'));
    const schedule = {
      version: 2,
      id,
      key: input.key ? String(input.key) : undefined,
      title: String(input.title || steps[0]?.args?.prompt || steps[0]?.type || '定时任务').slice(0, 80),
      trigger,
      steps,
      priority: Number.isFinite(Number(input.priority)) ? Number(input.priority) : 0,
      enabled: input.enabled !== false,
      retries: Math.max(0, Math.min(20, Number(input.retries) || 0)),
      retryDelayMs: Math.max(0, Math.min(3600000, Number(input.retryDelayMs) || 1000)),
      timeoutMs: Number.isFinite(Number(input.timeoutMs)) && Number(input.timeoutMs) > 0 ? Math.max(100, Math.min(24 * 3600 * 1000, Number(input.timeoutMs))) : undefined,
      maxConcurrent: input.maxConcurrent !== undefined ? Math.max(1, Math.min(10, Number(input.maxConcurrent) || 1)) : undefined,
      misfire: ['skip', 'run_once', 'catch_up'].includes(input.misfire) ? input.misfire : undefined,
      maxCatchUp: input.maxCatchUp !== undefined ? Math.max(1, Math.min(50, Number(input.maxCatchUp) || 5)) : undefined,
      allowUnsafe: Boolean(input.allowUnsafe),
      allowRisk: ['L0', 'L1', 'L2', 'L3'].includes(String(input.allowRisk || '').toUpperCase()) ? String(input.allowRisk).toUpperCase() : 'L1',
      tags: Array.isArray(input.tags) ? input.tags.map(String).slice(0, 20) : [],
      meta: input.meta && typeof input.meta === 'object' ? input.meta : {},
      nextAt: input.nextAt !== undefined ? input.nextAt : this.initialNextAt(trigger, now),
      createdAt: Number(input.createdAt) || now,
      updatedAt: now,
      lastRunAt: Number(input.lastRunAt) || 0,
      lastStatus: String(input.lastStatus || ''),
      lastRunId: input.lastRunId || '',
      finishedAt: Number(input.finishedAt) || 0,
    };
    // 校验引用
    for (const s of steps) {
      if (!this.registry.getJobType(s.type)) throw new Error(`未注册的任务类型：${s.type}（可用：${this.registry.listJobTypes().map((j) => j.name).join(', ')}）`);
      if (isSafeMode() && (s.type === 'shell' || this.registry.getJobType(s.type).risk === 'L3')) throw new Error(`安全模式已禁用高风险调度任务类型：${s.type}`);
      if (['L2', 'L3'].includes(this.registry.getJobType(s.type).risk) && !schedule.allowUnsafe) {
        throw new Error(`任务类型 ${s.type} 风险为 ${this.registry.getJobType(s.type).risk}，需显式 allowUnsafe:true 才能创建`);
      }
    }
    if (trigger.type === 'event' && !trigger.event) throw new Error('event 触发器缺少 event');
    if (trigger.type !== 'event' && trigger.type !== 'manual' && !this.registry.triggerTypes.has(trigger.type)) throw new Error(`未注册的触发器类型：${trigger.type}`);
    return schedule;
  }

  createSchedule(input = {}) {
    if (input.key) {
      const existing = [...this.schedules.values()].find((s) => s.key === input.key);
      if (existing) return this.updateSchedule(existing.id, input, { keepKey: true });
    }
    const schedule = this.buildScheduleObject(input);
    this.schedules.set(schedule.id, schedule);
    this.bus.emit('schedule.created', { schedule: this.publicSchedule(schedule) }).catch(() => {});
    return schedule;
  }

  updateSchedule(id, patch = {}, { keepKey = false } = {}) {
    const cur = this.schedules.get(String(id));
    if (!cur) throw new Error('定时任务不存在：' + id);
    const trigger = patch.trigger !== undefined || patch.everyMs !== undefined || patch.everyMin !== undefined || patch.everySec !== undefined || patch.cron !== undefined || patch.at !== undefined || patch.event !== undefined
      ? normalizeTrigger(patch)
      : cur.trigger;
    const steps = (patch.workflow || patch.job || patch.prompt || patch.type) ? normalizeSteps(patch) : cur.steps;
    validateWorkflow(steps);
    const merged = {
      ...cur,
      ...patch,
      id: cur.id,
      key: keepKey || patch.key ? (patch.key ?? cur.key) : cur.key,
      trigger,
      steps,
      createdAt: cur.createdAt,
      updatedAt: Date.now(),
    };
    if (patch.trigger !== undefined || patch.everyMs !== undefined || patch.everyMin !== undefined || patch.cron !== undefined || patch.at !== undefined || patch.event !== undefined) {
      merged.nextAt = this.initialNextAt(trigger, Date.now());
      merged.finishedAt = 0;
    } else {
      merged.nextAt = patch.nextAt !== undefined ? patch.nextAt : cur.nextAt;
    }
    const rebuilt = this.buildScheduleObject({
      ...merged,
      nextAt: merged.nextAt,
      allowUnsafe: merged.allowUnsafe,
      allowRisk: merged.allowRisk,
      enabled: merged.enabled !== false,
      priority: merged.priority,
      retries: merged.retries,
      retryDelayMs: merged.retryDelayMs,
      timeoutMs: merged.timeoutMs,
      maxConcurrent: merged.maxConcurrent,
      misfire: merged.misfire,
      tags: merged.tags,
      meta: merged.meta,
    });
    rebuilt.nextAt = merged.nextAt;
    rebuilt.finishedAt = merged.finishedAt;
    rebuilt.lastRunAt = cur.lastRunAt;
    rebuilt.lastStatus = cur.lastStatus;
    rebuilt.lastRunId = cur.lastRunId;
    this.schedules.set(cur.id, rebuilt);
    this.bus.emit('schedule.updated', { schedule: this.publicSchedule(rebuilt) }).catch(() => {});
    return rebuilt;
  }

  removeSchedule(id) {
    const cur = this.schedules.get(String(id));
    if (!cur) return { ok: false, message: '定时任务不存在' };
    this.schedules.delete(cur.id);
    this.bus.emit('schedule.removed', { id: cur.id }).catch(() => {});
    return { ok: true, id: cur.id };
  }

  publicSchedule(s) {
    const prompt = s.steps?.length === 1 && s.steps[0].type === 'agent_prompt' ? String(s.steps[0].args?.prompt || '') : '';
    const everyMin = s.trigger?.type === 'interval' ? Math.round((s.trigger.everyMs || 0) / 60000 * 100) / 100 : undefined;
    return {
      id: s.id,
      key: s.key,
      title: s.title,
      trigger: s.trigger,
      steps: s.steps,
      job: s.steps?.length === 1 ? { type: s.steps[0].type, args: s.steps[0].args } : undefined,
      workflow: s.steps?.length > 1 ? s.steps : undefined,
      priority: s.priority,
      enabled: s.enabled,
      retries: s.retries,
      retryDelayMs: s.retryDelayMs,
      timeoutMs: s.timeoutMs,
      maxConcurrent: s.maxConcurrent,
      misfire: s.misfire,
      allowUnsafe: s.allowUnsafe,
      allowRisk: s.allowRisk,
      tags: s.tags,
      meta: s.meta,
      nextAt: s.nextAt,
      lastRunAt: s.lastRunAt,
      lastStatus: s.lastStatus,
      lastRunId: s.lastRunId,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
      // 兼容 v0.9 旧字段
      prompt,
      everyMin,
      lastAt: s.lastRunAt,
    };
  }

  listSchedules({ includeDisabled = true } = {}) {
    return [...this.schedules.values()]
      .filter((s) => includeDisabled || s.enabled)
      .sort((a, b) => (a.nextAt || Infinity) - (b.nextAt || Infinity) || a.createdAt - b.createdAt)
      .map((s) => this.publicSchedule(s));
  }

  // ── 入队与执行 ────────────────────────────────────────────────
  makeRun(schedule, { trigger = 'schedule', payload = null, dueAt = Date.now(), taskId = '', resumeOf = '' } = {}) {
    const run = {
      id: rid('run'),
      scheduleId: schedule.id,
      title: schedule.title,
      trigger,
      taskId: taskId || '',
      resumeOf: resumeOf || '',
      reusedSteps: [],
      status: 'queued',
      priority: Number(schedule.priority) || 0,
      createdAt: Date.now(),
      queuedAt: Date.now(),
      dueAt,
      startedAt: 0,
      endedAt: 0,
      durationMs: 0,
      attempts: 0,
      payload: payload || null,
      steps: [],
      outputs: {},
      output: '',
      data: null,
      error: '',
      logs: [],
      cancelRequested: false,
      timedOut: false,
    };
    this.runs.push(run);
    this.runById.set(run.id, run);
    this.trimRuns();
    return run;
  }

  enqueue(schedule, opts = {}) {
    const run = this.makeRun(schedule, opts);
    // durable task：入队即落盘任务骨架（同 taskId 的恢复运行复用已有步骤状态）
    try {
      let task = run.taskId ? taskStore.get(run.taskId) : null;
      if (!task) {
        task = taskStore.createTask({ id: run.taskId || `task_${run.id}`, kind: 'scheduler_run', scheduleId: schedule.id, runId: run.id, title: schedule.title, steps: schedule.steps, payload: run.payload });
        run.taskId = task.id;
      } else {
        task.runId = run.id;
        if (!Array.isArray(task.steps) || !task.steps.length) task.steps = taskStore.defaultSteps(schedule.id, schedule.steps);
      }
      task.status = 'queued';
      taskStore.recordCheckpoint(task, { reason: 'queued', note: `run ${run.id} trigger=${run.trigger}` });
      taskStore.save(task).catch(() => {});
    } catch { /* 任务持久化失败不影响运行 */ }
    this.queue.push({ runId: run.id, scheduleId: schedule.id, priority: run.priority, queuedAt: run.queuedAt });
    this.queue.sort((a, b) => b.priority - a.priority || a.queuedAt - b.queuedAt);
    this.saveRuns().catch(() => {});
    this.bus.emit('run.queued', { runId: run.id, scheduleId: schedule.id, title: schedule.title }).catch(() => {});
    return run;
  }

  /** 启动时恢复中断的 durable task：跳过已完成步骤，从最后 checkpoint 继续 */
  async resumeInterruptedTasks() {
    const resumed = [];
    let tasks = [];
    try { tasks = taskStore.listIncomplete(); } catch { tasks = []; }
    for (const task of tasks) {
      if (!task || task.kind !== 'scheduler_run') continue;
      const schedule = this.schedules.get(String(task.scheduleId || ''));
      if (!schedule) continue;
      const activeExists = [...this.runs].some((r) => r.taskId === task.id && ['queued', 'running'].includes(r.status));
      if (activeExists) continue;
      const previousRunId = task.runId || '';
      task.status = 'queued';
      task.updatedAt = Date.now();
      await taskStore.save(task).catch(() => {});
      const run = this.enqueue(schedule, { trigger: 'resume', payload: task.payload || null, dueAt: Date.now(), taskId: task.id, resumeOf: previousRunId });
      run.resumeOf = previousRunId;
      resumed.push({ taskId: task.id, runId: run.id, scheduleId: schedule.id, resumeOf: previousRunId });
    }
    if (resumed.length) {
      await this.saveRuns().catch(() => {});
      this.bus.emit('task.resumed', { resumed }).catch(() => {});
    }
    return resumed;
  }

  maxConcurrentFor(schedule) {
    const n = Number(schedule.maxConcurrent);
    return Number.isFinite(n) && n >= 1 ? Math.min(10, Math.floor(n)) : this.defaultMaxConcurrent;
  }

  async tick(now = Date.now()) {
    if (this.ticking) return;
    this.ticking = true;
    try {
      if (!this.paused) {
        for (const s of [...this.schedules.values()]) {
          if (!s.enabled || s.nextAt === null || s.nextAt === undefined) continue;
          if (s.trigger.type === 'event' || s.trigger.type === 'manual') { s.nextAt = null; continue; }
          if (s.nextAt > now) continue;
          const dueAt = s.nextAt;
          if (s.trigger.type === 'once') { s.nextAt = null; s.finishedAt = now; }
          else {
            let next = this.computeNextAt(s, dueAt);
            while (next !== null && next <= now) next = this.computeNextAt(s, next);
            s.nextAt = next;
          }
          // P2-7：同一计划已有 queued/running 时跳过本次到期点（合并积压），避免 1 分钟间隔/10 分钟任务雪崩
          const open = [...this.runs].some((r) => r.scheduleId === s.id && ['queued', 'running'].includes(r.status));
          if (open) continue;
          if (this.queue.length >= 200) continue;
          this.enqueue(s, { trigger: 'schedule', dueAt });
        }
      }
      this.processQueue();
    } finally {
      this.ticking = false;
    }
  }

  processQueue() {
    while (this.queue.length && this.active.size < this.config.maxConcurrent) {
      let idx = -1;
      for (let i = 0; i < this.queue.length; i += 1) {
        const item = this.queue[i];
        const schedule = this.schedules.get(item.scheduleId);
        const count = this.activeBySchedule.get(item.scheduleId) || 0;
        const limit = schedule ? this.maxConcurrentFor(schedule) : 1;
        if (!schedule) { idx = i; break; }
        if (count < limit) { idx = i; break; }
      }
      if (idx < 0) break;
      const [item] = this.queue.splice(idx, 1);
      const schedule = this.schedules.get(item.scheduleId);
      const run = this.runById.get(item.runId);
      if (!schedule || !run) continue;
      this.startRun(schedule, run);
    }
  }

  startRun(schedule, run) {
    const controller = new AbortController();
    this.activeBySchedule.set(schedule.id, (this.activeBySchedule.get(schedule.id) || 0) + 1);
    const promise = this.executeRun(schedule, run, controller)
      .catch(() => {})
      .finally(() => {
        this.active.delete(run.id);
        const n = (this.activeBySchedule.get(schedule.id) || 1) - 1;
        if (n <= 0) this.activeBySchedule.delete(schedule.id); else this.activeBySchedule.set(schedule.id, n);
        this.resolveIdle();
        this.processQueue();
      });
    this.active.set(run.id, { controller, promise });
  }

  resolveIdle() {
    if (this.active.size || this.queue.length) return;
    const waiters = this.idleWaiters.splice(0);
    for (const w of waiters) w();
  }

  whenIdle({ timeoutMs = 15000 } = {}) {
    if (!this.active.size && !this.queue.length) return Promise.resolve(true);
    return new Promise((resolve, reject) => {
      let done = false;
      const timer = setTimeout(() => { if (!done) { done = true; reject(new Error('等待调度器空闲超时')); } }, timeoutMs);
      this.idleWaiters.push(() => { if (!done) { done = true; clearTimeout(timer); resolve(true); } });
    });
  }

  runNow(id, { payload = null } = {}) {
    const schedule = this.schedules.get(String(id));
    if (!schedule) throw new Error('定时任务不存在：' + id);
    if (this.queue.length >= 200) throw new Error('调度队列已满（200），请等待当前任务完成');
    const run = this.enqueue(schedule, { trigger: 'manual', payload, dueAt: Date.now() });
    this.processQueue();
    return run;
  }

  async runNowAwait(id, { payload = null, timeoutMs = 15000 } = {}) {
    const run = this.runNow(id, { payload });
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const cur = this.runById.get(run.id);
      if (cur && !['queued', 'running'].includes(cur.status)) {
        // 等待 startRun/finally 完成（保存 schedules/runs/task、释放 active）
        for (let i = 0; i < 100 && this.active.has(run.id); i += 1) await sleep(10);
        return cur;
      }
      await sleep(20);
    }
    throw new Error('等待运行完成超时');
  }

  cancelRun(runId) {
    const run = this.runById.get(String(runId));
    if (!run) return { ok: false, message: '运行不存在' };
    if (!['queued', 'running'].includes(run.status)) return { ok: false, message: '运行已结束' };
    run.cancelRequested = true;
    if (run.status === 'queued') {
      this.queue = this.queue.filter((q) => q.runId !== run.id);
      run.status = 'cancelled';
      run.endedAt = Date.now();
      // P2-7：取消必须落盘到 durable task，重启后不能被 resumeInterruptedTasks 重新执行
      try {
        const task = run.taskId ? taskStore.get(run.taskId) : null;
        if (task) { task.status = 'cancelled'; task.finishedAt = Date.now(); task.updatedAt = Date.now(); taskStore.recordCheckpoint(task, { reason: 'cancelled', note: 'run cancelled while queued' }); taskStore.save(task).catch(() => {}); }
      } catch { /* ignore */ }
      this.resolveIdle();
    }
    const active = this.active.get(run.id);
    if (active) {
      try { active.controller.abort(); } catch { /* ignore */ }
    }
    return { ok: true, id: run.id };
  }

  async executeRun(schedule, run, runController) {
    const startedAt = Date.now();
    run.status = 'running';
    run.startedAt = startedAt;
    schedule.lastRunAt = startedAt;
    schedule.lastRunId = run.id;
    // durable task：加载/创建并记录运行开始（先落盘再执行）
    let task = null;
    try {
      task = run.taskId ? taskStore.get(run.taskId) : null;
      if (!task) {
        task = taskStore.createTask({ id: run.taskId || `task_${run.id}`, kind: 'scheduler_run', scheduleId: schedule.id, runId: run.id, title: schedule.title, steps: schedule.steps, payload: run.payload });
        run.taskId = task.id;
      }
      if (!Array.isArray(task.steps) || !task.steps.length) task.steps = taskStore.defaultSteps(schedule.id, schedule.steps);
      for (const st of schedule.steps) {
        if (!task.steps.find((x) => x.id === st.id)) task.steps.push(...taskStore.defaultSteps(schedule.id, [st]));
      }
      task.status = 'running';
      task.runId = run.id;
      task.attempts = (task.attempts || 0) + 1;
      if (!Array.isArray(task.runs)) task.runs = [];
      task.runs.push({ runId: run.id, trigger: run.trigger, startedAt, resumeOf: run.resumeOf || '' });
      taskStore.recordCheckpoint(task, { reason: run.trigger === 'resume' ? 'resume' : 'start', note: run.trigger === 'resume' ? `resumed (previous run ${run.resumeOf || '-'})` : 'run started' });
      await taskStore.save(task).catch(() => {});
    } catch { /* 任务存储失败不应阻断调度 */ }
    await this.saveRuns().catch(() => {});
    // 统一 durable 表投影（v0.9.19+）：scheduler run 写入与 Agent/子代理/审批共用任务表（保留现有 scheduler taskStore 行为）
    try {
      if (task) {
        const dt = await import('../durable-tasks.js');
        const dtId = 'dt_sched_' + task.id;
        let d = await dt.getTask(dtId).catch(() => null);
        if (!d) d = await dt.createTask({ id: dtId, kind: 'scheduler_run', scheduleId: schedule.id, scheduleTitle: schedule.title, inputs: { runId: run.id, trigger: run.trigger, title: schedule.title }, checkpoint: { schedulerTaskId: task.id, steps: (task.steps || []).map((x) => ({ id: x.id, type: x.type, status: x.status || 'pending' })) }, idempotencyKey: 'scheduler:' + task.id, tags: ['scheduler'] }).catch(() => null);
        if (d && d.status === 'pending') await dt.transitionTask(dtId, 'running', { startedAt, attempts: (d.attempts || 0) + 1, checkpoint: { schedulerTaskId: task.id, runId: run.id } }).catch(() => {});
        else if (d && d.status === 'interrupted') await dt.transitionTask(dtId, 'running', { startedAt, attempts: (d.attempts || 0) + 1, checkpoint: { schedulerTaskId: task.id, runId: run.id } }).catch(() => {});
      }
    } catch { /* 投影失败不阻断调度 */ }
    this.bus.emit('run.started', { runId: run.id, scheduleId: schedule.id, title: schedule.title, taskId: task?.id || '' }).catch(() => {});
    let fatal = '';
    let cancelled = false;
    let needsReview = false;
    try {
      const outputs = {};
      const steps = schedule.steps;
      const results = new Map();
      const pending = new Map(steps.map((s) => [s.id, s]));
      const done = new Set();
      const runCtx = {
        schedule: this.publicSchedule(schedule),
        scheduleId: schedule.id,
        run: { id: run.id, trigger: run.trigger, payload: run.payload, startedAt, taskId: task?.id || '' },
        kernel: this,
        bus: this.bus,
        payload: run.payload || {},
        outputs,
        steps: outputs,
        now: startedAt,
        scheduleRef: schedule,
        runRef: run,
        runController,
        log: (msg) => { if (run.logs.length < 200) run.logs.push(`[${new Date().toISOString()}] ${String(msg).slice(0, 1000)}`); },
      };
      let guard = 0;
      while (pending.size && guard < 1000) {
        guard += 1;
        // 依赖失败则跳过（除非 runOnFailure）
        let progressed = false;
        for (const [id, step] of [...pending.entries()]) {
          for (const dep of step.dependsOn || []) {
            const r = results.get(dep);
            if (r && ['failed', 'timeout', 'cancelled', 'skipped', 'interrupted'].includes(r.status) && !step.runOnFailure) {
              const rec = { id, type: step.type, status: 'skipped', startedAt: Date.now(), durationMs: 0, output: '', error: `依赖步骤 ${dep} 未成功（${r.status}）`, attempts: 0 };
              results.set(id, rec);
              run.steps.push(rec);
              pending.delete(id);
              done.add(id);
              outputs[id] = '';
              progressed = true;
              break;
            }
          }
        }
        if (progressed) continue;
        const ready = [...pending.values()].filter((s) => (s.dependsOn || []).every((d) => done.has(d) && results.get(d)?.status === 'success'));
        if (!ready.length) {
          for (const [id, step] of pending) {
            const rec = { id, type: step.type, status: 'skipped', startedAt: Date.now(), durationMs: 0, output: '', error: '依赖无法满足或存在循环', attempts: 0 };
            results.set(id, rec);
            run.steps.push(rec);
            pending.delete(id);
          }
          break;
        }
        const step = ready[0];
        pending.delete(step.id);
        done.add(step.id);
        const prevStep = task?.steps.find((x) => x.id === step.id);

        // 条件步骤（when）：false 则跳过且不消耗副作用；条件求值异常按失败处理
        if (step.when !== undefined) {
          let condOk = true;
          let condErr = '';
          try {
            condOk = evaluateWhen(step.when, { payload: runCtx.payload, outputs, run: runCtx.run, schedule: runCtx.schedule, now: runCtx.now, results, steps: Object.fromEntries([...results.entries()].map(([k, v]) => [k, { status: v.status, output: v.output, data: v.data, error: v.error }])) });
          } catch (err) {
            condOk = false;
            condErr = String(err?.message || err).slice(0, 300);
          }
          if (!condOk) {
            const rec = { id: step.id, type: step.type, status: condErr ? 'failed' : 'skipped', startedAt: Date.now(), durationMs: 0, output: '', error: condErr ? `条件求值失败：${condErr}` : '条件不满足（when=false）', attempts: 0, condition: step.when };
            results.set(step.id, rec);
            run.steps.push(rec);
            outputs[step.id] = '';
            if (prevStep) { prevStep.status = rec.status; prevStep.error = rec.error; prevStep.endedAt = Date.now(); prevStep.outputPreview = ''; }
            if (task) { taskStore.recordCheckpoint(task, { reason: 'condition', stepId: step.id, note: rec.error }); await taskStore.save(task).catch(() => {}); }
            if (rec.status === 'failed') fatal = fatal || rec.error;
            continue;
          }
        }

        // 恢复：上次已成功的步骤直接复用产物/输出，不重复执行（尤其不可逆动作）
        if (prevStep && prevStep.status === 'success' && prevStep.outputRef) {
          const artifact = await taskStore.readStepOutput(task, step.id).catch(() => null);
          const rec = {
            id: step.id,
            type: step.type,
            status: 'success',
            startedAt: Date.now(),
            durationMs: 0,
            output: artifact ? artifact.output : prevStep.outputPreview || '',
            data: artifact ? artifact.data : null,
            files: artifact ? artifact.files || [] : prevStep.files || [],
            error: '',
            attempts: prevStep.attempts || 1,
            reused: true,
          };
          results.set(step.id, rec);
          run.steps.push(rec);
          outputs[step.id] = rec.output;
          if (!Array.isArray(run.reusedSteps)) run.reusedSteps = [];
          run.reusedSteps.push(step.id);
          continue;
        }

        // 中断时正在执行且标记为不可逆的步骤：结果不确定，禁止自动重放，交人工复核
        if (prevStep && prevStep.status === 'running' && (step.irreversible === true || prevStep.irreversible === true)) {
          const msg = `上次进程中断时不可逆步骤 ${step.id} 正在执行，结果不确定；为防止重复副作用需要人工确认（needs_review）`;
          const rec = { id: step.id, type: step.type, status: 'failed', startedAt: Date.now(), durationMs: 0, output: '', error: msg, attempts: prevStep.attempts || 0, uncertain: true };
          prevStep.status = 'needs_review';
          prevStep.error = msg;
          prevStep.endedAt = Date.now();
          taskStore.recordCheckpoint(task, { reason: 'needs_review', stepId: step.id, note: msg });
          await taskStore.save(task).catch(() => {});
          results.set(step.id, rec);
          run.steps.push(rec);
          outputs[step.id] = '';
          fatal ||= msg;
          needsReview = true;
          break;
        }

        if (runController.signal.aborted) {
          cancelled = true;
          const rec = { id: step.id, type: step.type, status: 'cancelled', startedAt: Date.now(), durationMs: 0, output: '', error: '已取消', attempts: 0 };
          results.set(step.id, rec);
          run.steps.push(rec);
          outputs[step.id] = '';
          if (prevStep) { prevStep.status = 'cancelled'; prevStep.error = '已取消'; prevStep.endedAt = Date.now(); }
          await taskStore.save(task).catch(() => {});
          continue;
        }

        // 执行前把步骤状态落盘（崩溃后能看到 running 状态）
        if (prevStep) {
          prevStep.status = 'running';
          prevStep.attempts = (prevStep.attempts || 0) + 1;
          prevStep.startedAt = Date.now();
          prevStep.error = '';
        }
        if (task) {
          taskStore.recordCheckpoint(task, { reason: 'step_start', stepId: step.id, note: `step ${step.id} attempt ${prevStep?.attempts || 1}` });
          await taskStore.save(task).catch(() => {});
          await this.saveRuns().catch(() => {});
        }

        const rec = await this.executeStep(schedule, step, run, runController, runCtx, results, outputs);
        results.set(step.id, rec);
        run.steps.push(rec);
        outputs[step.id] = rec.output;
        run.attempts = Math.max(run.attempts, rec.attempts || 0);

        if (rec.status === 'interrupted') {
          // 模拟/真实进程中断：步骤保持 running（不确定），任务与运行标记 interrupted，等待重启恢复
          if (prevStep) {
            prevStep.status = 'running';
            prevStep.error = rec.error || '进程中断';
            prevStep.attempts = Math.max(prevStep.attempts || 0, rec.attempts || 1);
          }
          if (task) {
            task.status = 'interrupted';
            task.lastError = rec.error || '进程中断';
            taskStore.recordCheckpoint(task, { reason: 'interrupted', stepId: step.id, note: rec.error || '' });
            await taskStore.save(task).catch(() => {});
          }
          fatal ||= rec.error || '运行中断';
          break;
        }

        if (prevStep) {
          const artifactRef = task
            ? await taskStore.writeArtifact(task, step.id, { output: rec.output, data: rec.data, files: rec.files, attempts: rec.attempts, error: rec.error || '' }).catch(() => '')
            : '';
          prevStep.status = rec.status;
          prevStep.attempts = Math.max(prevStep.attempts || 0, rec.attempts || 0);
          prevStep.endedAt = Date.now();
          prevStep.durationMs = rec.durationMs || 0;
          prevStep.error = rec.error || '';
          prevStep.outputRef = artifactRef;
          prevStep.outputPreview = truncateVal(rec.output, 500);
          prevStep.dataPreview = truncateVal(rec.data, 500);
          prevStep.files = rec.files || [];
        }
        if (task) {
          taskStore.recordCheckpoint(task, { reason: 'step_end', stepId: step.id, note: `${rec.status}` });
          await taskStore.save(task).catch(() => {});
          await this.saveRuns().catch(() => {});
        }
        if (rec.status !== 'success') {
          fatal ||= rec.error || `步骤 ${step.id} ${rec.status}`;
          if (rec.status === 'timeout') run.timedOut = true;
          if (rec.status === 'cancelled') cancelled = true;
        }
        if (runController.signal.aborted) cancelled = true;
      }

      // 同步 skipped/cancelled 等步骤状态到任务记录
      if (task) {
        for (const rec of run.steps) {
          const ts = task.steps.find((x) => x.id === rec.id);
          if (ts && ['skipped', 'cancelled'].includes(rec.status)) {
            ts.status = rec.status;
            ts.error = rec.error || '';
            ts.endedAt = Date.now();
          }
        }
      }

      const lastStep = run.steps[run.steps.length - 1];
      run.output = lastStep ? (typeof lastStep.output === 'string' ? lastStep.output : JSON.stringify(lastStep.output)) : '';
      const stepOutputs = {};
      for (const r of run.steps) stepOutputs[r.id] = { status: r.status, output: truncateVal(r.output, 2000), error: r.error || '', reused: Boolean(r.reused) };
      run.data = { steps: stepOutputs, outputs: Object.fromEntries(Object.entries(outputs).map(([k, v]) => [k, truncateVal(v, 2000)])), taskId: task?.id || '', resumed: run.trigger === 'resume' };
      const wasInterrupted = task?.status === 'interrupted';
      if (wasInterrupted) {
        run.status = 'interrupted';
        run.error = fatal || '进程中断，等待恢复';
      } else if (needsReview) {
        run.status = 'needs_review';
        run.error = fatal || '需要人工复核';
      } else if (cancelled || runController.signal.aborted) {
        run.status = 'cancelled';
        run.error = '已取消';
      } else if (fatal) {
        run.status = 'failed';
        run.error = fatal;
      } else {
        run.status = 'success';
        run.error = '';
      }
      if (task && !wasInterrupted) {
        task.status = run.status === 'success' ? 'success' : run.status === 'cancelled' ? 'cancelled' : run.status === 'needs_review' ? 'needs_review' : 'failed';
        if (run.status === 'cancelled') task.cancelReason = 'cancelled';
        if (run.error) task.lastError = run.error;
      }
    } catch (err) {
      run.status = runController.signal.aborted ? 'cancelled' : 'failed';
      run.error = String((err && err.message) || err).slice(0, 1000);
      if (task) {
        task.status = run.status === 'cancelled' ? 'cancelled' : 'failed';
        task.lastError = run.error;
        await taskStore.save(task).catch(() => {});
      }
    } finally {
      run.endedAt = Date.now();
      run.durationMs = run.endedAt - startedAt;
      // 同步统一 durable 任务状态（投影；不改变 scheduler 自身持久化格式）
      try {
        if (task) {
          const dt = await import('../durable-tasks.js');
          const dtId = 'dt_sched_' + task.id;
          const cur = await dt.getTask(dtId);
          if (cur && !dt.TERMINAL_STATES.has(cur.status)) {
            const map = { success: 'completed', needs_review: 'completed', failed: 'failed', cancelled: 'cancelled', interrupted: 'interrupted' };
            const status = map[run.status] || (run.status === 'timeout' ? 'failed' : 'failed');
            await dt.finishTask(dtId, status, { outputs: { schedulerTaskId: task.id, runStatus: run.status, outputPreview: String(run.output || '').slice(0, 1000), error: run.error || '' }, error: run.error || '', checkpoint: { schedulerTaskId: task.id, schedulerTaskStatus: task.status || '', steps: (task.steps || []).map((x) => ({ id: x.id, type: x.type, status: x.status || 'pending', error: x.error || '' })) }, finishedAt: status === 'interrupted' ? 0 : Date.now() }).catch(() => {});
          }
        }
      } catch { /* ignore */ }
      schedule.lastStatus = run.status;
      schedule.lastRunAt = run.startedAt;
      schedule.lastRunId = run.id;
      if (run.output !== undefined && typeof run.output !== 'string') run.output = truncateVal(run.output, 6000);
      try {
        if (task) await taskStore.save(task).catch(() => {});
        await this.saveSchedules();
        await this.saveRuns();
      } catch { /* ignore */ }
      this.bus.emit('run.completed', { runId: run.id, scheduleId: schedule.id, status: run.status, error: run.error, durationMs: run.durationMs, output: truncateVal(run.output, 1000), taskId: task?.id || '' }).catch(() => {});
      if (run.status === 'success') this.bus.emit('job.succeeded', { runId: run.id, scheduleId: schedule.id }).catch(() => {});
      else this.bus.emit('job.failed', { runId: run.id, scheduleId: schedule.id, status: run.status, error: run.error }).catch(() => {});
      if (run.status === 'interrupted') this.bus.emit('run.interrupted', { runId: run.id, scheduleId: schedule.id, taskId: task?.id || '' }).catch(() => {});
      if (['failed', 'needs_review', 'timeout'].includes(run.status)) {
        try {
          const dl = {
            id: 'dl_' + Date.now().toString(36) + '_' + crypto.randomBytes(2).toString('hex'),
            runId: run.id,
            scheduleId: schedule.id,
            taskId: task?.id || '',
            title: schedule.title,
            status: run.status,
            error: run.error || '',
            payload: run.payload || null,
            failedSteps: (run.steps || []).filter((x) => x.status !== 'success' && x.status !== 'skipped').map((x) => ({ id: x.id, status: x.status, error: x.error || '' })),
            createdAt: Date.now(),
          };
          this.deadLetters.push(dl);
          if (this.deadLetters.length > 100) this.deadLetters = this.deadLetters.slice(-100);
          await this.saveDeadLetters();
          this.bus.emit('dead_letter.created', dl).catch(() => {});
        } catch { /* ignore */ }
      }
    }
  }

  async executeStep(schedule, step, run, runController, runCtx, results, outputs) {
    const startedAt = Date.now();
    const definition = this.registry.getJobType(step.type);
    if (!definition) {
      return { id: step.id, type: step.type, status: 'failed', startedAt, durationMs: Date.now() - startedAt, output: '', error: `未注册的任务类型：${step.type}`, attempts: 0 };
    }
    if (isSafeMode() && (step.type === 'shell' || definition.risk === 'L3')) {
      return { id: step.id, type: step.type, status: 'failed', startedAt, durationMs: Date.now() - startedAt, output: '', error: `安全模式已禁用调度任务类型：${step.type}`, attempts: 0 };
    }
    if (['L2', 'L3'].includes(definition.risk) && !schedule.allowUnsafe) {
      return { id: step.id, type: step.type, status: 'failed', startedAt, durationMs: Date.now() - startedAt, output: '', error: `任务类型 ${step.type} 属于 ${definition.risk} 高风险，需显式 allowUnsafe:true`, attempts: 0 };
    }
    const maxAttempts = 1 + Math.max(0, Number(step.retries ?? schedule.retries ?? 0));
    const retryDelayMs = Math.max(0, Number(step.retryDelayMs ?? schedule.retryDelayMs ?? 1000));
    const timeoutMs = Math.max(10, Number(step.timeoutMs ?? schedule.timeoutMs) || this.config.defaultTimeoutMs);
    let lastError = '';
    let lastTimedOut = false;
    let attempts = 0;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      attempts = attempt;
      if (runController.signal.aborted) return { id: step.id, type: step.type, status: 'cancelled', startedAt, durationMs: Date.now() - startedAt, output: '', error: '已取消', attempts };
      const attemptController = new AbortController();
      const onAbort = () => attemptController.abort();
      if (runController.signal.aborted) attemptController.abort();
      else runController.signal.addEventListener('abort', onAbort, { once: true });
      let timer = null;
      let timedOut = false;
      const timeoutPromise = new Promise((_, reject) => {
        timer = setTimeout(() => {
          timedOut = true;
          try { attemptController.abort(); } catch { /* ignore */ }
          reject(Object.assign(new Error(`执行超时（${timeoutMs}ms）`), { name: 'TimeoutError' }));
        }, timeoutMs);
      });
      try {
        const stepResultsObj = {};
        for (const [k, v] of results.entries()) stepResultsObj[k] = { status: v.status, output: v.output, data: v.data, error: v.error };
        const templateCtx = {
          schedule: runCtx.schedule,
          scheduleId: runCtx.scheduleId,
          run: runCtx.run,
          payload: runCtx.payload,
          now: runCtx.now,
          steps: stepResultsObj,
          outputs,
          step: { id: step.id, type: step.type },
        };
        const ctx = {
          ...runCtx,
          step: { id: step.id, type: step.type },
          attempt,
          args: step.args,
          signal: attemptController.signal,
          outputs,
          steps: stepResultsObj,
          results,
        };
        const resolvedArgs = resolveTemplates(step.args || {}, templateCtx);
        const result = normalizeJobResult(await Promise.race([Promise.resolve().then(() => definition.handler(resolvedArgs, ctx)), timeoutPromise]));
        clearTimeout(timer);
        runController.signal.removeEventListener('abort', onAbort);
        if (!result.ok) {
          throw new Error(result.error || `任务返回失败：${truncateVal(result.output, 500)}`);
        }
        return {
          id: step.id,
          type: step.type,
          status: 'success',
          startedAt,
          durationMs: Date.now() - startedAt,
          output: result.output,
          data: result.data ?? null,
          files: result.files || [],
          error: '',
          attempts,
          timedOut: Boolean(result.timedOut),
        };
      } catch (err) {
        clearTimeout(timer);
        runController.signal.removeEventListener('abort', onAbort);
        // 模拟/真实进程中断：由任务处理器抛出 simulatedCrash（也用于崩溃恢复测试）
        if (err?.simulatedCrash || err?.name === 'SimulatedCrash') {
          return { id: step.id, type: step.type, status: 'interrupted', startedAt, durationMs: Date.now() - startedAt, output: '', error: String(err?.message || '进程中断').slice(0, 300), attempts, crashed: true };
        }
        if (runController.signal.aborted || err?.name === 'CancelError' || err?.name === 'AbortError') {
          return { id: step.id, type: step.type, status: 'cancelled', startedAt, durationMs: Date.now() - startedAt, output: '', error: '已取消', attempts };
        }
        lastTimedOut = timedOut || err?.name === 'TimeoutError';
        lastError = String((err && err.message) || err).slice(0, 1000);
        if (attempt < maxAttempts) {
          try {
            await sleep(retryDelayMs * 2 ** (attempt - 1), runController.signal);
          } catch {
            return { id: step.id, type: step.type, status: 'cancelled', startedAt, durationMs: Date.now() - startedAt, output: '', error: '已取消', attempts };
          }
        }
      }
    }
    return {
      id: step.id,
      type: step.type,
      status: lastTimedOut ? 'timeout' : 'failed',
      startedAt,
      durationMs: Date.now() - startedAt,
      output: '',
      error: lastError || (lastTimedOut ? '执行超时' : '执行失败'),
      attempts,
      timedOut: lastTimedOut,
    };
  }

  // ── 事件触发 ──────────────────────────────────────────────────
  async emitEvent(event, payload = {}) {
    const name = String(event || '').trim();
    if (!name) throw new Error('事件名不能为空');
    const busResult = await this.bus.emit(name, payload, { kernel: this });
    const matched = [];
    const deduped = [];
    const now = Date.now();
    for (const s of this.schedules.values()) {
      if (!s.enabled || s.trigger.type !== 'event') continue;
      if (s.trigger.event !== name) continue;
      if (!filterMatches(s.trigger.filter, payload)) continue;
      // 事件去重：同一计划 + 同一去重键在窗口内只触发一次（重复 webhook / 重试不重复执行）
      if (s.trigger.dedupeField) {
        const val = getPath(payload, s.trigger.dedupeField);
        if (val !== undefined && val !== null && val !== '') {
          const key = `${s.id}:${String(val)}`;
          const windowMs = Math.max(1000, Number(s.trigger.dedupeWindowMs) || 60000);
          const last = this.dedupe.get(key);
          if (last && now - last < windowMs) {
            deduped.push({ scheduleId: s.id, key: String(val) });
            continue;
          }
          this.dedupe.set(key, now);
        }
      }
      const run = this.enqueue(s, { trigger: 'event', payload, dueAt: now });
      matched.push({ scheduleId: s.id, runId: run.id });
    }
    this.processQueue();
    if (matched.length) { await this.saveRuns(); }
    if (matched.length || deduped.length) { await this.saveDedupe(); }
    return { ok: true, event: name, listeners: busResult.matched, triggered: matched, deduped };
  }

  // ── 扩展模块注册（受工作区信任门禁） ──────────────────────────
  async loadExtensions() {
    const sourcePrefix = 'extension:';
    for (const name of [...this.registry.jobTypes.keys()]) {
      if (this.registry.jobTypes.get(name).source?.startsWith(sourcePrefix)) this.registry.jobTypes.delete(name);
    }
    for (const name of [...this.registry.triggerTypes.keys()]) {
      if (this.registry.triggerTypes.get(name).source?.startsWith(sourcePrefix)) this.registry.triggerTypes.delete(name);
    }
    // 扩展事件监听器无法逐个移除；重新加载时保留旧监听（记录提示）
    const info = { loaded: [], errors: [], skipped: [], loadedAt: Date.now(), trusted: null };
    let trust = { trusted: true };
    try {
      const trustMod = await import('../trust.js');
      trust = await trustMod.getTrustStatus();
    } catch { /* ignore */ }
    info.trusted = Boolean(trust.trusted);
    if (!trust.trusted) {
      info.skipped.push('工作区未信任（受限模式），调度扩展模块不加载');
      this.extensions = info;
      return info;
    }
    let entries = [];
    try {
      entries = await fsp.readdir(this.extensionsDir(), { withFileTypes: true });
    } catch {
      entries = [];
    }
    const files = entries.filter((e) => e.isFile() && /\.(mjs|js)$/i.test(e.name)).sort((a, b) => a.name.localeCompare(b.name));
    for (const f of files.slice(0, 50)) {
      const abs = path.join(this.extensionsDir(), f.name);
      const source = sourcePrefix + f.name;
      try {
        const mod = await import(`file://${abs}?t=${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
        const registered = [];
        const api = {
          registerJobType: (def = {}) => {
            const entry = this.registry.registerJobType({ ...def, source, builtIn: false, override: def.override === true });
            registered.push(`job:${entry.name}`);
            return entry;
          },
          registerTriggerType: (name, def = {}) => {
            const entry = this.registry.registerTriggerType(name, { ...def, source, override: def.override === true });
            registered.push(`trigger:${entry.name}`);
            return entry;
          },
          on: (event, handler, opts = {}) => this.bus.on(event, handler, { ...opts, source }),
          kernel: this,
          registry: this.registry,
          bus: this.bus,
        };
        const fn = typeof mod.default === 'function' ? mod.default : typeof mod.register === 'function' ? mod.register : null;
        if (fn) await fn(api);
        // 兼容：导出 jobs / triggers 对象
        if (mod.jobs && typeof mod.jobs === 'object') {
          for (const [name, def] of Object.entries(mod.jobs)) {
            const spec = typeof def === 'function' ? { name, handler: def } : { name, ...(def || {}) };
            const entry = this.registry.registerJobType({ ...spec, source, builtIn: false });
            registered.push(`job:${entry.name}`);
          }
        }
        if (mod.triggers && typeof mod.triggers === 'object') {
          for (const [name, def] of Object.entries(mod.triggers)) {
            const entry = this.registry.registerTriggerType(name, { ...(def || {}), source });
            registered.push(`trigger:${entry.name}`);
          }
        }
        info.loaded.push({ file: f.name, registered });
      } catch (err) {
        info.errors.push({ file: f.name, error: String((err && err.message) || err).slice(0, 400) });
      }
    }
    this.extensions = info;
    return info;
  }

  // ── 生命周期 ──────────────────────────────────────────────────
  start({ tickMs = null } = {}) {
    if (tickMs && Number(tickMs) >= 50) { this.config.tickMs = Number(tickMs); this._runtimeTickMs = this.config.tickMs; }
    this.started = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(() => { this.tick().catch(() => {}); }, this.config.tickMs);
    this.timer.unref?.();
    return { tickMs: this.config.tickMs };
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.started = false;
  }

  async stopAll() {
    this.stop();
    for (const [runId, a] of this.active) {
      try { a.controller.abort(); } catch { /* ignore */ }
    }
    for (const r of this.runById.values()) {
      if (r.status === 'queued') {
        r.status = 'cancelled';
        r.error = '已取消';
        const t = r.taskId ? taskStore.get(r.taskId) : null;
        if (t) { t.status = 'cancelled'; t.cancelReason = '服务停止'; taskStore.save(t).catch(() => {}); }
      }
    }
    this.queue = [];
  }

  async resetForTests() {
    await this.stopAll();
    this.schedules.clear();
    this.runs = [];
    this.runById.clear();
    this.queue = [];
    this.active.clear();
    this.activeBySchedule.clear();
    this.dedupe.clear();
    this.deadLetters = [];
  }

  // ── 状态与历史 ────────────────────────────────────────────────
  listRuns({ scheduleId = '', status = '', limit = 50 } = {}) {
    let list = [...this.runs].reverse();
    if (scheduleId) list = list.filter((r) => r.scheduleId === String(scheduleId));
    if (status) list = list.filter((r) => r.status === String(status));
    return list.slice(0, Math.max(1, Math.min(500, Number(limit) || 50))).map((r) => this.publicRun(r));
  }

  publicRun(r) {
    return {
      id: r.id,
      scheduleId: r.scheduleId,
      taskId: r.taskId || '',
      resumeOf: r.resumeOf || '',
      reusedSteps: Array.isArray(r.reusedSteps) ? r.reusedSteps : [],
      title: r.title,
      trigger: r.trigger,
      status: r.status,
      priority: r.priority,
      createdAt: r.createdAt,
      dueAt: r.dueAt,
      startedAt: r.startedAt,
      endedAt: r.endedAt,
      durationMs: r.durationMs,
      attempts: r.attempts,
      steps: (r.steps || []).map((s) => ({
        id: s.id, type: s.type, status: s.status, attempts: s.attempts || 0,
        durationMs: s.durationMs || 0, error: s.error || '',
        output: truncateVal(s.output, 4000),
        files: s.files || [],
        reused: Boolean(s.reused),
        uncertain: Boolean(s.uncertain),
      })),
      output: typeof r.output === 'string' ? (r.output.length > 6000 ? r.output.slice(0, 6000) + '…' : r.output) : truncateVal(r.output, 6000),
      data: r.data || null,
      error: r.error || '',
      timedOut: Boolean(r.timedOut),
      logs: (r.logs || []).slice(-50),
      payload: r.payload || null,
    };
  }

  status() {
    return {
      name: this.name,
      started: this.started,
      paused: this.paused,
      tickMs: this.config.tickMs,
      maxConcurrent: this.config.maxConcurrent,
      defaultTimeoutMs: this.config.defaultTimeoutMs,
      historyLimit: this.config.historyLimit,
      misfirePolicy: this.config.misfirePolicy,
      schedules: this.schedules.size,
      enabledSchedules: [...this.schedules.values()].filter((s) => s.enabled).length,
      active: this.active.size,
      queued: this.queue.length,
      runs: this.runs.length,
      deadLetters: this.deadLetters.length,
      dedupeKeys: this.dedupe.size,
      jobTypes: this.registry.listJobTypes().map((j) => ({ name: j.name, risk: j.risk, source: j.source })),
      triggerTypes: this.registry.listTriggerTypes(),
      events: this.bus.list().map((e) => ({ event: e.event, source: e.source })),
      extensions: {
        loaded: this.extensions.loaded,
        errors: this.extensions.errors,
        skipped: this.extensions.skipped,
        trusted: this.extensions.trusted,
        loadedAt: this.extensions.loadedAt,
      },
    };
  }
}

export { resolveTemplates, normalizeJobResult, RISK_ORDER, getPath };
