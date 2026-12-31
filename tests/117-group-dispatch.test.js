// AgentGroup 自动派发：成员独立会话运行 AgentLoop，群消息/任务/群审
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startTestServer, apiFetch } from './helpers.js';
test('AgentGroup 自动派发：3 成员各完成子任务，成员间群消息/群线程/群审可见', async (t) => {
  const mock = http.createServer((req, res) => {
    let raw = ''; req.on('data', (c) => (raw += c));
    req.on('end', () => {
      let b = {}; try { b = JSON.parse(raw || '{}'); } catch {}
      const sys = (b.messages || []).find((m) => m.role === 'system')?.content || '';
      const groupId = (/群组ID: (grp_[a-z0-9]+)/.exec(sys) || [])[1] || '';
      const hasTool = (b.messages || []).some((m) => m.role === 'tool');
      const name = (/群任务 (gt_[a-z0-9]+)/.exec(sys) || [])[1] || 'task';
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      if (!hasTool && groupId) {
        res.write('data: ' + JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'gmsg', type: 'function', function: { name: 'group_send_message', arguments: JSON.stringify({ groupId, content: '接口约定 v2 已确认', mentions: ['bob'] }) } }] }, finish_reason: null }] }) + '\n\n');
        res.write('data: ' + JSON.stringify({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] }) + '\n\n');
      } else {
        res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: `群成员完成 ${name} ` + sys.slice(0, 80) }, finish_reason: null }] }) + '\n\n');
        res.write('data: ' + JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 2, completion_tokens: 2 } }) + '\n\n');
      }
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise((r) => mock.listen(0, '127.0.0.1', r)); mock.unref();
  const s = await startTestServer();
  t.after(async () => { mock.close(); await s.stop(); });
  let r = await apiFetch(s, '/api/config', { method: 'POST', body: JSON.stringify({ llm: { provider: 'custom', protocol: 'openai', baseUrl: `http://127.0.0.1:${mock.address().port}/v1`, apiKey: 'k', model: 'mock' }, agent: { planMode: false, autoApprove: true } }) });
  assert.equal(r.status, 200);
  r = await apiFetch(s, '/api/groups', { method: 'POST', body: JSON.stringify({ name: '自动小组', members: [{ name: 'alice' }, { name: 'bob' }, { name: 'carol' }], maxMessages: 30 }) });
  const g = r.data.group;
  for (const [title, who] of [['甲子任务', 'alice'], ['乙子任务', 'bob'], ['丙子任务', 'carol']]) {
    r = await apiFetch(s, `/api/groups/${g.id}/tasks`, { method: 'POST', body: JSON.stringify({ title, assignee: who }) });
    assert.equal(r.status, 200);
  }
  r = await apiFetch(s, `/api/groups/${g.id}/dispatch`, { method: 'POST', body: JSON.stringify({ maxTasks: 3, parallel: true }) });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.dispatched, 3);
  assert.equal(r.data.results.every((x) => x.ok), true, JSON.stringify(r.data));
  assert.equal(r.data.parallel, true);
  r = await apiFetch(s, `/api/groups/${g.id}/review`, { method: 'POST', body: '{}' });
  assert.equal(r.data.review.tasks.completed, 3, JSON.stringify(r.data.review));
  assert.ok(r.data.review.members.every((m) => m.conversationId));
  r = await apiFetch(s, `/api/groups/${g.id}/messages`);
  assert.ok(r.data.messages.length >= 3);
  assert.ok(r.data.messages.some((m) => m.sender === 'alice'));
  assert.ok(r.data.messages.some((m) => /接口约定 v2/.test(m.content)), '成员间群消息应通过 group_send_message 写入线程');
});
