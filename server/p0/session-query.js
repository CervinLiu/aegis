// 会话检索与事件追踪（v0.9.6）：跨会话搜索消息 + 轨迹事件 trace；只读
import fs from 'node:fs/promises';
import path from 'node:path';
import { listConversations, getConversation } from '../store.js';
import { CONVERSATIONS_DIR } from '../util.js';
import { readTrajectory, readAllTrajectory } from './trajectory.js';

function snip(text, q, radius = 90) {
  const src = String(text || '').replace(/\s+/g, ' ');
  const idx = src.toLowerCase().indexOf(String(q).toLowerCase());
  if (idx < 0) return src.slice(0, radius * 2);
  const start = Math.max(0, idx - radius);
  return (start > 0 ? '…' : '') + src.slice(start, idx + String(q).length + radius) + (idx + String(q).length + radius < src.length ? '…' : '');
}

/** 跨会话搜索消息（返回引用：conversationId/title/messageId/role/snippet） */
export async function searchSessions({ query = '', limit = 20 } = {}) {
  const q = String(query || '').trim();
  if (!q) throw new Error('query 不能为空');
  const max = Math.max(1, Math.min(100, Number(limit) || 20));
  const list = await listConversations();
  const sorted = [...list].sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0)).slice(0, 200);
  const hits = [];
  for (const meta of sorted) {
    let conv;
    try { conv = await getConversation(meta.id); } catch { continue; }
    for (const m of conv.messages || []) {
      const text = typeof m.content === 'string' ? m.content : JSON.stringify(m.content ?? '');
      if (!text.toLowerCase().includes(q.toLowerCase())) continue;
      hits.push({
        conversationId: conv.id, title: conv.title || '(无标题)', messageId: m.id || '', role: m.role || '', createdAt: m.createdAt || conv.createdAt || 0,
        snippet: snip(text, q), citation: `${conv.id}#${m.id || ''}`,
      });
      if (hits.length >= max * 3) break;
    }
    if (hits.length >= max * 3) break;
  }
  return { query: q, total: hits.length, hits: hits.slice(0, max) };
}

/** 读取某个会话的轨迹事件（含事件序号/类型/时间） */
export async function traceSession({ conversationId = '', event = '', limit = 200 } = {}) {
  const id = String(conversationId || '').trim();
  if (!id) throw new Error('conversationId 不能为空');
  let conv = null;
  try { conv = await getConversation(id); } catch { /* ignore */ }
  const events = await readTrajectory(id, { limit: Math.min(1000, Math.max(1, Number(limit) || 200)) });
  const filtered = events.map((e, i) => ({ seq: i + 1, ...e })).filter((e) => !event || e.event === String(event));
  return { conversationId: id, title: conv?.title || '', total: events.length, events: filtered };
}


