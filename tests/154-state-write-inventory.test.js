// 状态写入点清单脚本：覆盖主状态模块且标明锁
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
test('state write inventory', () => {
  const r = spawnSync(process.execPath, [path.join(root, 'scripts/audit-state-writes.mjs'), '--json'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const data = JSON.parse(r.stdout); assert.ok(data.rows.length > 10);
  for (const f of ['server/store.js', 'server/p0/access.js', 'server/p0/groups.js', 'server/p0/state-tx.js']) {
    assert.ok(data.rows.some((x) => x.file === f), '清单缺少 ' + f);
  }
  for (const f of ['server/p0/access.js', 'server/p0/groups.js', 'server/p0/agents.js']) {
    const row = data.rows.find((x) => x.file === f); assert.equal(row.locked, true, f + ' 应有锁包装');
  }
});
