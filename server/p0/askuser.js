// P0 AskUser：智能体主动向用户提问并阻塞等待回答
import crypto from 'node:crypto';

const pending = new Map();
const TIMEOUT_MS = 10 * 60 * 1000;

export function requestQuestion({ conversationId, question, options = [], emit, signal, timeoutMs = TIMEOUT_MS }) {
  return new Promise((resolve) => {
    const id = 'ask_' + crypto.randomBytes(6).toString('hex');
    const entry = {
      id,
      conversationId,
      question: String(question || '需要你确认'),
      options: Array.isArray(options) ? options.slice(0, 10).map(String) : [],
      createdAt: Date.now(),
      resolve: (value) => {
        try { clearTimeout(entry.timer); } catch { /* ignore */ }
        pending.delete(id);
        resolve(value);
      },
      timer: null,
    };
    entry.timer = setTimeout(() => entry.resolve({ answer: '', timedOut: true }), Math.max(5000, Number(timeoutMs) || TIMEOUT_MS));
    pending.set(id, entry);
    if (signal) {
      if (signal.aborted) entry.resolve({ answer: '', aborted: true });
      else signal.addEventListener('abort', () => entry.resolve({ answer: '', aborted: true }), { once: true });
    }
    try {
      emit('ask_user', { id, conversationId, question: entry.question, options: entry.options, createdAt: entry.createdAt });
    } catch { /* ignore */ }
  });
}

export function resolveQuestion(id, answer) {
  const entry = pending.get(id);
  if (!entry) return { ok: false, message: '提问不存在或已超时' };
  entry.resolve({ answer: String(answer ?? '').slice(0, 4000) });
  return { ok: true, id };
}

export function listQuestions(conversationId = '') {
  const items = [];
  for (const entry of pending.values()) {
    if (conversationId && entry.conversationId !== conversationId) continue;
    items.push({ id: entry.id, conversationId: entry.conversationId, question: entry.question, options: entry.options, createdAt: entry.createdAt });
  }
  return items;
}
