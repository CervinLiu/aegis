// 真实模型合同测试（P0）：录制回放（recorded，仅协议证据）与可选真实调用（live，需用户明确触发）
// 明确区分 mode=recorded 与 mode=live；mock/录制通过 != 真实服务通过。
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../config.js';
import { LlmError, completeText, streamChat } from '../llm.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
let FIXTURES = null;
function fixtures() {
  if (!FIXTURES) FIXTURES = JSON.parse(fs.readFileSync(path.join(HERE, 'contract-fixtures.json'), 'utf8'));
  return FIXTURES;
}

function startMock(handler) {
  const requests = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      let body = {};
      try { body = JSON.parse(raw || '{}'); } catch { /* ignore */ }
      requests.push({ url: req.url, headers: req.headers, body });
      try { handler(req, res, body, requests.length); } catch { try { res.destroy(); } catch { /* ignore */ } }
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => { server.unref(); resolve({ server, requests, baseUrl: `http://127.0.0.1:${server.address().port}/v1` }); }));
}

function closeMock(mock) {
  try { mock.server.closeAllConnections?.(); } catch { /* ignore */ }
  mock.server.close();
}

function sendOpenAi(res, chunks) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
  for (const c of chunks) res.write(`data: ${JSON.stringify(c)}\n\n`);
  res.end('data: [DONE]\n\n');
}
function sendAnthropic(res, events) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
  for (const [event, data] of events) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  res.end();
}

function cfgFor(protocol, baseUrl, extra = {}) {
  return {
    llm: {
      provider: 'contract',
      protocol,
      baseUrl,
      apiKey: 'contract-key',
      model: protocol === 'anthropic' ? 'claude-contract' : 'gpt-contract',
      temperature: 0.2,
      maxTokens: 256,
      ...extra,
    },
  };
}

async function caseOpenAiNormal(F) {
  const mock = await startMock((req, res) => sendOpenAi(res, F.openai.normal.chunks));
  try {
    let delta = '';
    const r = await streamChat({ messages: [{ role: 'user', content: 'hi' }], onDelta: (t) => { delta += t; }, config: cfgFor('openai', mock.baseUrl) });
    if (!r.content.includes('合同测试：你好')) throw new Error(`content 不符：${r.content}`);
    if (delta !== r.content) throw new Error('onDelta 拼接与 content 不一致');
    if (!r.usage || r.usage.prompt_tokens !== 10 || r.usage.completion_tokens !== 5) throw new Error('usage 未正确解析');
    return 'content/stream/usage 通过';
  } finally { closeMock(mock); }
}

async function caseOpenAiReasoning(F) {
  const mock = await startMock((req, res) => sendOpenAi(res, F.openai.reasoning.chunks));
  try {
    const r = await streamChat({ messages: [{ role: 'user', content: 'hi' }], config: cfgFor('openai', mock.baseUrl, { effort: 'high' }) });
    if (!r.content.includes('答案：42')) throw new Error(`content 不符：${r.content}`);
    if (!r.reasoning.includes('先思考')) throw new Error('reasoning_content 未捕获');
    if (r.usage?.prompt_tokens !== 12) throw new Error('usage 不符');
    const sent = mock.requests[0].body;
    if (sent.reasoning_effort !== 'high') throw new Error('未发送 reasoning_effort');
    return 'reasoning_content / reasoning_effort / usage 通过';
  } finally { closeMock(mock); }
}

async function caseOpenAiToolCall(F) {
  const mock = await startMock((req, res) => sendOpenAi(res, F.openai.tool_call.chunks));
  try {
    const r = await streamChat({ messages: [{ role: 'user', content: 'call ping' }], tools: [{ type: 'function', function: { name: 'ping', description: 'ping', parameters: { type: 'object', properties: { x: { type: 'number' } } } } }], config: cfgFor('openai', mock.baseUrl) });
    if (r.toolCalls.length !== 1) throw new Error(`toolCalls 数量不符：${r.toolCalls.length}`);
    const tc = r.toolCalls[0];
    if (tc.name !== 'ping' || tc.arguments !== '{"x":1}') throw new Error(`tool call 解析不符：${JSON.stringify(tc)}`);
    if (r.finishReason !== 'tool_calls') throw new Error('finish_reason 不符');
    return 'tool_calls 分片拼接通过';
  } finally { closeMock(mock); }
}

