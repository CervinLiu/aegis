// 本地仓库地图（L-01）：提取文件/类/函数/接口/类型签名，按 token 预算输出；带 mtime 缓存增量更新
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import ts from 'typescript';
import { WORKSPACE_DIR } from '../util.js';
import { getWorkspaceRoot } from './workspace.js';

export const CODE_ROOT = path.join(WORKSPACE_DIR, 'code');
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'coverage', '.next', '.nuxt', 'venv', '.venv', '__pycache__', '.cache', 'target', 'out']);
const TS_EXTS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']);
const OTHER_EXTS = new Set(['.go', '.rs', '.java', '.kt', '.c', '.h', '.cc', '.cpp', '.hpp', '.cs', '.rb', '.php', '.swift', '.scala', '.m', '.mm', '.sql']);
const MAX_FILES = 1500;
const MAX_FILE_BYTES = 200 * 1024;

function relOf(abs, base) {
  return path.relative(base, abs).split(path.sep).join('/');
}

async function walkFiles(root) {
  const out = [];
  const walk = async (dir, depth) => {
    if (out.length >= MAX_FILES || depth > 8) return;
    let entries = [];
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (out.length >= MAX_FILES) return;
      if (entry.name.startsWith('.') && entry.name !== '.env.example') continue;
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        await walk(abs, depth + 1);
      } else if (entry.isFile()) {
        out.push(abs);
      }
    }
  };
  await walk(root, 0);
  return out;
}

function lineOf(sf, pos) {
  try {
    return sf.getLineAndCharacterOfPosition(pos).line + 1;
  } catch {
    return 0;
  }
}

function firstLineSignature(text) {
  const first = String(text || '').split('\n')[0].replace(/\s+/g, ' ').trim();
  return first.length > 130 ? first.slice(0, 130) + '…' : first;
}

