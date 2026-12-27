// v0.9.21-alpha.1 最小模块契约 + 增量事件游标（1.0 路线 9.5/9.2 的最小实现）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { useIsolatedEnv } from './helpers.js';

const iso = useIsolatedEnv('wh-modules-');
process.on('exit', () => iso.cleanup());

test('模块 manifest/actions/permissions/health + 启停真实阻断工具', async () => {
  const { listModules, getModule, setModuleEnabled, resetModuleStateForTests } = await import('../server/p0/modules.js');
  const { executeTool } = await import('../server/tools/index.js');
  resetModuleStateForTests();
  const mods = listModules();
  assert.ok(mods.length >= 3);
  for (const m of mods) {
    assert.ok(m.id && m.name && m.version && m.kind);
    assert.ok(Array.isArray(m.actions) && m.actions.length > 0, '没有 actions 的模块不算能力');
    assert.ok(Array.isArray(m.permissions));
    assert.ok(m.health && typeof m.health === 'object');
    assert.equal(m.enabled, true);
  }
  const docs = getModule('tool.documents');
  assert.ok(docs.actions.some((a) => a.name === 'create_pdf' && a.risk === 'L1'));
  const { moduleHealth } = await import('../server/p0/modules.js');
  const mh = moduleHealth('tool.documents');
  assert.equal(mh.ok, true);
  assert.equal(mh.healthy, true);
  assert.ok(mh.checks.some((c) => c.name === 'actions' && c.ok === true));
  const off = setModuleEnabled('tool.documents', false);
  assert.equal(off.ok, true);
  const { auditLogPath } = await import('../server/p0/audit-log.js');
  const auditText = fs.readFileSync(auditLogPath(), 'utf8');
  assert.match(auditText, /module\.disable/);
  assert.match(auditText, /tool\.documents/);
  const blocked = await executeTool('create_pdf', { path: 'workspace/should-not-exist.pdf' });
  assert.equal(blocked.ok, false);
  assert.match(blocked.result, /模块.*已禁用/);
  assert.ok(!fs.existsSync(path.join(iso.dataDir, 'workspace', 'should-not-exist.pdf')));
  setModuleEnabled('tool.documents', true);
  assert.match(fs.readFileSync(auditLogPath(), 'utf8'), /module\.enable/);
  const back = resetModuleStateForTests; void back;
  // 重新读取状态后恢复
  assert.equal(getModule('tool.documents').enabled, true);
  resetModuleStateForTests();
});

test('事件流 append-only + cursor 分页', async () => {
  const { recordEvent, readTrajectoryPage } = await import('../server/p0/trajectory.js');
  const dir = path.join(iso.workspaceRoot, 'memory', 'conversations', 'c_events');
  fs.mkdirSync(dir, { recursive: true });
  recordEvent('c_events', 'one', { n: 1 });
  recordEvent('c_events', 'two', { n: 2 });
  recordEvent('c_events', 'three', { n: 3 });
  const p1 = await readTrajectoryPage('c_events', { cursor: 0, limit: 2 });
  assert.equal(p1.events.length, 2);
  assert.equal(p1.events[0].seq, 1);
  assert.equal(p1.events[0].event, 'one');
  assert.equal(p1.nextCursor, 2);
  assert.equal(p1.hasMore, true);
  const p2 = await readTrajectoryPage('c_events', { cursor: p1.nextCursor, limit: 2 });
  assert.equal(p2.events.length, 1);
  assert.equal(p2.events[0].event, 'three');
  assert.equal(p2.hasMore, false);
  // 哈希链：prevHash/hash 可校验
  assert.match(p1.events[0].prevHash, /^sha256:/);
  assert.match(p1.events[0].hash, /^sha256:/);
  const { verifyTrajectoryChain } = await import('../server/p0/trajectory.js');
  const v = await verifyTrajectoryChain('c_events');
  assert.equal(v.ok, true, JSON.stringify(v));
});