async function caseOpenAiCacheUsage(F) {
  const mock = await startMock((req, res) => sendOpenAi(res, F.openai.cache_usage.chunks));
  try {
    const r = await streamChat({ messages: [{ role: 'user', content: 'hi' }], config: cfgFor('openai', mock.baseUrl) });
    if (r.usage?.prompt_tokens_details?.cached_tokens !== 6) throw new Error('缓存 token 字段未保留');
    return 'cached_tokens 解析通过';
  } finally { closeMock(mock); }
}

async function caseOpenAiRetry(F, kind) {
  const mock = await startMock((req, res, body, count) => {
    if (count === 1) {
      res.writeHead(kind === '429' ? 429 : 500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: kind === '429' ? 'rate limit' : 'server error' } }));
      return;
    }
    sendOpenAi(res, F.openai.normal.chunks);
  });
  try {
    const r = await streamChat({ messages: [{ role: 'user', content: 'hi' }], config: cfgFor('openai', mock.baseUrl) });
    if (!r.content.includes('合同测试：你好')) throw new Error('重试后未成功');
    if (mock.requests.length !== 2) throw new Error(`重试次数不符：${mock.requests.length}`);
    return `${kind === '429' ? '429 限流' : '500 服务错误'}后重试成功`;
  } finally { closeMock(mock); }
}

async function caseOpenAiError() {
  const mock = await startMock((req, res) => {
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { message: 'invalid api key' } }));
  });
  try {
    let err = null;
    try { await streamChat({ messages: [{ role: 'user', content: 'hi' }], config: cfgFor('openai', mock.baseUrl) }); } catch (e) { err = e; }
    if (!err) throw new Error('401 未抛错');
    if (!(err instanceof LlmError) || err.status !== 401) throw new Error(`错误类型/状态不符：${err?.name} ${err?.status}`);
    return '401 错误响应映射为 LlmError(401)';
  } finally { closeMock(mock); }
}

async function caseOpenAiTimeout(F) {
  const mock = await startMock((req, res) => { res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.write(': keep-alive\n\n'); });
  try {
    let err = null;
    const started = Date.now();
    try { await streamChat({ messages: [{ role: 'user', content: 'hi' }], config: cfgFor('openai', mock.baseUrl, { requestTimeoutMs: 150 }) }); } catch (e) { err = e; }
    if (!err) throw new Error('超时未抛错');
    if (!/超时|取消/.test(String(err.message))) throw new Error(`错误信息不符：${err.message}`);
    if (Date.now() - started > 5000) throw new Error('超时响应过慢');
    return '超时中止并返回可识别错误';
  } finally { closeMock(mock); }
}

async function caseOpenAiCancel(F) {
  const mock = await startMock((req, res) => { res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.write(': keep-alive\n\n'); });
  try {
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 80).unref?.();
    let err = null;
    try { await streamChat({ messages: [{ role: 'user', content: 'hi' }], signal: ac.signal, config: cfgFor('openai', mock.baseUrl) }); } catch (e) { err = e; }
    if (!err) throw new Error('取消未抛错');
    if (!/取消/.test(String(err.message))) throw new Error(`错误信息不符：${err.message}`);
    return '取消信号中止请求并返回可识别错误';
  } finally { closeMock(mock); }
}

async function caseAnthropicNormal(F) {
  const mock = await startMock((req, res) => sendAnthropic(res, F.anthropic.normal.events));
  try {
    const r = await streamChat({ messages: [{ role: 'user', content: 'hi' }], config: cfgFor('anthropic', mock.baseUrl) });
    if (!r.content.includes('Anthropic 合同测试')) throw new Error(`content 不符：${r.content}`);
    if (mock.requests[0].headers['anthropic-version'] !== '2023-06-01') throw new Error('缺少 anthropic-version 头');
    return 'Anthropic 普通回复/usage 通过';
  } finally { closeMock(mock); }
}

