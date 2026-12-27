// PDF 编辑能力（pdf-lib）：合并、拆分、重排、水印
import fs from 'node:fs/promises';
import path from 'node:path';
import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import { WORKSPACE_DIR } from '../util.js';

async function outPath(prefix) {
  const dir = path.join(WORKSPACE_DIR, 'edited');
  await fs.mkdir(dir, { recursive: true });
  return path.join(dir, `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}.pdf`);
}

/** 解析页码规格（1 起始）："1-3,5" / "all" */
export function parsePageSpec(spec, total) {
  const s = String(spec ?? '').trim().toLowerCase();
  if (!s || s === 'all') return Array.from({ length: total }, (_, i) => i);
  const out = [];
  for (const part of s.split(',')) {
    const seg = part.trim();
    if (!seg) continue;
    const m = seg.match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!m) throw new Error(`页码规格无效：${seg}`);
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    if (a < 1 || b < a || b > total) throw new Error(`页码超出范围：${seg}（文档共 ${total} 页）`);
    for (let p = a; p <= b; p += 1) out.push(p - 1);
  }
  if (!out.length) throw new Error('没有选中任何页面');
  return out;
}

export async function mergePdfs(inputs) {
  if (!Array.isArray(inputs) || inputs.length < 2) throw new Error('合并至少需要 2 个 PDF');
  const out = await PDFDocument.create();
  for (const file of inputs) {
    const src = await PDFDocument.load(await fs.readFile(file), { ignoreEncryption: true });
    const pages = await out.copyPages(src, src.getPageIndices());
    pages.forEach((p) => out.addPage(p));
  }
  const abs = await outPath('pdf-merged');
  await fs.writeFile(abs, await out.save());
  return { ok: true, path: 'workspace/edited/' + path.basename(abs), abs, pages: out.getPageCount() };
}

export async function splitPdf(input, pagesSpec) {
  const src = await PDFDocument.load(await fs.readFile(input), { ignoreEncryption: true });
  const indices = parsePageSpec(pagesSpec, src.getPageCount());
  const out = await PDFDocument.create();
  const copied = await out.copyPages(src, indices);
  copied.forEach((p) => out.addPage(p));
  const abs = await outPath('pdf-split');
  await fs.writeFile(abs, await out.save());
  return { ok: true, path: 'workspace/edited/' + path.basename(abs), abs, pages: out.getPageCount() };
}

export async function reorderPdf(input, order) {
  const src = await PDFDocument.load(await fs.readFile(input), { ignoreEncryption: true });
  const total = src.getPageCount();
  if (!Array.isArray(order) || !order.length) throw new Error('order 必须是页码数组（1 起始）');
  const indices = order.map((n) => {
    const i = Number(n);
    if (!Number.isInteger(i) || i < 1 || i > total) throw new Error(`页码无效：${n}（文档共 ${total} 页）`);
    return i - 1;
  });
  const out = await PDFDocument.create();
  const copied = await out.copyPages(src, indices);
  copied.forEach((p) => out.addPage(p));
  const abs = await outPath('pdf-reordered');
  await fs.writeFile(abs, await out.save());
  return { ok: true, path: 'workspace/edited/' + path.basename(abs), abs, pages: out.getPageCount() };
}

