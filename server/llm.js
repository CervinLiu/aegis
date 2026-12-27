// 模型客户端：支持 OpenAI 兼容协议与 Anthropic Claude 原生协议
// 统一返回 { content, toolCalls:[{id,name,arguments}], finishReason, usage }
import { loadConfig } from './config.js';

export class LlmError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = 'LlmError';
    this.status = status;
  }
}

function trimBase(baseUrl) {
  return String(baseUrl || '').trim().replace(/\/+$/, '');
}

export function completionUrl(protocol, baseUrl) {
  const base = trimBase(baseUrl);
  if (!base) {
    throw new LlmError('尚未配置 API 地址，请先在设置中选择服务商或填写接口地址');
  }
  if (protocol === 'anthropic') {
    if (/\/v1\/messages$/.test(base)) return base;
    if (/\/v1$/.test(base)) return `${base}/messages`;
    return `${base}/v1/messages`;
  }
  if (/\/chat\/completions$/.test(base)) return base;
  return `${base}/chat/completions`;
}

async function readErrorBody(resp) {
  let text = '';
  try {
    text = await resp.text();
  } catch {
    /* ignore */
  }
  let message = text;
  try {
    const json = JSON.parse(text);
    message = json?.error?.message || json?.message || json?.error?.msg || json?.error || text;
    if (typeof message === 'object') message = JSON.stringify(message);
  } catch {
    /* 原样使用文本 */
  }
  return String(message || '').replace(/\s+/g, ' ').trim().slice(0, 400) || `HTTP ${resp.status}`;
}

function friendlyStatus(status, detail) {
  const tips = {
    400: '（请求格式错误，可能是模型名或参数不被支持）',
    401: '（API Key 无效或已过期）',
    403: '（无权限，可能 Key 没有该模型权限）',
    404: '（接口路径或模型不存在，请检查 baseUrl 与模型名）',
    429: '（请求过于频繁或额度不足）',
    500: '（服务商内部错误）',
    503: '（服务暂时不可用）',
  };
  return `API 返回错误 ${status}${tips[status] || ''}：${detail}`;
}

function effortValue(cfg) {
  const effort = String(cfg.llm.effort || '').toLowerCase();
  if (!['low', 'medium', 'high'].includes(effort)) return null;
  // 不再用模型名正则拦截：所有 OpenAI 兼容端点都会尝试发送 reasoning_effort；
  // 若服务商不支持（400），streamChat/completeText 会自动去掉该参数重试一次。
  if (String(cfg.llm.protocol || 'openai') === 'anthropic') return null;
  return effort;
}

function openaiHeaders(cfg) {
  const headers = { 'Content-Type': 'application/json' };
  if (cfg.llm.apiKey) headers.Authorization = `Bearer ${cfg.llm.apiKey}`;
  return headers;
}

function anthropicHeaders(cfg) {
  const headers = { 'Content-Type': 'application/json', 'anthropic-version': '2023-06-01' };
  if (cfg.llm.apiKey) headers['x-api-key'] = cfg.llm.apiKey;
  return headers;
}

function isLocalEndpoint(baseUrl) {
  return /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/i.test(String(baseUrl || '').trim());
}

function validateConfig(cfg) {
  if (!cfg.llm.model) throw new LlmError('尚未配置模型名称，请先在设置中填写');
  if (!cfg.llm.baseUrl) throw new LlmError('尚未配置 API 地址，请先在设置中选择服务商或填写接口地址');
  // 本地模型端点（Ollama / LM Studio 等）通常不需要 API Key；云端服务仍必须配置 Key
  if (!cfg.llm.apiKey && !isLocalEndpoint(cfg.llm.baseUrl)) {
    throw new LlmError('尚未配置 API Key，请先在设置中填写');
  }
}

// ─────────────────────────────── OpenAI 兼容协议 ───────────────────────────────

