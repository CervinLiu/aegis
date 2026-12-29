// 1.0 Kernel contract: ContextEngine（包装 buildLlmMessages/记忆检索/摘要）
import { buildLlmMessages } from '../store.js';
import { readGlobalFacts } from '../p0/trajectory.js';
import { completeText } from '../llm.js';
import { countTokens } from 'gpt-tokenizer';

export function estimateTokens(messages = []) {
  // 使用 gpt-tokenizer（cl100k/o200k 词表近似）做真实 token 计数；序列化后计数，覆盖 role/name 开销
  try { return countTokens(JSON.stringify(messages || [])); } catch { return Math.ceil(JSON.stringify(messages || []).length / 3.2); }
}
export function build(req = {}) {
  const systemPrompt = String(req.systemPrompt || '');
  const conversation = req.conversation || { llm: req.messages || [] };
  const maxChars = Number(req.maxChars) || 100000;
  let messages = buildLlmMessages(systemPrompt, conversation, maxChars);
  const maxTokens = Number(req.maxTokens) || 0;
  let trimmed = 0;
  if (maxTokens > 0) {
    // 保留全部 system（system + 当前目标 + 验收标准）与最后一条消息；从较早的非 system 消息开始丢弃
    while (messages.length > 2 && estimateTokens(messages) > maxTokens) {
      const idx = messages.findIndex((m, i) => i > 0 && m.role !== 'system' && i < messages.length - 1);
      if (idx < 0) break;
      messages.splice(idx, 1); trimmed += 1;
    }
  }
  return { messages, maxChars, maxTokens, estimatedTokens: estimateTokens(messages), trimmed, units: 'chars + real tokenizer tokens', note: 'token budget uses gpt-tokenizer (cl100k-style); system/current goal preserved' };
}

export async function compact(req = {}) {
  const text = String(req.transcript || req.text || '').slice(0, 120000);
  if (!text.trim()) return { summary: '', source: 'empty' };
  if (req.useModel === true) {
    const summary = await completeText({ messages: [{ role: 'user', content: `请压缩以下会话，保留最初任务、验收标准、未完成步骤与关键证据：\n${text}` }], maxTokens: Number(req.maxTokens) || 1200, signal: req.signal });
    return { summary: String(summary || ''), source: 'model' };
  }
  // 无模型时的确定性摘要：优先抽取目标/验收/未完成/结论等关键行，再用首尾补足；按 token 预算截断
  const maxTokens = Math.max(100, Number(req.maxTokens) || 1200);
  const lines = text.split('\n').map((x) => x.trim()).filter(Boolean);
  const allImportant = lines.filter((x) => /目标|验收|未完成|风险|结论|todo|必须|不要|下一步/i.test(x));
  const important = [...new Set([...allImportant.slice(0, 8), ...allImportant.slice(-12)])].slice(-20);
  const head = text.slice(0, Math.floor(text.length / 3));
  const tail = text.slice(-Math.floor(text.length / 3));
  let summary = [important.join('\n'), head, '…（压缩）…', tail].filter(Boolean).join('\n');
  while (countTokens(summary) > maxTokens && summary.length > 200) {
    // 优先删中间普通段落；保底截断，不丢原始数据（原文另存由调用方负责）
    summary = summary.slice(0, Math.floor(summary.length * 0.8)) + '…';
  }
  return { summary, source: 'det-extractive', tokens: countTokens(summary), note: 'deterministic extractive summary; configure useModel:true for semantic summary' };
}

export async function retrieve(query = '', scope = {}) {
  const limit = Math.max(1, Math.min(1000, Number(scope.limit) || 200));
  const facts = await readGlobalFacts({ limit, scope: scope.projectId || null, includeAllScopes: scope.includeAllScopes === true });
  const q = String(query || '').toLowerCase();
  const minConfidence = Number.isFinite(Number(scope.minConfidence)) ? Number(scope.minConfidence) : 0;
  const maxResults = Math.max(1, Math.min(100, Number(scope.maxResults) || 30));
  return facts
    .filter((f) => Number(f.confidence ?? 0) >= minConfidence)
    .filter((f) => !q || String(f.fact || '').toLowerCase().includes(q) || (f.tags || []).some((t) => String(t).toLowerCase().includes(q)))
    .slice(-maxResults)
    .map((f) => ({ id: f.id, text: f.fact, source: f.source || 'unknown', confidence: f.confidence, ts: f.ts || f.createdAt || 0, scope: f.scope || 'global' }));
}
