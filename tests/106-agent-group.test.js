// P1-04：AgentGroup 3 个平等成员、独立会话、群消息、任务板完成、群审报告与消息上限
import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, apiFetch } from './helpers.js';

test('AgentGroup：3 成员独立上下文、消息、任务完成与群审', async (t) => {
  const s = await startTestServer();
  t.after(() => s.stop());
  let r = await apiFetch(s, '/api/groups', { method: 'POST', body: JSON.stringify({ name: '发布小组', members: [{ name: 'alice', role: 'engineer' }, { name: 'bob', role: 'reviewer' }, { name: 'carol', role: 'ops' }], maxMessages: 20 }) });
  assert.equal(r.status, 200, JSON.stringify(r.data)); const g = r.data.group;
  assert.equal(g.members.length, 3);
  assert.ok(g.members.every((m) => m.conversationId));
  const ids = new Set(g.members.map((m) => m.conversationId)); assert.equal(ids.size, 3, '每个成员应有独立会话');
  r = await apiFetch(s, `/api/groups/${g.id}/messages`, { method: 'POST', body: JSON.stringify({ sender: 'alice', content: '接口约定用 v2', mentions: ['bob'] }) });
  assert.equal(r.status, 200);
  r = await apiFetch(s, `/api/groups/${g.id}/messages`, { method: 'POST', body: JSON.stringify({ sender: 'bob', content: '收到，按 v2 审' }) });
  assert.equal(r.status, 200);
  const tasks = [];
  for (const [title, who] of [['实现接口', 'alice'], ['审阅接口', 'bob'], ['部署', 'carol']]) {
    r = await apiFetch(s, `/api/groups/${g.id}/tasks`, { method: 'POST', body: JSON.stringify({ title, assignee: who }) });
    assert.equal(r.status, 200); tasks.push(r.data.task);
  }
  for (const t of tasks) {
    r = await apiFetch(s, `/api/groups/${g.id}/tasks/${t.id}`, { method: 'PUT', body: JSON.stringify({ status: 'completed', result: 'done', artifacts: ['release.md'] }) });
    assert.equal(r.status, 200, JSON.stringify(r.data));
  }
  r = await apiFetch(s, `/api/groups/${g.id}/review`, { method: 'POST', body: '{}' });
  assert.equal(r.status, 200);
  assert.equal(r.data.review.tasks.completed, 3);
  assert.equal(r.data.review.tasks.missing.length, 0);
  assert.equal(r.data.review.verdict, 'needs_followup', '重复 artifact、多人认领应报告冲突');
  assert.ok(r.data.review.conflicts.length > 0);
  // 消息上限：maxMessages=20，超过即拒绝（无无限互聊）
  for (let i = 0; i < 18; i += 1) await apiFetch(s, `/api/groups/${g.id}/messages`, { method: 'POST', body: JSON.stringify({ sender: i % 2 ? 'alice' : 'bob', content: 'm' + i }) });
  r = await apiFetch(s, `/api/groups/${g.id}/messages`, { method: 'POST', body: JSON.stringify({ sender: 'carol', content: 'over' }) });
  assert.equal(r.status, 400);
});
