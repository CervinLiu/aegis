// 更新包实际应用/回滚：验签+sha -> 备份 target -> 解压覆盖；失败自动回滚；rollback 恢复备份
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { verifyUpdatePackage } from './update-chain.js';
export async function applyUpdatePackage({ zipPath, manifest, targetDir, publicKey = '' }) {
  const zipBytes = await fs.readFile(zipPath);
  const verdict = verifyUpdatePackage({ manifest, zipBytes, publicKey });
  if (!verdict.ok) throw new Error('更新包验证失败：' + verdict.checks.filter((c) => !c.ok).map((c) => c.name + '(' + c.detail + ')').join(','));
  const target = path.resolve(targetDir); const backup = target + '.rollback-' + Date.now();
  let backedUp = false;
  if (fsSync.existsSync(target)) { await fs.rename(target, backup); backedUp = true; }
  try {
    const zip = await JSZip.loadAsync(zipBytes); await fs.mkdir(target, { recursive: true });
    for (const [name, entry] of Object.entries(zip.files)) {
      if (entry.dir) continue; if (name.includes('..') || path.isAbsolute(name)) throw new Error('非法更新路径：' + name);
      const abs = path.resolve(target, name); if (!abs.startsWith(target + path.sep)) throw new Error('更新路径越界：' + name);
      await fs.mkdir(path.dirname(abs), { recursive: true }); await fs.writeFile(abs, await entry.async('nodebuffer'));
    }
    return { ok: true, applied: true, target, backup: backedUp ? backup : '', version: manifest.version, sha256: verdict.sha256 };
  } catch (err) {
    try { await fs.rm(target, { recursive: true, force: true }); if (backedUp) await fs.rename(backup, target); } catch { /* ignore */ }
    throw err;
  }
}
export async function rollbackUpdate({ targetDir, backupDir }) {
  const target = path.resolve(targetDir); const backup = path.resolve(backupDir);
  if (!fsSync.existsSync(backup)) throw new Error('回滚备份不存在：' + backupDir);
  await fs.rm(target, { recursive: true, force: true }); await fs.rename(backup, target);
  return { ok: true, rolledBack: true, target };
}
