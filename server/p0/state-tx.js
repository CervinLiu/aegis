// 共享状态事务（文件级 WAL）：跨进程锁 + 快照日志；多文件写入失败回滚，进程崩溃后下次启动恢复
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR } from '../util.js';
import { withFileLock } from './file-lock.js';
const lockFile = () => path.join(DATA_DIR, 'locks', 'state-tx.lock');
const journalDir = () => path.join(DATA_DIR, 'state-tx');
function safe(p) { const abs = path.resolve(p); const root = path.resolve(DATA_DIR); if (abs !== root && !abs.startsWith(root + path.sep)) throw new Error('事务路径必须在 data 内：' + p); return abs; }
async function snapshot(paths) { const out = []; for (const p of paths) { const abs = safe(p); let b64 = null; try { b64 = (await fs.readFile(abs)).toString('base64'); } catch { /* missing */ } out.push({ path: abs, b64 }); } return out; }
async function writeJournal(id, snaps) { const dir = journalDir(); await fs.mkdir(dir, { recursive: true }); const f = path.join(dir, id + '.json'); const tmp = f + '.' + process.pid + '.tmp'; await fs.writeFile(tmp, JSON.stringify({ id, createdAt: Date.now(), snaps }), 'utf8'); await fs.rename(tmp, f); return f; }
async function restoreSnaps(snaps) { for (const s of snaps) { const p = safe(s.path); if (s.b64 === null) { try { await fs.unlink(p); } catch { /* ignore */ } } else { await fs.mkdir(path.dirname(p), { recursive: true }); const tmp = p + '.' + process.pid + '.restore.tmp'; await fs.writeFile(tmp, Buffer.from(s.b64, 'base64')); await fs.rename(tmp, p); } } }
async function atomicWrite(p, data) { const abs = safe(p); await fs.mkdir(path.dirname(abs), { recursive: true }); const tmp = abs + '.' + process.pid + '.' + Date.now().toString(36) + '.tmp'; await fs.writeFile(tmp, data); await fs.rename(tmp, abs); }
export async function withStateTransaction(paths, fn) {
  return withFileLock(lockFile(), async () => {
    const snaps = await snapshot(paths); const id = 'tx_' + crypto.randomBytes(8).toString('hex'); const journal = await writeJournal(id, snaps);
    const tx = {
      write: (p, data) => atomicWrite(p, data),
      append: async (p, data) => { const abs = safe(p); let prev = ''; try { prev = await fs.readFile(abs, 'utf8'); } catch { /* new */ } await atomicWrite(abs, prev + String(data)); },
      remove: async (p) => { try { await fs.unlink(safe(p)); } catch { /* missing */ } },
    };
    try { const r = await fn(tx); await fs.unlink(journal).catch(() => {}); return r; }
    catch (err) { await restoreSnaps(snaps); await fs.unlink(journal).catch(() => {}); throw err; }
  });
}
export async function recoverStateTransactions() {
  return withFileLock(lockFile(), async () => {
    let names = []; try { names = await fs.readdir(journalDir()); } catch { return { recovered: 0 }; }
    let recovered = 0;
    for (const n of names.filter((x) => x.endsWith('.json'))) {
      try { const j = JSON.parse(await fs.readFile(path.join(journalDir(), n), 'utf8')); if (Array.isArray(j.snaps)) { await restoreSnaps(j.snaps); recovered += 1; } await fs.unlink(path.join(journalDir(), n)); } catch { /* ignore */ }
    }
    return { recovered };
  });
}
export function hasStateTransactions() { try { return fsSync.readdirSync(journalDir()).some((x) => x.endsWith('.json')); } catch { return false; } }
