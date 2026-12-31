// v0.9.19+ 统一 durable 运行时：Agent turn / 审批等待 / 子代理父子 / scheduler 投影 / 中断恢复
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { useIsolatedEnv, waitFor, sleep } from './helpers.js';

const iso = useIsolatedEnv('wh-durable-');
process.on('exit', () => iso.cleanup());
function findFile(name) {
  const roots = [path.join(iso.dataDir, 'workspace'), iso.workspaceRoot];
  const walk = (dir) => { let entries = []; try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return null; } for (const e of entries) { const abs = path.join(dir, e.name); if (e.isDirectory()) { const f = walk(abs); if (f) return f; } else if (e.name === name) return abs; } return null; };
  for (const r of roots) { const f = walk(r); if (f) return f; } return null;
}


function mockLlm(handler) {
  const srv = http.createServer((req, res) => {
    let raw = ''; req.on('data', (c) => (raw += c));
    req.on('end', () => {
      let body = {}; try { body = JSON.parse(raw || '{}'); } catch { /* ignore */ }
      const msgs = Array.isArray(body.messages) ? body.messages : [];
      const out = handler(msgs, body);
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      if (out.toolCalls) {
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { tool_calls: out.toolCalls.map((c, i) => ({ index: i, id: c.id || `call_${i}`, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args || {}) } })) }, finish_reason: null }] })}\n\n`);
        res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] })}\n\n`);
      } else {
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: out.content || '' }, finish_reason: null }] })}\n\n`);
        res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 5, completion_tokens: 3 } })}\n\n`);
      }
      res.end('data: [DONE]\n\n');
    });
  });
  return new Promise((resolve) => srv.listen(0, '127.0.0.1', () => { srv.unref(); resolve({ srv, baseUrl: `http://127.0.0.1:${srv.address().port}/v1` }); }));
}

test('durable runtime：普通 Agent turn 记录 completed + checkpoint + outputs', async () => {
  const llm = await mockLlm(() => ({ content: 'durable-ok' }));
  const { saveConfig } = await import('../server/config.js');
  await saveConfig({ llm: { provider: 'custom', protocol: 'openai', baseUrl: llm.baseUrl, apiKey: 'k', model: 'mock' }, agent: { planMode: false, autoApprove: false, autoMemoryCandidates: false } });
  const store = await import('../server/store.js');
  const { runAgentTurn } = await import('../server/agent.js');
  const dt = await import('../server/p0/durable-tasks.js');
  await dt.resetDurableTasksForTests();
  const conv = await store.createConversation({ title: 'durable-normal' });
  const msg = await runAgentTurn({ conversation: conv, content: '你好', attachments: [], emit: () => {} });
  assert.match(String(msg.content), /durable-ok/);
  const tasks = await dt.listTasks({ kind: 'agent_turn', conversationId: conv.id });
  assert.equal(tasks.length, 1, JSON.stringify(tasks));
  const t = tasks[0];
  assert.equal(t.status, 'completed');
  assert.equal(t.conversationId, conv.id);
  assert.ok(t.startedAt > 0 && t.finishedAt > 0);
  assert.match(t.outputs.preview, /durable-ok/);
  assert.ok(t.checkpoint.rounds >= 1);
  assert.equal(t.waitingOn, null);
  assert.equal(conv.lastDurableTaskId, t.id);
  assert.equal(conv.activeDurableTaskId, undefined);
  const summary = await dt.taskSummary();
  assert.ok(summary.total >= 1 && summary.byStatus.completed >= 1);
  llm.srv.close();
});

