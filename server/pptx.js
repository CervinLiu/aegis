// PowerPoint：生成 pptx，提取 pptx 文本（读取/给模型看）
import fs from 'node:fs/promises';
import { loadZipSafe } from './p0/zip-safe.js';
import PptxGenJS from 'pptxgenjs';

/** 把 Markdown 粗分为幻灯片：H1 作为章节，H2 作为每页标题，正文/列表作为要点 */
function splitMarkdownSlides(markdown, { title } = {}) {
  const lines = String(markdown ?? '')
    .replace(/\r\n/g, '\n')
    .split('\n');
  const slides = [];
  let current = null;
  let pendingTitle = title || '';
  let inCode = false;
  const ensureSlide = () => {
    if (!current) {
      current = { title: pendingTitle || '未命名', bullets: [], notes: [] };
      slides.push(current);
      pendingTitle = '';
    }
    return current;
  };
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (/^```/.test(line)) {
      inCode = !inCode;
      continue;
    }
    if (inCode) {
      // 代码块内容完整保留（不截断、不剥字符），去掉行首缩进即可
      if (rawLine.trimEnd() !== '') ensureSlide().bullets.push('    ' + rawLine.replace(/\s+$/, ''));
      continue;
    }
    if (!line) continue;
    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      const level = heading[1].length;
      if (level <= 2) {
        current = { title: heading[2], bullets: [], notes: [] };
        slides.push(current);
        pendingTitle = '';
      } else {
        ensureSlide().bullets.push(heading[2]);
      }
      continue;
    }
    const bullet = line.match(/^\s*([-*+]|\d+[.)])\s+(.*)$/);
    if (bullet) {
      ensureSlide().bullets.push(bullet[2]);
      continue;
    }
    const text = line.replace(/^>\s?/, '').trim();
    if (!text) continue;
    ensureSlide().bullets.push(text);
  }
  if (!slides.length) slides.push({ title: pendingTitle || title || '未命名演示文稿', bullets: [], notes: [] });
  // 单页时补一个封面
  if (slides.length === 1 && title) {
    slides.unshift({ title, bullets: [new Date().toLocaleDateString('zh-CN')], notes: [] });
  }
  return slides;
}

/** 把过长的内容页拆成多页，不静默丢弃要点 */
function paginateSlides(slides, { maxBullets = 9, maxChars = 720 } = {}) {
  const out = [];
  slides.forEach((slide, index) => {
    const bullets = Array.isArray(slide.bullets) ? slide.bullets.map((b) => String(b)) : [];
    if (index === 0 || bullets.length <= maxBullets) {
      out.push({ ...slide, bullets });
      return;
    }
    const pages = [];
    let cur = [];
    let chars = 0;
    for (const b of bullets) {
      const len = b.length;
      if (cur.length && (cur.length >= maxBullets || chars + len > maxChars)) {
        pages.push(cur);
        cur = [];
        chars = 0;
      }
      cur.push(b);
      chars += len;
    }
    if (cur.length) pages.push(cur);
    pages.forEach((page, i) => {
      out.push({
        ...slide,
        title: i === 0 ? slide.title : `${slide.title || ''}（续 ${i + 1}/${pages.length}）`,
        bullets: page,
        notes: i === 0 ? slide.notes || [] : [],
      });
    });
  });
  return out;
}

/** 生成 PPTX 文件 */
export async function createPptxFile(absPath, { title, markdown, slides: inputSlides } = {}) {
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_16x9';
  pptx.author = '文档智能体';
  pptx.company = 'DocAgent';
  const rawSlides = inputSlides?.length
    ? inputSlides.map((s) => ({ title: s.title || '未命名', bullets: s.bullets || [], notes: s.notes || [] }))
    : splitMarkdownSlides(markdown, { title });
  const slides = paginateSlides(rawSlides);

  const themeColor = '4F46E5';
  slides.forEach((slideData, index) => {
    const slide = pptx.addSlide();
    // 封面页特殊样式
    if (index === 0) {
      slide.background = { color: 'F8FAFC' };
      slide.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 13.333, h: 0.18, fill: { color: themeColor } });
      slide.addText(slideData.title || title || '演示文稿', {
        x: 0.8,
        y: 2.1,
        w: 11.7,
        h: 1.4,
        fontSize: 36,
        bold: true,
        color: '111827',
        fontFace: '微软雅黑',
      });
      if (slideData.bullets.length) {
        slide.addText(slideData.bullets.join('  ·  '), {
          x: 0.8,
          y: 3.5,
          w: 11.7,
          h: 1,
          fontSize: 16,
          color: '6B7280',
          fontFace: '微软雅黑',
        });
      }
      return;
    }
    // 内容页
    slide.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 13.333, h: 0.12, fill: { color: themeColor } });
    slide.addText(slideData.title || `第 ${index + 1} 页`, {
      x: 0.7,
      y: 0.5,
      w: 11.9,
      h: 0.8,
      fontSize: 28,
      bold: true,
      color: '111827',
      fontFace: '微软雅黑',
    });
    slide.addShape(pptx.ShapeType.line, { x: 0.75, y: 1.35, w: 11.9, h: 0, line: { color: 'E5E7EB', width: 1 } });
    const bullets = slideData.bullets;
    if (bullets.length) {
      const totalChars = bullets.reduce((sum, b) => sum + String(b).length, 0);
      const fontSize = totalChars > 600 || bullets.length > 7 ? 14 : totalChars > 420 || bullets.length > 5 ? 16 : 18;
      slide.addText(
        bullets.map((text) => ({ text: String(text), options: { bullet: true, breakLine: true } })),
        {
          x: 0.9,
          y: 1.65,
          w: 11.6,
          h: 4.6,
          fontSize,
          color: '374151',
          fontFace: '微软雅黑',
          lineSpacingMultiple: totalChars > 500 ? 1.2 : 1.4,
          valign: 'top',
        },
      );
    }
    if (slideData.notes?.length) slide.addNotes(slideData.notes.join('\n'));
  });

  const buffer = await pptx.write({ outputType: 'nodebuffer' });
  await fs.writeFile(absPath, buffer);
  return { slideCount: slides.length };
}

function decodeXmlEntities(text) {
  return String(text)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

/** 提取 pptx 文本（按幻灯片） */
export async function extractPptxText(absPath) {
  const buffer = await fs.readFile(absPath);
  const zip = await loadZipSafe(buffer);
  const slideFiles = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((a, b) => {
      const na = Number(a.match(/slide(\d+)\.xml/)?.[1] || 0);
      const nb = Number(b.match(/slide(\d+)\.xml/)?.[1] || 0);
      return na - nb;
    });
  const parts = [];
  for (let index = 0; index < slideFiles.length; index += 1) {
    const xml = await zip.file(slideFiles[index]).async('string');
    const withBreaks = xml.replace(/<a:br\s*\/>/g, '<a:t>\n</a:t>');
    const texts = [...withBreaks.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)]
      .map((m) => decodeXmlEntities(m[1]).trim())
      .filter(Boolean);
    parts.push(`【幻灯片 ${index + 1}】\n${texts.join('\n')}`);
  }
  return parts.join('\n\n');
}

/** pptx → 讨论稿用的纯文本（给模型） */
export async function pptxToText(absPath) {
  try {
    return await extractPptxText(absPath);
  } catch (err) {
    return `无法解析 PPT 内容：${err.message}`;
  }
}
