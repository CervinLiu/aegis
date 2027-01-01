// 共享状态事务：失败回滚、成功提交、WAL 启动恢复
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { useIsolatedEnv } from './helpers.js';
const iso = useIsolatedEnv('wh-statetx-'); process.on('exit', () => iso.cleanup());
test('state transaction rollback/commit/recover', async () => {
  const { withStateTransaction, recoverStateTransactions } = await import('../server/p0/state-tx.js');
  const a = path.join(iso.dataDir, 'state', 'a.json'); const b = path.join(iso.dataDir, 'state', 'b.json');
  await fs.mkdir(path.dirname(a), { recursive: true }); await fs.writeFile(a, 'old-a'); await fs.writeFile(b, 'old-b');
  await assert.rejects(() => withStateTransaction([a, b], async (tx) => { await tx.write(a, 'new-a'); await tx.write(b, 'new-b'); throw new Error('boom'); }));
  assert.equal(await fs.readFile(a, 'utf8'), 'old-a'); assert.equal(await fs.readFile(b, 'utf8'), 'old-b');
  await withStateTransaction([a, b], async (tx) => { await tx.write(a, 'ok-a'); await tx.write(b, 'ok-b'); });
  assert.equal(await fs.readFile(a, 'utf8'), 'ok-a'); assert.equal(await fs.readFile(b, 'utf8'), 'ok-b');
  // 模拟崩溃遗留 journal：应恢复快照
  const jdir = path.join(iso.dataDir, 'state-tx'); await fs.mkdir(jdir, { recursive: true });
  await fs.writeFile(path.join(jdir, 'tx_crash.json'), JSON.stringify({ id:'tx_crash', snaps:[{ path:a, b64: Buffer.from('restored-a').toString('base64') }] }));
  const r = await recoverStateTransactions(); assert.ok(r.recovered >= 1); assert.equal(await fs.readFile(a, 'utf8'), 'restored-a');
});