function escapeXml(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

/** 中文/全角字符用系统字体渲染成透明 PNG 再盖到 PDF 上（避免内置 Helvetica 无法显示中文） */
async function renderWatermarkPng(text, fontSize) {
  const sharp = (await import('sharp')).default;
  let em = 0;
  for (const ch of text) em += /[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/.test(ch) ? 1.0 : 0.58;
  em = Math.max(1, em);
  const width = Math.min(4000, Math.max(64, Math.ceil(em * fontSize + fontSize * 1.2)));
  const height = Math.max(32, Math.ceil(fontSize * 1.8));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><text x="50%" y="72%" text-anchor="middle" font-family="'Microsoft YaHei','Noto Sans CJK SC','Noto Sans SC','PingFang SC','Hiragino Sans GB','SimHei','Arial Unicode MS',sans-serif" font-size="${fontSize}" font-weight="600" fill="#6b6b6b">${escapeXml(text)}</text></svg>`;
  return { png: await sharp(Buffer.from(svg)).png().toBuffer(), width, height };
}

export async function watermarkPdf(input, text, { opacity = 0.18, size = 40, diagonal = true, pages = 'all', tile = false } = {}) {
  const content = String(text || '').trim();
  if (!content) throw new Error('水印文字不能为空');
  const isAscii = !/[^\x09\x0a\x0d\x20-\x7e\u00a0-\u00ff]/.test(content);
  const doc = await PDFDocument.load(await fs.readFile(input), { ignoreEncryption: true });
  const total = doc.getPageCount();
  const indices = parsePageSpec(pages, total);
  const alpha = Math.min(1, Math.max(0.02, Number(opacity) || 0.18));
  const fontSize = Math.min(200, Math.max(8, Number(size) || 40));
  let embedFont = null;
  let pngImage = null;
  let pngW = 0;
  let pngH = 0;
  if (isAscii) {
    embedFont = await doc.embedFont(StandardFonts.Helvetica);
  } else {
    const rendered = await renderWatermarkPng(content, fontSize);
    pngImage = await doc.embedPng(rendered.png);
    pngW = rendered.width;
    pngH = rendered.height;
  }
  for (const idx of indices) {
    const page = doc.getPage(idx);
    const { width, height } = page.getSize();
    if (isAscii) {
      const textWidth = embedFont.widthOfTextAtSize(content, fontSize);
      if (tile) {
        const cols = Math.max(2, Math.round(width / Math.max(180, textWidth + 60)));
        const rows = Math.max(2, Math.round(height / 160));
        for (let r = 0; r < rows; r += 1) {
          for (let c = 0; c < cols; c += 1) {
            const x = (c + 0.2) * (width / cols);
            const y = (r + 0.4) * (height / rows);
            page.drawText(content, { x, y, size: fontSize, font: embedFont, color: rgb(0.45, 0.45, 0.45), opacity: alpha, rotate: degrees(35) });
          }
        }
      } else {
        const x = Math.max(0, (width - textWidth) / 2);
        const y = Math.max(0, height / 2 - fontSize / 2);
        page.drawText(content, {
          x,
          y,
          size: fontSize,
          font: embedFont,
          color: rgb(0.45, 0.45, 0.45),
          opacity: alpha,
          rotate: diagonal ? degrees(35) : undefined,
        });
      }
    } else {
      // 图片水印：按页面宽度自适应缩放；tile=true 时平铺
      let dispW = Math.min(pngW, width * 0.8);
      let dispH = (pngH * dispW) / pngW;
      if (tile) {
        const scale = Math.min(1, (width * 0.35) / pngW);
        dispW = pngW * scale;
        dispH = pngH * scale;
        const cols = Math.max(1, Math.ceil(width / (dispW + 40)));
        const rows = Math.max(1, Math.ceil(height / (dispH + 60)));
        for (let r = 0; r < rows; r += 1) {
          for (let c = 0; c < cols; c += 1) {
            const x = c * (width / Math.max(1, cols)) + 10;
            const y = r * (height / Math.max(1, rows)) + 20;
            page.drawImage(pngImage, { x, y, width: dispW, height: dispH, opacity: alpha, rotate: degrees(35) });
          }
        }
      } else {
        const x = Math.max(0, (width - dispW) / 2);
        const y = Math.max(0, height / 2 - dispH / 2);
        page.drawImage(pngImage, { x, y, width: dispW, height: dispH, opacity: alpha, rotate: diagonal ? degrees(35) : undefined });
      }
    }
  }
  const abs = await outPath('pdf-watermarked');
  await fs.writeFile(abs, await doc.save());
  return { ok: true, path: 'workspace/edited/' + path.basename(abs), abs, pages: total, watermarked: indices.length, mode: isAscii ? 'vector' : 'image', tile: Boolean(tile) };
}
