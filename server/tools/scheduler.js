// 调度框架工具：创建/注册/更新/运行/暂停计划，查询状态与历史，触发事件与重载扩展
import { schedulerKernel } from '../p0/scheduler/index.js';

function requireScheduler() {
  if (!schedulerKernel.loaded) {
    // 允许工具在引擎尚未 init 时也能工作（测试/嵌入式场景）：初始化内置触发器不需要运行时
    schedulerKernel.registry.registerTriggerType('interval', { description: '固定间隔触发', nextAt: (t, from) => from + t.everyMs, override: true });
    schedulerKernel.registry.registerTriggerType('cron', { description: 'cron 表达式', nextAt: () => null, override: true });
  }
  return schedulerKernel;
}

export default [
  {
    name: 'schedule_create',
    description: '创建定时/事件驱动的调度计划。trigger 支持：{type:"interval",everyMs|everyMin}、{type:"cron",expr:"0 9 * * 1-5"}、{type:"once",at}、{type:"event",event,filter?}、{type:"manual"}。任务用 job:{type,args} 或 workflow:[{id,type,args,dependsOn,timeoutMs,retries}]；可用任务类型见 scheduler_job_types（agent_prompt/tool_call/http_request/shell/reindex_files/notify/delay/emit_event 及受信扩展）。',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        trigger: { type: 'object', description: '触发器配置；或直接传 cron/everyMs/everyMin/at/event 字段' },
        cron: { type: 'string' },
        everyMs: { type: 'number' },
        everyMin: { type: 'number' },
        at: { type: ['number', 'string'] },
        event: { type: 'string' },
        filter: { type: 'object' },
        job: { type: 'object', description: '{type, args}' },
        workflow: { type: 'array', items: { type: 'object' } },
        prompt: { type: 'string', description: '简写：创建 agent_prompt 任务' },
        priority: { type: 'number' },
        retries: { type: 'number' },
        retryDelayMs: { type: 'number' },
        timeoutMs: { type: 'number' },
        misfire: { type: 'string', enum: ['skip', 'run_once', 'catch_up'] },
        allowUnsafe: { type: 'boolean', description: '允许高风险任务类型（如 shell/tool_call L3）；默认 false' },
        allowRisk: { type: 'string', enum: ['L0', 'L1', 'L2', 'L3'] },
        tags: { type: 'array', items: { type: 'string' } },
        key: { type: 'string', description: '可选幂等键' },
      },
    },
    async execute(args = {}) {
      const kernel = requireScheduler();
      const s = kernel.createSchedule({ ...args, allowUnsafe: false });
      await kernel.saveSchedules().catch(() => {});
      return { ok: true, result: `已创建计划「${s.title}」（${s.id}），触发器 ${JSON.stringify(s.trigger)}，下次触发 ${s.nextAt ? new Date(s.nextAt).toLocaleString() : '无（事件/手动）'}`, data: kernel.publicSchedule(s) };
    },
  },
  {
    name: 'schedule_register',
    description: '按 key 幂等注册调度计划：同一 key 已存在则更新，不存在则创建。适合同一工作流重复注册、由技能/扩展声明的固定计划。',
    parameters: {
      type: 'object',
      properties: {
        key: { type: 'string', description: '幂等键（必填）' },
        title: { type: 'string' },
        trigger: { type: 'object' },
        job: { type: 'object' },
        workflow: { type: 'array', items: { type: 'object' } },
        prompt: { type: 'string' },
        priority: { type: 'number' },
        retries: { type: 'number' },
        timeoutMs: { type: 'number' },
        allowUnsafe: { type: 'boolean' },
        allowRisk: { type: 'string' },
        enabled: { type: 'boolean' },
      },
      required: ['key'],
    },
    async execute(args = {}) {
      const kernel = requireScheduler();
      const s = kernel.createSchedule({ ...args, allowUnsafe: false, key: String(args.key) });
      await kernel.saveSchedules().catch(() => {});
      return { ok: true, result: `已注册计划「${s.title}」（${s.id}，key=${s.key}）`, data: kernel.publicSchedule(s) };
    },
  },
  {
    name: 'schedule_list',
    description: '列出全部调度计划（触发器、启用状态、下次触发、最近运行状态）。',
    parameters: { type: 'object', properties: { includeDisabled: { type: 'boolean' } } },
    async execute(args = {}) {
      const kernel = requireScheduler();
      const list = kernel.listSchedules({ includeDisabled: args.includeDisabled !== false });
      return { ok: true, result: list.length ? list.map((s) => `- ${s.id}「${s.title}」${s.enabled ? '' : '（已暂停）'} ${JSON.stringify(s.trigger)} 下次=${s.nextAt ? new Date(s.nextAt).toLocaleString() : '-'} 最近=${s.lastStatus || '-'}`).join('\n') : '暂无调度计划', data: list };
    },
  },
  {
    name: 'schedule_update',
    description: '更新调度计划（标题/触发器/任务/优先级/重试/启用状态等，只传要改的字段）。',
    parameters: { type: 'object', properties: { id: { type: 'string' }, patch: { type: 'object' } }, required: ['id'] },
    async execute(args = {}) {
      const kernel = requireScheduler();
      const patch = { ...(args.patch || {}), ...(args.trigger !== undefined ? { trigger: args.trigger } : {}), ...(args.title !== undefined ? { title: args.title } : {}), ...(args.enabled !== undefined ? { enabled: args.enabled } : {}) };
      delete patch.allowUnsafe;
      const s = kernel.updateSchedule(args.id, patch);
      await kernel.saveSchedules().catch(() => {});
      return { ok: true, result: `已更新计划「${s.title}」（${s.id}）`, data: kernel.publicSchedule(s) };
    },
  },
  {
    name: 'schedule_delete',
    description: '删除调度计划（运行历史保留）。',
    parameters: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    async execute(args = {}) {
      const kernel = requireScheduler();
      const r = kernel.removeSchedule(args.id);
      if (!r.ok) return { ok: false, result: r.message || '删除失败' };
      await kernel.saveSchedules().catch(() => {});
      return { ok: true, result: `已删除计划 ${args.id}` };
    },
  },
  {
    name: 'schedule_run',
    description: '立即手动运行一次调度计划，返回 runId；用 schedule_runs 查看结果（执行是异步的）。',
    parameters: { type: 'object', properties: { id: { type: 'string' }, payload: { type: 'object' } }, required: ['id'] },
    async execute(args = {}) {
      const kernel = requireScheduler();
      try {
        const run = kernel.runNow(args.id, { payload: args.payload && typeof args.payload === 'object' ? args.payload : null });
        return { ok: true, result: `已触发运行 ${args.id}（runId=${run.id}）`, data: { runId: run.id } };
      } catch (err) {
        return { ok: false, result: String(err.message || err) };
      }
    },
  },
  {
    name: 'schedule_pause',
    description: '暂停/恢复调度计划（enabled=false/true）。',
    parameters: { type: 'object', properties: { id: { type: 'string' }, paused: { type: 'boolean', description: '默认 true 暂停；false 恢复' } }, required: ['id'] },
    async execute(args = {}) {
      const kernel = requireScheduler();
      const paused = args.paused !== false;
      const cur = kernel.schedules.get(String(args.id));
      if (!cur) return { ok: false, result: '定时任务不存在' };
      const patch = { enabled: !paused };
      if (!paused && cur.trigger.type !== 'event' && cur.trigger.type !== 'manual' && (cur.nextAt === null || cur.nextAt === undefined)) patch.trigger = cur.trigger;
      const s = kernel.updateSchedule(args.id, patch);
      await kernel.saveSchedules().catch(() => {});
      return { ok: true, result: paused ? `已暂停计划 ${args.id}` : `已恢复计划 ${args.id}，下次触发 ${s.nextAt ? new Date(s.nextAt).toLocaleString() : '-'}` };
    },
  },
  {
    name: 'schedule_runs',
    description: '查看调度运行历史与结果（可按计划、状态过滤）。',
    parameters: { type: 'object', properties: { scheduleId: { type: 'string' }, status: { type: 'string' }, limit: { type: 'number' } } },
    async execute(args = {}) {
      const kernel = requireScheduler();
      const runs = kernel.listRuns({ scheduleId: args.scheduleId || '', status: args.status || '', limit: Number(args.limit) || 20 });
      return {
        ok: true,
        result: runs.length
          ? runs.map((r) => `- ${r.id} [${r.status}] ${r.title}（${r.trigger}，${r.durationMs}ms）${r.error ? ' 错误：' + r.error.slice(0, 160) : ''}${r.output ? '\n  输出：' + String(r.output).slice(0, 300) : ''}`).join('\n')
          : '暂无运行记录',
        data: runs,
      };
    },
  },
  {
    name: 'schedule_cancel_run',
    description: '取消一个排队或运行中的调度运行。',
    parameters: { type: 'object', properties: { runId: { type: 'string' } }, required: ['runId'] },
    async execute(args = {}) {
      const kernel = requireScheduler();
      const r = kernel.cancelRun(args.runId);
      return { ok: Boolean(r.ok), result: r.ok ? `已请求取消 ${args.runId}` : r.message || '取消失败' };
    },
  },
  {
    name: 'scheduler_status',
    description: '查看调度器状态（并发、队列、运行中、任务类型/触发器类型、扩展加载、最近历史数量）。',
    parameters: { type: 'object', properties: {} },
    async execute() {
      const st = requireScheduler().status();
      return { ok: true, result: `调度器：计划 ${st.schedules}（启用 ${st.enabledSchedules}），运行中 ${st.active}，排队 ${st.queued}；并发上限 ${st.maxConcurrent}；任务类型 ${st.jobTypes.map((j) => j.name).join('/')}；触发器 ${st.triggerTypes.map((t) => t.name).join('/')}；扩展 ${st.extensions.loaded.length} 个${st.extensions.trusted === false ? '（未信任受限）' : ''}`, data: st };
    },
  },
  {
    name: 'scheduler_job_types',
    description: '列出调度器已注册的任务类型与触发器类型（含内置与工作区 scheduler-extensions/ 受信扩展注册的）。',
    parameters: { type: 'object', properties: {} },
    async execute() {
      const kernel = requireScheduler();
      const jobs = kernel.registry.listJobTypes();
      const triggers = kernel.registry.listTriggerTypes();
      return { ok: true, result: `任务类型：\n${jobs.map((j) => `- ${j.name}（${j.risk}${j.builtIn ? '' : '，扩展'}）：${j.description}`).join('\n')}\n触发器类型：${triggers.map((t) => t.name).join('、')}`, data: { jobTypes: jobs, triggerTypes: triggers } };
    },
  },
  {
    name: 'scheduler_reload_extensions',
    description: '重新加载工作区 scheduler-extensions/ 下的受信调度扩展模块（未信任工作区不会加载）。',
    parameters: { type: 'object', properties: {} },
    async execute() {
      const kernel = requireScheduler();
      const info = await kernel.loadExtensions();
      return { ok: true, result: `调度扩展：加载 ${info.loaded.length} 个${info.errors.length ? `，错误 ${info.errors.length} 个` : ''}${info.skipped?.length ? `；跳过：${info.skipped.join('；')}` : ''}`, data: info };
    },
  },
  {
    name: 'scheduler_event_emit',
    description: '触发一个调度事件（event 类计划会按 filter 匹配并运行；扩展监听器也会收到）。',
    parameters: { type: 'object', properties: { event: { type: 'string' }, payload: { type: 'object' } }, required: ['event'] },
    async execute(args = {}) {
      const kernel = requireScheduler();
      const r = await kernel.emitEvent(args.event, args.payload && typeof args.payload === 'object' ? args.payload : {});
      return { ok: true, result: `事件 ${args.event}：监听器 ${r.listeners} 个，触发计划 ${r.triggered.length} 个${r.triggered.length ? '（' + r.triggered.map((t) => t.scheduleId).join(', ') + '）' : ''}`, data: r };
    },
  },
];
