// 1.0 Kernel contract: ContextEngine（包装 buildLlmMessages/记忆检索/摘要）
import { buildLlmMessages } from '../store.js';
import { readGlobalFacts } from '../p0/trajectory.js';
import { completeText } from '../llm.js';

export function estimateTokens(messages = []) {
  // 保守 token 估算：字符数 / 3.2（中英混合）；不调用 tokenizer，作为硬预算近似
  const text = JSON.stringify(messages || []);
  return Math.ceil(text.length / 3.2);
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
  return { messages, maxChars, maxTokens, estimatedTokens: estimateTokens(messages), trimmed, units: 'chars + estimated tokens', note: 'token budget is approximate (chars/3.2); system/current goal preserved' };
}

export async function compact(req = {}) {
  const text = String(req.transcript || req.text || '').slice(0, 120000);
  if (!text.trim()) return { summary: '', source: 'empty' };
  if (req.useModel === true) {
    const summary = await completeText({ messages: [{ role: 'user', content: `请压缩以下会话，保留最初任务、验收标准、未完成步骤与关键证据：\n${text}` }], maxTokens: Number(req.maxTokens) || 1200, signal: req.signal });
    return { summary: String(summary || ''), source: 'model' };
  }
  // 无模型时的确定性摘要：保留首尾与关键标签，不丢弃原始数据（原文另存由调用方负责）
  const head = text.slice(0, Math.floor(text.length / 2));
  const tail = text.slice(-Math.floor(text.length / 2));
  return { summary: `${head}\n…（压缩）…\n${tail}`, source: 'det-head-tail', note: 'configure useModel:true for semantic summary' };
}

export async function retrieve(query = '', scope = {}) {
  const facts = await readGlobalFacts({ limit: 200, scope: scope.projectId || null });
  const q = String(query || '').toLowerCase();
  return facts
    .filter((f) => !q || String(f.fact || '').toLowerCase().includes(q) || (f.tags || []).some((t) => String(t).toLowerCase().includes(q)))
    .slice(0, 30)
    .map((f) => ({ id: f.id, text: f.fact, source: f.source || 'unknown', confidence: f.confidence, ts: f.ts || f.createdAt || 0 }));
}
