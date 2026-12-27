// 项目规则文件：自动读取 workspace 根目录的 AEGIS.md / AGENTS.md / CLAUDE.md 并注入系统提示
import fsp from 'node:fs/promises';
import path from 'node:path';
import { getWorkspaceRoot } from './workspace.js';
import { getTrustStatus } from './trust.js';

export const RULE_FILE_NAMES = ['AEGIS.md', 'WORKHARNESS.md', 'AGENTS.md', 'CLAUDE.md'];
const MAX_RULE_CHARS = 20000;

export async function loadProjectRules({ extraDirs = [], maxChars = MAX_RULE_CHARS } = {}) {
  try {
    const trust = await getTrustStatus();
    if (!trust.trusted) return { text: '', files: [], restricted: true, reason: trust.reason };
  } catch { /* ignore */ }
  const roots = [getWorkspaceRoot(), ...extraDirs.filter(Boolean)];
  const seen = new Set();
  const files = [];
  const parts = [];
  let total = 0;
  for (const root of roots) {
    for (const name of RULE_FILE_NAMES) {
      const file = path.join(root, name);
      if (seen.has(file)) continue;
      seen.add(file);
      let raw = '';
      try {
        const stat = await fsp.stat(file);
        if (!stat.isFile() || stat.size > 1024 * 1024) continue;
        raw = await fsp.readFile(file, 'utf8');
      } catch {
        continue;
      }
      const text = String(raw || '').trim();
      if (!text) continue;
      const remain = Math.max(0, maxChars - total);
      if (remain <= 0) break;
      const clipped = text.length > remain ? `${text.slice(0, remain)}\n…（规则文件过长，已截断）` : text;
      parts.push(`### ${name}（${path.relative(root, file) || name}）\n${clipped}`);
      files.push({ name, path: file, chars: text.length });
      total += clipped.length;
    }
  }
  return { text: parts.join('\n\n'), files };
}
