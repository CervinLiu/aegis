// 跨进程文件锁（Phase 2 加固）：mkdir 原子锁 + owner(pid/host/token/heartbeat)；
// stale 清理前检查 owner 心跳与 pid 存活；不只看目录 mtime，长持有不会误删。
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';

const HOST = os.hostname();
async function writeOwnerAtomic(lockDir, owner) {
  const file = path.join(lockDir, 'owner'); const tmp = file + '.' + process.pid + '.' + Date.now().toString(36) + '.tmp';
  await fs.writeFile(tmp, JSON.stringify(owner), 'utf8'); await fs.rename(tmp, file);
}

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  if (pid === process.pid) return true;
  try { process.kill(pid, 0); return true; } catch (err) { return err?.code === 'EPERM'; }
}
async function readOwner(lockDir) {
  try {
    const raw = JSON.parse(await fs.readFile(path.join(lockDir, 'owner'), 'utf8'));
    return raw && typeof raw === 'object' ? raw : null;
  } catch { return null; }
}
async function isStale(lockDir, staleMs) {
  const owner = await readOwner(lockDir);
  if (!owner) {
    try { const st = await fs.stat(lockDir); return Date.now() - st.mtimeMs > staleMs; } catch { return false; }
  }
  // 同主机且 pid 已死：立即视为陈旧锁（崩溃接管不再等心跳过期）
  if (owner.host === HOST && !pidAlive(Number(owner.pid))) return true;
  const last = Number(owner.heartbeatAt || owner.createdAt || 0);
  if (!last || Date.now() - last <= staleMs) return false;
  // 同主机且 pid 仍存活：即使心跳过期也不抢锁（避免把暂停中的活进程锁删掉）
  if (owner.host === HOST && pidAlive(Number(owner.pid))) return false;
  return true;
}
async function tryClearStale(lockDir, staleMs) {
  if (!(await isStale(lockDir, staleMs))) return false;
  // 用 rename 把旧锁移走，避免误删竞争者刚创建的新锁
  const staleDir = `${lockDir}.stale.${process.pid}.${crypto.randomBytes(4).toString('hex')}`;
  try { await fs.rename(lockDir, staleDir); } catch { return false; }
  try { await fs.rm(staleDir, { recursive: true, force: true }); } catch { /* ignore */ }
  return true;
}
async function acquire(lockDir, { timeoutMs = 10000, staleMs = 30000, pollMs = 25 } = {}) {
  const token = `${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
  const deadline = Date.now() + Math.max(100, timeoutMs);
  await fs.mkdir(path.dirname(lockDir), { recursive: true });
  for (;;) {
    try {
      await fs.mkdir(lockDir, { recursive: false });
      const owner = { pid: process.pid, host: HOST, token, createdAt: Date.now(), heartbeatAt: Date.now() };
      try { await writeOwnerAtomic(lockDir, owner); } catch { /* ignore */ }
      return token;
    } catch (err) {
      if (err?.code !== 'EEXIST') throw err;
      try { await tryClearStale(lockDir, staleMs); } catch { /* ignore */ }
      if (Date.now() >= deadline) throw new Error('state lock timeout: ' + lockDir);
      await new Promise((r) => setTimeout(r, pollMs + Math.floor(Math.random() * 15)));
    }
  }
}
async function heartbeat(lockDir, token) {
  try {
    const owner = await readOwner(lockDir);
    if (!owner || owner.token !== token) return;
    owner.heartbeatAt = Date.now();
    await writeOwnerAtomic(lockDir, owner);
  } catch { /* ignore */ }
}
export async function withFileLock(lockDir, fn, opts = {}) {
  const token = await acquire(lockDir, opts);
  const heartbeatMs = Math.max(25, Math.min(60000, Number(opts.heartbeatMs) || 5000));
  const timer = setInterval(() => { heartbeat(lockDir, token).catch(() => {}); }, heartbeatMs);
  timer.unref?.();
  try {
    return await fn();
  } finally {
    clearInterval(timer);
    try {
      const owner = await readOwner(lockDir);
      if (owner && owner.token === token) await fs.rm(lockDir, { recursive: true, force: true });
    } catch { /* ignore */ }
  }
}

// 同步进程锁：给 modules/connector-hub 这类同步状态写函数用；与 async withFileLock 共用 owner/mkdir 语义
export function withFileLockSync(lockDir, fn, { timeoutMs = 5000, staleMs = 30000 } = {}) {
  try { fsSync.mkdirSync(path.dirname(lockDir), { recursive: true }); } catch { /* ignore */ }
  const deadline = Date.now() + Math.max(100, timeoutMs);
  let acquired = false;
  while (!acquired) {
    try {
      fsSync.mkdirSync(lockDir);
      fsSync.writeFileSync(path.join(lockDir, 'owner'), JSON.stringify({ pid: process.pid, host: HOST, token: `${process.pid}-${crypto.randomBytes(4).toString('hex')}`, createdAt: Date.now(), heartbeatAt: Date.now() }), 'utf8');
      acquired = true;
    } catch (err) {
      if (err?.code !== 'EEXIST') throw err;
      let owner = null;
      try { owner = JSON.parse(fsSync.readFileSync(path.join(lockDir, 'owner'), 'utf8')); } catch { /* ignore */ }
      if (owner && owner.host === HOST && !pidAlive(Number(owner.pid))) {
        try { fsSync.rmSync(lockDir, { recursive: true, force: true }); } catch { /* ignore */ }
        continue;
      }
      if (Date.now() >= deadline) throw new Error('state lock timeout: ' + lockDir);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
  }
  try { return fn(); } finally {
    try { fsSync.rmSync(lockDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}
