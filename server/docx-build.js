// Word 文档生成：Markdown → docx，HTML（预览编辑后）→ docx
import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  Footer,
  Header,
  HeadingLevel,
  ImageRun,
  LevelFormat,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import * as cheerio from 'cheerio';
import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR, resolveDataPath } from './util.js';

const FONT = '微软雅黑';
const MONO = 'Consolas';
const BODY_SIZE = 22; // 11pt（docx 单位为半磅）
const COLOR = '333333';

const HEADING_STYLES = {
  heading1: { size: 32, color: '111827', before: 240, after: 120 },
  heading2: { size: 26, color: '111827', before: 220, after: 100 },
  heading3: { size: 23, color: '1F2937', before: 200, after: 80 },
  heading4: { size: 22, color: '1F2937', before: 180, after: 60 },
};

function headingLevel(level) {
  const map = [
    HeadingLevel.HEADING_1,
    HeadingLevel.HEADING_2,
    HeadingLevel.HEADING_3,
    HeadingLevel.HEADING_4,
    HeadingLevel.HEADING_5,
    HeadingLevel.HEADING_6,
  ];
  return map[Math.min(Math.max(level, 1), 6) - 1];
}

function markdownInlineRuns(text, base = {}) {
  const runs = [];
  const push = (value, style = {}) => {
    if (value) runs.push(new TextRun({ text: value, ...base, ...style }));
  };
  const parse = (source, style) => {
    const s = String(source ?? '');
    let buf = '';
    let i = 0;
    const flush = () => {
      if (buf) {
        push(buf, style);
        buf = '';
      }
    };
    while (i < s.length) {
      const ch = s[i];
      if (ch === '\\' && i + 1 < s.length && /[*_`\[\]()~\\]/.test(s[i + 1])) {
        buf += s[i + 1];
        i += 2;
        continue;
      }
      if (ch === '`') {
        const end = s.indexOf('`', i + 1);
        if (end > i + 1) {
          flush();
          push(s.slice(i + 1, end), { ...style, font: MONO, size: 19, color: 'B45309' });
          i = end + 1;
          continue;
        }
      }
      if (ch === '*' || ch === '_' || ch === '~') {
        const double = s.slice(i, i + 2) === ch + ch;
        const marker = double ? ch + ch : ch;
        let boundaryOk = true;
        if (ch === '_' || (ch === '~' && !double)) {
          const prev = i > 0 ? s[i - 1] : '';
          if (ch === '~') boundaryOk = false;
          if (/[A-Za-z0-9]/.test(prev)) boundaryOk = false;
        }
        const end = boundaryOk ? s.indexOf(marker, i + marker.length) : -1;
        if (end > i + marker.length) {
          let closeOk = true;
          if (ch === '_') {
            const next = s[end + marker.length] || '';
            if (/[A-Za-z0-9]/.test(next)) closeOk = false;
          }
          if (closeOk) {
            flush();
            const inner = s.slice(i + marker.length, end);
            const nextStyle = ch === '~' ? { ...style, strike: true } : double ? { ...style, bold: true } : { ...style, italics: true };
            parse(inner, nextStyle);
            i = end + marker.length;
            continue;
          }
        }
      }
      if (ch === '[') {
        const close = s.indexOf(']', i + 1);
        if (close > i && s[close + 1] === '(') {
          let depth = 1;
          let j = close + 2;
          while (j < s.length && depth > 0) {
            if (s[j] === '(') depth += 1;
            else if (s[j] === ')') depth -= 1;
            j += 1;
          }
          if (depth === 0) {
            const label = s.slice(i + 1, close);
            const url = s.slice(close + 2, j - 1).trim();
            flush();
            if (/^(https?:|mailto:)/i.test(url)) {
              runs.push(
                new ExternalHyperlink({
                  link: url,
                  children: [new TextRun({ text: label || url, color: '4F46E5', underline: {}, ...base, ...style })],
                }),
              );
            } else {
              push(label + (url ? `（${url}）` : ''), style);
            }
            i = j;
            continue;
          }
        }
      }
      buf += ch;
      i += 1;
    }
    flush();
  };
  parse(text, {});
  if (!runs.length) runs.push(new TextRun({ text: '', ...base }));
  return runs;
}

function isTableSeparator(line) {
  return /^\s*\|?[\s:|-]+\|?\s*$/.test(line) && line.includes('-');
}

function splitTableRow(line) {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  const cells = [];
  let cur = '';
  let inCode = false;
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (ch === '\\' && s[i + 1] === '|') {
      cur += '|';
      i += 1;
      continue;
    }
    if (ch === '`') {
      inCode = !inCode;
      cur += ch;
      continue;
    }
    if (ch === '|' && !inCode) {
      cells.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}

function makeTable(rows) {
  const maxCols = Math.max(...rows.map((r) => r.length), 1);
  const tableRows = rows.map((cells, rowIndex) => {
    const isHeader = rowIndex === 0;
    return new TableRow({
      tableHeader: isHeader,
      children: Array.from({ length: maxCols }).map((_, colIndex) => {
        const value = cells[colIndex] ?? '';
        return new TableCell({
          shading: isHeader ? { type: ShadingType.CLEAR, fill: 'F3F4F6', color: 'auto' } : undefined,
          children: [
            new Paragraph({
              spacing: { before: 40, after: 40, line: 300 },
              children: markdownInlineRuns(value, isHeader ? { bold: true } : {}),
            }),
          ],
        });
      }),
    });
  });
  return new Table({
    rows: tableRows,
    width: { size: 100, type: WidthType.PERCENTAGE },
  });
}

/** 加载并规范化图片（本地 data 沙箱路径 / 相对文档目录 / data URL / 公网 URL + SSRF 校验），转成 docx ImageRun 可用数据 */
async function loadOneImage(src, { baseDir } = {}) {
  const s = String(src || '').trim();
  if (!s) throw new Error('图片路径为空');
  let buf;
  if (/^data:image\//i.test(s)) {
    const m = s.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
    if (!m) throw new Error('data URL 格式不支持');
    buf = Buffer.from(m[2], 'base64');
  } else if (/^https?:\/\//i.test(s)) {
    const { safeFetch } = await import('./net-guard.js');
    const { resp } = await safeFetch(s, { timeoutMs: 20000 });
    if (!resp.ok) throw new Error(`下载图片失败 HTTP ${resp.status}`);
    const ct = String(resp.headers.get('content-type') || '');
    if (ct && !/^image\//i.test(ct)) throw new Error('远程地址不是图片');
    buf = Buffer.from(await resp.arrayBuffer());
    if (buf.length > 10 * 1024 * 1024) throw new Error('图片超过 10MB 限制');
  } else {
    let abs = null;
    const tryData = (rel) => {
      try { return resolveDataPath(rel, { mustExist: true }); } catch { return null; }
    };
    if (/^(uploads|workspace|cache|screenshots)\//.test(s)) abs = tryData(s);
    if (!abs && baseDir) {
      const candidate = path.resolve(baseDir, s);
      const rel = path.relative(DATA_DIR, candidate);
      if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) abs = tryData(rel);
    }
    if (!abs) abs = tryData(s);
    if (!abs) throw new Error('图片不在允许的数据目录内或不存在');
    buf = await fs.readFile(abs);
  }
  if (buf.length > 10 * 1024 * 1024) throw new Error('图片超过 10MB 限制');
  const sharp = (await import('sharp')).default;
  // 统一按 EXIF 旋转后的实际方向处理
  const rotated = await sharp(buf).rotate().toBuffer();
  const meta = await sharp(rotated).metadata();
  let type = meta.format === 'jpeg' ? 'jpg' : meta.format;
  let data = rotated;
  let width = meta.width || 1;
  let height = meta.height || 1;
  if (!['png', 'jpg', 'gif', 'bmp'].includes(type)) {
    data = await sharp(rotated).png().toBuffer();
    type = 'png';
  }
  const maxWidth = 560; // A4 正文宽度约 15.9cm ≈ 600px，留边距
  if (width > maxWidth) {
    height = Math.max(1, Math.round((height * maxWidth) / width));
    width = maxWidth;
  }
  return { buffer: data, type, width, height };
}

async function loadImagesFromSrcs(srcs, opts = {}) {
  const map = new Map();
  const unique = [...new Set((Array.isArray(srcs) ? srcs : []).map((x) => String(x || '').trim()).filter(Boolean))].slice(0, 30);
  for (const src of unique) {
    try {
      map.set(src, await loadOneImage(src, opts));
    } catch {
      /* 单张图片失败不阻塞整个文档；生成时输出占位文字 */
    }
  }
  return map;
}

export async function loadMarkdownImages(markdown, opts = {}) {
  const srcs = [];
  const re = /!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  let m;
  while ((m = re.exec(String(markdown || '')))) srcs.push(m[1]);
  return loadImagesFromSrcs(srcs, opts);
}

export async function loadHtmlImages(html, opts = {}) {
  const srcs = [];
  const re = /<img[^>]+src=["']([^"']+)["']/gi;
  let m;
  while ((m = re.exec(String(html || '')))) srcs.push(m[1]);
  return loadImagesFromSrcs(srcs, opts);
}

/** Markdown → docx 文档对象（基础排版：标题/段落/列表/引用/代码块/表格/加粗斜体/内嵌图片） */
export function buildDocxFromMarkdown(markdown, { title, header = '', footer = '', pageNumbers = false, images = new Map(), baseDir = '' } = {}) {
  const lines = String(markdown ?? '').replace(/\r\n/g, '\n').split('\n');
  const children = [];
  const stats = { paragraphs: 0, tables: 0, headings: 0, images: 0 };

  if (title) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 360 },
        children: [new TextRun({ text: title, bold: true, size: 40, color: '111827', font: FONT })],
      }),
    );
  }

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    // 代码块
    if (/^\s*```/.test(line)) {
      const lang = line.replace(/^\s*```/, '').trim();
      i += 1;
      const codeLines = [];
      while (i < lines.length && !/^\s*```/.test(lines[i])) {
        codeLines.push(lines[i]);
        i += 1;
      }
      i += 1;
      if (lang) {
        children.push(
          new Paragraph({
            spacing: { before: 80, after: 40 },
            children: [new TextRun({ text: lang, size: 18, color: '6B7280', font: MONO })],
          }),
        );
      }
      for (const code of codeLines.length ? codeLines : ['']) {
        children.push(
          new Paragraph({
            spacing: { before: 0, after: 0, line: 280 },
            shading: { type: ShadingType.CLEAR, fill: 'F3F4F6', color: 'auto' },
            children: [new TextRun({ text: code || ' ', font: MONO, size: 19, color: '1F2937' })],
          }),
        );
      }
      continue;
    }

    // 图片（独立成行的 Markdown 图片语法）
    const imgMatch = line.match(/^\s*!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)\s*$/);
    if (imgMatch) {
      const alt = imgMatch[1] || '';
      const src = imgMatch[2];
      const img = images.get(src);
      if (img) {
        children.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 120, after: 120 },
            children: [
              new ImageRun({
                type: img.type,
                data: img.buffer,
                transformation: { width: img.width, height: img.height },
                altText: { title: alt || 'image', description: alt || '', name: alt || 'image' },
              }),
            ],
          }),
        );
        if (alt) {
          children.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 120 }, children: [new TextRun({ text: alt, size: 18, color: '6B7280' })] }));
        }
      } else {
        children.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 80, after: 80 },
            children: [new TextRun({ text: `[图片未能嵌入：${alt || src}]`, italics: true, color: '6B7280' })],
          }),
        );
      }
      stats.images += 1;
      i += 1;
      continue;
    }

    // 空行
    if (!line.trim()) {
      i += 1;
      continue;
    }

    // 分隔线
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      children.push(
        new Paragraph({
          spacing: { before: 120, after: 120 },
          border: { bottom: { color: 'D1D5DB', style: BorderStyle.SINGLE, size: 6, space: 1 } },
          children: [],
        }),
      );
      i += 1;
      continue;
    }

    // 标题
    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      const level = heading[1].length;
      children.push(
        new Paragraph({
          heading: headingLevel(level),
          children: markdownInlineRuns(heading[2]),
        }),
      );
      stats.headings += 1;
      i += 1;
      continue;
    }

    // 引用
    if (/^\s*>\s?/.test(line)) {
      const quoteLines = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ''));
        i += 1;
      }
      for (const quoteLine of quoteLines) {
        children.push(
          new Paragraph({
            indent: { left: 480 },
            spacing: { before: 40, after: 40 },
            border: { left: { color: 'C7D2FE', style: BorderStyle.SINGLE, size: 18, space: 8 } },
            children: markdownInlineRuns(quoteLine, { italics: true, color: '4B5563' }),
          }),
        );
      }
      continue;
    }

    // 表格
    if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const rows = [splitTableRow(line)];
      i += 2;
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) {
        rows.push(splitTableRow(lines[i]));
        i += 1;
      }
      children.push(makeTable(rows));
      children.push(new Paragraph({ spacing: { after: 120 }, children: [] }));
      stats.tables += 1;
      continue;
    }

    // 列表（使用 Word 真实编号列表，而不是手工前缀文本）
    const listMatch = line.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
    if (listMatch) {
      const ordered = /^\d/.test(listMatch[2]);
      const ref = ordered ? 'wh-number-list' : 'wh-bullet-list';
      while (i < lines.length) {
        const item = lines[i].match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
        if (!item) break;
        const level = Math.min(Math.floor(item[1].length / 2), 4);
        children.push(
          new Paragraph({
            numbering: { reference: ref, level },
            spacing: { before: 20, after: 20, line: 340 },
            children: markdownInlineRuns(item[3]),
          }),
        );
        i += 1;
        if (i < lines.length && !/^(\s*)([-*+]|\d+[.)])\s+/.test(lines[i]) && lines[i].trim()) break;
      }
      continue;
    }

    // 普通段落：合并连续行
    const paraLines = [line.trim()];
    i += 1;
    while (i < lines.length) {
      const next = lines[i];
      if (
        !next.trim() ||
        /^\s*```/.test(next) ||
        /^(#{1,6})\s+/.test(next) ||
        /^\s*>\s?/.test(next) ||
        /^(\s*)([-*+]|\d+[.)])\s+/.test(next) ||
        /^\s*\|.*\|\s*$/.test(next) ||
        /^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(next)
      ) {
        break;
      }
      paraLines.push(next.trim());
      i += 1;
    }
    const textContent = paraLines.join(' ').replace(/\s+/g, ' ');
    children.push(
      new Paragraph({
        spacing: { before: 40, after: 100, line: 360 },
        children: markdownInlineRuns(textContent),
      }),
    );
    stats.paragraphs += 1;
  }

  const listLevels = (fmt, symbol) =>
    Array.from({ length: 5 }, (_, level) => ({
      level,
      format: fmt,
      text: symbol ? (level === 0 ? symbol : '◦') : `%${level + 1}.`,
      alignment: AlignmentType.LEFT,
      style: { paragraph: { indent: { left: 360 + level * 360, hanging: 220 } } },
    }));
  const doc = new Document({
    numbering: {
      config: [
        { reference: 'wh-bullet-list', levels: listLevels(LevelFormat.BULLET, '•') },
        { reference: 'wh-number-list', levels: listLevels(LevelFormat.DECIMAL, '') },
      ],
    },
    styles: {
      default: {
        document: {
          run: { font: FONT, size: BODY_SIZE, color: COLOR },
          paragraph: { spacing: { line: 360, after: 100 } },
        },
        heading1: {
          run: { font: FONT, bold: true, size: HEADING_STYLES.heading1.size, color: HEADING_STYLES.heading1.color },
          paragraph: { spacing: { before: 240, after: 120 } },
        },
        heading2: {
          run: { font: FONT, bold: true, size: HEADING_STYLES.heading2.size, color: HEADING_STYLES.heading2.color },
          paragraph: { spacing: { before: 220, after: 100 } },
        },
        heading3: {
          run: { font: FONT, bold: true, size: HEADING_STYLES.heading3.size, color: HEADING_STYLES.heading3.color },
          paragraph: { spacing: { before: 200, after: 80 } },
        },
        heading4: {
          run: { font: FONT, bold: true, size: HEADING_STYLES.heading4.size, color: HEADING_STYLES.heading4.color },
          paragraph: { spacing: { before: 180, after: 60 } },
        },
      },
    },
    sections: [
      {
        properties: { page: { margin: { top: 1134, right: 1134, bottom: 1134, left: 1134 } } },
        headers: header
          ? {
              default: new Header({
                children: [new Paragraph({ children: [new TextRun({ text: String(header), size: 18, color: '6B7280' })] })],
              }),
            }
          : undefined,
        footers:
          footer || pageNumbers
            ? {
                default: new Footer({
                  children: [
                    ...(footer
                      ? [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: String(footer), size: 18, color: '6B7280' })] })]
                      : []),
                    ...(pageNumbers
                      ? [
                          new Paragraph({
                            alignment: AlignmentType.CENTER,
                            children: [
                              new TextRun({ children: ['第 ', PageNumber.CURRENT, ' 页 / 共 ', PageNumber.TOTAL_PAGES, ' 页'], size: 18, color: '6B7280' }),
                            ],
                          }),
                        ]
                      : []),
                  ],
                }),
              }
            : undefined,
        children,
      },
    ],
  });
  return { doc, stats, children };
}

