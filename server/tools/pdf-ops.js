// PDF 操作工具：合并 / 拆分 / 重排 / 水印
import { resolveDataPath } from '../util.js';
import { mergePdfs, reorderPdf, splitPdf, watermarkPdf } from '../p0/pdf-ops.js';

function absOf(rel) {
  return resolveDataPath(String(rel || ''), { mustExist: true });
}

export default [
  {
    name: 'pdf_ops',
    description: 'PDF 编辑：merge 合并多个 PDF；split 提取指定页（pages="1-3,5"）；reorder 重排页面（order=[3,1,2]）；watermark 添加文字水印（ASCII 文字，opacity/size/diagonal 可选）。输出到 workspace/edited/ 新文件。',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['merge', 'split', 'reorder', 'watermark'] },
        path: { type: 'string', description: '主 PDF 路径（split/reorder/watermark 用）' },
        paths: { type: 'array', items: { type: 'string' }, description: 'merge 时的多个 PDF 路径' },
        pages: { type: 'string', description: 'split 的页码规格，如 "1-3,5"；watermark 可选，默认全部' },
        order: { type: 'array', items: { type: 'number' }, description: 'reorder 的页码顺序（1 起始）' },
        text: { type: 'string', description: 'watermark 文字' },
        opacity: { type: 'number' },
        size: { type: 'number' },
        diagonal: { type: 'boolean' },
      },
      required: ['action'],
    },
    async execute(args = {}) {
      const action = String(args.action || '');
      if (action === 'merge') {
        const inputs = (Array.isArray(args.paths) ? args.paths : []).map(absOf);
        const r = await mergePdfs(inputs);
        return { ok: true, result: `已合并 ${inputs.length} 个 PDF → ${r.path}（共 ${r.pages} 页）`, files: [{ path: r.path, name: r.path.split('/').pop() }], data: r };
      }
      if (action === 'split') {
        const r = await splitPdf(absOf(args.path), args.pages || '1');
        return { ok: true, result: `已提取页面 → ${r.path}（${r.pages} 页）`, files: [{ path: r.path, name: r.path.split('/').pop() }], data: r };
      }
      if (action === 'reorder') {
        const r = await reorderPdf(absOf(args.path), args.order);
        return { ok: true, result: `已重排页面 → ${r.path}（${r.pages} 页）`, files: [{ path: r.path, name: r.path.split('/').pop() }], data: r };
      }
      if (action === 'watermark') {
        const r = await watermarkPdf(absOf(args.path), args.text || '', {
          opacity: args.opacity,
          size: args.size,
          diagonal: args.diagonal !== false,
          pages: args.pages || 'all',
        });
        return { ok: true, result: `已添加水印 → ${r.path}（${r.watermarked}/${r.pages} 页）`, files: [{ path: r.path, name: r.path.split('/').pop() }], data: r };
      }
      throw new Error('action 仅支持 merge / split / reorder / watermark');
    },
  },
];
