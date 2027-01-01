// 更新实际应用/回滚：验签、备份、覆盖、rollback
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import JSZip from 'jszip';
import { useIsolatedEnv } from './helpers.js';
const iso = useIsolatedEnv('wh-updapply-'); process.on('exit', () => iso.cleanup());
test('更新 apply/rollback', async () => {
  const { signReleasePayload } = await import('../server/p0/release-signing.js');
  const { applyUpdatePackage, rollbackUpdate } = await import('../server/p0/update-apply.js');
  const zip = new JSZip(); zip.file('aegis-release/app.txt', 'new-version'); const buf = await zip.generateAsync({ type:'nodebuffer' });
  const sha = crypto.createHash('sha256').update(buf).digest('hex');
  const payload = { name:'aegis', version:'9.9.9-rc.1', tag:'v9.9.9-rc.1', artifact:{ sha256: sha }, tests:{ total:1 }, audit:{ high:0 } };
  const signed = signReleasePayload(payload); const manifest = { ...payload, signature: signed.signature, signaturePayload: payload, publicKey: signed.publicKey };
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'aegis-upd-')); const target = path.join(root, 'app'); await fs.mkdir(target); await fs.writeFile(path.join(target, 'app.txt'), 'old-version');
  const zp = path.join(root, 'u.zip'); await fs.writeFile(zp, buf); const mf = path.join(root, 'm.json'); await fs.writeFile(mf, JSON.stringify(manifest));
  // 篡改包应拒绝，不能触碰 target
  const tampered = Buffer.from(buf); tampered[tampered.length-1] ^= 0xff; const badZip = path.join(root, 'bad.zip'); await fs.writeFile(badZip, tampered);
  await assert.rejects(() => applyUpdatePackage({ zipPath: badZip, manifest, targetDir: target }), /验证失败/);
  assert.equal(await fs.readFile(path.join(target, 'app.txt'), 'utf8'), 'old-version');
  let r = await applyUpdatePackage({ zipPath: zp, manifest, targetDir: target });
  assert.equal(r.ok, true); assert.equal(r.strippedRoot, 'aegis-release/'); assert.equal(await fs.readFile(path.join(target, 'app.txt'), 'utf8'), 'new-version'); assert.ok(fsSync.existsSync(r.backup));
  r = await rollbackUpdate({ targetDir: target, backupDir: r.backup });
  assert.equal(r.ok, true); assert.equal(await fs.readFile(path.join(target, 'app.txt'), 'utf8'), 'old-version');
  await fs.rm(root, { recursive: true, force: true });
});
