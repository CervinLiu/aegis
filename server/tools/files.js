// 文件工具：列出、读取、写入、修改、删除、新建文件夹（路径沙箱限制在 data/ 内）
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  HttpError,
  UPLOADS_DIR,
  WORKSPACE_DIR,
  fileInfo,
  formatBytes,
  isInWorkspace,
  listFilesRecursive,
  resolveDataPath,
  resolveWorkspacePath,
  toRelPath,
} from '../util.js';
import { extractDocumentText, readTextFileAuto } from '../doc-preview.js';

/** 把模型给的相对路径规整为 workspace 下的输出路径 */
function resolveWorkspaceOutput(relPath) {
  let rel = String(relPath || '').trim().replace(/\\/g, '/');
  if (!rel) throw new HttpError(400, '请提供文件路径，例如 workspace/报告.docx');
  if (rel.startsWith('uploads/') || rel === 'uploads') {
    throw new HttpError(400, 'uploads/ 是用户上传目录，不能写入；请写到 workspace/ 下');
  }
  if (!rel.startsWith('workspace/')) rel = `workspace/${rel.replace(/^\.?\//, '')}`;
  return resolveWorkspacePath(rel);
}

function defaultRelative(relPath) {
  let rel = String(relPath || '').trim().replace(/\\/g, '/').replace(/^\.?\//, '');
  if (!rel) throw new HttpError(400, '请提供文件路径');
  return rel;
}

/** 读取路径：支持 uploads/ 与 workspace/，也支持只给文件名（自动在两边找） */
async function resolveReadablePath(relPath) {
  const rel = defaultRelative(relPath);
  if (rel.startsWith('uploads/') || rel.startsWith('workspace/') || rel.startsWith('cache/') || rel.startsWith('screenshots/')) {
    return resolveDataPath(rel, { mustExist: true });
  }
  // 只给文件名：先 workspace 再 uploads
  for (const dir of ['workspace', 'uploads']) {
    const candidate = path.join(dir, rel);
    try {
      const abs = resolveDataPath(candidate, { mustExist: true });
      return abs;
    } catch {
      /* 继续找 */
    }
  }
  throw new HttpError(404, `找不到文件：${rel}（上传文件在 uploads/，生成文件在 workspace/）`);
}

function describeFile(info) {
  return `${info.path}（${formatBytes(info.size)}）`;
}

const listFiles = {
  name: 'list_files',
  description: '列出用户上传的文件（uploads/）和已生成的文件（workspace/）。在需要知道有哪些文件可读/可交付时先调用。',
  parameters: {
    type: 'object',
    properties: {
      folder: { type: 'string', enum: ['all', 'uploads', 'workspace'], description: '要列出的目录，默认 all' },
      max_files: { type: 'number', description: '最多返回多少个文件，默认 100' },
    },
  },
  async execute(args = {}) {
    const folder = args.folder || 'all';
    const maxFiles = Math.min(Number(args.max_files) || 100, 300);
    const dirs = folder === 'uploads' ? [UPLOADS_DIR] : folder === 'workspace' ? [WORKSPACE_DIR] : [WORKSPACE_DIR, UPLOADS_DIR];
    const files = dirs.flatMap((dir) => listFilesRecursive(dir, { maxFiles }));
    files.sort((a, b) => b.mtime - a.mtime);
    const trimmed = files.slice(0, maxFiles);
    if (!trimmed.length) {
      return { ok: true, result: '当前没有文件。用户可以在对话里上传文件；你生成的文档会出现在 workspace/ 下。' };
    }
    const lines = trimmed.map((f) => `- ${f.path}（${formatBytes(f.size)}，${f.kind}）`);
    return {
      ok: true,
      result: `共 ${files.length} 个文件${files.length > maxFiles ? `（仅列出前 ${maxFiles} 个）` : ''}：\n${lines.join('\n')}`,
    };
  },
};

const readFile = {
  name: 'read_file',
  description:
    '读取一个文件的内容。支持 Word(docx/doc)、Excel(xlsx/xls)、PDF、PPT(pptx/ppt)、文本(md/txt/csv/json/html等)。读取的是内容文本，不能读图片里的文字。',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string', description: '文件相对路径，如 uploads/报告.pdf 或 workspace/总结.docx' },
      max_chars: { type: 'number', description: '最多返回多少字符，默认 20000' },
    },
    required: ['path'],
  },
  async execute(args = {}) {
    const abs = await resolveReadablePath(args.path);
    const info = fileInfo(abs);
    const maxChars = Math.min(Math.max(Number(args.max_chars) || 20000, 500), 60000);
    const text = await extractDocumentText(abs, { maxChars });
    return {
      ok: true,
      result: `文件：${info.path}（${formatBytes(info.size)}，${info.kind}）\n\n${text || '（文件内容为空）'}`,
    };
  },
};

