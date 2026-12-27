// 持久终端（v0.9.6）：按所有者隔离的长期 shell，保持 cwd/env/变量状态；使用管道+完成标记，不依赖原生 PTY 模块
import { spawn } from 'node:child_process';
import path from 'node:path';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { resolveDataPath } from '../util.js';
import { CODE_ROOT } from './git.js';
import { killProcessTree } from './process.js';

const sessions = new Map();
let seq = 0;
let exitHookInstalled = false;

function stripAnsi(s) {
  return String(s || '').replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\x1b\][^\x07]*(?:\x07|\x1b\\)/g, '');
}

function shellSpec() {
  if (process.platform === 'win32') {
    return { bin: 'powershell.exe', args: ['-NoLogo', '-NoProfile', '-Command', '-'], shell: 'powershell' };
  }
  return { bin: process.env.SHELL || '/bin/bash', args: ['--noprofile', '--norc'], shell: 'bash' };
}

function markerLine(session, token, code) {
  if (process.platform === 'win32') return `Write-Output "__WH_TERM_${session.id}_${token}__${code}"`;
  return `printf '\\n__WH_TERM_${session.id}_${token}__%s\\n' "${code}"`;
}

function ensureExitHook() {
  if (exitHookInstalled) return;
  exitHookInstalled = true;
  process.on('exit', () => { for (const s of sessions.values()) { try { killProcessTree(s.child, 'SIGKILL'); } catch { /* ignore */ } } });
}

export function terminalOpen({ name = '', cwd = '', timeoutMs = 15000 } = {}) {
  ensureExitHook();
  let dir = CODE_ROOT;
  if (cwd) {
    const abs = resolveDataPath(String(cwd), { allowedRoots: ['workspace'] });
    if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) throw new Error(`终端 cwd 不存在或不是目录：${cwd}`);
    dir = abs;
  }
  try { fs.mkdirSync(dir, { recursive: true }); } catch { /* ignore */ }
  const spec = shellSpec();
  const id = `term_${++seq}`;
  const child = spawn(spec.bin, spec.args, {
    cwd: dir,
    env: { ...process.env, TERM: 'dumb', NO_COLOR: '1', FORCE_COLOR: '0', PAGER: 'cat' },
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
    detached: process.platform !== 'win32',
  });
  const session = {
    id,
    name: String(name || id).slice(0, 60),
    shell: spec.shell,
    cwd: dir,
    child,
    buffer: '',
    pending: null,
    closed: false,
    createdAt: Date.now(),
    lastActivity: Date.now(),
    tokenSeq: 0,
    exited: null,
  };
  sessions.set(id, session);
  const onData = (chunk) => {
    const text = stripAnsi(chunk.toString('utf8'));
    session.buffer = (session.buffer + text).slice(-300000);
    session.lastActivity = Date.now();
    if (session.pending) {
      session.pending.buf += text;
      const re = new RegExp(`\\n?__WH_TERM_${session.id}_${session.pending.token}__(-?\\d+)\\r?\\n`);
      const m = re.exec(session.pending.buf);
      if (m) {
        const p = session.pending;
        session.pending = null;
        clearTimeout(p.timer);
        const out = p.buf.slice(0, m.index);
        p.resolve({ ok: true, output: out.replace(/\r/g, '').replace(/\n+$/, ''), exitCode: Number(m[1]), timedOut: false });
      }
    }
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  child.on('error', (err) => {
    const p = session.pending;
    session.pending = null;
    session.closed = true;
    session.exited = { code: null, error: String(err?.message || err) };
    if (p) { clearTimeout(p.timer); p.resolve({ ok: false, output: p.buf || '', exitCode: null, error: String(err?.message || err), timedOut: false }); }
  });
  child.on('exit', (code) => {
    session.closed = true;
    session.exited = { code, at: Date.now() };
    const p = session.pending;
    session.pending = null;
    if (p) { clearTimeout(p.timer); p.resolve({ ok: false, output: (p.buf || '').replace(/\r/g, ''), exitCode: code, error: `终端进程已退出（code=${code}）`, timedOut: false }); }
  });
  // 等待 shell 就绪（简单发送空命令测试）
  try {
    const ready = child.pid ? true : false;
    // 部分环境 shell 启动较慢；不在此阻塞，首条 send 会等待输出
    void ready;
  } catch { /* ignore */ }
  return { id: session.id, name: session.name, shell: session.shell, cwd: session.cwd, pid: child.pid || 0 };
}

