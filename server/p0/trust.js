// 工作区信任与受限模式：工作区含本地规则/Skills/命令/hooks/MCP 时需明确信任后才加载执行
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { getWorkspaceRoot } from './workspace.js';
import { withFileLock } from './file-lock.js';

function trustFile() {
  return path.join(getWorkspaceRoot(), 'config', 'trust.json');
}

async function listDangerousFiles() {
  const root = getWorkspaceRoot();
  const out = [];
  for (const name of ['AEGIS.md', 'WORKHARNESS.md', 'AGENTS.md', 'CLAUDE.md', 'config/hooks.json', 'config/mcp.json']) {
    const abs = path.join(root, name);
    try {
      const st = await fsp.stat(abs);
      if (st.isFile()) out.push({ rel: name, abs });
    } catch {
      /* not present */
    }
  }
  for (const dirName of ['skills', 'commands']) {
    const dir = path.join(root, dirName);
    let entries = [];
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      const abs = e.isDirectory() ? path.join(dir, e.name, 'SKILL.md') : path.join(dir, e.name);
      try {
        const st = await fsp.stat(abs);
        if (st.isFile() && /\.(md|json)$/i.test(abs)) out.push({ rel: e.isDirectory() ? `${dirName}/${e.name}/SKILL.md` : `${dirName}/${e.name}`, abs });
      } catch {
        /* ignore */
      }
    }
  }
  return out.sort((a, b) => a.rel.localeCompare(b.rel));
}

/** 当前工作区的安全指纹：绑定工作区真实路径 + 危险配置文件内容 */
export async function computeTrustFingerprint() {
  const root = path.resolve(getWorkspaceRoot());
  const files = await listDangerousFiles();
  const hash = crypto.createHash('sha1');
  hash.update(root + '\n');
  for (const f of files) {
    hash.update(f.rel + '\n');
    try {
      hash.update(await fsp.readFile(f.abs));
    } catch {
      /* ignore */
    }
  }
  return { fingerprint: hash.digest('hex'), fileCount: files.length, files: files.map((f) => f.rel) };
}

/** 当前信任状态：没有危险本地配置时视为可信（无被劫持面）；有配置但未信任/指纹变化 → 受限模式 */
export async function getTrustStatus() {
  const { fingerprint, fileCount, files } = await computeTrustFingerprint();
  if (fileCount === 0) return { trusted: true, restricted: false, reason: 'empty', fileCount, files: [] };
  try {
    const record = JSON.parse(await fsp.readFile(trustFile(), 'utf8'));
    if (record && record.trusted === true && record.fingerprint === fingerprint && path.resolve(record.workspaceRoot || '') === path.resolve(getWorkspaceRoot())) {
      return { trusted: true, restricted: false, reason: 'trusted', fileCount, files, trustedAt: record.trustedAt || 0 };
    }
    return { trusted: false, restricted: true, reason: record ? 'changed' : 'untrusted', fileCount, files };
  } catch {
    return { trusted: false, restricted: true, reason: 'untrusted', fileCount, files };
  }
}

/** 显式信任当前工作区（记录当前指纹；之后配置文件再被改动会重新进入受限模式） */
export async function setTrust(trusted = true) {
  const file = trustFile();
  return withFileLock(file + '.lock', async () => {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  if (!trusted) {
    await fsp.writeFile(file, JSON.stringify({ trusted: false, updatedAt: Date.now() }, null, 2), 'utf8');
    return { trusted: false, restricted: true };
  }
  const { fingerprint, fileCount } = await computeTrustFingerprint();
  const record = { trusted: true, workspaceRoot: path.resolve(getWorkspaceRoot()), fingerprint, fileCount, trustedAt: Date.now() };
  await fsp.writeFile(file, JSON.stringify(record, null, 2), 'utf8');
  return { trusted: true, restricted: false, fileCount };
  });
}

export function trustFilePath() {
  return trustFile();
}

// 保留 fs 引用避免误删导入
void fs;