async function openaiStream({ cfg, messages, tools, signal, onDelta }) {
  const url = completionUrl('openai', cfg.llm.baseUrl);
  const body = {
    model: cfg.llm.model,
    // 仅 Anthropic 协议需要回传的思考块（thinking_blocks）不发给 OpenAI 兼容端点，避免未知字段报错
    messages: messages.map((m) => {
      if (m && typeof m === 'object' && 'thinking_blocks' in m) {
        const { thinking_blocks, ...rest } = m;
        return rest;
      }
      return m;
    }),
    stream: true,
    temperature: Number(cfg.llm.temperature ?? 0.7),
    max_tokens: Number(cfg.llm.maxTokens ?? 4096),
  };
  const effort = effortValue(cfg);
  if (effort) body.reasoning_effort = effort;
  if (tools?.length) {
    body.tools = tools;
    body.tool_choice = 'auto';
  }

  let resp;
  try {
    resp = await fetch(url, {
      method: 'POST',
      headers: openaiHeaders(cfg),
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if (err?.name === 'AbortError') throw new LlmError('请求已取消');
    throw new LlmError(`无法连接模型 API：${err.message}。请检查接口地址、网络或代理。`);
  }
  if (!resp.ok) throw new LlmError(friendlyStatus(resp.status, await readErrorBody(resp)), resp.status);
  if (!resp.body) throw new LlmError('模型 API 未返回流式响应');

  const result = { content: '', toolCalls: [], finishReason: '', usage: null, reasoning: '' };
  const toolCallMap = new Map();
  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!line || line.startsWith(':') || !line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (!data || data === '[DONE]') continue;
      let json;
      try {
        json = JSON.parse(data);
      } catch {
        continue;
      }
      if (json.usage) result.usage = json.usage;
      if (json.error) throw new LlmError(json.error.message || '模型返回错误');
      const choice = json.choices?.[0];
      if (!choice) continue;
      if (choice.finish_reason) result.finishReason = choice.finish_reason;
      const delta = choice.delta || choice.message || {};
      if (typeof delta.reasoning_content === 'string' && delta.reasoning_content) result.reasoning += delta.reasoning_content;
      else if (typeof delta.reasoning === 'string' && delta.reasoning) result.reasoning += delta.reasoning;
      if (typeof delta.content === 'string' && delta.content) {
        result.content += delta.content;
        onDelta?.(delta.content);
      }
      for (const tc of delta.tool_calls || []) {
        const index = tc.index ?? 0;
        let entry = toolCallMap.get(index);
        if (!entry) {
          entry = { id: tc.id || `call_${index}_${Date.now()}`, name: '', arguments: '' };
          toolCallMap.set(index, entry);
          result.toolCalls[index] = entry;
        }
        if (tc.id) entry.id = tc.id;
        if (tc.function?.name) entry.name += tc.function.name;
        if (tc.function?.arguments) entry.arguments += tc.function.arguments;
      }
    }
  }
  result.toolCalls = result.toolCalls.filter(Boolean);
  return result;
}

// ─────────────────────────────── Anthropic 原生协议 ───────────────────────────────

