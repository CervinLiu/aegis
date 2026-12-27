// 1.0 Kernel contract: ContextEngine（包装 buildLlmMessages/记忆检索/摘要）
import { buildLlmMessages } from '../store.js';
import { readGlobalFacts } from '../p0/trajectory.js';
import { completeText } from '../llm.js';

export function build(req = {}) {
  const systemPrompt = String(req.systemPrompt || '');
  const conversation = req.conversation || { llm: req.messages || [] };
  const maxChars = Number(req.maxChars) || 100000;
  const messages = buildLlmMessages(systemPrompt, conversation, maxChars);
  return { messages, maxChars, units: 'chars', note: 'budget currently char-based; token budget adapter pending' };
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
