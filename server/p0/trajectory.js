// P0 轨迹：每个对话的任务流程事件（memory/conversations/<id>/flow.jsonl）
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { getWorkspaceRoot, ensureSessionWorkspace } from './workspace.js';

function flowFile(sessionId) {
  ensureSessionWorkspace(sessionId);
  return path.join(getWorkspaceRoot(), 'memory', 'conversations', sessionId, 'flow.jsonl');
}


// ── 事件哈希链（1.0 审计最小合同 9.2）：prevHash + sha256(prevHash + body) ──
const chainCache = new Map(); // sessionId -> { seq, hash }
function chainSeed(sessionId, ff) {
  if (chainCache.has(sessionId)) return chainCache.get(sessionId);
  const st = { seq: 0, hash: 'sha256:' + '0'.repeat(64) };
  for (const file of [ff, ff + '.1']) {
    try {
      const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
      const last = lines.length ? JSON.parse(lines[lines.length - 1]) : null;
      if (last) { st.seq = Number(last.seq) || lines.length; st.hash = String(last.hash || st.hash); }
    } catch { /* ignore */ }
    if (st.seq) break;
  }
  chainCache.set(sessionId, st);
  return st;
}
function hashEventBody(prevHash, body) {
  return 'sha256:' + crypto.createHash('sha256').update(prevHash + '\n' + JSON.stringify(body)).digest('hex');
}

/** 追加一条事件（同步写，保证顺序与完整性） */
export function recordEvent(sessionId, event, data = {}) {
  if (!sessionId) return;
  try {
    const ff = flowFile(sessionId);
    try { if (fs.statSync(ff).size > 5 * 1024 * 1024) { fs.renameSync(ff, ff + '.1'); } } catch { /* ignore */ }
    const state = chainSeed(sessionId, ff);
    const seq = state.seq + 1;
    const prevHash = state.hash;
    const body = { seq, ts: Date.now(), event, ...data, prevHash };
    const hash = hashEventBody(prevHash, body);
    state.seq = seq; state.hash = hash;
    fs.appendFileSync(ff, `${JSON.stringify({ ...body, hash })}\n`, 'utf8');
  } catch {
    /* 轨迹失败不影响主流程 */
  }
}

/** 读取最近事件 */
export async function readTrajectory(sessionId, { limit = 200 } = {}) {
  try {
    const text = await fsp.readFile(flowFile(sessionId), 'utf8');
    const lines = text.split('\n').filter(Boolean);
    const slice = lines.slice(-Math.min(Math.max(limit, 1), 2000));
    const events = [];
    for (const line of slice) {
      try {
        events.push(JSON.parse(line));
      } catch {
        /* ignore */
      }
    }
    return events;
  } catch {
    return [];
  }
}


/** 增量事件分页（append-only flow.jsonl；cursor 为已读行号，下一 cursor 用于继续） */
export async function readTrajectoryPage(sessionId, { cursor = 0, limit = 500 } = {}) {
  try {
    const text = await fsp.readFile(flowFile(sessionId), 'utf8');
    const lines = text.split('\n').filter(Boolean);
    const start = Math.max(0, Math.min(lines.length, Number(cursor) || 0));
    const max = Math.max(1, Math.min(1000, Number(limit) || 500));
    const events = [];
    for (let i = start; i < Math.min(lines.length, start + max); i += 1) {
      try { events.push({ seq: i + 1, ...JSON.parse(lines[i]) }); } catch { /* ignore corrupt line */ }
    }
    return { events, nextCursor: start + (events.length ? events.length : 0), hasMore: start + events.length < lines.length };
  } catch {
    return { events: [], nextCursor: Math.max(0, Number(cursor) || 0), hasMore: false };
  }
}


/** 校验一个会话完整哈希链（返回第一个断点；ok 表示未被篡改） */
export async function verifyTrajectoryChain(sessionId) {
  try {
    const text = await fsp.readFile(flowFile(sessionId), 'utf8');
    const lines = text.split('\n').filter(Boolean);
    let prev = 'sha256:' + '0'.repeat(64);
    for (let i = 0; i < lines.length; i += 1) {
      const rec = JSON.parse(lines[i]);
      const { hash, ...body } = rec;
      const want = hashEventBody(prev, body);
      if (!hash || hash !== want || body.prevHash !== prev) return { ok: false, index: i, expected: want, actual: hash || '' };
      prev = hash;
    }
    return { ok: true, count: lines.length, head: prev };
  } catch { return { ok: false, error: 'read_failed' }; }
}

