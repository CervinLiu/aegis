// 项目知识库（L-15）：把项目底稿/背景知识写成 workspace/knowledge/ 下的 Markdown，可全文检索
import fs from 'node:fs/promises';
import path from 'node:path';
import { resolveWorkspacePath, resolveDataPath, toRelPath } from '../util.js';
import { indexFileContents, searchFileContents } from '../p0/search.js';

function slugify(title) {
  return String(title || 'note')
    .trim()
    .replace(/[\\/:*?"<>|\s]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'note';
}

export default [
  {
    name: 'knowledge_list',
    description: '列出项目知识库（workspace/knowledge/）的文档，返回标题/标签/大小/路径，可选按关键词过滤。',
    parameters: { type: 'object', properties: { query: { type: 'string' }, limit: { type: 'number' } } },
    async execute(args = {}) {
      const dir = path.resolve(resolveWorkspacePath('workspace/knowledge'));
      let entries = [];
      try { entries = await fs.readdir(dir); } catch { entries = []; }
      const q = String(args.query || '').trim().toLowerCase();
      const limit = Math.min(Math.max(Number(args.limit) || 30, 1), 200);
      const rows = [];
      for (const name of entries.filter((n) => n.endsWith('.md')).slice(0, 500)) {
        const abs = path.join(dir, name);
        const text = await fs.readFile(abs, 'utf8').catch(() => '');
        const title = text.match(/^title:\s*(.+)$/m)?.[1]?.trim() || name.replace(/\.md$/, '');
        const tags = (text.match(/^tags:\s*(.*)$/m)?.[1] || '').split(',').map((x) => x.trim()).filter(Boolean);
        if (q && !(`${title} ${tags.join(' ')} ${text}`.toLowerCase().includes(q))) continue;
        rows.push({ path: 'workspace/knowledge/' + name, title, tags, bytes: Buffer.byteLength(text), updatedAt: (await fs.stat(abs)).mtimeMs });
        if (rows.length >= limit) break;
      }
      return { ok: true, result: rows.length ? rows.map((r) => `- ${r.title}（${r.path}，${r.bytes} 字节${r.tags.length ? '，标签：' + r.tags.join('/') : ''}）`).join('\n') : '知识库为空或没有匹配文档', data: rows };
    },
  },
  {
    name: 'knowledge_delete',
    description: '删除项目知识库中的一篇文档（限制在 workspace/knowledge/ 内；按相对路径或文件名）。',
    parameters: { type: 'object', properties: { path: { type: 'string', description: '如 workspace/knowledge/xxx.md 或 xxx.md' } }, required: ['path'] },
    async execute(args = {}) {
      let rel = String(args.path || '').trim();
      if (!rel) throw new Error('path 不能为空');
      if (!rel.startsWith('workspace/')) rel = 'workspace/knowledge/' + rel.replace(/^knowledge\//, '');
      const abs = resolveDataPath(rel, { mustExist: true, allowedRoots: ['workspace'] });
      const relOut = toRelPath(abs);
      if (!relOut.startsWith('workspace/knowledge/')) throw new Error('只能删除 workspace/knowledge/ 下的知识库文档');
      await fs.unlink(abs);
      try { await indexFileContents(); } catch { /* ignore */ }
      return { ok: true, result: `已删除知识库文档：${relOut}` };
    },
  },
  {
    name: 'knowledge_write',
    description: '把项目知识/背景资料写成知识库文档（workspace/knowledge/），之后可用 knowledge_search 或 local_search 检索，跨对话复用。适合项目背景、术语表、决策记录、常用数据。',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: '文档标题' },
        content: { type: 'string', description: 'Markdown 正文' },
        tags: { type: 'array', items: { type: 'string' }, description: '可选标签' },
        overwrite: { type: 'boolean', description: '是否覆盖同名文档，默认 true' },
      },
      required: ['title', 'content'],
    },
    async execute(args = {}) {
      const title = String(args.title || '').trim();
      const content = String(args.content || '').trim();
      if (!title || !content) throw new Error('title 与 content 不能为空');
      const slug = slugify(title);
      const rel = `workspace/knowledge/${slug}.md`;
      let target = resolveWorkspacePath(rel);
      if (args.overwrite === false) {
        try {
          await fs.access(target);
          target = resolveWorkspacePath(`workspace/knowledge/${slug}-${Date.now().toString(36)}.md`);
        } catch {
          /* 不存在可写 */
        }
      }
      await fs.mkdir(path.dirname(target), { recursive: true });
      const tags = Array.isArray(args.tags) ? args.tags.map(String).filter(Boolean).slice(0, 10) : [];
      const body = `---\ntitle: ${title}\ntags: ${tags.join(', ')}\nupdated: ${new Date().toISOString()}\n---\n\n${content}\n`;
      await fs.writeFile(target, body, 'utf8');
      try { await indexFileContents(); } catch { /* ignore */ }
      const relOut = 'workspace/knowledge/' + path.basename(target);
      return { ok: true, result: `已写入知识库：${relOut}（${Buffer.byteLength(content, 'utf8')} 字节）`, files: [{ path: relOut, name: path.basename(target) }] };
    },
  },
  {
    name: 'knowledge_search',
    description: '检索项目知识库（workspace/knowledge/）中的内容，返回匹配片段。',
    parameters: {
      type: 'object',
      properties: { query: { type: 'string' }, limit: { type: 'number', description: '默认 6' } },
      required: ['query'],
    },
    async execute(args = {}) {
      const q = String(args.query || '').trim();
      if (!q) throw new Error('query 不能为空');
      try { await indexFileContents(); } catch { /* ignore */ }
      const limit = Math.min(Math.max(Number(args.limit) || 6, 1), 20);
      const rows = searchFileContents(q, { limit: 40 }).filter((r) => r.path.startsWith('workspace/knowledge/')).slice(0, limit);
      return { ok: true, result: rows.length ? rows.map((r) => `- ${r.path}：${r.snippet}`).join('\n') : `知识库中没有找到与"${q}"相关的内容` };
    },
  },
];
