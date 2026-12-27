// v0.9.18+ 媒体二进制诊断：可执行/不可执行自动修复/架构不匹配/缺失/未知架构
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { useIsolatedEnv } from './helpers.js';

const iso = useIsolatedEnv('wh-mediabin-');
process.on('exit', () => iso.cleanup());

function elfHeader(machine) {
  const b = Buffer.alloc(64);
  b[0] = 0x7f; b[1] = 0x45; b[2] = 0x4c; b[3] = 0x46; // ELF
  b[4] = 2; b[5] = 1; b[6] = 1; // 64-bit little endian
  b.writeUInt16LE(machine, 18);
  return b;
}

test('inspectBinary：缺失/不可执行/架构不匹配/可执行；可修复执行位', async () => {
  const m = await import('../server/p0/media.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wh-bin-'));
  const hostArchMachine = { x64: 0x3e, arm64: 0xb7, arm: 0x28, ia32: 0x03 }[process.arch];
  const otherMachine = process.arch === 'x64' ? 0xb7 : 0x3e;
  // 缺失
  let r = m.inspectBinary(path.join(dir, 'missing-ffmpeg'));
  assert.equal(r.exists, false);
  assert.equal(r.status, 'missing');
  // 非二进制文本（未知架构）但可执行 → 交给探针验证，不按架构判死
  const script = path.join(dir, 'fake-ffmpeg');
  fs.writeFileSync(script, '#!/bin/sh\necho fake\n');
  if (process.platform !== 'win32') fs.chmodSync(script, 0o644);
  r = m.inspectBinary(script, { tryRepair: false });
  assert.equal(r.status, 'not_executable');
  assert.equal(r.executable, false);
  assert.equal(r.mode, '0644');
  assert.equal(m.readBinaryArch(script), 'unknown');
  // 自动修复（POSIX）；Windows 无 x 位
  r = m.inspectBinary(script, { tryRepair: true });
  if (process.platform !== 'win32') {
    assert.equal(r.executable, true);
    assert.equal(r.repaired, true);
    assert.equal(r.status, 'ok');
  } else {
    assert.equal(r.executable, true);
  }
  // 架构不匹配
  if (hostArchMachine && otherMachine !== hostArchMachine) {
    const wrong = path.join(dir, 'wrong-arch');
    fs.writeFileSync(wrong, elfHeader(otherMachine));
    if (process.platform !== 'win32') fs.chmodSync(wrong, 0o755);
    r = m.inspectBinary(wrong, { tryRepair: false });
    assert.equal(r.arch, otherMachine === 0xb7 ? 'aarch64' : 'x86_64');
    assert.equal(r.compatible, false);
    assert.equal(r.status, 'arch_mismatch');
    assert.match(r.note, /架构/);
    // 架构匹配
    const good = path.join(dir, 'right-arch');
    fs.writeFileSync(good, elfHeader(hostArchMachine));
    if (process.platform !== 'win32') fs.chmodSync(good, 0o755);
    r = m.inspectBinary(good, { tryRepair: false });
    assert.equal(r.compatible, true);
    if (process.platform !== 'win32') assert.equal(r.status, 'ok');
  }
});