/** 生成 docx 二进制 */
export async function docxBufferFromMarkdown(markdown, options = {}) {
  const images = options.images instanceof Map ? options.images : await loadMarkdownImages(markdown, { baseDir: options.baseDir });
  const { doc } = buildDocxFromMarkdown(markdown, { ...options, images });
  return Packer.toBuffer(doc);
}

// ───────────────────────── HTML（预览编辑结果）→ docx ─────────────────────────

function htmlInlineRuns($, node, base = {}) {
  const runs = [];
  const walk = (parent, style) => {
    $(parent)
      .contents()
      .each((_, child) => {
        if (child.type === 'text') {
          const text = $(child).text().replace(/\s+/g, ' ');
          if (text) runs.push(new TextRun({ text, ...base, ...style }));
          return;
        }
        if (child.type !== 'tag') return;
        const tag = (child.name || '').toLowerCase();
        const nextStyle = { ...style };
        if (tag === 'strong' || tag === 'b') nextStyle.bold = true;
        if (tag === 'em' || tag === 'i') nextStyle.italics = true;
        if (tag === 'u') nextStyle.underline = {};
        if (tag === 's' || tag === 'strike' || tag === 'del') nextStyle.strike = true;
        if (tag === 'code') {
          nextStyle.font = MONO;
          nextStyle.size = 19;
          nextStyle.color = 'B45309';
        }
        if (tag === 'br') {
          runs.push(new TextRun({ text: '', break: 1, ...base, ...style }));
          return;
        }
        if (tag === 'a') {
          const href = $(child).attr('href') || '';
          const text = $(child).text().replace(/\s+/g, ' ');
          if (text) runs.push(new TextRun({ text: href ? `${text}（${href}）` : text, color: '4F46E5', ...base, ...style }));
          return;
        }
        walk(child, nextStyle);
      });
  };
  walk(node, {});
  if (!runs.length) runs.push(new TextRun({ text: '', ...base }));
  return runs;
}

