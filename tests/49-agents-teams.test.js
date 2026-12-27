// v0.9.6 多智能体：持久子代理、消息/等待、模型覆盖、Agent Teams 任务板、workflow、Ralph
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { useIsolatedEnv, sleep, waitFor } from './helpers.js';

const iso = useIsolatedEnv('wh-agents-');
process.on('exit', () => iso.cleanup());

// 一个可被所有测试复用的 mock LLM（根据最后一个 user 消息返回不同文本）
const mock = await (async () => {
  let n = 0;
  const srv = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      n += 1;
      let body = {};
      try { body = JSON.parse(raw || '{}'); } catch { /* ignore */ }
      const msgs = Array.isArray(body.messages) ? body.messages : [];
      const last = [...msgs].reverse().find((m) => m.role === 'user');
      const content = String(last?.content || '');
      let reply = `mock-reply-${n}`;
      if (/TASK_A/.test(content)) reply = 'A-result';
      else if (/TASK_B/.test(content)) reply = 'B-result';
      else if (/first task/i.test(content)) reply = 'first-result';
      else if (/follow up/i.test(content)) reply = 'followup-result';
      else if (/Ralph 第 1\//.test(content)) reply = '还没完成，需要继续';
      else if (/Ralph 第 2\//.test(content) && /完成一个可验证的目标/.test(content)) reply = '已完成目标\nRALPH_COMPLETE';
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: reply }, finish_reason: null }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 9, completion_tokens: 4 } })}\n\n`);
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  srv.unref();
  return { srv, baseUrl: `http://127.0.0.1:${srv.address().port}/v1`, get count() { return n; } };
})();
const { saveConfig } = await import('../server/config.js');
await saveConfig({ llm: { provider: 'custom', protocol: 'openai', baseUrl: mock.baseUrl, apiKey: 'k', model: 'mock-model' }, agent: { planMode: false, autoApprove: false } });

test('持久子代理：spawn/wait/list/send_message/interrupt 与持久化，支持模型覆盖与深度限制', async () => {
  const store = await import('../server/store.js');
  const { executeTool } = await import('../server/tools/index.js');
  const conv = await store.createConversation({ title: 'lead' });
  const ctx = { conversationId: conv.id, conversation: conv, depth: 0 };
  let r = await executeTool('subagent_spawn', { prompt: 'first task', name: 'worker-one', role: 'explore', wait: true }, ctx);
  assert.equal(r.ok, true, r.result);
  assert.equal(r.data.agent.name, 'worker-one');
  assert.equal(r.data.agent.status, 'idle', JSON.stringify(r.data.agent));
  assert.equal(r.data.agent.lastResult, 'first-result');
  const agentId = r.data.agent.id;
  r = await executeTool('list_agents', {}, ctx);
  assert.equal(r.ok, true, r.result);
  assert.match(r.result, /worker-one/);
  assert.match(r.result, /first-result/);
  // 后续消息（同一会话继续）
  r = await executeTool('send_message', { agent: 'worker-one', message: 'follow up' }, ctx);
  assert.equal(r.ok, true, r.result);
  r = await executeTool('wait_agent', { agent: 'worker-one', timeoutMs: 30000 }, ctx);
  assert.equal(r.ok, true, r.result);
  assert.equal(r.data.agent.turns, 2);
  assert.match(r.data.agent.lastResult, /followup-result/);
  // 重名拒绝
  r = await executeTool('subagent_spawn', { prompt: 'x', name: 'worker-one' }, ctx);
  assert.equal(r.ok, false);
  assert.match(r.result, /同名/);
  // 深度限制：parentDepth=2 再派发应拒绝
  r = await executeTool('subagent_spawn', { prompt: 'too deep', name: 'deep-one' }, { ...ctx, conversation: { ...conv, subagentDepth: 2 }, depth: 2 });
  assert.equal(r.ok, false);
  assert.match(r.result, /最大嵌套深度/);
  // 模型覆盖：使用不存在的 apiId 报错
  r = await executeTool('subagent_spawn', { prompt: 'x', name: 'bad-api', apiId: 'nope' }, ctx);
  assert.equal(r.ok, false);
  assert.match(r.result, /apiId/);
  // 中断
  r = await executeTool('interrupt_agent', { agent: agentId }, ctx);
  assert.equal(r.ok, true, r.result);
  // 持久化文件
  const f = path.join(iso.workspaceRoot, 'agents', 'agents.json');
  assert.ok(fs.existsSync(f));
  const raw = JSON.parse(fs.readFileSync(f, 'utf8'));
  assert.ok(raw.agents.some((a) => a.name === 'worker-one' && a.turns === 2));
  // 子代理会话保留（不是临时删除），带 subagentDepth
  const child = await store.getConversation(r.data.agent.conversationId);
  assert.equal(child.subagentDepth, 1);
});

