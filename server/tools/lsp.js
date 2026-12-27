// LSP 工具：诊断/悬停/定义/引用/文档符号/工作区符号/补全
import { runLsp } from '../p0/lsp.js';

export default [
  {
    name: 'lsp',
    description: '调用语言服务器（LSP）：action=diagnostics（语法/类型诊断）、hover（悬停类型/文档）、definition（跳转定义）、references（引用）、document_symbols（文件符号）、workspace_symbols（工作区符号）、completion（补全）。需要本机安装语言服务器（typescript-language-server/pyright-langserver/gopls/rust-analyzer 等）或在 config.json 的 lsp.servers 配置。line/column 从 1 开始。',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['diagnostics', 'hover', 'definition', 'references', 'document_symbols', 'workspace_symbols', 'completion'] },
        path: { type: 'string', description: '文件路径（workspace/ 或 uploads/；workspace_symbols 可省略）' },
        line: { type: 'number', description: '行号（1 起）' },
        column: { type: 'number', description: '列号（1 起）' },
        language: { type: 'string', description: '可选：typescript/javascript/python/go/rust/java 或自定义配置 key' },
        query: { type: 'string', description: 'workspace_symbols 搜索词' },
        timeoutMs: { type: 'number' },
      },
      required: ['action'],
    },
    async execute(args = {}) {
      const r = await runLsp({ action: args.action, path: args.path, line: args.line, column: args.column, language: args.language, query: args.query, timeoutMs: args.timeoutMs });
      return { ok: true, result: r.result, data: r.data };
    },
  },
];
