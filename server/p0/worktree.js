// Git worktree 隔离（L-05）：在 workspace/code/.worktrees/<name> 创建独立工作树，便于并行任务/子代理隔离
import path from 'node:path';
import { CODE_ROOT, hasRepo, runGit } from './git.js';

function wtPath(name) {
  return path.join(CODE_ROOT, '.worktrees', name);
}
function wtRel(name) {
  return `workspace/code/.worktrees/${name}`;
}

export async function createWorktree({ name, branch = '', base = 'HEAD' } = {}) {
  const n = String(name || '').trim();
  if (!/^[a-zA-Z0-9_-]{1,40}$/.test(n)) throw new Error('worktree 名称只能包含字母/数字/下划线/短横线（1-40 字符）');
  if (!(await hasRepo())) throw new Error('workspace/code 尚未初始化 Git 仓库（先调用 git_init）');
  const wtBranch = String(branch || `wt/${n}`).replace(/[^a-zA-Z0-9_./-]/g, '-');
  const dir = wtPath(n);
  const existing = await runGit(['worktree', 'list']);
  if (existing.stdout.includes(dir)) throw new Error(`worktree 已存在：${wtRel(n)}`);
  let r = await runGit(['worktree', 'add', '-b', wtBranch, dir, base]);
  if (!r.ok) {
    // 分支已存在时直接检出已有分支
    r = await runGit(['worktree', 'add', dir, wtBranch]);
  }
  if (!r.ok) throw new Error((r.stderr || r.stdout || 'git worktree add 失败').slice(0, 600));
  return { ok: true, name: n, path: wtRel(n), abs: dir, branch: wtBranch };
}

export async function listWorktrees() {
  if (!(await hasRepo())) throw new Error('workspace/code 尚未初始化 Git 仓库');
  const r = await runGit(['worktree', 'list', '--porcelain']);
  if (!r.ok) throw new Error((r.stderr || 'git worktree list 失败').slice(0, 400));
  const list = [];
  let cur = null;
  for (const line of r.stdout.split('\n')) {
    if (line.startsWith('worktree ')) {
      if (cur) list.push(cur);
      cur = { path: line.slice(9).trim(), branch: '', head: '', bare: false };
    } else if (cur && line.startsWith('branch ')) cur.branch = line.slice(7).replace('refs/heads/', '');
    else if (cur && line.startsWith('HEAD ')) cur.head = line.slice(5);
  }
  if (cur) list.push(cur);
  return list.map((w) => ({ ...w, path: path.relative(CODE_ROOT, w.path).startsWith('..') ? w.path : 'workspace/code/' + path.relative(CODE_ROOT, w.path).split(path.sep).join('/'), main: w.path === CODE_ROOT }));
}

export async function removeWorktree({ name, force = false } = {}) {
  const n = String(name || '').trim();
  if (!/^[a-zA-Z0-9_-]{1,40}$/.test(n)) throw new Error('worktree 名称非法');
  const dir = wtPath(n);
  const args = ['worktree', 'remove', ...(force ? ['--force'] : []), dir];
  const r = await runGit(args);
  if (!r.ok) throw new Error((r.stderr || r.stdout || 'git worktree remove 失败').slice(0, 500));
  return { ok: true, name: n, removed: wtRel(n) };
}
