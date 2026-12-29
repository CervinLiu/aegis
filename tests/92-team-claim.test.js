// Phase 2：多代理原子认领（两个进程同时认领同一任务，只允许一个成功）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
test('team task 原子认领：两个并发进程只有一个成功', async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aegis-claim-'));
  const ws = path.join(dataDir, 'ws');
  process.env.WH_DATA_DIR = dataDir; process.env.WH_WORKSPACE_ROOT = ws;
  try {
    const mod = await import('../server/p0/team-tasks.js');
    const t = await mod.createTeamTask({ title: 'atomic-claim', status: 'pending' });
    const code = `import { claimTeamTask } from ${JSON.stringify(path.join(root, 'server/p0/team-tasks.js'))}; const r = await claimTeamTask({ taskId: ${JSON.stringify(t.id)}, assignee: process.env.CLAIM_WHO }); console.log(JSON.stringify(r));`;
    const run = (who) => new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ['--input-type=module', '-e', code, who], { env: { ...process.env, WH_DATA_DIR: dataDir, WH_WORKSPACE_ROOT: ws, CLAIM_WHO: who }, stdio: ['ignore', 'pipe', 'pipe'] });
      let out = ''; let err = '';
      child.stdout.on('data', (d) => (out += d)); child.stderr.on('data', (d) => (err += d));
      child.on('error', reject); child.on('close', (c) => c === 0 ? resolve(out) : reject(new Error(err)));
    });
    const results = await Promise.all([run('agent-a'), run('agent-b')]);
    const parsed = results.map((s) => JSON.parse(s.trim()));
    assert.equal(parsed.filter((r) => r.ok).length, 1, JSON.stringify(parsed));
    assert.equal(parsed.filter((r) => !r.ok).length, 1);
    const tasks = await mod.listTeamTasks();
    assert.equal(tasks.find((x) => x.id === t.id).status, 'in_progress');
  } finally { await fs.rm(dataDir, { recursive: true, force: true }); }
});

test('团队任务创建跨进程锁：两个进程同时创建各 10 条不丢', async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aegis-teamcreate-'));
  const ws = path.join(dataDir, 'ws');
  process.env.WH_DATA_DIR = dataDir; process.env.WH_WORKSPACE_ROOT = ws;
  try {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const mod = path.join(root, 'server/p0/team-tasks.js');
    const code = (tag) => `import { createTeamTask } from ${JSON.stringify(mod)}; for (let i=0;i<10;i+=1) await createTeamTask({ title: '${tag}-'+i, status: 'pending' }); console.log('ok');`;
    const run = (tag) => new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ['--input-type=module', '-e', code(tag)], { env: { ...process.env, WH_DATA_DIR: dataDir, WH_WORKSPACE_ROOT: ws }, stdio: ['ignore', 'pipe', 'pipe'] });
      let err = ''; child.stderr.on('data', (d) => (err += d)); child.on('error', reject); child.on('close', (c) => c === 0 ? resolve() : reject(new Error(err)));
    });
    await Promise.all([run('a'), run('b')]);
    const { listTeamTasks } = await import('../server/p0/team-tasks.js');
    const tasks = await listTeamTasks({ limit: 1000 });
    assert.equal(tasks.length, 20, '两个进程各创建 10 条，应保留 20 条');
  } finally { await fs.rm(dataDir, { recursive: true, force: true }); }
});
