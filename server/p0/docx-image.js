// Word 图片插入（v0.9.5）：向已有 .docx 指定位置插入本地图片（建立 media 关系与 drawing XML），默认另存
import fs from 'node:fs/promises';
import path from 'node:path';
import { readDocxBlocks, writeEdited } from './docx-blocks.js';

const IMAGE_TYPES = {
  png: { ext: 'png', ct: 'image/png' },
  jpg: { ext: 'jpg', ct: 'image/jpeg' },
  jpeg: { ext: 'jpg', ct: 'image/jpeg' },
  gif: { ext: 'gif', ct: 'image/gif' },
  bmp: { ext: 'bmp', ct: 'image/bmp' },
};

function imageDimensions(buf, ext) {
  try {
    if (ext === 'png' && buf.length > 24) return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
    if (ext === 'gif' && buf.length > 10) return { w: buf.readUInt16LE(6), h: buf.readUInt16LE(8) };
    if (ext === 'bmp' && buf.length > 26) return { w: Math.abs(buf.readInt32LE(18)), h: Math.abs(buf.readInt32LE(22)) };
    if ((ext === 'jpg' || ext === 'jpeg') && buf.length > 4) {
      let i = 2;
      while (i < buf.length - 9) {
        if (buf[i] !== 0xff) { i += 1; continue; }
        const marker = buf[i + 1];
        if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
          return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
        }
        const len = buf.readUInt16BE(i + 2);
        if (len < 2) break;
        i += 2 + len;
      }
    }
  } catch { /* ignore */ }
  return { w: 800, h: 600 };
}

function escAttr(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;'); }

export async function insertDocxImage(absPath, { imageAbs, afterIndex = -1, widthCm = 12, heightCm = 0, alt = '' } = {}) {
  if (!imageAbs) throw new Error('缺少图片路径');
  const extRaw = path.extname(imageAbs).toLowerCase().replace('.', '');
  const type = IMAGE_TYPES[extRaw];
  if (!type) throw new Error(`不支持的图片格式：.${extRaw}（支持 png/jpg/jpeg/gif/bmp）`);
  let buf;
  try { buf = await fs.readFile(imageAbs); } catch { throw new Error('图片读取失败：' + imageAbs); }
  if (!buf.length) throw new Error('图片为空');
  if (buf.length > 15 * 1024 * 1024) throw new Error('图片过大（最多 15MB）');
  const dim = imageDimensions(buf, extRaw);
  if (!dim.w || !dim.h) throw new Error('无法读取图片尺寸');
  const wCm = Number(widthCm) > 0 ? Math.min(30, Number(widthCm)) : 12;
  const hCm = Number(heightCm) > 0 ? Math.min(30, Number(heightCm)) : (wCm * dim.h / dim.w);
  if (!Number.isFinite(wCm) || !Number.isFinite(hCm)) throw new Error('图片尺寸参数无效');
  const cx = Math.round(wCm * 360000);
  const cy = Math.round(hCm * 360000);

  const parsed = await readDocxBlocks(absPath);
  const zip = parsed.zip;
  const idx = Number(afterIndex);
  if (idx < -1 || idx >= parsed.top.length) throw new Error(`插入位置 ${afterIndex} 超出范围（共 ${parsed.top.length} 块）`);
  const pos = idx === -1 ? 0 : parsed.top[idx].end;

  // 1) 写 media（确保文件名唯一）
  let n = 1;
  while (zip.file(`word/media/image${n}.${type.ext}`)) n += 1;
  const mediaName = `image${n}.${type.ext}`;
  const mediaPath = `word/media/${mediaName}`;
  zip.file(mediaPath, buf);

  // 2) 关系
  const relsPath = 'word/_rels/document.xml.rels';
  let relsXml = '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
  const relsFile = zip.file(relsPath);
  if (relsFile) relsXml = await relsFile.async('string');
  let maxRid = 0;
  for (const m of relsXml.matchAll(/\bId="rId(\d+)"/g)) maxRid = Math.max(maxRid, Number(m[1]));
  const rid = `rId${maxRid + 1}`;
  const rel = `<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${mediaName}"/>`;
  if (/<\/Relationships>\s*$/.test(relsXml)) relsXml = relsXml.replace(/<\/Relationships>\s*$/, `${rel}</Relationships>`);
  else relsXml += rel;
  zip.file(relsPath, relsXml);

  // 3) Content_Types 的 Default
  const ctFile = zip.file('[Content_Types].xml');
  if (ctFile) {
    let ct = await ctFile.async('string');
    const has = new RegExp(`<Default\\b[^>]*Extension="${type.ext}"`, 'i').test(ct);
    if (!has) ct = ct.replace(/<\/Types>\s*$/, `<Default Extension="${type.ext}" ContentType="${type.ct}"/></Types>`);
    zip.file('[Content_Types].xml', ct);
  }

  // 4) 唯一 docPr id
  let docPrId = 1;
  for (const m of parsed.xml.matchAll(/<wp:docPr\b[^>]*\bid="(\d+)"/g)) docPrId = Math.max(docPrId, Number(m[1]) + 1);

  const altSafe = escAttr(alt);
  const drawing = `<w:p xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${docPrId}" name="Picture ${docPrId}" descr="${altSafe}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${docPrId}" name="${escAttr(mediaName)}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;

  const newBody = parsed.bodyInner.slice(0, pos) + drawing + parsed.bodyInner.slice(pos);
  const xml = parsed.xml.slice(0, parsed.bodyStart + 8) + newBody + parsed.xml.slice(parsed.bodyEnd);
  const out = await writeEdited(absPath, xml, zip, 'image-inserted');
  return { ok: true, abs: out.abs, path: out.rel, media: mediaPath, rid, widthCm: wCm, heightCm: Math.round(hCm * 100) / 100, docPrId, image: { width: dim.w, height: dim.h }, afterIndex: idx };
}
