// Git worktree 工具（L-05）
import { createWorktree, listWorktrees, removeWorktree } from '../p0/worktree.js';

export default [
  {
    name: 'worktree_create',
    description: '为代码工程创建 Git worktree（独立工作目录 + 分支），用于并行任务/隔离子代理改动；路径 workspace/code/.worktrees/<name>。',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: '名称（字母数字_-），如 feature-a' },
        branch: { type: 'string', description: '可选分支名，默认 wt/<name>' },
        base: { type: 'string', description: '可选基线提交/分支，默认 HEAD' },
      },
      required: ['name'],
    },
    async execute(args = {}) {
      const r = await createWorktree(args);
      return { ok: true, result: `已创建 worktree：${r.path}（分支 ${r.branch}）`, data: r };
    },
  },
  {
    name: 'worktree_list',
    description: '列出代码工程的所有 Git worktree。',
    parameters: { type: 'object', properties: {} },
    async execute() {
      const list = await listWorktrees();
      return { ok: true, result: list.map((w) => `${w.main ? '* ' : '  '}${w.path}${w.branch ? ` [${w.branch}]` : ''}`).join('\n') || '（无 worktree）', data: list };
    },
  },
  {
    name: 'worktree_remove',
    description: '移除指定 worktree（有未提交改动时需传 force=true）。',
    parameters: { type: 'object', properties: { name: { type: 'string' }, force: { type: 'boolean' } }, required: ['name'] },
    async execute(args = {}) {
      const r = await removeWorktree(args);
      return { ok: true, result: `已移除 worktree：${r.removed}` };
    },
  },
];
