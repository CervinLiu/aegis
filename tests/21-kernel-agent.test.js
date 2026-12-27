// Phase 2 内核实测（mock LLM）：并行工具、懒加载、重试、checkpoint 续跑、规则/hooks/斜杠命令、结构化压缩、本地模型无 Key
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { startTestServer, apiFetch, sleep } from './helpers.js';

function sseContent(content) {
  return {
    type: 'sse',
    chunks: [
      { choices: [{ delta: { content }, finish_reason: null }] },
      { choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } },
    ],
  };
}

function sseTools(calls) {
  return {
    type: 'sse',
    chunks: [
      {
        choices: [
          {
            delta: {
              tool_calls: calls.map((c, i) => ({
                index: i,
                id: c.id,
                type: 'function',
                function: { name: c.name, arguments: JSON.stringify(c.args || {}) },
              })),
            },
            finish_reason: null,
          },
        ],
      },
      { choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
    ],
  };
}

async function createMockLlm(handler) {
  const requests = [];
  const headersSeen = [];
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
      headersSeen.push(req.headers);
      let out;
      try {
        out = await handler(body, requests.length);
      } catch (err) {
        res.statusCode = 500;
        res.end(JSON.stringify({ error: { message: err.message } }));
        return;
      }
      if (!out) out = sseContent('ok');
      if (out.type === 'status') {
        res.statusCode = out.status;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(out.body || { error: { message: 'error' } }));
        return;
      }
      if (out.type === 'json') {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(out.body || {}));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache' });
      for (const chunk of out.chunks || []) res.write(`data: ${JSON.stringify(chunk)}\n\n`);
      res.write('data: [DONE]\n\n');
      res.end();
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  server.unref();
  return {
    server,
    requests,
    headersSeen,
    baseUrl: `http://127.0.0.1:${server.address().port}/v1`,
    close: () => server.close(),
  };
}

async function sendChat(s, conversationId, extra = {}) {
  const res = await fetch(`${s.url}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-WH-Token': s.token },
    body: JSON.stringify({ conversationId, ...extra }),
  });
  const text = await res.text();
  return { status: res.status, text };
}

async function configure(s, mock, agent = {}) {
  const cfg = await apiFetch(s, '/api/config', {
    method: 'POST',
    body: JSON.stringify({
      llm: { provider: 'custom', protocol: 'openai', baseUrl: mock.baseUrl, apiKey: 'mock-key', model: 'mock-model' },
      agent: { planMode: false, autoApprove: false, ...agent },
    }),
  });
  assert.equal(cfg.status, 200);
}

async function newConv(s, title = 'test') {
  const r = await apiFetch(s, '/api/conversations', { method: 'POST', body: JSON.stringify({ title }) });
  return r.data.conversation.id;
}

test('并行工具调用：同一轮两个只读 web_fetch 并发执行，结果按序回填', async (t) => {
  let active = 0;
  let maxActive = 0;
  const slow = http.createServer((req, res) => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    setTimeout(() => {
      active -= 1;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(`<html><head><title>t</title></head><body><article>content-${req.url.includes('a') ? 'A' : 'B'} 这是测试正文内容。</article></body></html>`);
    }, 500);
  });
  await new Promise((r) => slow.listen(0, '127.0.0.1', r));
  slow.unref();
  const slowBase = `http://127.0.0.1:${slow.address().port}`;
  const mock = await createMockLlm((body, n) => {
    if (n === 1) {
      return sseTools([
        { id: 'call_a', name: 'web_fetch', args: { url: `${slowBase}/a` } },
        { id: 'call_b', name: 'web_fetch', args: { url: `${slowBase}/b` } },
      ]);
    }
    return sseContent('并行抓取完成');
  });
  const s = await startTestServer({ WH_ALLOW_PRIVATE_FETCH: '1' });
  t.after(async () => {
    await s.stop();
    mock.close();
    slow.close();
  });
  await configure(s, mock);
  const convId = await newConv(s, 'parallel');
  const r = await sendChat(s, convId, { message: '请抓取两个网页' });
  assert.equal(r.status, 200);
  assert.match(r.text, /并行抓取完成/);
  assert.equal(mock.requests.length, 2);
  assert.equal(maxActive, 2, '两个 web_fetch 应在服务端并发执行');
  const second = mock.requests[1];
  const toolMsgs = (second.messages || []).filter((m) => m.role === 'tool');
  assert.equal(toolMsgs.length, 2);
  assert.ok(toolMsgs.some((m) => m.content.includes('content-A')));
  assert.ok(toolMsgs.some((m) => m.content.includes('content-B')));
});

