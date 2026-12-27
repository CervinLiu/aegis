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
