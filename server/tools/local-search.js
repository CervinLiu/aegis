// 本地检索工具：消息历史 / 文件内容 / 文件名
import { indexFileContents, searchFileContents, searchFiles, searchMessages } from '../p0/search.js';

export default [
  {
    name: 'local_search',
    description: '检索本地资料：历史对话消息、workspace/uploads 文件内容（全文索引）与文件名。适合找"之前说过的内容/某个文件里的数据"。',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '检索关键词' },
        scope: { type: 'string', enum: ['all', 'messages', 'contents', 'files'], description: '默认 all' },
        limit: { type: 'number', description: '每类最多返回条数，默认 10' },
      },
      required: ['query'],
    },
    async execute(args = {}) {
      const q = String(args.query || '').trim();
      if (!q) throw new Error('query 不能为空');
      const limit = Math.min(Math.max(Number(args.limit) || 10, 1), 30);
      const scope = args.scope || 'all';
      const lines = [];
      if (scope === 'all' || scope === 'messages') {
        const messages = searchMessages(q, { limit });
        if (messages.length) {
          lines.push(`【历史消息】${messages.length} 条`);
          for (const m of messages) lines.push(`- [${m.role}] ${m.snippet.replace(/\s+/g, ' ').slice(0, 180)}`);
        }
      }
      if (scope === 'all' || scope === 'contents') {
        try {
          await indexFileContents();
        } catch {
          /* ignore */
        }
        const contents = searchFileContents(q, { limit });
        if (contents.length) {
          lines.push(`【文件内容】${contents.length} 条`);
          for (const c of contents) lines.push(`- ${c.path}：${c.snippet.slice(0, 220)}`);
        }
      }
      if (scope === 'all' || scope === 'files') {
        const files = await searchFiles(q, { limit });
        if (files.length) {
          lines.push(`【文件】${files.length} 个`);
          for (const f of files) lines.push(`- ${f.path}（${f.size} B）`);
        }
      }
      return { ok: true, result: lines.length ? lines.join('\n') : `没有找到与"${q}"相关的本地内容` };
    },
  },
];
