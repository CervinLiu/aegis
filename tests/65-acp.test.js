// v0.9.7+ ACP v1 agent server：NDJSON stdio；initialize/session/new/prompt；工具审批→session/request_permission
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { useIsolatedEnv, waitFor } from './helpers.js';

const iso = useIsolatedEnv('wh-acp-');
process.on('exit', () => iso.cleanup());
function findFile(name) {
  const roots = [path.join(iso.dataDir, 'workspace'), iso.workspaceRoot];
  const walk = (dir) => { let entries = []; try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return null; } for (const e of entries) { const abs = path.join(dir, e.name); if (e.isDirectory()) { const f = walk(abs); if (f) return f; } else if (e.name === name) return abs; } return null; };
  for (const r of roots) { const f = walk(r); if (f) return f; } return null;
}

const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('ACP：initialize/session/new，流式消息，审批请求经 request_permission 后写文件', async (t) => {
  const llm = http.createServer((req, res) => {
    let raw = ''; req.on('data', (c) => (raw += c));
    req.on('end', () => {
      let body = {}; try { body = JSON.parse(raw || '{}'); } catch { /* ignore */ }
      const msgs = Array.isArray(body.messages) ? body.messages : [];
      const lastUser = [...msgs].reverse().find((m) => m.role === 'user');
      const userText = String(lastUser?.content || '');
      const hasTool = msgs.some((m) => m.role === 'tool');
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      if (hasTool) {
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'acp-approved' }, finish_reason: null }] })}\n\n`);
        res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 4 } })}\n\n`);
      } else if (userText.includes('写文件')) {
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_acp_w', type: 'function', function: { name: 'write_text_file', arguments: JSON.stringify({ path: 'workspace/acp-approved.txt', content: 'acp-file' }) } }] }, finish_reason: null }] })}\n\n`);
        res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] })}\n\n`);
      } else {
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'acp-hello' }, finish_reason: null }] })}\n\n`);
        res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 5, completion_tokens: 2 } })}\n\n`);
      }
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise((r) => llm.listen(0, '127.0.0.1', r));
  llm.unref();
  const { saveConfig } = await import('../server/config.js');
  await saveConfig({ llm: { provider: 'custom', protocol: 'openai', baseUrl: `http://127.0.0.1:${llm.address().port}/v1`, apiKey: 'k', model: 'mock' }, agent: { planMode: false, autoApprove: false, autoMemoryCandidates: false } });
  const child = spawn(process.execPath, [path.join(APP_DIR, 'acp-server.js')], { cwd: APP_DIR, env: { ...process.env, WH_DATA_DIR: iso.dataDir, WH_WORKSPACE_ROOT: iso.workspaceRoot }, stdio: ['pipe', 'pipe', 'pipe'] });
  t.after(() => { try { child.kill('SIGKILL'); } catch { /* ignore */ } llm.close(); });
  let stderr = '';
  child.stderr.on('data', (c) => { stderr += c.toString(); });
  const notifications = [];
  const clientRequests = [];
  const pending = new Map();
  let seq = 1;
  const rl = readline.createInterface({ input: child.stdout });
  rl.on('line', (line) => {
    let msg; try { msg = JSON.parse(line); } catch { return; }
    if (msg.id !== undefined && (msg.result !== undefined || msg.error !== undefined) && !msg.method) {
      const p = pending.get(String(msg.id)); if (p) { pending.delete(String(msg.id)); if (msg.error) p.reject(new Error(msg.error.message)); else p.resolve(msg.result); }
    } else if (msg.method === 'session/update') notifications.push(msg.params);
    else if (msg.method === 'session/request_permission') clientRequests.push(msg);
  });
  const request = (method, params) => new Promise((resolve, reject) => {
    const id = seq++;
    pending.set(String(id), { resolve, reject });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    setTimeout(() => { if (pending.has(String(id))) { pending.delete(String(id)); reject(new Error('timeout waiting ' + method + '; stderr=' + stderr.slice(-500))); } }, 20000).unref?.();
  });
  // initialize
  let r = await request('initialize', { protocolVersion: 1, clientCapabilities: {} });
  assert.equal(r.protocolVersion, 1);
  assert.equal(r.agentInfo.name, 'aegis');
  assert.equal(r.agentCapabilities.loadSession, false);
  // session/new
  r = await request('session/new', { cwd: iso.workspaceRoot, mcpServers: [] });
  assert.match(r.sessionId, /^sess_/);
  const sessionId = r.sessionId;
  // 普通消息
  r = await request('session/prompt', { sessionId, prompt: [{ type: 'text', text: '你好' }] });
  assert.equal(r.stopReason, 'end_turn');
  await waitFor(() => notifications.some((x) => x.update?.sessionUpdate === 'agent_message_chunk' && /acp-hello/.test(x.update?.content?.text || '')), { timeout: 5000 });
  assert.ok(notifications.every((x) => x.sessionId === sessionId));
  // 需要审批的工具调用
  const promptPromise = request('session/prompt', { sessionId, prompt: [{ type: 'text', text: '写文件' }] });
  await waitFor(() => clientRequests.length > 0, { timeout: 15000 });
  const perm = clientRequests[0];
  assert.equal(perm.method, 'session/request_permission');
  assert.equal(perm.params.sessionId, sessionId);
  assert.equal(perm.params.toolCall.kind, 'edit');
  assert.ok(perm.params.options.some((o) => o.optionId === 'allow'));
  assert.equal(findFile('acp-approved.txt'), null, '批准前不应写入');
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: perm.id, result: { outcome: { outcome: 'selected', optionId: 'allow' } } }) + '\n');
  r = await promptPromise;
  assert.equal(r.stopReason, 'end_turn');
  const acpFile = findFile('acp-approved.txt'); assert.ok(acpFile, '批准后应写入会话 workspace'); assert.equal(fs.readFileSync(acpFile, 'utf8'), 'acp-file');
  assert.ok(notifications.some((x) => x.update?.sessionUpdate === 'tool_call'));
  assert.ok(notifications.some((x) => x.update?.sessionUpdate === 'tool_call_update' && x.update?.status === 'completed'));
  assert.ok(notifications.some((x) => /acp-approved/.test(x.update?.content?.text || '')));
  child.stdin.end();
});
