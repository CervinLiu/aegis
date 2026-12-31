// 文档预览、文本提取、编辑保存的统一服务
import fs from 'node:fs/promises';
import path from 'node:path';
import mammoth from 'mammoth';
import { loadZipSafe } from './p0/zip-safe.js';
import sanitizeHtml from 'sanitize-html';
import iconv from 'iconv-lite';
import { markdownToHtml, buildHtmlDocument } from './html-template.js';
import { createWorkbook, readWorkbookSheets, updateWorkbook, workbookToText, xlsxLossyFeatures } from './sheet.js';
import { docxBufferFromHtml } from './docx-build.js';
import { extractPptxText, createPptxFile } from './pptx.js';
import {
  isOfficeAvailable,
  officeToPdfCached,
  officeToDocxCached,
  officeToXlsxCached,
  officeToPptxCached,
} from './office-com.js';
import { renderHtmlToPdf } from './edge.js';
import { getPdfjs, pdfjsAssetOptions } from './pdfjs-setup.js';
import { isOcrAvailable, ocrPdf, ocrImage } from './ocr.js';
import {
  HttpError,
  editableKindOf,
  fileInfo,
  kindOf,
  mimeOf,
  toRelPath,
  truncateText,
} from './util.js';

// ─────────────────────────────── 基础读取 ───────────────────────────────

function detectTextEncoding(buffer) {
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) return 'utf16le';
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) return 'utf16be';
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) return 'utf8-bom';
  const utf8 = buffer.toString('utf8');
  const bad = (utf8.match(/\uFFFD/g) || []).length;
  if (bad > 0 && bad / Math.max(1, utf8.length) > 0.002) return 'gbk';
  return 'utf8';
}

function encodeTextForFile(text, encoding) {
  const t = String(text ?? '');
  if (encoding === 'utf16le') return Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(t, 'utf16le')]);
  if (encoding === 'utf16be') { const b = Buffer.from(t, 'utf16le'); b.swap16(); return Buffer.concat([Buffer.from([0xfe, 0xff]), b]); }
  if (encoding === 'utf8-bom') return Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(t, 'utf8')]);
  if (encoding === 'gbk') return iconv.encode(t, 'gbk');
  return Buffer.from(t, 'utf8');
}

/** 自动识别编码读取文本（UTF-8 / UTF-16 / GBK） */
export async function readTextFileAuto(absPath) {
  const buffer = await fs.readFile(absPath);
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return buffer.slice(2).toString('utf16le');
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    let body = buffer.slice(2);
    if (body.length % 2 === 1) body = Buffer.concat([body, Buffer.from([0])]); // 奇数长度兜底，避免 swap16 崩溃
    const swapped = Buffer.from(body);
    swapped.swap16();
    return swapped.toString('utf16le');
  }
  const utf8 = buffer.toString('utf8');
  const badCount = (utf8.match(/\uFFFD/g) || []).length;
  if (badCount > 0 && badCount / Math.max(1, utf8.length) > 0.002) {
    try {
      return iconv.decode(buffer, 'gbk');
    } catch {
      return utf8;
    }
  }
  return utf8.replace(/^\uFEFF/, '');
}

/** 检查 docx 是否包含在线编辑会丢失的复杂元素（图片/页眉页脚/脚注/批注/域/超链接等） */
export async function docxLossyFeatures(absPath) {
  const features = new Set();
  let zip;
  try {
    zip = await loadZipSafe(await fs.readFile(absPath));
  } catch {
    return ['无法解析的文档结构'];
  }
  for (const name of Object.keys(zip.files)) {
    if (name.startsWith('word/media/')) features.add('图片/媒体');
    if (/^word\/(header\d*|footer\d*)\.xml$/.test(name)) features.add('页眉页脚');
    // 注意：docx 库默认会生成空的 footnotes/endnotes 部件；是否有脚注以文档里的引用为准
    if (/^word\/comments\.xml$/.test(name)) features.add('批注');
  }
  const doc = zip.file('word/document.xml');
  if (doc) {
    const xml = await doc.async('string');
    if (/<w:drawing\b|<w:pict\b|<w:object\b/.test(xml)) features.add('图片/图形');
    if (/<w:txbxContent\b/.test(xml)) features.add('文本框');
    if (/<w:fldSimple\b|<w:instrText\b/.test(xml)) features.add('域/自动编号');
    if (/<w:hyperlink\b/.test(xml)) features.add('超链接');
    if (/<w:commentReference\b/.test(xml)) features.add('批注');
    if (/<w:footnoteReference\b|<w:endnoteReference\b/.test(xml)) features.add('脚注/尾注');
    if (/<w:bookmarkStart\b/.test(xml)) features.add('书签');
    if (/<w:sdt\b/.test(xml)) features.add('内容控件');
    // P2-2：普通 docx 也含一个默认 sectPr；只有多节/横向/分栏等复杂页面设置才标记为有损
    const sectCount = (xml.match(/<w:sectPr\b/g) || []).length;
    if (sectCount > 1 || /<w:pgSz[^>]*w:orient="landscape"/.test(xml) || /<w:cols\b/.test(xml)) features.add('分节/页面设置');
    if (/<w:numPr\b/.test(xml)) features.add('编号列表');
    if (/<w:ins\b|<w:del\b/.test(xml)) features.add('修订');
  }
  return [...features];
}

