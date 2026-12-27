// 调度内核/框架/注册：cron、触发器、工作流 DAG、重试超时、并发优先级、事件、持久化、受信扩展、安全边界、API/工具
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { useIsolatedEnv, sleep, startTestServer, apiFetch } from './helpers.js';

const iso = useIsolatedEnv('wh-sched-');
process.on('exit', () => iso.cleanup());

const S = await import('../server/p0/scheduler/index.js');
const { nextCronTime, cronMatches, parseCron } = await import('../server/p0/scheduler/cron.js');
const { normalizeTrigger, normalizeSteps } = await import('../server/p0/scheduler/engine.js');
const k = S.schedulerKernel;

async function freshKernel() {
  const dir = fs.mkdtempSync(path.join(iso.base, 'ws-'));
  process.env.WH_WORKSPACE_ROOT = dir;
  await k.resetForTests();
  k.paused = false;
  await k.init({});
  return { dir };
}

k.registry.registerJobType({ name: 'echo', risk: 'L1', override: true, handler: async (args) => ({ ok: true, output: `E:${args.msg ?? ''}` }) });
k.registry.registerJobType({ name: 'add', risk: 'L1', override: true, handler: async (args) => ({ ok: true, output: Number(args.a) + Number(args.b), data: { sum: Number(args.a) + Number(args.b) } }) });
k.registry.registerJobType({ name: 'slow', risk: 'L0', override: true, handler: async (args, ctx) => { await sleep(Number(args.ms) || 200); return { ok: true, output: 'slow-done' }; } });
let flakyCount = 0;
k.registry.registerJobType({ name: 'flaky', risk: 'L0', override: true, handler: async () => { flakyCount += 1; if (flakyCount < 2) throw new Error('boom'); return { ok: true, output: 'recovered' }; } });
k.registry.registerJobType({ name: 'failjob', risk: 'L0', override: true, handler: async () => ({ ok: false, output: 'bad', error: '故意失败' }) });
let activeTrack = 0;
let maxTrack = 0;
k.registry.registerJobType({ name: 'track', risk: 'L0', override: true, handler: async (args) => { activeTrack += 1; maxTrack = Math.max(maxTrack, activeTrack); await sleep(Number(args.ms) || 50); activeTrack -= 1; return { ok: true, output: String(args.tag || '') }; } });

test('cron 解析与下一次触发时间（*/5、工作日、每月、别名、非法表达式）', () => {
  const at = (y, mo, d, h, mi) => new Date(y, mo - 1, d, h, mi, 0, 0).getTime();
  assert.equal(nextCronTime('*/5 * * * *', at(2026, 1, 2, 10, 2)), at(2026, 1, 2, 10, 5));
  assert.equal(nextCronTime('0 9 * * 1-5', at(2026, 1, 2, 10, 0)), at(2026, 1, 5, 9, 0), '周五 10 点后下一次应为周一 9 点');
  assert.equal(nextCronTime('30 8 1 * *', at(2026, 1, 2, 0, 0)), at(2026, 2, 1, 8, 30));
  assert.equal(nextCronTime('@daily', at(2026, 1, 2, 10, 0)), at(2026, 1, 3, 0, 0));
  assert.equal(cronMatches(parseCron('15 10 * * 1-5'), new Date(2026, 0, 2, 10, 15)), true);
  assert.equal(cronMatches(parseCron('15 10 * * 1-5'), new Date(2026, 0, 3, 10, 15)), false);
  for (const bad of ['', '* * *', '60 * * * *', '* 24 * * *', 'abc', '*/0 * * * *', '@nope']) {
    assert.throws(() => parseCron(bad), /cron|别名|字段|范围|步长/, bad);
  }
});

