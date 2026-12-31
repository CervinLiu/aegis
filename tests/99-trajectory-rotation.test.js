// P0-01：flow 分段轮转后哈希链仍连续；cursor 跨段连续；旧段可读
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { useIsolatedEnv } from './helpers.js';

const iso = useIsolatedEnv('wh-flow-rot-');
process.on('exit', () => iso.cleanup());
process.env.AEGIS_FLOW_ROTATE_BYTES = '4096';

test('flow 轮转 >=3 段：verify 跨段连续、cursor 跨段不丢 seq、旧段可读', async () => {
  const { recordEvent, readTrajectoryPage, verifyTrajectoryChain } = await import('../server/p0/trajectory.js');
  const sid = 'c_flow_rotation';
  const total = 220;
  for (let i = 1; i <= total; i += 1) recordEvent(sid, 'test_event', { i, payload: 'x'.repeat(240) });
  const dir = path.join(iso.workspaceRoot, 'memory', 'conversations', sid);
  const index = JSON.parse(fs.readFileSync(path.join(dir, 'flow.index.json'), 'utf8'));
  assert.ok(index.segments.length >= 3, `段数不足：${index.segments.length}`);
  const v = await verifyTrajectoryChain(sid);
  assert.equal(v.ok, true, JSON.stringify(v));
  assert.equal(v.count, total);
  assert.ok(v.segments.length >= 3);
  // cursor 跨段连续：从头分页直到结束，seq 1..total 无重复无缺口
  let cursor = 0; const seqs = []; const segs = new Set(); let pages = 0;
  for (;;) {
    const p = await readTrajectoryPage(sid, { cursor, limit: 37 });
    pages += 1;
    for (const e of p.events) { seqs.push(e.seq); segs.add(e.segmentId); }
    if (!p.hasMore) break;
    assert.ok(p.nextCursor > cursor);
    cursor = p.nextCursor;
    assert.ok(pages < 30, '分页未收敛');
  }
  assert.equal(seqs.length, total);
  assert.deepEqual(seqs, Array.from({ length: total }, (_, i) => i + 1));
  assert.ok(segs.size >= 3, '分页应返回跨段事件');
  // 旧段仍然可读，且不是 active
  assert.ok(segs.has('active'));
  assert.ok([...segs].some((x) => x.startsWith('seg_') && x !== 'active'));
  // 篡改旧段最后一行 → verify 失败（不是只看当前文件）
  const oldFile = path.join(dir, index.segments[0].file);
  fs.appendFileSync(oldFile, JSON.stringify({ seq: 9999, ts: Date.now(), event: 'tampered', prevHash: 'sha256:bad', hash: 'sha256:bad' }) + '\n');
  const bad = await verifyTrajectoryChain(sid);
  assert.equal(bad.ok, false);
});
