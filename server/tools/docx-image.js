// Word 图片插入工具
import { resolveDataPath, HttpError } from '../util.js';
import { insertDocxImage } from '../p0/docx-image.js';

export default [
  {
    name: 'docx_insert_image',
    description: '在已有 .docx 的第 afterIndex 块之后插入本地图片（afterIndex=-1 插到最前），建立 media 关系与 drawing XML，默认另存不覆盖原件。支持 png/jpg/jpeg/gif/bmp；默认宽 12cm，高度按比例（可用 widthCm/heightCm 覆盖）。',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'docx 路径' },
        image: { type: 'string', description: '图片路径（workspace/ 或 uploads/）' },
        afterIndex: { type: 'number', description: '插在该块之后；-1 表示最前，默认 -1' },
        widthCm: { type: 'number', description: '宽度（厘米），默认 12，上限 30' },
        heightCm: { type: 'number', description: '可选：高度（厘米），省略按比例' },
        alt: { type: 'string', description: '可选：替代文字' },
      },
      required: ['path', 'image'],
    },
    async execute(args = {}) {
      const abs = resolveDataPath(String(args.path || ''), { mustExist: true, allowedRoots: ['workspace', 'uploads'] });
      if (!/\.docx$/i.test(abs)) throw new HttpError(400, '仅支持 .docx 文件');
      const imageAbs = resolveDataPath(String(args.image || ''), { mustExist: true, allowedRoots: ['workspace', 'uploads'] });
      const r = await insertDocxImage(abs, { imageAbs, afterIndex: args.afterIndex === undefined ? -1 : args.afterIndex, widthCm: args.widthCm, heightCm: args.heightCm, alt: args.alt || '' });
      return {
        ok: true,
        result: `已插入图片（${r.widthCm}×${r.heightCm} cm，${r.image.width}×${r.image.height}px）到块 ${r.afterIndex} 之后，输出：${r.path}`,
        files: [{ path: r.path, name: r.path.split('/').pop() }],
        data: r,
      };
    },
  },
];