test('触发器规范化：旧 everyMin、cron 字符串、once ISO、manual、event 与非法输入', () => {
  assert.deepEqual(normalizeTrigger({ everyMin: 2 }), { type: 'interval', everyMs: 120000 });
  assert.deepEqual(normalizeTrigger({ trigger: '0 8 * * *' }), { type: 'cron', expr: '0 8 * * *' });
  assert.deepEqual(normalizeTrigger({ trigger: '5000' }), { type: 'interval', everyMs: 5000 });
  const once = normalizeTrigger({ trigger: { type: 'once', at: '2026-12-31T00:00:00+08:00' } });
  assert.equal(once.type, 'once');
  assert.ok(once.at > 0);
  assert.equal(normalizeTrigger({}).type, 'manual');
  assert.equal(normalizeTrigger({ event: 'file.updated', filter: { a: 1 } }).event, 'file.updated');
  assert.throws(() => normalizeTrigger({ trigger: { type: 'event' } }), /事件名/);
  assert.throws(() => normalizeTrigger({ trigger: { type: 'interval', everyMs: 1 } }), /everyMs/);
  assert.throws(() => normalizeTrigger({ trigger: { type: 'cron', expr: 'bad' } }));
});

test('内核：interval 到点触发、下次时间推进、运行历史与持久化恢复', async () => {
  const { dir } = await freshKernel();
  const s = k.createSchedule({ title: 'echo-interval', trigger: { type: 'interval', everyMs: 1000 }, job: { type: 'echo', args: { msg: 'tick' } } });
  const firstNext = s.nextAt;
  await k.tick(firstNext + 1);
  await k.whenIdle();
  const runs = k.listRuns({ scheduleId: s.id });
  assert.equal(runs.length, 1);
  assert.equal(runs[0].status, 'success');
  assert.equal(runs[0].output, 'E:tick');
  assert.ok(s.nextAt > firstNext, '下次触发时间应推进');
  const disk = JSON.parse(fs.readFileSync(path.join(dir, 'config', 'schedules.json'), 'utf8'));
  assert.equal(disk.version, 2);
  assert.equal(disk.schedules.length, 1);
  await k.saveRuns();
  // 重新加载（模拟重启）
  await k.resetForTests();
  k.paused = false;
  await k.init({});
  const restored = k.schedules.get(s.id);
  assert.ok(restored, '重启后应恢复计划');
  assert.equal(restored.steps[0].type, 'echo');
  const restoredRuns = k.listRuns({ scheduleId: s.id });
  assert.equal(restoredRuns.length, 1);
  assert.equal(restoredRuns[0].output, 'E:tick');
});

test('一次性触发：到点运行一次后 nextAt 清空；旧版 schedules.json 自动迁移', async () => {
  const { dir } = await freshKernel();
  const at = Date.now() + 20;
  const s = k.createSchedule({ title: 'once', trigger: { type: 'once', at }, job: { type: 'echo', args: { msg: 'once' } } });
  assert.equal(s.nextAt, at);
  await k.tick(at + 1);
  await k.whenIdle();
  assert.equal(k.listRuns({ scheduleId: s.id }).filter((r) => r.status === 'success').length, 1);
  assert.equal(k.schedules.get(s.id).nextAt, null);
  await k.tick(at + 2000);
  await k.whenIdle();
  assert.equal(k.listRuns({ scheduleId: s.id }).length, 1, '一次性计划不应重复执行');
  // 旧格式迁移
  const legacyDir = fs.mkdtempSync(path.join(iso.base, 'legacy-'));
  fs.mkdirSync(path.join(legacyDir, 'config'), { recursive: true });
  fs.writeFileSync(path.join(legacyDir, 'config', 'schedules.json'), JSON.stringify({ schedules: [{ id: 'sch_old', title: '旧任务', prompt: '旧提示词', everyMin: 5, nextAt: Date.now() + 60000, lastAt: 0, lastStatus: 'ok' }] }));
  process.env.WH_WORKSPACE_ROOT = legacyDir;
  await k.resetForTests();
  await k.init({});
  const old = k.schedules.get('sch_old');
  assert.ok(old);
  assert.equal(old.trigger.type, 'interval');
  assert.equal(old.trigger.everyMs, 300000);
  assert.equal(old.steps[0].type, 'agent_prompt');
  assert.equal(old.steps[0].args.prompt, '旧提示词');
  assert.equal(k.publicSchedule(old).everyMin, 5);
});

