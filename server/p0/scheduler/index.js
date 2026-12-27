// 调度器单例与对外兼容接口
import { SchedulerKernel } from './engine.js';
import { JobRegistry } from './registry.js';
import { EventBus } from './events.js';
import { registerBuiltinJobs } from './builtins.js';

export const schedulerRegistry = new JobRegistry();
export const schedulerBus = new EventBus();
export const schedulerKernel = new SchedulerKernel({ registry: schedulerRegistry, bus: schedulerBus, name: 'aegis' });
registerBuiltinJobs(schedulerKernel);

/** 注入运行时依赖（agent 执行/会话存储等），由 server/index.js 启动时调用 */
export function configureScheduler(runtime = {}) {
  schedulerKernel.runtime = { ...schedulerKernel.runtime, ...runtime };
  return schedulerKernel;
}

export async function initScheduler(runtime = null, { start = true } = {}) {
  if (runtime) configureScheduler(runtime);
  const status = await schedulerKernel.init();
  if (start) schedulerKernel.start();
  return status;
}

export function startScheduler(opts = {}) {
  return schedulerKernel.start(opts);
}

export function stopScheduler() {
  schedulerKernel.stop();
}

export async function stopAllSchedules() {
  await schedulerKernel.stopAll();
}

// ── 兼容旧 API（v0.9 的 scheduler.js 导出） ──
export function listSchedules() {
  return schedulerKernel.listSchedules();
}

export function addSchedule({ title, prompt, everyMin = 60, run } = {}) {
  const runFn = typeof run === 'function' ? run : null;
  let type = 'agent_prompt';
  let args = { prompt: String(prompt || '') };
  let extra = {};
  if (runFn) {
    const id = 'legacy_' + Math.random().toString(36).slice(2, 8);
    schedulerRegistry.registerJobType({ name: id, title: 'legacy custom', risk: 'L0', source: 'legacy', handler: async (a, ctx) => { await runFn(a.prompt ?? prompt, ctx); return { ok: true, output: 'ok' }; } });
    type = id;
    args = { prompt: String(prompt || '') };
    extra = { allowUnsafe: false };
  }
  const s = schedulerKernel.createSchedule({
    title,
    trigger: { type: 'interval', everyMs: Math.max(100, (Number(everyMin) || 60) * 60000) },
    steps: [{ id: 'main', type, args }],
    ...extra,
  });
  schedulerKernel.saveSchedules().catch(() => {});
  return { id: s.id, everyMin: Math.max(1, Number(everyMin) || 60), nextAt: s.nextAt };
}

export function removeSchedule(id) {
  const r = schedulerKernel.removeSchedule(id);
  if (r.ok) schedulerKernel.saveSchedules().catch(() => {});
  return r;
}