function htmlBlockToDocx($, el, children, images = new Map()) {
  const tag = (el.name || '').toLowerCase();
  const $el = $(el);
  if (/^h[1-6]$/.test(tag)) {
    const level = Number(tag[1]);
    children.push(new Paragraph({ heading: headingLevel(level), children: htmlInlineRuns($, el) }));
    return;
  }
  if (tag === 'p') {
    children.push(new Paragraph({ spacing: { before: 40, after: 100, line: 360 }, children: htmlInlineRuns($, el) }));
    return;
  }
  if (tag === 'ul' || tag === 'ol') {
    let index = 1;
    $el.children('li').each((_, li) => {
      const prefix = tag === 'ol' ? `${index}. ` : '• ';
      index += 1;
      children.push(
        new Paragraph({
          indent: { left: 360, hanging: 220 },
          children: [new TextRun({ text: prefix, font: FONT, size: BODY_SIZE }), ...htmlInlineRuns($, li)],
        }),
      );
    });
    return;
  }
  if (tag === 'blockquote') {
    $el.children('p').each((_, p) => {
      children.push(
        new Paragraph({
          indent: { left: 480 },
          border: { left: { color: 'C7D2FE', style: BorderStyle.SINGLE, size: 18, space: 8 } },
          children: htmlInlineRuns($, p, { italics: true, color: '4B5563' }),
        }),
      );
    });
    if (!$el.children('p').length) {
      children.push(new Paragraph({ indent: { left: 480 }, children: htmlInlineRuns($, el) }));
    }
    return;
  }
  if (tag === 'pre') {
    const text = $el.text().replace(/\r\n/g, '\n');
    for (const code of text.split('\n')) {
      children.push(
        new Paragraph({
          spacing: { before: 0, after: 0, line: 280 },
          shading: { type: ShadingType.CLEAR, fill: 'F3F4F6', color: 'auto' },
          children: [new TextRun({ text: code || ' ', font: MONO, size: 19 })],
        }),
      );
    }
    return;
  }
  if (tag === 'table') {
    const rows = [];
    $el.find('tr').each((_, tr) => {
      const cells = [];
      $(tr)
        .children('th,td')
        .each((__, cell) => {
          cells.push($(cell).text().replace(/\s+/g, ' ').trim());
        });
      if (cells.length) rows.push(cells);
    });
    if (rows.length) {
      const tableRows = rows.map((cells, rowIndex) =>
        new TableRow({
          tableHeader: rowIndex === 0,
          children: cells.map(
            (value) =>
              new TableCell({
                shading: rowIndex === 0 ? { type: ShadingType.CLEAR, fill: 'F3F4F6', color: 'auto' } : undefined,
                children: [new Paragraph({ spacing: { before: 40, after: 40 }, children: markdownInlineRuns(value, rowIndex === 0 ? { bold: true } : {}) })],
              }),
          ),
        }),
      );
      children.push(new Table({ rows: tableRows, width: { size: 100, type: WidthType.PERCENTAGE } }));
      children.push(new Paragraph({ children: [] }));
    }
    return;
  }
  if (tag === 'hr') {
    children.push(
      new Paragraph({
        spacing: { before: 120, after: 120 },
        border: { bottom: { color: 'D1D5DB', style: BorderStyle.SINGLE, size: 6, space: 1 } },
        children: [],
      }),
    );
    return;
  }
  if (tag === 'img') {
    const alt = $el.attr('alt') || '';
    const src = $el.attr('src') || '';
    const img = images.get(src);
    if (img) {
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 120, after: 120 },
          children: [
            new ImageRun({
              type: img.type,
              data: img.buffer,
              transformation: { width: img.width, height: img.height },
              altText: { title: alt || 'image', description: alt || '', name: alt || 'image' },
            }),
          ],
        }),
      );
    } else {
      children.push(new Paragraph({ children: [new TextRun({ text: alt ? `[图片：${alt}]` : '[图片]', color: '6B7280' })] }));
    }
    return;
  }
  if (tag === 'br') {
    children.push(new Paragraph({ children: [] }));
    return;
  }
  // div/section/article 等容器：递归处理子元素；纯文本则作为段落
  const childElements = $el.children().toArray();
  if (childElements.length) {
    for (const child of childElements) htmlBlockToDocx($, child, children, images);
  } else {
    const text = $el.text().trim();
    if (text) children.push(new Paragraph({ children: htmlInlineRuns($, el) }));
  }
}

/** HTML → docx 文档对象 */
export function buildDocxFromHtml(html, { images = new Map(), baseDir = '' } = {}) {
  const $ = cheerio.load(`<div id="__root__">${html || ''}</div>`, { decodeEntities: true });
  const children = [];
  $('#__root__')
    .children()
    .each((_, el) => htmlBlockToDocx($, el, children, images));
  if (!children.length) {
    const text = $('#__root__').text().trim();
    if (text) children.push(new Paragraph({ children: [new TextRun({ text })] }));
    else children.push(new Paragraph({ children: [] }));
  }
  const doc = new Document({
    styles: {
      default: {
        document: {
          run: { font: FONT, size: BODY_SIZE, color: COLOR },
          paragraph: { spacing: { line: 360, after: 100 } },
        },
      },
    },
    sections: [
      {
        properties: { page: { margin: { top: 1134, right: 1134, bottom: 1134, left: 1134 } } },
        children,
      },
    ],
  });
  return doc;
}

export async function docxBufferFromHtml(html, options = {}) {
  const images = options.images instanceof Map ? options.images : await loadHtmlImages(html, { baseDir: options.baseDir });
  const doc = buildDocxFromHtml(html, { ...options, images });
  return Packer.toBuffer(doc);
}