test('工作流 DAG：依赖顺序、模板变量、失败传播跳过；循环依赖被拒绝', async () => {
  await freshKernel();
  const wf = k.createSchedule({
    title: 'dag',
    trigger: { type: 'manual' },
    workflow: [
      { id: 'a', type: 'add', args: { a: 2, b: 3 } },
      { id: 'b', type: 'echo', args: { msg: '${steps.a.output}-B' }, dependsOn: ['a'] },
      { id: 'c', type: 'echo', args: { msg: '${steps.b.output}-C' }, dependsOn: ['b'] },
      { id: 'd', type: 'echo', args: { msg: 'indep' }, dependsOn: [] },
    ],
  });
  const run = await k.runNowAwait(wf.id);
  assert.equal(run.status, 'success');
  assert.equal(run.steps.find((s) => s.id === 'a').output, 5);
  assert.equal(run.steps.find((s) => s.id === 'b').output, 'E:5-B');
  assert.equal(run.steps.find((s) => s.id === 'c').output, 'E:E:5-B-C');
  assert.equal(run.steps.find((s) => s.id === 'd').status, 'success');
  assert.ok(run.steps.findIndex((s) => s.id === 'a') < run.steps.findIndex((s) => s.id === 'b'));

  const bad = k.createSchedule({
    title: 'fail-dag',
    trigger: { type: 'manual' },
    workflow: [
      { id: 'ok', type: 'echo', args: { msg: 'start' } },
      { id: 'bad', type: 'failjob', dependsOn: ['ok'] },
      { id: 'after', type: 'echo', args: { msg: 'never' }, dependsOn: ['bad'] },
    ],
  });
  const failRun = await k.runNowAwait(bad.id);
  assert.equal(failRun.status, 'failed');
  assert.equal(failRun.steps.find((s) => s.id === 'bad').status, 'failed');
  assert.equal(failRun.steps.find((s) => s.id === 'after').status, 'skipped');
  assert.match(failRun.error, /故意失败/);

  assert.throws(() => k.createSchedule({ title: 'cycle', trigger: { type: 'manual' }, workflow: [{ id: 'x', type: 'echo', args: {}, dependsOn: ['y'] }, { id: 'y', type: 'echo', args: {}, dependsOn: ['x'] }] }), /循环/);
  assert.throws(() => k.createSchedule({ title: 'nope', trigger: { type: 'manual' }, job: { type: 'not_a_job' } }), /未注册/);
  // normalizeSteps 简写
  assert.equal(normalizeSteps({ prompt: 'hi' })[0].type, 'agent_prompt');
  assert.equal(normalizeSteps({ type: 'echo', args: { msg: 'x' } })[0].id, 'main');
  assert.throws(() => normalizeSteps({}), /缺少任务定义/);
});

test('重试（指数退避）与超时：失败重试后成功、超时归类为 timeout；取消运行', async () => {
  await freshKernel();
  flakyCount = 0;
  const s = k.createSchedule({ title: 'retry', trigger: { type: 'manual' }, job: { type: 'flaky' }, retries: 2, retryDelayMs: 10 });
  const r = await k.runNowAwait(s.id);
  assert.equal(r.status, 'success');
  assert.equal(r.attempts, 2);
  assert.equal(r.output, 'recovered');

  const slow = k.createSchedule({ title: 'timeout', trigger: { type: 'manual' }, job: { type: 'slow', args: { ms: 250 } }, timeoutMs: 60 });
  const tr = await k.runNowAwait(slow.id);
  assert.equal(tr.status, 'failed');
  assert.equal(tr.timedOut, true);
  assert.equal(tr.steps[0].status, 'timeout');
  assert.match(tr.steps[0].error, /超时/);
  assert.ok(tr.durationMs < 2000, '超时应及时结束');

  const long = k.createSchedule({ title: 'cancel', trigger: { type: 'manual' }, job: { type: 'slow', args: { ms: 3000 } }, timeoutMs: 5000 });
  const run = k.runNow(long.id);
  await sleep(60);
  const cancel = k.cancelRun(run.id);
  assert.equal(cancel.ok, true);
  await k.whenIdle({ timeoutMs: 8000 });
  const cr = k.runById.get(run.id);
  assert.ok(['cancelled', 'failed'].includes(cr.status));
  assert.equal(cr.status, 'cancelled');
});

