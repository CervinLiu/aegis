// v0.9.6 自动记忆候选/做梦整理、会话搜索/轨迹
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { useIsolatedEnv } from './helpers.js';

const iso = useIsolatedEnv('wh-memsess-');
process.on('exit', () => iso.cleanup());

test('自动记忆候选：触发句抽取、去重、批准/拒绝；无触发不产生', async () => {
  const mc = await import('../server/p0/memory-candidates.js');
  const traj = await import('../server/p0/trajectory.js');
  let r = await mc.extractCandidatesFromUser({ conversationId: 'c1', content: '记住：我喜欢深色主题。以后不要用表情符号。普通句子。' });
  assert.ok(r.added >= 2, JSON.stringify(r));
  assert.ok(r.candidates.every((c) => c.status === 'pending'));
  const pending = await mc.listCandidates({ status: 'pending' });
  assert.ok(pending.some((c) => /深色主题/.test(c.fact)));
  assert.ok(pending.some((c) => /表情符号/.test(c.fact)));
  // 批准第一条 → 进入长期记忆，来源/溯源带候选信息
  const c1 = pending.find((c) => /深色主题/.test(c.fact));
  const ap = await mc.approveCandidate(c1.id, { tags: ['偏好'] });
  assert.ok(ap.fact.id);
  const facts = await traj.readGlobalFacts({ limit: 100 });
  const fact = facts.find((f) => f.id === ap.fact.id);
  assert.ok(fact);
  assert.equal(fact.source, 'auto-extract-approved');
  assert.equal(fact.provenance.conversationId, 'c1');
  assert.equal(fact.provenance.approvedFrom, c1.id);
  // 拒绝第二条
  const c2 = pending.find((c) => /表情符号/.test(c.fact));
  const rej = await mc.rejectCandidate(c2.id);
  assert.equal(rej.candidate.status, 'rejected');
  assert.ok(!(await traj.readGlobalFacts({ limit: 100 })).some((f) => /表情符号/.test(f.fact)));
  // 再次抽取同一句：已批准/候选去重，不重复添加
  r = await mc.extractCandidatesFromUser({ conversationId: 'c1', content: '记住：我喜欢深色主题。以后不要用表情符号。' });
  assert.equal(r.added, 0);
  // 无触发句
  r = await mc.extractCandidatesFromUser({ conversationId: 'c1', content: '今天天气不错，帮我查一下文件。' });
  assert.equal(r.added, 0);
});

test('Agent 自动钩子 + memory_dream：用户说“记住”后出现待确认候选；dream 只给建议', async () => {
  const store = await import('../server/store.js');
  const { runAgentTurn } = await import('../server/agent.js');
  const { saveConfig } = await import('../server/config.js');
  const srv = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: '好的' }, finish_reason: null }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 5, completion_tokens: 2 } })}\n\n`);
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  srv.unref();
  await saveConfig({ llm: { provider: 'custom', protocol: 'openai', baseUrl: `http://127.0.0.1:${srv.address().port}/v1`, apiKey: 'k', model: 'mock' }, agent: { planMode: false, autoApprove: false, autoMemoryCandidates: true } });
  const conv = await store.createConversation({ title: 'auto-memory' });
  await runAgentTurn({ conversation: conv, content: '记住：我的常用输出格式是 Markdown', attachments: [], emit: () => {} });
  const mc = await import('../server/p0/memory-candidates.js');
  const pending = await mc.listCandidates({ status: 'pending' });
  assert.ok(pending.some((c) => /Markdown/.test(c.fact)), JSON.stringify(pending));
  // memory_dream 只读建议
  const traj = await import('../server/p0/trajectory.js');
  const { executeTool } = await import('../server/tools/index.js');
  await traj.appendGlobalFact('重复事实 X', { tags: ['test'] });
  await traj.appendGlobalFact('重复事实 X', { tags: ['test'] });
  await traj.appendGlobalFact('已过期事实', { expiresAt: Date.now() - 1000 });
  const before = await traj.readGlobalFacts({ limit: 100 });
  const r = await executeTool('memory_dream', {});
  assert.equal(r.ok, true, r.result);
  assert.match(r.result, /重复组/);
  assert.match(r.result, /建议|memory_merge/);
  const after = await traj.readGlobalFacts({ limit: 100 });
  assert.equal(after.length, before.length, 'dream 不应自动修改记忆');
  srv.close();
});

test('会话搜索/轨迹：跨会话检索带引用，trace 返回事件序号', async () => {
  const store = await import('../server/store.js');
  const traj = await import('../server/p0/trajectory.js');
  const c1 = await store.createConversation({ title: '部署笔记' });
  c1.messages = [{ id: 'm1', role: 'user', content: '我们的部署流程是先用测试环境验证，再发布。', createdAt: Date.now() }, { id: 'm2', role: 'assistant', content: '明白，部署流程需要先测试。', createdAt: Date.now() }];
  await store.saveConversation(c1);
  const c2 = await store.createConversation({ title: '周报' });
  c2.messages = [{ id: 'm3', role: 'user', content: '写一份本周周报。', createdAt: Date.now() }];
  await store.saveConversation(c2);
  traj.recordEvent(c1.id, 'test_event', { detail: '部署流程测试' });
  const { executeTool } = await import('../server/tools/index.js');
  let r = await executeTool('session_search', { query: '部署流程' });
  assert.equal(r.ok, true, r.result);
  assert.match(r.result, /部署笔记/);
  assert.match(r.result, new RegExp(`${c1.id}#m1`));
  assert.ok(!r.result.includes('写一份本周周报'));
  r = await executeTool('session_trace', { conversationId: c1.id });
  assert.equal(r.ok, true, r.result);
  assert.match(r.result, /#\d+.*test_event/);
  r = await executeTool('session_trace', { conversationId: c1.id, event: 'test_event' });
  assert.match(r.result, /test_event/);
  r = await executeTool('session_search', { query: '不存在的关键词XYZ' });
  assert.equal(r.ok, true);
  assert.match(r.result, /没有找到/);
});
