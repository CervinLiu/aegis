// 跨进程会话锁：两个进程各通过 withConversationLock 读改写同一会话 10 次，不丢更新
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { useIsolatedEnv } from './helpers.js';

const iso = useIsolatedEnv('wh-convlock-');
process.on('exit', () => iso.cleanup());

test('两个进程并发 withConversationLock 写同一会话不丢更新', async () => {
  const store = await import('../server/store.js');
  const conv = await store.createConversation({ title: 'cross-proc-lock' });
  const root = process.cwd();
  const code = `import { withConversationLock, getConversation, saveConversation } from ${JSON.stringify(path.join(root, 'server/store.js'))}; for (let i=0;i<10;i+=1) await withConversationLock(${JSON.stringify(conv.id)}, async () => { const c = await getConversation(${JSON.stringify(conv.id)}); c.counter = Number(c.counter || 0) + 1; await saveConversation(c); }); console.log('done');`;
  const run = () => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, WH_DATA_DIR: iso.dataDir, WH_WORKSPACE_ROOT: iso.workspaceRoot }, stdio: ['ignore', 'pipe', 'pipe'] });
    let err = ''; child.stderr.on('data', (d) => (err += d));
    child.on('error', reject); child.on('close', (c) => c === 0 ? resolve() : reject(new Error(err)));
  });
  await Promise.all([run(), run()]);
  const final = await store.getConversation(conv.id);
  assert.equal(final.counter, 20, '两个进程各加 10，最终应为 20');
});
