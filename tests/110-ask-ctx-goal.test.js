// Only Ask / 一体化目标锚点 / 事件级上下文检索
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { useIsolatedEnv, startTestServer, apiFetch } from './helpers.js';
const iso = useIsolatedEnv('wh-ask-');
process.on('exit', () => iso.cleanup());

function startMock(handler) {
  const requests = [];
  const srv = http.createServer((req, res) => { let raw=''; req.on('data',(c)=>raw+=c); req.on('end', async()=>{ let b={}; try{b=JSON.parse(raw||'{}');}catch{} requests.push(b); const out=await handler(b, requests.length); res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8'}); if(out.toolCalls){res.write(`data: ${JSON.stringify({choices:[{delta:{tool_calls:out.toolCalls.map((c,i)=>({index:i,id:c.id||`c${i}`,type:'function',function:{name:c.name,arguments:JSON.stringify(c.args||{})}}))},finish_reason:null}]})}\n\n`);res.write(`data: ${JSON.stringify({choices:[{delta:{},finish_reason:'tool_calls'}]})}\n\n`);} else {res.write(`data: ${JSON.stringify({choices:[{delta:{content:out.content||''},finish_reason:null}]})}\n\n`);res.write(`data: ${JSON.stringify({choices:[{delta:{},finish_reason:'stop'}],usage:{prompt_tokens:2,completion_tokens:2}})}\n\n`);} res.end('data: [DONE]\n\n'); }); });
  return new Promise((resolve)=>srv.listen(0,'127.0.0.1',()=>{srv.unref();resolve({srv,requests,baseUrl:`http://127.0.0.1:${srv.address().port}/v1`});}));
}

test('Only Ask：父会话压缩/事件仍在时只读检索并给 citation；工具白名单没有写工具', async (t) => {
  let parentId = '';
  const mock = await startMock(async (body) => {
    const sys = String((body.messages||[]).find((m)=>m.role==='system')?.content||'');
    if (!sys.includes('Only Ask')) return { content: 'parent-ok' };
    if (!(body.messages||[]).some((m)=>m.role==='tool')) return { toolCalls: [{ id: 'ctx1', name: 'context_search', args: { query: '蓝色约定', conversationId: parentId } }] };
    return { content: 'ASK-CITED' };
  });
  const s = await startTestServer({ WH_ALLOW_PRIVATE_FETCH: '1' });
  t.after(async()=>{ mock.srv.close(); await s.stop(); });
  let r = await apiFetch(s, '/api/config', { method: 'POST', body: JSON.stringify({ llm: { provider: 'custom', protocol: 'openai', baseUrl: mock.baseUrl, apiKey: 'k', model: 'm' }, agent: { planMode: false, autoApprove: false } }) });
  assert.equal(r.status, 200);
  r = await apiFetch(s, '/api/sessions', { method: 'POST', body: JSON.stringify({ title: 'parent' }) });
  parentId = r.data.sessionId;
  r = await apiFetch(s, `/api/sessions/${parentId}/messages`, { method: 'POST', body: JSON.stringify({ content: '蓝色约定必须保留' }) });
  assert.equal(r.data.ok, true, JSON.stringify(r.data));
  r = await apiFetch(s, '/api/sessions', { method: 'POST', body: JSON.stringify({ title: 'ask', kind: 'ask', parentSessionId: parentId }) });
  assert.equal(r.status, 200, JSON.stringify(r.data)); const askId = r.data.sessionId;
  assert.equal(r.data.kind, 'ask'); assert.equal(r.data.readOnly, true);
  r = await apiFetch(s, `/api/sessions/${askId}/messages`, { method: 'POST', body: JSON.stringify({ content: '父会话对格式的约定是什么？' }) });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.match(String(r.data.text||''), /ASK-CITED/);
  // goal.criteria 自动接入 verifier manual checks
  r = await apiFetch(s, `/api/conversations/${parentId}/goal`, { method: 'POST', body: JSON.stringify({ text: '发布', criteria: ['file_exists:workspace/release.md', 'file_contains:workspace/release.md|OK', '验收 A'] }) });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.verifier.checks.length, 3);
  assert.equal(r.data.verifier.checks[0].type, 'file_exists');
  assert.equal(r.data.verifier.checks[1].type, 'file_contains');
  assert.equal(r.data.verifier.checks[1].text, 'OK');
  assert.equal(r.data.verifier.checks[2].type, 'manual');
  assert.equal(r.data.verifier.source, 'goal.criteria');
  const askReq = mock.requests.find((b) => String((b.messages||[]).find((m)=>m.role==='system')?.content||'').includes('Only Ask'));
  assert.ok(askReq, 'Ask 应带 Only Ask 上下文');
  const toolNames = (askReq.tools||[]).map((t)=>t.function?.name);
  assert.ok(toolNames.includes('context_search'));
  assert.ok(!toolNames.includes('write_text_file'), 'Only Ask 不应暴露写工具');
  assert.match(String((askReq.messages||[]).find((m)=>m.role==='system')?.content||''), /蓝色约定/, '父会话事件应自动注入 Ask 上下文，不依赖模型主动检索');
});

test('一体化目标锚点：background/sourceRefs/planSnapshot 持久化并进入系统提示', async () => {
  const mock = await startMock(async () => ({ content: 'goal-ok' }));
  const { saveConfig } = await import('../server/config.js');
  const store = await import('../server/store.js');
  const { runAgentTurn } = await import('../server/agent.js');
  const { writeAnchorPlan } = await import('../server/p0/task-planner.js').catch(() => ({}));
  await saveConfig({ llm: { provider: 'custom', protocol: 'openai', baseUrl: mock.baseUrl, apiKey: 'k', model: 'm' }, agent: { planMode: false, autoApprove: false } });
  const conv = await store.createConversation({ title: 'anchor' });
  conv.goal = { text: '发布 v1', criteria: ['health 200'], background: '背景：必须在离线环境可运行', sourceRefs: [{ kind: 'file', ref: 'docs/spec.md', sha256: 'a'.repeat(64) }], planId: 'plan-1', planSnapshot: '## 步骤\n1. 实现\n2. 验证', constraints: ['不改外部依赖'], status: 'active', createdAt: Date.now(), updatedAt: Date.now() };
  await store.saveConversation(conv);
  await runAgentTurn({ conversation: conv, content: '开始', attachments: [], emit: () => {} });
  const req = mock.requests[0];
  const sys = String((req.messages||[]).find((m)=>m.role==='system')?.content||'');
  assert.match(sys, /背景：必须在离线环境可运行/);
  assert.match(sys, /docs\/spec\.md/);
  assert.match(sys, /## 步骤/);
  assert.match(sys, /不改外部依赖/);
  mock.srv.close();
});
