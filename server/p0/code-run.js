// 受控代码执行：限制在 workspace/code 内、超时杀进程树（Unix 进程组 / Windows taskkill /T /F）、输出上限
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { WORKSPACE_DIR } from '../util.js';

const MAX_OUTPUT = 64 * 1024;

function killTree(child, { windowsHide = true } = {}) {
  if (!child || child.exitCode !== null || child.killed) {
    // 仍尝试按 pid 清理（可能已退出）
  }
  const pid = child?.pid;
  if (!pid) return;
  try {
    if (process.platform === 'win32') {
      const k = spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide, stdio: 'ignore' });
      k.on('error', () => {});
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
    } else {
      try {
        process.kill(-pid, 'SIGKILL');
      } catch {
        try { child.kill('SIGKILL'); } catch { /* ignore */ }
      }
    }
  } catch {
    /* ignore */
  }
}

/**
 * 运行一个进程（可带超时杀进程树）。
 * @returns {Promise<{ok:boolean, exitCode:number|null, stdout:string, stderr:string, timedOut:boolean, error?:string}>}
 */
export function runProcess(command, args = [], { cwd, timeoutMs = 30000, env = {}, input = null, maxOutput = MAX_OUTPUT } = {}) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(command, args, {
        cwd,
        windowsHide: true,
        detached: process.platform !== 'win32',
        env: { ...process.env, ...env },
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch (err) {
      resolve({ ok: false, exitCode: null, stdout: '', stderr: '', timedOut: false, error: err.message });
      return;
    }
    let stdout = '';
    let stderr = '';
    let truncatedOut = false;
    let truncatedErr = false;
    let timedOut = false;
    let settled = false;
    const finish = (exitCode, error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        ok: !timedOut && exitCode === 0 && !error,
        exitCode,
        stdout,
        stderr,
        timedOut,
        ...(truncatedOut ? { stdoutTruncated: true } : {}),
        ...(truncatedErr ? { stderrTruncated: true } : {}),
        ...(error ? { error } : {}),
      });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child);
      // 给 close 一点时间；超时仍未退出直接 resolve
      setTimeout(() => finish(null, '执行超时'), 1500).unref?.();
    }, Math.max(200, Math.min(Number(timeoutMs) || 30000, 600000)));

    child.stdout?.on('data', (c) => {
      if (stdout.length < maxOutput) stdout += c.toString();
      else truncatedOut = true;
    });
    child.stderr?.on('data', (c) => {
      if (stderr.length < maxOutput) stderr += c.toString();
      else truncatedErr = true;
    });
    child.on('error', (err) => finish(null, err.message));
    child.on('close', (code) => finish(code ?? null));
    if (input != null) {
      try {
        child.stdin.end(String(input));
      } catch {
        /* ignore */
      }
    } else {
      try {
        child.stdin.end();
      } catch {
        /* ignore */
      }
    }
  });
}

/** 解析 workspace/code 下的相对路径（防越界） */
export function resolveCodeFile(rel) {
  const root = path.join(WORKSPACE_DIR, 'code');
  const clean = String(rel || '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!clean || clean.includes('..') || clean.includes('\0')) throw new Error('非法路径');
  const abs = path.resolve(root, clean);
  const relToRoot = path.relative(root, abs);
  if (!relToRoot || relToRoot.startsWith('..') || path.isAbsolute(relToRoot)) throw new Error('路径越界');
  return { root, abs, rel: relToRoot.split(path.sep).join('/') };
}

/** 按扩展名运行 workspace/code 下的代码文件 */
export async function runCodeFileSafe(relPath, { args = [], timeoutMs = 30000 } = {}) {
  const { root, abs, rel } = resolveCodeFile(relPath);
  await fs.access(abs);
  const ext = path.extname(abs).toLowerCase();
  let command;
  let cmdArgs;
  if (['.js', '.mjs', '.cjs'].includes(ext)) {
    command = process.execPath;
    cmdArgs = [abs, ...args];
  } else if (ext === '.py') {
    command = process.env.WH_PYTHON || 'python3';
    cmdArgs = [abs, ...args];
  } else {
    throw new Error(`目前仅支持运行 .js/.mjs/.cjs/.py 文件（收到 ${ext || '无扩展名'}）`);
  }
  let wrapped;
  try {
    const { wrapCommand } = await import('./sandbox.js');
    wrapped = wrapCommand(command, cmdArgs, { cwd: root });
  } catch (err) {
    return { path: 'workspace/code/' + rel, ok: false, exitCode: null, stdout: '', stderr: '', timedOut: false, error: String(err?.message || err), sandbox: { enforced: false, error: true } };
  }
  const result = await runProcess(wrapped.command, wrapped.args, { cwd: root, timeoutMs, env: { WH_CODE_ROOT: root } });
  return { path: 'workspace/code/' + rel, ...result, sandbox: { enforced: wrapped.enforced, backend: wrapped.backend, note: wrapped.note } };
}
