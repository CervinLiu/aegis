// 持久子代理（v0.9.6）：可继续对话的后台 agent、后续消息、等待/中断/列表、模型覆盖与只读角色；持久化到 workspace/agents/agents.json
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { loadConfig } from '../config.js';
import { getWorkspaceRoot } from './workspace.js';
import { resolveApproval, listPendingApprovals } from './approvals.js';
import { resolveQuestion, listQuestions } from './askuser.js';
import { withFileLock } from './file-lock.js';

const MAX_DEPTH = 2;
const ROLE_PROMPTS = {
  general: '',
  explore: '你是只读探索子代理（explore）：只能读取/搜索/分析文件与代码，不修改任何文件、不执行代码或命令；返回关键位置、结构与结论。',
  review: '你是只读审查子代理（review）：只能读取文件与运行只读检查/检索；不修改文件。请给出问题清单、严重程度、位置与修改建议。',
  research: '你是只读研究子代理（research）：只能搜索、抓取网页、检索本地资料并汇总；不修改文件。结果要附来源标题与 URL 链接。',
  plan: '你是只读规划子代理（plan）：只读取必要信息，输出可执行计划、步骤与验收标准；不修改文件。',
};
const ROLES = ['general', 'explore', 'review', 'research', 'plan'];

function agentsFile() { return path.join(getWorkspaceRoot(), 'agents', 'agents.json'); }
let cache = null;
let loading = null;
let seq = 0;
const runtimes = new Map(); // agentId -> {controller, queue, waiter, promise}
let saveChain = Promise.resolve();
const interactions = new Map(); // approval/question id -> {kind, agentId, ...} waiting for user/lead

function cleanRecord(a) {
  return {
    id: a.id, name: a.name, role: a.role, conversationId: a.conversationId,
    parentConversationId: a.parentConversationId || '', parentAgentId: a.parentAgentId || '',
    depth: a.depth || 1, status: a.status || 'idle', model: a.model || '', apiId: a.apiId || '',
    createdAt: a.createdAt || 0, lastActiveAt: a.lastActiveAt || 0,
    lastResult: String(a.lastResult || '').slice(0, 8000), lastError: String(a.lastError || '').slice(0, 1000),
    turns: a.turns || 0, queued: Array.isArray(a.queued) ? a.queued : [],
    budget: { maxTurns: Math.max(0, Math.min(1000, Number(a.budget?.maxTurns) || 0)) },
    permissions: Array.isArray(a.permissions) ? a.permissions.slice(0, 20) : [],
  };
}

