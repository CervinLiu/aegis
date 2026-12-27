// Workflow / Ralph（v0.9.6）：JS 编排子代理（agent/parallel/mapLimit/log/phase），Ralph 新鲜轮次循环
import vm from 'node:vm';
import { runEphemeralAgent } from './agents.js';

function preview(v, max = 600) {
  let s;
  try { s = typeof v === 'string' ? v : JSON.stringify(v); } catch { s = String(v); }
  s = String(s ?? '');
  return s.length > max ? s.slice(0, max) + `…(+${s.length - max})` : s;
}

export async function runWorkflow({ script = '', timeoutMs = 180000, maxAgents = 20, maxConcurrent = 4, parentConversationId = '', parentDepth = 0, signal = null } = {}) {
  const code = String(script || '').trim();
  if (!code) throw new Error('script 不能为空');
  if (code.length > 40000) throw new Error('script 过长（最多 40000 字符）');
  const ms = Math.max(500, Math.min(30 * 60 * 1000, Number(timeoutMs) || 180000));
  const limitAgents = Math.max(1, Math.min(60, Number(maxAgents) || 20));
  const maxConcurrentAgents = Math.max(1, Math.min(16, Number(maxConcurrent) || 4));
  const logs = [];
  const agents = [];
  let active = 0;
  const queue = [];
  const acquire = () => new Promise((resolve) => { if (active < maxConcurrentAgents) { active += 1; resolve(); } else queue.push(resolve); });
  const release = () => { active = Math.max(0, active - 1); const n = queue.shift(); if (n) { active += 1; n(); } };
  const runAgent = async (prompt, opts = {}) => {
    if (agents.length >= limitAgents) throw new Error(`workflow 超过最多 ${limitAgents} 个子代理`);
    const text = String(prompt ?? '').trim();
    if (!text) throw new Error('agent 需要 prompt');
    if (signal?.aborted) throw new Error('任务已取消');
    agents.push({ name: String(opts.name || `agent-${agents.length + 1}`), role: opts.role || 'general', status: 'running', prompt: text.slice(0, 300) });
    const rec = agents[agents.length - 1];
    await acquire();
    try {
      const r = await runEphemeralAgent({ prompt: text, role: rec.role, apiId: opts.apiId || '', model: opts.model || '', parentConversationId, parentDepth, signal, title: `workflow ${rec.name}` });
      rec.status = r.ok ? 'done' : 'failed';
      rec.error = r.error || '';
      rec.conversationId = r.conversationId || '';
      if (!r.ok) throw new Error(r.error || '子代理失败');
      return r.text;
    } finally {
      release();
    }
  };
  const logsObj = {
    log: (...xs) => { const line = xs.map((x) => preview(x, 400)).join(' '); logs.push(line); },
    error: (...xs) => { const line = '[error] ' + xs.map((x) => preview(x, 400)).join(' '); logs.push(line); },
  };
  const parallel = async (thunks) => {
    if (!Array.isArray(thunks)) throw new Error('parallel 需要函数数组');
    return Promise.all(thunks.map((fn) => Promise.resolve().then(() => (typeof fn === 'function' ? fn() : fn))));
  };
  const mapLimit = async (items, limit, fn) => {
    if (!Array.isArray(items)) throw new Error('mapLimit 需要数组');
    const lim = Math.max(1, Math.min(maxConcurrentAgents, Number(limit) || maxConcurrentAgents));
    const out = new Array(items.length);
    let idx = 0;
    const worker = async () => { for (;;) { const i = idx; idx += 1; if (i >= items.length) return; out[i] = await fn(items[i], i); } };
    await Promise.all(Array.from({ length: Math.min(lim, items.length) }, worker));
    return out;
  };
  const sandbox = {
    agent: runAgent, runAgent, parallel, mapLimit,
    phase: (name) => { logs.push(`## ${String(name || '')}`); },
    sleep: (ms) => new Promise((resolve) => { const t = setTimeout(resolve, Math.max(0, Math.min(300000, Number(ms) || 0))); t.unref?.(); }),
    console: logsObj, log: logsObj.log,
    JSON, Math, Array, Object, String, Number, Boolean, Date, RegExp, Map, Set, Promise, Error, TypeError, RangeError,
  };
  const ctx = vm.createContext(sandbox, { codeGeneration: { strings: false, wasm: false } });
  let value;
  let error = '';
  let timedOut = false;
  const timer = new Promise((_, reject) => {
    const t = setTimeout(() => { timedOut = true; reject(Object.assign(new Error(`workflow 执行超时（${ms}ms）`), { name: 'TimeoutError' })); }, ms);
    t.unref?.();
  });
  try {
    const scriptObj = new vm.Script(`(async () => {\n${code}\n})()`, { filename: 'workflow.js' });
    const p = scriptObj.runInContext(ctx, { timeout: Math.min(ms, 30000), displayErrors: true });
    value = await Promise.race([Promise.resolve(p), timer]);
  } catch (err) {
    error = String(err?.message || err);
  }
  const summary = [
    error ? `workflow ${timedOut ? '超时' : '失败'}：${error}` : 'workflow 完成',
    `子代理 ${agents.length}/${limitAgents}；日志 ${logs.length} 条`,
    agents.length ? agents.map((a) => `- ${a.name} [${a.status}] ${a.role}${a.error ? '：' + a.error.slice(0, 160) : ''}`).join('\n') : '',
    logs.length ? '日志：\n' + logs.slice(-80).join('\n') : '',
    error ? '' : `返回值：${preview(value, 3000)}`,
  ].filter(Boolean).join('\n');
  return { ok: !error, result: summary, data: { value: preview(value, 6000), logs, agents, timedOut, error } };
}

