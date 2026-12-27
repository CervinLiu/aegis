// P1 后台任务：后台执行命令、查看状态/日志、取消
import { spawn } from 'node:child_process';

function killTree(child) {
  if (!child || !child.pid) return;
  try {
    if (process.platform === 'win32') {
      const k = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
      k.on('error', () => {});
      try { child.kill(); } catch { /* ignore */ }
    } else {
      try { process.kill(-child.pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch { /* ignore */ } }
    }
  } catch { /* ignore */ }
}

const tasks = new Map();
let seq = 0;

export function runTask({ title = '后台任务', command, cwd, timeoutMs = 10 * 60 * 1000 } = {}) {
  const runningCount = [...tasks.values()].filter((t) => t.status === 'running').length;
  if (runningCount >= 4) throw new Error('同时运行的后台任务已达上限（4 个），请等待完成或取消后再启动');
  const id = 'task_' + Date.now().toString(36) + '_' + (++seq);
  const task = { id, title, command: String(command || ''), status: 'running', logs: [], createdAt: Date.now(), endedAt: 0, exitCode: null, child: null };
  tasks.set(id, task);
  const child = spawn(process.platform === 'win32' ? 'cmd.exe' : '/bin/sh', process.platform === 'win32' ? ['/d', '/s', '/c', task.command] : ['-c', task.command], {
    cwd: cwd || process.cwd(),
    windowsHide: true,
    detached: process.platform !== 'win32',
  });
  task.child = child;
  const push = (text) => {
    if (task.logs.length > 500) task.logs.shift();
    task.logs.push({ ts: Date.now(), text: String(text).slice(0, 4000) });
  };
  child.stdout.on('data', (c) => push(c.toString()));
  child.stderr.on('data', (c) => push('[stderr] ' + c.toString()));
  const timer = setTimeout(() => {
    killTree(child);
    task.status = task.status === 'running' ? 'timeout' : task.status;
    task.endedAt = Date.now();
  }, Math.max(1000, Number(timeoutMs) || 600000));
  child.on('error', (err) => {
    clearTimeout(timer);
    task.status = 'failed';
    task.exitCode = -1;
    task.endedAt = Date.now();
    push('[error] ' + err.message);
  });
  child.on('close', (code) => {
    clearTimeout(timer);
    task.exitCode = code;
    if (task.status === 'running') task.status = code === 0 ? 'succeeded' : 'failed';
    task.endedAt = Date.now();
  });
  return task;
}

export function listTasks() {
  return [...tasks.values()].slice(-50).reverse().map(publicTask);
}

export function getTask(id) {
  const task = tasks.get(id);
  return task ? publicTask(task) : null;
}

export function cancelTask(id) {
  const task = tasks.get(id);
  if (!task) return { ok: false, message: '任务不存在' };
  killTree(task.child);
  task.status = 'cancelled';
  task.endedAt = Date.now();
  return { ok: true, id };
}

function publicTask(task) {
  return {
    id: task.id,
    title: task.title,
    command: task.command,
    status: task.status,
    exitCode: task.exitCode,
    createdAt: task.createdAt,
    endedAt: task.endedAt,
    logs: task.logs.slice(-40).map((l) => l.text).join(''),
  };
}
