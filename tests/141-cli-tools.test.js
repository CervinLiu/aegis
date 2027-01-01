// CLI：备份/恢复/更新验证脚本可运行
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
test('CLI backup/restore/verify-update', async () => {
  const data = await fsp.mkdtemp(path.join(os.tmpdir(), 'aegis-cli-'));
  const out = path.join(data, 'b.zip'); const target = await fsp.mkdtemp(path.join(os.tmpdir(), 'aegis-cli-r-'));
  try {
    await fsp.mkdir(path.join(data, 'conversations'), { recursive: true }); await fsp.writeFile(path.join(data, 'conversations', 'c1.json'), '{"id":"c1"}');
    let r = spawnSync(process.execPath, [path.join(root, 'scripts/backup.mjs'), '--out', out], { env: { ...process.env, WH_DATA_DIR: data }, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr); assert.ok(fs.existsSync(out));
    r = spawnSync(process.execPath, [path.join(root, 'scripts/restore.mjs'), '--zip', out, '--data', target], { env: { ...process.env, WH_DATA_DIR: data }, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr); assert.ok(fs.existsSync(path.join(target, 'conversations', 'c1.json')));
    // verify-update: fake manifest matching zip sha
    const crypto = await import('node:crypto'); const z = fs.readFileSync(out); const sha = crypto.createHash('sha256').update(z).digest('hex');
    const mf = path.join(data, 'm.json'); fs.writeFileSync(mf, JSON.stringify({ name:'aegis', version:'1.0.0-rc.23', tag:'v1.0.0-rc.23', artifact:{sha256:sha}, tests:{}, audit:{} }));
    r = spawnSync(process.execPath, [path.join(root, 'scripts/verify-update.mjs'), '--manifest', mf, '--zip', out], { encoding: 'utf8' });
    assert.equal(r.status, 1, '无签名应失败'); // publicKey empty, manifest no signature => signature check false
  } finally { await fsp.rm(data, { recursive: true, force: true }); await fsp.rm(target, { recursive: true, force: true }); }
});