export async function terminalSend({ id, command = '', timeoutMs = 120000, wait = true } = {}) {
  const session = sessions.get(String(id || ''));
  if (!session) throw new Error('终端不存在：' + id);
  if (session.closed) throw new Error('终端进程已退出：' + id);
  const cmd = String(command ?? '');
  if (!cmd.trim()) throw new Error('command 不能为空');
  if (cmd.length > 50000) throw new Error('command 过长（最多 50000 字符）');
  if (session.pending) return { ok: false, error: `终端正忙（等待上一条命令完成）：${session.pending.token}` };
  const ms = Math.max(50, Math.min(30 * 60 * 1000, Number(timeoutMs) || 120000));
  // P3-5：每次命令使用随机 nonce 作为完成标记，输出中无法伪造结束标记
  const token = `t${++session.tokenSeq}_${crypto.randomBytes(6).toString('hex')}`;
  return new Promise((resolve) => {
    const pending = { token, buf: '', resolve, timer: null };
    session.pending = pending;
    // 新命令的输出从当前缓冲区之后开始；清除，方便后续 read 只看新内容
    session.buffer = '';
    if (!wait) {
      pending.resolve = (r) => resolve(r);
      // 不等待：立即返回已发送，后续输出进 buffer
      session.pending = null;
      pending.timer = null;
      const shell = shellSpec().shell;
      const marked = process.platform === 'win32' ? `${cmd}\n${markerLine(session, token, '$LASTEXITCODE')}` : `${cmd}\n${markerLine(session, token, '$?')}`;
      try { session.child.stdin.write(marked + '\n'); } catch (err) { resolve({ ok: false, error: String(err?.message || err) }); return; }
      // 保留一个非等待 pending 标记以便稍后 read 到状态；这里不拦截输出，简单忽略
      session.pending = null;
      resolve({ ok: true, output: '', exitCode: null, timedOut: false, note: '命令已发送（未等待完成）；可用 terminal_read 查看输出' });
      return;
    }
    pending.timer = setTimeout(() => {
      if (session.pending !== pending) return;
      session.pending = null;
      const out = stripAnsi(pending.buf).replace(/\r/g, '').replace(/\n+$/, '');
      resolve({ ok: false, output: out, exitCode: null, timedOut: true, error: `命令等待超时（${ms}ms），命令可能仍在运行；可用 terminal_read 查看后续输出或 terminal_signal` });
    }, ms);
    pending.timer.unref?.();
    const marked = process.platform === 'win32' ? `${cmd}\n${markerLine(session, token, '$LASTEXITCODE')}` : `${cmd}\n${markerLine(session, token, '$?')}`;
    try {
      session.child.stdin.write(marked + '\n');
    } catch (err) {
      clearTimeout(pending.timer);
      session.pending = null;
      resolve({ ok: false, output: '', exitCode: null, timedOut: false, error: String(err?.message || err) });
    }
  });
}

export function terminalRead({ id, lines = 200, clear = false } = {}) {
  const session = sessions.get(String(id || ''));
  if (!session) throw new Error('终端不存在：' + id);
  const n = Math.max(1, Math.min(2000, Number(lines) || 200));
  const text = stripAnsi(session.buffer).replace(/\r/g, '');
  const parts = text.split('\n');
  const out = parts.slice(-n).join('\n').replace(/\n+$/, '');
  if (clear) session.buffer = '';
  return { id: session.id, output: out, lines: parts.length, closed: session.closed, shell: session.shell, cwd: session.cwd, pending: Boolean(session.pending), lastActivity: session.lastActivity };
}

export function terminalList() {
  return [...sessions.values()].map((s) => ({ id: s.id, name: s.name, shell: s.shell, cwd: s.cwd, pid: s.child.pid || 0, closed: s.closed, pending: Boolean(s.pending), createdAt: s.createdAt, lastActivity: s.lastActivity, bufferBytes: Buffer.byteLength(s.buffer) }));
}

export function terminalClose({ id, force = false } = {}) {
  const session = sessions.get(String(id || ''));
  if (!session) throw new Error('终端不存在：' + id);
  const p = session.pending;
  if (p) {
    clearTimeout(p.timer);
    session.pending = null;
    p.resolve({ ok: false, output: (p.buf || '').replace(/\r/g, ''), exitCode: null, error: '终端已关闭', timedOut: false });
  }
  try { killProcessTree(session.child, force ? 'SIGKILL' : 'SIGTERM'); } catch { /* ignore */ }
  try { session.child.stdin.end(); } catch { /* ignore */ }
  sessions.delete(session.id);
  return { ok: true, id: session.id, closed: true };
}

export function terminalSignal({ id, signal = 'SIGINT' } = {}) {
  const session = sessions.get(String(id || ''));
  if (!session) throw new Error('终端不存在：' + id);
  const sig = ['SIGINT', 'SIGTERM', 'SIGKILL', 'SIGHUP', 'SIGTSTP'].includes(String(signal).toUpperCase()) ? String(signal).toUpperCase() : '';
  if (!sig) throw new Error('不支持的信号：' + signal);
  try {
    if (process.platform !== 'win32' && session.child.pid) process.kill(-session.child.pid, sig);
    else session.child.kill(sig === 'SIGKILL' ? 'SIGKILL' : 'SIGTERM');
  } catch (err) {
    try { session.child.kill(sig === 'SIGKILL' ? 'SIGKILL' : 'SIGTERM'); } catch { /* ignore */ }
  }
  return { ok: true, id: session.id, signal: sig };
}

export function closeAllTerminals() {
  for (const id of [...sessions.keys()]) { try { terminalClose({ id, force: true }); } catch { /* ignore */ } }
}
