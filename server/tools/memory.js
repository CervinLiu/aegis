// 长期记忆工具：写入 / 检索 / 列出用户偏好与长期事实
import { appendGlobalFact, deleteGlobalFact, findDuplicateGlobalFacts, mergeGlobalFacts, readGlobalFacts } from '../p0/trajectory.js';
import { dreamMemory } from '../p0/memory-candidates.js';
import { HttpError } from '../util.js';

function formatFacts(facts) {
  if (!facts.length) return '（没有找到相关记忆）';
  return facts
    .map((f, i) => `${i + 1}. ${f.fact}${f.__semantic ? '（语义近似）' : ''}${Array.isArray(f.tags) && f.tags.length ? `（标签：${f.tags.join('、')}）` : ''}${f.source ? `〔来源:${f.source}｜置信:${f.confidence ?? '-'}｜范围:${f.scope || 'global'}${f.expiresAt ? `｜过期:${new Date(f.expiresAt).toLocaleString()}` : ''}〕` : ''}`)
    .join('\n');
}
function factGrams(str) {
  const s = [...String(str || '').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '')];
  const set = new Set();
  for (let i = 0; i < s.length - 1; i += 1) set.add(s[i] + s[i + 1]);
  if (!set.size && s.length) set.add(s[0]);
  return set;
}
function factSimilarity(a, b) {
  const ga = factGrams(a); const gb = factGrams(b);
  if (!ga.size || !gb.size) return 0;
  let inter = 0; for (const x of ga) if (gb.has(x)) inter += 1;
  const jac = inter / (ga.size + gb.size - inter);
  const sa = String(a).toLowerCase(); const sb = String(b).toLowerCase();
  if (sa.includes(sb) || sb.includes(sa)) return Math.max(jac, 0.8);
  // 中文短句里字符 unigram 交集更稳（避免词序/多字差异导致 bigram 过低）
  const ua = new Set([...sa.replace(/[\s\p{P}\p{S}]+/gu, '')]);
  const ub = new Set([...sb.replace(/[\s\p{P}\p{S}]+/gu, '')]);
  let ui = 0; for (const x of ua) if (ub.has(x)) ui += 1;
  const uni = ua.size && ub.size ? ui / (ua.size + ub.size - ui) : 0;
  return Math.max(jac, uni * 0.75);
}

