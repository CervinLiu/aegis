// v0.9.7+ 团队自动派发：pending 任务交给持久子代理并等待
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { useIsolatedEnv } from './helpers.js';

const iso = useIsolatedEnv('wh-teamdisp-');
process.on('exit', () => iso.cleanup());

test('team_dispatch：自动新建/复用子代理、发送任务、等待并返回任务板', async () => {
  const srv = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'worker-done' }, finish_reason: null }] })}\n\n`);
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
  const lead = await store.createConversation({ title: 'dispatch-lead' });
  const ctx = { conversationId: lead.id, conversation: lead, depth: 0 };
  let r = await executeTool('team_task_create', { title: '派发任务A', description: '让 worker 完成', assignee: 'worker-a' }, ctx);
  assert.equal(r.ok, true, r.result);
  const taskId = r.data.id;
  r = await executeTool('team_dispatch', { wait: true, timeoutMs: 15000, maxTasks: 3 }, ctx);
  assert.equal(r.ok, true, r.result);
  assert.equal(r.data.assigned.length, 1, JSON.stringify(r.data));
  assert.equal(r.data.assigned[0].taskId, taskId);
  assert.equal(r.data.assigned[0].agent, 'worker-a');
  assert.ok(r.data.waited.some((w) => w.agent === 'worker-a' && w.status === 'idle' && /worker-done/.test(w.lastResult)), JSON.stringify(r.data.waited));
  const task = r.data.board.find((t) => t.id === taskId);
  assert.equal(task.status, 'in_progress');
  assert.equal(task.assignee, 'worker-a');
  // 子代理已持久化并列入 agent 列表
  r = await executeTool('list_agents', { all: true }, ctx);
  assert.match(r.result, /worker-a/);
  // 无 pending 任务时再次派发为空
  r = await executeTool('team_dispatch', { wait: false }, ctx);
  assert.equal(r.ok, true, r.result);
  assert.equal(r.data.assigned.length, 0);
  srv.close();
});
