// PowerPoint 结构化编辑/检查工具
import { resolveDataPath, HttpError } from '../util.js';
import { editPptxFile, inspectPptx } from '../p0/pptx-edit.js';

function absOf(p) {
  return resolveDataPath(String(p || ''), { mustExist: true, allowedRoots: ['workspace', 'uploads'] });
}

export default [
  {
    name: 'pptx_inspect',
    description: '读取 PPTX 每页摘要：标题、正文段落（要点）、形状数、备注文本。用于确认页序号后再用 pptx_edit 修改。',
    parameters: { type: 'object', properties: { path: { type: 'string', description: 'pptx 路径（workspace/ 或 uploads/）' } }, required: ['path'] },
    async execute(args = {}) {
      const abs = absOf(args.path);
      if (!/\.pptx$/i.test(abs)) throw new HttpError(400, '仅支持 .pptx 文件');
      const r = await inspectPptx(abs);
      const lines = r.slides.map((s) => `第 ${s.index} 页｜标题：${s.title || '（空）'}｜要点：${s.body.filter(Boolean).join(' / ') || '（空）'}${s.notes ? `｜备注：${s.notes.slice(0, 60)}` : ''}`);
      return { ok: true, result: `共 ${r.slides.length} 页：\n${lines.join('\n')}`, data: r };
    },
  },
  {
    name: 'pptx_edit',
    description: '结构化编辑 .pptx（默认另存 workspace/edited/，保留原件）。operations：set_title(slide,text)、set_bullets(slide,bullets[],bullet?)、reorder_slides(order[1..N])、delete_slide(slide)。标题/正文按占位符或字号/文本框推断；只改对应文本框段落，保留其余版式与 XML。',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: '源 pptx 路径' },
        operations: { type: 'array', items: { type: 'object' }, description: '操作数组' },
      },
      required: ['path', 'operations'],
    },
    async execute(args = {}) {
      if (!Array.isArray(args.operations) || !args.operations.length) throw new HttpError(400, 'operations 不能为空');
      const abs = absOf(args.path);
      if (!/\.pptx$/i.test(abs)) throw new HttpError(400, '仅支持 .pptx 文件');
      const r = await editPptxFile(abs, { operations: args.operations });
      return {
        ok: true,
        result: `已编辑 PPTX（${r.applied} 个操作，${r.slides} 页），另存为：${r.rel}\n操作：${r.details.join('；')}`,
        files: [{ path: r.rel, name: r.rel.split('/').pop() }],
        data: r,
      };
    },
  },
];