test('并发限制与优先级：同一计划最多 1 个并发、全局并发上限、高优先级先执行', async () => {
  await freshKernel();
  k.config.maxConcurrent = 2;
  k.config.defaultTimeoutMs = 5000;
  activeTrack = 0;
  maxTrack = 0;
  // 同一计划 3 个手动运行：maxConcurrent 默认 1
  const s = k.createSchedule({ title: 'serial', trigger: { type: 'manual' }, job: { type: 'track', args: { ms: 60, tag: 's' } } });
  const r1 = k.runNow(s.id);
  const r2 = k.runNow(s.id);
  const r3 = k.runNow(s.id);
  await k.whenIdle({ timeoutMs: 8000 });
  assert.equal(maxTrack, 1, '同一计划默认串行');
  for (const r of [r1, r2, r3]) assert.equal(k.runById.get(r.id).status, 'success');
  // 优先级：全局并发 1，先放 blocker，再排 low(0) 与 high(10)
  maxTrack = 0;
  k.config.maxConcurrent = 1;
  const blocker = k.createSchedule({ title: 'blocker', trigger: { type: 'manual' }, job: { type: 'slow', args: { ms: 120 } } });
  const low = k.createSchedule({ title: 'low', trigger: { type: 'manual' }, priority: 0, job: { type: 'track', args: { ms: 20, tag: 'low' } } });
  const high = k.createSchedule({ title: 'high', trigger: { type: 'manual' }, priority: 10, job: { type: 'track', args: { ms: 20, tag: 'high' } } });
  const b = k.runNow(blocker.id);
  await sleep(15);
  const l = k.runNow(low.id);
  const h = k.runNow(high.id);
  assert.equal(k.queue.length, 2, '应有 2 个排队运行');
  await k.whenIdle({ timeoutMs: 8000 });
  const hRun = k.runById.get(h.id);
  const lRun = k.runById.get(l.id);
  assert.ok(hRun.startedAt <= lRun.startedAt, '高优先级应先执行');
  assert.equal(k.runById.get(b.id).status, 'success');
  assert.equal(maxTrack, 1, '全局并发上限 1');
});

test('事件触发与过滤、事件链（emit_event 任务）；事件名称与 payload 匹配', async () => {
  await freshKernel();
  const s = k.createSchedule({ title: 'on-file', trigger: { type: 'event', event: 'file.updated', filter: { source: 'watcher', kind: { equals: 'md' } } }, job: { type: 'echo', args: { msg: '${payload.name}' } } });
  let r = await k.emitEvent('file.updated', { source: 'watcher', kind: 'txt', name: 'skip' });
  assert.equal(r.triggered.length, 0);
  r = await k.emitEvent('file.updated', { source: 'watcher', kind: 'md', name: 'a.md' });
  assert.equal(r.triggered.length, 1);
  await k.whenIdle();
  assert.equal(k.listRuns({ scheduleId: s.id })[0].output, 'E:a.md');

  const chainA = k.createSchedule({ title: 'chain-a', trigger: { type: 'manual' }, job: { type: 'emit_event', args: { event: 'chain.done', payload: { v: 42 } } } });
  const chainB = k.createSchedule({ title: 'chain-b', trigger: { type: 'event', event: 'chain.done' }, job: { type: 'echo', args: { msg: 'v=${payload.v}' } } });
  await k.runNowAwait(chainA.id);
  await sleep(50);
  await k.whenIdle();
  const bRun = k.listRuns({ scheduleId: chainB.id })[0];
  assert.ok(bRun, '事件链应触发下游计划');
  assert.equal(bRun.status, 'success');
  assert.equal(bRun.output, 'E:v=42');
});

