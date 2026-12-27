// 代码工程 Git 工具：init/status/diff/commit/log/checkout（限定 workspace/code）
import { gitBranch, gitCheckout, gitCommit, gitDiff, gitInit, gitLog, gitMerge, gitShow, gitStage, gitStash, gitStatus, gitUnstage } from '../p0/git.js';

export default [
  {
    name: 'git_init',
    description: '在代码工程目录 workspace/code 初始化 Git 仓库并提交初始快照（可重复调用）。',
    parameters: { type: 'object', properties: {} },
    async execute() {
      const r = await gitInit();
      return { ok: true, result: r.message + (r.output ? '\n' + r.output : ''), data: r };
    },
  },
  {
    name: 'git_status',
    description: '查看代码工程 workspace/code 的 Git 状态（分支、改动文件列表）。',
    parameters: { type: 'object', properties: {} },
    async execute() {
      const r = await gitStatus();
      return { ok: true, result: r.repo ? `${r.branch}\n${r.status || '（工作区干净）'}` : r.message, data: r };
    },
  },
  {
    name: 'git_diff',
    description: '查看代码工程未提交改动的 unified diff（可用 file 限定单个文件；staged=true 查看暂存区）。',
    parameters: {
      type: 'object',
      properties: { file: { type: 'string', description: '可选：相对 workspace/code 的文件路径' }, staged: { type: 'boolean' } },
    },
    async execute(args = {}) {
      const r = await gitDiff({ staged: Boolean(args.staged), file: args.file ? String(args.file) : '' });
      return { ok: true, result: r.diff.slice(0, 20000), data: r };
    },
  },
  {
    name: 'git_commit',
    description: '把代码工程当前改动提交到 Git（默认 add -A 后 commit），返回提交信息。',
    parameters: {
      type: 'object',
      properties: { message: { type: 'string', description: '提交说明' }, addAll: { type: 'boolean', description: '默认 true' } },
      required: ['message'],
    },
    async execute(args = {}) {
      const r = await gitCommit({ message: String(args.message || 'aegis 自动提交'), addAll: args.addAll !== false });
      return { ok: true, result: r.committed ? `已提交：${r.head || r.output}` : r.message, data: r };
    },
  },
  {
    name: 'git_log',
    description: '查看代码工程的最近提交记录。',
    parameters: { type: 'object', properties: { limit: { type: 'number', description: '条数，默认 10，最多 50' } } },
    async execute(args = {}) {
      const r = await gitLog({ limit: args.limit });
      return { ok: true, result: r.log };
    },
  },
  {
    name: 'git_branch',
    description: '管理代码工程 Git 分支：action=list 列出、create 创建（name）、switch 切换（name）、delete 删除（name，拒绝 main/master）。',
    parameters: { type: 'object', properties: { action: { type: 'string', enum: ['list', 'create', 'switch', 'delete'] }, name: { type: 'string' } }, required: ['action'] },
    async execute(args = {}) {
      const r = await gitBranch(args);
      return { ok: true, result: r.branches || r.message || r.output || 'ok', data: r };
    },
  },
  {
    name: 'git_stage',
    description: '把改动暂存（git add）；files 指定路径则只暂存这些路径，否则全部暂存（默认）。',
    parameters: { type: 'object', properties: { files: { type: 'array', items: { type: 'string' } } } },
    async execute(args = {}) {
      const r = await gitStage({ files: args.files || [] });
      return { ok: true, result: r.message, data: r };
    },
  },
  {
    name: 'git_unstage',
    description: '取消暂存（git reset HEAD）；可选 files 指定路径。',
    parameters: { type: 'object', properties: { files: { type: 'array', items: { type: 'string' } } } },
    async execute(args = {}) {
      const r = await gitUnstage({ files: args.files || [] });
      return { ok: true, result: r.message, data: r };
    },
  },
  {
    name: 'git_stash',
    description: 'Git 暂存区：action=push 保存当前改动（message 可选）、list 查看、pop/apply 恢复、drop 丢弃一条。',
    parameters: { type: 'object', properties: { action: { type: 'string', enum: ['push', 'list', 'pop', 'apply', 'drop'] }, message: { type: 'string' } }, required: ['action'] },
    async execute(args = {}) {
      const r = await gitStash(args);
      return { ok: true, result: r.list || r.message || r.output || 'ok', data: r };
    },
  },
  {
    name: 'git_merge',
    description: '把指定分支合并到当前分支（--no-edit）；冲突时报错并保留冲突现场。',
    parameters: { type: 'object', properties: { branch: { type: 'string' }, message: { type: 'string' } }, required: ['branch'] },
    async execute(args = {}) {
      const r = await gitMerge(args);
      return { ok: true, result: r.message || r.output, data: r };
    },
  },
  {
    name: 'git_show',
    description: '查看某次提交/引用（ref 默认 HEAD）的摘要，或某文件在该版本中的内容。',
    parameters: { type: 'object', properties: { ref: { type: 'string' }, file: { type: 'string' } } },
    async execute(args = {}) {
      const r = await gitShow(args);
      return { ok: true, result: r.output, data: r };
    },
  },
  {
    name: 'git_checkout',
    description: '切换分支/提交，或把某个文件恢复到指定版本（ref 默认 HEAD；file 可选）。注意会覆盖工作区改动。',
    parameters: {
      type: 'object',
      properties: { ref: { type: 'string', description: '分支名/提交号，默认 HEAD' }, file: { type: 'string', description: '可选：只恢复某个文件' } },
    },
    async execute(args = {}) {
      const r = await gitCheckout({ ref: args.ref || 'HEAD', file: args.file ? String(args.file) : '' });
      return { ok: true, result: r.output };
    },
  },
];