async function caseAnthropicThinking(F) {
  const mock = await startMock((req, res) => sendAnthropic(res, F.anthropic.thinking.events));
  try {
    const r = await streamChat({ messages: [{ role: 'user', content: 'hi' }], config: cfgFor('anthropic', mock.baseUrl, { effort: 'high' }) });
    if (!r.content.includes('思考后的回答')) throw new Error(`content 不符：${r.content}`);
    const tb = (r.thinkingBlocks || []).find((b) => b.type === 'thinking');
    if (!tb || tb.signature !== 'SIG-CONTRACT') throw new Error('thinking/signature 未解析');
    if (!r.reasoning.includes('思考步骤')) throw new Error('reasoning 未聚合');
    const sent = mock.requests[0].body;
    if (sent.thinking?.type !== 'enabled' || sent.thinking?.budget_tokens !== 8192) throw new Error('thinking 预算未发送');
    if (sent.temperature !== 1 || !(sent.max_tokens > 8192)) throw new Error('thinking 模式下 temperature/max_tokens 不符合要求');
    return 'extended thinking 预算/签名/解析通过';
  } finally { closeMock(mock); }
}

async function caseAnthropicEffortFallback(F) {
  const mock = await startMock((req, res, body, count) => {
    if (count === 1 && body.thinking) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'thinking is not supported for this model' } }));
      return;
    }
    sendAnthropic(res, F.anthropic.normal.events);
  });
  try {
    const r = await streamChat({ messages: [{ role: 'user', content: 'hi' }], config: cfgFor('anthropic', mock.baseUrl, { effort: 'low' }) });
    if (mock.requests.length !== 2) throw new Error(`应重试一次，实际请求 ${mock.requests.length} 次`);
    if (mock.requests[1].body.thinking) throw new Error('重试请求仍带 thinking');
    if (!r.content.includes('Anthropic 合同测试')) throw new Error('降级后未成功');
    return '不支持 thinking 时自动降级通过';
  } finally { closeMock(mock); }
}

async function runLiveSuite(cfg) {
  const llm = cfg.llm || {};
  const local = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/i.test(String(llm.baseUrl || ''));
  if (!llm.baseUrl || !llm.model || (!llm.apiKey && !local)) {
    return { mode: 'live', status: 'skipped', reason: '模型 API 未配置或缺少 API Key；live 合同测试需要用户真实配置', cases: [], passed: 0, failed: 0, skipped: 1, note: '未调用真实服务' };
  }
  const cases = [];
  const add = async (name, fn) => {
    const t0 = Date.now();
    try {
      const detail = await fn();
      cases.push({ name, status: 'passed', detail, durationMs: Date.now() - t0 });
    } catch (err) {
      cases.push({ name, status: 'failed', detail: String(err?.message || err).slice(0, 400), durationMs: Date.now() - t0 });
    }
  };
  await add('live_basic_reply', async () => {
    const text = await completeText({ messages: [{ role: 'user', content: '请只回复两个字：通过' }], maxTokens: 16, temperature: 0, config: cfg });
    if (!String(text || '').trim()) throw new Error('空回复');
    return `回复：${String(text).trim().slice(0, 40)}`;
  });
  await add('live_stream_usage', async () => {
    const r = await streamChat({ messages: [{ role: 'user', content: '只回复 OK' }], config: { ...cfg, llm: { ...llm, maxTokens: 24 } } });
    if (!String(r.content || '').trim()) throw new Error('空回复');
    return `usage=${r.usage ? JSON.stringify({ prompt: r.usage.prompt_tokens, completion: r.usage.completion_tokens }) : '未返回'}`;
  });
  await add('live_tool_schema', async () => {
    const tools = [{ type: 'function', function: { name: 'ping', description: '测试工具：返回 pong', parameters: { type: 'object', properties: { x: { type: 'number' } }, required: ['x'] } } }];
    const r = await streamChat({ messages: [{ role: 'user', content: '请调用 ping 工具，参数 x=1' }], tools, config: { ...cfg, llm: { ...llm, maxTokens: 64 } } });
    return `content=${String(r.content || '').length}字 toolCalls=${r.toolCalls.length}${r.toolCalls.length ? '（' + r.toolCalls.map((c) => c.name).join(',') + '）' : '（模型未选择调用工具）'}`;
  });
  if (['low', 'medium', 'high'].includes(String(llm.effort || '').toLowerCase())) {
    await add('live_reasoning', async () => {
      const r = await streamChat({ messages: [{ role: 'user', content: '1+1 等于几？只回答数字' }], config: { ...cfg, llm: { ...llm, maxTokens: 64 } } });
      if (!String(r.content || '').trim() && !r.reasoning) throw new Error('无回复');
      return `content=${String(r.content || '').trim().slice(0, 20)} reasoning=${String(r.reasoning || '').length}字`;
    });
  }
  return {
    mode: 'live',
    status: cases.some((c) => c.status === 'failed') ? 'failed' : 'passed',
    provider: llm.provider || 'custom',
    model: llm.model,
    cases,
    passed: cases.filter((c) => c.status === 'passed').length,
    failed: cases.filter((c) => c.status === 'failed').length,
    skipped: cases.filter((c) => c.status === 'skipped').length,
    at: Date.now(),
    note: 'live 使用当前配置调用真实模型服务；仅覆盖基本回复/流式/usage/工具 schema/可选 reasoning；限流、超时、取消、断网与错误映射由 recorded 模式覆盖，二者不得互相替代',
  };
}