/** docx 转 HTML（含图片、基础样式映射） */
export async function docxToHtml(absPath) {
  const result = await mammoth.convertToHtml(
    { path: absPath },
    {
      styleMap: [
        "p[style-name='Title'] => h1:fresh",
        "p[style-name='Heading 1'] => h1:fresh",
        "p[style-name='Heading 2'] => h2:fresh",
        "p[style-name='Heading 3'] => h3:fresh",
        "p[style-name='Heading 4'] => h4:fresh",
        "p[style-name='标题 1'] => h1:fresh",
        "p[style-name='标题 2'] => h2:fresh",
        "p[style-name='标题 3'] => h3:fresh",
      ],
      includeDefaultStyleMap: true,
    },
  );
  return { html: sanitizeDocxHtml(result.value), messages: result.messages || [] };
}

export function sanitizeDocxHtml(html) {
  return sanitizeHtml(String(html || ''), {
    allowedTags: [
      'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'strong', 'b', 'em', 'i', 'u', 's', 'del',
      'br', 'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tr', 'td', 'th', 'blockquote',
      'pre', 'code', 'img', 'a', 'span', 'div', 'hr', 'sup', 'sub',
    ],
    allowedAttributes: {
      img: ['src', 'alt', 'width', 'height'],
      a: ['href'],
      td: ['colspan', 'rowspan'],
      th: ['colspan', 'rowspan'],
      '*': ['class'],
    },
    allowedSchemes: ['http', 'https', 'data', 'mailto'],
    transformTags: {
      a: sanitizeHtml.simpleTransform('a', { rel: 'noopener noreferrer' }),
    },
  });
}

/** 提取 PDF 文本 */
export async function pdfExtractText(absPath, { maxPages = 100 } = {}) {
  const data = new Uint8Array(await fs.readFile(absPath));
  const pdfjs = await getPdfjs();
  const loadingTask = pdfjs.getDocument({
    data,
    useSystemFonts: true,
    isEvalSupported: false,
    verbosity: 0,
    ...pdfjsAssetOptions(),
  });
  const doc = await loadingTask.promise;
  const pages = [];
  const total = Math.min(doc.numPages, maxPages);
  for (let i = 1; i <= total; i += 1) {
    try {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      const text = content.items
        .map((item) => (item.str || '') + (item.hasEOL ? '\n' : ''))
        .join('')
        .replace(/[ \t]+/g, ' ')
        .trim();
      if (text) pages.push(`【第 ${i} 页】\n${text}`);
    } catch {
      /* 单页失败继续 */
    }
  }
  const totalPages = doc.numPages;
  try {
    doc.destroy();
  } catch {
    /* ignore */
  }
  let text = pages.join('\n\n');
  if (!text.trim()) {
    text = '（该 PDF 没有可提取的文字，可能是扫描版图片，需要 OCR 识别）';
  }
  if (totalPages > maxPages) text += `\n\n…（共 ${totalPages} 页，仅读取前 ${maxPages} 页）`;
  return text;
}

// ─────────────────────────────── 预览 ───────────────────────────────

function pdfPreviewPayload(absPath, { converted = false, note = '' } = {}) {
  const info = fileInfo(absPath);
  return {
    kind: 'pdf',
    name: info.name,
    path: info.path,
    mime: 'application/pdf',
    url: `/api/files/raw?path=${encodeURIComponent(info.path)}`,
    editable: false,
    editKind: null,
    converted,
    note,
  };
}

