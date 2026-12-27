// P1 代码工程工具：写代码 / 语法检查 / 列代码文件（均在 workspace/code 下）
import fs from 'node:fs/promises';
import path from 'node:path';
import { WORKSPACE_DIR } from '../util.js';
import { checkCode } from '../p0/code.js';

const CODE_ROOT = path.join(WORKSPACE_DIR, 'code');

function safeJoin(rel) {
  const clean = String(rel || '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!clean || clean.includes('..')) throw new Error('非法路径');
  const abs = path.resolve(CODE_ROOT, clean);
  if (!abs.startsWith(CODE_ROOT)) throw new Error('路径越界');
  return { abs, rel: path.relative(CODE_ROOT, abs).split(path.sep).join('/') };
}

export default [
  {
    name: 'code_write',
    description: '在代码工程目录 workspace/code/ 下创建或覆盖代码文件（支持 css/json/md/py/js/ts/html/sql 等），写入后自动做语法检查并返回结果。',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: '相对 workspace/code/ 的文件路径，如 src/app.py' },
        content: { type: 'string', description: '完整文件内容' },
      },
      required: ['path', 'content'],
    },
    async execute(args) {
      const { abs, rel } = safeJoin(args.path);
      await fs.mkdir(path.dirname(abs), { recursive: true });
      await fs.writeFile(abs, String(args.content ?? ''), 'utf8');
      const check = await checkCode({ content: String(args.content ?? ''), language: path.extname(rel).slice(1) }).catch((err) => ({ ok: false, message: err.message }));
      return {
        ok: true,
        result: `已写入 workspace/code/${rel}（${Buffer.byteLength(String(args.content ?? ''), 'utf8')} 字节）${check.ok ? '，语法检查通过' : '，语法检查未通过：' + (check.message || '')}`,
        path: `workspace/code/${rel}`,
        check,
      };
    },
  },
  {
    name: 'code_check',
    description: '检查代码文件或代码片段的语法（json/js/css/md/py 等），返回是否通过及错误信息。',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'workspace/code/ 下的相对路径（可选）' },
        content: { type: 'string', description: '直接传入代码内容（与 path 二选一）' },
        language: { type: 'string', description: '语言，如 json/js/css/md/py' },
      },
    },
    async execute(args) {
      if (args.path) {
        const { abs, rel } = safeJoin(args.path);
        const content = await fs.readFile(abs, 'utf8');
        const result = await checkCode({ content, language: args.language || path.extname(rel).slice(1) });
        return { ok: result.ok !== false, result: result.ok ? '语法检查通过' : '语法检查未通过：' + (result.message || ''), check: result };
      }
      const result = await checkCode({ content: args.content, language: args.language });
      return { ok: result.ok !== false, result: result.ok ? '语法检查通过' : '语法检查未通过：' + (result.message || ''), check: result };
    },
  },
  {
    name: 'code_list',
    description: '列出代码工程目录 workspace/code/ 下的文件（递归，最多 200 个）。',
    parameters: { type: 'object', properties: {} },
    async execute() {
      const files = [];
      const walk = async (dir, depth) => {
        if (files.length >= 200 || depth > 6) return;
        let entries = [];
        try {
          entries = await fs.readdir(dir, { withFileTypes: true });
        } catch {
          return;
        }
        for (const entry of entries) {
          if (files.length >= 200) return;
          const abs = path.join(dir, entry.name);
          if (entry.isDirectory()) await walk(abs, depth + 1);
          else {
            const stat = await fs.stat(abs).catch(() => null);
            files.push({ path: 'workspace/code/' + path.relative(CODE_ROOT, abs).split(path.sep).join('/'), size: stat ? stat.size : 0 });
          }
        }
      };
      await walk(CODE_ROOT, 0);
      return { ok: true, result: files.length ? files.map((f) => `${f.path}（${f.size} 字节）`).join('\n') : '代码工程目录为空', files };
    },
  },
];
