// Excel 读写：xlsx 用 exceljs（保留样式/公式/合并/类型）；旧版 .xls 只读预览回退 SheetJS
import fs from 'node:fs';
import ExcelJS from 'exceljs';
import XLSX from 'xlsx';
import { loadZipSafe } from './p0/zip-safe.js';

/** P2-1：检测 ExcelJS 无法保真写回的部件；命中则禁止原地保存 */
export async function xlsxLossyFeatures(absPath) {
  const features = new Set();
  let zip;
  try { zip = await loadZipSafe(await fs.promises.readFile(absPath)); } catch (err) { return ['无法解析或超出安全上限的工作簿结构：' + String(err?.message || err)]; }
  for (const name of Object.keys(zip.files)) {
    if (/^xl\/charts\//.test(name)) features.add('图表');
    if (/^xl\/drawings\//.test(name)) features.add('绘图/图片');
    if (/^xl\/media\//.test(name)) features.add('图片/媒体');
    if (/^xl\/pivotTables\//.test(name) || /^xl\/pivotCache\//.test(name)) features.add('透视表');
    if (/^xl\/externalLinks\//.test(name)) features.add('外部链接');
    if (/^xl\/worksheets\/sheet\d+\.xml$/.test(name)) {
      const xml = await zip.file(name).async('string');
      if (/<conditionalFormatting\b/.test(xml)) features.add('条件格式');
      if (/<dataValidations\b/.test(xml)) features.add('数据验证');
      if (/<drawing\b/.test(xml)) features.add('绘图');
    }
  }
  return [...features];
}

const DEFAULT_MAX_ROWS = 200;
const DEFAULT_MAX_COLS = 50;

function dateText(v) {
  if (!(v instanceof Date)) return String(v);
  const pad = (n) => String(n).padStart(2, '0');
  return `${v.getUTCFullYear()}-${pad(v.getUTCMonth() + 1)}-${pad(v.getUTCDate())}`;
}

function isFormulaValue(cell) {
  const v = cell && cell.value;
  return Boolean(cell && (cell.formula || (v && typeof v === 'object' && ('formula' in v || 'sharedFormula' in v))));
}

function displayValue(v) {
  if (v == null) return '';
  if (v instanceof Date) return dateText(v);
  if (typeof v !== 'object') return String(v);
  if ('formula' in v || 'sharedFormula' in v) return displayValue(v.result);
  if (Array.isArray(v.richText)) return v.richText.map((t) => t.text || '').join('');
  if (v.richText) return v.richText.map((t) => t.text || '').join('');
  if ('text' in v) return String(v.text);
  if ('result' in v) return displayValue(v.result);
  if ('error' in v) return String(v.error);
  return '';
}

/** 读取工作簿为二维数组结构（用于预览/编辑） */
export async function readWorkbookSheets(absPath, { maxRows = DEFAULT_MAX_ROWS, maxCols = DEFAULT_MAX_COLS } = {}) {
  const ext = String(absPath).toLowerCase().slice(-4);
  if (ext === '.xls') return readLegacyXls(absPath, { maxRows, maxCols });

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(absPath);
  const sheets = [];
  let truncated = false;
  let hasFormulas = false;
  let hasMerged = false;

  for (const ws of workbook.worksheets) {
    const merges = (ws.model && ws.model.merges) || ws._merges || [];
    if (Array.isArray(merges) && merges.length) hasMerged = true;
    const rowCount = ws.rowCount || 0;
    const colCount = ws.columnCount || 0;
    const sheetTruncated = rowCount > maxRows || colCount > maxCols;
    if (sheetTruncated) truncated = true;
    const rows = [];
    const limitRows = Math.min(rowCount, maxRows);
    const limitCols = Math.min(colCount, maxCols);
    for (let r = 1; r <= limitRows; r += 1) {
      const row = ws.getRow(r);
      const vals = [];
      for (let c = 1; c <= limitCols; c += 1) {
        const cell = row.getCell(c);
        if (isFormulaValue(cell)) hasFormulas = true;
        vals.push(displayValue(cell.value));
      }
      rows.push(vals);
    }
    while (rows.length && rows[rows.length - 1].every((x) => x === '')) rows.pop();
    sheets.push({ name: ws.name, rows, truncated: sheetTruncated });
  }
  return { sheets, truncated, hasFormulas, hasMerged };
}

/** 旧版 .xls：SheetJS 只读回退（不可在线保存） */
function readLegacyXls(absPath, { maxRows, maxCols }) {
  const workbook = XLSX.readFile(absPath, { cellDates: true });
  const sheets = [];
  let truncated = false;
  let hasFormulas = false;
  let hasMerged = false;
  for (const name of workbook.SheetNames) {
    const sheet = workbook.Sheets[name];
    if (!sheet) continue;
    for (const addr of Object.keys(sheet)) {
      if (addr[0] === '!') continue;
      const cell = sheet[addr];
      if (cell && cell.f) hasFormulas = true;
    }
    if (Array.isArray(sheet['!merges']) && sheet['!merges'].length) hasMerged = true;
    let rangeRows = 0;
    let rangeCols = 0;
    if (sheet['!ref']) {
      const range = XLSX.utils.decode_range(sheet['!ref']);
      rangeRows = range.e.r - range.s.r + 1;
      rangeCols = range.e.c - range.s.c + 1;
    }
    const raw = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: '', blankrows: false });
    let clipped = raw.map((row) => row.slice(0, maxCols).map((cell) => (cell == null ? '' : String(cell))));
    if (clipped.length > maxRows) {
      clipped = clipped.slice(0, maxRows);
      truncated = true;
    }
    if (rangeRows > maxRows || rangeCols > maxCols) truncated = true;
    while (clipped.length && clipped[clipped.length - 1].every((c) => c === '')) clipped.pop();
    sheets.push({ name, rows: clipped, truncated: rangeRows > maxRows || rangeCols > maxCols });
  }
  return { sheets, truncated, hasFormulas, hasMerged };
}

/** 生成给模型阅读的纯文本（CSV 风格，带工作表标题） */
export async function workbookToText(absPath, { maxRows = 100, maxCols = 30 } = {}) {
  const { sheets } = await readWorkbookSheets(absPath, { maxRows, maxCols });
  const parts = [];
  for (const sheet of sheets) {
    parts.push(`【工作表：${sheet.name}】`);
    for (const row of sheet.rows) {
      parts.push(row.map((cell) => String(cell).replace(/\s+/g, ' ')).join('\t'));
    }
    parts.push('');
  }
  return parts.join('\n').trim();
}

/** 把输入值转成合适类型：纯数字字符串转 number（保留前导零/超长编号为字符串） */
function coerceCellValue(value) {
  if (value == null) return null;
  if (typeof value === 'number' || typeof value === 'boolean' || value instanceof Date) return value;
  // P2-3：CSV/外部字符串默认按文本写入，只有显式 {formula} 对象才当公式（防公式注入）
  if (value && typeof value === 'object' && !Array.isArray(value) && typeof value.formula === 'string') return { formula: value.formula.replace(/^=/, '') };
  if (typeof value === 'string') {
    if (value === '') return null;
    if (/^-?(0|[1-9]\d*)(\.\d+)?$/.test(value) && value.length <= 15) {
      const n = Number(value);
      if (Number.isFinite(n) && String(n) === value) return n;
    }
    return value;
  }
  return String(value);
}

function sheetNameSafe(name, index) {
  return String(name || `Sheet${index + 1}`).replace(/[\\/?*[\]:]/g, '_').slice(0, 31) || `Sheet${index + 1}`;
}

/** 新建 xlsx：自动列宽 + 表头加粗 + 冻结首行（真实写入 xlsx 视图设置） */
export async function createWorkbook(absPath, sheets, { charts = [] } = {}) {
  const workbook = new ExcelJS.Workbook();
  const safeSheets = Array.isArray(sheets) && sheets.length ? sheets : [{ name: 'Sheet1', rows: [] }];
  for (let index = 0; index < safeSheets.length; index += 1) {
    const sheet = safeSheets[index] || {};
    const name = sheetNameSafe(sheet.name, index);
    const rows = Array.isArray(sheet.rows) ? sheet.rows : [];
    const ws = workbook.addWorksheet(name, {
      views: [{ state: 'frozen', ySplit: 1, xSplit: 0 }],
    });
    const colWidths = [];
    rows.forEach((row, rIdx) => {
      const arr = Array.isArray(row) ? row : [];
      arr.forEach((cell, cIdx) => {
        const excelCell = ws.getCell(rIdx + 1, cIdx + 1);
        excelCell.value = coerceCellValue(cell);
        if (rIdx === 0) excelCell.font = { bold: true };
        const text = String(cell ?? '');
        const width = Math.min(60, Math.max(6, text.length * 1.8 + 2));
        colWidths[cIdx] = Math.max(colWidths[cIdx] || 0, width);
      });
    });
    colWidths.forEach((width, i) => {
      if (width) ws.getColumn(i + 1).width = width;
    });
  }
  await workbook.xlsx.writeFile(absPath);
  let chartInfo = { charts: 0 };
  if (Array.isArray(charts) && charts.length) {
    try {
      const { addChartsToWorkbook } = await import('./p0/xlsx-chart.js');
      chartInfo = await addChartsToWorkbook(absPath, charts, { sheetsData: safeSheets.map((sh, i) => ({ name: sheetNameSafe(sh?.name, i), rows: Array.isArray(sh?.rows) ? sh.rows : [] })) });
    } catch (err) {
      // 图表失败不丢数据：保留已写入的工作簿，并返回 warning 由调用方提示
      chartInfo = { charts: 0, error: String(err?.message || err).slice(0, 300) };
    }
  }
  return { sheetCount: safeSheets.length, ...chartInfo };
}

/** 更新已有 xlsx：只修改单元格的值，保留原有样式/列宽/公式/合并（调用方已对公式/合并做只读保护） */
export async function updateWorkbook(absPath, sheets) {
  const lossy = await xlsxLossyFeatures(absPath);
  if (lossy.length) throw new Error(`该工作簿包含 ${lossy.join('、')}，ExcelJS 保存会丢失这些内容，已阻止原地保存；请另存/下载后用 Excel 编辑`);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(absPath);
  const inputs = Array.isArray(sheets) ? sheets : [];
  for (let index = 0; index < inputs.length; index += 1) {
    const sheet = inputs[index] || {};
    const ws = (sheet.name && workbook.getWorksheet(sheet.name)) || workbook.worksheets[index];
    if (!ws) continue;
    const rows = Array.isArray(sheet.rows) ? sheet.rows : [];
    rows.forEach((row, rIdx) => {
      const arr = Array.isArray(row) ? row : [];
      arr.forEach((val, cIdx) => {
        const cell = ws.getCell(rIdx + 1, cIdx + 1);
        if (isFormulaValue(cell)) return; // 公式不覆盖
        const old = cell.value;
        if (typeof old === 'number') {
          const s = String(val ?? '').trim();
          if (s !== '' && /^-?\d+(\.\d+)?$/.test(s) && Number.isFinite(Number(s))) {
            cell.value = Number(s);
            return;
          }
        }
        if (old && typeof old === 'object' && old.richText) {
          cell.value = String(val ?? '');
          return;
        }
        cell.value = coerceCellValue(val);
      });
    });
  }
  await workbook.xlsx.writeFile(absPath);
  return { sheetCount: workbook.worksheets.length };
}

/** 兼容旧调用名：写入全新工作簿 */
export async function writeWorkbook(absPath, sheets) {
  return createWorkbook(absPath, sheets);
}

/** 文本文件 → 工作表数据（CSV/TSV） */
export function textToSheetRows(text, delimiter = ',') {
  return String(text ?? '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((line) => line.length > 0)
    .map((line) => line.split(delimiter));
}

export { displayValue, isFormulaValue };
