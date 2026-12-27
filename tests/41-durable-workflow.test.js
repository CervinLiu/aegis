// P0-B durable workflow：20 步任务在进程中断、工具超时、网络中断后从 checkpoint 恢复；已完成/不可逆步骤不重复执行
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { useIsolatedEnv, sleep } from './helpers.js';

const iso = useIsolatedEnv('wh-durable-');
process.on('exit', () => iso.cleanup());

const S = await import('../server/p0/scheduler/index.js');
const k = S.schedulerKernel;
const { taskStore } = await import('../server/p0/durable-task.js');

let invDir = '';
function invFile() { return path.join(invDir, 'invocations.log'); }
function recordInv(id) { fs.appendFileSync(invFile(), id + '\n'); }
function invCounts() {
  const out = {};
  if (!fs.existsSync(invFile())) return out;
  for (const line of fs.readFileSync(invFile(), 'utf8').split('\n').filter(Boolean)) out[line] = (out[line] || 0) + 1;
  return out;
}

k.registry.registerJobType({
  name: 'stepjob', risk: 'L0', override: true,
  handler: async (args) => {
    recordInv(String(args.id));
    if (args.crash) {
      const flag = path.join(invDir, 'crash-flag');
      if (!fs.existsSync(flag)) {
        fs.writeFileSync(flag, '1');
        throw Object.assign(new Error('模拟进程退出（步骤执行中断）'), { name: 'SimulatedCrash', simulatedCrash: true });
      }
    }
    return { ok: true, output: `step-${args.id}`, data: { id: args.id } };
  },
});
k.registry.registerJobType({
  name: 'flakyNet', risk: 'L0', override: true,
  handler: async () => {
    recordInv('net');
    const flag = path.join(invDir, 'net-flag');
    if (!fs.existsSync(flag)) {
      fs.writeFileSync(flag, '1');
      throw new Error('网络中断：ECONNRESET（模拟）');
    }
    return { ok: true, output: 'network-ok' };
  },
});
k.registry.registerJobType({
  name: 'flakyTimeout', risk: 'L0', override: true,
  handler: async () => {
    recordInv('timeout');
    const flag = path.join(invDir, 'timeout-flag');
    if (!fs.existsSync(flag)) {
      fs.writeFileSync(flag, '1');
      await sleep(300);
    }
    return { ok: true, output: 'timeout-ok' };
  },
});

async function fresh() {
  const dir = fs.mkdtempSync(path.join(iso.base, 'ws-'));
  process.env.WH_WORKSPACE_ROOT = dir;
  invDir = path.join(dir, 'inv');
  fs.mkdirSync(invDir, { recursive: true });
  await k.resetForTests();
  k.paused = false;
  await k.init({});
  return dir;
}