function safeParseArgs(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

/** OpenAI 风格消息 → Anthropic messages + system */
export function toAnthropicMessages(messages) {
  const systemParts = [];
  const out = [];
  const pushContent = (role, blocks) => {
    if (!blocks.length) return;
    const last = out[out.length - 1];
    if (last && last.role === role && Array.isArray(last.content)) {
      last.content.push(...blocks);
    } else {
      out.push({ role, content: blocks });
    }
  };
  for (const msg of messages) {
    if (msg.role === 'system') {
      if (msg.content) systemParts.push(String(msg.content));
      continue;
    }
    if (msg.role === 'user') {
      pushContent('user', [{ type: 'text', text: String(msg.content ?? '') }]);
      continue;
    }
    if (msg.role === 'assistant') {
      const blocks = [];
      // Anthropic 扩展思考：工具循环/多轮中必须把带签名的 thinking 块原样回传
      if (Array.isArray(msg.thinking_blocks)) {
        for (const b of msg.thinking_blocks) {
          if (b && (b.type === 'thinking' || b.type === 'redacted_thinking')) blocks.push(b);
        }
      }
      if (msg.content) blocks.push({ type: 'text', text: String(msg.content) });
      for (const tc of msg.tool_calls || []) {
        blocks.push({
          type: 'tool_use',
          id: tc.id,
          name: tc.function?.name || tc.name,
          input: safeParseArgs(tc.function?.arguments ?? tc.arguments),
        });
      }
      pushContent('assistant', blocks.length ? blocks : [{ type: 'text', text: '' }]);
      continue;
    }
    if (msg.role === 'tool') {
      pushContent('user', [
        { type: 'tool_result', tool_use_id: msg.tool_call_id, content: String(msg.content ?? '') },
      ]);
    }
  }
  return { system: systemParts.join('\n\n'), messages: out };
}

function toAnthropicTools(tools) {
  return (tools || []).map((t) => ({
    name: t.function.name,
    description: t.function.description || '',
    input_schema: t.function.parameters || { type: 'object', properties: {} },
  }));
}

async function anthropicStream({ cfg, messages, tools, signal, onDelta }) {
  const url = completionUrl('anthropic', cfg.llm.baseUrl);
  const { system, messages: anthropicMessages } = toAnthropicMessages(messages);
  const effort = String(cfg.llm.effort || '').toLowerCase();
  const thinkingBudget = { low: 1024, medium: 4096, high: 8192 }[effort] || 0;
  const baseMaxTokens = Number(cfg.llm.maxTokens ?? 4096);
  const body = {
    model: cfg.llm.model,
    max_tokens: thinkingBudget ? Math.max(baseMaxTokens, thinkingBudget + 2048) : baseMaxTokens,
    temperature: thinkingBudget ? 1 : Number(cfg.llm.temperature ?? 0.7),
    messages: anthropicMessages,
    stream: true,
  };
  if (thinkingBudget) {
    // 思考强度 → Anthropic extended thinking（budget_tokens 必须 < max_tokens；不支持时 streamChat 会自动去掉重试）
    body.thinking = { type: 'enabled', budget_tokens: thinkingBudget };
  }
  if (system) body.system = system;
  if (tools?.length) body.tools = toAnthropicTools(tools);

  let resp;
  try {
    resp = await fetch(url, {
      method: 'POST',
      headers: anthropicHeaders(cfg),
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if (err?.name === 'AbortError') throw new LlmError('请求已取消');
    throw new LlmError(`无法连接 Claude API：${err.message}。请检查接口地址、网络或代理。`);
  }
  if (!resp.ok) throw new LlmError(friendlyStatus(resp.status, await readErrorBody(resp)), resp.status);
  if (!resp.body) throw new LlmError('Claude API 未返回流式响应');

  const result = { content: '', toolCalls: [], finishReason: '', usage: null, thinkingBlocks: [] };
  const blocks = new Map(); // index -> {type, id, name, text, json, signature, data}
  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let currentEvent = '';

  const handle = (event, data) => {
    let json;
    try {
      json = JSON.parse(data);
    } catch {
      return;
    }
    if (event === 'error' || json.type === 'error') {
      throw new LlmError(json.error?.message || 'Claude 返回错误');
    }
    if (json.type === 'message_start' && json.message?.usage) {
      result.usage = { ...(result.usage || {}), ...json.message.usage };
    }
    if (json.type === 'content_block_start') {
      const block = json.content_block || {};
      blocks.set(json.index, {
        type: block.type,
        id: block.id,
        name: block.name,
        text: block.text || '',
        json: '',
        signature: '',
        data: block.data || '',
      });
    }
    if (json.type === 'content_block_delta') {
      const entry = blocks.get(json.index);
      if (!entry) return;
      const delta = json.delta || {};
      if (delta.type === 'text_delta' && delta.text) {
        entry.text += delta.text;
        result.content += delta.text;
        onDelta?.(delta.text);
      } else if (delta.type === 'input_json_delta' && delta.partial_json) {
        entry.json += delta.partial_json;
      } else if (delta.type === 'thinking_delta' && delta.thinking) {
        entry.text += delta.thinking;
      } else if (delta.type === 'signature_delta' && delta.signature) {
        entry.signature += delta.signature;
      }
    }
    if (json.type === 'message_delta') {
      result.finishReason = json.delta?.stop_reason || result.finishReason;
      if (json.usage) result.usage = { ...(result.usage || {}), ...json.usage };
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 1);
      const trimmed = line.trim();
      if (!trimmed) {
        currentEvent = '';
        continue;
      }
      if (trimmed.startsWith('event:')) {
        currentEvent = trimmed.slice(6).trim();
        continue;
      }
      if (trimmed.startsWith('data:')) {
        const data = trimmed.slice(5).trim();
        if (data) handle(currentEvent, data);
      }
    }
  }

  for (const [, entry] of [...blocks.entries()].sort((a, b) => a[0] - b[0])) {
    if (entry.type === 'tool_use') {
      result.toolCalls.push({ id: entry.id, name: entry.name, arguments: entry.json || '{}' });
    } else if (entry.type === 'thinking') {
      result.thinkingBlocks.push({ type: 'thinking', thinking: entry.text, signature: entry.signature });
    } else if (entry.type === 'redacted_thinking') {
      result.thinkingBlocks.push({ type: 'redacted_thinking', data: entry.data });
    }
  }
  if (result.thinkingBlocks.length) result.reasoning = result.thinkingBlocks.map((b) => b.thinking || '').join('\n');
  return result;
}

// ─────────────────────────────── 对外接口 ───────────────────────────────

/**
 * 流式对话（自动按协议分发）。
 */
function isRetryableLlmError(err, userSignal) {
  if (userSignal?.aborted) return false;
  const msg = String(err?.message || err || '');
  if (/取消|abort/i.test(msg)) return false;
  const status = Number(err?.status) || 0;
  if (status === 429 || status >= 500) return true;
  if (status === 0 && /无法连接模型 API|fetch failed|ECONN|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket|超时/i.test(msg)) return true;
  return false;
}

function abortableSleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new LlmError('请求已取消'));
      return;
    }
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      cleanup();
      reject(new LlmError('请求已取消'));
    };
    const cleanup = () => signal?.removeEventListener('abort', onAbort);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/** 重试次数：首次 + 2 次重试（429/5xx/网络错误，指数退避） */
