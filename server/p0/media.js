// 媒体基础能力：ffmpeg/ffprobe 定位与视频/音频处理，sharp 图片编辑
import { createRequire } from 'node:module';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR, WORKSPACE_DIR } from '../util.js';
import { runProcess } from './process.js';

const require = createRequire(import.meta.url);

const ARCH_BY_NODE = { x64: 'x86_64', arm64: 'aarch64', arm: 'arm', ia32: 'x86', ppc64: 'ppc64', s390x: 's390x', riscv64: 'riscv64', loong64: 'loongarch64' };

/** 读取二进制架构（ELF e_machine / PE machine / Mach-O），无法识别返回 'unknown' */
export function readBinaryArch(file) {
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const buf = Buffer.alloc(4096);
      const n = fs.readSync(fd, buf, 0, buf.length, 0);
      if (n >= 20 && buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46) {
        const le = buf[5] === 1;
        const machine = le ? buf.readUInt16LE(18) : buf.readUInt16BE(18);
        const map = { 0x3e: 'x86_64', 0xb7: 'aarch64', 0x28: 'arm', 0x03: 'x86', 0x15: 'ppc64', 0x16: 's390x', 0xf3: 'riscv64', 0x102: 'loongarch64' };
        return map[machine] || `elf-machine-${machine.toString(16)}`;
      }
      if (n >= 64 && buf[0] === 0x4d && buf[1] === 0x5a) {
        const peOff = buf.readUInt32LE(0x3c);
        if (peOff > 0 && peOff + 6 <= n && buf.toString('latin1', peOff, peOff + 4) === 'PE\0\0') {
          const machine = buf.readUInt16LE(peOff + 4);
          const map = { 0x8664: 'x86_64', 0xaa64: 'aarch64', 0x14c: 'x86' };
          return map[machine] || `pe-machine-${machine.toString(16)}`;
        }
      }
      if (n >= 8) {
        const magic = buf.readUInt32BE(0);
        if ([0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe].includes(magic)) return 'macho';
      }
    } finally { fs.closeSync(fd); }
  } catch { /* ignore */ }
  return 'unknown';
}

function modeString(file) {
  try { return (fs.statSync(file).mode & 0o777).toString(8).padStart(4, '0'); } catch { return ''; }
}

/**
 * 检查一个候选二进制：存在性、执行权限（POSIX 下尝试补齐 x 位）、架构是否匹配当前平台
 * @param {string} file
 * @param {{tryRepair?: boolean}} opts
 */
export function inspectBinary(file, { tryRepair = true } = {}) {
  const expectedArch = ARCH_BY_NODE[process.arch] || process.arch;
  const out = { candidate: String(file || ''), path: '', exists: false, executable: false, repaired: false, mode: '', arch: 'unknown', expectedArch, compatible: null, size: 0, status: 'missing', note: '' };
  if (!file) return out;
  let st;
  try { st = fs.statSync(file); } catch { return out; }
  if (!st.isFile()) { out.exists = false; out.status = 'missing'; out.note = '不是普通文件'; return out; }
  out.exists = true; out.size = st.size;
  let mode = st.mode & 0o777;
  out.mode = mode.toString(8).padStart(4, '0');
  if (process.platform !== 'win32') {
    try { fs.accessSync(file, fs.constants.X_OK); out.executable = true; } catch {
      if (tryRepair) {
        try { fs.chmodSync(file, mode | 0o111); mode = fs.statSync(file).mode & 0o777; out.mode = mode.toString(8).padStart(4, '0'); fs.accessSync(file, fs.constants.X_OK); out.executable = true; out.repaired = true; } catch { /* 无权限修复 */ }
      }
    }
  } else {
    out.executable = true; // Windows 无 POSIX x 位；实际可执行性由探针验证
  }
  out.arch = readBinaryArch(file);
  if (out.arch === 'unknown' || out.arch === 'macho') out.compatible = null; // 脚本/无法识别不直接判死，交给探针
  else out.compatible = out.arch === expectedArch;
  if (!out.executable) { out.status = 'not_executable'; out.note = `文件存在但不可执行（mode=${out.mode}）；请 chmod +x 或重新 npm ci`; }
  else if (out.compatible === false) { out.status = 'arch_mismatch'; out.note = `二进制架构 ${out.arch} 与当前平台 ${process.platform}/${process.arch}（期望 ${expectedArch}）不匹配，请在目标平台 npm ci 重新安装依赖`; }
  else { out.status = 'ok'; out.path = file; }
  return out;
}

