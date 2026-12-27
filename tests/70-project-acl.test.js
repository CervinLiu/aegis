// v0.9.10+ 项目级令牌权限：成员名/projectIds、项目与会话可见性、聊天/exec 拦截
import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, apiFetch } from './helpers.js';

test('项目 ACL：令牌按成员名/projectIds 访问项目与会话；无权限 403', async (t) => {
  const s = await startTestServer();
  t.after(() => s.stop());
  const raw = async (token, pathname, opts = {}) => {
    const resp = await fetch(`${s.url}${pathname}`, { method: opts.method || 'GET', headers: { 'X-WH-Token': token, ...(opts.body ? { 'Content-Type': 'application/json' } : {}) }, body: opts.body ? JSON.stringify(opts.body) : undefined });
    let data = null; try { data = await resp.json(); } catch { /* ignore */ }
    return { status: resp.status, data };
  };
  // 管理员创建两个项目：成员 alice / bob
  let r = await apiFetch(s, '/api/projects', { method: 'POST', body: JSON.stringify({ name: '项目A', members: ['alice'] }) });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const A = r.data.project;
  r = await apiFetch(s, '/api/projects', { method: 'POST', body: JSON.stringify({ name: '项目B', members: ['bob'] }) });
  const B = r.data.project;
  // 令牌
  const tok = async (name, role, extra = {}) => (await apiFetch(s, '/api/access-tokens', { method: 'POST', body: JSON.stringify({ name, role, ...extra }) })).data;
  const alice = await tok('alice', 'editor'); const bob = await tok('bob', 'editor'); const carol = await tok('carol', 'viewer', { projectIds: [B.id] });
  // 项目可见性
  r = await raw(alice.token, '/api/projects');
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.projects.map((p) => p.id), [A.id]);
  r = await raw(bob.token, '/api/projects');
  assert.deepEqual(r.data.projects.map((p) => p.id), [B.id]);
  r = await raw(carol.token, '/api/projects');
  assert.deepEqual(r.data.projects.map((p) => p.id), [B.id]);
  r = await apiFetch(s, '/api/projects');
  assert.equal(r.data.projects.length, 2);
  // 无权限修改/删除 403
  r = await raw(alice.token, `/api/projects/${B.id}`, { method: 'PATCH', body: { description: 'hack' } });
  assert.equal(r.status, 403);
  r = await raw(alice.token, `/api/projects/${B.id}`, { method: 'DELETE' });
  assert.equal(r.status, 403);
  // 非 admin 创建自动加入成员
  r = await raw(alice.token, '/api/projects', { method: 'POST', body: { name: 'alice项目' } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.ok(r.data.project.members.includes('alice'));
  // 会话绑定项目 B：alice 不可见/不可读/不可聊天；bob 可见
  r = await apiFetch(s, '/api/conversations', { method: 'POST', body: JSON.stringify({ title: 'B会话' }) });
  const convId = r.data.conversation.id;
  r = await apiFetch(s, `/api/conversations/${convId}/project`, { method: 'POST', body: JSON.stringify({ projectId: B.id }) });
  assert.equal(r.status, 200);
  r = await raw(alice.token, `/api/conversations/${convId}`);
  assert.equal(r.status, 403);
  r = await raw(bob.token, `/api/conversations/${convId}`);
  assert.equal(r.status, 200);
  r = await raw(alice.token, '/api/conversations');
  assert.ok(!r.data.items.some((c) => c.id === convId), 'alice 不应看到 B 项目会话');
  r = await raw(bob.token, '/api/conversations');
  assert.ok(r.data.items.some((c) => c.id === convId));
  // alice 不能把会话绑定到 B
  r = await raw(alice.token, `/api/conversations/${convId}/project`, { method: 'POST', body: { projectId: B.id } });
  assert.equal(r.status, 403);
  // chat/exec 无权 403（不进入模型执行）
  r = await raw(alice.token, '/api/chat', { method: 'POST', body: { conversationId: convId, message: 'hi' } });
  assert.equal(r.status, 403);
  r = await raw(alice.token, '/api/exec', { method: 'POST', body: { conversationId: convId, message: 'hi', approvalPolicy: 'deny' } });
  assert.equal(r.status, 403);
  // P1-3 补充：search/export/shares/delete/fork/rewind 统一走项目 ACL
  r = await raw(alice.token, `/api/conversations/search?q=${encodeURIComponent('B会话')}`);
  assert.equal(r.status, 200);
  assert.ok(!r.data.conversations.some((c) => c.id === convId), 'alice 搜索不得返回 B 项目会话');
  r = await raw(bob.token, `/api/conversations/search?q=${encodeURIComponent('B会话')}`);
  assert.ok(r.data.conversations.some((c) => c.id === convId));
  r = await raw(alice.token, '/api/conversations/export', { method: 'POST', body: { ids: [convId] } });
  assert.equal(r.status, 403);
  r = await raw(bob.token, '/api/conversations/export', { method: 'POST', body: { ids: [convId] } });
  assert.equal(r.status, 200);
  r = await raw(alice.token, '/api/shares', { method: 'POST', body: { kind: 'conversation', conversationId: convId } });
  assert.equal(r.status, 403);
  r = await raw(alice.token, `/api/conversations/${convId}/fork`, { method: 'POST', body: {} });
  assert.equal(r.status, 403);
  r = await raw(alice.token, `/api/conversations/${convId}/rewind`, { method: 'POST', body: { index: 0 } });
  assert.equal(r.status, 403);
  r = await raw(alice.token, `/api/conversations/${convId}`, { method: 'DELETE' });
  assert.equal(r.status, 403);
});
