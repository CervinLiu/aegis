// 规格驱动任务契约工具（L-07）
import { createSpec, listSpecs, readSpecTasks, updateSpecTask } from '../p0/spec.js';

export default [
  {
    name: 'spec_create',
    description: '为较复杂的开发/调研任务创建设计契约：生成 workspace/specs/<topic>/requirements.md、design.md、tasks.md（任务带依赖），并计算依赖波次。之后按波次逐步实现并更新任务状态。',
    parameters: {
      type: 'object',
      properties: {
        topic: { type: 'string', description: '主题/任务名（作为目录名）' },
        requirements: { type: 'string', description: '需求/验收标准（可选）' },
        design: { type: 'string', description: '设计说明（可选）' },
        tasks: {
          type: 'array',
          description: '任务列表：字符串或 {id,title,depends:[T1]}',
          items: { type: 'object', properties: { id: { type: 'string' }, title: { type: 'string' }, depends: { type: 'array', items: { type: 'string' } } } },
        },
      },
      required: ['topic'],
    },
    async execute(args = {}) {
      const r = await createSpec(args);
      const taskLines = r.tasks.map((t) => `${t.id}: ${t.title}${t.depends.length ? ` (depends ${t.depends.join(',')})` : ''}`).join('\n');
      return { ok: true, result: `已创建规格契约：${r.dir}/\n任务：\n${taskLines}\n依赖波次：${r.waves.waves.map((w) => w.join('+')).join(' → ') || '（无）'}${r.waves.blocked.length ? `\n阻塞/循环依赖：${r.waves.blocked.join(',')}` : ''}`, data: r };
    },
  },
  {
    name: 'spec_tasks',
    description: '查看规格契约（workspace/specs/<topic>/tasks.md）的任务列表、完成状态与当前可执行的依赖波次。',
    parameters: { type: 'object', properties: { topic: { type: 'string' } }, required: ['topic'] },
    async execute(args = {}) {
      const r = await readSpecTasks(args);
      const lines = r.tasks.map((t) => `${t.done ? '[x]' : '[ ]'} ${t.id}: ${t.title}${t.depends.length ? `（依赖 ${t.depends.join(',')}）` : ''}`);
      return { ok: true, result: `规格：${r.dir}\n${lines.join('\n')}\n下一波可执行：${r.waves.waves[0]?.join(', ') || '（全部完成或存在阻塞）'}${r.waves.blocked.length ? `；阻塞：${r.waves.blocked.join(',')}` : ''}`, data: r };
    },
  },
  {
    name: 'spec_update_task',
    description: '把规格契约中的某个任务标记为完成/未完成（更新 tasks.md）。',
    parameters: { type: 'object', properties: { topic: { type: 'string' }, id: { type: 'string' }, done: { type: 'boolean', description: '默认 true' } }, required: ['topic', 'id'] },
    async execute(args = {}) {
      const r = await updateSpecTask({ topic: args.topic, id: args.id, done: args.done !== false });
      return { ok: true, result: `任务 ${r.task.id} 已标记为${r.task.done ? '完成' : '未完成'}；下一波：${r.waves.waves[0]?.join(', ') || '（无）'}` };
    },
  },
];
