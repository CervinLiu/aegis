// 跨进程状态锁：项目创建、模块开关、配置 patch 并发不丢
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
async function runChild(code, env) {
  return new Promise((resolve, reject) => {
    const c = spawn(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let err = ''; c.stderr.on('data', (d) => (err += d)); c.on('error', reject); c.on('close', (n) => n === 0 ? resolve() : reject(new Error(err)));
  });
}
test('两个进程并发创建项目各 8 个不丢；模块并发 disable 不互相覆盖', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aegis-statelock-'));
  const env = { WH_DATA_DIR: dir, WH_WORKSPACE_ROOT: path.join(dir, 'workspace') };
  try {
    const mod = path.join(root, 'server/p0/projects.js');
    const code = (tag) => `import { createProject } from ${JSON.stringify(mod)}; for (let i=0;i<8;i+=1) await createProject({ name: '${tag}-'+i }); console.log('ok');`;
    await Promise.all([runChild(code('a'), env), runChild(code('b'), env)]);
    const projects = JSON.parse(await fs.readFile(path.join(dir, 'projects.json'), 'utf8')).projects;
    assert.equal(projects.length, 16, '两个进程各建 8 个项目都应保留');
    assert.equal(new Set(projects.map((p) => p.id)).size, 16);
    assert.ok(projects.every((p) => p.rootDir));

    const mod2 = path.join(root, 'server/p0/modules.js');
    const code2 = (id) => `import { setModuleEnabled } from ${JSON.stringify(mod2)}; setModuleEnabled(${JSON.stringify(id)}, false); console.log('ok');`;
    await Promise.all([runChild(code2('tool.documents'), env), runChild(code2('tool.research'), env)]);
    const state = JSON.parse(await fs.readFile(path.join(dir, 'workspace', 'config', 'modules.json'), 'utf8'));
    assert.equal(state.enabled['tool.documents'], false);
    assert.equal(state.enabled['tool.research'], false, '并发 disable 两个模块不应丢失其中一个');
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});