function bigrams(text) { const t = String(text || '').toLowerCase().replace(/\s+/g, ''); const out = []; if (t.length === 1) out.push(t); for (let i = 0; i < t.length - 1; i += 1) out.push(t.slice(i, i + 2)); return [...new Set(out)]; }
function bigramScore(query, text) { const q = bigrams(query); if (!q.length) return 0; const t = new Set(bigrams(text)); let hit = 0; for (const g of q) if (t.has(g)) hit += 1; return hit / q.length; }
const VEC_DIM = 96;
function hashToken(t) { let h = 2166136261; for (let i = 0; i < t.length; i += 1) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); } return Math.abs(h) % VEC_DIM; }
function vectorize(text) { const v = new Float32Array(VEC_DIM); for (const g of bigrams(text)) v[hashToken(g)] += 1; let n = 0; for (const x of v) n += x * x; n = Math.sqrt(n) || 1; for (let i = 0; i < VEC_DIM; i += 1) v[i] /= n; return v; }
function vectorScore(query, text) { const a = vectorize(query); const b = vectorize(text); let d = 0; for (let i = 0; i < VEC_DIM; i += 1) d += a[i] * b[i]; return d; }
const EMB_DIM = 48;
// 本地学习型共现 embedding（PPMI + 随机投影）：从本会话事件语料学习 token 共现，不依赖外部模型
function embedTokens(text) {
  const out = [];
  for (const w of String(text || '').toLowerCase().match(/[a-z0-9_]{2,}/g) || []) out.push('w:' + w);
  for (const g of bigrams(String(text || '').toLowerCase())) out.push('g:' + g);
  return out;
}
function hashDim(t) { let h = 2166136261; for (let i = 0; i < t.length; i += 1) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); } const d = Math.abs(h) % EMB_DIM; return { d, sign: (h & 1) ? 1 : -1 }; }
let embCache = new Map();
function buildCooccurrenceEmbeddings(texts) {
  const docs = texts.map((t) => embedTokens(t).slice(0, 80));
  const freq = new Map(); for (const toks of docs) for (const t of toks) freq.set(t, (freq.get(t) || 0) + 1);
  const vocab = [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 1200).map(([t]) => t);
  const vset = new Set(vocab);
  const filt = docs.map((toks) => toks.filter((t) => vset.has(t)));
  const cooc = new Map(); let total = 0;
  for (const toks of filt) {
    for (let i = 0; i < toks.length; i += 1) for (let j = Math.max(0, i - 3); j < Math.min(toks.length, i + 4); j += 1) {
      if (i === j) continue; const a = toks[i]; const b = toks[j]; const key = a + '\u0000' + b; cooc.set(key, (cooc.get(key) || 0) + 1); total += 1;
    }
  }
  const row = new Map(); for (const [k, c] of cooc) { const a = k.split('\u0000')[0]; row.set(a, (row.get(a) || 0) + c); }
  const vecs = new Map(); const vidx = new Map(vocab.map((t, i) => [t, i])); const dim = vocab.length || 1;
  for (const t of vocab) {
    const v = new Float32Array(dim);
    for (const [k, c] of cooc) {
      const [a, b] = k.split('\u0000'); if (a !== t) continue;
      const pmi = Math.max(0, Math.log((c * total) / ((row.get(a) || 1) * (row.get(b) || 1)) || 1));
      if (!pmi) continue; const bi = vidx.get(b); if (bi !== undefined) v[bi] += pmi;
    }
    let n = 0; for (const x of v) n += x * x; n = Math.sqrt(n) || 1; for (let i = 0; i < dim; i += 1) v[i] /= n;
    vecs.set(t, v);
  }
  return { vecs, dim };
}
function embedText(text, index) {
  const v = new Float32Array(index.dim || 1); const toks = embedTokens(text).filter((t) => index.vecs.has(t)); if (!toks.length) return v;
  for (const t of toks) { const e = index.vecs.get(t); for (let i = 0; i < v.length; i += 1) v[i] += e[i]; }
  let n = 0; for (const x of v) n += x * x; n = Math.sqrt(n) || 1; for (let i = 0; i < v.length; i += 1) v[i] /= n; return v;
}
function embedCosine(a, b) { const len = Math.min(a.length, b.length); let d = 0; for (let i = 0; i < len; i += 1) d += a[i] * b[i]; return d; }
// 本地 Skip-gram + 负采样词向量（比 PPMI 更强的分布语义；不依赖外部模型）
let w2vCache = new Map();
function buildWord2Vec(texts, { dim = 32, epochs = 20, window = 2, neg = 3, vocabMax = 600 } = {}) {
  const docs = texts.map((t) => embedTokens(t).slice(0, 80));
  const freq = new Map(); for (const toks of docs) for (const t of toks) freq.set(t, (freq.get(t) || 0) + 1);
  const vocab = [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, vocabMax).map(([t]) => t);
  const idx = new Map(vocab.map((t, i) => [t, i])); const V = vocab.length; if (!V) return { dim, idx, vec: new Float32Array(0) };
  const vec = new Float32Array(V * dim); let seed = 1234567; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < vec.length; i += 1) vec[i] = (rnd() - 0.5) / dim;
  const sig = (x) => 1 / (1 + Math.exp(-Math.max(-20, Math.min(20, x))));
  for (let ep = 0; ep < epochs; ep += 1) {
    for (const toks of docs) {
      const ids = toks.map((t) => idx.get(t)).filter((x) => x !== undefined);
      for (let i = 0; i < ids.length; i += 1) {
        for (let j = Math.max(0, i - window); j <= Math.min(ids.length - 1, i + window); j += 1) {
          if (i === j) continue; const center = ids[i]; const ctx = ids[j]; const lr = 0.05 * (1 - ep / Math.max(1, epochs) * 0.5);
          for (let k = 0; k < neg + 1; k += 1) {
            const negId = k === 0 ? ctx : Math.floor(rnd() * V); const label = k === 0 ? 1 : 0;
            let dot = 0; for (let d = 0; d < dim; d += 1) dot += vec[center * dim + d] * vec[negId * dim + d];
            const g = (label - sig(dot)) * lr;
            for (let d = 0; d < dim; d += 1) { const a = vec[center * dim + d]; const b = vec[negId * dim + d]; vec[center * dim + d] = a + g * b; vec[negId * dim + d] = b + g * a; }
          }
        }
      }
    }
  }
  return { dim, idx, vec };
}
function w2vText(text, model) {
  const v = new Float32Array(model.dim); const toks = embedTokens(text).filter((t) => model.idx.has(t)); if (!toks.length) return v;
  for (const t of toks) { const i = model.idx.get(t); for (let d = 0; d < model.dim; d += 1) v[d] += model.vec[i * model.dim + d]; }
  let n = 0; for (const x of v) n += x * x; n = Math.sqrt(n) || 1; for (let d = 0; d < model.dim; d += 1) v[d] /= n; return v;
}


