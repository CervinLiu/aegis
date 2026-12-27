// C22/C23/C27/C31/C32/C33 遗留低危项回归：浏览器并发锁、ffmpeg 超时清理、进程树终止、审计脱敏、EnumWindows/单进程等待
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { useIsolatedEnv, sleep } from './helpers.js';

const iso = useIsolatedEnv('wh-lowrisk-');
process.on('exit', () => iso.cleanup());

test('C22 浏览器页面操作串行队列：并发调用按序执行且不重叠', async () => {
  const browser = await import('../server/tools/browser.js');
  const events = [];
  let active = 0;
  let maxActive = 0;
  const p1 = browser.runPageExclusive(async () => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    events.push('a-start');
    await sleep(120);
    events.push('a-end');
    active -= 1;
    return 1;
  });
  const p2 = browser.runPageExclusive(async () => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    events.push('b-start');
    await sleep(10);
    events.push('b-end');
    active -= 1;
    return 2;
  });
  assert.deepEqual(await Promise.all([p1, p2]), [1, 2]);
  assert.equal(maxActive, 1, '同一时刻只允许一个页面操作');
  assert.deepEqual(events, ['a-start', 'a-end', 'b-start', 'b-end']);
});

test('C23 ffmpeg 超时：可区分超时、清理半截输出文件', async () => {
  const bin = path.join(iso.base, 'fake-ffmpeg.sh');
  fs.writeFileSync(bin, '#!/bin/sh\nout=""\nfor a in "$@"; do out="$a"; done\necho partial > "$out"\nsleep 5\n', { mode: 0o755 });
  const old = process.env.WH_FFMPEG_PATH;
  process.env.WH_FFMPEG_PATH = bin;
  try {
    const media = await import('../server/p0/media.js');
    const out = path.join(iso.base, 'out.mp4');
    let err = null;
    try {
      await media.ffmpeg(['-y', '-i', 'in', out], { timeoutMs: 400 });
    } catch (e) {
      err = e;
    }
    assert.ok(err, '超时应抛错');
    assert.match(String(err.message), /超时/);
    assert.equal(fs.existsSync(out), false, '超时留下的半截输出应被清理');
  } finally {
    if (old === undefined) delete process.env.WH_FFMPEG_PATH;
    else process.env.WH_FFMPEG_PATH = old;
  }
});

test('C27 进程树超时终止：超时明确区分，子进程（孙进程）一并终止', async () => {
  const { runProcess } = await import('../server/p0/process.js');
  const marker = path.join(iso.base, 'grandchild.pid');
  const r = await runProcess('/bin/sh', ['-c', `sleep 30 & echo $! > ${marker}; wait`], { timeoutMs: 350 });
  assert.equal(r.timedOut, true);
  assert.equal(r.ok, false);
  await sleep(150);
  const pid = Number(fs.readFileSync(marker, 'utf8').trim());
  assert.ok(pid > 0);
  let alive = true;
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    try {
      process.kill(pid, 0);
      await sleep(80);
    } catch {
      alive = false;
      break;
    }
  }
  assert.equal(alive, false, '孙进程应随进程组一起被终止');
  // 正常命令仍应成功且输出完整
  const ok = await runProcess('/bin/sh', ['-c', 'echo hello; echo err >&2'], { timeoutMs: 2000 });
  assert.equal(ok.ok, true);
  assert.match(ok.stdout, /hello/);
  assert.match(ok.stderr, /err/);
});

test('C31 审计日志：覆盖新动作并脱敏 text/script/password，保留长度与哈希', async () => {
  const { auditLog, auditLogPath } = await import('../server/p0/audit-log.js');
  auditLog('unit_test', { text: 'SECRET-INPUT-123', script: 'fetch("/x")', password: 'p@ss', input: { type: 'type', text: 'hello' }, ok: true }, { source: 'test' });
  const raw = fs.readFileSync(auditLogPath(), 'utf8').trim().split('\n');
  const last = JSON.parse(raw[raw.length - 1]);
  assert.equal(last.action, 'unit_test');
  assert.equal(last.ok, true);
  assert.equal(last.text.redacted, true);
  assert.equal(last.text.length, 'SECRET-INPUT-123'.length);
  assert.match(last.text.sha256_12, /^[0-9a-f]{12}$/);
  assert.equal(last.script.redacted, true);
  assert.equal(last.password.redacted, true);
  assert.equal(last.input.text.redacted, true);
  assert.ok(!raw[raw.length - 1].includes('SECRET-INPUT-123'));
  assert.ok(!raw[raw.length - 1].includes('p@ss'));
});

test('C32/C33 窗口枚举与等待：使用 EnumWindows + Cloaked 过滤，非 Windows 快速返回', async () => {
  const windows = await import('../server/p0/windows.js');
  const script = windows.windowEnumScript();
  assert.match(script, /EnumWindows/);
  assert.match(script, /IsWindowVisible/);
  assert.match(script, /DwmGetWindowAttribute/);
  assert.ok(!/Get-Process -ErrorAction SilentlyContinue \| Where-Object \{ \$_.MainWindowHandle -ne 0 \}/.test(script));
  const r = await windows.waitForWindowWin('记事本', { timeoutMs: 1000 });
  assert.equal(r.ok, false);
  const computer = await import('../server/p0/computer.js');
  const w = await computer.waitForWindow('不存在的窗口', { timeoutMs: 300 });
  assert.equal(w.ok, false);
  const log = fs.readFileSync((await import('../server/p0/audit-log.js')).auditLogPath(), 'utf8');
  assert.match(log, /"action":"wait_window"/);
});
