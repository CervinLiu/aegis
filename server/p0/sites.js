// 本地站点发布（v0.9.6）：把 workspace 下的站点目录/单 HTML 发布到 DATA_DIR/sites/<name>，由本机 HTTP 服务静态托管
import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR, WORKSPACE_DIR } from '../util.js';
import { withFileLock } from './file-lock.js';

const sitesRoot = path.join(DATA_DIR, 'sites');
const metaFile = path.join(DATA_DIR, 'sites.json');
function safeName(s) { const n = String(s || '').trim().replace(/[^A-Za-z0-9_.-]/g, '-').slice(0, 48); if (!n) throw new Error('站点名称非法'); return n; }
async function loadMeta() { try { const raw = JSON.parse(await fs.readFile(metaFile, 'utf8')); return raw && typeof raw === 'object' ? raw : {}; } catch { return {}; } }
async function saveMeta(m) { await fs.mkdir(DATA_DIR, { recursive: true }); const tmp = `${metaFile}.${process.pid}.${Date.now().toString(36)}.tmp`; await fs.writeFile(tmp, JSON.stringify(m, null, 2), 'utf8'); await fs.rename(tmp, metaFile); }
async function countFiles(dir, acc = { files: 0, bytes: 0 }) {
  let entries = [];
  try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return acc; }
  for (const e of entries) {
    if (e.name === 'node_modules' || e.name === '.git') continue;
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) await countFiles(abs, acc);
    else if (e.isFile()) { acc.files += 1; try { acc.bytes += (await fs.stat(abs)).size; } catch { /* ignore */ } }
  }
  return acc;
}

async function assertNoSymlink(root) {
  const st = await fs.lstat(root);
  if (st.isSymbolicLink()) throw new Error('拒绝发布包含符号链接的站点源');
  if (st.isDirectory()) {
    for (const ent of await fs.readdir(root, { withFileTypes: true })) {
      if (ent.isSymbolicLink()) throw new Error(`拒绝发布符号链接：${ent.name}`);
      if (ent.isDirectory()) await assertNoSymlink(path.join(root, ent.name));
    }
  }
}

export async function publishSite(args = {}) { return withFileLock(metaFile + '.lock', () => publishSiteUnlocked(args)); }
async function publishSiteUnlocked({ source = '', name = '' } = {}) {
  const srcRel = String(source || '').trim().replace(/\\/g, '/') || 'workspace/site';
  const srcAbs = path.resolve(WORKSPACE_DIR, srcRel.replace(/^workspace\//, ''));
  if (!srcAbs.startsWith(path.resolve(WORKSPACE_DIR) + path.sep)) throw new Error('source 必须在 workspace 内');
  let st; try { st = await fs.stat(srcAbs); } catch { throw new Error('发布源不存在：' + srcRel); }
  await assertNoSymlink(srcAbs);
  const siteName = safeName(name || path.basename(srcAbs, path.extname(srcAbs)) || 'site');
  const dest = path.join(sitesRoot, siteName);
  await fs.rm(dest, { recursive: true, force: true });
  await fs.mkdir(dest, { recursive: true });
  if (st.isDirectory()) {
    const c = await countFiles(srcAbs);
    if (c.files > 2000 || c.bytes > 100 * 1024 * 1024) throw new Error(`站点过大（${c.files} 文件 / ${Math.round(c.bytes / 1024 / 1024)}MB）；请先精简到 2000 文件/100MB 内`);
    await fs.cp(srcAbs, dest, { recursive: true, filter: (src) => !/[\\/](?:node_modules|\.git)(?:[\\/]|$)/.test(src) });
    const hasIndex = await fs.access(path.join(dest, 'index.html')).then(() => true).catch(() => false);
    if (!hasIndex) throw new Error('站点目录缺少 index.html，无法作为首页发布');
  } else if (st.isFile()) {
    if (path.extname(srcAbs).toLowerCase() !== '.html' && path.extname(srcAbs).toLowerCase() !== '.htm') throw new Error('单文件发布仅支持 HTML');
    await fs.copyFile(srcAbs, path.join(dest, 'index.html'));
  } else throw new Error('source 必须是目录或 HTML 文件');
  const meta = await loadMeta();
  meta[siteName] = { name: siteName, source: srcRel, url: `/sites/${siteName}/`, createdAt: Date.now(), updatedAt: Date.now() };
  await saveMeta(meta);
  return { ok: true, name: siteName, url: `/sites/${siteName}/`, path: dest, source: srcRel, note: '仅发布到本机 HTTP 服务；局域网访问需开启远程访问/配对；公网发布需自行部署。' };
}
export async function listSites() { const meta = await loadMeta(); return Object.values(meta).map((s) => ({ ...s, exists: true })); }
export async function removeSite(name) {
  return withFileLock(metaFile + '.lock', async () => {
  const n = safeName(name); const meta = await loadMeta();
  if (!meta[n]) return false;
  delete meta[n]; await saveMeta(meta);
  await fs.rm(path.join(sitesRoot, n), { recursive: true, force: true });
  return true;
  });
}
export function sitesDir() { return sitesRoot; }
