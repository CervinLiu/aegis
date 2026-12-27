// 文档生成与转换工具：Word / Excel / PPT / PDF / HTML，以及格式转换
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  HttpError,
  fileInfo,
  resolveDataPath,
  resolveWorkspacePath,
  toRelPath,
} from '../util.js';
import {
  createDocxFile,
  createHtmlFile,
  createPdfFile,
  createPptxFileAt,
  createXlsxFile,
  extractDocumentText,
  readTextFileAuto,
} from '../doc-preview.js';
import { textToSheetRows } from '../sheet.js';
import {
  isOfficeAvailable,
  officeToDocxCached,
  officeToPdfCached,
  officeToPptxCached,
  officeToXlsxCached,
} from '../office-com.js';

// 说明：findWorkspacePath 在 util.js 中新增（把相对路径规整到 workspace/ 下）
function workspaceOutput(relPath, defaultName) {
  let rel = String(relPath || '').trim().replace(/\\/g, '/').replace(/^\.?\//, '');
  if (!rel) rel = `workspace/${defaultName}`;
  if (rel.startsWith('uploads/') || rel === 'uploads') {
    throw new HttpError(400, 'uploads/ 是用户上传目录，不能写入；请输出到 workspace/');
  }
  if (!rel.startsWith('workspace/')) rel = `workspace/${rel}`;
  return resolveWorkspacePath(rel);
}

function timestampName(prefix, ext) {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${prefix}-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.${ext}`;
}

function fileResult(abs, message) {
  const info = fileInfo(abs);
  return {
    ok: true,
    result: `${message}：${info.path}（${info.size} 字节）`,
    files: [{ path: info.path, name: info.name, size: info.size }],
  };
}

const createDocx = {
  name: 'create_docx',
  description:
    '生成 Word 文档（.docx），内容用 Markdown 组织：支持标题(#)、加粗(**)、斜体(*)、列表(-)、表格(|)、引用(>)、代码块等基础排版。生成后用户可在对话中预览、下载、在线编辑。',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string', description: '输出路径，如 workspace/项目周报.docx；不填则自动命名' },
      title: { type: 'string', description: '文档标题（可选，会作为文档大标题）' },
      markdown: { type: 'string', description: '正文内容（Markdown 格式；支持真实标题列表/表格/外链）' },
      header: { type: 'string', description: '可选：页眉文字' },
      footer: { type: 'string', description: '可选：页脚文字' },
      page_numbers: { type: 'boolean', description: '可选：是否添加页脚页码（默认 false）' },
    },
    required: ['markdown'],
  },
  async execute(args = {}) {
    if (!args.markdown?.trim()) throw new HttpError(400, '文档内容不能为空');
    let abs = workspaceOutput(args.path, timestampName('文档', 'docx'));
    if (path.extname(abs).toLowerCase() !== '.docx') abs += '.docx';
    await fs.mkdir(path.dirname(abs), { recursive: true });
    await createDocxFile(abs, { markdown: args.markdown, title: args.title, header: args.header, footer: args.footer, pageNumbers: Boolean(args.page_numbers) });
    return fileResult(abs, '已生成 Word 文档');
  },
};

const createXlsx = {
  name: 'create_xlsx',
  description:
    '生成 Excel 表格（.xlsx）。sheets 是工作表数组，每个工作表有 name 和 rows（二维数组，第一行通常作为表头）。会自动设置列宽；可传 charts 生成原生 Excel 图表（柱状/条形/折线/面积/饼图/环形图）。',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string', description: '输出路径，如 workspace/满意度统计.xlsx' },
      sheets: {
        type: 'array',
        description: '工作表列表',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string', description: '工作表名' },
            rows: {
              type: 'array',
              description: '二维数组数据，如 [["科室","满意度"],["急诊科","95%"]]',
              items: { type: 'array', items: { type: ['string', 'number', 'boolean'] } },
            },
          },
          required: ['name', 'rows'],
        },
      },
      charts: {
        type: 'array',
        description: '可选：原生 Excel 图表数组。每个图表：{sheet,type:"column|bar|line|area|pie|doughnut",title,categories:"A2:A6"或数组,series:[{name:"销量",values:"B2:B6"或数组,color:"4472C4"}],anchor:"E2",width:12,height:8,stacked}',
        items: { type: 'object' },
      },
    },
    required: ['sheets'],
  },
  async execute(args = {}) {
    if (!Array.isArray(args.sheets) || !args.sheets.length) throw new HttpError(400, 'sheets 不能为空');
    let abs = workspaceOutput(args.path, timestampName('表格', 'xlsx'));
    if (path.extname(abs).toLowerCase() !== '.xlsx') abs += '.xlsx';
    await fs.mkdir(path.dirname(abs), { recursive: true });
    const info = await createXlsxFile(abs, { sheets: args.sheets, charts: args.charts });
    const chartNote = info?.charts ? `，含 ${info.charts} 个图表` : info?.error ? `（图表未写入：${info.error}）` : '';
    return fileResult(abs, `已生成 Excel 表格${chartNote}`);
  },
};

const xlsxAddChart = {
  name: 'xlsx_add_chart',
  description: '给已有 workspace 下的 .xlsx 文件追加原生 Excel 图表（column/bar/line/area/pie/doughnut）。支持引用单元格范围或直接传数组；默认锚点 E2、宽 12cm 高 8cm。',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string', description: '已有 xlsx 路径（workspace/ 下）' },
      charts: {
        type: 'array',
        description: '图表数组，格式同 create_xlsx 的 charts',
        items: { type: 'object' },
        required: ['charts'],
      },
    },
    required: ['path', 'charts'],
  },
  async execute(args = {}) {
    const abs = resolveDataPath(String(args.path || ''), { mustExist: true, allowedRoots: ['workspace'] });
    if (path.extname(abs).toLowerCase() !== '.xlsx') throw new HttpError(400, '仅支持 .xlsx 文件');
    if (!Array.isArray(args.charts) || !args.charts.length) throw new HttpError(400, 'charts 不能为空');
    const { addChartsToWorkbook } = await import('../p0/xlsx-chart.js');
    const info = await addChartsToWorkbook(abs, args.charts);
    return { ok: true, result: `已追加 ${info.charts} 个图表${info.skipped ? `（跳过 ${info.skipped} 个：目标工作表已有绘图对象或无效）` : ''}`, files: [{ path: toRelPath(abs), name: path.basename(abs) }], data: info };
  },
};

const createPdf = {
  name: 'create_pdf',
  description: '生成 PDF 文档（A4 排版，自动分页、带页码），正文用 Markdown。适合正式报告、通知、会议材料。',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string', description: '输出路径，如 workspace/会议纪要.pdf' },
      title: { type: 'string', description: '文档标题' },
      markdown: { type: 'string', description: '正文内容（Markdown 格式）' },
    },
    required: ['markdown'],
  },
  async execute(args = {}) {
    if (!args.markdown?.trim()) throw new HttpError(400, '文档内容不能为空');
    let abs = workspaceOutput(args.path, timestampName('文档', 'pdf'));
    if (path.extname(abs).toLowerCase() !== '.pdf') abs += '.pdf';
    await fs.mkdir(path.dirname(abs), { recursive: true });
    await createPdfFile(abs, { markdown: args.markdown, title: args.title?.trim() || '' });
    return fileResult(abs, '已生成 PDF 文档');
  },
};

const createPptx = {
  name: 'create_pptx',
  description:
    '生成 PowerPoint 演示文稿（.pptx）。两种用法：1) 传 markdown，按一级/二级标题自动分页、列表作为要点；2) 传 slides 数组精确控制每页标题与要点。',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string', description: '输出路径，如 workspace/汇报.pptx' },
      title: { type: 'string', description: '演示文稿标题（封面）' },
      markdown: { type: 'string', description: 'Markdown 内容（与 slides 二选一）' },
      slides: {
        type: 'array',
        description: '幻灯片数组（与 markdown 二选一）',
        items: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            bullets: { type: 'array', items: { type: 'string' } },
            notes: { type: 'array', items: { type: 'string' } },
          },
          required: ['title'],
        },
      },
    },
  },
  async execute(args = {}) {
    if (!args.markdown?.trim() && !Array.isArray(args.slides)) throw new HttpError(400, '请提供 markdown 或 slides');
    let abs = workspaceOutput(args.path, timestampName('演示文稿', 'pptx'));
    if (path.extname(abs).toLowerCase() !== '.pptx') abs += '.pptx';
    await fs.mkdir(path.dirname(abs), { recursive: true });
    await createPptxFileAt(abs, { markdown: args.markdown || '', title: args.title?.trim() || '', slides: args.slides });
    return fileResult(abs, '已生成 PPT 演示文稿');
  },
};

const createHtml = {
  name: 'create_html',
  description: '生成一个独立的 HTML 网页文件（带排版样式，可直接用浏览器打开）。正文用 Markdown。',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string', description: '输出路径，如 workspace/报告.html' },
      title: { type: 'string', description: '网页标题' },
      markdown: { type: 'string', description: '正文内容（Markdown）' },
    },
    required: ['markdown'],
  },
  async execute(args = {}) {
    if (!args.markdown?.trim()) throw new HttpError(400, '内容不能为空');
    let abs = workspaceOutput(args.path, timestampName('网页', 'html'));
    if (!['.html', '.htm'].includes(path.extname(abs).toLowerCase())) abs += '.html';
    await fs.mkdir(path.dirname(abs), { recursive: true });
    await createHtmlFile(abs, { markdown: args.markdown, title: args.title?.trim() || '' });
    return fileResult(abs, '已生成 HTML 网页');
  },
};

const convertDocument = {
  name: 'convert_document',
  description:
    '文档格式转换：把已存在的文档转成 PDF / docx / xlsx / pptx。支持 Word→PDF、Excel→PDF、PPT→PDF、旧版 .doc/.xls/.ppt 转新格式、Markdown→PDF/Word、CSV→Excel。转换结果输出到 workspace/，不会改动原文件。',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string', description: '源文件路径（uploads/ 或 workspace/）' },
      target: { type: 'string', enum: ['pdf', 'docx', 'xlsx', 'pptx'], description: '目标格式' },
      output_path: { type: 'string', description: '可选：输出路径，默认 workspace/原文件名.新格式' },
    },
    required: ['path', 'target'],
  },
  async execute(args = {}) {
    const sourceRel = String(args.path || '').trim().replace(/\\/g, '/');
    if (!sourceRel) throw new HttpError(400, '请提供源文件路径');
    const sourceAbs = await findSource(sourceRel);
    const ext = path.extname(sourceAbs).toLowerCase();
    const target = args.target;
    const baseName = path.basename(sourceAbs, ext);
    const extMap = { pdf: '.pdf', docx: '.docx', xlsx: '.xlsx', pptx: '.pptx' };
    if (!extMap[target]) throw new HttpError(400, '不支持的目标格式');
    let outAbs = workspaceOutput(args.output_path || `workspace/${baseName}${extMap[target]}`, `${baseName}${extMap[target]}`);
    if (path.extname(outAbs).toLowerCase() !== extMap[target]) outAbs = outAbs.replace(/\.[^./\\]*$/, '') + extMap[target];
    await fs.mkdir(path.dirname(outAbs), { recursive: true });

    // 文本类源文件
    if (['.md', '.markdown', '.txt'].includes(ext)) {
      const markdown = await readTextFileAuto(sourceAbs);
      if (target === 'pdf') await createPdfFile(outAbs, { markdown, title: baseName });
      else if (target === 'docx') await createDocxFile(outAbs, { markdown, title: baseName });
      else throw new HttpError(400, '文本文件只能转换为 PDF 或 Word');
      return fileResult(outAbs, `已转换为 ${target}`);
    }
    if (ext === '.csv' && target === 'xlsx') {
      const text = await readTextFileAuto(sourceAbs);
      await createXlsxFile(outAbs, { sheets: [{ name: baseName.slice(0, 20) || 'Sheet1', rows: textToSheetRows(text) }] });
      return fileResult(outAbs, '已转换为 Excel');
    }

    // Office 文档：调用本机 Office 转换
    if (!(await isOfficeAvailable())) {
      throw new HttpError(422, '本机未检测到 Microsoft Office，无法转换该格式');
    }
    let cached;
    if (target === 'pdf') cached = await officeToPdfCached(sourceAbs);
    else if (target === 'docx') {
      if (ext !== '.doc') throw new HttpError(400, '只有 .doc 可以转换为 .docx');
      cached = await officeToDocxCached(sourceAbs);
    } else if (target === 'xlsx') {
      if (ext !== '.xls') throw new HttpError(400, '只有 .xls 可以转换为 .xlsx');
      cached = await officeToXlsxCached(sourceAbs);
    } else {
      if (ext !== '.ppt') throw new HttpError(400, '只有 .ppt 可以转换为 .pptx');
      cached = await officeToPptxCached(sourceAbs);
    }
    await fs.copyFile(cached.absPath, outAbs);
    return fileResult(outAbs, `已转换为 ${target.toUpperCase()}`);
  },
};

/** 源文件查找：uploads/workspace 前缀或自动匹配 */
async function findSource(rel) {
  const candidates = [];
  if (rel.startsWith('uploads/') || rel.startsWith('workspace/')) candidates.push(rel);
  else {
    candidates.push(`workspace/${rel}`, `uploads/${rel}`, rel);
  }
  for (const candidate of candidates) {
    try {
      return resolveDataPath(candidate, { mustExist: true });
    } catch {
      /* 继续 */
    }
  }
  throw new HttpError(404, `找不到源文件：${rel}`);
}

const getDocumentInfo = {
  name: 'get_document_info',
  description: '查看文档的基本信息与文本内容摘要（比 read_file 更轻量），可用于确认文件是否存在、有多少内容。',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string', description: '文件路径' },
      max_chars: { type: 'number', description: '摘要最大字符数，默认 2000' },
    },
    required: ['path'],
  },
  async execute(args = {}) {
    const abs = await findSource(String(args.path || ''));
    const info = fileInfo(abs);
    const text = await extractDocumentText(abs, { maxChars: Math.min(Number(args.max_chars) || 2000, 20000) });
    return { ok: true, result: `文件：${toRelPath(abs)}（${info.size} 字节，${info.kind}）\n\n${text}` };
  },
};

const ocrFile = {
  name: 'ocr_file',
  description:
    '对扫描版 PDF 或图片做 OCR 文字识别（使用本机 Windows 自带 OCR，不联网）。当 read_file 提示 PDF 没有文字层、或图片需要提取文字时使用。可指定最多识别前几页。',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'PDF 或图片文件路径（uploads/ 或 workspace/）' },
      max_pages: { type: 'number', description: '最多识别前几页（默认 10，最多 30）' },
      output_text_file: { type: 'string', description: '可选：把识别结果另存为文本文件（如 workspace/扫描件文字.txt）' },
    },
    required: ['path'],
  },
  async execute(args = {}) {
    const abs = await findSource(String(args.path || ''));
    const { isOcrAvailable, ocrFile: runOcr } = await import('../ocr.js');
    if (!(await isOcrAvailable())) {
      throw new HttpError(422, '本机 OCR 不可用。OCR 功能需要 Windows 10/11 并安装中文 OCR 语言包；可在系统设置 → 时间和语言 → 语言中添加中文语言包。');
    }
    const maxPages = Math.min(Math.max(Number(args.max_pages) || 10, 1), 30);
    const result = await runOcr(abs, { maxPages });
    const files = [];
    if (args.output_text_file) {
      const textPath = workspaceOutput(args.output_text_file, 'ocr识别结果.txt');
      await fs.mkdir(path.dirname(textPath), { recursive: true });
      await fs.writeFile(textPath, result.text, 'utf8');
      const info = fileInfo(textPath);
      files.push({ path: info.path, name: info.name, size: info.size });
    }
    return {
      ok: true,
      result: `OCR 完成（识别 ${result.pages}/${result.totalPages} 页）：\n\n${result.text}`,
      files,
    };
  },
};

export default [createDocx, createXlsx, xlsxAddChart, createPdf, createPptx, createHtml, convertDocument, getDocumentInfo, ocrFile];

