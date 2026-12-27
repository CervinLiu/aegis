// Word 结构化编辑工具：列出块、按块改段落、插入段落、改表格单元格（输出新文件，保留原样式/图片）
import { resolveDataPath } from '../util.js';
import { insertDocxParagraph, readDocxBlocks, setDocxParagraph, setDocxTableCell } from '../p0/docx-blocks.js';

function absOf(rel) {
  return resolveDataPath(String(rel || ''), { mustExist: true });
}

function formatBlocks(blocks) {
  const lines = [];
  for (const b of blocks) {
    if (b.type === 'table') {
      lines.push(`[${b.index}] 表格${b.tableIndex}：${b.rows.length} 行 × ${Math.max(0, ...b.rows.map((r) => r.length))} 列`);
      b.rows.slice(0, 8).forEach((row, r) => lines.push(`    行${r}: ${row.map((c) => c.replace(/\s+/g, ' ').slice(0, 30)).join(' | ')}`));
    } else {
      const label = b.type === 'heading' ? `标题${b.level}（${b.style || '样式'}）` : '段落';
      lines.push(`[${b.index}] ${label}：${String(b.text || '').replace(/\s+/g, ' ').slice(0, 160)}`);
    }
  }
  return lines.join('\n');
}

export default [
  {
    name: 'docx_blocks',
    description: '读取 Word(.docx) 的结构化块列表：段落/标题/表格（带块索引 index，供 docx_set_paragraph / docx_insert_paragraph / docx_table_set 使用）。',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string', description: 'docx 路径，如 workspace/报告.docx' } },
      required: ['path'],
    },
    async execute(args = {}) {
      const parsed = await readDocxBlocks(absOf(args.path));
      return { ok: true, result: `共 ${parsed.blocks.length} 个块：\n${formatBlocks(parsed.blocks)}`, blocks: parsed.blocks };
    },
  },
  {
    name: 'docx_set_paragraph',
    description: '替换 Word 文档第 index 个块（段落）的文本，保留段落样式与第一个 run 的格式，输出新文件不覆盖原件。',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'docx 路径' },
        index: { type: 'number', description: '段落块索引（来自 docx_blocks）' },
        text: { type: 'string', description: '新文本' },
      },
      required: ['path', 'index', 'text'],
    },
    async execute(args = {}) {
      const r = await setDocxParagraph(absOf(args.path), args.index, args.text);
      return { ok: true, result: `已更新段落 [${args.index}]，输出：${r.path}`, files: [{ path: r.path, name: r.path.split('/').pop() }] };
    },
  },
  {
    name: 'docx_insert_paragraph',
    description: '在 Word 文档第 afterIndex 块之后插入新段落（afterIndex=-1 插到最前）；可用 heading=1/2/3 指定标题级别。输出新文件不覆盖原件。',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        afterIndex: { type: 'number', description: '插在该块之后；-1 表示最前' },
        text: { type: 'string' },
        heading: { type: 'number', description: '可选：标题级别 1-4（不传为普通段落）' },
        style: { type: 'string', description: '可选：Word 样式名（如 Heading1），优先级低于 heading 参数之外' },
      },
      required: ['path', 'afterIndex', 'text'],
    },
    async execute(args = {}) {
      const r = await insertDocxParagraph(absOf(args.path), args.afterIndex, args.text, { heading: args.heading, style: args.style || '' });
      return { ok: true, result: `已插入段落，输出：${r.path}`, files: [{ path: r.path, name: r.path.split('/').pop() }] };
    },
  },
  {
    name: 'docx_table_set',
    description: '修改 Word 文档中第 tableIndex 个表格的第 row 行第 col 列单元格文本（均从 0 开始）。输出新文件不覆盖原件。',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        tableIndex: { type: 'number' },
        row: { type: 'number' },
        col: { type: 'number' },
        text: { type: 'string' },
      },
      required: ['path', 'tableIndex', 'row', 'col', 'text'],
    },
    async execute(args = {}) {
      const r = await setDocxTableCell(absOf(args.path), args.tableIndex, args.row, args.col, args.text);
      return { ok: true, result: `已更新表格${args.tableIndex} 单元格 (${args.row},${args.col})，输出：${r.path}`, files: [{ path: r.path, name: r.path.split('/').pop() }] };
    },
  },
];
