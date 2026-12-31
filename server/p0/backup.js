// 本地数据备份/恢复：zip 包含 config/conversations/workspace 等；恢复校验 manifest 与路径，不覆盖锁/运行时文件
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { DATA_DIR } from '../util.js';
const SKIP = new Set(['locks', 'cache', 'runtime.json', 'mcp-state.json.lock']);
async function walk(dir, base, out) { let list = []; try { list = await fs.readdir(dir, { withFileTypes: true }); } catch { return; } for (const d of list) { const abs = path.join(dir, d.name); const rel = path.relative(base, abs).replace(/\\/g, '/'); if (SKIP.has(d.name) || rel.includes('.lock/')) continue; if (d.isDirectory()) await walk(abs, base, out); else if (d.isFile()) out.push({ abs, rel }); } }
export async function createBackup({ dataDir = DATA_DIR, outPath = '' } = {}) {
  const files = []; await walk(dataDir, dataDir, files);
  const zip = new JSZip();
  for (const f of files) { const stat = await fs.stat(f.abs); if (stat.size > 100 * 1024 * 1024) continue; zip.file(f.rel, await fs.readFile(f.abs)); }
  zip.file('manifest.json', JSON.stringify({ format: 'aegis-backup', version: 1, createdAt: Date.now(), files: files.map((f) => f.rel) }, null, 2));
  const buf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  const target = outPath || path.join(dataDir, `aegis-backup-${Date.now()}.zip`);
  await fs.mkdir(path.dirname(target), { recursive: true }); await fs.writeFile(target, buf);
  return { ok: true, path: target, size: buf.length, files: files.length };
}
export async function restoreBackup({ zipPath, dataDir = DATA_DIR, overwrite = true } = {}) {
  const buf = await fs.readFile(zipPath); const zip = await JSZip.loadAsync(buf);
  const mf = JSON.parse(await zip.file('manifest.json').async('string')); if (mf.format !== 'aegis-backup') throw new Error('不是 aegis 备份');
  const root = path.resolve(dataDir); let restored = 0;
  for (const [name, entry] of Object.entries(zip.files)) {
    if (entry.dir || name === 'manifest.json') continue; if (name.includes('..') || path.isAbsolute(name)) throw new Error('备份路径非法: ' + name);
    const abs = path.resolve(root, name); if (!abs.startsWith(root + path.sep)) throw new Error('备份路径越界: ' + name);
    if (fsSync.existsSync(abs) && !overwrite) continue;
    await fs.mkdir(path.dirname(abs), { recursive: true }); await fs.writeFile(abs, await entry.async('nodebuffer')); restored += 1;
  }
  return { ok: true, restored, dataDir: root };
}
