// 代码工程 Git 集成：限制在 workspace/code 内，统一用 spawn 参数数组（不拼 shell）
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { WORKSPACE_DIR } from '../util.js';

export const CODE_ROOT = path.join(WORKSPACE_DIR, 'code');

export function runGit(args, { cwd = CODE_ROOT, timeoutMs = 30000 } = {}) {
  return new Promise((resolve) => {
    const child = spawn('git', args, { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        /* ignore */
      }
    }, timeoutMs);
    child.stdout.on('data', (c) => {
      if (stdout.length < 200000) stdout += c.toString();
    });
    child.stderr.on('data', (c) => {
      if (stderr.length < 50000) stderr += c.toString();
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({ ok: false, code: -1, stdout, stderr: err.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ ok: code === 0, code, stdout: stdout.trim(), stderr: stderr.trim() });
    });
  });
}

async function ensureRoot() {
  await fs.mkdir(CODE_ROOT, { recursive: true });
}

export async function hasRepo() {
  try {
    await fs.access(path.join(CODE_ROOT, '.git'));
    return true;
  } catch {
    return false;
  }
}

function gitError(r, fallback) {
  const msg = (r.stderr || r.stdout || fallback || 'git 命令失败').replace(/\s+/g, ' ').trim();
  return new Error(msg.slice(0, 800));
}

async function commitIdentity() {
  const name = await runGit(['config', 'user.name']);
  const email = await runGit(['config', 'user.email']);
  const extra = [];
  if (!name.ok || !name.stdout) extra.push('-c', 'user.name=aegis');
  if (!email.ok || !email.stdout) extra.push('-c', 'user.email=aegis@local');
  return extra;
}

export async function gitInit() {
  await ensureRoot();
  if (!(await hasRepo())) {
    const r = await runGit(['init']);
    if (!r.ok) throw gitError(r, 'git init 失败');
  }
  await runGit(['add', '-A']);
  const extra = await commitIdentity();
  const commit = await runGit([...extra, 'commit', '-m', 'init: work harness snapshot', '--allow-empty']);
  return { ok: true, message: commit.ok ? 'Git 仓库已初始化并提交初始快照' : 'Git 仓库已初始化（暂无可提交内容）', output: commit.stdout || commit.stderr };
}

