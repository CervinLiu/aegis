// P1/P2 治理：记忆来源/可信度/作用域/过期/导出导入/删除；调度事件去重/死信/时区；usage 口径
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { useIsolatedEnv, sleep } from './helpers.js';

const iso = useIsolatedEnv('wh-gov-');
process.on('exit', () => iso.cleanup());

test('记忆治理：元数据/作用域/过期过滤、导出导入、删除、agent 注入只含有效记忆', async () => {
  const traj = await import('../server/p0/trajectory.js');
  const { executeTool } = await import('../server/tools/index.js');
  const now = Date.now();
  let r = await executeTool('memory_write', { fact: '用户偏好简洁回答（治理测试）', tags: ['偏好'], confidence: 0.95, scope: 'global', source: 'user', provenance: { conversationId: 'c_prov' } });
  assert.equal(r.ok, true, r.result);
  r = await executeTool('memory_write', { fact: '项目A专用：周报用蓝色模板', tags: ['项目'], confidence: 0.6, scope: 'projectA', source: 'file:notes.md', provenance: { file: 'notes.md' } });
  r = await executeTool('memory_write', { fact: '已过期的事实：旧密码提示', tags: ['临时'], scope: 'global', expiresAt: now - 1000 });
  r = await executeTool('memory_write', { fact: '未来才过期的事实：临时会议改期', scope: 'global', expiresAt: now + 3600000 });
  let all = await traj.readGlobalFacts({ limit: 100, includeExpired: true, includeAllScopes: true });
  assert.ok(all.length >= 4);
  const active = await traj.readGlobalFacts({ limit: 100 });
  assert.ok(active.some((f) => /用户偏好简洁回答/.test(f.fact)));
  assert.ok(!active.some((f) => /已过期/.test(f.fact)), '默认读取应过滤过期记忆');
  assert.ok(active.some((f) => /未来才过期/.test(f.fact)));
  const scoped = await traj.readGlobalFacts({ limit: 100, scope: 'projectA' });
  assert.ok(scoped.some((f) => /项目A专用/.test(f.fact)));
  assert.ok(scoped.some((f) => /用户偏好简洁/.test(f.fact)), 'global 作用域对所有项目可见');
  const pB = await traj.readGlobalFacts({ limit: 100, scope: 'projectB' });
  assert.ok(!pB.some((f) => /项目A专用/.test(f.fact)), '跨项目记忆默认隔离');
  const pref = active.find((f) => /用户偏好简洁回答/.test(f.fact));
  assert.equal(pref.source, 'user');
  assert.equal(pref.confidence, 0.95);
  assert.equal(pref.provenance.conversationId, 'c_prov');
  // 导出/导入
  const bundle = await traj.exportGlobalFacts();
  assert.equal(bundle.version, 1);
  assert.ok(bundle.facts.length >= 4);
  // 删除一条（工具），再导入导出包应恢复（按 id 去重）
  const delTarget = active.find((f) => /未来才过期/.test(f.fact));
  r = await executeTool('memory_delete', { id: delTarget.id });
  assert.equal(r.ok, true, r.result);
  let afterDel = await traj.readGlobalFacts({ limit: 100, includeExpired: true, includeAllScopes: true });
  assert.ok(!afterDel.some((f) => f.id === delTarget.id));
  const imp = await traj.importGlobalFacts(bundle);
  assert.ok(imp.added >= 1, '删除的记忆应可通过导出包恢复');
  const imp2 = await traj.importGlobalFacts(bundle);
  assert.equal(imp2.added, 0, '重复导入按 id 幂等');
  afterDel = await traj.readGlobalFacts({ limit: 100, includeExpired: true, includeAllScopes: true });
  assert.ok(afterDel.some((f) => f.id === delTarget.id));
  // 模型检索工具也能看到元数据
  r = await executeTool('memory_search', { query: '简洁回答' });
  assert.match(r.result, /来源:user|置信:0\.95/);
});