test('受信扩展注册：未信任工作区不加载；信任后注册任务/触发器/事件监听；reload 生效', async () => {
  const { dir } = await freshKernel();
  const marker = path.join(dir, 'ext-event.json');
  fs.mkdirSync(path.join(dir, 'AGENTS.md') ? path.dirname(path.join(dir, 'AGENTS.md')) : dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'AGENTS.md'), '本地规则\n', 'utf8');
  fs.mkdirSync(path.join(dir, 'scheduler-extensions'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'scheduler-extensions', 'demo.mjs'), `import fs from 'node:fs';
export default function register(api) {
  api.registerJobType({ name: 'ext_upper', risk: 'L1', title: '扩展转大写', handler: async (args) => ({ ok: true, output: String(args.text || '').toUpperCase() }) });
  api.registerTriggerType('every_two', { description: '每两次', nextAt: (t, from) => from + 2000 });
  api.on('ext.ping', async (payload) => { fs.writeFileSync(${JSON.stringify(marker)}, JSON.stringify(payload)); });
}
`, 'utf8');
  // 未信任：扩展不加载
  let info = await k.loadExtensions();
  assert.equal(info.trusted, false);
  assert.equal(k.registry.getJobType('ext_upper'), null);
  assert.ok(info.skipped.some((x) => x.includes('未信任')));
  // 信任后加载
  const trust = await import('../server/p0/trust.js');
  await trust.setTrust(true);
  info = await k.loadExtensions();
  assert.equal(info.trusted, true);
  assert.ok(info.loaded.some((l) => l.file === 'demo.mjs'));
  assert.ok(k.registry.getJobType('ext_upper'));
  assert.ok(k.registry.triggerTypes.has('every_two'));
  const s = k.createSchedule({ title: 'ext-sched', trigger: { type: 'every_two' }, job: { type: 'ext_upper', args: { text: 'hello' } } });
  assert.ok(s.nextAt > Date.now());
  await k.tick(s.nextAt + 1);
  await k.whenIdle();
  assert.equal(k.listRuns({ scheduleId: s.id })[0].output, 'HELLO');
  await k.emitEvent('ext.ping', { z: 1 });
  assert.equal(JSON.parse(fs.readFileSync(marker, 'utf8')).z, 1);
});

test('安全边界：tool_call 默认只放行 L0/L1、L2/L3 需 allowRisk、shell 需 allowUnsafe', async () => {
  await freshKernel();
  // L1 写文件允许
  const w = k.createSchedule({ title: 'tool-write', trigger: { type: 'manual' }, job: { type: 'tool_call', args: { tool: 'write_text_file', args: { path: 'workspace/sched-write.txt', content: 'from scheduler' } } } });
  const wr = await k.runNowAwait(w.id);
  assert.equal(wr.status, 'success');
  assert.equal(fs.readFileSync(path.join(iso.dataDir, 'workspace', 'sched-write.txt'), 'utf8'), 'from scheduler');
  // L2 工具默认拒绝
  const m = k.createSchedule({ title: 'tool-del', trigger: { type: 'manual' }, job: { type: 'tool_call', args: { tool: 'delete_file', args: { path: 'workspace/nope.txt' } } } });
  const mr = await k.runNowAwait(m.id);
  assert.equal(mr.status, 'failed');
  assert.match(mr.error, /风险/);
  // L3 工具即使 allowRisk=L3 但未 allowUnsafe 也拒绝
  const del3 = k.createSchedule({ title: 'tool-del3', trigger: { type: 'manual' }, allowRisk: 'L3', job: { type: 'tool_call', args: { tool: 'delete_file', args: { path: 'workspace/sched-write.txt' } } } });
  const d3 = await k.runNowAwait(del3.id);
  assert.equal(d3.status, 'failed');
  assert.match(d3.error, /高风险/);
  // shell 无 allowUnsafe 创建被拒；有 allowUnsafe 可运行
  assert.throws(() => k.createSchedule({ title: 'sh', trigger: { type: 'manual' }, job: { type: 'shell', args: { command: 'echo hi' } } }), /allowUnsafe/);
  const sh = k.createSchedule({ title: 'sh-ok', trigger: { type: 'manual' }, allowUnsafe: true, job: { type: 'shell', args: { command: 'echo hi-scheduler' } } });
  const shr = await k.runNowAwait(sh.id);
  assert.equal(shr.status, 'success');
  assert.match(shr.output, /hi-scheduler/);
});

