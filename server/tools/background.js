// P1 后台任务工具：启动命令、查询状态/日志
import { getTask, listTasks, runTask } from '../p0/tasks.js';
import { resolveDataPath } from '../util.js';

export default [
  {
    name: 'background_run',
    description: '在后台执行一条命令（如安装依赖、启动服务、批量转换），立即返回任务 ID；之后可用 background_status 查看状态与日志。',
    parameters: {
      type: 'object',
      properties: {
        command: { type: 'string', description: '要执行的命令（Windows cmd 语法）' },
        title: { type: 'string', description: '任务名称（便于识别）' },
        cwd: { type: 'string', description: '可选工作目录（默认程序目录）' },
      },
      required: ['command'],
    },
    async execute(args) {
      let cwd;
      if (args.cwd) {
        cwd = resolveDataPath(String(args.cwd), { allowedRoots: ['workspace'] });
      }
      const task = runTask({ command: args.command, title: args.title || '后台任务', cwd });
      return { ok: true, result: `已在后台启动：${task.title}（任务 ID：${task.id}）`, taskId: task.id };
    },
  },
  {
    name: 'background_status',
    description: '查看后台任务状态与最近日志。不传 taskId 时列出最近任务。',
    parameters: {
      type: 'object',
      properties: { taskId: { type: 'string', description: '任务 ID（可选）' } },
    },
    async execute(args) {
      if (args.taskId) {
        const task = getTask(args.taskId);
        if (!task) return { ok: false, result: '任务不存在' };
        return { ok: true, result: `任务 ${task.id}：${task.status}（退出码 ${task.exitCode ?? '-'}）\n日志：\n${task.logs.slice(-3000)}` };
      }
      const list = listTasks();
      return { ok: true, result: list.length ? list.map((t) => `${t.id} [${t.status}] ${t.title}`).join('\n') : '暂无后台任务' };
    },
  },
];
