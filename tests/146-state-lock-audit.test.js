// 状态锁矩阵审计：主要持久化状态模块必须使用文件锁
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const modules = ['config.js','p0/access.js','p0/agents.js','p0/code-hosts.js','p0/projects.js','p0/shares.js','p0/sites.js','p0/team-tasks.js','p0/groups.js','p0/trust.js','p0/mcp-state.js','p0/durable-task.js','p0/takeover.js','p0/anchor.js','p0/approvals.js'];
test('状态锁矩阵审计', () => {
  const missing = [];
  for (const m of modules) {
    const src = fs.readFileSync(new URL('../server/' + m, import.meta.url), 'utf8');
    if (!/withFileLock|withFileLockSync|atomicWrite/.test(src)) missing.push(m);
  }
  assert.deepEqual(missing, [], '缺少文件锁的模块：' + missing.join(','));
  const doc = fs.readFileSync(new URL('../docs/STATE-LOCK-MATRIX.md', import.meta.url), 'utf8');
  assert.match(doc, /无主角色租约/); assert.match(doc, /多资源事务/);
});