function extractTsSymbols(file, text) {
  const ext = path.extname(file).toLowerCase();
  const kind = ext === '.tsx' ? ts.ScriptKind.TSX : ext === '.jsx' ? ts.ScriptKind.JSX : ext === '.ts' ? ts.ScriptKind.TS : ts.ScriptKind.JS;
  let sf;
  try {
    sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
  } catch {
    return [];
  }
  const symbols = [];
  const exported = (node) => {
    const mods = ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined;
    return Boolean(mods && mods.some((m) => m.kind === ts.SyntaxKind.ExportKeyword));
  };
  const visit = (node) => {
    if (ts.isFunctionDeclaration(node) && node.name) {
      symbols.push({ kind: 'function', name: node.name.text, line: lineOf(sf, node.getStart(sf)), sig: firstLineSignature(node.getText(sf)), exported: exported(node) });
    } else if (ts.isClassDeclaration(node) && node.name) {
      symbols.push({ kind: 'class', name: node.name.text, line: lineOf(sf, node.getStart(sf)), sig: firstLineSignature(node.getText(sf)), exported: exported(node) });
    } else if (ts.isInterfaceDeclaration(node) && node.name) {
      symbols.push({ kind: 'interface', name: node.name.text, line: lineOf(sf, node.getStart(sf)), sig: firstLineSignature(node.getText(sf)), exported: exported(node) });
    } else if (ts.isTypeAliasDeclaration(node) && node.name) {
      symbols.push({ kind: 'type', name: node.name.text, line: lineOf(sf, node.getStart(sf)), sig: firstLineSignature(node.getText(sf)), exported: exported(node) });
    } else if (ts.isEnumDeclaration(node) && node.name) {
      symbols.push({ kind: 'enum', name: node.name.text, line: lineOf(sf, node.getStart(sf)), sig: firstLineSignature(node.getText(sf)), exported: exported(node) });
    } else if (ts.isVariableStatement(node)) {
      const exp = exported(node);
      for (const decl of node.declarationList.declarations) {
        if (ts.isIdentifier(decl.name)) {
          const isFn = decl.initializer && (ts.isArrowFunction(decl.initializer) || ts.isFunctionExpression(decl.initializer));
          symbols.push({ kind: isFn ? 'function' : 'variable', name: decl.name.text, line: lineOf(sf, node.getStart(sf)), sig: firstLineSignature(node.getText(sf)), exported: exp });
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  // 去重（同名只保留首次）并限制每文件 120 个符号
  const seen = new Set();
  return symbols.filter((s) => {
    if (seen.has(s.kind + ':' + s.name)) return false;
    seen.add(s.kind + ':' + s.name);
    return true;
  }).slice(0, 120);
}

function extractPySymbols(text) {
  const symbols = [];
  const lines = String(text || '').split('\n');
  for (let i = 0; i < lines.length && symbols.length < 150; i += 1) {
    const line = lines[i];
    const m = line.match(/^(\s*)(class|def)\s+([A-Za-z_]\w*)/);
    if (m) {
      symbols.push({ kind: m[2] === 'class' ? 'class' : 'function', name: m[3], line: i + 1, sig: line.trim().slice(0, 130), exported: !m[1] });
    }
  }
  return symbols;
}

/** 多语言符号提取（Go/Rust/Java/Kotlin/C#/C/C++/Ruby/PHP/Swift/Scala/SQL）：按行正则提取类/函数/结构体等 */
function extractRegexSymbols(text, ext) {
  const lines = String(text || '').split('\n');
  const rules = [];
  const push = (re, kind, nameIdx, exportIdx, keywordIdx = 0) => rules.push({ re, kind, nameIdx, exportIdx, keywordIdx });
  if (ext === '.go') {
    push(/^\s*func\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)\s*\(/, 'function', 1);
    push(/^\s*type\s+([A-Za-z_]\w*)\s+/, 'type', 1);
    push(/^\s*(?:var|const)\s+([A-Za-z_]\w*)/, 'variable', 1);
  } else if (ext === '.rs') {
    push(/^\s*(pub(?:\([^)]*\))?\s+)?(?:async\s+)?(fn|struct|enum|trait|impl|mod|type|const|static)\s+([A-Za-z_]\w*)/, 'symbol', 3, 1, 2);
  } else if (ext === '.rb') {
    push(/^\s*(class|module|def)\s+([A-Za-z_]\w*[?!]?)/, 'symbol', 2, 0, 1);
  } else if (ext === '.php') {
    push(/^\s*(?:(?:public|private|protected|static|final|abstract)\s+)*(function|class|interface|trait|enum)\s+([A-Za-z_]\w*)/, 'symbol', 2, 0, 1);
  } else if (ext === '.sql') {
    push(/^\s*CREATE\s+(?:OR\s+REPLACE\s+)?(?:TEMP(?:ORARY)?\s+)?(TABLE|VIEW|FUNCTION|PROCEDURE|INDEX|SCHEMA)\s+(?:IF\s+NOT\s+EXISTS\s+)?([A-Za-z_][\w.]*)/i, 'sql', 2);
  } else {
    // Java/Kotlin/C#/C/C++/Swift/Scala 等 C 系语言
    push(/^\s*(?:(?:public|private|protected|internal|static|final|abstract|open|override|async|sealed|data|inline|suspend|export|extern|virtual)\s+)*(class|interface|enum|record|struct|object|trait|protocol|extension)\s+([A-Za-z_]\w*)/, 'type', 2, 0, 1);
    push(/^\s*(?:(?:public|private|protected|internal|static|final|abstract|open|override|async|suspend|inline)\s+)*(?:fun|func|def)\s+([A-Za-z_]\w*)\s*\(/, 'function', 1);
    // 函数定义：返回类型 + 名称 + 参数 + {（过滤 if/for/while/switch/catch 等关键字）
    push(/^\s*(?:[A-Za-z_][\w<>\[\],.?*&:\s]+)\s+([A-Za-z_]\w*)\s*\([^;{}]*\)\s*(?:const\s*)?(?:override\s*)?\{/, 'method', 1);
  }
  const symbols = [];
  for (let i = 0; i < lines.length && symbols.length < 150; i += 1) {
    const line = lines[i];
    if (!line.trim() || line.trim().startsWith('//') || line.trim().startsWith('*') || line.trim().startsWith('#')) continue;
    for (const r of rules) {
      const m = line.match(r.re);
      if (!m) continue;
      const name = m[r.nameIdx];
      if (!name) continue;
      if (/^(if|for|while|switch|catch|return|else|new|throw|try|do|case|when|match)$/.test(name)) continue;
      let kind = r.kind;
      if (kind === 'symbol') {
        const kw = String(r.keywordIdx ? m[r.keywordIdx] || '' : '');
        if (/^(fn|func|def|function)$/.test(kw)) kind = 'function';
        else if (/^(class|interface|enum|struct|trait|impl|module|object|protocol|extension|type|const|static|mod)$/.test(kw)) kind = 'type';
      }
      const exported = r.exportIdx ? Boolean(m[r.exportIdx]) : !/^\s/.test(line) || /\b(export|public|pub|extern)\b/.test(line);
      symbols.push({ kind, name, line: i + 1, sig: line.trim().slice(0, 130), exported });
      break;
    }
  }
  const seen = new Set();
  return symbols.filter((s) => {
    const k = s.kind + ':' + s.name;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function cacheFile() {
  return path.join(getWorkspaceRoot(), 'config', 'repomap-cache.json');
}

async function loadCache() {
  try {
    const raw = JSON.parse(await fsp.readFile(cacheFile(), 'utf8'));
    if (raw && typeof raw === 'object' && raw.files && typeof raw.files === 'object') return raw;
  } catch {
    /* 无缓存 */
  }
  return { version: 1, files: {} };
}

async function saveCache(cache) {
  try {
    const file = cacheFile();
    await fsp.mkdir(path.dirname(file), { recursive: true });
    const tmp = file + '.' + process.pid + '.tmp';
    await fsp.writeFile(tmp, JSON.stringify(cache), 'utf8');
    await fsp.rename(tmp, file);
  } catch {
    /* ignore */
  }
}

function symbolLine(s) {
  return `  - ${s.kind} ${s.name}${s.exported ? ' [export]' : ''} (L${s.line})${s.sig && s.sig !== s.name ? ` — ${s.sig.replace(/^(export\s+)?(async\s+)?(function|class|interface|type|enum|const|let|var)\s+\w+/, '').replace(/^[:\s=(-]+/, '').slice(0, 90)}` : ''}`;
}

/**
 * 生成仓库地图
 * @param {{root?: string, maxTokens?: number, refresh?: boolean}} options
 */
export async function buildRepoMap({ root = '', maxTokens = 4000, refresh = false } = {}) {
  const baseRoot = CODE_ROOT;
  const target = path.resolve(baseRoot, String(root || '.'));
  const relToBase = path.relative(baseRoot, target);
  if (relToBase.startsWith('..') || path.isAbsolute(relToBase)) throw new Error('root 不能越出 workspace/code');
  if (!fs.existsSync(target)) throw new Error('代码目录不存在：workspace/code' + (root ? '/' + root : ''));
  const files = await walkFiles(target);
  const cache = refresh ? { version: 1, files: {} } : await loadCache();
  let changed = 0;
  let scanned = 0;
  let skippedLarge = 0;
  const entries = [];
  for (const abs of files) {
    const ext = path.extname(abs).toLowerCase();
    if (!TS_EXTS.has(ext) && ext !== '.py' && !OTHER_EXTS.has(ext)) continue;
    let stat;
    try {
      stat = await fsp.stat(abs);
    } catch {
      continue;
    }
    if (stat.size > MAX_FILE_BYTES) {
      skippedLarge += 1;
      continue;
    }
    scanned += 1;
    const rel = relOf(abs, baseRoot);
    const key = 'mtime:' + Math.floor(stat.mtimeMs) + ':size:' + stat.size;
    let cached = cache.files[rel];
    let symbols = null;
    if (cached && cached.stamp === key) {
      symbols = cached.symbols || [];
    } else {
      try {
        const text = await fsp.readFile(abs, 'utf8');
        symbols = ext === '.py' ? extractPySymbols(text) : TS_EXTS.has(ext) ? extractTsSymbols(abs, text) : extractRegexSymbols(text, ext);
        cache.files[rel] = { stamp: key, symbols };
        changed += 1;
      } catch {
        continue;
      }
    }
    if (symbols.length) {
      const score = symbols.reduce((n, s) => n + (s.exported ? 2 : 1), 0) - (/\.(test|spec)\./.test(rel) ? 5 : 0);
      entries.push({ rel, symbols, score });
    }
  }
  // 清理已删除文件的缓存
  const present = new Set(files.map((f) => relOf(f, baseRoot)));
  for (const key of Object.keys(cache.files)) {
    if (!present.has(key)) {
      delete cache.files[key];
      changed += 1;
    }
  }
  if (changed > 0) await saveCache(cache);

  entries.sort((a, b) => b.score - a.score || a.rel.localeCompare(b.rel));
  const maxChars = Math.max(1200, Math.min(Number(maxTokens) ? Number(maxTokens) * 3 : 12000, 60000));
  const header = `仓库地图（workspace/code，共 ${entries.length} 个含符号文件，${scanned} 个源码文件扫描）\n`;
  let out = header;
  let included = 0;
  const omitted = [];
  for (const entry of entries) {
    const block = `\n${entry.rel}（${entry.symbols.length} 个符号）\n${entry.symbols.slice(0, 60).map(symbolLine).join('\n')}\n`;
    if (out.length + block.length > maxChars) {
      omitted.push(entry.rel);
      continue;
    }
    out += block;
    included += 1;
  }
  if (omitted.length) {
    out += `\n…（已省略 ${omitted.length} 个文件以适配上下文预算，可传 maxTokens 或 root 缩小范围：${omitted.slice(0, 8).join('、')}${omitted.length > 8 ? ' 等' : ''}）`;
  }
  if (skippedLarge) out += `\n（另有 ${skippedLarge} 个超大文件未解析）`;
  return { ok: true, map: out.trim(), files: entries.length, included, omitted: omitted.length, scanned, changed, truncated: omitted.length > 0 };
}