test('调度事件去重：同一去重键窗口内重复事件只触发一次，跨重启仍去重；死信入队与重试；时区 cron', async () => {
  const S = await import('../server/p0/scheduler/index.js');
  const { nextCronTimeInZone } = await import('../server/p0/scheduler/cron.js');
  const k = S.schedulerKernel;
  const dir = fs.mkdtempSync(path.join(iso.base, 'ws-gov-'));
  process.env.WH_WORKSPACE_ROOT = dir;
  await k.resetForTests();
  k.paused = false;
  await k.init({});
  k.registry.registerJobType({ name: 'gov_fail_once', risk: 'L0', override: true, handler: async () => {
    const flag = path.join(dir, 'fail-once.flag');
    if (!fs.existsSync(flag)) { fs.writeFileSync(flag, '1'); throw new Error('第一次失败（死信测试）'); }
    return { ok: true, output: '死信重试成功' };
  } });
  // 时区 cron
  const from = new Date('2026-12-20T00:00:00Z').getTime(); // 上海 08:00
  assert.equal(new Date(nextCronTimeInZone('0 9 * * *', from, 'Asia/Shanghai')).toISOString(), '2026-12-20T01:00:00.000Z');
  assert.equal(new Date(nextCronTimeInZone('0 9 * * *', from, 'America/New_York')).toISOString(), '2026-12-20T14:00:00.000Z');
  assert.throws(() => nextCronTimeInZone('0 9 * * *', from, 'Not/AZone'), /时区/);
  const tzSched = k.createSchedule({ title: 'tz-cron', trigger: { type: 'cron', expr: '0 9 * * *', tz: 'Asia/Shanghai' }, job: { type: 'notify', args: { message: '早报' } } });
  assert.equal(tzSched.trigger.tz, 'Asia/Shanghai');
  const d = new Date(tzSched.nextAt);
  assert.equal(d.getUTCHours(), 1);
  assert.equal(d.getUTCMinutes(), 0);
  // 事件去重
  const ev = k.createSchedule({ title: 'webhook', trigger: { type: 'event', event: 'webhook.demo', dedupeField: 'deliveryId', dedupeWindowMs: 60000 }, job: { type: 'notify', args: { message: 'delivery=${payload.deliveryId}' } } });
  await k.saveSchedules();
  let e1 = await k.emitEvent('webhook.demo', { deliveryId: 'dlv-1' });
  assert.equal(e1.triggered.length, 1);
  assert.equal(e1.deduped.length, 0);
  await k.whenIdle({ timeoutMs: 8000 });
  let e2 = await k.emitEvent('webhook.demo', { deliveryId: 'dlv-1' });
  assert.equal(e2.triggered.length, 0, '重复 webhook 同 deliveryId 应去重');
  assert.equal(e2.deduped.length, 1);
  let e3 = await k.emitEvent('webhook.demo', { deliveryId: 'dlv-2' });
  assert.equal(e3.triggered.length, 1);
  await k.whenIdle({ timeoutMs: 8000 });
  assert.equal(k.listRuns({ scheduleId: ev.id }).length, 2);
  // 模拟重启：去重键持久化，重启后同键仍被去重
  await k.resetForTests();
  k.paused = false;
  await k.init({});
  let e4 = await k.emitEvent('webhook.demo', { deliveryId: 'dlv-1' });
  assert.equal(e4.triggered.length, 0, '重启后仍应记得已处理的 deliveryId');
  assert.equal(e4.deduped.length, 1);
  // 死信：失败运行进入死信队列，重试后成功且记录 retriedRunId
  const failSched = k.createSchedule({ title: 'dead', trigger: { type: 'manual' }, job: { type: 'gov_fail_once' }, retries: 0 });
  await k.saveSchedules();
  const failedRun = await k.runNowAwait(failSched.id);
  assert.equal(failedRun.status, 'failed');
  assert.equal(k.deadLetters.length, 1);
  assert.equal(k.listDeadLetters().length, 1);
  const dl = k.listDeadLetters()[0];
  assert.equal(dl.runId, failedRun.id);
  assert.match(dl.error, /第一次失败/);
  const retried = k.retryDeadLetter(dl.id);
  await k.whenIdle({ timeoutMs: 8000 });
  const runs = k.listRuns({ scheduleId: failSched.id });
  const okRun = runs.find((x) => x.status === 'success');
  assert.ok(okRun, '死信重试应成功');
  assert.equal(k.listDeadLetters()[0].retriedRunId, retried.run.id);
  assert.ok(fs.existsSync(path.join(dir, 'config', 'dead-letters.json')));
  assert.ok(fs.existsSync(path.join(dir, 'config', 'scheduler-dedupe.json')));
});

test('usage 口径：供应商 usage → usageSource=provider；无 usage → usageSource=estimated（不得冒充账单）', async () => {
  const mk = (withUsage) => new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'ok' }, finish_reason: null }] })}\n\n`);
        const tail = { choices: [{ delta: {}, finish_reason: 'stop' }] };
        if (withUsage) tail.usage = { prompt_tokens: 7, completion_tokens: 3, prompt_tokens_details: { cached_tokens: 2 } };
        res.write(`data: ${JSON.stringify(tail)}\n\n`);
        res.end('data: [DONE]\n\n');
      });
    });
    srv.listen(0, '127.0.0.1', () => { srv.unref(); resolve({ srv, baseUrl: `http://127.0.0.1:${srv.address().port}/v1` }); });
  });
  const { saveConfig } = await import('../server/config.js');
  const store = await import('../server/store.js');
  const { runAgentTurn } = await import('../server/agent.js');
  let mock = await mk(true);
  await saveConfig({ llm: { provider: 'custom', protocol: 'openai', baseUrl: mock.baseUrl, apiKey: 'k', model: 'm' }, agent: { planMode: false, autoApprove: false } });
  let conv = await store.createConversation({ title: 'usage-provider' });
  let lastSnapshot = null;
  await runAgentTurn({ conversation: conv, content: 'hi', attachments: [], emit: (ev, data) => { if (ev === 'usage_update') lastSnapshot = data; } });
  assert.equal(conv.stats.estimated, false);
  assert.equal(lastSnapshot.usageSource, 'provider');
  assert.match(lastSnapshot.billingNote, /不等同于.*账单/);
  assert.equal(conv.stats.cachedTokens, 2);
  mock.srv.close();
  mock = await mk(false);
  await saveConfig({ llm: { baseUrl: mock.baseUrl } });
  conv = await store.createConversation({ title: 'usage-estimated' });
  lastSnapshot = null;
  await runAgentTurn({ conversation: conv, content: 'hi', attachments: [], emit: (ev, data) => { if (ev === 'usage_update') lastSnapshot = data; } });
  assert.equal(conv.stats.estimated, true);
  assert.equal(lastSnapshot.usageSource, 'estimated');
  assert.match(lastSnapshot.billingNote, /不等同于.*账单/);
  mock.srv.close();
});
