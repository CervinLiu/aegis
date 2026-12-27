// Phase 3 宣称补齐：真实 CLI 与插队（优先级队列）
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { startTestServer, apiFetch, sleep } from './helpers.js';

const APP_DIR = path.resolve(import.meta.dirname, '..');

function startMockLlm(handler) {
  const requests = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', async () => {
      let body = {};
      try {
        body = JSON.parse(raw || '{}');
      } catch {
        /* ignore */
      }
      requests.push(body);
      const out = await handler(body, requests.length);
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: out }, finish_reason: null }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1 } })}\n\n`);
      res.write('data: [DONE]\n\n');
      res.end();
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => { server.unref(); resolve({ server, requests, baseUrl: `http://127.0.0.1:${server.address().port}/v1` }); }));
}

function runCli(args, env = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(APP_DIR, 'cli.js'), ...args], { cwd: APP_DIR, env: { ...process.env, ...env } });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => (stdout += c));
    child.stderr.on('data', (c) => (stderr += c));
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

test('CLI：health / chat / memory add+list 可用', async (t) => {
  const mock = await startMockLlm(async () => 'CLI 回答完成');
  t.after(() => mock.server.close());
  const s = await startTestServer();
  t.after(() => s.stop());
  await apiFetch(s, '/api/config', {
    method: 'POST',
    body: JSON.stringify({
      llm: { provider: 'custom', protocol: 'openai', baseUrl: mock.baseUrl, apiKey: 'k', model: 'm' },
      agent: { planMode: false, autoApprove: false },
    }),
  });
  let r = await runCli(['health', '--url', s.url, '--token', s.token]);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /"ok": true/);
  assert.match(r.stdout, /aegis/);

  r = await runCli(['chat', '你好', '--url', s.url, '--token', s.token]);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /CLI 回答完成/);

  r = await runCli(['memory', 'add', 'CLI 写入的偏好', '--url', s.url, '--token', s.token]);
  assert.equal(r.code, 0, r.stderr);
  r = await runCli(['memory', 'list', '--url', s.url, '--token', s.token]);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /CLI 写入的偏好/);

  r = await runCli(['config', 'get', '--url', s.url, '--token', s.token]);
  assert.equal(r.code, 0, r.stderr);
  assert.ok(!r.stdout.includes('"apiKey"'), '配置输出不应含明文 apiKey');
});

test('插队：priority 消息排到普通排队消息之前执行', async (t) => {
  const mock = await startMockLlm(async (body) => {
    const users = (body.messages || []).filter((m) => m.role === 'user');
    const text = String(users[users.length - 1]?.content || '');
    const first = text.includes('第一问');
    await sleep(first ? 700 : 30);
    return '回复:' + text;
  });
  t.after(() => mock.server.close());
  const s = await startTestServer();
  t.after(() => s.stop());
  await apiFetch(s, '/api/config', {
    method: 'POST',
    body: JSON.stringify({
      llm: { provider: 'custom', protocol: 'openai', baseUrl: mock.baseUrl, apiKey: 'k', model: 'm' },
      agent: { planMode: false, autoApprove: false },
    }),
  });
  const convId = (await apiFetch(s, '/api/conversations', { method: 'POST', body: JSON.stringify({ title: 'queue' }) })).data.conversation.id;
  const p1 = fetch(`${s.url}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-WH-Token': s.token },
    body: JSON.stringify({ conversationId: convId, message: '第一问' }),
  }).then((r) => r.text());
  await sleep(120);
  const normal = await apiFetch(s, '/api/chat', { method: 'POST', body: JSON.stringify({ conversationId: convId, message: '普通排队' }) });
  assert.equal(normal.status, 202);
  const urgent = await apiFetch(s, '/api/chat', { method: 'POST', body: JSON.stringify({ conversationId: convId, message: '紧急插队', priority: true }) });
  assert.equal(urgent.status, 202);
  assert.equal(urgent.data.priority, true);
  assert.equal(urgent.data.position, 1);
  await p1;
  const deadline = Date.now() + 8000;
  let msgs = [];
  while (Date.now() < deadline) {
    const conv = await apiFetch(s, `/api/conversations/${convId}`);
    msgs = conv.data.messages || [];
    if (msgs.filter((m) => m.role === 'assistant' && String(m.content || '').trim()).length >= 3) break;
    await sleep(120);
  }
  const assistants = msgs.filter((m) => m.role === 'assistant').map((m) => String(m.content || ''));
  assert.equal(assistants.length, 3);
  assert.match(assistants[0], /回复:第一问/);
  assert.match(assistants[1], /回复:紧急插队/);
  assert.match(assistants[2], /回复:普通排队/);
});
