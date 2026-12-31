// 自动记忆候选（v0.9.6）：从用户表述中抽取“以后/记住/偏好”类事实，先进入待确认候选，人工批准后才写入长期记忆
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { getWorkspaceRoot } from './workspace.js';
import { appendGlobalFact, findDuplicateGlobalFacts, readGlobalFacts } from './trajectory.js';
import { withFileLock } from './file-lock.js';

const TRIGGER = /(记住|记一下|以后都?|以后不要|从今以后|我喜欢|我不喜欢|我偏好|我的偏好|我习惯|请始终|默认用|默认不要|别再|下次)/;
const file = () => path.join(getWorkspaceRoot(), 'memory', 'candidates.json');
let chain = Promise.resolve();
async function load() { try { const raw = JSON.parse(await fs.readFile(file(), 'utf8')); return Array.isArray(raw?.candidates) ? raw.candidates : []; } catch { return []; } }
async function save(list) {
  chain = chain.then(async () => {
    try { const f = file(); await fs.mkdir(path.dirname(f), { recursive: true }); const tmp = `${f}.${process.pid}.${Date.now().toString(36)}.tmp`; await fs.writeFile(tmp, JSON.stringify({ version: 1, candidates: list }, null, 2), 'utf8'); await fs.rename(tmp, f); } catch { /* ignore */ }
  }).catch(() => {});
  await chain;
}
function norm(s) { return String(s || '').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, ''); }

/** 从一段用户文本抽候选（启发式，不调用模型；最多 3 条） */
export function extractCandidateFacts(text, { conversationId = '', messageId = '' } = {}) {
  const out = [];
  const src = String(text || '').replace(/\r/g, '');
  if (!src.trim()) return out;
  const pieces = src.split(/(?<=[。！!？?\n；;])/).map((s) => s.trim()).filter(Boolean);
  for (const p of pieces) {
    if (!TRIGGER.test(p)) continue;
    if (p.length < 6 || p.length > 300) continue;
    if (/[？?]\s*$/.test(p) && !/(吗|呢)\s*$/.test(p)) continue;
    // 去掉常见指令前缀，但保留事实主体
    let fact = p.replace(/^(请|麻烦)?(你)?(帮我)?(记住|记一下|记下)[：:，,\s]*/u, '').trim();
    if (fact.length < 4) fact = p;
    if (out.some((x) => norm(x.fact) === norm(fact))) continue;
    out.push({ fact: fact.slice(0, 300), raw: p.slice(0, 400), trigger: (p.match(TRIGGER) || [''])[0], conversationId, messageId });
    if (out.length >= 3) break;
  }
  return out;
}

export async function extractCandidatesFromUser({ conversationId = '', content = '', messageId = '' } = {}) {
  const facts = extractCandidateFacts(content, { conversationId, messageId });
  if (!facts.length) return { added: 0, candidates: [] };
  const existing = await readGlobalFacts({ limit: 5000 });
  const candidates = await load();
  const known = new Set([...existing.map((f) => norm(f.fact)), ...candidates.map((c) => norm(c.fact))]);
  const added = [];
  for (const f of facts) {
    const n = norm(f.fact);
    if (!n || known.has(n)) continue;
    const rec = {
      id: 'cand_' + crypto.randomBytes(5).toString('hex'),
      fact: f.fact, raw: f.raw, trigger: f.trigger,
      source: 'auto-extract', confidence: 0.6, scope: 'global', tags: [],
      conversationId: String(conversationId || ''), messageId: String(messageId || ''),
      provenance: { conversationId: String(conversationId || ''), messageId: String(messageId || ''), via: 'auto-extract' },
      status: 'pending', createdAt: Date.now(), updatedAt: Date.now(),
    };
    candidates.push(rec); known.add(n); added.push(rec);
  }
  if (added.length) await save(candidates);
  return { added: added.length, candidates: added };
}

export async function listCandidates({ status = 'pending', limit = 100 } = {}) {
  const list = await load();
  return list.filter((c) => !status || c.status === status).slice(-Math.max(1, Math.min(500, Number(limit) || 100))).reverse();
}

export async function approveCandidate(id, args = {}) {
  return withFileLock(file() + '.lock', () => approveCandidateUnlocked(id, args));
}
async function approveCandidateUnlocked(id, { fact: overrideFact = '', tags = [], confidence, scope } = {}) {
  const list = await load();
  const c = list.find((x) => x.id === String(id));
  if (!c) throw new Error('候选不存在：' + String(id));
  if (c.status !== 'pending') throw new Error('候选已处理：' + c.status);
  const rec = await appendGlobalFact(String(overrideFact || c.fact), {
    tags: Array.isArray(tags) && tags.length ? tags : c.tags,
    source: 'auto-extract-approved', confidence: confidence !== undefined ? confidence : c.confidence, scope: scope || c.scope || 'global',
    provenance: { ...(c.provenance || {}), approvedFrom: c.id },
  });
  if (!rec) throw new Error('写入长期记忆失败');
  c.status = 'approved'; c.approvedFactId = rec.id; c.updatedAt = Date.now();
  await save(list);
  return { candidate: c, fact: rec };
}

export async function rejectCandidate(id) {
  return withFileLock(file() + '.lock', async () => {
  const list = await load();
  const c = list.find((x) => x.id === String(id));
  if (!c) throw new Error('候选不存在：' + String(id));
  const was = c.status;
  c.status = 'rejected'; c.updatedAt = Date.now();
  await save(list);
  return { candidate: c, previousStatus: was };
  });
}

/** 记忆“做梦”：只输出整理建议，不自动修改；包含重复、过期、待确认候选统计 */
export async function dreamMemory({ threshold = 0.82 } = {}) {
  const dup = await findDuplicateGlobalFacts({ threshold });
  const all = await readGlobalFacts({ limit: 5000, includeExpired: true });
  const now = Date.now();
  const stale = all.filter((f) => f.expiresAt && Number(f.expiresAt) <= now).map((f) => ({ id: f.id, fact: String(f.fact).slice(0, 160), expiresAt: f.expiresAt }));
  const pending = await listCandidates({ status: 'pending', limit: 200 });
  const suggestions = [];
  for (const g of dup.groups) suggestions.push({ type: 'merge', ids: g.ids, reason: g.reason, similarity: g.similarity, facts: g.facts.map((f) => String(f.fact).slice(0, 160)), suggestion: '用 memory_merge 合并为新事实，旧记录保留为 superseded' });
  for (const s of stale) suggestions.push({ type: 'stale', id: s.id, fact: s.fact, expiresAt: s.expiresAt, suggestion: '已过期，可从活跃记忆移除（默认已不注入）' });
  return { scanned: all.length, duplicates: dup.groups.length, stale: stale.length, pendingCandidates: pending.length, suggestions, note: '只生成建议，不自动修改记忆；使用 memory_merge / memory_delete / 候选批准接口执行。' };
}
