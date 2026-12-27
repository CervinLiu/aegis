// 媒体理解 / 生成工具（需要用户配置视觉/语音/生图/生视频 API）
import { resolveDataPath } from '../util.js';
import {
  describeImage,
  describeVideo,
  generateImage,
  generateVideo,
  synthesizeSpeech,
  transcribeAudio,
} from '../p0/media-ai.js';

export default [
  {
    name: 'media_understand',
    description: '理解媒体内容：kind=image 看图片（视觉模型描述）、kind=video 看视频（抽帧+音轨转写后综合描述）、kind=audio 听音频（语音转写）。需要先配置对应模型 API。',
    parameters: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['image', 'video', 'audio'] },
        path: { type: 'string', description: '媒体文件相对路径，如 uploads/a.mp4' },
        prompt: { type: 'string', description: '可选：希望模型重点关注的内容' },
      },
      required: ['kind', 'path'],
    },
    async execute(args) {
      const abs = resolveDataPath(String(args.path || ''), { mustExist: true });
      if (args.kind === 'image') {
        const text = await describeImage(abs, { prompt: args.prompt });
        return { ok: true, result: text };
      }
      if (args.kind === 'audio') {
        const text = await transcribeAudio(abs);
        return { ok: true, result: '音频转写：\n' + text };
      }
      if (args.kind === 'video') {
        const data = await describeVideo(abs, { prompt: args.prompt });
        return { ok: true, result: data.summary, files: data.frames.map((p) => ({ path: p, name: p.split('/').pop() })) };
      }
      return { ok: false, result: 'kind 仅支持 image/video/audio' };
    },
  },
  {
    name: 'media_generate',
    description: '生成媒体：kind=image 生图（prompt）、kind=video 生视频（prompt，可能耗时数分钟）、kind=audio 生语音（prompt 即要朗读的文本）。需要配置对应生成 API。',
    parameters: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['image', 'video', 'audio'] },
        prompt: { type: 'string', description: '提示词 / 要合成的文本' },
        options: { type: 'object', description: '可选参数：size、voice、seconds、model 等' },
      },
      required: ['kind', 'prompt'],
    },
    async execute(args) {
      const options = (args.options && typeof args.options === 'object') ? args.options : {};
      if (args.kind === 'image') {
        const data = await generateImage(String(args.prompt || ''), options);
        return { ok: true, result: `已生成 ${data.files.length} 张图片：${data.files.join('、')}`, files: data.files.map((p) => ({ path: p, name: p.split('/').pop() })) };
      }
      if (args.kind === 'video') {
        const data = await generateVideo(String(args.prompt || ''), options);
        return { ok: true, result: `已生成视频：${data.path}`, files: [{ path: data.path, name: data.path.split('/').pop() }] };
      }
      if (args.kind === 'audio') {
        const data = await synthesizeSpeech(String(args.prompt || ''), options);
        return { ok: true, result: `已生成语音：${data.path}`, files: [{ path: data.path, name: data.path.split('/').pop() }] };
      }
      return { ok: false, result: 'kind 仅支持 image/video/audio' };
    },
  },
];