export async function gitStatus() {
  if (!(await hasRepo())) return { ok: true, repo: false, message: 'workspace/code 尚未初始化 Git 仓库（可用 git_init）' };
  const r = await runGit(['status', '--short', '--branch']);
  if (!r.ok) throw gitError(r, 'git status 失败');
  return { ok: true, repo: true, branch: (r.stdout.split('\n')[0] || '').replace(/^## /, ''), status: r.stdout, dirty: r.stdout.split('\n').length > 1 };
}

export async function gitDiff({ staged = false, file = '' } = {}) {
  if (!(await hasRepo())) throw new Error('workspace/code 尚未初始化 Git 仓库');
  const args = ['diff', '--no-color'];
  if (staged) args.push('--cached');
  if (file) args.push('--', String(file));
  const r = await runGit(args);
  if (!r.ok) throw gitError(r, 'git diff 失败');
  return { ok: true, diff: r.stdout || '（没有未提交的改动）', truncated: r.stdout.length >= 199000 };
}

export async function gitCommit({ message = 'aegis 自动提交', addAll = true } = {}) {
  if (!(await hasRepo())) throw new Error('workspace/code 尚未初始化 Git 仓库');
  if (addAll) await runGit(['add', '-A']);
  const status = await runGit(['status', '--short']);
  if (!status.stdout.trim()) return { ok: true, message: '没有需要提交的改动', committed: false };
  const extra = await commitIdentity();
  const r = await runGit([...extra, 'commit', '-m', String(message || 'aegis 自动提交').slice(0, 200)]);
  if (!r.ok) throw gitError(r, 'git commit 失败');
  const head = await runGit(['log', '-1', '--oneline']);
  return { ok: true, committed: true, output: r.stdout || r.stderr, head: head.stdout };
}

export async function gitLog({ limit = 10 } = {}) {
  if (!(await hasRepo())) throw new Error('workspace/code 尚未初始化 Git 仓库');
  const n = Math.min(Math.max(Number(limit) || 10, 1), 50);
  const r = await runGit(['log', `-${n}`, '--oneline', '--decorate']);
  if (!r.ok) {
    if (/does not have any commits/.test(r.stderr + r.stdout)) return { ok: true, log: '（还没有提交记录）' };
    throw gitError(r, 'git log 失败');
  }
  return { ok: true, log: r.stdout || '（还没有提交记录）' };
}

export async function gitCheckout({ ref = 'HEAD', file = '' } = {}) {
  if (!(await hasRepo())) throw new Error('workspace/code 尚未初始化 Git 仓库');
  const target = String(ref || 'HEAD').trim();
  if (!/^[A-Za-z0-9_./@{}~^-]{1,120}$/.test(target)) throw new Error('非法的分支/提交引用');
  const args = ['checkout', target];
  if (file) args.push('--', String(file));
  const r = await runGit(args);
  if (!r.ok) throw gitError(r, 'git checkout 失败');
  return { ok: true, output: r.stdout || r.stderr || '已切换/恢复' };
}

/** 若已是 git 仓库，批量修改前自动提交一次快照（无仓库时跳过，不强制初始化） */
export async function autoSnapshotBeforeChange(reason = 'before-change') {
  try {
    if (!(await hasRepo())) return { skipped: true };
    const status = await runGit(['status', '--short']);
    if (!status.ok || !status.stdout.trim()) return { skipped: true };
    const extra = await commitIdentity();
    const r = await runGit([...extra, 'commit', '-am', `snapshot: ${reason}`.slice(0, 180)]);
    if (!r.ok) {
      await runGit(['add', '-A']);
      const r2 = await runGit([...extra, 'commit', '-m', `snapshot: ${reason}`.slice(0, 180)]);
      return { ok: r2.ok, output: r2.stdout || r2.stderr };
    }
    return { ok: true, output: r.stdout || r.stderr };
  } catch {
    return { skipped: true };
  }
}

// ── 扩展 Git 能力（分支/暂存/暂存区/合并） ─────────────────────────────
function safeRef(ref) {
  const s = String(ref || '').trim();
  if (!/^[A-Za-z0-9_./@{}-]{1,120}$/.test(s)) throw new Error('非法的 Git 引用/分支名');
  if (s.startsWith('-')) throw new Error('非法的 Git 引用/分支名');
  return s;
}

export async function gitBranch({ action = 'list', name = '' } = {}) {
  if (!(await hasRepo())) throw new Error('workspace/code 尚未初始化 Git 仓库');
  const act = String(action || 'list');
  if (act === 'list') {
    const r = await runGit(['branch', '-a', '--no-color', '-vv']);
    if (!r.ok) throw gitError(r, 'git branch 失败');
    return { ok: true, branches: r.stdout || '（无分支）', current: (await gitStatus()).branch };
  }
  const branch = safeRef(name);
  if (!branch) throw new Error('需要 name');
  if (act === 'create') {
    if (await runGit(['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]).then((x) => x.ok)) throw new Error(`分支已存在：${branch}`);
    const r = await runGit(['branch', branch]);
    if (!r.ok) throw gitError(r, 'git branch 创建失败');
    return { ok: true, message: `已创建分支 ${branch}` };
  }
  if (act === 'switch') {
    const r = await runGit(['checkout', branch]);
    if (!r.ok) throw gitError(r, '切换分支失败（工作区可能有未提交改动冲突）');
    return { ok: true, message: `已切换到分支 ${branch}`, output: r.stdout || r.stderr };
  }
  if (act === 'delete') {
    if (['main', 'master'].includes(branch)) throw new Error('拒绝删除 main/master 主分支');
    const r = await runGit(['branch', '-d', branch]);
    if (!r.ok) throw gitError(r, '删除分支失败（可能未合并，请先合并或手动处理）');
    return { ok: true, message: `已删除分支 ${branch}`, output: r.stdout || r.stderr };
  }
  throw new Error('action 仅支持 list/create/switch/delete');
}

export async function gitStage({ files = [], all = true } = {}) {
  if (!(await hasRepo())) throw new Error('workspace/code 尚未初始化 Git 仓库');
  const list = Array.isArray(files) ? files.map((f) => String(f)).filter(Boolean) : [];
  const args = list.length ? ['add', '--', ...list] : ['add', '-A'];
  const r = await runGit(args);
  if (!r.ok) throw gitError(r, 'git add 失败');
  return { ok: true, message: list.length ? `已暂存 ${list.length} 个路径` : '已暂存全部改动' };
}

export async function gitUnstage({ files = [] } = {}) {
  if (!(await hasRepo())) throw new Error('workspace/code 尚未初始化 Git 仓库');
  const list = Array.isArray(files) ? files.map((f) => String(f)).filter(Boolean) : [];
  const r = await runGit(list.length ? ['reset', 'HEAD', '--', ...list] : ['reset', 'HEAD']);
  if (!r.ok) {
    // 尚无提交时 reset HEAD 可能失败；退回 rm --cached
    const r2 = await runGit(list.length ? ['rm', '--cached', '-r', '--', ...list] : ['rm', '--cached', '-r', '.']);
    if (!r2.ok) throw gitError(r, '取消暂存失败');
    return { ok: true, message: '已取消暂存' };
  }
  return { ok: true, message: list.length ? `已取消暂存 ${list.length} 个路径` : '已取消全部暂存' };
}

export async function gitStash({ action = 'push', message = '', includeUntracked = true } = {}) {
  if (!(await hasRepo())) throw new Error('workspace/code 尚未初始化 Git 仓库');
  const act = String(action || 'push');
  if (act === 'push' || act === 'save') {
    const extra = await commitIdentity();
    const args = ['stash', 'push'];
    if (includeUntracked !== false) args.push('-u');
    if (message) args.push('-m', String(message).slice(0, 120));
    const r = await runGit([...extra, ...args]);
    if (!r.ok) throw gitError(r, 'git stash 失败');
    const clean = /No local changes|没有本地更改/i.test(r.stdout + r.stderr);
    return { ok: true, stashed: !clean, message: clean ? '没有可暂存的改动' : '已暂存当前改动', output: r.stdout || r.stderr };
  }
  if (act === 'list') {
    const r = await runGit(['stash', 'list']);
    if (!r.ok) throw gitError(r, 'git stash list 失败');
    return { ok: true, list: r.stdout || '（没有暂存记录）' };
  }
  if (act === 'pop' || act === 'apply' || act === 'drop') {
    const r = await runGit(['stash', act]);
    if (!r.ok) throw gitError(r, `git stash ${act} 失败（可能没有暂存记录）`);
    return { ok: true, message: `git stash ${act} 完成`, output: r.stdout || r.stderr };
  }
  throw new Error('action 仅支持 push/list/pop/apply/drop');
}

export async function gitMerge({ branch, message = '' } = {}) {
  if (!(await hasRepo())) throw new Error('workspace/code 尚未初始化 Git 仓库');
  const b = safeRef(branch);
  if (!b) throw new Error('需要 branch');
  const extra = await commitIdentity();
  const r = await runGit([...extra, 'merge', '--no-edit', '-m', String(message || `merge ${b}`).slice(0, 200), b]);
  if (!r.ok) throw gitError(r, 'git merge 失败（可能存在冲突，需要人工解决）');
  return { ok: true, message: `已合并分支 ${b}`, output: r.stdout || r.stderr };
}

export async function gitShow({ ref = 'HEAD', file = '' } = {}) {
  if (!(await hasRepo())) throw new Error('workspace/code 尚未初始化 Git 仓库');
  const r0 = safeRef(ref);
  const args = ['show', '--stat', '--no-color', r0];
  if (file) args.push('--', String(file));
  const r = await runGit(args);
  if (!r.ok) throw gitError(r, 'git show 失败');
  return { ok: true, output: r.stdout.slice(0, 20000) };
}


/** 远程操作（v0.9.6）：add/list/set-url/remove；URL 禁止以 - 开头/换行/ext:: 等危险协议 */
export async function gitRemote({ action = 'list', name = 'origin', url = '' } = {}) {
  if (!(await hasRepo())) throw new Error('workspace/code 尚未初始化 Git 仓库');
  const n = String(name || 'origin').trim();
  if (!/^[A-Za-z0-9_.-]{1,64}$/.test(n)) throw new Error('非法的 remote 名称');
  const act = String(action || 'list');
  if (act === 'list') {
    const r = await runGit(['remote', '-v']);
    if (!r.ok) throw gitError(r, 'git remote 失败');
    return { ok: true, remotes: r.stdout || '（没有配置远程仓库）' };
  }
  if (act === 'add' || act === 'set-url') {
    const u = String(url || '').trim();
    if (!u) throw new Error('url 不能为空');
    if (/[\r\n]/.test(u) || u.startsWith('-') || /^ext::/i.test(u)) throw new Error('非法的远程 URL');
    if (!/^(https?:\/\/|ssh:\/\/|git@|git:\/\/|file:\/\/|\/|[A-Za-z]:[\\/]|[\w.-]+@[\w.-]+:)/.test(u)) throw new Error('仅支持 https/ssh/git/file 或本地路径形式的远程 URL');
    const exists = (await runGit(['remote'])).stdout.split(/\s+/).includes(n);
    const args = act === 'add' ? ['remote', 'add', n, u] : ['remote', 'set-url', n, u];
    if (act === 'add' && exists) throw new Error(`remote ${n} 已存在（可用 set-url）`);
    const r = await runGit(args);
    if (!r.ok) throw gitError(r, 'git remote 失败');
    return { ok: true, output: r.stdout || r.stderr || `已${act === 'add' ? '添加' : '更新'}远程 ${n}` };
  }
  if (act === 'remove') {
    const r = await runGit(['remote', 'remove', n]);
    if (!r.ok) throw gitError(r, 'git remote remove 失败');
    return { ok: true, output: `已删除远程 ${n}` };
  }
  throw new Error('未知 action：' + act);
}

function checkRefName(v, label) {
  const s = String(v || '').trim();
  if (!/^[A-Za-z0-9_./@{}~^-]{1,120}$/.test(s)) throw new Error(`非法${label}：${s}`);
  if (s.startsWith('-')) throw new Error(`非法${label}：${s}`);
  return s;
}
function checkRemote(v) {
  const s = String(v || 'origin').trim();
  if (!/^[A-Za-z0-9_.-]{1,64}$/.test(s)) throw new Error('非法 remote 名称');
  return s;
}

export async function gitFetch({ remote = 'origin', prune = false, timeoutMs = 120000 } = {}) {
  if (!(await hasRepo())) throw new Error('workspace/code 尚未初始化 Git 仓库');
  const rm = checkRemote(remote);
  const args = ['fetch', rm]; if (prune) args.push('--prune');
  const r = await runGit(args, { timeoutMs });
  if (!r.ok) throw gitError(r, 'git fetch 失败');
  return { ok: true, output: r.stdout || r.stderr || 'fetch 完成' };
}

export async function gitPull({ remote = 'origin', branch = '', rebase = false, timeoutMs = 120000 } = {}) {
  if (!(await hasRepo())) throw new Error('workspace/code 尚未初始化 Git 仓库');
  const rm = checkRemote(remote);
  const args = ['pull']; if (rebase) args.push('--rebase'); args.push(rm);
  if (branch) args.push(checkRefName(branch, '分支'));
  const r = await runGit(args, { timeoutMs });
  if (!r.ok) throw gitError(r, 'git pull 失败（可能存在冲突，请手动处理）');
  return { ok: true, output: r.stdout || r.stderr || 'pull 完成' };
}

export async function gitPush({ remote = 'origin', branch = '', setUpstream = true, force = false, timeoutMs = 120000 } = {}) {
  if (!(await hasRepo())) throw new Error('workspace/code 尚未初始化 Git 仓库');
  const rm = checkRemote(remote);
  const args = ['push']; if (force) args.push('--force-with-lease'); if (setUpstream) args.push('-u'); args.push(rm);
  args.push(branch ? checkRefName(branch, '分支') : 'HEAD');
  const r = await runGit(args, { timeoutMs });
  if (!r.ok) throw gitError(r, 'git push 失败（请检查远程权限/分支保护/是否需先 pull）');
  return { ok: true, output: r.stdout || r.stderr || 'push 完成' };
}

export async function gitCurrentBranch() {
  const r = await runGit(['branch', '--show-current']);
  return r.ok ? r.stdout.trim() : '';
}