function candidateList(envName, modules, localName, exe) {
  const list = [];
  if (process.env[envName] && fs.existsSync(process.env[envName])) list.push({ path: process.env[envName], source: 'env:' + envName });
  for (const moduleName of modules) {
    try {
      const mod = require(moduleName);
      const candidate = typeof mod === 'string' ? mod : (mod && mod.path);
      if (candidate && fs.existsSync(candidate)) list.push({ path: candidate, source: moduleName });
    } catch { /* 未安装 */ }
  }
  const local = path.join(DATA_DIR, '..', 'tools', localName, exe);
  if (fs.existsSync(local)) list.push({ path: local, source: 'local-tools' });
  return list;
}

function inspectCandidateList(envName, modules, localName, exe) {
  const candidates = candidateList(envName, modules, localName, exe);
  let firstBroken = null;
  for (const c of candidates) {
    const info = inspectBinary(c.path, { tryRepair: true });
    info.source = c.source;
    if (info.status === 'ok') return info;
    if (!firstBroken) firstBroken = info;
  }
  if (firstBroken) return firstBroken;
  return { candidate: '', path: '', exists: false, executable: false, repaired: false, mode: '', arch: 'unknown', expectedArch: ARCH_BY_NODE[process.arch] || process.arch, compatible: null, size: 0, status: 'missing', note: '未找到二进制（未安装依赖或未设置路径）', source: '' };
}

function resolveBin(envName, modules, localName, exe) {
  return inspectCandidateList(envName, modules, localName, exe).path || '';
}