/** 写入对话摘要（上下文压缩时使用） */
export async function writeSummary(sessionId, markdown) {
  try {
    const dir = path.join(getWorkspaceRoot(), 'memory', 'conversations', sessionId);
    await fsp.mkdir(dir, { recursive: true });
    await fsp.writeFile(path.join(dir, 'summary.md'), String(markdown || ''), 'utf8');
    recordEvent(sessionId, 'summary_written', { chars: String(markdown || '').length });
  } catch {
    /* ignore */
  }
}

/** 读取摘要 */
export async function readSummary(sessionId) {
  try {
    return await fsp.readFile(path.join(getWorkspaceRoot(), 'memory', 'conversations', sessionId, 'summary.md'), 'utf8');
  } catch {
    return '';
  }
}

/** 长期事实/偏好（每条带稳定 id 与治理元数据：来源/可信度/作用域/过期/溯源） */
export async function appendGlobalFact(fact, meta = {}) {
  try {
    const dir = path.join(getWorkspaceRoot(), 'memory', 'global');
    await fsp.mkdir(dir, { recursive: true });
    const now = Date.now();
    let confidence = Number(meta.confidence);
    if (!Number.isFinite(confidence)) confidence = 0.8;
    confidence = Math.max(0, Math.min(1, confidence));
    let expiresAt = meta.expiresAt ?? null;
    if (typeof expiresAt === 'string') expiresAt = /^\d+$/.test(expiresAt.trim()) ? Number(expiresAt) : Date.parse(expiresAt);
    if (expiresAt !== null && !Number.isFinite(Number(expiresAt))) expiresAt = null;
    const record = {
      id: meta.id || 'mem_' + crypto.randomBytes(5).toString('hex'),
      ts: now,
      fact: String(fact ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 1000),
      tags: Array.isArray(meta.tags) ? meta.tags.map(String).filter(Boolean).slice(0, 12) : [],
      source: String(meta.source || 'agent').slice(0, 80),
      confidence,
      scope: String(meta.scope || 'global').slice(0, 80),
      expiresAt: expiresAt === null ? null : Number(expiresAt),
      provenance: meta.provenance && typeof meta.provenance === 'object' ? meta.provenance : {},
      ...(meta.supersededBy ? { supersededBy: String(meta.supersededBy), supersededAt: Number(meta.supersededAt) || now } : {}),
      updatedAt: now,
    };
    await fsp.appendFile(path.join(dir, 'facts.jsonl'), `${JSON.stringify(record)}\n`, 'utf8');
    return record;
  } catch {
    return null;
  }
}

/** 删除一条长期记忆（按 id；兼容没有 id 的旧数据：按 fact 精确匹配） */
export async function deleteGlobalFact({ id, fact } = {}) {
  try {
    const file = path.join(getWorkspaceRoot(), 'memory', 'global', 'facts.jsonl');
    const text = await fsp.readFile(file, 'utf8');
    const lines = text.split('\n').filter(Boolean);
    const kept = [];
    let removed = false;
    for (const line of lines) {
      let rec = null;
      try {
        rec = JSON.parse(line);
      } catch {
        /* keep */
      }
      const match = rec && ((id && rec.id === id) || (!id && fact && rec.fact === fact));
      if (match) {
        removed = true;
        continue;
      }
      kept.push(line);
    }
    if (removed) await fsp.writeFile(file, kept.join('\n') + (kept.length ? '\n' : ''), 'utf8');
    return removed;
  } catch {
    return false;
  }
}

