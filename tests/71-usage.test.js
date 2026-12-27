// v0.9.11+ 用量/成本观测：按日/模型/会话汇总、预算告警、价格估算
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startTestServer, apiFetch } from './helpers.js';

test('usage：token 汇总、按日/模型/会话、预算告警与价格估算', async (t) => {
  const s = await startTestServer();
  t.after(() => s.stop());
  const dir = path.join(s.iso.dataDir, 'conversations');
  fs.mkdirSync(dir, { recursive: true });
  const now = Date.now();
  const writeConv = (id, title, ts, stats) => fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ id, title, createdAt: ts, updatedAt: ts, messages: [], stats }));
  writeConv('c_today', '今日会话', now, { turns: 2, modelCalls: 3, steps: 5, promptTokens: 1000, completionTokens: 500, cachedTokens: 100, totalTokens: 1500, lastModel: 'gpt-x', updatedAt: now, durationMs: 1500 });
  writeConv('c_only_today', '今日会话2', now - 1000, { turns: 1, modelCalls: 1, steps: 1, promptTokens: 200, completionTokens: 100, totalTokens: 300, lastModel: 'gpt-y', updatedAt: now - 1000, durationMs: 500 });
  writeConv('c_yesterday', '昨日会话', now - 86400000, { turns: 1, modelCalls: 1, steps: 2, promptTokens: 800, completionTokens: 200, totalTokens: 1000, lastModel: 'gpt-x', updatedAt: now - 86400000, durationMs: 700, estimated: true });
  let r = await apiFetch(s, '/api/usage/summary?days=7');
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const u = r.data;
  assert.equal(u.totals.conversations, 3);
  assert.equal(u.totals.turns, 4);
  assert.equal(u.totals.promptTokens, 2000);
  assert.equal(u.totals.completionTokens, 800);
  assert.equal(u.totals.totalTokens, 2800);
  assert.equal(u.today.tokens, 1800);
  assert.equal(u.totals.estimated, 1);
  assert.equal(u.byDay.length, 2);
  assert.ok(u.byModel.some((m) => m.model === 'gpt-x' && m.totalTokens === 2500));
  assert.equal(u.topConversations[0].id, 'c_today');
  // 成本：gpt-x 输入 $1/1M、输出 $2/1M；c_today 1000/500；c_yesterday 800/200
  r = await apiFetch(s, '/api/usage/config', { method: 'POST', body: JSON.stringify({ dailyTokenBudget: 1000, monthlyTokenBudget: 10000, pricing: { 'gpt-x': { inputPer1M: 1, outputPer1M: 2 } } }) });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  r = await apiFetch(s, '/api/usage/summary?days=7');
  const u2 = r.data;
  assert.ok(u2.totals.cost > 0.002 && u2.totals.cost < 0.005, 'cost=' + u2.totals.cost);
  assert.equal(u2.totals.costUnpricedTokens, 300, 'gpt-y 未配置价格');
  assert.ok(u2.warnings.some((w) => w.type === 'daily'), JSON.stringify(u2.warnings));
  assert.ok(!u2.warnings.some((w) => w.type === 'monthly'));
  assert.equal(u2.today.budget, 1000);
  assert.ok(u2.today.percent > 100);
  // 查看者也能读取
  const viewer = await apiFetch(s, '/api/access-tokens', { method: 'POST', body: JSON.stringify({ name: 'usage-viewer', role: 'viewer' }) });
  const rv = await fetch(`${s.url}/api/usage/summary`, { headers: { 'X-WH-Token': viewer.data.token } });
  assert.equal(rv.status, 200);
});