function htmlFallbackPreview(absPath, text, { editable = false, editKind = null, note = '' } = {}) {
  const info = fileInfo(absPath);
  return {
    kind: 'html',
    name: info.name,
    path: info.path,
    mime: mimeOf(absPath),
    html: `<pre style="white-space:pre-wrap;word-break:break-word;font-family:inherit;">${escapeHtml(text)}</pre>`,
    editable,
    editKind,
    note,
  };
}

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * 生成文件预览数据（前端按 kind 渲染）
 */
export async function previewFile(absPath) {
  const kind = kindOf(absPath);
  const info = fileInfo(absPath);

  if (kind === 'docx') {
    const ext = path.extname(absPath).toLowerCase();
    if (ext === '.doc') {
      try {
        const converted = await officeToPdfCached(absPath);
        return pdfPreviewPayload(converted.absPath, { converted: true, note: '旧版 .doc 已转换为 PDF 预览（只读）' });
      } catch (err) {
        throw new HttpError(422, `无法预览旧版 .doc 文件：${err.message}（可安装 Microsoft Office 后重试）`);
      }
    }
    try {
      const { html } = await docxToHtml(absPath);
      const lossy = await docxLossyFeatures(absPath);
      const editable = lossy.length === 0;
      return {
        kind: 'html',
        name: info.name,
        path: info.path,
        mime: mimeOf(absPath),
        html,
        editable,
        editKind: editable ? 'html' : null,
        note: editable ? '' : `文档包含 ${lossy.join('、')} 等复杂元素，在线编辑保存会丢失这些内容，已设为只读；可用查找替换（doc_find_replace）或下载后用 Word 编辑。`,
      };
    } catch (err) {
      if (await isOfficeAvailable()) {
        const converted = await officeToPdfCached(absPath);
        return pdfPreviewPayload(converted.absPath, { converted: true, note: 'Word 预览转换（只读）' });
      }
      throw new HttpError(422, `无法解析该 Word 文档：${err.message}`);
    }
  }

  if (kind === 'xlsx' || kind === 'xls') {
    try {
      const { sheets, truncated, hasFormulas, hasMerged } = await readWorkbookSheets(absPath);
      const lossy = kind === 'xlsx' ? await xlsxLossyFeatures(absPath) : [];
      let note = '';
      if (kind !== 'xlsx') note = '旧版 .xls 暂不支持直接保存，建议另存为 .xlsx';
      else if (truncated) note = '工作表超出 200 行 × 50 列，为避免截断丢失内容，已设为只读；可下载后编辑。';
      else if (lossy.length) note = `工作簿包含 ${lossy.join('、')}，直接保存会丢失这些内容，已设为只读；可下载后编辑。`;
      else if (hasFormulas) note = '工作簿包含公式，直接保存会丢失公式，已设为只读；可下载后编辑。';
      else if (hasMerged) note = '工作簿包含合并单元格，直接保存会改变原结构，已设为只读；可下载后编辑。';
      const editable = kind === 'xlsx' && !truncated && !lossy.length && !hasFormulas && !hasMerged;
      return {
        kind: 'sheets',
        name: info.name,
        path: info.path,
        mime: mimeOf(absPath),
        sheets,
        truncated,
        editable,
        editKind: editable ? 'sheets' : null,
        note,
      };
    } catch (err) {
      throw new HttpError(422, `无法读取该表格：${err.message}`);
    }
  }

  if (kind === 'pdf') {
    return pdfPreviewPayload(absPath);
  }

  if (kind === 'image') {
    return {
      kind: 'image',
      name: info.name,
      path: info.path,
      mime: mimeOf(absPath),
      url: `/api/files/raw?path=${encodeURIComponent(info.path)}`,
      editable: false,
    };
  }

  if (kind === 'video' || kind === 'audio') {
    return {
      kind,
      name: info.name,
      path: info.path,
      mime: mimeOf(absPath),
      url: `/api/files/raw?path=${encodeURIComponent(info.path)}`,
      editable: false,
    };
  }

  if (['text', 'markdown', 'html', 'csv', 'json'].includes(kind)) {
    const ext = path.extname(absPath).toLowerCase();
    if (!['.txt', '.md', '.markdown', '.html', '.htm', '.csv', '.json', '.log', '.js', '.ts', '.css', '.xml', '.yml', '.yaml', '.ini', '.bat', '.ps1', '.mdx'].includes(ext)) {
      return { kind: 'unsupported', name: info.name, path: info.path, mime: mimeOf(absPath), message: '该格式暂不支持预览，可下载后查看' };
    }
    if (info.size > 30 * 1024 * 1024) {
      return {
        kind: 'unsupported',
        name: info.name,
        path: info.path,
        mime: mimeOf(absPath),
        message: `文件过大（${Math.round(info.size / 1024 / 1024)} MB），为避免卡死不再在线预览，请下载后查看。`,
      };
    }
    const rawBuffer = await fs.readFile(absPath);
    const originalEncoding = detectTextEncoding(rawBuffer);
    const rawText = await readTextFileAuto(absPath);
    const truncated = rawText.length > 200000;
    const text = truncateText(rawText, 200000);
    const payload = {
      kind: 'text',
      name: info.name,
      path: info.path,
      mime: mimeOf(absPath),
      text,
      editable: !truncated,
      editKind: truncated ? null : 'text',
      note: truncated ? '文件较大，仅加载前 20 万字符；为避免截断丢失内容，已设为只读，可下载后编辑。' : '',
    };
    if (ext === '.md' || ext === '.markdown' || ext === '.mdx') {
      payload.htmlPreview = markdownToHtml(text);
    } else if (ext === '.html' || ext === '.htm') {
      payload.htmlPreview = sanitizeDocxHtml(text);
    }
    return payload;
  }

  // PPT 与老 Word：借 Office 转 PDF 预览
  if (kind === 'other') {
    const ext = path.extname(absPath).toLowerCase();
    if (['.pptx', '.ppt'].includes(ext)) {
      try {
        const converted = await officeToPdfCached(absPath);
        return pdfPreviewPayload(converted.absPath, { converted: true, note: 'PPT 已转换为 PDF 预览' });
      } catch (err) {
        const pptxPath = ext === '.pptx' ? absPath : (await officeToPptxCached(absPath)).absPath;
        const text = await extractPptxText(pptxPath);
        return htmlFallbackPreview(absPath, text, { note: `PPT 转换 PDF 失败（${err.message}），已用纯文本预览` });
      }
    }
    if (ext === '.doc') {
      try {
        const converted = await officeToPdfCached(absPath);
        return pdfPreviewPayload(converted.absPath, { converted: true, note: '旧版 .doc 已转换为 PDF 预览' });
      } catch (err) {
        throw new HttpError(422, `无法预览旧版 .doc 文件：${err.message}（可安装 Microsoft Office 后重试）`);
      }
    }
  }

  return { kind: 'unsupported', name: info.name, path: info.path, mime: mimeOf(absPath), message: '该格式暂不支持预览，可下载后查看' };
}

