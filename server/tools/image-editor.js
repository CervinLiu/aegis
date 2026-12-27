// 增强图片编辑工具（调整/滤镜/文字/图层/标注/边框/拼图/批量）
import { resolveDataPath, toRelPath } from '../util.js';
import {
  addBorder,
  adjustImage,
  batchProcess,
  drawAnnotations,
  makeCollage,
  overlayImage,
  overlayText,
} from '../p0/image-editor.js';

function absOf(rel) {
  return resolveDataPath(String(rel || ''), { mustExist: true });
}
function absList(list) {
  return (Array.isArray(list) ? list : []).map(absOf);
}
function result(data, label) {
  return { ok: true, result: label + '：' + data.path, files: [{ path: data.path, name: data.path.split('/').pop() }], data };
}

export default [
  {
    name: 'image_adjust',
    description: '图片调整/滤镜：亮度 brightness、对比度 contrast、饱和度 saturation、色相 hue、伽马 gamma、色温 temperature(-1~1)、模糊 blur、锐化 sharpen、中值 median、灰度 grayscale、棕褐 sepia、反相 negate、阈值 threshold、翻转 flip(h/v)、旋转 rotate、缩放 resize{width,height}、裁剪 crop{left,top,width,height}、格式 format/quality。',
    parameters: { type: 'object', properties: { path: { type: 'string' }, brightness: { type: 'number' }, contrast: { type: 'number' }, saturation: { type: 'number' }, hue: { type: 'number' }, gamma: { type: 'number' }, temperature: { type: 'number' }, blur: { type: 'number' }, sharpen: { type: 'boolean' }, median: { type: 'number' }, grayscale: { type: 'boolean' }, sepia: { type: 'boolean' }, negate: { type: 'boolean' }, threshold: { type: 'number' }, flip: { type: 'string', enum: ['h', 'v'] }, rotate: { type: 'number' }, resize: { type: 'object' }, crop: { type: 'object' }, format: { type: 'string' }, quality: { type: 'number' } }, required: ['path'] },
    async execute(args) {
      return result(await adjustImage(absOf(args.path), args), '图片已处理');
    },
  },
  {
    name: 'image_text',
    description: '给图片加文字：text、fontSize、color、stroke、strokeWidth、opacity、x、y、anchor、background、format/quality。',
    parameters: { type: 'object', properties: { path: { type: 'string' }, text: { type: 'string' }, fontSize: { type: 'number' }, color: { type: 'string' }, stroke: { type: 'string' }, strokeWidth: { type: 'number' }, opacity: { type: 'number' }, x: { type: 'number' }, y: { type: 'number' }, anchor: { type: 'string' }, background: { type: 'string' }, format: { type: 'string' }, quality: { type: 'number' } }, required: ['path', 'text'] },
    async execute(args) {
      return result(await overlayText(absOf(args.path), args), '已添加文字');
    },
  },
  {
    name: 'image_overlay',
    description: '把一张图片叠加到另一张上（图层合成）：base、overlay、scale、left、top、blend。',
    parameters: { type: 'object', properties: { base: { type: 'string' }, overlay: { type: 'string' }, scale: { type: 'number' }, left: { type: 'number' }, top: { type: 'number' }, blend: { type: 'string' } }, required: ['base', 'overlay'] },
    async execute(args) {
      return result(await overlayImage(absOf(args.base), absOf(args.overlay), args), '图层已合成');
    },
  },
  {
    name: 'image_annotate',
    description: '图片标注：shapes 数组，支持 rect{ x,y,w,h }、circle{ x,y,r }、line{ x1,y1,x2,y2 }、arrow、text{ x,y,text,fontSize }，可设 stroke 颜色与线宽。',
    parameters: { type: 'object', properties: { path: { type: 'string' }, shapes: { type: 'array', items: { type: 'object', properties: { type: { type: 'string', enum: ['rect', 'circle', 'line', 'arrow', 'text'] }, x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' }, r: { type: 'number' }, x1: { type: 'number' }, y1: { type: 'number' }, x2: { type: 'number' }, y2: { type: 'number' }, text: { type: 'string' }, stroke: { type: 'string' }, fill: { type: 'string' }, width: { type: 'number' }, fontSize: { type: 'number' } } } } }, required: ['path', 'shapes'] },
    async execute(args) {
      return result(await drawAnnotations(absOf(args.path), args), '已添加标注');
    },
  },
  {
    name: 'image_border',
    description: '给图片加边框/内边距：border、padding、color、format、quality。',
    parameters: { type: 'object', properties: { path: { type: 'string' }, border: { type: 'number' }, padding: { type: 'number' }, color: { type: 'string' }, format: { type: 'string' }, quality: { type: 'number' } }, required: ['path'] },
    async execute(args) {
      return result(await addBorder(absOf(args.path), args), '已加边框');
    },
  },
  {
    name: 'image_collage',
    description: '多图拼图：paths 图片数组、columns、cellWidth、cellHeight、gap、background、quality。',
    parameters: { type: 'object', properties: { paths: { type: 'array', items: { type: 'string' } }, columns: { type: 'number' }, cellWidth: { type: 'number' }, cellHeight: { type: 'number' }, gap: { type: 'number' }, background: { type: 'string' }, quality: { type: 'number' } }, required: ['paths'] },
    async execute(args) {
      return result(await makeCollage(absList(args.paths), args), '拼图已生成');
    },
  },
  {
    name: 'image_batch',
    description: '批量处理多张图片：paths 数组 + 同一组调整参数（同 image_adjust）。',
    parameters: { type: 'object', properties: { paths: { type: 'array', items: { type: 'string' } }, brightness: { type: 'number' }, contrast: { type: 'number' }, saturation: { type: 'number' }, hue: { type: 'number' }, gamma: { type: 'number' }, temperature: { type: 'number' }, blur: { type: 'number' }, sharpen: { type: 'boolean' }, grayscale: { type: 'boolean' }, sepia: { type: 'boolean' }, negate: { type: 'boolean' }, flip: { type: 'string', enum: ['h', 'v'] }, rotate: { type: 'number' }, resize: { type: 'object' }, crop: { type: 'object' }, format: { type: 'string' }, quality: { type: 'number' } }, required: ['paths'] },
    async execute(args) {
      const data = await batchProcess(absList(args.paths), args);
      return { ok: data.ok, result: `批量处理完成 ${data.count} 张${data.errors.length ? '，失败 ' + data.errors.length : ''}`, files: data.files.map((p) => ({ path: p, name: p.split('/').pop() })), data };
    },
  },
];
