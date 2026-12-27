// 1.0 Kernel contract: ModelGateway（包装现有 llm.js，统一协议/重试/能力/成本入口）
import { streamChat, completeText } from '../llm.js';
import { loadConfig } from '../config.js';

export function capabilities(modelId = '') {
  let cfg = {};
  try { cfg = loadConfig(); } catch { /* ignore */ }
  const model = String(modelId || cfg.llm?.model || '');
  return {
    model, protocol: cfg.llm?.protocol || 'openai', provider: cfg.llm?.provider || 'deepseek',
    tools: true, images: /vision|gpt-4o|claude|gemini|qwen-vl|glm-4v/i.test(model), thinking: /reason|thinking|o[134]|deepseek-r1|claude/i.test(model),
    contextWindow: Number(cfg.llm?.contextWindow) || 128000, streaming: true,
  };
}

/** 真实流式：streamChat 回调 -> AsyncIterable<{type:'delta'|'done', ...}> */
export async function* stream(req = {}, signal) {
  const queue = [];
  let resolveWaiter = null;
  let done = false;
  let failure = null;
  const wake = () => { if (resolveWaiter) { const r = resolveWaiter; resolveWaiter = null; r(); } };
  const p = streamChat({
    messages: req.messages || [], tools: req.tools, signal,
    config: req.config,
    onDelta: (text) => { queue.push({ type: 'delta', text }); wake(); },
  }).then((result) => {
    queue.push({ type: 'done', result }); done = true; wake();
  }).catch((err) => { failure = err; done = true; wake(); });
  while (!done || queue.length) {
    if (!queue.length) await new Promise((resolve) => { resolveWaiter = resolve; });
    while (queue.length) yield queue.shift();
  }
  await p.catch(() => {});
  if (failure) throw failure;
}

export async function complete(req = {}) {
  return completeText({ messages: req.messages || [], maxTokens: req.maxTokens, temperature: req.temperature, config: req.config, signal: req.signal });
}

export function estimateCost(req = {}) {
  const chars = JSON.stringify(req.messages || '').length;
  const inputTokens = Math.ceil(chars / 4);
  const outputTokens = Number(req.maxTokens) || 1200;
  return { inputTokens, outputTokens, estimatedTokens: inputTokens + outputTokens, costUsd: null, note: 'pricing table optional; unknown price returns null' };
}