const LLM_MAX_ATTEMPTS = 3;

/**
 * 流式对话（自动按协议分发；429/5xx/网络错误在未产生输出前自动指数退避重试）
 */
export async function streamChat({ messages, tools, signal, onDelta, config }) {
  const cfg = config || loadConfig();
  validateConfig(cfg);
  let lastError = null;
  let runCfg = cfg;
  let effortDropped = false;
  const requestTimeoutMs = Math.max(100, Math.min(600000, Number(runCfg.llm?.requestTimeoutMs) || 300000));
  for (let attempt = 0; attempt < LLM_MAX_ATTEMPTS; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(new Error('请求超时')), requestTimeoutMs);
    const onOuterAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) controller.abort();
      else signal.addEventListener('abort', onOuterAbort, { once: true });
    }
    let progressed = false;
    const wrappedOnDelta = onDelta
      ? (text) => {
          progressed = true;
          onDelta(text);
        }
      : undefined;
    try {
      if (runCfg.llm.protocol === 'anthropic') {
        return await anthropicStream({ cfg: runCfg, messages, tools, signal: controller.signal, onDelta: wrappedOnDelta });
      }
      return await openaiStream({ cfg: runCfg, messages, tools, signal: controller.signal, onDelta: wrappedOnDelta });
    } catch (err) {
      let mapped = err;
      if (err?.name === 'AbortError') {
        mapped = new LlmError(signal?.aborted ? '请求已取消（取消信号已触发）' : `请求超时（${Math.round(requestTimeoutMs / 1000)} 秒）或已取消`);
      }
      lastError = mapped;
      // 服务商不支持 reasoning_effort 时：去掉该参数重试一次（优雅降级）
      if (!progressed && !effortDropped && Number(mapped?.status) === 400 && runCfg.llm.effort && /reasoning_effort|thinking|unsupported|not support|不支持|未知参数|invalid/i.test(String(mapped.message || ''))) {
        effortDropped = true;
        runCfg = { ...runCfg, llm: { ...runCfg.llm, effort: '' } };
        continue;
      }
      if (progressed || attempt >= LLM_MAX_ATTEMPTS - 1 || !isRetryableLlmError(mapped, signal)) {
        throw mapped;
      }
      try {
        await abortableSleep(400 * 2 ** attempt, signal);
      } catch (sleepErr) {
        throw sleepErr;
      }
    } finally {
      clearTimeout(timeout);
      if (signal) signal.removeEventListener('abort', onOuterAbort);
    }
  }
  throw lastError || new LlmError('模型请求失败');
}

