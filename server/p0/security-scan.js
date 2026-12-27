// 代码安全扫描（v0.9.6）：只读扫描 workspace/code（以及 workspace 文本文件）中的密钥、注入、危险调用、不安全的随机/权限等
import fs from 'node:fs/promises';
import path from 'node:path';
import { WORKSPACE_DIR } from '../util.js';

const RULES = [
  { rule: 'hardcoded-secret', severity: 'high', re: /(sk-[A-Za-z0-9_-]{16,}|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{20,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|(?:api[_-]?key|secret|password|passwd|token)\s*[:=]\s*['"][^'"]{8,})/i, message: '疑似硬编码密钥/凭据，应改用环境变量或密钥存储' },
  { rule: 'eval', severity: 'high', re: /\beval\s*\(|new\s+Function\s*\(|vm\.runIn(?:New|This)?Context\s*\(/, message: '动态代码执行，可能被注入' },
  { rule: 'child-process', severity: 'medium', re: /\bchild_process\b|\bexec(?:Sync)?\s*\([^)]*(?:\$\{|`|\+)|spawnSync\s*\([^)]*shell\s*:\s*true/, message: '外部命令执行/拼接，注意命令注入' },
  { rule: 'sql-injection', severity: 'high', re: /(?:SELECT|INSERT|UPDATE|DELETE)\b[^;\n]*(?:\+|\$\{)[^\n]*(?:req\.|params|query|input|body)/i, message: 'SQL 字符串拼接，可能注入' },
  { rule: 'xss-innerhtml', severity: 'medium', re: /\.innerHTML\s*=\s*(?!['"`](?:<[^>]*>)?['"`]\s*;?)|\bdangerouslySetInnerHTML\b|document\.write\s*\(/, message: '直接写入 HTML，请确认已转义/净化' },
  { rule: 'insecure-http', severity: 'low', re: /http:\/\/(?!localhost|127\.0\.0\.1|\[::1\])/i, message: '使用明文 HTTP（非本机地址）' },
  { rule: 'insecure-tls', severity: 'medium', re: /rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"]?0/, message: '禁用了 TLS 证书校验' },
  { rule: 'weak-crypto', severity: 'medium', re: /\bcreateHash\s*\(\s*['"](?:md5|sha1)['"]|Math\.random\s*\(\)\s*.*(?:token|secret|password|nonce)/i, message: '弱哈希/非安全随机用于安全场景' },
  { rule: 'debug', severity: 'low', re: /console\.log\(|debugger;/, message: '调试输出/断点残留（低风险）' },
  { rule: 'todo', severity: 'info', re: /\b(TODO|FIXME|XXX)\b/, message: '未完成标记' },
];
const TEXT_EXT = new Set(['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.json', '.py', '.go', '.rs', '.java', '.php', '.rb', '.sh', '.ps1', '.bat', '.cmd', '.yml', '.yaml', '.env', '.ini', '.conf', '.html', '.css', '.md', '.txt', '.sql']);
async function walk(dir, out, limit = 800) {
  if (out.length >= limit) return;
  let entries = [];
  try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (out.length >= limit) return;
    if (e.name === 'node_modules' || e.name === '.git' || e.name === 'dist' || e.name === 'build' || e.name === '.next') continue;
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) await walk(abs, out, limit);
    else if (e.isFile() && TEXT_EXT.has(path.extname(e.name).toLowerCase())) out.push(abs);
  }
}

export async function securityScan({ scope = 'workspace', maxFiles = 500, maxBytes = 1024 * 1024 } = {}) {
  const root = scope === 'code' ? path.join(WORKSPACE_DIR, 'code') : WORKSPACE_DIR;
  const files = [];
  await walk(root, files, maxFiles);
  const findings = [];
  let scanned = 0;
  for (const abs of files) {
    let stat; try { stat = await fs.stat(abs); } catch { continue; }
    if (stat.size > maxBytes) continue;
    let text; try { text = await fs.readFile(abs, 'utf8'); } catch { continue; }
    if (text.includes('\u0000')) continue;
    scanned += 1;
    const rel = path.relative(WORKSPACE_DIR, abs).split(path.sep).join('/');
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const trimmedLine = line.trim();
      if (!trimmedLine) continue;
      const isComment = trimmedLine.startsWith('//') || trimmedLine.startsWith('*') || trimmedLine.startsWith('#');
      for (const rule of RULES) {
        if (isComment && rule.rule !== 'todo') continue;
        if (rule.re.test(line)) {
          findings.push({ severity: rule.severity, rule: rule.rule, file: rel, line: i + 1, message: rule.message, snippet: line.trim().slice(0, 200) });
        }
      }
    }
  }
  const order = { high: 0, medium: 1, low: 2, info: 3 };
  findings.sort((a, b) => (order[a.severity] - order[b.severity]) || a.file.localeCompare(b.file) || a.line - b.line);
  const counts = { high: 0, medium: 0, low: 0, info: 0 };
  for (const f of findings) counts[f.severity] = (counts[f.severity] || 0) + 1;
  const lines = [
    `安全扫描（${scope}）：${scanned} 个文件，发现 ${findings.length} 条（高 ${counts.high}，中 ${counts.medium}，低 ${counts.low}，提示 ${counts.info}）`,
    ...findings.slice(0, 150).map((f) => `- [${f.severity}] ${f.rule} @ ${f.file}:${f.line}：${f.message} — ${f.snippet}`),
    '说明：静态规则扫描，不等于完整安全审计；请结合依赖/配置/运行环境人工复核。',
  ];
  return { ok: true, result: lines.join('\n'), data: { scope, scanned, findings, counts, truncated: findings.length > 150 } };
}
