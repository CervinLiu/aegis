// 单实例租约：同一 data 目录只能有一个运行时持有（scheduler/agents/Telegram 进程内单例）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
test('单实例租约：子进程持有期间父进程拒绝；子进程退出后可接管', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aegis-singleton-'));
  process.env.WH_DATA_DIR = dir;
  const env = { ...process.env, WH_DATA_DIR: dir };
  const code = `import { acquireSingleton } from ${JSON.stringify(path.join(root, 'server/p0/singleton.js'))}; const l = acquireSingleton('runtime'); console.log(l.ok ? 'HELD' : 'DENIED'); setInterval(()=>{},1000);`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', code], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  try {
  let out = ''; child.stdout.on('data', (d) => (out += d));
  await new Promise((resolve, reject) => { const t = setInterval(() => { if (out.includes('HELD')) { clearInterval(t); resolve(); } }, 20); setTimeout(() => { clearInterval(t); reject(new Error('child not held')); }, 5000); });
  const { acquireSingleton } = await import('../server/p0/singleton.js');
  const denied = acquireSingleton('runtime');
  assert.equal(denied.ok, false, '子进程持有期间父进程应被拒绝');
  child.kill('SIGKILL');
  await new Promise((r) => child.once('close', r));
  const ok = acquireSingleton('runtime');
  assert.equal(ok.ok, true, '子进程退出后应可接管');
  ok.release();
  } finally { try { child.kill('SIGKILL'); } catch { /* ignore */ } await fs.rm(dir, { recursive: true, force: true }); }
});