const writeTextFile = {
  name: 'write_text_file',
  description: '把文本内容写入文件（支持 .md/.txt/.html/.csv/.json 等纯文本格式）。写入位置必须是 workspace/ 下。适合生成 Markdown 报告、HTML 网页、CSV 数据等。',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string', description: '输出路径，如 workspace/报告.md；不写目录时默认 workspace/' },
      content: { type: 'string', description: '文件完整内容' },
    },
    required: ['path', 'content'],
  },
  async execute(args = {}) {
    const abs = resolveWorkspaceOutput(args.path);
    const ext = path.extname(abs).toLowerCase();
    const allowed = ['.md', '.markdown', '.txt', '.html', '.htm', '.csv', '.json', '.xml', '.yml', '.yaml', '.js', '.css', '.srt', '.log', '.mdx'];
    if (!allowed.includes(ext)) {
      throw new HttpError(400, `write_text_file 只支持文本格式（${allowed.join('/')}）；生成 Word/Excel/PDF/PPT 请用对应的 create_* 工具`);
    }
    await fs.mkdir(path.dirname(abs), { recursive: true });
    await fs.writeFile(abs, String(args.content ?? ''), 'utf8');
    const info = fileInfo(abs);
    return {
      ok: true,
      result: `已写入 ${describeFile(info)}`,
      files: [{ path: info.path, name: info.name, size: info.size }],
    };
  },
};

function lineNumberAt(text, pos) {
  let line = 1;
  for (let i = 0; i < pos && i < text.length; i += 1) if (text[i] === '\n') line += 1;
  return line;
}

function miniDiff(oldText, newText) {
  const a = String(oldText).split('\n');
  const b = String(newText).split('\n');
  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix += 1;
  let suffix = 0;
  while (suffix < a.length - prefix && suffix < b.length - prefix && a[a.length - 1 - suffix] === b[b.length - 1 - suffix]) suffix += 1;
  const oldMid = a.slice(prefix, a.length - suffix);
  const newMid = b.slice(prefix, b.length - suffix);
  const ctxBefore = a.slice(Math.max(0, prefix - 2), prefix);
  const ctxAfter = a.slice(a.length - suffix, Math.min(a.length, a.length - suffix + 2));
  const out = [`@@ -${prefix + 1},${oldMid.length} +${prefix + 1},${newMid.length} @@`];
  for (const l of ctxBefore) out.push(' ' + l);
  for (const l of oldMid) out.push('- ' + l);
  for (const l of newMid) out.push('+ ' + l);
  for (const l of ctxAfter) out.push(' ' + l);
  return out.join('\n').slice(0, 4000);
}