test('durable runtime：审批等待进入 waiting_approval，批准后运行并完成；恢复运行中断任务', async () => {
  const llm = await mockLlm((msgs) => {
    if (msgs.some((m) => m.role === 'tool')) return { content: 'approved-durable' };
    return { toolCalls: [{ id: 'call_ap', name: 'write_text_file', args: { path: 'workspace/durable-approved.txt', content: 'ok' } }] };
  });
  const { saveConfig } = await import('../server/config.js');
  await saveConfig({ llm: { provider: 'custom', protocol: 'openai', baseUrl: llm.baseUrl, apiKey: 'k', model: 'mock' }, agent: { planMode: false, autoApprove: false, autoMemoryCandidates: false } });
  const store = await import('../server/store.js');
  const { runAgentTurn } = await import('../server/agent.js');
  const dt = await import('../server/p0/durable-tasks.js');
  const approvals = await import('../server/p0/approvals.js');
  const conv = await store.createConversation({ title: 'durable-approval' });
  let approvalId = '';
  const turn = runAgentTurn({ conversation: conv, content: '写文件', attachments: [], emit: (event, data) => { if (event === 'approval_required') approvalId = data.id; } });
  await waitFor(async () => {
    const tasks = await dt.listTasks({ kind: 'agent_turn', conversationId: conv.id });
    return tasks.some((t) => t.status === 'waiting_approval');
  }, { timeout: 10000, interval: 80 });
  let tasks = await dt.listTasks({ kind: 'agent_turn', conversationId: conv.id });
  const waiting = tasks.find((t) => t.status === 'waiting_approval');
  assert.ok(waiting, JSON.stringify(tasks));
  assert.equal(waiting.waitingOn.type, 'approval');
  assert.equal(waiting.waitingOn.id, approvalId);
  assert.equal(findFile('durable-approved.txt'), null);
  assert.equal(approvals.resolveApproval(approvalId, { decision: 'allow' }, { conversationId: conv.id }).ok, true);
  await turn;
  tasks = await dt.listTasks({ kind: 'agent_turn', conversationId: conv.id });
  const done = tasks.find((t) => t.id === waiting.id);
  assert.equal(done.status, 'completed');
  assert.match(done.outputs.preview, /approved-durable/);
  const durableFile = findFile('durable-approved.txt'); assert.ok(durableFile, '批准后应写入会话 workspace'); assert.equal(fs.readFileSync(durableFile, 'utf8'), 'ok');
  // 恢复：手工遗留 running/waiting 任务，all 恢复为 interrupted
  const running = await dt.createTask({ kind: 'agent_turn', conversationId: 'c_stale', status: 'pending' });
  await dt.transitionTask(running.id, 'running', { startedAt: Date.now() });
  const waitingTask = await dt.createTask({ kind: 'approval_wait', status: 'pending' });
  await dt.transitionTask(waitingTask.id, 'running');
  await dt.transitionTask(waitingTask.id, 'waiting_approval', { waitingOn: { type: 'approval', id: 'ap_x', expiresAt: Date.now() + 60000 } });
  const rec = await dt.recoverInterruptedTasks({ all: true });
  assert.ok(rec.recovered >= 2);
  assert.equal((await dt.getTask(running.id)).status, 'interrupted');
  assert.equal((await dt.getTask(waitingTask.id)).status, 'interrupted');
  // 中断任务可恢复为 running
  await dt.transitionTask(running.id, 'running', { startedAt: Date.now() });
  assert.equal((await dt.getTask(running.id)).status, 'running');
  llm.srv.close();
});

test('durable runtime：子代理任务 kind=subagent_task 并带 parentId', async () => {
  const llm = await mockLlm(() => ({ content: 'child-done' }));
  const { saveConfig } = await import('../server/config.js');
  await saveConfig({ llm: { provider: 'custom', protocol: 'openai', baseUrl: llm.baseUrl, apiKey: 'k', model: 'mock' }, agent: { planMode: false, autoApprove: false, autoMemoryCandidates: false } });
  const store = await import('../server/store.js');
  const { runAgentTurn } = await import('../server/agent.js');
  const dt = await import('../server/p0/durable-tasks.js');
  const parent = await store.createConversation({ title: 'durable-parent' });
  parent.activeDurableTaskId = 'dt_parent_test';
  await store.saveConversation(parent);
  const child = await store.createConversation({ title: 'durable-child' });
  child.parentConversationId = parent.id;
  await store.saveConversation(child);
  await runAgentTurn({ conversation: child, content: '子任务', attachments: [], emit: () => {} });
  const tasks = await dt.listTasks({ kind: 'subagent_task', conversationId: child.id });
  assert.equal(tasks.length, 1, JSON.stringify(tasks));
  assert.equal(tasks[0].status, 'completed');
  assert.equal(tasks[0].parentId, 'dt_parent_test');
  llm.srv.close();
});

test('durable runtime：scheduler run 投影到统一任务表', async () => {
  const S = await import('../server/p0/scheduler/index.js');
  const k = S.schedulerKernel;
  await k.resetForTests();
  k.registry.registerJobType({ name: 'dt_echo', risk: 'L0', override: true, handler: async () => ({ ok: true, output: 'dt-echo-ok' }) });
  await k.init({});
  k.paused = false;
  const s = k.createSchedule({ title: 'durable-projection', trigger: { type: 'manual' }, job: { type: 'dt_echo', args: {} } });
  const run = await k.runNowAwait(s.id);
  assert.equal(run.status, 'success');
  const dt = await import('../server/p0/durable-tasks.js');
  const tasks = await dt.listTasks({ kind: 'scheduler_run', scheduleId: s.id });
  assert.ok(tasks.length >= 1, JSON.stringify(tasks));
  const t = tasks.find((x) => x.outputs?.schedulerTaskId === run.taskId || x.outputs?.runStatus === 'success') || tasks[0];
  assert.equal(t.status, 'completed', JSON.stringify(t));
  assert.equal(t.outputs.runStatus, 'success');
  assert.equal(t.inputs.runId, run.id);
  await sleep(10);
});