async function save() {
  if (!cache) return;
  const list = [...cache.values()].map(cleanRecord);
  const file = agentsFile();
  saveChain = saveChain.then(async () => {
    try {
      await withFileLock(file + '.lock', async () => {
      await fs.mkdir(path.dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.${Date.now().toString(36)}.tmp`;
      await fs.writeFile(tmp, JSON.stringify({ version: 1, agents: list }, null, 2), 'utf8');
      await fs.rename(tmp, file);
      });
    } catch { /* ignore */ }
  }).catch(() => {});
  await saveChain;
}

async function ensureLoaded() {
  if (cache) return cache;
  if (!loading) {
    loading = (async () => {
      let raw = null;
      let readErr = null;
      try { raw = JSON.parse(await fs.readFile(agentsFile(), 'utf8')); } catch (err) {
        if (err?.code !== 'ENOENT') {
          readErr = err;
          try { raw = JSON.parse(await fs.readFile(agentsFile() + '.bak', 'utf8')); readErr = null; } catch { /* keep */ }
        }
      }
      if (readErr) { cache = null; loading = null; throw new Error('agents.json 读取失败，拒绝清空覆盖：' + String(readErr?.message || readErr)); }
      const next = new Map();
      for (const a of Array.isArray(raw?.agents) ? raw.agents : []) {
        if (!a || !a.id) continue;
        const rec = cleanRecord(a);
        if (rec.status === 'running') { rec.status = 'interrupted'; rec.lastError = rec.lastError || '服务重启中断，可用 send_message 继续'; }
        next.set(rec.id, rec);
        const n = Number(String(rec.name || '').replace(/[^0-9]/g, ''));
        if (Number.isFinite(n)) seq = Math.max(seq, n);
      }
      cache = next;
    })();
  }
  await loading;
  return cache;
}

function publicAgent(a) {
  return cleanRecord(a);
}

function notifyRuntime(agent, status) {
  const rt = runtimes.get(agent.id);
  if (rt?.waiter) {
    const resolve = rt.waiter;
    rt.waiter = null;
    resolve(publicAgent(agent));
  }
}

async function runTurn(agent, prompt) {
  const store = await import('../store.js');
  const { runAgentTurn } = await import('../agent.js');
  const conv = await store.getConversation(agent.conversationId).catch(() => null);
  if (!conv) { agent.status = 'failed'; agent.lastError = '子代理会话不存在'; await save(); return; }
  if (agent.budget?.maxTurns && (agent.turns || 0) >= agent.budget.maxTurns) {
    agent.status = 'failed'; agent.lastError = `已达到子代理预算 maxTurns=${agent.budget.maxTurns}`;
    await save(); notifyRuntime(agent, agent.status); return;
  }
  const role = ROLES.includes(agent.role) ? agent.role : 'general';
  const readOnly = role !== 'general';
  const controller = new AbortController();
  const rt = runtimes.get(agent.id) || {};
  rt.controller = controller;
  runtimes.set(agent.id, rt);
  agent.status = 'running';
  agent.lastActiveAt = Date.now();
  agent.lastError = '';
  await save();
  let result = '';
  let err = '';
  try {
    const emit = (event, data) => {
      // 后台子代理的审批/提问进入待处理队列：lead/用户可用 agent_interactions + agent_respond（或 API）批准/拒绝/回答
      if (event === 'approval_required' && data?.id) {
        interactions.set(data.id, { id: data.id, kind: 'approval', agentId: agent.id, agentName: agent.name, conversationId: agent.conversationId, tool: data.tool, risk: data.risk || '', argsPreview: JSON.stringify(data.args || {}).slice(0, 400), createdAt: Date.now(), expiresAt: Date.now() + 10 * 60 * 1000 });
      } else if (event === 'ask_user' && data?.id) {
        interactions.set(data.id, { id: data.id, kind: 'question', agentId: agent.id, agentName: agent.name, conversationId: agent.conversationId, question: data.question || '', options: Array.isArray(data.options) ? data.options.slice(0, 10) : [], createdAt: Date.now(), expiresAt: Date.now() + 10 * 60 * 1000 });
      }
    };
    const message = await runAgentTurn({
      conversation: conv,
      content: String(prompt || ''),
      attachments: [],
      emit,
      signal: controller.signal,
      role: 'subagent',
      readOnly,
      systemContext: `你是持久子代理「${agent.name}」（${agent.id}，第 ${agent.depth} 层，角色 ${role}）。独立完成后给出简洁结果；如需要用户确认，请在结果中明确标注。\n${ROLE_PROMPTS[role] || ''}`,
    });
    result = String(message?.content || '');
  } catch (e) {
    err = String(e?.message || e);
    result = `执行失败：${err}`;
  }
  agent.turns = (agent.turns || 0) + 1;
  agent.lastActiveAt = Date.now();
  agent.lastResult = result.slice(0, 8000);
  agent.status = controller.signal.aborted ? 'interrupted' : (err ? 'failed' : 'idle');
  agent.lastError = err;
  await save();
  notifyRuntime(agent, agent.status);
  // 处理排队消息
  const rt2 = runtimes.get(agent.id);
  const next = Array.isArray(agent.queued) && agent.queued.length ? agent.queued.shift() : null;
  if (next && !controller.signal.aborted) {
    await save();
    runTurn(agent, next).catch(() => {});
  }
}

/** 启动持久子代理（立即返回；wait=true 时等待首轮完成） */
export async function spawnAgent({ name = '', prompt = '', role = 'general', apiId = '', model = '', parentConversationId = '', parentDepth = 0, parentAgentId = '', wait = false, idle = false, budget = {} } = {}) {
  await ensureLoaded();
  if (!idle && !String(prompt || '').trim()) throw new Error('prompt 不能为空');
  const r = ROLES.includes(String(role)) ? String(role) : 'general';
  const depth = Math.max(0, Number(parentDepth) || 0) + 1;
  if (depth > MAX_DEPTH) throw new Error(`已达到子代理最大嵌套深度（${MAX_DEPTH} 层），不能再派发`);
  if (!parentConversationId) throw new Error('缺少 parentConversationId（只能由会话内调用）');
  let agentName = String(name || '').trim().slice(0, 60);
  if (!agentName) agentName = `agent-${++seq}`;
  agentName = agentName.replace(/[^\w\u4e00-\u9fa5.-]/g, '-');
  for (const a of cache.values()) if (a.name === agentName) throw new Error(`已存在同名子代理：${agentName}（可用 send_message 继续它，或用 list_agents 查看）`);
  const store = await import('../store.js');
  const conv = await store.createConversation({ title: `子代理 ${agentName}` });
  conv.subagentDepth = depth;
  conv.parentConversationId = parentConversationId;
  // 模型覆盖（只存 apiId/非敏感字段）
  if (apiId) {
    const cfg = loadConfig();
    const src = (cfg.apis || []).find((x) => x.id === apiId);
    if (!src) throw new Error('apiId 不存在：' + apiId);
    const m = String(model || src.model || '').trim();
    if (!m) throw new Error('缺少模型名称');
    conv.llmOverride = { apiId: src.id, provider: src.provider, protocol: src.protocol, baseUrl: src.baseUrl, model: m, effort: '' };
  } else if (model) {
    const cfg = loadConfig();
    conv.llmOverride = { ...(conv.llmOverride || {}), provider: cfg.llm.provider, protocol: cfg.llm.protocol, baseUrl: cfg.llm.baseUrl, model: String(model), effort: '' };
  }
  await store.saveConversation(conv);
  const agent = cleanRecord({
    id: 'agent_' + crypto.randomBytes(5).toString('hex'),
    name: agentName, role: r, conversationId: conv.id,
    parentConversationId, parentAgentId: String(parentAgentId || ''),
    depth, status: 'running', model: conv.llmOverride?.model || '', apiId: conv.llmOverride?.apiId || '',
    createdAt: Date.now(), lastActiveAt: Date.now(), turns: 0, queued: [],
    budget: { maxTurns: Math.max(0, Math.min(1000, Number(budget?.maxTurns) || 0)) },
    permissions: r === 'general' ? ['read_write'] : ['read_only'],
  });
  cache.set(agent.id, agent);
  await save();
  if (idle) {
    agent.status = 'idle';
    await save();
    return publicAgent(agent);
  }
  const p = runTurn(agent, prompt).catch((e) => { agent.status = 'failed'; agent.lastError = String(e?.message || e); save().catch(() => {}); });
  runtimes.set(agent.id, { ...(runtimes.get(agent.id) || {}), promise: p });
  if (wait) {
    await waitAgent({ agent: agent.id, timeoutMs: 180000 });
  }
  return publicAgent(cache.get(agent.id) || agent);
}

export async function listAgents({ all = false, parentConversationId = '', status = '' } = {}) {
  await ensureLoaded();
  return [...cache.values()]
    .filter((a) => (all || !parentConversationId ? true : a.parentConversationId === parentConversationId || a.parentAgentId === parentConversationId))
    .filter((a) => !status || a.status === status)
    .sort((a, b) => a.createdAt - b.createdAt)
    .map(publicAgent);
}

export async function getAgent(key) {
  await ensureLoaded();
  const k = String(key || '');
  return cache.get(k) || [...cache.values()].find((a) => a.name === k) || null;
}

export async function waitAgent({ agent: key, timeoutMs = 120000 } = {}) {
  const agent = await getAgent(key);
  if (!agent) throw new Error('子代理不存在：' + key);
  if (agent.status !== 'running') return publicAgent(agent);
  const ms = Math.max(50, Math.min(30 * 60 * 1000, Number(timeoutMs) || 120000));
  const rt = runtimes.get(agent.id) || {};
  runtimes.set(agent.id, rt);
  return new Promise((resolve) => {
    let done = false;
    const finish = (a) => { if (done) return; done = true; clearTimeout(timer); clearInterval(poll); resolve(publicAgent(cache.get(agent.id) || a)); };
    rt.waiter = finish;
    const timer = setTimeout(() => finish(cache.get(agent.id) || agent), ms);
    timer.unref?.();
    const poll = setInterval(() => {
      const cur = cache.get(agent.id);
      if (!cur || cur.status !== 'running') finish(cur || agent);
    }, 150);
    poll.unref?.();
  });
}

export async function sendAgentMessage({ agent: key, message = '' } = {}) {
  const agent = await getAgent(key);
  if (!agent) throw new Error('子代理不存在：' + key);
  const msg = String(message || '').trim();
  if (!msg) throw new Error('message 不能为空');
  if (agent.status === 'running') {
    agent.queued = Array.isArray(agent.queued) ? agent.queued : [];
    agent.queued.push(msg);
    agent.lastActiveAt = Date.now();
    await save();
    return { ok: true, queued: true, agent: publicAgent(agent) };
  }
  agent.queued = Array.isArray(agent.queued) ? agent.queued : [];
  // 先置为 running，避免调用方立刻 wait_agent 时看到旧 idle 而提前返回
  agent.status = 'running';
  agent.lastActiveAt = Date.now();
  agent.lastError = '';
  await save();
  const p = runTurn(agent, msg).catch((e) => { agent.status = 'failed'; agent.lastError = String(e?.message || e); save().catch(() => {}); });
  const rt = runtimes.get(agent.id) || {};
  rt.promise = p;
  runtimes.set(agent.id, rt);
  return { ok: true, queued: false, agent: publicAgent(agent) };
}

export async function interruptAgent({ agent: key, clearQueue = true } = {}) {
  const agent = await getAgent(key);
  if (!agent) throw new Error('子代理不存在：' + key);
  const rt = runtimes.get(agent.id);
  if (rt?.controller) { try { rt.controller.abort(); } catch { /* ignore */ } }
  if (clearQueue) agent.queued = [];
  if (agent.status === 'running') agent.status = 'interrupted';
  await save();
  return { ok: true, agent: publicAgent(agent) };
}

/** 供 workflow/ralph 使用的临时子代理：创建会话、跑一轮、返回文本，完成后保留会话供审计 */
export async function runEphemeralAgent({ prompt = '', role = 'general', apiId = '', model = '', parentConversationId = '', parentDepth = 0, signal = null, title = '' } = {}) {
  const store = await import('../store.js');
  const { runAgentTurn } = await import('../agent.js');
  const r = ROLES.includes(String(role)) ? String(role) : 'general';
  const depth = Math.max(0, Number(parentDepth) || 0) + 1;
  if (depth > MAX_DEPTH) throw new Error(`已达到子代理最大嵌套深度（${MAX_DEPTH} 层）`);
  const conv = await store.createConversation({ title: title || `子代理 ${String(prompt).slice(0, 24)}` });
  conv.subagentDepth = depth;
  conv.parentConversationId = parentConversationId || '';
  if (apiId) {
    const cfg = loadConfig();
    const src = (cfg.apis || []).find((x) => x.id === apiId);
    if (!src) throw new Error('apiId 不存在：' + apiId);
    conv.llmOverride = { apiId: src.id, provider: src.provider, protocol: src.protocol, baseUrl: src.baseUrl, model: String(model || src.model || ''), effort: '' };
  } else if (model) {
    const cfg = loadConfig();
    conv.llmOverride = { ...(conv.llmOverride || {}), provider: cfg.llm.provider, protocol: cfg.llm.protocol, baseUrl: cfg.llm.baseUrl, model: String(model), effort: '' };
  }
  await store.saveConversation(conv);
  const readOnly = r !== 'general';
  const emit = (event, data) => {
    if (event === 'approval_required' && data?.id) {
      try { resolveApproval(data.id, { decision: 'deny' }, { conversationId: conv.id }); } catch { /* ignore */ }
    } else if (event === 'ask_user' && data?.id) {
      try { resolveQuestion(data.id, '（临时子代理无法向用户提问，请自行决策）'); } catch { /* ignore */ }
    }
  };
  try {
    const message = await runAgentTurn({
      conversation: conv, content: String(prompt || ''), attachments: [], emit, signal: signal || undefined,
      role: 'subagent', readOnly,
      systemContext: `你是临时子代理（第 ${depth} 层，角色 ${r}）。独立完成子任务并给出简洁结果。\n${ROLE_PROMPTS[r] || ''}`,
    });
    return { ok: true, text: String(message?.content || ''), conversationId: conv.id, role: r, depth };
  } catch (err) {
    return { ok: false, error: String(err?.message || err), conversationId: conv.id, role: r, depth };
  }
}

export async function agentSummary({ all = false } = {}) {
  const list = await listAgents({ all });
  return list.map((a) => `- ${a.name}（${a.id}）[${a.role}] ${a.status}${a.lastError ? ' · ' + a.lastError.slice(0, 100) : ''}${a.lastResult ? ' · ' + a.lastResult.replace(/\s+/g, ' ').slice(0, 120) : ''}`).join('\n') || '（没有子代理）';
}

function pruneInteractions() {
  const now = Date.now();
  for (const [id, rec] of interactions) {
    if (rec.expiresAt <= now) { interactions.delete(id); continue; }
    // 已被其他地方（API/超时）处理的，清理
    if (rec.kind === 'approval') {
      const still = listPendingApprovals(rec.conversationId).some((x) => x.id === id);
      if (!still) interactions.delete(id);
    } else {
      const still = listQuestions(rec.conversationId).some((x) => x.id === id);
      if (!still) interactions.delete(id);
    }
  }
}

export function listAgentInteractions({ agentId = '', all = true } = {}) {
  pruneInteractions();
  return [...interactions.values()].filter((r) => (all ? true : r.agentId === String(agentId))).sort((a, b) => a.createdAt - b.createdAt);
}

export function respondAgentInteraction({ id, decision = 'approve', answer = '' } = {}) {
  const rec = interactions.get(String(id || ''));
  if (!rec) throw new Error('待处理交互不存在或已超时：' + String(id));
  if (rec.kind === 'approval') {
    const r = resolveApproval(rec.id, { decision: decision === 'deny' ? 'deny' : 'allow' }, { conversationId: rec.conversationId });
    if (!r.ok) throw new Error('审批失败：' + (r.message || '未知错误'));
    interactions.delete(rec.id);
    return { ok: true, kind: 'approval', id: rec.id, decision: decision === 'deny' ? 'deny' : 'approve', agentId: rec.agentId };
  }
  const r = resolveQuestion(rec.id, String(answer ?? ''));
  if (!r.ok) throw new Error('回答失败：' + (r.message || '未知错误'));
  interactions.delete(rec.id);
  return { ok: true, kind: 'question', id: rec.id, agentId: rec.agentId };
}

export async function resetAgentRuntimeForTests() {
  for (const rt of runtimes.values()) { try { rt.controller?.abort(); } catch { /* ignore */ } }
  runtimes.clear();
  cache = null; loading = null; seq = 0; saveChain = Promise.resolve();
}
