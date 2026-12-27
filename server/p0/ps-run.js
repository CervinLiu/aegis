// PowerShell 执行封装（C27）：超时杀进程树、区分超时与正常失败、限制输出大小
import { runProcess } from './process.js';

export async function runPowerShell(script, timeoutMs = 15000, { maxStdout = 2 * 1024 * 1024, maxStderr = 128 * 1024 } = {}) {
  const r = await runProcess('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    timeoutMs,
    maxStdout,
    maxStderr,
    windowsHide: true,
  });
  if (r.timedOut) {
    return { ok: false, timedOut: true, stdout: r.stdout, stderr: r.stderr, message: `PowerShell 执行超时（${timeoutMs}ms），已终止进程树` };
  }
  if (r.error) return { ok: false, timedOut: false, stdout: r.stdout, stderr: r.stderr, message: r.error };
  if (!r.ok) {
    return { ok: false, timedOut: false, stdout: r.stdout.trim(), stderr: r.stderr.trim(), code: r.code, message: r.stderr.trim() || `退出码 ${r.code}` };
  }
  return { ok: true, timedOut: false, stdout: r.stdout, stderr: r.stderr };
}

export { killProcessTree } from './process.js';