export async function readGlobalFacts({ limit = 100, includeExpired = false, scope = null, includeAllScopes = false, includeSuperseded = false } = {}) {
  try {
    const text = await fsp.readFile(path.join(getWorkspaceRoot(), 'memory', 'global', 'facts.jsonl'), 'utf8');
    const now = Date.now();
    const facts = [];
    for (const line of text.split('\n').filter(Boolean)) {
      try {
        const f = JSON.parse(line);
        if (!includeExpired && f.expiresAt && Number(f.expiresAt) <= now) continue;
        if (!includeSuperseded && f.supersededBy) continue;
        if (scope && !includeAllScopes) {
          const sc = String(f.scope || 'global');
          if (sc !== 'global' && sc !== String(scope)) continue;
        }
        facts.push(f);
      } catch {
        /* ignore */
      }
    }
    return facts.slice(-limit);
  } catch {
    return [];
  }
}

/** 导出长期记忆（含治理元数据与来源，供备份/迁移/审计） */
export async function exportGlobalFacts() {
  const facts = await readGlobalFacts({ limit: 100000, includeExpired: true, includeAllScopes: true, includeSuperseded: true });
  return { version: 1, kind: 'aegis-memory', exportedAt: Date.now(), facts };
}

/** 导入长期记忆：按 id 去重；返回新增数量 */
export async function importGlobalFacts(payload) {
  const list = Array.isArray(payload) ? payload : Array.isArray(payload?.facts) ? payload.facts : null;
  if (!list) throw new Error('导入数据格式不正确：需要 { facts: [...] }');
  const existing = await readGlobalFacts({ limit: 100000, includeExpired: true, includeAllScopes: true });
  const existingIds = new Set(existing.map((f) => f.id).filter(Boolean));
  let added = 0;
  for (const item of list.slice(0, 2000)) {
    if (!item || typeof item !== 'object' || !String(item.fact || '').trim()) continue;
    if (item.id && existingIds.has(item.id)) continue;
    const rec = await appendGlobalFact(String(item.fact).slice(0, 1000), {
      id: item.id,
      tags: item.tags,
      source: item.source || 'import',
      confidence: item.confidence,
      scope: item.scope,
      expiresAt: item.expiresAt,
      provenance: item.provenance,
      supersededBy: item.supersededBy,
      supersededAt: item.supersededAt,
    });
    if (rec) { added += 1; existingIds.add(rec.id); }
  }
  return { added, total: existing.length + added };
}


function normalizeFactText(s) {
  return String(s || '').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
}
function bigramSet(s) {
  const set = new Set();
  const arr = [...s];
  if (arr.length < 2) { if (arr.length === 1) set.add(arr[0]); return set; }
  for (let i = 0; i < arr.length - 1; i += 1) set.add(arr[i] + arr[i + 1]);
  return set;
}
function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter += 1;
  return inter / (a.size + b.size - inter);
}
function levenshtein(a, b) {
  const s = [...a], t = [...b];
  if (!s.length) return t.length;
  if (!t.length) return s.length;
  const prev = Array.from({ length: t.length + 1 }, (_, j) => j);
  for (let i = 1; i <= s.length; i += 1) {
    let cur = prev[0];
    prev[0] = i;
    for (let j = 1; j <= t.length; j += 1) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, cur + (s[i - 1] === t[j - 1] ? 0 : 1));
      cur = tmp;
    }
  }
  return prev[t.length];
}
function similarityOf(a, b) {
  if (a === b) return 1;
  const maxLen = Math.max([...a].length, [...b].length);
  if (!maxLen) return 1;
  const lev = 1 - levenshtein(a, b) / maxLen;
  const jac = jaccard(bigramSet(a), bigramSet(b));
  return Math.max(lev, jac);
}

