// 任务待办工具：会话内 todo 列表（持久化到会话对象，供系统提示与 UI 使用）
import { HttpError } from '../util.js';

const VALID = new Set(['pending', 'in_progress', 'completed']);

function todoList(conversation) {
  return Array.isArray(conversation?.todos) ? conversation.todos : [];
}

function formatTodos(todos) {
  if (!todos.length) return '（当前没有待办）';
  const mark = { pending: '[ ]', in_progress: '[~]', completed: '[x]' };
  return todos.map((t, i) => `${i + 1}. ${mark[t.status] || '[ ]'} ${t.content}`).join('\n');
}

export default [
  {
    name: 'goal_update',
    description: '更新当前对话的会话目标状态（active/done）与完成说明；用于目标模式：先由用户/接口设定目标与验收标准，完成并自检后标记 done。',
    parameters: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['active', 'done'] },
        note: { type: 'string', description: '完成说明/自检结果' },
      },
      required: ['status'],
    },
    async execute(args = {}, context = {}) {
      const goal = context.conversation && context.conversation.goal;
      if (!goal) return { ok: false, result: '当前对话没有设定目标（请先在界面或 API 设置会话目标）' };
      goal.status = args.status === 'done' ? 'done' : 'active';
      goal.note = String(args.note || '').slice(0, 1000);
      goal.updatedAt = Date.now();
      return { ok: true, result: `会话目标已标记为 ${goal.status}${goal.note ? `：${goal.note}` : ''}` };
    },
  },
  {
    name: 'todo_write',
    description: '创建/更新当前对话的任务待办列表（用于多步骤任务的进度跟踪）。传入完整列表（替换旧列表）；每完成一步及时更新状态。',
    parameters: {
      type: 'object',
      properties: {
        todos: {
          type: 'array',
          description: '待办列表（完整替换）',
          items: {
            type: 'object',
            properties: {
              content: { type: 'string' },
              status: { type: 'string', enum: ['pending', 'in_progress', 'completed'] },
            },
            required: ['content'],
          },
        },
      },
      required: ['todos'],
    },
    async execute(args = {}, context = {}) {
      if (!Array.isArray(args.todos)) throw new HttpError(400, 'todos 必须是数组');
      const todos = args.todos
        .filter((t) => t && String(t.content || '').trim())
        .slice(0, 50)
        .map((t) => ({
          content: String(t.content).trim().slice(0, 300),
          status: VALID.has(t.status) ? t.status : 'pending',
        }));
      const conv = context.conversation;
      if (conv) conv.todos = todos;
      return { ok: true, result: `待办已更新（${todos.length} 条）：\n${formatTodos(todos)}`, todos };
    },
  },
  {
    name: 'todo_read',
    description: '读取当前对话的待办列表与进度。',
    parameters: { type: 'object', properties: {} },
    async execute(_args = {}, context = {}) {
      const todos = todoList(context.conversation);
      return { ok: true, result: `当前待办：\n${formatTodos(todos)}`, todos };
    },
  },
];