test('HTTP API：计划 CRUD、手动运行、状态/历史/任务类型、事件、旧版 API 兼容、reload-extensions', async (t) => {
  const requests = [];
  const mock = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      let body = {};
      try { body = JSON.parse(raw || '{}'); } catch { /* ignore */ }
      requests.push(body);
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: '调度回答完成' }, finish_reason: null }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 4, completion_tokens: 4 } })}\n\n`);
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise((r) => mock.listen(0, '127.0.0.1', r));
  mock.unref();
  t.after(() => mock.close());
  const s = await startTestServer();
  t.after(() => s.stop());
  await apiFetch(s, '/api/config', { method: 'POST', body: JSON.stringify({ llm: { provider: 'custom', protocol: 'openai', baseUrl: `http://127.0.0.1:${mock.address().port}/v1`, apiKey: 'k', model: 'm' }, agent: { planMode: false, autoApprove: false } }) });

  const st = await apiFetch(s, '/api/scheduler/status');
  assert.equal(st.status, 200);
  assert.ok(st.data.jobTypes.some((j) => j.name === 'agent_prompt'));
  assert.ok(st.data.triggerTypes.some((t) => t.name === 'cron'));
  const jt = await apiFetch(s, '/api/scheduler/job-types');
  assert.ok(jt.data.jobTypes.some((j) => j.name === 'tool_call'));

  // 创建 agent_prompt 计划并手动运行
  const created = await apiFetch(s, '/api/schedules', { method: 'POST', body: JSON.stringify({ title: 'api-agent', trigger: { type: 'manual' }, job: { type: 'agent_prompt', args: { prompt: 'API 调度测试' } } }) });
  assert.equal(created.status, 200, JSON.stringify(created.data));
  const id = created.data.id;
  assert.equal(created.data.schedule.steps[0].type, 'agent_prompt');
  const runRes = await apiFetch(s, `/api/schedules/${id}/run`, { method: 'POST', body: '{}' });
  assert.equal(runRes.status, 202);
  const runId = runRes.data.runId;
  const deadline = Date.now() + 8000;
  let run = null;
  while (Date.now() < deadline) {
    const rr = await apiFetch(s, `/api/schedules/${id}/runs`);
    run = rr.data.runs.find((r) => r.id === runId);
    if (run && !['queued', 'running'].includes(run.status)) break;
    await sleep(100);
  }
  assert.equal(run?.status, 'success', JSON.stringify(run));
  assert.equal(run.output, '调度回答完成');
  assert.equal(requests.length, 1);
  const convList = await apiFetch(s, '/api/conversations');
  assert.ok(Array.isArray(convList.data.items) && convList.data.items.length >= 1, '调度 agent_prompt 应创建会话');
  assert.ok(convList.data.items.some((c) => /API 调度|定时任务/.test(String(c.title || ''))));

  // 更新 / 暂停 / 恢复 / 删除
  let up = await apiFetch(s, `/api/schedules/${id}`, { method: 'PATCH', body: JSON.stringify({ title: 'renamed' }) });
  assert.equal(up.data.schedule.title, 'renamed');
  let p = await apiFetch(s, `/api/schedules/${id}/pause`, { method: 'POST', body: '{}' });
  assert.equal(p.data.enabled, false);
  let rsm = await apiFetch(s, `/api/schedules/${id}/resume`, { method: 'POST', body: '{}' });
  assert.equal(rsm.data.enabled, true);

  // 事件触发计划
  const ev = await apiFetch(s, '/api/schedules', { method: 'POST', body: JSON.stringify({ title: 'api-event', trigger: { type: 'event', event: 'demo.event', filter: { k: 1 } }, job: { type: 'notify', args: { message: 'k=${payload.k}' } } }) });
  assert.equal(ev.status, 200, JSON.stringify(ev.data));
  const emit = await apiFetch(s, '/api/scheduler/emit', { method: 'POST', body: JSON.stringify({ event: 'demo.event', payload: { k: 1 } }) });
  assert.equal(emit.data.triggered.length, 1);
  await sleep(250);
  let evRuns = null;
  const evDeadline = Date.now() + 4000;
  while (Date.now() < evDeadline) {
    evRuns = await apiFetch(s, `/api/schedules/${ev.data.id}/runs`);
    if (evRuns.data.runs[0] && !['queued', 'running'].includes(evRuns.data.runs[0].status)) break;
    await sleep(80);
  }
  assert.equal(evRuns.data.runs[0].status, 'success');
  assert.match(evRuns.data.runs[0].output, /k=1/);

  // 旧版 API 兼容：prompt + everyMin
  const legacy = await apiFetch(s, '/api/schedules', { method: 'POST', body: JSON.stringify({ title: 'legacy', prompt: '旧版提示词', everyMin: 10 }) });
  assert.equal(legacy.status, 200, JSON.stringify(legacy.data));
  assert.equal(legacy.data.schedule.trigger.type, 'interval');
  assert.equal(legacy.data.schedule.trigger.everyMs, 600000);
  assert.equal(legacy.data.schedule.everyMin, 10);

  const del = await apiFetch(s, `/api/schedules/${id}`, { method: 'DELETE' });
  assert.equal(del.data.ok, true);
  const rel = await apiFetch(s, '/api/scheduler/reload-extensions', { method: 'POST', body: '{}' });
  assert.equal(rel.status, 200);
  assert.ok(rel.data.extensions);
});

