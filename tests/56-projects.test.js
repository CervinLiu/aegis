// v0.9.6 项目上下文：共享指令注入、项目范围记忆隔离、绑定/解除
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { useIsolatedEnv } from './helpers.js';

const iso = useIsolatedEnv('wh-projects-');
process.on('exit', () => iso.cleanup());

test('项目：共享指令注入系统提示、项目范围记忆隔离、project_use 绑定/解除', async () => {
  let lastSystem = '';
  const srv = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      try { const b = JSON.parse(raw || '{}'); const sys = (b.messages || []).find((m) => m.role === 'system'); lastSystem = String(sys?.content || ''); } catch { /* ignore */ }
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'project-ok' }, finish_reason: null }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 5, completion_tokens: 2 } })}\n\n`);
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  srv.unref();
  const { saveConfig } = await import('../server/config.js');
  await saveConfig({ llm: { provider: 'custom', protocol: 'openai', baseUrl: `http://127.0.0.1:${srv.address().port}/v1`, apiKey: 'k', model: 'mock' }, agent: { planMode: false, autoApprove: false, autoMemoryCandidates: false } });
  const { executeTool } = await import('../server/tools/index.js');
  const store = await import('../server/store.js');
  const traj = await import('../server/p0/trajectory.js');
  const { runAgentTurn } = await import('../server/agent.js');
  let r = await executeTool('project_create', { name: '项目甲', description: '甲的描述', instructions: '所有回答必须用中文，并在结尾标注[甲]。', connectors: ['slack'], members: ['alice'] });
  assert.equal(r.ok, true, r.result);
  const p = r.data;
  r = await executeTool('project_create', { name: '项目乙', instructions: '乙的指令' });
  assert.equal(r.ok, true, r.result);
  const p2 = r.data;
  await traj.appendGlobalFact('全局事实：用户叫小明', { scope: 'global' });
  await traj.appendGlobalFact('甲项目事实：使用蓝色模板', { scope: p.id });
  await traj.appendGlobalFact('乙项目事实：使用红色模板', { scope: p2.id });
  const conv = await store.createConversation({ title: 'proj-conv' });
  r = await executeTool('project_use', { projectId: p.id }, { conversationId: conv.id, conversation: conv });
  assert.equal(r.ok, true, r.result);
  const conv2 = await store.getConversation(conv.id);
  assert.equal(conv2.projectId, p.id);
  await runAgentTurn({ conversation: conv2, content: '总结一下', attachments: [], emit: () => {} });
  assert.match(lastSystem, /当前项目.*项目甲/);
  assert.match(lastSystem, /所有回答必须用中文/);
  assert.match(lastSystem, /\[甲\]/);
  assert.match(lastSystem, /项目连接器.*slack/);
  assert.match(lastSystem, /项目成员.*alice/);
  assert.match(lastSystem, /全局事实：用户叫小明/);
  assert.match(lastSystem, /甲项目事实：使用蓝色模板/);
  assert.ok(!lastSystem.includes('乙项目事实：使用红色模板'), '其他项目的专用记忆不应注入');
  // 解除绑定
  r = await executeTool('project_use', { projectId: '' }, { conversationId: conv.id, conversation: conv });
  assert.equal(r.ok, true, r.result);
  const conv3 = await store.getConversation(conv.id);
  assert.equal(conv3.projectId || '', '');
  // 同名项目拒绝
  r = await executeTool('project_create', { name: '项目甲' });
  assert.equal(r.ok, false);
  // 列表
  r = await executeTool('project_list', {});
  assert.match(r.result, /项目甲/);
  srv.close();
});