async function runRecordedSuite() {
  const F = fixtures();
  const defs = [
    ['openai_normal', () => caseOpenAiNormal(F)],
    ['openai_reasoning', () => caseOpenAiReasoning(F)],
    ['openai_tool_call', () => caseOpenAiToolCall(F)],
    ['openai_cache_usage', () => caseOpenAiCacheUsage(F)],
    ['openai_retry_500', () => caseOpenAiRetry(F, '500')],
    ['openai_retry_429', () => caseOpenAiRetry(F, '429')],
    ['openai_error_401', () => caseOpenAiError()],
    ['openai_timeout', () => caseOpenAiTimeout(F)],
    ['openai_cancel', () => caseOpenAiCancel(F)],
    ['anthropic_normal', () => caseAnthropicNormal(F)],
    ['anthropic_thinking', () => caseAnthropicThinking(F)],
    ['anthropic_thinking_fallback', () => caseAnthropicEffortFallback(F)],
  ];
  const cases = [];
  for (const [name, fn] of defs) {
    const t0 = Date.now();
    try {
      const detail = await fn();
      cases.push({ name, status: 'passed', detail, durationMs: Date.now() - t0 });
    } catch (err) {
      cases.push({ name, status: 'failed', detail: String(err?.message || err).slice(0, 400), durationMs: Date.now() - t0 });
    }
  }
  const failed = cases.filter((c) => c.status === 'failed').length;
  return {
    mode: 'recorded',
    status: failed ? 'failed' : 'passed',
    provider: 'recorded-fixtures',
    cases,
    passed: cases.length - failed,
    failed,
    skipped: 0,
    at: Date.now(),
    note: 'recorded 模式使用录制的协议回放样本，只验证客户端协议解析/重试/错误/超时/取消，不代表真实 API 服务通过；真实服务验收必须运行 live 模式并提供记录',
  };
}

export async function runModelContract({ mode = 'recorded', config = null } = {}) {
  const m = String(mode || 'recorded').toLowerCase();
  if (m === 'live') return runLiveSuite(config || loadConfig());
  return runRecordedSuite();
}

export function contractSummary(result) {
  const lines = [`模型合同测试（${result.mode}）：${result.status}｜通过 ${result.passed}，失败 ${result.failed}，跳过 ${result.skipped || 0}`];
  for (const c of result.cases || []) lines.push(`- [${c.status}] ${c.name}：${c.detail}${c.durationMs ? `（${c.durationMs}ms）` : ''}`);
  if (result.note) lines.push(result.note);
  return lines.join('\n');
}
