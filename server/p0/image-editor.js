// 增强图片编辑（对标 Photoshop 核心能力的一半）：调整/滤镜/标注/图层/拼图/边框/批量
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { WORKSPACE_DIR } from '../util.js';
import { sharpLib } from './media.js';

function outPath(prefix, ext) {
  const dir = path.join(WORKSPACE_DIR, 'media');
  fs.mkdirSync(dir, { recursive: true });
  const safeExt = String(ext || 'png').toLowerCase().replace(/[^a-z0-9]/g, '') || 'png';
  return path.join(dir, `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}.${safeExt}`);
}
function toRel(abs) {
  return 'workspace/media/' + path.basename(abs);
}
function clamp(n, min, max, fallback) {
  const v = Number(n);
  if (!Number.isFinite(v)) return fallback;
  return Math.min(max, Math.max(min, v));
}
function esc(text) {
  return String(text == null ? '' : text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
async function sharp() {
  const s = await sharpLib();
  if (!s) throw new Error('未安装 sharp，无法编辑图片');
  return s;
}
function applyFormat(img, format, quality) {
  const fmt = String(format || 'png').toLowerCase();
  const q = clamp(quality, 1, 100, 88);
  if (fmt === 'jpeg' || fmt === 'jpg') return { img: img.jpeg({ quality: q, mozjpeg: true }), ext: 'jpg' };
  if (fmt === 'webp') return { img: img.webp({ quality: q }), ext: 'webp' };
  if (fmt === 'png') return { img: img.png({ compressionLevel: 9 }), ext: 'png' };
  if (fmt === 'avif') return { img: img.avif({ quality: q }), ext: 'avif' };
  return { img: img.png(), ext: 'png' };
}

/** 调整与滤镜 */
export async function adjustImage(input, options = {}) {
  const S = await sharp();
  let img = S(input).rotate(); // 按 EXIF 自动纠正方向（同时默认清除 EXIF）
  const brightness = clamp(options.brightness, 0.1, 3, 1);
  const saturation = clamp(options.saturation, 0, 3, 1);
  const hue = Number(options.hue) || 0;
  const lightness = Number(options.lightness) || 0;
  if (brightness !== 1 || saturation !== 1 || hue !== 0 || lightness !== 0) {
    img = img.modulate({ brightness, saturation, hue, lightness });
  }
  const gamma = clamp(options.gamma, 0.1, 5, 1);
  if (gamma !== 1) img = img.gamma(gamma);
  const contrast = clamp(options.contrast, 0.1, 3, 1);
  if (contrast !== 1) img = img.linear(contrast, 128 * (1 - contrast));
  const temperature = clamp(options.temperature, -1, 1, 0);
  if (temperature !== 0) {
    const warm = 1 + temperature * 0.25;
    const cool = 1 - temperature * 0.25;
    img = img.recomb([[warm, 0, 0], [0, 1, 0], [0, 0, cool]]);
  }
  const blur = clamp(options.blur, 0, 100, 0);
  if (blur > 0) img = img.blur(blur);
  const sharpen = options.sharpen;
  if (sharpen) img = img.sharpen(typeof sharpen === 'number' ? clamp(sharpen, 0.1, 10, 1) : 1);
  if (options.median) img = img.median(clamp(options.median, 1, 20, 3));
  if (options.grayscale) img = img.grayscale();
  if (options.sepia) img = img.tint({ r: 112, g: 66, b: 20 }).modulate({ saturation: 0.6 });
  if (options.negate) img = img.negate();
  if (Number(options.threshold) > 0) img = img.threshold(clamp(options.threshold, 1, 255, 128));
  if (options.crop) {
    // 裁剪坐标基于 rotate() 之后的图像：带 EXIF 90/270 方向的图片宽高需交换
    const meta = await S(input).metadata();
    const swap = Number(meta.orientation) >= 5 && Number(meta.orientation) <= 8;
    const W = swap ? meta.height : meta.width;
    const H = swap ? meta.width : meta.height;
    const left = Math.floor(clamp(options.crop.left, 0, W - 1, 0));
    const top = Math.floor(clamp(options.crop.top, 0, H - 1, 0));
    const width = Math.floor(clamp(options.crop.width, 1, W - left, W - left));
    const height = Math.floor(clamp(options.crop.height, 1, H - top, H - top));
    img = img.extract({ left, top, width, height });
  }
  if (options.resize) {
    const { width, height, fit = 'inside' } = options.resize;
    img = img.resize({ width: width ? Number(width) : undefined, height: height ? Number(height) : undefined, fit, withoutEnlargement: false });
  }
  if (options.flip === 'h') img = img.flop();
  if (options.flip === 'v') img = img.flip();
  if (Number(options.rotate) % 360 !== 0) img = img.rotate(Number(options.rotate) || 0);
  const { img: out, ext } = applyFormat(img, options.format, options.quality);
  const file = outPath('image-adjust', ext);
  await out.toFile(file);
  return { ok: true, path: toRel(file), abs: file };
}

/** 文字叠加 */
export async function overlayText(input, options = {}) {
  const S = await sharp();
  const meta = await S(input).metadata();
  const text = String(options.text || '');
  if (!text) throw new Error('text 不能为空');
  const fontSize = clamp(options.fontSize, 8, 400, Math.max(16, Math.round(meta.width / 20)));
  const color = options.color || '#ffffff';
  const stroke = options.stroke || 'rgba(0,0,0,0.5)';
  const strokeWidth = clamp(options.strokeWidth, 0, 20, 0);
  const opacity = clamp(options.opacity, 0, 1, 1);
  const x = options.x != null ? Number(options.x) : 24;
  const y = options.y != null ? Number(options.y) : fontSize + 24;
  const anchor = options.anchor || 'start';
  // 估算文字宽度：中文/全角按 1.0 em，西文数字按 0.56 em（比按字符数*0.62 更贴近实际）
  let em = 0;
  for (const ch of text) em += /[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/.test(ch) ? 1.0 : 0.56;
  const estTextWidth = em * fontSize;
  const bgX = Math.max(0, Math.min(meta.width - 4, x - 8));
  const bgW = Math.max(8, Math.min(meta.width - bgX, estTextWidth + 16));
  const bg = options.background ? `<rect x="${bgX}" y="${Math.max(0, y - fontSize - 6)}" width="${bgW}" height="${fontSize * 1.5 + 12}" rx="6" fill="${esc(options.background)}"/>` : '';
  const svg = Buffer.from(`<svg width="${meta.width}" height="${meta.height}" xmlns="http://www.w3.org/2000/svg">${bg}<text x="${x}" y="${y}" font-family="Microsoft YaHei, Arial, sans-serif" font-size="${fontSize}" font-weight="600" fill="${esc(color)}" stroke="${esc(stroke)}" stroke-width="${strokeWidth}" opacity="${opacity}" text-anchor="${esc(anchor)}">${esc(text)}</text></svg>`);
  const base = S(input).rotate();
  const composited = base.composite([{ input: svg, top: 0, left: 0 }]);
  const { img: out, ext } = applyFormat(composited, options.format, options.quality);
  const safeExt = ['png', 'jpg', 'jpeg', 'webp', 'avif'].includes(String(ext || '').toLowerCase()) ? String(ext).toLowerCase() : 'png';
  const target = outPath('image-text', safeExt);
  await out.toFile(target);
  return { ok: true, path: toRel(target), abs: target };
}

/** 图层叠加（图片） */
export async function overlayImage(baseFile, overlayFile, options = {}) {
  const S = await sharp();
  const baseMeta = await S(baseFile).rotate().metadata().catch(() => ({}));
  const baseRaw = await S(baseFile).metadata();
  const swap = Number(baseRaw.orientation) >= 5 && Number(baseRaw.orientation) <= 8;
  const baseW = swap ? baseRaw.height : baseRaw.width;
  const baseH = swap ? baseRaw.width : baseRaw.height;
  let overlay = S(overlayFile);
  const overlayMeta = await overlay.metadata();
  const oSwap = Number(overlayMeta.orientation) >= 5 && Number(overlayMeta.orientation) <= 8;
  const oW = oSwap ? overlayMeta.height : overlayMeta.width;
  const oH = oSwap ? overlayMeta.width : overlayMeta.height;
  let scale = clamp(options.scale, 0.05, 5, 1);
  // 图章/水印大于底图时等比缩到不超过底图（避免 sharp composite 越界抛错）
  const fitScale = Math.min(1, baseW / oW, baseH / oH);
  scale *= fitScale * (options.scale != null ? 1 : 1);
  overlay = overlay.rotate();
  if (Math.abs(scale - 1) > 0.001) overlay = overlay.resize({ width: Math.max(1, Math.round(oW * scale)), height: Math.max(1, Math.round(oH * scale)), fit: 'inside' });
  const buf = await overlay.png().toBuffer();
  const finalMeta = await S(buf).metadata();
  const rawLeft = options.left != null ? Number(options.left) : baseW - finalMeta.width - 24;
  const rawTop = options.top != null ? Number(options.top) : baseH - finalMeta.height - 24;
  const left = Math.round(clamp(Number.isFinite(rawLeft) ? rawLeft : 0, 0, Math.max(0, baseW - finalMeta.width), 0));
  const top = Math.round(clamp(Number.isFinite(rawTop) ? rawTop : 0, 0, Math.max(0, baseH - finalMeta.height), 0));
  const blendWhitelist = ['over', 'multiply', 'screen', 'add', 'darken', 'lighten', 'overlay', 'soft-light', 'hard-light', 'color-dodge', 'color-burn', 'difference', 'exclusion'];
  const blend = blendWhitelist.includes(String(options.blend || 'over')) ? String(options.blend || 'over') : 'over';
  const file = outPath('image-overlay', 'png');
  await S(baseFile).rotate().composite([{ input: buf, left, top, blend }]).png().toFile(file);
  return { ok: true, path: toRel(file), abs: file, width: baseW, height: baseH };
}

/** 形状/箭头/标注（SVG 叠加） */
export async function drawAnnotations(input, options = {}) {
  const S = await sharp();
  const meta = await S(input).metadata();
  const shapes = Array.isArray(options.shapes) ? options.shapes : [];
  if (!shapes.length) throw new Error('shapes 不能为空');
  const parts = [];
  const defs = [];
  shapes.forEach((s, idx) => {
    const type = String(s.type || 'rect');
    const stroke = s.stroke || '#ff3b30';
    const width = clamp(s.width, 1, 40, 4);
    if (type === 'rect') parts.push(`<rect x="${Number(s.x) || 0}" y="${Number(s.y) || 0}" width="${Number(s.w) || 100}" height="${Number(s.h) || 60}" rx="${Number(s.rx) || 0}" fill="${s.fill ? esc(s.fill) : 'none'}" stroke="${esc(stroke)}" stroke-width="${width}"/>`);
    else if (type === 'circle') parts.push(`<circle cx="${Number(s.x) || 0}" cy="${Number(s.y) || 0}" r="${Number(s.r) || 40}" fill="${s.fill ? esc(s.fill) : 'none'}" stroke="${esc(stroke)}" stroke-width="${width}"/>`);
    else if (type === 'line') parts.push(`<line x1="${Number(s.x1) || 0}" y1="${Number(s.y1) || 0}" x2="${Number(s.x2) || 0}" y2="${Number(s.y2) || 0}" stroke="${esc(stroke)}" stroke-width="${width}"/>`);
    else if (type === 'arrow') {
      const markerId = `arrow-${idx}`;
      defs.push(`<marker id="${markerId}" markerWidth="10" markerHeight="10" refX="8" refY="3" orient="auto"><path d="M0,0 L0,6 L9,3 z" fill="${esc(stroke)}"/></marker>`);
      parts.push(`<line x1="${Number(s.x1) || 0}" y1="${Number(s.y1) || 0}" x2="${Number(s.x2) || 0}" y2="${Number(s.y2) || 0}" stroke="${esc(stroke)}" stroke-width="${width}" marker-end="url(#${markerId})"/>`);
    } else if (type === 'text') parts.push(`<text x="${Number(s.x) || 20}" y="${Number(s.y) || 40}" font-family="Microsoft YaHei, Arial" font-size="${clamp(s.fontSize, 8, 300, 28)}" fill="${esc(s.color || '#ffffff')}" stroke="rgba(0,0,0,0.5)" stroke-width="1">${esc(s.text || '')}</text>`);
  });
  const svg = Buffer.from(`<svg width="${meta.width}" height="${meta.height}" xmlns="http://www.w3.org/2000/svg"><defs>${defs.join('')}</defs>${parts.join('')}</svg>`);
  const file = outPath('image-annotate', 'png');
  await S(input).rotate().composite([{ input: svg, top: 0, left: 0 }]).png().toFile(file);
  return { ok: true, path: toRel(file), abs: file };
}

/** 边框/内边距/背景色 */
export async function addBorder(input, options = {}) {
  const S = await sharp();
  const meta = await S(input).metadata();
  const border = clamp(options.border, 0, 500, 20);
  const padding = clamp(options.padding, 0, 500, 0);
  const total = border + padding;
  const bg = options.color || '#ffffff';
  let img = S(input).rotate();
  const { img: out, ext } = applyFormat(img.extend({ top: total, bottom: total, left: total, right: total, background: bg }), options.format, options.quality);
  const safeExt = ['png', 'jpg', 'jpeg', 'webp', 'avif'].includes(String(ext || '').toLowerCase()) ? String(ext).toLowerCase() : 'png';
  const target = outPath('image-border', safeExt);
  await out.toFile(target);
  return { ok: true, path: toRel(target), abs: target, width: meta.width + total * 2, height: meta.height + total * 2 };
}

/** 拼图（网格） */
export async function makeCollage(images, options = {}) {
  const S = await sharp();
  const files = (Array.isArray(images) ? images : []).filter(Boolean);
  if (!files.length) throw new Error('没有输入图片');
  if (files.length > 200) throw new Error(`图片数量过多（${files.length}），拼图最多 200 张`);
  const columns = clamp(options.columns, 1, 8, Math.min(3, files.length));
  const rows = Math.ceil(files.length / columns);
  if (rows > 50) throw new Error(`拼图行数过多（${rows}），最多 50 行`);
  const cellW = clamp(options.cellWidth, 20, 4000, 400);
  const cellH = clamp(options.cellHeight, 20, 4000, 400);
  const gap = clamp(options.gap, 0, 100, 8);
  const bg = options.background || '#0f172a';
  const width = columns * cellW + (columns + 1) * gap;
  const height = rows * cellH + (rows + 1) * gap;
  if (width * height > 100 * 1000 * 1000) throw new Error(`拼图像素过大（${width}×${height}），上限 1 亿像素`);
  const composites = [];
  for (let i = 0; i < files.length; i += 1) {
    const col = i % columns;
    const row = Math.floor(i / columns);
    const buf = await S(files[i]).rotate().resize({ width: cellW, height: cellH, fit: 'cover' }).png().toBuffer();
    composites.push({ input: buf, left: gap + col * (cellW + gap), top: gap + row * (cellH + gap) });
  }
  const file = outPath('image-collage', 'jpg');
  await S({ create: { width, height, channels: 3, background: bg } }).composite(composites).jpeg({ quality: clamp(options.quality, 1, 100, 88) }).toFile(file);
  return { ok: true, path: toRel(file), abs: file, width, height };
}

/** 批量处理：对多张图应用同一组操作 */
export async function batchProcess(inputs, operations = {}) {
  const files = (Array.isArray(inputs) ? inputs : []).filter(Boolean);
  const outputs = [];
  const errors = [];
  for (const file of files) {
    try {
      const r = await adjustImage(file, operations);
      outputs.push({ input: file, output: r.path });
    } catch (err) {
      errors.push({ input: file, error: err.message });
    }
  }
  return { ok: errors.length === 0, files: outputs.map((o) => o.output), outputs, errors, count: outputs.length };
}
