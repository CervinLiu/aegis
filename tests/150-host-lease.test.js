// 跨主机租约：其他主机新鲜心跳拒绝抢占；过期才接管
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { useIsolatedEnv } from './helpers.js';
const iso = useIsolatedEnv('wh-hostlease-'); process.on('exit', () => iso.cleanup());
test('跨主机租约 TTL', async () => {
  const { acquireSingleton } = await import('../server/p0/singleton.js');
  const dir = path.join(iso.dataDir, 'locks', 'cross.lock'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'owner'), JSON.stringify({ pid: 999999, host: 'other-host', token: 'x', heartbeatAt: Date.now(), name: 'cross' }));
  let r = acquireSingleton('cross'); assert.equal(r.ok, false, '其他主机新鲜心跳应拒绝');
  fs.writeFileSync(path.join(dir, 'owner'), JSON.stringify({ pid: 999999, host: 'other-host', token: 'x', heartbeatAt: Date.now() - 60000, name: 'cross' }));
  r = acquireSingleton('cross'); assert.equal(r.ok, true, '其他主机心跳过期后应可接管'); r.release();
});