const editFileText = {
  name: 'edit_file_text',
  description: '对纯文本文件做精确查找替换（只支持文本类文件，不支持 docx/xlsx/pdf）。find 必须唯一匹配，否则报错并给出多处匹配位置；需要替换全部时显式传 replace_all=true。返回修改前后的 diff。',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string', description: '文本文件路径' },
      find: { type: 'string', description: '要查找的原文本（需唯一匹配，除非 replace_all=true）' },
      replace: { type: 'string', description: '替换为的新文本，传空字符串表示删除' },
      replace_all: { type: 'boolean', description: '是否替换全部匹配，默认 false（要求唯一匹配）' },
    },
    required: ['path', 'find', 'replace'],
  },
  async execute(args = {}) {
    const abs = await resolveReadablePath(args.path);
    if (!isInWorkspace(abs)) throw new HttpError(400, '只能修改 workspace/ 下自己生成的文件，用户上传的原文件请另存');
    const ext = path.extname(abs).toLowerCase();
    if (!['.md', '.markdown', '.txt', '.html', '.htm', '.csv', '.json', '.mdx', '.log'].includes(ext)) {
      throw new HttpError(400, 'edit_file_text 只支持纯文本文件；Word/Excel 请用对应文档编辑工具');
    }
    const text = await readTextFileAuto(abs);
    const find = String(args.find ?? '');
    if (!find) throw new HttpError(400, 'find 不能为空');
    const indices = [];
    let idx = 0;
    while ((idx = text.indexOf(find, idx)) !== -1) {
      indices.push(idx);
      idx += Math.max(1, find.length);
    }
    if (!indices.length) {
      return { ok: false, result: `没有找到要替换的内容：${find.slice(0, 80)}。请先 read_file 确认原文（注意空格/换行/全半角）。` };
    }
    if (indices.length > 1 && !args.replace_all) {
      const where = [...new Set(indices.slice(0, 12).map((pos) => lineNumberAt(text, pos)))];
      return {
        ok: false,
        result: `find 匹配到 ${indices.length} 处（行：${where.join('、')}），无法确定要改哪一处。请提供更唯一的上下文（前后几行），或传 replace_all=true 全部替换，或改用 code_project_replace。`,
      };
    }
    const replace = String(args.replace ?? '');
    const next = args.replace_all ? text.split(find).join(replace) : text.slice(0, indices[0]) + replace + text.slice(indices[0] + find.length);
    await fs.writeFile(abs, next, 'utf8');
    const info = fileInfo(abs);
    const diff = miniDiff(text, next);
    return {
      ok: true,
      result: `已替换 ${args.replace_all ? indices.length : 1} 处，文件：${describeFile(info)}\n${diff}`,
      files: [{ path: info.path, name: info.name, size: info.size }],
      diff,
    };
  },
};

const deleteFile = {
  name: 'delete_file',
  description: '删除 workspace/ 或 uploads/ 下的文件（用户明确要求删除时才用）。',
  parameters: {
    type: 'object',
    properties: { path: { type: 'string', description: '要删除的文件相对路径' } },
    required: ['path'],
  },
  async execute(args = {}) {
    const abs = await resolveReadablePath(args.path);
    if (!isInWorkspace(abs)) {
      const rel = path.relative(UPLOADS_DIR, abs);
      if (rel.startsWith('..') || path.isAbsolute(rel)) throw new HttpError(400, '只能删除 uploads/ 或 workspace/ 下的文件');
    }
    await fs.unlink(abs);
    return { ok: true, result: `已删除 ${toRelPath(abs)}` };
  },
};

const makeDir = {
  name: 'make_dir',
  description: '在 workspace/ 下新建文件夹（用于把生成的文件分类存放）。',
  parameters: {
    type: 'object',
    properties: { path: { type: 'string', description: '文件夹路径，如 workspace/急诊部/2026年1月' } },
    required: ['path'],
  },
  async execute(args = {}) {
    const abs = resolveWorkspaceOutput(args.path);
    await fs.mkdir(abs, { recursive: true });
    return { ok: true, result: `已创建文件夹 ${toRelPath(abs)}` };
  },
};

export default [listFiles, readFile, writeTextFile, editFileText, deleteFile, makeDir];
