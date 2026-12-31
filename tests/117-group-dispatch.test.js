// AgentGroup 自动派发：成员独立会话运行 AgentLoop，任务完成+群消息+群审
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startTestServer, apiFetch } from './helpers.js';
test('AgentGroup 自动派发：3 成员各完成子任务，群线程/群审可见', async (t) => {
  const mock = http.createServer((req, res) => { let raw=''; req.on('data',(c)=>raw+=c); req.on('end',()=>{ let b={}; try{b=JSON.parse(raw||'{}');}catch{} const sys=(b.messages||[]).find((m)=>m.role==='system')?.content||''; const name=(/群任务 (gt_[a-z0-9]+)/.exec(sys)||[])[1]||'task'; res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8'}); res.write(`data: ${JSON.stringify({choices:[{delta:{content:`群成员完成 ${name} `+sys.slice(0,80)},finish_reason:null}]})}\n\n`); res.write(`data: ${JSON.stringify({choices:[{delta:{},finish_reason:'stop'}],usage:{prompt_tokens:2,completion_tokens:2}})}\n\n`); res.end('data: [DONE]\n\n'); }); });
  await new Promise((r)=>mock.listen(0,'127.0.0.1',r)); mock.unref();
  const s = await startTestServer();
  t.after(async()=>{ mock.close(); await s.stop(); });
  let r = await apiFetch(s, '/api/config', { method: 'POST', body: JSON.stringify({ llm: { provider: 'custom', protocol: 'openai', baseUrl: `http://127.0.0.1:${mock.address().port}/v1`, apiKey: 'k', model: 'mock' }, agent: { planMode: false, autoApprove: true } }) });
  assert.equal(r.status, 200);
  r = await apiFetch(s, '/api/groups', { method: 'POST', body: JSON.stringify({ name: '自动小组', members: [{ name: 'alice' }, { name: 'bob' }, { name: 'carol' }], maxMessages: 30 }) });
  const g = r.data.group;
  for (const [title, who] of [['甲子任务', 'alice'], ['乙子任务', 'bob'], ['丙子任务', 'carol']]) {
    r = await apiFetch(s, `/api/groups/${g.id}/tasks`, { method: 'POST', body: JSON.stringify({ title, assignee: who }) });
    assert.equal(r.status, 200);
  }
  r = await apiFetch(s, `/api/groups/${g.id}/dispatch`, { method: 'POST', body: JSON.stringify({ maxTasks: 3 }) });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.dispatched, 3);
  assert.equal(r.data.results.every((x) => x.ok), true, JSON.stringify(r.data));
  r = await apiFetch(s, `/api/groups/${g.id}/review`, { method: 'POST', body: '{}' });
  assert.equal(r.data.review.tasks.completed, 3, JSON.stringify(r.data.review));
  assert.ok(r.data.review.members.every((m) => m.conversationId));
  r = await apiFetch(s, `/api/groups/${g.id}/messages`);
  assert.ok(r.data.messages.length >= 3);
  assert.ok(r.data.messages.some((m) => m.sender === 'alice'));
});
