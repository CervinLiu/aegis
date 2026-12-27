// v0.9.18+ 统一 durable task schema：状态、等待类型、迁移与校验
import test from 'node:test';
import assert from 'node:assert/strict';

test('durable task schema：规范化/校验/状态迁移/等待状态约束', async () => {
  const s = await import('../server/p0/durable-task-schema.js');
  let t = s.normalizeDurableTask({ kind: 'agent_turn', conversationId: 'c1', idempotencyKey: 'turn-1', inputs: { message: 'hi' } });
  assert.equal(t.version, 1);
  assert.equal(t.status, 'pending');
  assert.ok(t.id);
  assert.equal(t.kind, 'agent_turn');
  assert.equal(s.validateDurableTask(t).ok, true, JSON.stringify(s.validateDurableTask(t).errors));
  assert.equal(s.canTransition('pending', 'running'), true);
  assert.equal(s.canTransition('completed', 'running'), false);
  // waiting 状态必须有对应 waitingOn
  let bad = { ...t, status: 'waiting_approval' };
  assert.equal(s.validateDurableTask(bad).ok, false);
  t = s.normalizeDurableTask({ ...t, status: 'waiting_approval', waitingOn: { type: 'approval', id: 'ap_1', expiresAt: Date.now() + 60000 } });
  assert.equal(s.validateDurableTask(t).ok, true, JSON.stringify(s.validateDurableTask(t).errors));
  assert.equal(s.canTransition('waiting_approval', 'running'), true);
  bad = { ...t, waitingOn: { type: 'subagent', id: 'x' } };
  assert.equal(s.validateDurableTask(bad).ok, false);
  // scheduler / subagent kinds
  for (const kind of ['scheduler_run', 'subagent_task', 'workflow_step', 'approval_wait']) {
    const x = s.normalizeDurableTask({ kind, status: 'running', scheduleId: 's1', agentId: 'a1' });
    assert.equal(s.validateDurableTask(x).ok, true, kind + ': ' + JSON.stringify(s.validateDurableTask(x).errors));
  }
  // 重启恢复语义：interrupted → running 允许；非法 version/status
  assert.equal(s.canTransition('interrupted', 'running'), true);
  assert.equal(s.validateDurableTask({ ...t, version: 2 }).ok, false);
  assert.equal(s.validateDurableTask({ ...t, status: 'unknown' }).ok, false);
});
