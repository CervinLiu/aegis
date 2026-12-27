// Phase 2：durable 任务幂等创建 + 取消 + 重试（retry 幂等派生，不重复建）
import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, apiFetch } from './helpers.js';

test('durable task：幂等创建、取消、重试派生幂等（/api/tasks）', async (t) => {
  const s = await startTestServer();
  t.after(() => s.stop());
  let r = await apiFetch(s, '/api/tasks', { method: 'POST', body: JSON.stringify({ kind: 'agent_turn', idempotencyKey: 'phase2-idem-1', inputs: { title: 'retry-me' } }) });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const id = r.data.task.id;
  assert.equal(r.data.task.status, 'pending');
  // 幂等：同 key 再建返回同一任务
  r = await apiFetch(s, '/api/tasks', { method: 'POST', body: JSON.stringify({ kind: 'agent_turn', idempotencyKey: 'phase2-idem-1', inputs: { title: 'retry-me' } }) });
  assert.equal(r.data.task.id, id);
  // 取消
  r = await apiFetch(s, `/api/tasks/${id}/cancel`, { method: 'POST', body: '{}' });
  assert.equal(r.status, 200);
  assert.equal(r.data.task.status, 'cancelled');
  // 重试：派生新任务；重复重试返回同一派生任务
  r = await apiFetch(s, `/api/tasks/${id}/retry`, { method: 'POST', body: '{}' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const rid = r.data.task.id;
  assert.notEqual(rid, id);
  assert.equal(r.data.task.status, 'pending');
  assert.equal(r.data.task.attempts, 1);
  assert.equal(r.data.task.inputs.retryOf, id);
  r = await apiFetch(s, `/api/tasks/${id}/retry`, { method: 'POST', body: '{}' });
  assert.equal(r.status, 200);
  assert.equal(r.data.task.id, rid);
  assert.equal(r.data.reused, true);
  // 已完成任务不可重试
  r = await apiFetch(s, `/api/tasks/${rid}/cancel`, { method: 'POST', body: '{}' });
  assert.equal(r.data.task.status, 'cancelled');
});
