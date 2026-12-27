// 1.0 路线：50 任务评估框架静态校验与 dry-run（不调用模型）
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { validateSuite, EXPECTED_COUNTS } from '../evals/validate.mjs';

test('50 任务评估套件：分类数量、唯一 id、checks，且运行器 dry-run 通过', () => {
  const v = validateSuite();
  assert.equal(v.ok, true, JSON.stringify(v.errors));
  assert.equal(v.total, 50);
  assert.deepEqual(v.counts, EXPECTED_COUNTS);
  const p = path.join(process.cwd(), 'scripts', 'run-50-task-eval.mjs');
  const r = spawnSync(process.execPath, [p, '--dry-run'], { encoding: 'utf8', timeout: 20000 });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /total=50/);
  assert.match(r.stdout, /dry-run/);
});