// ─────────────────────────────── 文本提取（给模型） ───────────────────────────────

export async function extractDocumentText(absPath, { maxChars = 30000 } = {}) {
  const kind = kindOf(absPath);
  const ext = path.extname(absPath).toLowerCase();
  let text = '';
  if (ext === '.doc') {
    // 旧版 .doc：先走 Office 转 docx 缓存，再提取文本（修复 0.8.0 死分支）
    const docx = await officeToDocxCached(absPath);
    const result = await mammoth.extractRawText({ path: docx.absPath });
    text = result.value || '';
  } else if (ext === '.pptx' || ext === '.ppt') {
    const pptxPath = ext === '.pptx' ? absPath : (await officeToPptxCached(absPath)).absPath;
    text = await extractPptxText(pptxPath);
  } else if (kind === 'docx') {
    const result = await mammoth.extractRawText({ path: absPath });
    text = result.value || '';
  } else if (kind === 'xlsx' || kind === 'xls') {
    text = await workbookToText(absPath);
  } else if (kind === 'pdf') {
    text = await pdfExtractText(absPath);
    // 扫描版 PDF（没有文字层）自动尝试本机 OCR 前几页
    if (text.includes('没有可提取的文字') && (await isOcrAvailable())) {
      try {
        const ocrResult = await ocrPdf(absPath, { maxPages: 3 });
        text = `（该 PDF 为扫描版，已用本机 OCR 识别前 ${ocrResult.pages} 页）\n\n${ocrResult.text}`;
      } catch (err) {
        text += `\n\n（自动 OCR 失败：${err.message}；可用 ocr_file 工具重试）`;
      }
    }
  } else if (kind === 'image') {
    if (await isOcrAvailable()) {
      try {
        const result = await ocrImage(absPath);
        text = `（图片文字 OCR 识别结果）\n\n${result.text}`;
      } catch (err) {
        text = `[这是一张图片文件（${path.basename(absPath)}），OCR 失败：${err.message}]`;
      }
    } else {
      text = `[这是一张图片文件（${path.basename(absPath)}），无法直接读取文字。可让用户描述内容，或使用图片预览查看。]`;
    }
  } else if (['text', 'markdown', 'html', 'csv', 'json', 'other'].includes(kind)) {
    if (ext === '.pptx' || ext === '.ppt') {
      const pptxPath = ext === '.pptx' ? absPath : (await officeToPptxCached(absPath)).absPath;
      text = await extractPptxText(pptxPath);
    } else if (ext === '.doc') {
      const docx = await officeToDocxCached(absPath);
      const result = await mammoth.extractRawText({ path: docx.absPath });
      text = result.value || '';
    } else {
      const stat = await fs.stat(absPath).catch(() => ({ size: 0 }));
      if (stat.size > 30 * 1024 * 1024) {
        text = `（文件较大：${Math.round(stat.size / 1024 / 1024)} MB，已跳过全文读取；请运行代码或分块读取）`;
      } else {
        text = await readTextFileAuto(absPath);
      }
    }
  } else {
    throw new HttpError(415, '该文件格式暂不支持读取内容');
  }
  return truncateText(String(text || '').trim(), maxChars);
}