export default [
  {
    name: 'memory_write',
    description: '把值得长期记住的信息写入长期记忆（用户偏好、常用路径、跨会话事实等）。只在用户明确表达偏好/要求记住，或发现会在未来对话中反复用到的事实时调用；不要记录一次性的任务细节。',
    parameters: {
      type: 'object',
      properties: {
        fact: { type: 'string', description: '一条独立、可脱离本次对话看懂的事实（写清楚是谁/什么）' },
        tags: { type: 'array', items: { type: 'string' }, description: '可选标签，如 ["偏好","路径"]' },
        confidence: { type: 'number', description: '可信度 0-1（默认 0.8）' },
        scope: { type: 'string', description: '作用域（默认 global；可填项目名）' },
        expiresAt: { type: ['number', 'string'], description: '可选过期时间（毫秒时间戳或 ISO）' },
        source: { type: 'string', description: '来源标识（默认 agent）' },
        provenance: { type: 'object', description: '可选溯源信息（会话/文件/事件 id）' },
      },
      required: ['fact'],
    },
    async execute(args = {}, context = {}) {
      const fact = String(args.fact || '').trim();
      if (fact.length < 2) throw new HttpError(400, 'fact 不能为空');
      if (fact.length > 1000) throw new HttpError(400, 'fact 过长（最多 1000 字）');
      const tags = Array.isArray(args.tags) ? args.tags.map(String).filter(Boolean).slice(0, 8) : [];
      const provenance = { ...(args.provenance && typeof args.provenance === 'object' ? args.provenance : {}) };
      if (context.conversation?.id && !provenance.conversationId) provenance.conversationId = context.conversation.id;
      const record = await appendGlobalFact(fact, {
        tags,
        source: String(args.source || 'agent'),
        confidence: args.confidence,
        scope: args.scope,
        expiresAt: args.expiresAt,
        provenance,
      });
      if (!record) return { ok: false, result: '写入长期记忆失败：无法写入 memory/global/facts.jsonl' };
      return { ok: true, result: `已写入长期记忆（${record.id}）：${fact}` };
    },
  },
  {
    name: 'memory_search',
    description: '检索长期记忆中的用户偏好与事实（按关键词匹配）。',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '检索关键词' },
        limit: { type: 'number', description: '最多返回条数，默认 10' },
      },
      required: ['query'],
    },
    async execute(args = {}) {
      const q = String(args.query || '').trim();
      if (!q) throw new HttpError(400, 'query 不能为空');
      const words = q.toLowerCase().split(/\s+/).filter(Boolean);
      const facts = await readGlobalFacts({ limit: 500 });
      const matched = facts.filter((f) => {
        const hay = `${f.fact || ''} ${(f.tags || []).join(' ')}`.toLowerCase();
        return words.some((w) => hay.includes(w));
      });
      const limit = Math.min(Math.max(Number(args.limit) || 10, 1), 30);
      const out = matched.slice(-limit).reverse();
      let semanticNote = '';
      if (out.length < limit) {
        // 无关键词/关键词不足时做本地字符 bigram 语义近似补充（不调用模型、不上传）
        const have = new Set(out.map((f) => f.id || f.fact));
        const sims = facts
          .filter((f) => !have.has(f.id || f.fact))
          .map((f) => ({ f, sim: factSimilarity(q, `${f.fact || ''} ${(f.tags || []).join(' ')}`) }))
          .filter((x) => x.sim >= 0.15)
          .sort((a, b) => b.sim - a.sim)
          .slice(0, limit - out.length);
        if (sims.length) {
          for (const x of sims) out.push({ ...x.f, __semantic: true });
          semanticNote = `（其中 ${sims.length} 条为本地语义近似匹配，置信度按相似度排序）`;
        }
      }
      return { ok: true, result: `找到 ${out.length} 条长期记忆${semanticNote}：\n${formatFacts(out)}`, data: { facts: out.map((f) => ({ id: f.id, fact: f.fact, semantic: Boolean(f.__semantic) })) } };
    },
  },
  {
    name: 'memory_dream',
    description: '记忆“做梦”整理（只读，不自动改）：扫描重复/近似重复、过期记忆与待确认候选，生成合并/清理建议；由 memory_merge / memory_delete / 候选批准接口执行。',
    parameters: { type: 'object', properties: { threshold: { type: 'number' } } },
    async execute(args = {}) {
      const r = await dreamMemory({ threshold: args.threshold });
      const lines = r.suggestions.length ? r.suggestions.slice(0, 30).map((s, i) => `${i + 1}. [${s.type}] ${s.type === 'merge' ? s.ids.join(', ') + '：' + s.facts.join(' ｜ ') : s.fact + '（' + s.id + '）'} → ${s.suggestion}`).join('\n') : '（没有建议）';
      return { ok: true, result: `记忆整理扫描 ${r.scanned} 条：重复组 ${r.duplicates}，过期 ${r.stale}，待确认候选 ${r.pendingCandidates}\n${lines}\n${r.note}`, data: r };
    },
  },
  {
    name: 'memory_dedupe',
    description: '检查长期记忆中的重复/近似重复项（只读）：规范化后完全相同或字符 bigram 相似度 ≥ threshold；返回分组与 id，供 memory_merge 合并。',
    parameters: { type: 'object', properties: { threshold: { type: 'number', description: '近似相似度阈值 0.5-1，默认 0.82' } } },
    async execute(args = {}) {
      const r = await findDuplicateGlobalFacts({ threshold: args.threshold });
      const lines = r.groups.length
        ? r.groups.map((g, i) => `${i + 1}. [${g.reason} ${g.similarity}] ${g.facts.map((f) => `${f.id}：${String(f.fact).slice(0, 50)}`).join(' ｜ ')}`).join('\n')
        : '未发现重复记忆';
      return { ok: true, result: `扫描 ${r.scanned} 条，发现 ${r.groups.length} 组重复/近似：\n${lines}`, data: r };
    },
  },
  {
    name: 'memory_merge',
    description: '把多条长期记忆合并为一条新记录（至少 2 个 id）：旧记录标记 supersededBy（保留在库中可导出/审计，但不再注入与检索）；可补充 fact 与 tags。',
    parameters: { type: 'object', properties: { ids: { type: 'array', items: { type: 'string' }, description: '要合并的记忆 id 列表（至少 2 个）' }, fact: { type: 'string', description: '合并后的新事实文本' }, tags: { type: 'array', items: { type: 'string' } }, confidence: { type: 'number' }, scope: { type: 'string' } }, required: ['ids', 'fact'] },
    async execute(args = {}, context = {}) {
      const r = await mergeGlobalFacts({ ids: args.ids, fact: args.fact, tags: args.tags, confidence: args.confidence, scope: args.scope, source: 'merge', provenance: { via: 'memory_merge', conversationId: context.conversation?.id || '' } });
      return { ok: true, result: `已合并 ${r.mergedIds.length} 条记忆（旧记录标记为 supersededBy=${r.mergedInto}，不再注入）：${r.fact}`, data: r };
    },
  },
  {
    name: 'memory_delete',
    description: '按 id 作废/删除一条长期记忆（治理：删除权）。',
    parameters: { type: 'object', properties: { id: { type: 'string', description: '记忆 id（memory_search/list 返回）' } }, required: ['id'] },
    async execute(args = {}) {
      const id = String(args.id || '').trim();
      if (!id) throw new HttpError(400, 'id 不能为空');
      const removed = await deleteGlobalFact({ id });
      return { ok: removed, result: removed ? `已删除记忆 ${id}` : '记忆不存在或删除失败' };
    },
  },
  {
    name: 'memory_list',
    description: '列出长期记忆中的全部（最近）用户偏好与事实。',
    parameters: {
      type: 'object',
      properties: { limit: { type: 'number', description: '最多返回条数，默认 30' } },
    },
    async execute(args = {}) {
      const limit = Math.min(Math.max(Number(args.limit) || 30, 1), 100);
      const facts = await readGlobalFacts({ limit });
      return { ok: true, result: `长期记忆（最近 ${facts.length} 条）：\n${formatFacts(facts)}` };
    },
  },
];