/** 一次性补全（非流式），用于任务规划、摘要等 */
export async function completeText({ messages, maxTokens = 1200, temperature = 0.3, config, signal } = {}) {
  const cfg = config || loadConfig();
  validateConfig(cfg);
  let lastError = null;
  let runCfg = cfg;
  let effortDropped = false;
  for (let attempt = 0; attempt < LLM_MAX_ATTEMPTS; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 120000);
    const onOuterAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) controller.abort();
      else signal.addEventListener('abort', onOuterAbort, { once: true });
    }
    try {
      if (runCfg.llm.protocol === 'anthropic') {
        const { system, messages: anthMessages } = toAnthropicMessages(messages);
        const url = completionUrl('anthropic', runCfg.llm.baseUrl);
        const resp = await fetch(url, {
          method: 'POST',
          headers: anthropicHeaders(runCfg),
          body: JSON.stringify({ model: runCfg.llm.model, max_tokens: maxTokens, temperature, system, messages: anthMessages }),
          signal: controller.signal,
        });
        if (!resp.ok) throw new LlmError(friendlyStatus(resp.status, await readErrorBody(resp)), resp.status);
        const json = await resp.json();
        return (json.content || []).filter((block) => block.type === 'text').map((block) => block.text).join('');
      }
      const url = completionUrl('openai', runCfg.llm.baseUrl);
      const resp = await fetch(url, {
        method: 'POST',
        headers: openaiHeaders(runCfg),
        body: JSON.stringify({ model: runCfg.llm.model, messages, max_tokens: maxTokens, temperature, ...(effortValue(runCfg) ? { reasoning_effort: effortValue(runCfg) } : {}) }),
        signal: controller.signal,
      });
      if (!resp.ok) throw new LlmError(friendlyStatus(resp.status, await readErrorBody(resp)), resp.status);
      const json = await resp.json();
      return json?.choices?.[0]?.message?.content || '';
    } catch (err) {
      let mapped = err;
      if (err?.name === 'AbortError') mapped = new LlmError(signal?.aborted ? '规划请求已取消' : '规划请求超时或已取消');
      lastError = mapped;
      if (!effortDropped && Number(mapped?.status) === 400 && runCfg.llm.effort && /reasoning_effort|thinking|unsupported|not support|不支持|未知参数|invalid/i.test(String(mapped.message || ''))) {
        effortDropped = true;
        runCfg = { ...runCfg, llm: { ...runCfg.llm, effort: '' } };
        continue;
      }
      if (attempt >= LLM_MAX_ATTEMPTS - 1 || !isRetryableLlmError(mapped, signal)) throw mapped;
      try {
        await abortableSleep(400 * 2 ** attempt, signal);
      } catch (sleepErr) {
        throw sleepErr;
      }
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onOuterAbort);
    }
  }
  throw lastError || new LlmError('模型请求失败');
}

/** 测试 API 连通性（非流式，按协议分发） */
export async function testConnection({ baseUrl, apiKey, model, provider, protocol } = {}) {
  const cfg = loadConfig();
  const useProvider = provider || cfg.llm.provider;
  const useProtocol = protocol || cfg.llm.protocol || 'openai';
  const url = completionUrl(useProtocol, baseUrl || cfg.llm.baseUrl);
  const key = apiKey || cfg.llm.apiKey;
  const useModel = model || cfg.llm.model;
  if (!key) return { ok: false, message: '请填写 API Key' };
  if (!useModel) return { ok: false, message: '请填写模型名称' };
  if (!url) return { ok: false, message: '请填写接口地址' };

  const { safeFetch } = await import('./net-guard.js');
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    let resp;
    if (useProtocol === 'anthropic') {
      resp = (await safeFetch(url, {
        method: 'POST',
        timeoutMs: 30000,
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': key,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: useModel,
          max_tokens: 32,
          temperature: 0,
          messages: [{ role: 'user', content: '你好，请只回复“连接成功”四个字。' }],
        }),
        signal: controller.signal,
      })).resp;
    } else {
      resp = (await safeFetch(url, {
        method: 'POST',
        timeoutMs: 30000,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify({
          model: useModel,
          messages: [{ role: 'user', content: '你好，请只回复“连接成功”四个字。' }],
          stream: false,
          max_tokens: 16,
          temperature: 0,
        }),
        signal: controller.signal,
      })).resp;
    }
    if (!resp.ok) {
      return { ok: false, message: friendlyStatus(resp.status, await readErrorBody(resp)), latencyMs: Date.now() - started };
    }
    const json = await resp.json();
    const text =
      useProtocol === 'anthropic'
        ? (json.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('')
        : json?.choices?.[0]?.message?.content || '';
    return {
      ok: true,
      message: `连接成功${text ? `，模型回复：${String(text).slice(0, 40)}` : ''}`,
      latencyMs: Date.now() - started,
      provider: useProvider,
      protocol: useProtocol,
    };
  } catch (err) {
    const msg = err?.name === 'AbortError' ? '连接超时（30 秒）' : err.message;
    return { ok: false, message: `连接失败：${msg}`, latencyMs: Date.now() - started };
  } finally {
    clearTimeout(timer);
  }
}
