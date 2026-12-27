// v0.9.6 沙箱：后端检测、off/auto/require、包装命令构造与 fail-closed
import test from 'node:test';
import assert from 'node:assert/strict';
import { useIsolatedEnv } from './helpers.js';

const iso = useIsolatedEnv('wh-sandbox-');
process.on('exit', () => iso.cleanup());

test('沙箱状态与包装：默认 off 不改变命令；auto 无后端降级并明确标注；require 无后端 fail-closed；bwrap/docker 参数构造', async () => {
  const sandbox = await import('../server/p0/sandbox.js');
  const { saveConfig } = await import('../server/config.js');
  const { executeTool } = await import('../server/tools/index.js');
  let st = sandbox.sandboxStatus();
  assert.equal(st.configuredMode, 'off');
  assert.ok(Array.isArray(st.backends));
  assert.ok(st.backends.some((b) => b.name === 'bwrap'));
  assert.ok(st.backends.some((b) => b.name === 'docker'));
  assert.equal(st.backends.find((b) => b.name === 'windows-acl').available, false);
  // off：原样返回
  let w = sandbox.wrapCommand('node', ['x.js'], { cwd: iso.workspaceRoot });
  assert.equal(w.command, 'node');
  assert.deepEqual(w.args, ['x.js']);
  assert.equal(w.enforced, false);
  // auto：无后端时降级但不报错，明确标注
  await saveConfig({ sandbox: { mode: 'auto', backend: 'auto', allowNetwork: false, image: '' } });
  w = sandbox.wrapCommand('node', ['x.js'], { cwd: iso.workspaceRoot });
  if (!st.available) {
    assert.equal(w.command, 'node');
    assert.equal(w.enforced, false);
    assert.match(w.note, /降级|无可用/);
    // require：无后端 fail-closed
    await saveConfig({ sandbox: { mode: 'require', backend: 'auto', allowNetwork: false, image: '' } });
    assert.throws(() => sandbox.wrapCommand('node', ['x.js'], { cwd: iso.workspaceRoot }), /require|拒绝/);
  }
  // bwrap 参数构造（即使本机不可用，也可验证无误）
  const b = sandbox.buildBwrap('node', ['x.js'], { cwd: '/work/code', workspace: '/work', allowNetwork: false });
  assert.equal(b.command, 'bwrap');
  assert.ok(b.args.includes('--unshare-all'));
  assert.ok(b.args.includes('--bind'));
  assert.ok(b.args.includes('/work'));
  assert.ok(b.args.includes('--chdir'));
  assert.ok(!b.args.includes('--share-net'));
  const b2 = sandbox.buildBwrap('node', ['x.js'], { cwd: '/work', workspace: '/work', allowNetwork: true });
  assert.ok(b2.args.includes('--share-net'));
  const d = sandbox.buildDocker('node', ['x.js'], { cwd: '/work/code', workspace: '/work', allowNetwork: false, image: 'node:22-alpine' });
  assert.equal(d.command, 'docker');
  assert.ok(d.args.includes('none'));
  assert.ok(d.args.includes('/work/code') || d.args.includes('-w'));
  // 工具状态
  const r = await executeTool('sandbox_status', { refresh: true });
  assert.equal(r.ok, true, r.result);
  assert.match(r.result, /bwrap|docker/);
  assert.match(r.result, /实际强制/);
  // 恢复 off
  await saveConfig({ sandbox: { mode: 'off', backend: 'auto', allowNetwork: false, image: '' } });
});
