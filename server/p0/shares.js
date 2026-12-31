// 只读分享链接（v0.9.6）：会话/文件/文本，随机 token、可选过期、可撤销；访问不需要本机令牌但需显式创建
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR, WORKSPACE_DIR } from '../util.js';
import { withFileLock } from './file-lock.js';

function file() { return path.join(DATA_DIR, 'shares.json'); }
async function load() { try { const raw = JSON.parse(await fs.readFile(file(), 'utf8')); return raw && typeof raw === 'object' ? raw : {}; } catch { return {}; } }
async function save(all) { await fs.mkdir(DATA_DIR, { recursive: true }); const tmp = `${file()}.${process.pid}.${Date.now().toString(36)}.tmp`; await fs.writeFile(tmp, JSON.stringify(all, null, 2), 'utf8'); try { await fs.chmod(tmp, 0o600); } catch { /* ignore */ } await fs.rename(tmp, file()); }

async function buildContextSnapshot(conversationId, opts = {}) {
  const store = await import('../store.js'); const traj = await import('./trajectory.js');
  const conv = await store.getConversation(String(conversationId));
  const redactText = (s) => { let t = String(s ?? ''); if (opts.redact === false) return t; return t.replace(/sk-[A-Za-z0-9_-]{6,}/g, '[REDACTED_KEY]').replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]').replace(/(api[_-]?key|password|secret|token)["'=:\s]+[A-Za-z0-9._-]{6,}/gi, '$1=[REDACTED]'); };
  const msgLimit = Math.max(1, Math.min(500, Number(opts.messageLimit) || 100)); const eventLimit = Math.max(0, Math.min(1000, Number(opts.eventLimit ?? 100)));
  const allMessages = (conv.messages || []).slice(-msgLimit).map((m) => ({ role: m.role, content: redactText(m.content), ts: m.ts || 0 }));
  let events = []; if (eventLimit > 0) { const all = await traj.readAllTrajectory(conv.id, { limit: 200000 }); events = all.slice(-eventLimit).map((e) => ({ seq: e.seq, event: e.event, content: redactText(e.content ?? e.result ?? JSON.stringify(e).slice(0, 1000)), ts: e.ts || 0 })); }
  return { version: 1, conversationId: conv.id, title: conv.title || '', summary: redactText(conv.summary || ''), goal: opts.includeGoal === false ? null : (conv.goal ? JSON.parse(redactText(JSON.stringify(conv.goal))) : null), verifier: opts.includeVerifier === false ? null : (conv.verifier || null), messages: allMessages, events, generatedAt: Date.now(), limits: { messageLimit: msgLimit, eventLimit } };
}

async function createShareUnlocked({ kind = 'conversation', conversationId = '', path: relPath = '', text = '', title = '', ttlMs = 0, contextOptions = {} } = {}) {
  const k = String(kind || 'conversation');
  if (!['conversation', 'file', 'text', 'context'].includes(k)) throw new Error('kind 仅支持 conversation/file/text/context');
  if (k === 'context' && !conversationId) throw new Error('context 需要 conversationId');
  if (k === 'conversation' && !conversationId) throw new Error('conversation 需要 conversationId');
  if (k === 'file' && !relPath) throw new Error('file 需要 path（workspace 内）');
  if (k === 'text' && !String(text || '').trim()) throw new Error('text 需要内容');
  if (k === 'file') {
    const abs = path.resolve(WORKSPACE_DIR, String(relPath));
    if (!abs.startsWith(path.resolve(WORKSPACE_DIR) + path.sep)) throw new Error('只能分享 workspace 内的文件');
    try { await fs.access(abs); } catch { throw new Error('文件不存在：' + relPath); }
  }
  const context = k === 'context' ? await buildContextSnapshot(conversationId, contextOptions) : null;
  const token = crypto.randomBytes(16).toString('hex');
  const rec = {
    token, kind: k, conversationId: k === 'conversation' ? String(conversationId) : '',
    path: k === 'file' ? String(relPath).replace(/\\/g, '/') : '', text: k === 'text' ? String(text).slice(0, 50000) : '',
    context, title: String(title || context?.title || '').slice(0, 200), createdAt: Date.now(),
    expiresAt: Number(ttlMs) > 0 ? Date.now() + Math.min(365 * 24 * 3600 * 1000, Number(ttlMs)) : 0,
  };
  const all = await load();
  all[token] = rec;
  await save(all);
  return { ok: true, token, url: `/s/${token}`, kind: k, expiresAt: rec.expiresAt, title: rec.title };
}
export async function createShare(args = {}) {
  return withFileLock(file() + '.lock', () => createShareUnlocked(args));
}
export async function getShare(token) {
  const all = await load();
  const rec = all[String(token || '')];
  if (!rec) return null;
  if (rec.expiresAt && rec.expiresAt <= Date.now()) return { ...rec, expired: true };
  return rec;
}
export async function listShares() {
  const all = await load();
  return Object.values(all).map((r) => ({ token: r.token, kind: r.kind, title: r.title, conversationId: r.conversationId, path: r.path, createdAt: r.createdAt, expiresAt: r.expiresAt, expired: Boolean(r.expiresAt && r.expiresAt <= Date.now()), url: `/s/${r.token}` })).sort((a, b) => b.createdAt - a.createdAt);
}
export async function removeShare(token) {
  return withFileLock(file() + '.lock', async () => {
  const all = await load();
  if (!all[String(token || '')]) return false;
  delete all[token];
  await save(all);
  return true;
  });
}
