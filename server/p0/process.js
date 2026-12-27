// 统一子进程执行器（C23/C27）：超时可区分、杀进程树、stdout/stderr 有上限、避免 close 事件误判成功
import { spawn } from 'node:child_process';
import { AsyncLocalStorage } from 'node:async_hooks';

const signalStore = new AsyncLocalStorage();
export function runWithAbortSignal(signal, fn) {
  if (!signal) return fn();
  return signalStore.run(signal, fn);
}
export function getActiveSignal() { return signalStore.getStore() || null; }

export function killProcessTree(child, signal = 'SIGKILL') {
  if (!child || !child.pid) return;
  try {
    if (process.platform === 'win32') {
      // 用 taskkill 递归结束整个进程树（PowerShell/ffmpeg 可能派生子进程）
      const k = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
      k.on('error', () => {});
      try { child.kill(); } catch { /* ignore */ }
    } else {
      // detached 进程组：kill(-pid) 结束整个进程组；失败再退回单进程 kill
      try { process.kill(-child.pid, signal); } catch {
        try { child.kill(signal); } catch { /* ignore */ }
      }
    }
  } catch {
    /* ignore */
  }
}

function appender(limit) {
  let text = '';
  let truncated = false;
  return {
    push(chunk) {
      if (truncated) return;
      const s = String(chunk);
      if (text.length + s.length <= limit) text += s;
      else {
        text += s.slice(0, Math.max(0, limit - text.length));
        truncated = true;
      }
    },
    get value() { return text; },
    get truncated() { return truncated; },
  };
}

/**
 * 运行子进程；返回结构化结果，超时明确标记 timedOut。
 * @returns {Promise<{ok:boolean, code:number|null, signal:string|null, stdout:string, stderr:string, timedOut:boolean, error:string, truncated:boolean, durationMs:number}>}
 */
export function runProcess(bin, args = [], { timeoutMs = 120000, maxStdout = 4 * 1024 * 1024, maxStderr = 128 * 1024, cwd, env, windowsHide = true, input = null, killSignal = 'SIGKILL', signal = undefined } = {}) {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    let settled = false;
    let timedOut = false;
    let spawnError = '';
    const out = appender(maxStdout);
    const err = appender(maxStderr);
    let child;
    try {
      child = spawn(bin, args, {
        cwd,
        env,
        windowsHide,
        stdio: [input == null ? 'ignore' : 'pipe', 'pipe', 'pipe'],
        detached: process.platform !== 'win32',
      });
    } catch (e) {
      resolve({ ok: false, code: null, signal: null, stdout: '', stderr: '', timedOut: false, error: e.message, truncated: false, durationMs: Date.now() - startedAt });
      return;
    }
    const externalSignal = signal || getActiveSignal();
    function onAbort() {
      try { killProcessTree(child, killSignal); } catch { /* ignore */ }
      finish(null, 'SIGKILL', { aborted: true, error: '已取消' });
    }
    const finish = (code, signal, extra = {}) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (externalSignal) { try { externalSignal.removeEventListener('abort', onAbort); } catch { /* ignore */ } }
      resolve({
        ok: !timedOut && !spawnError && code === 0,
        code,
        signal: signal || null,
        stdout: out.value,
        stderr: err.value,
        timedOut,
        error: spawnError,
        truncated: out.truncated || err.truncated,
        durationMs: Date.now() - startedAt,
        ...extra,
      });
    };
    const timer = setTimeout(() => {
      if (settled) return;
      timedOut = true;
      killProcessTree(child, killSignal);
      // 给进程树一点退出时间；拖太久则直接返回，避免调用方悬挂
      setTimeout(() => finish(null, null, { timeoutMs }), 1500).unref?.();
    }, Math.max(50, Number(timeoutMs) || 120000));
    if (externalSignal) {
      if (externalSignal.aborted) { onAbort(); return; }
      externalSignal.addEventListener('abort', onAbort, { once: true });
    }
    try {
      child.stdout?.on('data', (c) => out.push(c));
      child.stderr?.on('data', (c) => err.push(c));
    } catch { /* ignore */ }
    if (input != null && child.stdin) {
      try { child.stdin.end(String(input)); } catch { /* ignore */ }
    }
    child.on('error', (e) => {
      spawnError = e.message;
      finish(null, null);
    });
    child.on('close', (code, signal) => finish(code, signal));
  });
}
