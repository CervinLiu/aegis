// AgentGroup 冲突自动裁决：规则优先、无规则平局升级人工、持久化裁决记录
import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, apiFetch } from './helpers.js';
test('AgentGroup 冲突裁决：规则解决 + 无规则平局升级', async (t) => {
  const s = await startTestServer(); t.after(() => s.stop());
  let r = await apiFetch(s, '/api/groups', { method:'POST', body:JSON.stringify({ name:'裁决组', members:[{name:'alice'},{name:'bob'}] }) });
  const g = r.data.group;
  for (const [who, val] of [['alice','v1'],['bob','v2']]) {
    r = await apiFetch(s, `/api/groups/${g.id}/messages`, { method:'POST', body:JSON.stringify({ sender:who, content:`接口版本=${val}` }) });
    assert.equal(r.status,200,JSON.stringify(r.data));
  }
  r = await apiFetch(s, `/api/groups/${g.id}/adjudicate`, { method:'POST', body:JSON.stringify({ rules:{ '接口版本':'v2' } }) });
  assert.equal(r.status,200,JSON.stringify(r.data));
  assert.equal(r.data.conflicts.length,1);
  assert.equal(r.data.conflicts[0].status,'resolved');
  assert.equal(r.data.conflicts[0].chosen,'v2');
  assert.equal(r.data.resolved,1);
  r = await apiFetch(s, `/api/groups/${g.id}/adjudicate`, { method:'POST', body:'{}' });
  assert.equal(r.status,200,JSON.stringify(r.data));
  assert.equal(r.data.conflicts[0].status,'escalated');
  assert.equal(r.data.escalated,1);
  r = await apiFetch(s, `/api/groups/${g.id}`);
  assert.equal(r.data.group.adjudications.length,2, '裁决记录应持久化');
  r = await apiFetch(s, `/api/groups/${g.id}/messages`);
  assert.ok(r.data.messages.some((m)=>m.sender==='system' && /自动裁决/.test(m.content)));
});
