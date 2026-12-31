// Phase 2 加固：真实子进程 kill -9 后，从 step checkpoint 续跑并完成（mock LLM）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { useIsolatedEnv } from './helpers.js';

const iso = useIsolatedEnv('wh-kill9-');
process.on('exit', () => iso.cleanup());

function startMockLlm(handler) {
  const requests = [];
  const server = http.createServer((req, res) => {
    let raw = ''; req.on('data', (c) => (raw += c));
    req.on('end', async () => {
      let body = {}; try { body = JSON.parse(raw || '{}'); } catch { /* ignore */ }
      requests.push(body);
      let out;
      try { out = await handler(body, requests.length, req, res); } catch { out = { content: 'fallback' }; }
      if (res.writableEnded || res.destroyed) return;
      try {
        res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
        if (out?.toolCalls) {
          res.write(`data: ${JSON.stringify({ choices: [{ delta: { tool_calls: out.toolCalls.map((c, i) => ({ index: i, id: c.id || `call_${i}`, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args || {}) } })) }, finish_reason: null }] })}\n\n`);
          res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] })}\n\n`);
        } else {
          res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: out?.content || '' }, finish_reason: null }] })}\n\n`);
          res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 2, completion_tokens: 2 } })}\n\n`);
        }
        res.end('data: [DONE]\n\n');
      } catch { /* client killed */ }
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => { server.unref(); resolve({ server, requests, baseUrl: `http://127.0.0.1:${server.address().port}/v1` }); }));
}

test('kill -9 后从 checkpoint 续跑：子进程在工具后被杀，父进程恢复完成且不重复用户消息', async () => {
  let releaseSecond;
  const secondGate = new Promise((resolve) => { releaseSecond = resolve; });
  const mock = await startMockLlm(async (body, n) => {
    const isResume = JSON.stringify(body.messages || []).includes('续跑任务');
    if (n === 1 && !isResume) return { toolCalls: [{ id: 'k1', name: 'write_text_file', args: { path: 'workspace/kill9.md', content: 'survived-kill9' } }] };
    if (!isResume) { await secondGate; return { content: 'should-not-arrive' }; }
    return { content: 'resumed-kill9-ok' };
  });
  const { saveConfig } = await import('../server/config.js');
  const store = await import('../server/store.js');
  const { runAgentTurn } = await import('../server/agent.js');
  const { readCheckpoint } = await import('../server/p0/checkpoint.js');
  await saveConfig({ llm: { provider: 'custom', protocol: 'openai', baseUrl: mock.baseUrl, apiKey: 'k', model: 'm' }, agent: { planMode: false, autoApprove: true } });
  const conv = await store.createConversation({ title: 'kill9-resume' });
  const script = path.join(os.tmpdir(), `aegis-kill9-${process.pid}-${Date.now()}.mjs`);
  const mod = (p) => JSON.stringify(path.join(process.cwd(), p));
  await fsp.writeFile(script, `import { getConversation } from ${mod('server/store.js')}; import { runAgentTurn } from ${mod('server/agent.js')}; const c = await getConversation(${JSON.stringify(conv.id)}); await runAgentTurn({ conversation: c, content: 'kill9-me', attachments: [], emit: () => {} }); console.log('CHILD_DONE');`, 'utf8');
  const child = spawn(process.execPath, [script], { env: { ...process.env, WH_DATA_DIR: iso.dataDir, WH_WORKSPACE_ROOT: iso.workspaceRoot }, stdio: ['ignore', 'pipe', 'pipe'] });
  let childOut = ''; let childErr = '';
  child.stdout.on('data', (d) => (childOut += d)); child.stderr.on('data', (d) => (childErr += d));
  const closed = new Promise((resolve) => child.once('close', resolve));
  try {
    // 等第一个工具结束后 checkpoint 落盘
    let cp = null;
    for (let i = 0; i < 80; i += 1) {
      cp = await readCheckpoint(conv.id).catch(() => null);
      if (cp && cp.lastTool === 'write_text_file') break;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(cp && cp.lastTool === 'write_text_file', `kill 前应看到 step checkpoint；requests=${mock.requests.length} childOut=${childOut.slice(0,300)} childErr=${childErr.slice(0,500)}`);
    child.kill('SIGKILL');
    await closed;
    releaseSecond();
    // 模拟进程重启：重新读取会话/检查点，用 resume 语义续跑
    const latest = await store.getConversation(conv.id);
    const message = await runAgentTurn({ conversation: latest, content: '', attachments: [], skipUserTurn: true, systemContext: '【续跑任务】\n请从中断处继续完成原始任务，不要重复已经完成的步骤。' });
    assert.match(String(message.content || ''), /resumed-kill9-ok/);
    const finalConv = await store.getConversation(conv.id);
    const userMsgs = (finalConv.messages || []).filter((m) => m.role === 'user').map((m) => String(m.content || ''));
    assert.equal(userMsgs.filter((x) => x === 'kill9-me').length, 1, '续跑不得重复追加用户消息');
    assert.ok(fs.existsSync(path.join(iso.dataDir, 'workspace', 'sessions', conv.id, 'kill9.md')) || fs.existsSync(path.join(iso.workspaceRoot, 'sessions', conv.id, 'kill9.md')), '会话工具产物应在 sessions/<id>/ 下');
  } finally {
    releaseSecond();
    try { child.kill('SIGKILL'); } catch { /* ignore */ }
    mock.server.closeAllConnections?.();
    mock.server.close();
    await fsp.rm(script, { force: true });
  }
});
