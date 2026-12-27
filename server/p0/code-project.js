// 代码编辑增强：项目级搜索替换、批量语法检查、文件树
import fs from 'node:fs/promises';
import path from 'node:path';
import { WORKSPACE_DIR } from '../util.js';
import { checkCode } from './code.js';
import { autoSnapshotBeforeChange } from './git.js';

const CODE_ROOT = path.join(WORKSPACE_DIR, 'code');
const SKIP_DIRS = new Set(['node_modules', '.git', '.next', 'dist', 'build', '__pycache__', '.venv', 'venv']);
const CODE_EXTS = new Set(['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.py', '.css', '.scss', '.json', '.md', '.html', '.htm', '.sql', '.yml', '.yaml', '.txt', '.sh', '.bat', '.ps1', '.java', '.go', '.rs', '.c', '.cpp', '.h', '.cs', '.php', '.rb']);

function safeRoot(rel) {
  const clean = String(rel || '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (clean.includes('\0')) throw new Error('非法路径');
  const abs = path.resolve(CODE_ROOT, clean);
  const relToRoot = path.relative(CODE_ROOT, abs);
  if (relToRoot.startsWith('..') || path.isAbsolute(relToRoot)) throw new Error('路径越界');
  return abs;
}

async function walkFiles(root, { maxFiles = 3000 } = {}) {
  const files = [];
  async function walk(dir, depth) {
    if (depth > 8 || files.length >= maxFiles) return;
    let entries = [];
    try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (files.length >= maxFiles) return;
      if (entry.name.startsWith('.') && entry.name !== '.env.example') continue;
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) await walk(abs, depth + 1);
      } else if (CODE_EXTS.has(path.extname(entry.name).toLowerCase())) {
        files.push(abs);
      }
    }
  }
  await walk(root, 0);
  return files;
}

function relOf(abs) {
  return 'workspace/code/' + path.relative(CODE_ROOT, abs).split(path.sep).join('/');
}