/** Ralph：每轮全新子代理，直到输出 RALPH_COMPLETE 或达到轮数上限 */
export async function runRalph({ objective = '', maxRounds = 5, role = 'general', apiId = '', model = '', timeoutMs = 30 * 60 * 1000, parentConversationId = '', parentDepth = 0, signal = null } = {}) {
  const obj = String(objective || '').trim();
  if (!obj) throw new Error('objective 不能为空');
  const max = Math.max(1, Math.min(20, Number(maxRounds) || 5));
  const rounds = [];
  let completed = false;
  let lastSummary = '';
  const started = Date.now();
  for (let i = 1; i <= max; i += 1) {
    if (signal?.aborted) break;
    if (Date.now() - started > timeoutMs) break;
    const prev = rounds.length ? rounds[rounds.length - 1] : null;
    const prompt = `【Ralph 第 ${i}/${max} 轮】\n目标：${obj}\n${prev ? `上一轮结果（可能未完成）：\n${prev.text.slice(0, 2500)}\n` : ''}请继续推进这个目标。只有当你确认目标已经完成且可验证时，才在最终回复的最后单独一行输出：RALPH_COMPLETE\n如果尚未完成，不要输出该标记，直接说明已完成内容和下一步。`;
    const r = await runEphemeralAgent({ prompt, role, apiId, model, parentConversationId, parentDepth, signal, title: `Ralph 第 ${i} 轮` });
    const text = r.ok ? r.text : `执行失败：${r.error}`;
    const done = /RALPH_COMPLETE/i.test(text);
    rounds.push({ round: i, ok: r.ok, done, text, conversationId: r.conversationId || '', error: r.error || '' });
    lastSummary = text;
    if (done && r.ok) { completed = true; break; }
  }
  const summary = [
    completed ? `Ralph 完成（第 ${rounds.length} 轮确认）` : `Ralph 未在 ${rounds.length}/${max} 轮内确认完成`,
    `目标：${obj.slice(0, 300)}`,
    ...rounds.map((r) => `- 第 ${r.round} 轮${r.ok ? '' : '（失败）'}${r.done ? ' [已完成]' : ''}：${r.text.replace(/\s+/g, ' ').slice(0, 200)}`),
    `最后结果：\n${lastSummary.slice(0, 3000)}`,
  ].join('\n');
  return { ok: completed, result: summary, data: { completed, rounds, objective: obj, maxRounds: max, lastSummary } };
}