/** 查找重复/近似重复的长期记忆（只读，不修改）：完全相同与近似重复统一成分组 */
export async function findDuplicateGlobalFacts({ threshold = 0.82 } = {}) {
  const facts = await readGlobalFacts({ limit: 5000 });
  const th = Math.max(0.5, Math.min(1, Number(threshold) || 0.82));
  const list = facts.map((f, i) => ({ ...f, id: f.id || `idx_${i}`, __idx: i }));
  const norms = list.map((f) => normalizeFactText(f.fact));
  const grams = norms.map((n) => bigramSet(n));
  const parent = list.map((_, i) => i);
  const find = (i) => { let x = i; while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  const union = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent[rb] = ra; };
  let pairs = 0;
  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      if (pairs > 30000) break;
      pairs += 1;
      if (norms[i] && norms[i] === norms[j]) { union(i, j); continue; }
      if (!norms[i] || !norms[j]) continue;
      if (similarityOf(norms[i], norms[j]) >= th) union(i, j);
    }
  }
  const comps = new Map();
  for (let i = 0; i < list.length; i += 1) {
    const r = find(i);
    if (!comps.has(r)) comps.set(r, []);
    comps.get(r).push(i);
  }
  const groups = [];
  for (const [, idxs] of comps) {
    if (idxs.length < 2) continue;
    let allSame = true;
    let minSim = 1;
    for (let a = 0; a < idxs.length; a += 1) for (let b = a + 1; b < idxs.length; b += 1) {
      if (norms[idxs[a]] !== norms[idxs[b]]) allSame = false;
      if (norms[idxs[a]] !== norms[idxs[b]]) minSim = Math.min(minSim, similarityOf(norms[idxs[a]], norms[idxs[b]]));
    }
    const members = idxs.map((i) => list[i]);
    groups.push({
      reason: allSame ? 'exact' : 'similar',
      similarity: allSame ? 1 : Math.round(minSim * 100) / 100,
      ids: members.map((f) => f.id),
      facts: members.map((f) => ({ id: f.id, fact: f.fact, source: f.source, confidence: f.confidence, scope: f.scope })),
    });
  }
  groups.sort((a, b) => b.similarity - a.similarity || b.facts.length - a.facts.length);
  return { scanned: list.length, threshold: th, groups: groups.slice(0, 50) };
}

/** 合并多条长期记忆为一条新记录：旧记录保留并标记 supersededBy（可继续导出/审计，不再注入） */
export async function mergeGlobalFacts({ ids = [], fact = '', tags = [], confidence, scope, source = 'merge', provenance = {} } = {}) {
  const idList = [...new Set((Array.isArray(ids) ? ids : []).map(String).filter(Boolean))];
  if (idList.length < 2) throw new Error('合并至少需要 2 条记忆 id');
  const mergedText = String(fact || '').trim();
  if (mergedText.length < 2) throw new Error('合并后的 fact 不能为空');
  if (mergedText.length > 1000) throw new Error('合并后的 fact 过长（最多 1000 字）');
  const all = await readGlobalFacts({ limit: 100000, includeExpired: true, includeAllScopes: true, includeSuperseded: true });
  const targets = idList.map((id) => all.find((f) => f.id === id));
  if (targets.some((t) => !t)) throw new Error('部分记忆 id 不存在：' + idList.filter((id, i) => !targets[i]).join(', '));
  if (targets.some((t) => t.supersededBy)) throw new Error('包含已被合并/替代的记忆，请刷新后再合并');
  const mergedTags = [...new Set([...targets.flatMap((t) => Array.isArray(t.tags) ? t.tags : []), ...(Array.isArray(tags) ? tags.map(String) : [])])].slice(0, 12);
  const mergedConfidence = confidence !== undefined ? confidence : Math.max(...targets.map((t) => Number(t.confidence) || 0));
  const mergedScope = scope || targets[0].scope || 'global';
  const record = await appendGlobalFact(mergedText, {
    tags: mergedTags,
    source,
    confidence: mergedConfidence,
    scope: mergedScope,
    provenance: { ...(provenance && typeof provenance === 'object' ? provenance : {}), mergedFrom: idList, mergedAt: Date.now(), sources: targets.map((t) => ({ id: t.id, source: t.source, confidence: t.confidence, fact: String(t.fact).slice(0, 200) })) },
  });
  if (!record) throw new Error('写入合并记忆失败');
  const file = path.join(getWorkspaceRoot(), 'memory', 'global', 'facts.jsonl');
  const text = await fsp.readFile(file, 'utf8');
  const now = Date.now();
  const lines = text.split('\n').filter(Boolean).map((line) => {
    try {
      const rec = JSON.parse(line);
      if (idList.includes(rec.id)) return JSON.stringify({ ...rec, supersededBy: record.id, supersededAt: now, updatedAt: now });
    } catch { /* keep */ }
    return line;
  });
  await fsp.writeFile(file, lines.join('\n') + (lines.length ? '\n' : ''), 'utf8');
  return { ok: true, mergedInto: record.id, mergedIds: idList, fact: record.fact, tags: record.tags, confidence: record.confidence, scope: record.scope };
}