test('Agent Teams 任务板：创建/依赖/完成门槛/列表/持久化', async () => {
  const { executeTool } = await import('../server/tools/index.js');
  let r = await executeTool('team_task_create', { title: '实现 A', description: '写文件', assignee: 'worker-one', priority: 'high', tags: ['demo'] });
  assert.equal(r.ok, true, r.result);
  const t1 = r.data;
  r = await executeTool('team_task_create', { title: '验证 A', dependsOn: [t1.id], assignee: 'reviewer' });
  assert.equal(r.ok, true, r.result);
  const t2 = r.data;
  r = await executeTool('team_task_update', { id: t2.id, status: 'completed', result: 'done' });
  assert.equal(r.ok, false, '依赖未完成不能直接完成');
  assert.match(r.result, /依赖任务未完成/);
  r = await executeTool('team_task_update', { id: t1.id, status: 'in_progress' });
  assert.equal(r.ok, true, r.result);
  r = await executeTool('team_task_update', { id: t1.id, status: 'completed', result: 'A 完成' });
  assert.equal(r.ok, true, r.result);
  r = await executeTool('team_task_update', { id: t2.id, status: 'completed', result: '验证通过' });
  assert.equal(r.ok, true, r.result);
  r = await executeTool('team_task_list', { status: 'completed' });
  assert.equal(r.ok, true, r.result);
  assert.match(r.result, /实现 A/);
  assert.match(r.result, /验证 A/);
  r = await executeTool('team_task_get', { id: t2.id });
  assert.equal(r.ok, true, r.result);
  assert.match(r.result, /dependencyStatus/);
  // 缺少 assignee 的 in_progress 拒绝
  r = await executeTool('team_task_create', { title: '无负责人', status: 'in_progress' });
  assert.equal(r.ok, false);
  const f = path.join(iso.workspaceRoot, 'teams', 'tasks.json');
  assert.ok(fs.existsSync(f));
});

test('workflow：JS 编排并行子代理并汇总；Ralph：多轮直到 RALPH_COMPLETE', async () => {
  const store = await import('../server/store.js');
  const { executeTool } = await import('../server/tools/index.js');
  const conv = await store.createConversation({ title: 'workflow-parent' });
  const ctx = { conversationId: conv.id, conversation: conv, depth: 0 };
  let r = await executeTool('workflow', { script: `
    const [a, b] = await parallel([() => agent('TASK_A', { name: 'a', role: 'explore' }), () => agent('TASK_B', { name: 'b', role: 'explore' })]);
    log('got', a, b);
    return a + '+' + b;
  ` }, ctx);
  assert.equal(r.ok, true, r.result);
  assert.match(r.data.value, /A-result\+B-result/);
  assert.equal(r.data.agents.length, 2);
  assert.ok(r.data.agents.every((a) => a.status === 'done'));
  // mapLimit + 超限拒绝
  r = await executeTool('workflow', { maxAgents: 1, script: `await agent('TASK_A'); await agent('TASK_B'); return 'x';` }, ctx);
  assert.equal(r.ok, false);
  assert.match(r.result, /最多|超过/);
  // Ralph：mock 第1轮未完成，第2轮完成
  r = await executeTool('ralph', { objective: '完成一个可验证的目标', maxRounds: 3, role: 'explore' }, ctx);
  assert.equal(r.ok, true, r.result);
  assert.equal(r.data.completed, true);
  assert.equal(r.data.rounds.length, 2);
  assert.match(r.result, /第 2 轮确认/);
  // Ralph 未确认时按上限结束（用 TASK_A 不会出现 RALPH_COMPLETE）
  r = await executeTool('ralph', { objective: '永远不会被 mock 确认', maxRounds: 2, role: 'explore' }, ctx);
  assert.equal(r.ok, false);
  assert.equal(r.data.rounds.length, 2);
});
