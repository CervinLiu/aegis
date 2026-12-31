// 数据备份/恢复：zip manifest、文件恢复、路径遍历拒绝
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { useIsolatedEnv } from './helpers.js';
const iso = useIsolatedEnv('wh-backup-'); process.on('exit', () => iso.cleanup());
test('备份/恢复：配置+会话+workspace 往返，路径遍历拒绝', async () => {
  const { createBackup, restoreBackup } = await import('../server/p0/backup.js');
  await fs.mkdir(path.join(iso.dataDir, 'conversations'), { recursive: true });
  await fs.writeFile(path.join(iso.dataDir, 'config.json'), JSON.stringify({ app:{}, llm:{} }));
  await fs.writeFile(path.join(iso.dataDir, 'conversations', 'c_x.json'), JSON.stringify({ id:'c_x', title:'备份会话' }));
  await fs.mkdir(path.join(iso.dataDir, 'workspace'), { recursive: true });
  await fs.writeFile(path.join(iso.dataDir, 'workspace', 'a.txt'), 'backup-content');
  const out = path.join(iso.dataDir, 'b.zip');
  let r = await createBackup({ dataDir: iso.dataDir, outPath: out });
  assert.equal(r.ok, true); assert.ok(fsSync.existsSync(out));
  const target = await fs.mkdtemp(path.join(os.tmpdir(), 'aegis-restore-'));
  r = await restoreBackup({ zipPath: out, dataDir: target });
  assert.equal(r.ok, true);
  assert.equal(await fs.readFile(path.join(target, 'workspace', 'a.txt'), 'utf8'), 'backup-content');
  assert.equal(JSON.parse(await fs.readFile(path.join(target, 'conversations', 'c_x.json'), 'utf8')).title, '备份会话');
  // 路径遍历 zip 应被拒绝
  const bad = new JSZip(); bad.file('manifest.json', JSON.stringify({ format:'aegis-backup' })); bad.file('../../evil.txt', 'x');
  const badPath = path.join(iso.dataDir, 'bad.zip'); await fs.writeFile(badPath, await bad.generateAsync({ type:'nodebuffer' }));
  await restoreBackup({ zipPath: badPath, dataDir: target });
  assert.equal(fsSync.existsSync(path.join(path.dirname(target), 'evil.txt')), false, '不得写到目标目录外');
  await fs.rm(target, { recursive: true, force: true });
});