test('工具懒加载（配置开启）：第一轮无 create_docx，request_tools 后下一轮出现', async (t) => {
  const mock = await createMockLlm((body, n) => {
    if (n === 1) return sseTools([{ id: 'call_rt', name: 'request_tools', args: { group: 'docs' } }]);
    return sseContent('工具已加载');
  });
  const s = await startTestServer();
  t.after(async () => {
    await s.stop();
    mock.close();
  });
  await configure(s, mock, { lazyTools: true });
  const convId = await newConv(s, 'lazy');
  const r = await sendChat(s, convId, { message: '帮我写一个文档' });
  assert.equal(r.status, 200);
  assert.match(r.text, /工具已加载/);
  const firstTools = (mock.requests[0].tools || []).map((x) => x.function.name);
  const secondTools = (mock.requests[1].tools || []).map((x) => x.function.name);
  assert.ok(firstTools.includes('request_tools'));
  assert.ok(firstTools.includes('read_file'));
  assert.ok(!firstTools.includes('create_docx'), '第一轮不应包含 docs 组工具');
  assert.ok(secondTools.includes('create_docx'), 'request_tools(docs) 后第二轮应包含 create_docx');
});

test('LLM 重试：首次 500 自动退避重试并成功', async (t) => {
  const mock = await createMockLlm((body, n) => {
    if (n === 1) return { type: 'status', status: 500, body: { error: { message: 'temporary upstream error' } } };
    return sseContent('重试成功');
  });
  const s = await startTestServer();
  t.after(async () => {
    await s.stop();
    mock.close();
  });
  await configure(s, mock);
  const convId = await newConv(s, 'retry');
  const r = await sendChat(s, convId, { message: '你好' });
  assert.equal(r.status, 200);
  assert.match(r.text, /重试成功/);
  assert.equal(mock.requests.length, 2);
});

test('checkpoint：达轮数上限落盘；resume 续跑成功后清除', async (t) => {
  let phase = 'loop';
  let loops = 0;
  const mock = await createMockLlm((body, n) => {
    if (phase === 'loop' && loops < 2) {
      loops += 1;
      return sseTools([{ id: `call_${loops}`, name: 'list_files', args: {} }]);
    }
    return sseContent(phase === 'loop' ? '循环结束' : '续跑完成');
  });
  const s = await startTestServer();
  t.after(async () => {
    await s.stop();
    mock.close();
  });
  await configure(s, mock, { maxToolRounds: 2 });
  const convId = await newConv(s, 'checkpoint');
  const r1 = await sendChat(s, convId, { message: '请处理文件' });
  assert.equal(r1.status, 200);
  assert.match(r1.text, /已达到工具调用轮数上限|轮数上限/);
  const cp = await apiFetch(s, `/api/conversations/${convId}/checkpoint`);
  assert.ok(cp.data.checkpoint, '应存在检查点');
  assert.equal(cp.data.checkpoint.status, 'max_rounds');
  assert.equal(cp.data.checkpoint.maxRounds, 2);
  const pending = await apiFetch(s, '/api/checkpoints/pending');
  assert.ok(pending.data.checkpoints.some((c) => c.conversationId === convId));

  phase = 'done';
  const r2 = await sendChat(s, convId, { resume: true });
  assert.equal(r2.status, 200);
  assert.match(r2.text, /续跑完成/);
  const cp2 = await apiFetch(s, `/api/conversations/${convId}/checkpoint`);
  assert.equal(cp2.data.checkpoint, null, '续跑完成后应清除检查点');
  const busy = await apiFetch(s, `/api/conversations/${convId}/busy`);
  assert.equal(busy.data.busy, false);
});

