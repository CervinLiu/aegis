// Phase 2：durable 任务状态文件跨进程锁（两个进程并发写入不丢任务）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
function runWorker(tag, dataDir) {
  return new Promise((resolve, reject) => {
    const code = `import { createTask } from ${JSON.stringify(path.join(root, 'server/p0/durable-tasks.js'))}; for (let i=0;i<15;i+=1) await createTask({ kind:'agent_turn', idempotencyKey:'${tag}-'+i, inputs:{tag:'${tag}',i} }); console.log('${tag}-done');`;
    const child = spawn(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, WH_DATA_DIR: dataDir }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; let err = '';
    child.stdout.on('data', (d) => (out += d)); child.stderr.on('data', (d) => (err += d));
    child.on('error', reject);
    child.on('close', (code2) => code2 === 0 ? resolve(out) : reject(new Error(`worker exit ${code2}: ${err}`)));
  });
}
test('两个进程并发写 durable tasks：不丢数据（文件锁）', async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aegis-lock-'));
  try {
    await Promise.all([runWorker('a', dataDir), runWorker('b', dataDir)]);
    const raw = JSON.parse(await fs.readFile(path.join(dataDir, 'durable', 'tasks.json'), 'utf8'));
    assert.equal(raw.tasks.length, 30, '两个进程各写 15 条，应全部保留');
    assert.equal(new Set(raw.tasks.map((t) => t.idempotencyKey)).size, 30);
  } finally { await fs.rm(dataDir, { recursive: true, force: true }); }
});

test('文件锁心跳：A 长持有（> staleMs）不被 B 抢；A 崩溃后 B 可接管', async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'aegis-lockhb-'));
  const lock = path.join(base, 'state.lock');
  const mod = path.join(root, 'server/p0/file-lock.js');
  try {
    // A 持锁直到 release 文件出现；staleMs 只有 300ms，心跳应让 B 等待而不是抢锁
    const release = path.join(base, 'release');
    const holderCode = `import fs from 'node:fs'; import { withFileLock } from ${JSON.stringify(mod)}; await withFileLock(${JSON.stringify(lock)}, async () => { console.log('HELD'); while (!fs.existsSync(${JSON.stringify(release)})) await new Promise(r=>setTimeout(r,20)); }, { staleMs: 300, heartbeatMs: 50, timeoutMs: 15000 }); console.log('RELEASED');`;
    const holder = spawn(process.execPath, ['--input-type=module', '-e', holderCode], { stdio: ['ignore', 'pipe', 'pipe'] });
    const holderClosed = new Promise((resolve) => holder.once('close', resolve));
    let held = ''; let hErr = '';
    holder.stdout.on('data', (d) => (held += d)); holder.stderr.on('data', (d) => (hErr += d));
    await new Promise((resolve, reject) => { const t = setInterval(() => { if (held.includes('HELD')) { clearInterval(t); resolve(); } }, 10); setTimeout(() => { clearInterval(t); reject(new Error('holder not ready ' + hErr)); }, 4000); });
    const { withFileLock } = await import('../server/p0/file-lock.js');
    const started = Date.now();
    let timedOut = false;
    try { await withFileLock(lock, async () => {}, { staleMs: 300, heartbeatMs: 50, timeoutMs: 900 }); } catch { timedOut = true; }
    assert.equal(timedOut, true, 'B 应在 A 持锁期间超时，而不是抢锁');
    assert.ok(Date.now() - started >= 700);
    await fs.writeFile(release, '1');
    await holderClosed;
    await withFileLock(lock, async () => {}, { staleMs: 300, heartbeatMs: 50, timeoutMs: 2000 });

    // 崩溃接管：B 持锁被 SIGKILL，C 应能接管（pid 已死/心跳停）
    const crashCode = `import { withFileLock } from ${JSON.stringify(mod)}; await withFileLock(${JSON.stringify(lock)}, async () => { console.log('CRASH_HELD'); await new Promise(r=>setTimeout(r,60000)); }, { staleMs: 300, heartbeatMs: 50, timeoutMs: 4000 });`;
    const crash = spawn(process.execPath, ['--input-type=module', '-e', crashCode], { stdio: ['ignore', 'pipe', 'pipe'] });
    const crashClosed = new Promise((resolve) => crash.once('close', resolve));
    let out = ''; crash.stdout.on('data', (d) => (out += d));
    await new Promise((resolve, reject) => { const t = setInterval(() => { if (out.includes('CRASH_HELD')) { clearInterval(t); resolve(); } }, 10); setTimeout(() => { clearInterval(t); reject(new Error('crash holder not ready')); }, 4000); });
    crash.kill('SIGKILL');
    await crashClosed;
    const t1 = Date.now();
    await withFileLock(lock, async () => {}, { staleMs: 300, heartbeatMs: 50, timeoutMs: 5000 });
    assert.ok(Date.now() - t1 < 3000, '崩溃后应快速接管（pid 已死）');
  } finally { await fs.rm(base, { recursive: true, force: true }); }
});
