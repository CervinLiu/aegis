// v0.9.7+ 后台子代理审批队列：agent_interactions / agent_respond
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { useIsolatedEnv, sleep } from './helpers.js';

const iso = useIsolatedEnv('wh-agentappr-');
process.on('exit', () => iso.cleanup());
function findFile(name) {
  const bases = [path.join(iso.dataDir, 'workspace'), iso.workspaceRoot];
  const walk = (dir) => { let entries = []; try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return null; } for (const e of entries) { const abs = path.join(dir, e.name); if (e.isDirectory()) { const f = walk(abs); if (f) return f; } else if (e.name === name) return abs; } return null; };
  for (const b of bases) { const f = walk(b); if (f) return f; } return null;
}

test('后台子代理审批：先进入待处理队列，批准后写入文件；拒绝时不执行', async () => {
  let mode = 'approve';
  const srv = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      let body = {};
      try { body = JSON.parse(raw || '{}'); } catch { /* ignore */ }
      const msgs = Array.isArray(body.messages) ? body.messages : [];
      const toolMsgs = msgs.filter((m) => m.role === 'tool');
      const lastUser = [...msgs].reverse().find((m) => m.role === 'user');
      const lastUserText = String(lastUser?.content || '');
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      if (toolMsgs.length) {
        const denied = /拒绝|拒绝|deny|denied|策略门禁/.test(String(toolMsgs[toolMsgs.length - 1].content || ''));
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: denied ? 'denied-done' : 'approved-done' }, finish_reason: null }] })}\n\n`);
        res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } })}\n\n`);
      } else {
        // 根据 mode 决定写哪个文件；ignore lastUserText for simplicity
        const filePath = mode === 'deny' ? 'workspace/agent-denied.txt' : 'workspace/agent-approved.txt';
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_w', type: 'function', function: { name: 'write_text_file', arguments: JSON.stringify({ path: filePath, content: 'written-by-agent' }) } }] }, finish_reason: null }] })}\n\n`);
        res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] })}\n\n`);
      }
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  srv.unref();
  const { saveConfig } = await import('../server/config.js');
  await saveConfig({ llm: { provider: 'custom', protocol: 'openai', baseUrl: `http://127.0.0.1:${srv.address().port}/v1`, apiKey: 'k', model: 'mock' }, agent: { planMode: false, autoApprove: false, autoMemoryCandidates: false } });
  const { executeTool } = await import('../server/tools/index.js');
  const store = await import('../server/store.js');
  const lead = await store.createConversation({ title: 'approval-lead' });
  const ctx = { conversationId: lead.id, conversation: lead, depth: 0 };
  let r = await executeTool('subagent_spawn', { prompt: '写文件', name: 'approval-worker', role: 'general' }, ctx);
  assert.equal(r.ok, true, r.result);
  // 等待审批请求进入队列
  let approval = null;
  for (let i = 0; i < 100 && !approval; i += 1) {
    await sleep(100);
    const q = await executeTool('agent_interactions', {}, ctx);
    approval = q.data.interactions.find((x) => x.kind === 'approval' && x.agentName === 'approval-worker');
  }
  assert.ok(approval, '应出现待审批交互（不再自动拒绝）');
  assert.equal(approval.tool, 'write_text_file');
  assert.match(approval.argsPreview, /agent-approved\.txt/);
  assert.equal(findFile('agent-approved.txt'), null, '批准前不应写入');
  r = await executeTool('agent_respond', { id: approval.id, decision: 'approve' }, { ...ctx, human: true });
  assert.equal(r.ok, true, r.result);
  r = await executeTool('wait_agent', { agent: 'approval-worker', timeoutMs: 20000 }, ctx);
  assert.equal(r.ok, true, r.result);
  assert.match(r.data.agent.lastResult, /approved-done/);
  const approvedFile = findFile('agent-approved.txt'); assert.ok(approvedFile, '批准后应在会话 workspace 写入'); assert.equal(fs.readFileSync(approvedFile, 'utf8'), 'written-by-agent');
  // 拒绝路径
  mode = 'deny';
  r = await executeTool('subagent_spawn', { prompt: '写拒绝文件', name: 'deny-worker', role: 'general' }, ctx);
  assert.equal(r.ok, true, r.result);
  let denial = null;
  for (let i = 0; i < 100 && !denial; i += 1) {
    await sleep(100);
    const q = await executeTool('agent_interactions', {}, ctx);
    denial = q.data.interactions.find((x) => x.kind === 'approval' && x.agentName === 'deny-worker');
  }
  assert.ok(denial);
  r = await executeTool('agent_respond', { id: denial.id, decision: 'deny' }, { ...ctx, human: true });
  assert.equal(r.ok, true, r.result);
  r = await executeTool('wait_agent', { agent: 'deny-worker', timeoutMs: 20000 }, ctx);
  assert.equal(r.ok, true, r.result);
  assert.match(r.data.agent.lastResult, /denied-done/);
  assert.equal(findFile('agent-denied.txt'), null, '拒绝后不应写入');
  // 再次处理同一 id 应失败
  r = await executeTool('agent_respond', { id: denial.id, decision: 'approve' }, { ...ctx, human: true });
  assert.equal(r.ok, false);
  srv.close();
});
