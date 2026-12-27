// 用量与成本观测（v0.9.11+）：汇总会话 stats 的 token/轮次/工具调用，按日/模型/会话；支持预算告警与可选价格表估算
import fs from 'node:fs/promises';
import path from 'node:path';
import { CONVERSATIONS_DIR } from '../util.js';
import { loadConfig as loadAppConfig } from '../config.js';

function localDay(ts) { try { return new Date(ts).toLocaleDateString('sv-SE'); } catch { return new Date(ts).toISOString().slice(0, 10); } }
function empty() { return { turns: 0, modelCalls: 0, steps: 0, promptTokens: 0, completionTokens: 0, cachedTokens: 0, totalTokens: 0, durationMs: 0, estimated: 0 }; }
function add(acc, s) {
  acc.turns += Number(s?.turns || 0); acc.modelCalls += Number(s?.modelCalls || 0); acc.steps += Number(s?.steps || 0);
  acc.promptTokens += Number(s?.promptTokens || 0); acc.completionTokens += Number(s?.completionTokens || 0); acc.cachedTokens += Number(s?.cachedTokens || 0);
  acc.totalTokens += Number(s?.totalTokens || 0) || (Number(s?.promptTokens || 0) + Number(s?.completionTokens || 0));
  acc.durationMs += Number(s?.durationMs || 0);
  if (s?.estimated) acc.estimated += 1;
}

export async function summarizeUsage({ days = 30, now = Date.now() } = {}) {
  const cfg = loadAppConfig();
  const usageCfg = cfg.usage && typeof cfg.usage === 'object' ? cfg.usage : {};
  const pricing = usageCfg.pricing && typeof usageCfg.pricing === 'object' ? usageCfg.pricing : {};
  const currency = String(usageCfg.currency || 'USD');
  const maxDays = Math.max(1, Math.min(366, Number(days) || 30));
  const start = now - maxDays * 86400000;
  let files = [];
  try { files = await fs.readdir(CONVERSATIONS_DIR); } catch { files = []; }
  const totals = empty(); const byDay = new Map(); const byModel = new Map(); const rows = [];
  let allTimeTokens = 0; let todayTokens = 0; let monthTokens = 0; let costTotal = 0; let costUnpricedTokens = 0; let conversations = 0; let fallbackCount = 0;
  const today = localDay(now); const month = today.slice(0, 7);
  for (const f of files) {
    if (!f.endsWith('.json')) continue;
    let conv;
    try { conv = JSON.parse(await fs.readFile(path.join(CONVERSATIONS_DIR, f), 'utf8')); } catch { continue; }
    if (!conv || !conv.stats) continue;
    const s = conv.stats; conversations += 1;
    const ts = Number(s.updatedAt || conv.updatedAt || conv.createdAt || 0);
    const tokens = Number(s.totalTokens || 0) || (Number(s.promptTokens || 0) + Number(s.completionTokens || 0));
    allTimeTokens += tokens;
    const d = localDay(ts || now);
    if (d === today) todayTokens += tokens;
    if (d.slice(0, 7) === month) monthTokens += tokens;
    fallbackCount += Number(s.modelFallback || 0);
    let cost = null;
    const model = String(s.lastModel || '');
    const price = pricing[model];
    if (price && typeof price === 'object') {
      cost = Number(s.promptTokens || 0) / 1000000 * Number(price.inputPer1M || 0) + Number(s.completionTokens || 0) / 1000000 * Number(price.outputPer1M || 0);
      costTotal += cost;
    } else if (tokens > 0) costUnpricedTokens += tokens;
    if (ts >= start) {
      add(totals, s);
      const day = byDay.get(d) || { day: d, ...empty() };
      add(day, s); byDay.set(d, day);
      const mk = model || '(unknown)';
      const m = byModel.get(mk) || { model: mk, ...empty() };
      add(m, s); byModel.set(mk, m);
      rows.push({ id: conv.id || f.replace(/\.json$/, ''), title: conv.title || '新对话', updatedAt: ts, totalTokens: tokens, promptTokens: Number(s.promptTokens || 0), completionTokens: Number(s.completionTokens || 0), cost, model });
    }
  }
  const dailyBudget = Number(usageCfg.dailyTokenBudget || 0); const monthlyBudget = Number(usageCfg.monthlyTokenBudget || 0);
  const warnings = [];
  if (dailyBudget > 0 && todayTokens > dailyBudget) warnings.push({ type: 'daily', used: todayTokens, budget: dailyBudget, message: `今日 token ${todayTokens} 已超过日预算 ${dailyBudget}` });
  if (monthlyBudget > 0 && monthTokens > monthlyBudget) warnings.push({ type: 'monthly', used: monthTokens, budget: monthlyBudget, message: `本月 token ${monthTokens} 已超过月预算 ${monthlyBudget}` });
  rows.sort((a, b) => b.totalTokens - a.totalTokens);
  return {
    ok: true, generatedAt: now, days: maxDays, currency,
    totals: { ...totals, conversations, cost: costTotal, costUnpricedTokens, modelFallbacks: fallbackCount },
    today: { day: today, tokens: todayTokens, budget: dailyBudget, percent: dailyBudget > 0 ? Math.round(todayTokens / dailyBudget * 1000) / 10 : null },
    month: { month, tokens: monthTokens, budget: monthlyBudget, percent: monthlyBudget > 0 ? Math.round(monthTokens / monthlyBudget * 1000) / 10 : null },
    allTimeTokens, warnings,
    byDay: [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day)),
    byModel: [...byModel.values()].sort((a, b) => b.totalTokens - a.totalTokens),
    topConversations: rows.slice(0, 20),
    note: '按会话 stats 汇总（每个会话仅保留累计值，按最后更新时间归日/归模型，因此按日/模型分布为近似值）；成本按 config.usage.pricing 的 lastModel 价格估算，未配置价格的 token 计入 costUnpricedTokens。',
  };
}

export async function updateUsageConfig(patch = {}) {
  const { saveConfig } = await import('../config.js');
  const cur = loadAppConfig().usage || {};
  const next = { ...cur };
  if (patch.dailyTokenBudget !== undefined) next.dailyTokenBudget = Math.max(0, Number(patch.dailyTokenBudget) || 0);
  if (patch.monthlyTokenBudget !== undefined) next.monthlyTokenBudget = Math.max(0, Number(patch.monthlyTokenBudget) || 0);
  if (patch.currency !== undefined) next.currency = String(patch.currency || 'USD').slice(0, 12);
  if (patch.pricing && typeof patch.pricing === 'object') next.pricing = patch.pricing;
  await saveConfig({ usage: next });
  return next;
}
