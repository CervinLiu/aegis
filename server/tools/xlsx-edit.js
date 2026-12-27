// Excel 结构化编辑工具
import { resolveDataPath, HttpError } from '../util.js';
import { editXlsxFile } from '../p0/xlsx-edit.js';

export default [
  {
    name: 'xlsx_edit',
    description: '结构化编辑 .xlsx（默认另存到 workspace/edited/，保留原件；可用 output 指定输出路径）。operations 支持：set_cell（value 或 formula + style）、append_rows、column_widths（widths/autoFit）、freeze（rows/columns）、auto_filter（range?）、merge（range）、style_range（range+style）、add_sheet（name, header?）、rename_sheet（from/to）、remove_sheet（name）、delete_rows（start/count）。',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: '源 xlsx 路径（uploads/ 或 workspace/）' },
        output: { type: 'string', description: '可选：输出 workspace 路径；默认 workspace/edited/原文件名.xlsx' },
        operations: { type: 'array', description: '操作数组', items: { type: 'object' } },
      },
      required: ['path', 'operations'],
    },
    async execute(args = {}) {
      if (!Array.isArray(args.operations) || !args.operations.length) throw new HttpError(400, 'operations 不能为空');
      const abs = resolveDataPath(String(args.path || ''), { mustExist: true, allowedRoots: ['workspace', 'uploads'] });
      if (!/\.xlsx$/i.test(abs)) throw new HttpError(400, '仅支持 .xlsx 文件');
      const r = await editXlsxFile(abs, { operations: args.operations, output: args.output || '' });
      return {
        ok: true,
        result: `已编辑 xlsx（${r.applied} 个操作，工作表：${r.sheets.join('、')}），另存为：${r.path}\n操作：${r.details.join('；')}`,
        files: [{ path: r.path, name: r.path.split('/').pop() }],
        data: r,
      };
    },
  },
];