// ─────────────────────────────── 编辑保存 ───────────────────────────────

export async function saveEditedFile(absPath, editKind, payload = {}) {
  const kind = kindOf(absPath);
  if (!editableKindOf(absPath)) throw new HttpError(400, '该文件格式不支持在线保存');
  if (editKind === 'html') {
    if (kind !== 'docx' || path.extname(absPath).toLowerCase() !== '.docx') throw new HttpError(400, '仅 .docx 文档支持富文本保存');
    const lossy = await docxLossyFeatures(absPath);
    if (lossy.length) {
      throw new HttpError(409, `该 Word 文档包含 ${lossy.join('、')} 等复杂元素，在线编辑保存会丢失这些内容，已阻止保存。请改用查找替换（doc_find_replace）或下载后用 Word 编辑。`);
    }
    const html = String(payload.html || '');
    const buffer = await docxBufferFromHtml(html);
    await fs.writeFile(absPath, buffer);
  } else if (editKind === 'text') {
    if (!['text', 'markdown', 'html', 'csv', 'json', 'other'].includes(kind)) {
      throw new HttpError(400, '该文件不支持文本保存');
    }
    // P2-4：保留原文件编码/BOM，避免 GBK/UTF-16 保存后乱码
    const original = await fs.readFile(absPath);
    const enc = detectTextEncoding(original);
    await fs.writeFile(absPath, encodeTextForFile(String(payload.text ?? ''), enc));
  } else if (editKind === 'sheets') {
    if (kind !== 'xlsx') throw new HttpError(400, '旧版 .xls 暂不支持保存，请另存为 .xlsx');
    await updateWorkbook(absPath, payload.sheets || []);
  } else {
    throw new HttpError(400, '未知的编辑类型');
  }
  const stat = await fs.stat(absPath);
  return { ok: true, path: toRelPath(absPath), size: stat.size };
}

// ─────────────────────────────── 生成文件 ───────────────────────────────

export async function createDocxFile(absPath, { markdown, title, header, footer, pageNumbers }) {
  const { docxBufferFromMarkdown } = await import('./docx-build.js');
  const buffer = await docxBufferFromMarkdown(markdown, { title, header, footer, pageNumbers, baseDir: path.dirname(absPath) });
  await fs.writeFile(absPath, buffer);
}

export async function createHtmlFile(absPath, { markdown, title }) {
  const html = buildHtmlDocument(title, markdown, { forPrint: false });
  await fs.writeFile(absPath, html, 'utf8');
}

export async function createPdfFile(absPath, { markdown, title }) {
  const html = buildHtmlDocument(title, markdown, { forPrint: true });
  await fs.mkdir(path.dirname(absPath), { recursive: true });
  await renderHtmlToPdf(html, absPath);
}

export async function createXlsxFile(absPath, { sheets, charts }) {
  return createWorkbook(absPath, sheets, { charts });
}

export async function createPptxFileAt(absPath, { markdown, title, slides }) {
  await createPptxFile(absPath, { markdown, title, slides });
}

export { officeToPdfCached, isOfficeAvailable };