export function ffmpegPath() {
  return resolveBin('WH_FFMPEG_PATH', ['@ffmpeg-installer/ffmpeg', 'ffmpeg-static'], 'ffmpeg', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
}
export function ffprobePath() {
  return resolveBin('WH_FFPROBE_PATH', ['@ffprobe-installer/ffprobe', 'ffprobe-static'], 'ffprobe', process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe');
}

/** 供环境自检/诊断使用：返回可执行路径或存在的损坏候选（not_executable / arch_mismatch / missing） */
export function mediaBinaryInfo(kind = 'ffmpeg', { tryRepair = true } = {}) {
  const isFf = kind === 'ffmpeg';
  const envName = isFf ? 'WH_FFMPEG_PATH' : 'WH_FFPROBE_PATH';
  const modules = isFf ? ['@ffmpeg-installer/ffmpeg', 'ffmpeg-static'] : ['@ffprobe-installer/ffprobe', 'ffprobe-static'];
  const exe = process.platform === 'win32' ? (isFf ? 'ffmpeg.exe' : 'ffprobe.exe') : kind;
  const candidates = candidateList(envName, modules, kind, exe);
  let firstBroken = null;
  for (const c of candidates) {
    const info = inspectBinary(c.path, { tryRepair });
    info.source = c.source;
    info.kind = kind;
    if (info.status === 'ok') return info;
    if (!firstBroken) firstBroken = info;
  }
  if (firstBroken) { firstBroken.kind = kind; return firstBroken; }
  return { kind, candidate: '', path: '', exists: false, executable: false, repaired: false, mode: '', arch: 'unknown', expectedArch: ARCH_BY_NODE[process.arch] || process.arch, compatible: null, size: 0, status: 'missing', note: '未找到二进制（未安装依赖或未设置路径）', source: '' };
}

function mediaBinaryError(kind, info) {
  const label = kind === 'ffmpeg' ? 'ffmpeg' : 'ffprobe';
  if (info && info.status === 'not_executable') return `${label} 存在但不可执行：${info.candidate}（mode=${info.mode}，chmod 修复失败）；请对该文件 chmod +x 或重新 npm ci`;
  if (info && info.status === 'arch_mismatch') return `${label} 架构不匹配：${info.candidate}（${info.arch}，当前 ${process.platform}/${process.arch}）；请在目标平台重新 npm ci 安装依赖`;
  return `未找到 ${label}：请安装 @${kind}-installer/${kind} 或设置 WH_${kind.toUpperCase()}_PATH`;
}

export function hasFfmpeg() {
  return Boolean(ffmpegPath() && ffprobePath());
}

async function run(bin, args, { timeoutMs = 10 * 60 * 1000, maxStdout = 8 * 1024 * 1024 } = {}) {
  const r = await runProcess(bin, args, { timeoutMs, maxStdout, maxStderr: 128 * 1024, windowsHide: true });
  return {
    ok: r.ok,
    code: r.code,
    stdout: r.stdout,
    stderr: r.timedOut ? `执行超时（${timeoutMs}ms），已终止进程树\n${r.stderr || ''}` : (r.stderr || r.error || ''),
    timedOut: r.timedOut,
    truncated: r.truncated,
  };
}

export async function ffmpeg(args, opts) {
  const info = mediaBinaryInfo('ffmpeg');
  const bin = info.path;
  if (!bin) throw new Error(mediaBinaryError('ffmpeg', info));
  const r = await run(bin, args, opts);
  if (!r.ok) {
    // 清理失败/超时产生的半截输出文件（ffmpeg 约定最后一个参数是输出），避免残留被误当成品
    const outArg = args[args.length - 1];
    if (typeof outArg === 'string' && path.isAbsolute(outArg) && /\.(mp4|webm|mkv|mov|mp3|wav|m4a|aac|ogg|flac|png|jpg|jpeg|gif|webp|srt|ass)$/i.test(outArg)) {
      await fsp.unlink(outArg).catch(() => {});
    }
    throw new Error((r.timedOut ? 'ffmpeg 执行超时：' : 'ffmpeg 执行失败：') + (r.stderr || '').trim().split('\n').slice(-4).join(' '));
  }
  return r;
}

/** 解析媒体信息（时长/分辨率/编码/音轨） */
export async function probeMedia(file) {
  const info = mediaBinaryInfo('ffprobe');
  const bin = info.path;
  if (!bin) {
    if (info.exists) throw new Error(mediaBinaryError('ffprobe', info));
    const stat = await fsp.stat(file);
    return { ok: true, limited: true, size: stat.size, format: path.extname(file).slice(1).toLowerCase() };
  }
  const r = await run(bin, ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', file]);
  if (!r.ok) throw new Error('ffprobe 失败：' + (r.stderr || r.stdout).slice(0, 300));
  const data = JSON.parse(r.stdout || '{}');
  const video = (data.streams || []).find((s) => s.codec_type === 'video');
  const audio = (data.streams || []).find((s) => s.codec_type === 'audio');
  return {
    ok: true,
    duration: Number(data.format?.duration) || 0,
    size: Number(data.format?.size) || 0,
    format: data.format?.format_name || '',
    bitrate: Number(data.format?.bit_rate) || 0,
    video: video ? { codec: video.codec_name, width: video.width, height: video.height, fps: video.r_frame_rate } : null,
    audio: audio ? { codec: audio.codec_name, sampleRate: Number(audio.sample_rate) || 0, channels: audio.channels } : null,
  };
}

function outPath(prefix, ext) {
  const dir = path.join(WORKSPACE_DIR, 'media');
  fs.mkdirSync(dir, { recursive: true });
  const safeExt = String(ext || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
  return path.join(dir, `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}.${safeExt}`);
}

function safeEnum(value, allowed, fallback, label = '格式') {
  const v = String(value || '').toLowerCase().replace(/^\./, '');
  if (!allowed.includes(v)) {
    throw new Error(`不支持的${label}：${value}（支持 ${allowed.join('/')}）`);
  }
  return v;
}

function finiteNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function toRel(abs) {
  return 'workspace/media/' + path.basename(abs);
}

/** 视频裁剪（秒） */
export async function trimVideo(input, { start = 0, duration, reencode = true } = {}) {
  const out = outPath('video-trim', 'mp4');
  const args = ['-y', '-ss', String(Number(start) || 0)];
  if (Number(duration) > 0) args.push('-t', String(Number(duration)));
  args.push('-i', input);
  if (reencode) args.push('-c:v', 'libx264', '-preset', 'veryfast', '-c:a', 'aac');
  else args.push('-c', 'copy');
  args.push('-movflags', '+faststart', out);
  await ffmpeg(args);
  return { ok: true, path: toRel(out), abs: out };
}

/** 视频转码/压缩 */
export async function convertVideo(input, { format = 'mp4', crf = 26, scale = '' } = {}) {
  const fmt = safeEnum(format, ['mp4', 'webm', 'mkv', 'mov'], 'mp4', '视频格式');
  const out = outPath('video-convert', fmt);
  const args = ['-y', '-i', input, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(finiteNumber(crf, 0, 51, 26)), '-c:a', 'aac'];
  if (scale) {
    const clean = String(scale).trim();
    if (!/^(\d{1,4}|-1|-2):(\d{1,4}|-1|-2)$/.test(clean)) throw new Error('scale 参数非法（示例：1280:720 或 1280:-2）');
    args.push('-vf', `scale=${clean}`);
  }
  args.push(out);
  await ffmpeg(args);
  return { ok: true, path: toRel(out), abs: out };
}

/** 从视频抽帧（单帧或按间隔） */
export async function extractFrames(input, { at = 1, count = 1, interval = 0, format = 'jpg' } = {}) {
  const fmt = safeEnum(format, ['jpg', 'jpeg', 'png', 'webp'], 'jpg', '图片格式');
  const files = [];
  const total = Math.min(200, Math.max(1, Math.floor(Number(count) || 1)));
  const startAt = finiteNumber(at, 0, 86400, 1);
  if (Number(interval) > 0 && total > 1) {
    const step = finiteNumber(interval, 0, 86400, 0);
    for (let i = 0; i < total; i += 1) {
      const t = startAt + i * step;
      const out = outPath('frame', fmt);
      await ffmpeg(['-y', '-ss', String(t), '-i', input, '-frames:v', '1', '-q:v', '2', out]);
      files.push(toRel(out));
    }
  } else {
    const out = outPath('frame', fmt);
    await ffmpeg(['-y', '-ss', String(startAt), '-i', input, '-frames:v', '1', '-q:v', '2', out]);
    files.push(toRel(out));
  }
  return { ok: true, files };
}

/** 提取音轨 */
const AUDIO_CODECS = {
  mp3: ['libmp3lame', 'mp3'],
  wav: ['pcm_s16le', 'wav'],
  aac: ['aac', 'aac'],
  m4a: ['aac', 'm4a'],
  flac: ['flac', 'flac'],
  ogg: ['libvorbis', 'ogg'],
};

export async function extractAudio(input, { format = 'mp3', bitrate = '192k' } = {}) {
  const fmt = safeEnum(format, Object.keys(AUDIO_CODECS), 'mp3', '音频格式');
  const [codec] = AUDIO_CODECS[fmt];
  const out = outPath('audio', fmt);
  const args = ['-y', '-i', input, '-vn', '-c:a', codec];
  if (fmt === 'mp3') args.push('-b:a', String(bitrate || '192k'));
  if (fmt === 'm4a' || fmt === 'aac') args.push('-movflags', '+faststart');
  args.push(out);
  await ffmpeg(args);
  return { ok: true, path: toRel(out), abs: out };
}

/** 音频裁剪/转码 */
export async function editAudio(input, { start = 0, duration, format = 'mp3', volume = 1 } = {}) {
  const fmt = safeEnum(format, Object.keys(AUDIO_CODECS), 'mp3', '音频格式');
  const [codec] = AUDIO_CODECS[fmt];
  const out = outPath('audio-edit', fmt);
  const args = ['-y'];
  if (Number(start) > 0) args.push('-ss', String(finiteNumber(start, 0, 86400, 0)));
  if (Number(duration) > 0) args.push('-t', String(finiteNumber(duration, 0, 86400, 0)));
  args.push('-i', input);
  const filters = [];
  if (Number(volume) && Number(volume) !== 1) filters.push(`volume=${finiteNumber(volume, 0, 10, 1)}`);
  if (filters.length) args.push('-af', filters.join(','));
  args.push('-c:a', codec);
  if (fmt === 'mp3') args.push('-b:a', '192k');
  args.push(out);
  await ffmpeg(args);
  return { ok: true, path: toRel(out), abs: out };
}

/** 拼接多个视频：同规格走无损 concat，异构输入（分辨率/编码/帧率/音轨不同）逐个归一化后拼接 */
export async function concatVideos(inputs, { format = 'mp4' } = {}) {
  if (!Array.isArray(inputs) || !inputs.length) throw new Error('没有输入视频');
  if (inputs.length === 1) return { ok: true, path: inputs[0], abs: path.join(DATA_DIR, inputs[0]) };
  const fmt = safeEnum(format, ['mp4', 'webm', 'mkv', 'mov'], 'mp4', '视频格式');
  const listFile = outPath('concat', 'txt');
  const out = outPath('video-concat', fmt);
  const workDir = path.join(WORKSPACE_DIR, 'media', 'concat-tmp-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6));
  const temps = [];
  try {
    await fsp.writeFile(listFile, inputs.map((f) => `file '${f.replace(/'/g, "'\\''")}'`).join('\n'), 'utf8');
    try {
      await ffmpeg(['-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', out]);
      return { ok: true, path: toRel(out), abs: out, mode: 'copy' };
    } catch {
      /* 异构输入 → 归一化重编码 */
    }
    const first = await probeMedia(inputs[0]);
    const vi = first.video || {};
    const width = Math.max(2, Math.floor(((Number(vi.width) || 1280) + 1) / 2) * 2);
    const height = Math.max(2, Math.floor(((Number(vi.height) || 720) + 1) / 2) * 2);
    await fsp.mkdir(workDir, { recursive: true });
    const normalized = [];
    for (let i = 0; i < inputs.length; i += 1) {
      const info = await probeMedia(inputs[i]).catch(() => ({}));
      const hasAudio = Boolean(info.audio);
      const target = path.join(workDir, `part-${String(i).padStart(3, '0')}.mp4`);
      temps.push(target);
      const args = ['-y', '-i', inputs[i]];
      if (!hasAudio) args.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100');
      args.push('-vf', `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '24', '-pix_fmt', 'yuv420p');
      if (hasAudio) args.push('-map', '0:v:0', '-map', '0:a:0', '-c:a', 'aac', '-b:a', '128k', '-shortest');
      else args.push('-map', '0:v:0', '-map', '1:a:0', '-c:a', 'aac', '-b:a', '128k', '-shortest');
      args.push(target);
      await ffmpeg(args);
      normalized.push(target);
    }
    await fsp.writeFile(listFile, normalized.map((f) => `file '${f.replace(/'/g, "'\\''")}'`).join('\n'), 'utf8');
    await ffmpeg(['-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', out]);
    return { ok: true, path: toRel(out), abs: out, mode: 'normalized' };
  } finally {
    await fsp.unlink(listFile).catch(() => {});
    for (const t of temps) await fsp.unlink(t).catch(() => {});
    await fsp.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

/** 加字幕/烧录 */
export async function burnSubtitles(input, srtPath) {
  const out = outPath('video-subs', 'mp4');
  const escaped = srtPath.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
  await ffmpeg(['-y', '-i', input, '-vf', `subtitles='${escaped}'`, '-c:v', 'libx264', '-preset', 'veryfast', '-c:a', 'aac', out]);
  return { ok: true, path: toRel(out), abs: out };
}

/* ---------------- 图片编辑（sharp） ---------------- */

export async function sharpLib() {
  try {
    return (await import('sharp')).default;
  } catch {
    return null;
  }
}

export async function probeImage(file) {
  const sharp = await sharpLib();
  if (!sharp) {
    const stat = await fsp.stat(file);
    return { ok: true, limited: true, size: stat.size };
  }
  const meta = await sharp(file).metadata();
  return { ok: true, width: meta.width, height: meta.height, format: meta.format, size: (await fsp.stat(file)).size };
}

const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', tiff: 'image/tiff', svg: 'image/svg+xml' };

/** 图片编辑：缩放/裁剪/旋转/格式/灰度/水印文字 */
export async function editImage(input, options = {}) {
  const sharp = await sharpLib();
  if (!sharp) throw new Error('未安装 sharp，无法编辑图片');
  let img = sharp(input);
  const meta = await img.metadata();
  if (options.crop) {
    const { left = 0, top = 0, width, height } = options.crop;
    const l = finiteNumber(left, 0, meta.width - 1, 0);
    const t = finiteNumber(top, 0, meta.height - 1, 0);
    const w = Math.min(finiteNumber(width, 1, meta.width, meta.width), meta.width - l);
    const h = Math.min(finiteNumber(height, 1, meta.height, meta.height), meta.height - t);
    img = img.extract({ left: Math.floor(l), top: Math.floor(t), width: Math.max(1, Math.floor(w)), height: Math.max(1, Math.floor(h)) });
  }
  if (options.resize) {
    const { width, height, fit = 'inside' } = options.resize;
    img = img.resize({ width: Number(width) || undefined, height: Number(height) || undefined, fit });
  }
  if (options.rotate) img = img.rotate(Number(options.rotate) || 0);
  if (options.grayscale) img = img.grayscale();
  if (options.watermarkText) {
    const base = await img.toBuffer({ resolveWithObject: true });
    const w = base.info.width;
    const h = base.info.height;
    const fontSize = Math.max(10, Math.min(48, Math.round(Math.min(w, h) / 14)));
    const svg = Buffer.from(
      `<svg width="${w}" height="${Math.min(fontSize * 2 + 8, h)}"><text x="${Math.round(w * 0.02)}" y="${fontSize + 4}" font-family="Microsoft YaHei, Arial" font-size="${fontSize}" fill="rgba(255,255,255,0.75)" stroke="rgba(0,0,0,0.35)" stroke-width="1">${String(options.watermarkText).replace(/[<>&]/g, "")}</text></svg>`,
    );
    img = sharp(base.data).composite([{ input: svg, gravity: 'southeast' }]);
  }

  const format = safeEnum(options.format || meta.format || 'png', ['png', 'jpg', 'jpeg', 'webp'], 'png', '图片格式');
  if (format === 'jpeg' || format === 'jpg') img = img.jpeg({ quality: Math.min(100, Math.max(1, Number(options.quality) || 85)) });
  else if (format === 'webp') img = img.webp({ quality: Math.min(100, Math.max(1, Number(options.quality) || 85)) });
  else if (format === 'png') img = img.png({ compressionLevel: 9 });
  const ext = format === 'jpeg' ? 'jpg' : format;
  const out = outPath('image-edit', ext);
  await img.toFile(out);
  return { ok: true, path: toRel(out), abs: out, mime: MIME[ext] || 'application/octet-stream' };
}

/** 图片转 base64 data URL（供视觉模型） */
export async function imageDataUrl(file, { maxWidth = 1600, quality = 80 } = {}) {
  const sharp = await sharpLib();
  if (!sharp) {
    const buf = await fsp.readFile(file);
    return `data:${MIME[path.extname(file).slice(1).toLowerCase()] || 'image/jpeg'};base64,${buf.toString('base64')}`;
  }
  const buf = await sharp(file).resize({ width: maxWidth, withoutEnlargement: true }).jpeg({ quality }).toBuffer();
  return `data:image/jpeg;base64,${buf.toString('base64')}`;
}