function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function globToRegExp(glob) {
  const g = String(glob || '').replace(/\\/g, '/');
  let out = '^';
  for (let i = 0; i < g.length; i += 1) {
    const ch = g[i];
    if (ch === '*') {
      if (g[i + 1] === '*') {
        out += '.*';
        i += 1;
        if (g[i + 1] === '/') i += 1;
      } else {
        out += '[^/]*';
      }
    } else if (ch === '?') out += '[^/]';
    else out += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  out += '$';
  return new RegExp(out, 'i');
}

function includeMatches(rel, include) {
  const inc = String(include || '').trim();
  if (!inc) return true;
  if (/[*?]/.test(inc)) return globToRegExp(inc).test(rel.replace(/^workspace\/code\//, ''));
  return rel.toLowerCase().includes(inc.toLowerCase());
}

function matchContexts(text, regex) {
  const lines = String(text).split('\n');
  const out = [];
  let offset = 0;
  const lineStarts = [];
  for (let i = 0; i < lines.length; i += 1) {
    lineStarts.push(offset);
    offset += lines[i].length + 1;
  }
  const lineOf = (pos) => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = Math.floor((lo + hi + 1) / 2);
      if (lineStarts[mid] <= pos) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };
  regex.lastIndex = 0;
  let m;
  let guard = 0;
  while ((m = regex.exec(text)) !== null && guard < 50) {
    guard += 1;
    if (m[0] === '') {
      regex.lastIndex += 1;
      continue;
    }
    const line = lineOf(m.index);
    out.push({
      line: line + 1,
      text: lines[line] || '',
      before: line > 0 ? lines[line - 1] || '' : '',
      after: line + 1 < lines.length ? lines[line + 1] || '' : '',
    });
    if (out.length >= 50) break;
  }
  return out;
}

/** 项目级搜索替换（默认 dryRun 预览：返回行号+匹配行+上下文；confirm 后写入） */
export async function projectSearchReplace({ root = '.', find, replace = '', regex = false, dryRun = true, include = '' } = {}) {
  if (!find) throw new Error('缺少 find');
  const base = safeRoot(root);
  const files = await walkFiles(base);
  let pattern;
  try {
    pattern = regex ? new RegExp(String(find), 'g') : new RegExp(escapeRegExp(find), 'g');
  } catch (err) {
    throw new Error('正则表达式无效：' + err.message);
  }
  const results = [];
  let total = 0;
  const targets = [];
  for (const abs of files) {
    const rel = relOf(abs);
    if (!includeMatches(rel, include)) continue;
    let text = '';
    try { text = await fs.readFile(abs, 'utf8'); } catch { continue; }
    pattern.lastIndex = 0;
    const matches = text.match(pattern);
    const count = matches ? matches.length : 0;
    if (!count) continue;
    total += count;
    if (dryRun) {
      results.push({ path: rel, matches: count, preview: matchContexts(text, pattern) });
      continue;
    }
    targets.push({ abs, text, rel, count });
  }
  if (!dryRun && targets.length) {
    await autoSnapshotBeforeChange('projectSearchReplace');
    for (const t of targets) {
      pattern.lastIndex = 0;
      const next = t.text.replace(pattern, replace);
      await fs.writeFile(t.abs, next, 'utf8');
      results.push({ path: t.rel, matches: t.count });
    }
  }
  return { ok: true, dryRun: Boolean(dryRun), files: results.length, totalMatches: total, results };
}

async function typeCheckProject(base, tsFiles) {
  if (!tsFiles.length) return [];
  const ts = (await import('typescript')).default;
  const program = ts.createProgram(tsFiles, {
    allowJs: true,
    checkJs: false,
    noEmit: true,
    allowSyntheticDefaultImports: true,
    esModuleInterop: true,
    resolveJsonModule: true,
    skipLibCheck: true,
    jsx: ts.JsxEmit.Preserve,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    lib: ['lib.es2022.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
    types: [],
    baseUrl: base,
  });
  const issues = [];
  for (const d of ts.getPreEmitDiagnostics(program)) {
    if (!d.file) continue;
    const fileName = path.resolve(d.file.fileName);
    if (!tsFiles.some((f) => path.resolve(f) === fileName)) continue;
    const rel = relOf(fileName);
    let line = 0;
    try {
      if (typeof d.start === 'number') line = d.file.getLineAndCharacterOfPosition(d.start).line + 1;
    } catch {
      /* ignore */
    }
    issues.push({
      path: rel,
      line,
      code: d.code,
      message: `${line ? `第 ${line} 行：` : ''}${ts.flattenDiagnosticMessageText(d.messageText, ' ').slice(0, 400)}`,
    });
  }
  return issues;
}

/** 项目级语法/类型检查：TS/JS/TSX/JSX 走 TypeScript 编译器；CSS 走 PostCSS；Python py_compile；JSON/Markdown 基础检查 */
export async function projectCheck({ root = '.' } = {}) {
  const base = safeRoot(root);
  const files = await walkFiles(base);
  const checked = [];
  const issues = [];
  const tsExts = new Set(['.ts', '.tsx', '.jsx', '.mjs', '.cjs', '.js']);
  const tsFiles = files.filter((f) => tsExts.has(path.extname(f).toLowerCase()));
  const tsIssuePaths = new Set();
  const tsIssues = await typeCheckProject(base, tsFiles);
  for (const tsIssue of tsIssues) {
    issues.push({ path: tsIssue.path, message: tsIssue.message, line: tsIssue.line, code: tsIssue.code });
    tsIssuePaths.add(tsIssue.path);
  }
  for (const abs of tsFiles) {
    const rel = relOf(abs);
    checked.push({ path: rel, ok: !tsIssuePaths.has(rel) });
  }
  for (const abs of files) {
    const ext = path.extname(abs).toLowerCase();
    if (tsExts.has(ext)) continue;
    if (!['.py', '.css', '.scss', '.less', '.json', '.md'].includes(ext)) continue;
    const rel = relOf(abs);
    let content = '';
    try { content = await fs.readFile(abs, 'utf8'); } catch { continue; }
    try {
      const result = await checkCode({ content, language: ext.slice(1) });
      checked.push({ path: rel, ok: result.ok !== false });
      if (result.ok === false) issues.push({ path: rel, message: String(result.message || '').split('\n').slice(0, 3).join('\n') });
    } catch (err) {
      issues.push({ path: rel, message: err.message });
    }
  }
  return { ok: issues.length === 0, checkedCount: checked.length, issueCount: issues.length, issues, checked };
}

/** 项目文件树 */
export async function projectTree({ root = '.' } = {}) {
  const base = safeRoot(root);
  const files = await walkFiles(base);
  const entries = [];
  for (const abs of files) {
    const stat = await fs.stat(abs).catch(() => null);
    entries.push({ path: relOf(abs), size: stat ? stat.size : 0 });
  }
  return { ok: true, count: entries.length, files: entries };
}

/** 项目文件数/语言统计 */
export async function projectStats({ root = '.' } = {}) {
  const tree = await projectTree({ root });
  const byExt = {};
  let totalSize = 0;
  for (const f of tree.files) {
    const ext = path.extname(f.path).toLowerCase() || '(no ext)';
    byExt[ext] = (byExt[ext] || 0) + 1;
    totalSize += f.size;
  }
  return { ok: true, count: tree.count, totalSize, byExt };
}