test('mediaBinaryInfo：WH_FFMPEG_PATH 指向无执行位的文件时可自动修复并可用；缺失文件仍回落依赖', async () => {
  const m = await import('../server/p0/media.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wh-bin2-'));
  const fake = path.join(dir, 'ffmpeg');
  fs.writeFileSync(fake, '#!/bin/sh\nexit 0\n');
  if (process.platform !== 'win32') fs.chmodSync(fake, 0o644);
  const old = process.env.WH_FFMPEG_PATH;
  process.env.WH_FFMPEG_PATH = fake;
  try {
    const info = m.mediaBinaryInfo('ffmpeg');
    assert.equal(info.path, fake);
    assert.equal(info.status, 'ok');
    if (process.platform !== 'win32') {
      assert.equal(info.executable, true);
      assert.equal(info.repaired, true);
      assert.match(info.mode, /^0[0-7]{3}$/);
    }
    assert.equal(info.arch, 'unknown');
    assert.match(info.expectedArch, /x86_64|aarch64|arm|x86/);
  } finally {
    if (old === undefined) delete process.env.WH_FFMPEG_PATH; else process.env.WH_FFMPEG_PATH = old;
  }
  // env 指向不存在文件时不会覆盖有效依赖路径（或明确 missing）
  process.env.WH_FFMPEG_PATH = path.join(dir, 'nope');
  try {
    const info2 = m.mediaBinaryInfo('ffmpeg');
    assert.ok(['ok', 'missing', 'not_executable', 'arch_mismatch'].includes(info2.status));
    assert.notEqual(info2.candidate, path.join(dir, 'nope'));
  } finally {
    if (old === undefined) delete process.env.WH_FFMPEG_PATH; else process.env.WH_FFMPEG_PATH = old;
  }
});


test('环境自检媒体状态：probes=0 不宣称 available；not_executable/arch_mismatch/missing 明确报告', async () => {
  const { auditEnvironment } = await import('../server/p0/env-audit.js');
  const baseInfo = { exists: true, executable: false, repaired: false, mode: '0644', arch: 'aarch64', expectedArch: 'aarch64', candidate: '/x/ffprobe', path: '', status: 'not_executable', note: '文件存在但不可执行', size: 100 };
  // probes=0：即使路径存在也不得 available
  let a = await auditEnvironment({ includeOffice: false, includeProbes: false, mediaInfo: async (kind) => ({ ...baseInfo, kind, path: process.execPath, candidate: process.execPath, status: 'ok', executable: true }) });
  let byId = Object.fromEntries(a.checks.map((c) => [c.id, c]));
  assert.equal(byId.ffmpeg.status, 'degraded');
  assert.match(byId.ffmpeg.detail, /未执行探针/);
  assert.equal(a.capabilities.media, false);
  // not_executable / arch_mismatch
  a = await auditEnvironment({ includeOffice: false, includeProbes: true, mediaInfo: async (kind) => (kind === 'ffmpeg' ? { ...baseInfo, kind } : { ...baseInfo, kind, status: 'arch_mismatch', arch: 'x86_64', note: '架构不匹配', candidate: '/x/ffprobe' }) });
  byId = Object.fromEntries(a.checks.map((c) => [c.id, c]));
  assert.equal(byId.ffmpeg.status, 'not_executable');
  assert.match(byId.ffmpeg.action, /chmod/);
  assert.equal(byId.ffprobe.status, 'arch_mismatch');
  assert.match(byId.ffprobe.action, /架构|npm ci/);
  assert.equal(a.capabilities.media, false);
  // missing
  a = await auditEnvironment({ includeOffice: false, includeProbes: true, mediaInfo: async (kind) => ({ ...baseInfo, kind, exists: false, candidate: '', status: 'missing', note: '未找到' }) });
  byId = Object.fromEntries(a.checks.map((c) => [c.id, c]));
  assert.equal(byId.ffmpeg.status, 'missing');
  // 真正可执行探针成功才 available
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wh-envbin-'));
  const fake = path.join(dir, 'fake-media');
  fs.writeFileSync(fake, '#!/bin/sh\necho "ffmpeg version 9.9-test"\n');
  if (process.platform !== 'win32') fs.chmodSync(fake, 0o755);
  a = await auditEnvironment({ includeOffice: false, includeProbes: true, mediaInfo: async (kind) => ({ ...baseInfo, kind, exists: true, executable: true, status: 'ok', path: fake, candidate: fake, mode: '0755', repaired: false }) });
  byId = Object.fromEntries(a.checks.map((c) => [c.id, c]));
  assert.equal(byId.ffmpeg.status, 'available');
  assert.match(byId.ffmpeg.version, /ffmpeg version 9\.9-test/);
  assert.equal(a.capabilities.media, true);
});