test('调度工具：schedule_create/register/list/run/runs/update/delete/pause 与 scheduler_status/event_emit', async () => {
  await freshKernel();
  const { executeTool } = await import('../server/tools/index.js');
  let r = await executeTool('scheduler_status', {});
  assert.equal(r.ok, true);
  assert.match(r.result, /调度器/);
  r = await executeTool('scheduler_job_types', {});
  assert.match(r.result, /agent_prompt/);
  assert.match(r.result, /tool_call/);
  r = await executeTool('schedule_create', { title: 'tool-sched', trigger: { type: 'interval', everyMs: 5000 }, job: { type: 'echo', args: { msg: 'from-tool' } } });
  assert.equal(r.ok, true, r.result);
  const id = r.data.id;
  r = await executeTool('schedule_register', { key: 'idem-key', title: 'idem', trigger: { type: 'manual' }, job: { type: 'echo', args: { msg: 'v1' } } });
  const keyId = r.data.id;
  assert.equal(r.data.key, 'idem-key');
  r = await executeTool('schedule_register', { key: 'idem-key', title: 'idem2', trigger: { type: 'manual' }, job: { type: 'echo', args: { msg: 'v2' } } });
  assert.equal(r.data.id, keyId, '相同 key 应更新而不是新建');
  assert.equal(r.data.title, 'idem2');
  r = await executeTool('schedule_list', {});
  assert.match(r.result, /tool-sched/);
  r = await executeTool('schedule_run', { id });
  assert.equal(r.ok, true);
  await k.whenIdle();
  r = await executeTool('schedule_runs', { scheduleId: id });
  assert.match(r.result, /E:from-tool/);
  r = await executeTool('schedule_update', { id, title: 'tool-sched-2' });
  assert.equal(r.ok, true);
  assert.equal(r.data.title, 'tool-sched-2');
  r = await executeTool('schedule_pause', { id, paused: true });
  assert.equal(r.ok, true);
  r = await executeTool('schedule_pause', { id, paused: false });
  assert.equal(r.ok, true);
  r = await executeTool('schedule_cancel_run', { runId: 'run_nonexistent' });
  assert.equal(r.ok, false);
  r = await executeTool('schedule_delete', { id });
  assert.equal(r.ok, true);
  r = await executeTool('scheduler_event_emit', { event: 'tool.event', payload: { x: 1 } });
  assert.equal(r.ok, true);
});