/** P1-01：事件级上下文检索——当前会话的 flow 事件（user/tool/thinking/approval/verification）与归档消息，带 seq/citation；mode=semantic 用本地 bigram 相似 */
export async function searchContextEvents({ conversationId = '', query = '', limit = 20, includeArchive = true, mode = 'lexical' } = {}) {
  const id = String(conversationId || '').trim();
  const q = String(query || '').trim();
  if (!id) throw new Error('conversationId 不能为空');
  if (!q) throw new Error('query 不能为空');
  const max = Math.max(1, Math.min(100, Number(limit) || 20));
  const vectorMode = mode === 'vector' || mode === 'hybrid';
  const embeddingMode = mode === 'embedding' || mode === 'semantic';
  const w2vMode = mode === 'word2vec';
  const providerMode = mode === 'provider';
  const semantic = vectorMode || embeddingMode || w2vMode || providerMode;
  const events = await readAllTrajectory(id, { limit: 200000 });
  const hits = [];
  let embIndex = null; let qVec = null; let w2vModel = null; let qVecP = null;
  if (w2vMode) {
    const key = 'w2v:' + id + ':' + events.length + ':' + (events[events.length - 1]?.seq || 0);
    w2vModel = w2vCache.get(key);
    if (!w2vModel) { w2vModel = buildWord2Vec(events.map((e) => [e.content, e.result, e.name, e.args ? JSON.stringify(e.args) : ''].filter(Boolean).join(' '))); w2vCache.set(key, w2vModel); if (w2vCache.size > 5) w2vCache.delete(w2vCache.keys().next().value); }
    qVec = w2vText(q, w2vModel);
  }
  if (embeddingMode || w2vMode) {
    const key = id + ':' + events.length + ':' + (events[events.length - 1]?.seq || 0);
    const pkey = 'ppmi:' + id + ':' + events.length + ':' + (events[events.length - 1]?.seq || 0); embIndex = embCache.get(pkey);
    if (!embIndex) { embIndex = buildCooccurrenceEmbeddings(events.map((e) => [e.content, e.result, e.name, e.args ? JSON.stringify(e.args) : ''].filter(Boolean).join(' '))); embCache.set(key, embIndex); if (embCache.size > 5) embCache.delete(embCache.keys().next().value); }
    qVecP = embedText(q, embIndex);
  }
  let providerVecs = null;
  if (providerMode) {
    const texts = events.map((e) => [e.content, e.result, e.name, e.args ? JSON.stringify(e.args) : ''].filter(Boolean).join(' '));
    const { providerEmbed } = await import('./embedding-provider.js');
    const vecs = await providerEmbed([...texts, q]);
    if (!vecs) return { conversationId: id, query: q, mode: 'provider', total: 0, hits: [], error: 'embedding provider 未配置' };
    providerVecs = { docs: vecs.slice(0, texts.length), q: vecs[vecs.length - 1] };
  }
  for (const e of events) {
    const text = JSON.stringify(e);
    const semanticText = [e.content, e.result, e.name, e.args ? JSON.stringify(e.args) : ''].filter(Boolean).join(' ') || text;
    const lex = text.toLowerCase().includes(q.toLowerCase());
    let score = lex ? 1 : 0;
    if (vectorMode) score = vectorScore(q, semanticText);
    else if (providerMode) { const pv = providerVecs?.docs[events.indexOf(e)]; if (pv) { let d=0; let an=0; let bn=0; const qv=providerVecs.q; for (let i=0;i<Math.min(qv.length,pv.length);i+=1){d+=qv[i]*pv[i];an+=qv[i]*qv[i];bn+=pv[i]*pv[i];} score = d/(Math.sqrt(an*bn)||1); } }
    else if (w2vMode) score = Math.max(embedCosine(qVec, w2vText(semanticText, w2vModel)), embedCosine(qVecP, embedText(semanticText, embIndex)));
    else if (embeddingMode) score = embedCosine(qVecP, embedText(semanticText, embIndex));
    if (!lex && score < ((embeddingMode || w2vMode) ? 0.01 : 0.08)) continue;
    hits.push({ source: 'event', conversationId: id, seq: e.seq, event: e.event || '', ts: e.ts || 0, segmentId: e.segmentId || '', score: Math.round(score * 100) / 100, snippet: snip(text, q, 110), citation: `${id}#event:${e.seq}` });
    if (hits.length >= max * 12) break;
  }
  if (includeArchive) {
    try {
      const raw = await fs.readFile(path.join(CONVERSATIONS_DIR, `${id}.archive.jsonl`), 'utf8');
      const lines = raw.split('\n').filter(Boolean);
      for (let i = 0; i < lines.length; i += 1) {
        let rec; try { rec = JSON.parse(lines[i]); } catch { continue; }
        const content = String(rec?.message?.content ?? '');
        const lex = content.toLowerCase().includes(q.toLowerCase());
        const score = semantic ? scoreFn(q, content) : (lex ? 1 : 0);
        if (!lex && score < 0.08) continue;
        hits.push({ source: 'archive', conversationId: id, seq: i + 1, event: rec.kind || 'archive', ts: rec.archivedAt || 0, segmentId: 'archive', score: Math.round(score * 100) / 100, snippet: snip(content, q, 110), citation: `${id}#archive:${i + 1}` });
        if (hits.length >= max * 3) break;
      }
    } catch { /* no archive */ }
  }
  if (semantic) hits.sort((a, b) => b.score - a.score || b.ts - a.ts);
  return { conversationId: id, query: q, mode: mode === 'provider' ? 'provider' : (mode === 'word2vec' ? 'word2vec' : (mode === 'embedding' ? 'embedding' : (mode === 'semantic' ? 'semantic' : (mode === 'vector' ? 'vector' : (semantic ? 'semantic' : 'lexical'))))), total: hits.length, hits: hits.slice(0, max) };
}
