// 进阶视频编辑：变速、倒放、旋转翻转、淡入淡出、图片序列转视频
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { WORKSPACE_DIR } from '../util.js';
import { ffmpeg, probeMedia, extractAudio, burnSubtitles } from './media.js';
import { transcribeAudioSrt } from './media-ai.js';

function outPath(prefix, ext) {
  const dir = path.join(WORKSPACE_DIR, 'media');
  fs.mkdirSync(dir, { recursive: true });
  const safeExt = String(ext || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
  return path.join(dir, `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}.${safeExt}`);
}
function toRel(abs) {
  return 'workspace/media/' + path.basename(abs);
}
function clamp(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function atempoChain(speed) {
  const parts = [];
  let s = speed;
  while (s > 2) { parts.push('atempo=2'); s /= 2; }
  while (s < 0.5) { parts.push('atempo=0.5'); s /= 0.5; }
  parts.push(`atempo=${s.toFixed(4)}`);
  return parts.join(',');
}

/** 变速（0.25~4 倍，含音频） */
export async function changeSpeed(input, { speed = 2, keepAudio = true } = {}) {
  const rate = clamp(speed, 0.25, 4, 1);
  const srcInfo = await probeMedia(input).catch(() => ({}));
  const hasAudio = Boolean(srcInfo.audio) && Boolean(keepAudio);
  const out = outPath('video-speed', 'mp4');
  const videoFilter = `setpts=${(1 / rate).toFixed(4)}*PTS`;
  const args = ['-y', '-i', input];
  if (hasAudio) {
    args.push('-filter_complex', `[0:v]${videoFilter}[v];[0:a]${atempoChain(rate)}[a]`, '-map', '[v]', '-map', '[a]');
  } else {
    args.push('-vf', videoFilter, '-an');
  }
  args.push('-c:v', 'libx264', '-preset', 'veryfast');
  if (hasAudio) args.push('-c:a', 'aac');
  args.push(out);
  await ffmpeg(args);
  const info = await probeMedia(out);
  return { ok: true, path: toRel(out), abs: out, speed: rate, duration: info.duration, hasAudio };
}

/** 倒放（视频+音频） */
export async function reverseVideo(input) {
  const info = await probeMedia(input).catch(() => ({}));
  // reverse 需要把整段视频解码进内存：加时长/分辨率护栏，避免长视频 OOM
  if (Number(info.duration) > 600) {
    throw new Error(`倒放需要整段解码进内存，当前视频时长 ${Number(info.duration).toFixed(0)} 秒超过 10 分钟上限，已拒绝执行；请先裁剪片段。`);
  }
  if (info.video && Number(info.video.width) * Number(info.video.height) > 1920 * 1080 * 1.5) {
    throw new Error('倒放需要整段解码进内存，当前视频分辨率过高（超过 1080p 约 1.5 倍），请先转码/缩放后再试。');
  }
  const hasAudio = Boolean(info.audio);
  const out = outPath('video-reverse', 'mp4');
  const args = ['-y', '-i', input, '-vf', 'reverse'];
  if (hasAudio) args.push('-af', 'areverse', '-c:a', 'aac');
  else args.push('-an');
  args.push('-c:v', 'libx264', '-preset', 'veryfast', out);
  await ffmpeg(args);
  return { ok: true, path: toRel(out), abs: out, hasAudio };
}

/** 旋转/翻转：rotate=90/180/270，flip=h/v */
export async function rotateFlipVideo(input, { rotate = 0, flip = '' } = {}) {
  const filters = [];
  const deg = Number(rotate) || 0;
  if (deg === 90) filters.push('transpose=1');
  else if (deg === 180) filters.push('transpose=1,transpose=1');
  else if (deg === 270) filters.push('transpose=2');
  if (flip === 'h') filters.push('hflip');
  if (flip === 'v') filters.push('vflip');
  if (!filters.length) throw new Error('rotate 仅支持 90/180/270，flip 仅支持 h/v');
  const info = await probeMedia(input).catch(() => ({}));
  const hasAudio = Boolean(info.audio);
  const out = outPath('video-rotate', 'mp4');
  const args = ['-y', '-i', input, '-vf', filters.join(','), '-c:v', 'libx264', '-preset', 'veryfast'];
  if (hasAudio) args.push('-c:a', 'copy');
  else args.push('-an');
  args.push(out);
  await ffmpeg(args);
  return { ok: true, path: toRel(out), abs: out };
}

/** 淡入淡出（视频画面 + 音频） */
export async function fadeVideo(input, { fadeIn = 1, fadeOut = 1 } = {}) {
  const info = await probeMedia(input);
  const duration = Number(info.duration) || 0;
  if (!duration) throw new Error('无法读取视频时长');
  const fin = clamp(fadeIn, 0, duration, 0);
  const fout = clamp(fadeOut, 0, duration - fin, 0);
  const vf = [];
  const af = [];
  if (fin > 0) { vf.push(`fade=t=in:st=0:d=${fin}`); af.push(`afade=t=in:st=0:d=${fin}`); }
  if (fout > 0) { vf.push(`fade=t=out:st=${(duration - fout).toFixed(3)}:d=${fout}`); af.push(`afade=t=out:st=${(duration - fout).toFixed(3)}:d=${fout}`); }
  const out = outPath('video-fade', 'mp4');
  const args = ['-y', '-i', input];
  const hasAudio = Boolean(info.audio);
  if (vf.length) args.push('-vf', vf.join(','));
  if (af.length && hasAudio) args.push('-af', af.join(','));
  args.push('-c:v', 'libx264', '-preset', 'veryfast');
  if (hasAudio) args.push('-c:a', 'aac'); else args.push('-an');
  args.push(out);
  await ffmpeg(args);
  return { ok: true, path: toRel(out), abs: out };
}

/** 图片序列 → 视频（每张图片停留 durationPerImage 秒） */
export async function imagesToVideo(images, { durationPerImage = 2, fps = 25, width = 1280, height = 720 } = {}) {
  const list = (Array.isArray(images) ? images : []).filter(Boolean);
  if (!list.length) throw new Error('没有输入图片');
  const per = clamp(durationPerImage, 0.2, 30, 2);
  // P1-7：宽高/fps 必须是范围内整数，绝不把字符串拼进 filtergraph
  const w = Number(width); const h = Number(height); const f = Number(fps);
  if (!Number.isInteger(w) || w < 16 || w > 7680) throw new Error('width 必须是 16–7680 的整数');
  if (!Number.isInteger(h) || h < 16 || h > 7680) throw new Error('height 必须是 16–7680 的整数');
  if (!Number.isInteger(f) || f < 1 || f > 120) throw new Error('fps 必须是 1–120 的整数');
  const listFile = outPath('images-list', 'txt');
  // concat demuxer 的 duration 需写在每个 file 行之后；最后一张重复一次以让 duration 生效
  const content = list.map((file) => `file '${file.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join(`\nduration ${per}\n`) + `\nduration ${per}\nfile '${list[list.length - 1].replace(/\\/g, '/').replace(/'/g, "'\\''")}'`;
  await fsp.writeFile(listFile, content, 'utf8');
  const out = outPath('images-video', 'mp4');
  try {
    await ffmpeg(['-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-vf', `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,format=yuv420p`, '-r', String(f), '-c:v', 'libx264', '-preset', 'veryfast', out]);
  } finally {
    await fsp.unlink(listFile).catch(() => {});
  }
  return { ok: true, path: toRel(out), abs: out };
}

/** 自动生成字幕（语音转写→SRT）并烧录到视频 */
export async function generateAndBurnSubtitles(input, { language = 'zh' } = {}) {
  const audio = await extractAudio(input, { format: 'mp3' });
  const srt = await transcribeAudioSrt(audio.abs, { language });
  const dir = path.join(WORKSPACE_DIR, 'media');
  await fsp.mkdir(dir, { recursive: true });
  const srtAbs = path.join(dir, 'subs-' + Date.now().toString(36) + '.srt');
  await fsp.writeFile(srtAbs, srt, 'utf8');
  const burned = await burnSubtitles(input, srtAbs);
  return { ok: true, path: burned.path, abs: burned.abs, srt: 'workspace/media/' + path.basename(srtAbs), srtAbs, content: srt.slice(0, 2000) };
}