test('规则文件 + session_start hook 注入系统提示；斜杠命令展开为用户消息', async (t) => {
  const mock = await createMockLlm(() => sseContent('规则与命令完成'));
  const s = await startTestServer();
  t.after(async () => {
    await s.stop();
    mock.close();
  });
  await configure(s, mock);
  const ws = s.iso.workspaceRoot;
  fs.writeFileSync(path.join(ws, 'AGENTS.md'), '# 项目规则\n回答必须包含暗号：蓝鲸。\n', 'utf8');
  fs.mkdirSync(path.join(ws, 'commands'), { recursive: true });
  fs.writeFileSync(path.join(ws, 'commands', 'hello.md'), '请把这句话翻译成英文：$ARGUMENTS\n', 'utf8');
  const hookDir = path.join(ws, 'hooks');
  fs.mkdirSync(hookDir, { recursive: true });
  const hookScript = path.join(hookDir, 'start.js');
  fs.writeFileSync(hookScript, "process.stdin.resume();process.stdin.on('end',()=>console.log('HOOK_OUTPUT_OK'));process.stdin.on('data',()=>{});", 'utf8');
  fs.mkdirSync(path.join(ws, 'config'), { recursive: true });
  fs.writeFileSync(path.join(ws, 'config', 'hooks.json'), JSON.stringify({ hooks: { session_start: [{ command: process.execPath, args: [hookScript] }] } }), 'utf8');
  const trustRes = await apiFetch(s, '/api/workspace/trust', { method: 'POST', body: JSON.stringify({ trusted: true }) });
  assert.equal(trustRes.data.trusted, true);

  const convId = await newConv(s, 'rules');
  const r = await sendChat(s, convId, { message: '/hello 你好世界' });
  assert.equal(r.status, 200);
  assert.match(r.text, /规则与命令完成/);
  const sys = mock.requests[0].messages.find((m) => m.role === 'system').content;
  assert.match(sys, /蓝鲸/, '规则文件内容应注入系统提示');
  assert.match(sys, /HOOK_OUTPUT_OK/, 'session_start hook 输出应注入上下文');
  const userMsg = mock.requests[0].messages.find((m) => m.role === 'user' && String(m.content || '').includes('翻译'));
  assert.ok(userMsg, '斜杠命令应展开为用户消息');
  assert.match(String(userMsg.content), /你好世界/);
});

test('结构化上下文压缩：超过阈值触发，摘要写入四节结构', async (t) => {
  const mock = await createMockLlm((body, n) => {
    if (body.stream !== true) {
      return { type: 'json', body: { choices: [{ message: { content: '## 目标\n- 测试压缩\n## 已完成\n- 无\n## 关键结论\n- 无\n## 待办\n- 无' } }] } };
    }
    return sseContent('压缩完成');
  });
  const s = await startTestServer();
  t.after(async () => {
    await s.stop();
    mock.close();
  });
  await configure(s, mock, { contextCompressChars: 10, contextCompressTokens: 10 });
  const convId = await newConv(s, 'compress');
  const r = await sendChat(s, convId, { message: '请帮我总结一下这个内容并给出建议' });
  assert.equal(r.status, 200);
  const convFile = JSON.parse(fs.readFileSync(path.join(s.iso.dataDir, 'conversations', `${convId}.json`), 'utf8'));
  assert.match(String(convFile.summary || ''), /## 目标/);
  assert.match(String(convFile.summary || ''), /## 已完成/);
  assert.ok(convFile.summaryAt > 0);
  const compressReq = mock.requests.find((b) => b.stream !== true);
  assert.ok(compressReq, '应调用一次非流式摘要请求');
  assert.ok(String(compressReq.messages?.[0]?.content || '').includes('结构化 Markdown') || String(compressReq.messages?.[0]?.content || '').includes('## 目标'));
});

test('本地模型端点：127.0.0.1 + API Key 为空也能对话（不发送 Authorization）', async (t) => {
  const mock = await createMockLlm(() => sseContent('本地模型回答'));
  const s = await startTestServer();
  t.after(async () => {
    await s.stop();
    mock.close();
  });
  const cfg = await apiFetch(s, '/api/config', {
    method: 'POST',
    body: JSON.stringify({
      llm: { provider: 'ollama', protocol: 'openai', baseUrl: mock.baseUrl, model: 'qwen3' },
      agent: { planMode: false, autoApprove: false },
    }),
  });
  assert.equal(cfg.status, 200);
  const convId = await newConv(s, 'local');
  const r = await sendChat(s, convId, { message: '你好' });
  assert.equal(r.status, 200);
  assert.match(r.text, /本地模型回答/);
  assert.equal(mock.headersSeen[0].authorization, undefined, '空 Key 本地端点不应发送 Authorization');
});
