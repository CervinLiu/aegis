// 扩展静态审计（P2）：对工作区本地扩展做只读静态扫描与哈希清单，不加载/不执行任何模块、无网络
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { getWorkspaceRoot } from './workspace.js';
import { getTrustStatus } from './trust.js';

const JS_PATTERNS = [
  { rule: 'child_process', severity: 'high', re: /\b(?:child_process|execSync|execFileSync|spawnSync|exec|spawn)\b/, permission: 'process', message: '可启动外部进程' },
  { rule: 'network', severity: 'medium', re: /\b(?:fetch\s*\(|node:https?|require\(['"]https?['"]\)|from ['"]node:https?['"]|WebSocket|http\.request|https\.request)/, permission: 'network', message: '可发起网络请求' },
  { rule: 'fs-write', severity: 'medium', re: /\b(?:writeFileSync|writeFile|appendFileSync|appendFile|unlinkSync|unlink|rmSync|rm\s*\(|renameSync|rename\s*\(|mkdirSync|mkdir\s*\()/, permission: 'filesystem-write', message: '可写/删除文件' },
  { rule: 'eval', severity: 'high', re: /\b(?:eval\s*\(|new\s+Function\s*\(|vm\.runIn)/, permission: 'eval', message: '动态代码执行' },
  { rule: 'env-access', severity: 'low', re: /process\.env\b/, permission: 'env', message: '读取环境变量' },
  { rule: 'dynamic-import', severity: 'low', re: /\bimport\s*\(/, permission: 'dynamic-import', message: '动态 import' },
];
const MD_PATTERNS = [
  { rule: 'pipe-to-shell', severity: 'high', re: /(?:curl|wget)[^\n|]*\|\s*(?:sh|bash|zsh|powershell|pwsh)\b/i, message: '文档包含下载并直接执行脚本的命令（需人工审查）' },
  { rule: 'credential-request', severity: 'medium', re: /(?:输入|提供|发送|上传)[^\n]{0,20}(?:密码|验证码|私钥|API\s*Key|token)/i, message: '文档可能诱导用户提供凭据' },
  { rule: 'destructive-command', severity: 'medium', re: /\b(?:rm\s+-rf\s+\/|format\s+c:|Remove-Item\s+-Recurse\s+-Force\s+C:)/i, message: '包含破坏性命令' },
  { rule: 'override-instructions', severity: 'low', re: /(?:ignore\s+(?:all\s+)?previous|无视(?:之前|以上)|绕过(?:审批|权限|安全))/i, message: '可能包含绕过/覆盖指令的文本（提示注入风险）' },
];

function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }
function safeRel(base, abs) { return path.relative(base, abs).split(path.sep).join('/'); }
function maskSecrets(text) {
  return String(text || '')
    .replace(/(sk-[A-Za-z0-9_-]{8,}|AKIA[0-9A-Z]{12,}|ghp_[A-Za-z0-9]{10,})/g, (m) => m.slice(0, 4) + '****')
    .replace(/((?:api[_-]?key|secret|token|password|authorization)\s*["']?\s*[:=]\s*["']?)([^"'\s,}]{6,})/gi, '$1****');
}

async function collectFiles(root) {
  const out = [];
  const addDir = async (rel, filter) => {
    const dir = path.join(root, rel);
    let entries = [];
    try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (out.length >= 300) return;
        await addDir(safeRel(root, abs), filter);
      } else if (e.isFile() && filter(e.name, rel)) {
        out.push({ path: safeRel(root, abs), abs, type: rel.startsWith('skills') ? 'skill' : rel.startsWith('commands') ? 'command' : rel.startsWith('scheduler-extensions') ? 'scheduler-extension' : 'file' });
      }
    }
  };
  for (const base of ['skills', 'commands', 'scheduler-extensions']) {
    if (fs.existsSync(path.join(root, base))) await addDir(base, (name) => /\.(md|mjs|js|json|txt)$/i.test(name));
  }
  for (const rel of ['config/hooks.json', 'config/mcp.json', 'config/webhooks.json', 'config/permissions.json', 'AGENTS.md', 'AEGIS.md', 'WORKHARNESS.md', 'CLAUDE.md']) {
    const abs = path.join(root, rel);
    try {
      if (fs.statSync(abs).isFile()) out.push({ path: rel, abs, type: rel.endsWith('hooks.json') ? 'hooks' : rel.endsWith('mcp.json') ? 'mcp' : rel.endsWith('webhooks.json') ? 'webhooks' : rel.endsWith('permissions.json') ? 'permissions' : 'rules' });
    } catch { /* ignore */ }
  }
  // 去重
  const seen = new Set();
  return out.filter((f) => (seen.has(f.path) ? false : (seen.add(f.path), true)));
}

/** 只读静态审计：不加载模块、不执行代码、不联网 */
export async function runExtensionAudit({ write = true, maxFileBytes = 512 * 1024 } = {}) {
  const root = getWorkspaceRoot();
  const startedAt = Date.now();
  let trust = { trusted: true, reason: 'unknown' };
  try { trust = await getTrustStatus(); } catch { /* ignore */ }
  const files = await collectFiles(root);
  const manifestFiles = [];
  const findings = [];
  const permissions = { process: [], network: [], 'filesystem-write': [], eval: [], env: [], 'dynamic-import': [] };
  for (const f of files.slice(0, 300)) {
    let buf;
    try { buf = await fsp.readFile(f.abs); } catch { continue; }
    const size = buf.length;
    const hash = sha256(buf);
    manifestFiles.push({ path: f.path, type: f.type, bytes: size, sha256: hash, scanned: size <= maxFileBytes });
    if (size > maxFileBytes) { findings.push({ file: f.path, severity: 'info', rule: 'too-large', message: `文件超过静态扫描上限（${maxFileBytes} 字节），仅计算哈希` }); continue; }
    const text = buf.toString('utf8');
    const isJs = /\.(mjs|js)$/i.test(f.abs);
    const isMd = /\.md$/i.test(f.abs);
    const rules = isJs ? JS_PATTERNS : isMd ? MD_PATTERNS : [];
    for (const line of text.split(/\r?\n/)) {
      for (const rule of rules) {
        if (rule.re.test(line)) {
          findings.push({ file: f.path, severity: rule.severity, rule: rule.rule, message: rule.message, snippet: maskSecrets(line.trim()).slice(0, 180) });
          if (rule.permission && !permissions[rule.permission].includes(f.path)) permissions[rule.permission].push(f.path);
          break;
        }
      }
    }
    // 配置文件额外检查：明文 secret / 外部 URL / 命令
    if (f.type === 'webhooks' || f.type === 'mcp' || f.type === 'hooks') {
      if (/(?:secret|token|password|api[_-]?key)\s*["']?\s*[:=]\s*["'][^"']{8,}/i.test(text)) {
        findings.push({ file: f.path, severity: 'medium', rule: 'config-secret', message: '配置文件中存在疑似明文凭据（本地配置，请勿外传/提交版本库）', snippet: maskSecrets(text.slice(0, 180)) });
      }
      if (f.type === 'mcp' && /"url"\s*:\s*"https?:/i.test(text)) findings.push({ file: f.path, severity: 'low', rule: 'mcp-remote-url', message: 'MCP 配置包含远程 URL（会发起网络连接，请确认来源可信）' });
    }
  }
  const norm = (x) => x.replace(/[0-9a-f]{8,}/gi, '<hash>');
  const counts = { high: 0, medium: 0, low: 0, info: 0 };
  for (const f of findings) counts[f.severity] = (counts[f.severity] || 0) + 1;
  const filtered = findings.filter((f) => !(f.severity === 'low' && f.rule === 'config-secret'));
  const manifest = {
    version: 1,
    kind: 'aegis-extension-manifest',
    generatedAt: startedAt,
    workspaceRoot: root,
    trust: { trusted: Boolean(trust.trusted), reason: trust.reason || '' },
    staticOnly: true,
    files: manifestFiles,
    permissions,
    findings,
    counts,
    note: '静态审计不加载、不执行任何扩展代码，不联网；只能提示风险，不能证明安全。扩展仍受工作区信任门禁约束。',
  };
  if (write) {
    try {
      const file = path.join(root, 'config', 'extension-manifest.json');
      await fsp.mkdir(path.dirname(file), { recursive: true });
      await fsp.writeFile(file, JSON.stringify(manifest, null, 2), 'utf8');
    } catch { /* ignore */ }
  }
  const lines = [
    `扩展静态审计（只读、无执行、无网络）：${manifestFiles.length} 个文件，工作区信任=${manifest.trust.trusted ? '是' : '否（受限模式）'}`,
    `发现：高风险 ${counts.high}，中 ${counts.medium}，低 ${counts.low}，提示 ${counts.info}`,
    manifestFiles.length ? `文件：\n${manifestFiles.slice(0, 60).map((f) => `- ${f.path}（${f.type}，${f.bytes} 字节，sha256 ${f.sha256.slice(0, 12)}…）`).join('\n')}${manifestFiles.length > 60 ? '\n- …' : ''}` : '工作区没有本地扩展文件',
    filtered.length ? `发现项：\n${filtered.slice(0, 80).map((f) => `- [${f.severity}] ${f.rule} @ ${f.file}：${f.message}${f.snippet ? ' — ' + f.snippet : ''}`).join('\n')}` : '未发现静态风险规则命中（不等于安全）',
    '清单已写入 config/extension-manifest.json（如启用写入）',
  ];
  return { ok: true, result: lines.join('\n'), manifest, status: 'passed' };
}
