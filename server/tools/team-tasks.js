// Agent Teams 共享任务板工具
import { createTeamTask, dispatchTeamTasks, getTeamTask, listTeamTasks, teamBoardSummary, updateTeamTask } from '../p0/team-tasks.js';

export default [
  {
    name: 'team_task_create',
    description: '在 Agent Teams 共享任务板创建任务（团队所有代理可见）：title/description/assignee/priority/dependsOn/tags。',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string' }, description: { type: 'string' }, assignee: { type: 'string' },
        priority: { type: 'string', enum: ['low', 'normal', 'high', 'urgent'] },
        dependsOn: { type: 'array', items: { type: 'string' } }, tags: { type: 'array', items: { type: 'string' } },
      },
      required: ['title'],
    },
    async execute(args = {}, context = {}) {
      try {
        const t = await createTeamTask({ ...args, createdBy: context.agentName || 'lead' });
        return { ok: true, result: `已创建团队任务 ${t.id}：${t.title}`, data: t };
      } catch (err) { return { ok: false, result: '创建任务失败：' + String(err?.message || err) }; }
    },
  },
  {
    name: 'team_task_list',
    description: '查看团队任务板（可按 status/assignee 过滤）。',
    parameters: { type: 'object', properties: { status: { type: 'string' }, assignee: { type: 'string' }, limit: { type: 'number' } } },
    async execute(args = {}) {
      const tasks = await listTeamTasks({ status: args.status, assignee: args.assignee, limit: args.limit });
      return { ok: true, result: tasks.length ? await teamBoardSummary() : '（没有匹配的团队任务）', data: { tasks } };
    },
  },
  {
    name: 'team_task_get',
    description: '获取单个团队任务详情与依赖状态。',
    parameters: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    async execute(args = {}) {
      const t = await getTeamTask(args.id);
      if (!t) return { ok: false, result: '任务不存在：' + args.id };
      const deps = await listTeamTasks({ limit: 1000 });
      const depStatus = (t.dependsOn || []).map((d) => ({ id: d, status: deps.find((x) => x.id === d)?.status || 'missing' }));
      return { ok: true, result: JSON.stringify({ ...t, dependencyStatus: depStatus }, null, 2), data: { ...t, dependencyStatus: depStatus } };
    },
  },
  {
    name: 'team_dispatch',
    description: '团队自动派发（L2）：把 pending 且依赖已完成的团队任务交给持久子代理（已有/新建 idle 子代理），可等待完成；每个任务通过 send_message 派发并要求其完成后更新任务板。',
    parameters: { type: 'object', properties: { maxTasks: { type: 'number' }, wait: { type: 'boolean' }, timeoutMs: { type: 'number' } } },
    async execute(args = {}, context = {}) {
      try {
        const r = await dispatchTeamTasks({ context, maxTasks: args.maxTasks || 5, wait: args.wait !== false, timeoutMs: args.timeoutMs || 180000 });
        return { ok: true, result: `已派发 ${r.assigned.length} 个任务${r.waited.length ? `，等待 ${r.waited.length} 个：\n` + r.waited.map((w) => `- ${w.agent} [${w.status}] ${w.lastResult}`).join('\n') : ''}\n${r.board.map((t) => `- ${t.id} [${t.status}${t.assignee ? ' @' + t.assignee : ''}] ${t.title}`).join('\n')}`, data: r };
      } catch (err) { return { ok: false, result: '派发失败：' + String(err?.message || err) }; }
    },
  },
  {
    name: 'team_task_update',
    description: '更新团队任务：status（pending/in_progress/completed/blocked/cancelled）、assignee、priority、description、result、notes、dependsOn；completed 前会检查依赖（force=true 可跳过）。',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string' }, status: { type: 'string' }, assignee: { type: 'string' }, title: { type: 'string' }, description: { type: 'string' }, priority: { type: 'string' },
        dependsOn: { type: 'array', items: { type: 'string' } }, result: { type: 'string' }, notes: { type: 'string' }, force: { type: 'boolean' },
      },
      required: ['id'],
    },
    async execute(args = {}) {
      try {
        const t = await updateTeamTask(args.id, args);
        return { ok: true, result: `已更新团队任务 ${t.id} [${t.status}]：${t.title}`, data: t };
      } catch (err) { return { ok: false, result: '更新任务失败：' + String(err?.message || err) }; }
    },
  },
];