test('20 步任务：进程中断 + 超时 + 网络中断后重启恢复；已完成/不可逆步骤不重复执行', async () => {
  const dir = await fresh();
  const steps = [];
  for (let i = 1; i <= 20; i += 1) {
    const id = `s${i}`;
    if (i === 6) steps.push({ id, type: 'stepjob', args: { id, crash: true }, dependsOn: ['s5'], irreversible: false });
    else if (i === 11) steps.push({ id, type: 'flakyNet', args: {}, dependsOn: ['s10'], retries: 1, retryDelayMs: 10 });
    else if (i === 12) steps.push({ id, type: 'flakyTimeout', args: {}, dependsOn: ['s11'], retries: 1, retryDelayMs: 10, timeoutMs: 80 });
    else steps.push({ id, type: 'stepjob', args: { id }, dependsOn: i === 1 ? [] : [`s${i - 1}`], irreversible: i <= 5 });
  }
  const sched = k.createSchedule({ title: 'durable-20', trigger: { type: 'manual' }, workflow: steps });
  await k.saveSchedules();
  const run1 = await k.runNowAwait(sched.id);
  await k.whenIdle({ timeoutMs: 5000 });
  assert.equal(run1.status, 'interrupted', JSON.stringify(run1.steps));
  assert.equal(run1.trigger, 'manual');
  assert.ok(run1.taskId, '运行应关联 durable task');
  let counts = invCounts();
  assert.deepEqual(Object.keys(counts).sort(), ['s1', 's2', 's3', 's4', 's5', 's6']);
  for (const id of ['s1', 's2', 's3', 's4', 's5', 's6']) assert.equal(counts[id], 1, `${id} 首次执行一次`);
  // 任务文件落盘：已完成步骤有 outputRef，中断步骤保持 running
  const taskFile = path.join(dir, 'tasks', `${run1.taskId}.json`);
  assert.ok(fs.existsSync(taskFile), 'durable task 文件应落盘');
  let task = JSON.parse(fs.readFileSync(taskFile, 'utf8'));
  assert.equal(task.status, 'interrupted');
  for (const id of ['s1', 's2', 's3', 's4', 's5']) {
    const st = task.steps.find((x) => x.id === id);
    assert.equal(st.status, 'success');
    assert.ok(st.outputRef, `${id} 应有输出产物引用`);
    assert.equal(st.irreversible, true);
  }
  assert.equal(task.steps.find((x) => x.id === 's6').status, 'running');
  assert.equal(task.steps.find((x) => x.id === 's7').status, 'pending');
  assert.ok(task.history.some((h) => h.reason === 'interrupted'));
  assert.ok(fs.existsSync(path.join(dir, task.steps.find((x) => x.id === 's1').outputRef)), '步骤产物文件应存在');

  // 模拟进程重启：重新 init 同一工作区，自动恢复中断任务
  await k.resetForTests();
  k.paused = false;
  const status = await k.init({});
  assert.equal(status.schedules, 1);
  await k.whenIdle({ timeoutMs: 30000 });
  const runs = k.listRuns({ scheduleId: sched.id });
  assert.equal(runs.length, 2, '应有一条中断运行和一条恢复运行');
  const resumed = runs.find((r) => r.trigger === 'resume');
  assert.ok(resumed, '应自动创建 resume 运行');
  assert.equal(resumed.status, 'success', JSON.stringify(resumed.steps.map((x) => [x.id, x.status, x.error])));
  assert.equal(resumed.resumeOf, run1.id);
  assert.deepEqual(resumed.reusedSteps.sort(), ['s1', 's2', 's3', 's4', 's5']);
  assert.ok(resumed.steps.filter((x) => ['s1', 's2', 's3', 's4', 's5'].includes(x.id)).every((x) => x.reused === true));
  // 步骤执行次数：已完成/不可逆步骤不重复；崩溃步骤重放一次；超时/网络各重试一次；其余一次
  counts = invCounts();
  for (const id of ['s1', 's2', 's3', 's4', 's5']) assert.equal(counts[id], 1, `${id} 不可重复执行`);
  assert.equal(counts.s6, 2, '中断时 running 的非不可逆步骤可重放');
  for (let i = 7; i <= 20; i += 1) if (i !== 11 && i !== 12) assert.equal(counts[`s${i}`], 1, `s${i} 执行一次`);
  assert.equal(counts.net, 2, '网络中断重试一次');
  assert.equal(counts.timeout, 2, '超时重试一次');
  // 最终任务状态与 checkpoint 历史
  task = JSON.parse(fs.readFileSync(taskFile, 'utf8'));
  assert.equal(task.status, 'success');
  assert.equal(task.steps.filter((x) => x.status === 'success').length, 20);
  assert.ok(task.history.some((h) => h.reason === 'resume'));
  assert.ok(task.history.some((h) => h.reason === 'step_end' && h.note === 'success'));
  const s6 = task.steps.find((x) => x.id === 's6');
  assert.equal(s6.attempts, 2);
  assert.equal(task.steps.find((x) => x.id === 's12').attempts, 2);
  const finalRun = k.listRuns({ scheduleId: sched.id }).find((r) => r.trigger === 'resume');
  assert.equal(finalRun.taskId, task.id);
});

test('中断时正在执行的不可逆步骤：重启后不自动重放，标记 needs_review 等待人工确认', async () => {
  await fresh();
  const s = k.createSchedule({
    title: 'uncertain-irreversible',
    trigger: { type: 'manual' },
    workflow: [
      { id: 'u1', type: 'stepjob', args: { id: 'u1', crash: true }, irreversible: true },
      { id: 'u2', type: 'stepjob', args: { id: 'u2' }, dependsOn: ['u1'] },
    ],
  });
  await k.saveSchedules();
  const r1 = await k.runNowAwait(s.id);
  await k.whenIdle({ timeoutMs: 5000 });
  assert.equal(r1.status, 'interrupted');
  assert.equal(invCounts().u1, 1);
  await k.resetForTests();
  k.paused = false;
  await k.init({});
  await k.whenIdle({ timeoutMs: 15000 });
  const runs = k.listRuns({ scheduleId: s.id });
  const resumed = runs.find((r) => r.trigger === 'resume');
  assert.ok(resumed);
  assert.equal(resumed.status, 'needs_review', JSON.stringify(resumed.steps));
  assert.match(String(resumed.error), /不可逆|人工/);
  assert.equal(invCounts().u1, 1, '不确定的不可逆步骤不得自动重放');
  assert.equal(invCounts().u2, undefined, '依赖未成功，后续步骤不应执行');
  const task = taskStore.load(resumed.taskId);
  assert.equal(task.status, 'needs_review');
  assert.equal(task.steps.find((x) => x.id === 'u1').status, 'needs_review');
});
