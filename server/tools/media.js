// 媒体编辑工具：探测/视频裁剪/转码/抽帧/提取音轨/音频编辑/图片编辑/拼接
import { resolveDataPath } from '../util.js';
import {
  concatVideos,
  editAudio,
  editImage,
  extractAudio,
  extractFrames,
  probeImage,
  probeMedia,
  trimVideo,
  convertVideo,
} from '../p0/media.js';

function absOf(rel) {
  return resolveDataPath(String(rel || ''), { mustExist: true });
}
function relOf(abs) {
  return toRelPath(abs);
}
function wrap(fn, describe) {
  return async (args) => {
    const input = absOf(args.path);
    const data = await fn(input, args);
    return {
      ok: true,
      result: describe(data, args),
      files: data.files || (data.path ? [{ path: data.path, name: data.path.split('/').pop() }] : []),
      data,
    };
  };
}

export default [
  {
    name: 'media_probe',
    description: '读取图片/视频/音频的媒体信息（时长、分辨率、编码、音轨等）。',
    parameters: { type: 'object', properties: { path: { type: 'string', description: '媒体文件相对路径，如 uploads/a.mp4' } }, required: ['path'] },
    async execute(args) {
      const abs = absOf(args.path);
      const ext = abs.split('.').pop().toLowerCase();
      const info = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'tiff'].includes(ext) ? await probeImage(abs) : await probeMedia(abs);
      return { ok: true, result: JSON.stringify(info, null, 2), info };
    },
  },
  {
    name: 'media_video_trim',
    description: '裁剪视频片段：start 起始秒数，duration 保留时长（秒）。',
    parameters: { type: 'object', properties: { path: { type: 'string' }, start: { type: 'number' }, duration: { type: 'number' } }, required: ['path'] },
    execute: wrap(trimVideo, (d, a) => `视频已裁剪：${d.path}（从 ${a.start || 0}s 起，时长 ${a.duration || '到结尾'}s）`),
  },
  {
    name: 'media_video_convert',
    description: '视频转码/压缩：format 输出格式，crf 质量（18~32，越大文件越小），scale 如 1280:720。',
    parameters: { type: 'object', properties: { path: { type: 'string' }, format: { type: 'string' }, crf: { type: 'number' }, scale: { type: 'string' } }, required: ['path'] },
    execute: wrap(convertVideo, (d) => `视频已转码：${d.path}`),
  },
  {
    name: 'media_video_frames',
    description: '从视频抽帧（图片）：at 起始秒，count 张数，interval 间隔秒。',
    parameters: { type: 'object', properties: { path: { type: 'string' }, at: { type: 'number' }, count: { type: 'number' }, interval: { type: 'number' } }, required: ['path'] },
    execute: wrap(extractFrames, (d) => `已抽帧 ${d.files.length} 张：${d.files.join('、')}`),
  },
  {
    name: 'media_extract_audio',
    description: '从视频提取音轨为音频文件（mp3/wav）。',
    parameters: { type: 'object', properties: { path: { type: 'string' }, format: { type: 'string' } }, required: ['path'] },
    execute: wrap(extractAudio, (d) => `已提取音轨：${d.path}`),
  },
  {
    name: 'media_audio_edit',
    description: '音频裁剪/转码/调音量：start、duration（秒）、format（mp3/wav）、volume（1 为原音量）。',
    parameters: { type: 'object', properties: { path: { type: 'string' }, start: { type: 'number' }, duration: { type: 'number' }, format: { type: 'string' }, volume: { type: 'number' } }, required: ['path'] },
    execute: wrap(editAudio, (d) => `音频已处理：${d.path}`),
  },
  {
    name: 'media_image_edit',
    description: '图片编辑：resize{width,height}、crop{left,top,width,height}、rotate 角度、grayscale、format(jpg/png/webp)、quality、watermarkText 文字水印。',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        resize: { type: 'object', properties: { width: { type: 'number' }, height: { type: 'number' } } },
        crop: { type: 'object', properties: { left: { type: 'number' }, top: { type: 'number' }, width: { type: 'number' }, height: { type: 'number' } } },
        rotate: { type: 'number' },
        grayscale: { type: 'boolean' },
        format: { type: 'string' },
        quality: { type: 'number' },
        watermarkText: { type: 'string' },
      },
      required: ['path'],
    },
    execute: wrap(editImage, (d) => `图片已处理：${d.path}`),
  },
  {
    name: 'media_video_concat',
    description: '拼接多个视频（按 paths 顺序）。',
    parameters: { type: 'object', properties: { paths: { type: 'array', items: { type: 'string' } } }, required: ['paths'] },
    async execute(args) {
      const inputs = (Array.isArray(args.paths) ? args.paths : []).map(absOf);
      if (inputs.length < 2) throw new Error('至少需要两个视频');
      const data = await concatVideos(inputs, {});
      return { ok: true, result: `视频已拼接：${data.path}`, files: [{ path: data.path, name: data.path.split('/').pop() }], data };
    },
  },
];
