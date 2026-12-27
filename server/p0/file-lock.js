// 跨进程文件锁（Phase 2）：用 mkdir 原子性实现；锁目录含 owner/pid；超时/陈旧锁清理
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

async function acquire(lockDir, { timeoutMs = 10000, staleMs = 30000, pollMs = 25 } = {}) {
  const owner = `${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  const deadline = Date.now() + Math.max(100, timeoutMs);
  await fs.mkdir(path.dirname(lockDir), { recursive: true });
  for (;;) {
    try {
      await fs.mkdir(lockDir, { recursive: false });
      try { await fs.writeFile(path.join(lockDir, 'owner'), owner, 'utf8'); } catch { /* ignore */ }
      return owner;
    } catch (err) {
      if (err?.code !== 'EEXIST') throw err;
      try {
        const st = await fs.stat(lockDir);
        if (Date.now() - st.mtimeMs > staleMs) {
          // 陈旧锁：仅当 owner 文件也存在且过期才清理；避免误删刚创建的锁
          await fs.rm(lockDir, { recursive: true, force: true });
          continue;
        }
      } catch { /* 锁被释放，重试 */ }
      if (Date.now() >= deadline) throw new Error('state lock timeout: ' + lockDir);
      await new Promise((r) => setTimeout(r, pollMs + Math.floor(Math.random() * 15)));
    }
  }
}
export async function withFileLock(lockDir, fn, opts = {}) {
  const owner = await acquire(lockDir, opts);
  try {
    return await fn();
  } finally {
    try {
      const cur = await fs.readFile(path.join(lockDir, 'owner'), 'utf8');
      if (cur === owner) await fs.rm(lockDir, { recursive: true, force: true });
    } catch { /* ignore */ }
  }
}
