// 进阶视频编辑工具：变速/倒放/旋转翻转/淡入淡出/图片序列转视频
import { resolveDataPath } from '../util.js';
import { changeSpeed, fadeVideo, generateAndBurnSubtitles, imagesToVideo, reverseVideo, rotateFlipVideo } from '../p0/video-advanced.js';

function absOf(rel) {
  return resolveDataPath(String(rel || ''), { mustExist: true });
}
function wrap(fn, describe) {
  return async (args) => {
    const input = absOf(args.path);
    const data = await fn(input, args);
    return { ok: true, result: describe(data, args), files: data.path ? [{ path: data.path, name: data.path.split('/').pop() }] : [], data };
  };
}

export default [
  {
    name: 'media_video_speed',
    description: '视频变速（0.25~4 倍，音画同步；无音轨视频自动走纯视频分支）。',
    parameters: { type: 'object', properties: { path: { type: 'string' }, speed: { type: 'number' }, keepAudio: { type: 'boolean', description: '是否保留音频，默认 true；无音轨时自动忽略' } }, required: ['path', 'speed'] },
    execute: wrap(changeSpeed, (d) => `视频已变速 ${d.speed}x${d.hasAudio === false ? '（无声）' : ''}：${d.path}（时长 ${Number(d.duration).toFixed(2)}s）`),
  },
  {
    name: 'media_video_reverse',
    description: '视频倒放（视频+音频）。',
    parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
    execute: wrap(reverseVideo, (d) => `视频已倒放：${d.path}`),
  },
  {
    name: 'media_video_rotate',
    description: '视频旋转/翻转：rotate=90/180/270，flip=h(水平)/v(垂直)。',
    parameters: { type: 'object', properties: { path: { type: 'string' }, rotate: { type: 'number' }, flip: { type: 'string' } }, required: ['path'] },
    execute: wrap(rotateFlipVideo, (d) => `视频已旋转/翻转：${d.path}`),
  },
  {
    name: 'media_video_fade',
    description: '视频淡入淡出：fadeIn/fadeOut 秒数。',
    parameters: { type: 'object', properties: { path: { type: 'string' }, fadeIn: { type: 'number' }, fadeOut: { type: 'number' } }, required: ['path'] },
    execute: wrap(fadeVideo, (d) => `视频已加淡入淡出：${d.path}`),
  },
  {
    name: 'media_video_subtitles',
    description: '自动生成字幕：提取音频→语音转写为 SRT→烧录到视频（需要配置语音转写 API）。',
    parameters: { type: 'object', properties: { path: { type: 'string' }, language: { type: 'string' } }, required: ['path'] },
    async execute(args) {
      const abs = absOf(args.path);
      const data = await generateAndBurnSubtitles(abs, { language: args.language || 'zh' });
      return { ok: true, result: `字幕已生成并烧录：${data.path}（SRT：${data.srt}）`, files: [{ path: data.path, name: data.path.split('/').pop() }, { path: data.srt, name: data.srt.split('/').pop() }], data };
    },
  },
  {
    name: 'media_images_to_video',
    description: '把多张图片按顺序转成视频：paths 图片路径数组，durationPerImage 每张停留秒数。',
    parameters: {
      type: 'object',
      properties: { paths: { type: 'array', items: { type: 'string' } }, durationPerImage: { type: 'number' }, width: { type: 'number' }, height: { type: 'number' } },
      required: ['paths'],
    },
    async execute(args) {
      const images = (Array.isArray(args.paths) ? args.paths : []).map(absOf);
      const data = await imagesToVideo(images, args);
      return { ok: true, result: `图片序列已合成视频：${data.path}`, files: [{ path: data.path, name: data.path.split('/').pop() }], data };
    },
  },
];
