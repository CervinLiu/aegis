// 通用工具函数：路径沙箱、文件信息、JSON 读写、文本截断等
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** 项目根目录（doc-agent/） */
export const ROOT = path.resolve(__dirname, '..');
/** 数据目录（上传、生成文件、会话、配置都在这里）；可用 WH_DATA_DIR 覆盖，便于测试/多实例隔离 */
export const DATA_DIR = process.env.WH_DATA_DIR ? path.resolve(process.env.WH_DATA_DIR) : path.join(ROOT, 'data');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
export const WORKSPACE_DIR = path.join(DATA_DIR, 'workspace');
export const CONVERSATIONS_DIR = path.join(DATA_DIR, 'conversations');
export const CACHE_DIR = path.join(DATA_DIR, 'cache');
export const SCREENSHOTS_DIR = path.join(WORKSPACE_DIR, 'screenshots');
export const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
export const RUNTIME_FILE = path.join(DATA_DIR, 'runtime.json');
export const PUBLIC_DIR = path.join(ROOT, 'public');

export function ensureDirs() {
  for (const dir of [DATA_DIR, UPLOADS_DIR, WORKSPACE_DIR, CONVERSATIONS_DIR, CACHE_DIR, SCREENSHOTS_DIR]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

/** 加入时间戳，便于排查 */
export function log(...args) {
  const ts = new Date().toLocaleString('zh-CN', { hour12: false });
  console.log(`[${ts}]`, ...args);
}

/** 把路径转成 data/ 下的相对路径，统一使用正斜杠 */
export function toRelPath(absPath) {
  return path.relative(DATA_DIR, absPath).split(path.sep).join('/');
}

/** 文件接口/工具只允许访问这些数据子目录（config/conversations/approvals/auth-token 等一律不可达） */
export const DATA_ALLOWED_ROOTS = ['uploads', 'workspace', 'cache', 'screenshots'];
const projectRootStore = new AsyncLocalStorage();
export function runWithProjectRoot(rootDir, fn) { return rootDir ? projectRootStore.run(String(rootDir), fn) : fn(); }
export function getProjectRoot() { return projectRootStore.getStore() || ''; }

function isPathInside(root, target) {
  const rel = path.relative(root, target);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** 取存在部分的真实路径（防止符号链接/目录联接把路径引到沙箱外） */
function realPathOfNearest(target) {
  let cur = target;
  while (!fs.existsSync(cur)) {
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  try {
    return fs.realpathSync(cur);
  } catch {
    return cur;
  }
}

/**
 * 相对路径 -> 绝对路径，并做沙箱校验。
 * 默认只允许 uploads/workspace/cache/screenshots 四个子目录；
 * 可用 allowedRoots 进一步收紧（例如写入只允许 ['workspace']）。
 */
export function resolveDataPath(relPath, { mustExist = false, allowedRoots = DATA_ALLOWED_ROOTS } = {}) {
  if (typeof relPath !== 'string' || !relPath.trim()) {
    throw new HttpError(400, '文件路径不能为空');
  }
  if (relPath.includes('\0')) throw new HttpError(400, '非法的文件路径');
  let rel = relPath.trim().replace(/\\/g, '/');
  if (/^[a-zA-Z]:/.test(rel) || rel.startsWith('//')) {
    throw new HttpError(400, '请使用相对路径，例如 workspace/报告.docx 或 uploads/文件名');
  }
  // P0-08：项目会话的 workspace/ 映射到项目的 rootDir（默认 projects/<projectId>）；uploads 等仍全局
  const projectRoot = String(getProjectRoot() || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  if (projectRoot && (rel === 'workspace' || rel.startsWith('workspace/'))) {
    if (projectRoot.includes('..') || path.isAbsolute(projectRoot)) throw new HttpError(400, '项目工作目录非法');
    rel = 'workspace/' + projectRoot + (rel === 'workspace' ? '' : rel.slice('workspace'.length));
  }
  // uploads 也按会话/项目作用域隔离：uploads/x -> uploads/<scope>/x；已带其他 scope 的路径不得跨作用域读取
  if (projectRoot && (rel === 'uploads' || rel.startsWith('uploads/'))) {
    if (projectRoot.includes('..') || path.isAbsolute(projectRoot)) throw new HttpError(400, '项目工作目录非法');
    const prefix = 'uploads/' + projectRoot;
    if (rel !== prefix && !rel.startsWith(prefix + '/')) {
      rel = prefix + (rel === 'uploads' ? '' : '/' + rel.slice('uploads/'.length));
    }
  }
  const abs = path.resolve(DATA_DIR, rel);
  const relToData = path.relative(DATA_DIR, abs);
  if (!relToData || relToData.startsWith('..') || path.isAbsolute(relToData)) {
    throw new HttpError(400, '非法的文件路径（越界）');
  }
  const top = relToData.split(path.sep)[0];
  if (!Array.isArray(allowedRoots) || !allowedRoots.includes(top)) {
    throw new HttpError(403, '禁止访问该文件（不在允许目录内）');
  }
  // 符号链接逃逸检查：目标（或最近存在的祖先）的真实路径必须仍在“请求所属的顶层根”内。
  // 注意：只校验 top 对应的根，不能因为某个未创建的其他允许根而放行整个 DATA_DIR（否则 uploads 内指向 config.json 的符号链接会逃逸）。
  const realTarget = realPathOfNearest(abs);
  const realDataDir = fs.existsSync(DATA_DIR) ? (() => { try { return fs.realpathSync(DATA_DIR); } catch { return DATA_DIR; } })() : DATA_DIR;
  const rootAbs = path.join(DATA_DIR, top);
  let rootExists = false;
  try {
    rootExists = fs.existsSync(rootAbs);
  } catch {
    rootExists = false;
  }
  if (rootExists) {
    let realRoot = rootAbs;
    try {
      realRoot = fs.realpathSync(rootAbs);
    } catch {
      throw new HttpError(403, '非法的文件路径（越界）');
    }
    // 根目录本身若被替换成指向数据目录之外的符号链接，也拒绝
    if (!isPathInside(realDataDir, realRoot) || !isPathInside(realRoot, realTarget)) {
      throw new HttpError(403, '非法的文件路径（越界）');
    }
  } else {
    // 根目录尚未创建：目标若已存在必然经过了符号链接/异常路径；仅允许稍后新建（最近已存在祖先就是 DATA_DIR 本身）
    if (fs.existsSync(abs) || path.resolve(realTarget) !== path.resolve(realDataDir)) {
      throw new HttpError(403, '非法的文件路径（越界）');
    }
  }
  // P0-08：项目会话还要保证真实目标仍在项目 rootDir 内，防止项目内 symlink 跳到其他项目/全局 workspace
  if (projectRoot && top === 'workspace') {
    const projAbs = path.join(DATA_DIR, 'workspace', projectRoot);
    if (fs.existsSync(projAbs)) {
      let realProj = projAbs;
      try { realProj = fs.realpathSync(projAbs); } catch { throw new HttpError(403, '项目工作目录非法（越界）'); }
      if (!isPathInside(realProj, realTarget)) throw new HttpError(403, '禁止访问该文件（不在项目工作目录内）');
    } else if (!isPathInside(projAbs, abs)) {
      throw new HttpError(403, '禁止访问该文件（不在项目工作目录内）');
    }
  }
  if (mustExist && !fs.existsSync(abs)) {
    throw new HttpError(404, `文件不存在：${toRelPath(abs)}`);
  }
  return abs;
}

/** 只允许写入 workspace/ 的路径解析（上传目录只读） */
export function resolveWorkspacePath(relPath, opts = {}) {
  return resolveDataPath(relPath, { ...opts, allowedRoots: ['workspace'] });
}

/** 判断路径是否位于 workspace（智能体可写的目录） */
export function isInWorkspace(absPath) {
  const rel = path.relative(WORKSPACE_DIR, absPath);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function readJson(file, fallback = null) {
  try {
    const text = await fsp.readFile(file, 'utf8');
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

export function readJsonSync(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

/** 原子写 JSON，避免进程中断产生半截文件 */
export async function writeJsonAtomic(file, data) {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await fsp.writeFile(tmp, JSON.stringify(data, null, 2), 'utf8');
  await fsp.rename(tmp, file);
}

export function truncateText(text, maxChars = 20000) {
  const s = String(text ?? '');
  if (s.length <= maxChars) return s;
  return `${s.slice(0, maxChars)}\n\n…（内容过长，已截断，共 ${s.length} 字）`;
}

export function formatBytes(n) {
  if (!Number.isFinite(n) || n < 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

const EXT_MIME = {
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.markdown': 'text/markdown; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.doc': 'application/msword',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.xls': 'application/vnd.ms-excel',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
  '.zip': 'application/zip',
  '.mdx': 'text/markdown; charset=utf-8',
};

/** 文件类型（前端展示用） */
export function kindOf(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.docx' || ext === '.doc') return 'docx';
  if (ext === '.xlsx' || ext === '.xls') return 'xlsx';
  if (ext === '.pdf') return 'pdf';
  if (ext === '.md' || ext === '.markdown' || ext === '.mdx') return 'markdown';
  if (ext === '.html' || ext === '.htm') return 'html';
  if (ext === '.csv') return 'csv';
  if (ext === '.json') return 'json';
  if (['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp'].includes(ext)) return 'image';
  if (['.mp4', '.mov', '.webm', '.mkv', '.avi'].includes(ext)) return 'video';
  if (['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac'].includes(ext)) return 'audio';
  if (['.txt', '.log', '.js', '.ts', '.py', '.css', '.xml', '.yml', '.yaml', '.ini', '.bat', '.ps1'].includes(ext)) return 'text';
  return 'other';
}

/** 是否支持在线编辑（基础编辑功能） */
export function editableKindOf(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  // 旧版 .doc/.xls 只读（不具备在线保真编辑能力，禁止误写覆盖）
  if (ext === '.doc' || ext === '.xls') return null;
  const kind = kindOf(filePath);
  if (ext === '.docx') return 'html'; // docx 以富文本 HTML 编辑，保存时重新生成 docx
  if (['text', 'markdown', 'html', 'csv', 'json'].includes(kind)) return 'text';
  if (ext === '.xlsx') return 'sheets';
  return null;
}

export function mimeOf(filePath) {
  return EXT_MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
}

export function fileInfo(absPath) {
  const stat = fs.statSync(absPath);
  return {
    path: toRelPath(absPath),
    name: path.basename(absPath),
    size: stat.size,
    mtime: stat.mtimeMs,
    kind: kindOf(absPath),
    editable: Boolean(editableKindOf(absPath)),
    editKind: editableKindOf(absPath),
  };
}

/** 列出目录下（递归）的文件信息，忽略隐藏文件与浏览器临时目录 */
export function listFilesRecursive(dir, { maxFiles = 500 } = {}) {
  const out = [];
  const walk = (current) => {
    let entries = [];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const abs = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(abs);
        if (out.length >= maxFiles) return;
      } else if (entry.isFile()) {
        try {
          out.push(fileInfo(abs));
        } catch {
          /* 忽略无法访问的文件 */
        }
        if (out.length >= maxFiles) return;
      }
    }
  };
  walk(dir);
  return out;
}

/** 从文本中提取 JSON 对象（模型偶尔会包裹 ```json 代码块） */
export function extractJson(text) {
  if (typeof text !== 'string') return null;
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    /* continue */
  }
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) {
    try {
      return JSON.parse(fenced[1].trim());
    } catch {
      /* continue */
    }
  }
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(trimmed.slice(start, end + 1));
    } catch {
      /* continue */
    }
  }
  return null;
}

/** 安全文件名：去掉 Windows 非法字符 */
export function sanitizeFilename(name, fallback = 'file') {
  const base = String(name || '')
    .replace(/[\\/:*?"<>|\r\n\t]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  return base || fallback;
}
