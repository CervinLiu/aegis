// Excel 结构化编辑（v0.9.4）：按操作数组修改 xlsx（单元格/公式/样式/追加行/列宽/冻结/筛选/合并/工作表），默认另存到 workspace/edited/
import fs from 'node:fs/promises';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { resolveDataPath, toRelPath, WORKSPACE_DIR } from '../util.js';

function getSheet(wb, name) {
  if (!name) return wb.worksheets[0];
  const ws = wb.getWorksheet(name);
  if (!ws) throw new Error(`工作表不存在：${name}`);
  return ws;
}

function cellStyle(style = {}) {
  const out = {};
  if (style.bold !== undefined) out.bold = Boolean(style.bold);
  if (style.italic !== undefined) out.italic = Boolean(style.italic);
  if (style.fontSize) out.size = Number(style.fontSize);
  if (style.color) out.color = { argb: String(style.color).replace(/^#/, 'FF') };
  if (style.fill) out.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: String(style.fill).replace(/^#/, 'FF') } };
  if (style.numberFormat) out.numFmt = String(style.numberFormat);
  if (style.align) out.alignment = { horizontal: style.align, vertical: 'middle', wrapText: true };
  return out;
}

function parseValue(v) {
  if (v === undefined || v === null) return null;
  if (typeof v === 'object' && !Array.isArray(v)) {
    if (v.formula) return { formula: String(v.formula).replace(/^=/, '') };
    if (v.richText) return v;
  }
  return v;
}

/**
 * @param {string} absPath 输入 xlsx 绝对路径
 * @param {{operations?: Array, output?: string}} options
 * @returns {Promise<{ok:boolean, abs:string, path:string, applied:number, sheets:string[], details:string[]}>}
 */
export async function editXlsxFile(absPath, { operations = [], output = '' } = {}) {
  if (!Array.isArray(operations) || !operations.length) throw new Error('operations 不能为空');
  if (operations.length > 200) throw new Error('operations 过多（最多 200）');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(absPath);
  const details = [];
  for (let i = 0; i < operations.length; i += 1) {
    const op = operations[i] || {};
    const kind = String(op.op || '').trim();
    try {
      if (kind === 'set_cell') {
        const ws = getSheet(wb, op.sheet);
        if (!op.cell) throw new Error('set_cell 需要 cell');
        const cell = ws.getCell(String(op.cell));
        if (op.formula) cell.value = { formula: String(op.formula).replace(/^=/, '') };
        else if ('value' in op) cell.value = parseValue(op.value);
        if (op.style) cell.style = { ...(cell.style || {}), ...cellStyle(op.style) };
        details.push(`set_cell ${ws.name}!${op.cell}`);
      } else if (kind === 'append_rows') {
        const ws = getSheet(wb, op.sheet);
        for (const row of Array.isArray(op.rows) ? op.rows : []) {
          const added = ws.addRow(Array.isArray(row) ? row.map(parseValue) : [parseValue(row)]);
          if (op.style) added.eachCell({ includeEmpty: true }, (cell) => { cell.style = { ...(cell.style || {}), ...cellStyle(op.style) }; });
        }
        details.push(`append_rows ${ws.name} +${(op.rows || []).length}`);
      } else if (kind === 'column_widths') {
        const ws = getSheet(wb, op.sheet);
        const widths = op.widths || {};
        for (const [col, w] of Object.entries(widths)) ws.getColumn(col).width = Math.max(1, Math.min(100, Number(w) || 10));
        if (op.autoFit) {
          // 简单自适应：按该列最长内容估算（上限 60）
          ws.columns.forEach((column) => {
            let max = 10;
            column.eachCell?.({ includeEmpty: false }, (cell) => {
              const len = String(cell.value && typeof cell.value === 'object' ? cell.value.formula || cell.value.text || '' : cell.value ?? '').length;
              max = Math.max(max, Math.min(60, len + 2));
            });
            if (max > 10) column.width = max;
          });
        }
        details.push(`column_widths ${ws.name}`);
      } else if (kind === 'freeze') {
        const ws = getSheet(wb, op.sheet);
        ws.views = [{ state: 'frozen', ySplit: Math.max(0, Number(op.rows) || 0), xSplit: Math.max(0, Number(op.columns) || 0) }];
        details.push(`freeze ${ws.name} rows=${op.rows || 0} cols=${op.columns || 0}`);
      } else if (kind === 'auto_filter') {
        const ws = getSheet(wb, op.sheet);
        if (op.range) ws.autoFilter = String(op.range);
        else ws.autoFilter = 'A1:' + (ws.getRow(1).getCell(Math.max(1, ws.columnCount)).address || 'A1');
        details.push(`auto_filter ${ws.name} ${ws.autoFilter}`);
      } else if (kind === 'merge') {
        const ws = getSheet(wb, op.sheet);
        if (!op.range) throw new Error('merge 需要 range（如 A1:B2）');
        ws.mergeCells(String(op.range));
        details.push(`merge ${ws.name}!${op.range}`);
      } else if (kind === 'style_range') {
        const ws = getSheet(wb, op.sheet);
        if (!op.range) throw new Error('style_range 需要 range');
        const [from, to = from] = String(op.range).split(':');
        const c1 = ws.getCell(from);
        const c2 = ws.getCell(to);
        for (let r = c1.row; r <= c2.row; r += 1) {
          for (let c = c1.col; c <= c2.col; c += 1) {
            const cell = ws.getCell(r, c);
            cell.style = { ...(cell.style || {}), ...cellStyle(op.style || {}) };
          }
        }
        details.push(`style_range ${ws.name}!${op.range}`);
      } else if (kind === 'add_sheet') {
        const name = String(op.name || '').trim();
        if (!name) throw new Error('add_sheet 需要 name');
        if (wb.getWorksheet(name)) throw new Error(`工作表已存在：${name}`);
        const ws = wb.addWorksheet(name);
        if (op.header && Array.isArray(op.header)) ws.addRow(op.header);
        details.push(`add_sheet ${name}`);
      } else if (kind === 'rename_sheet') {
        const ws = getSheet(wb, op.from);
        const to = String(op.to || '').trim();
        if (!to) throw new Error('rename_sheet 需要 to');
        if (wb.getWorksheet(to)) throw new Error(`目标工作表已存在：${to}`);
        const old = ws.name;
        ws.name = to;
        details.push(`rename_sheet ${old} → ${to}`);
      } else if (kind === 'remove_sheet') {
        const ws = getSheet(wb, op.name);
        if (wb.worksheets.length <= 1) throw new Error('不能删除最后一个工作表');
        const name = ws.name;
        wb.removeWorksheet(ws.id);
        details.push(`remove_sheet ${name}`);
      } else if (kind === 'delete_rows') {
        const ws = getSheet(wb, op.sheet);
        const start = Math.max(1, Number(op.start) || 1);
        const count = Math.max(1, Number(op.count) || 1);
        ws.spliceRows(start, count);
        details.push(`delete_rows ${ws.name} ${start}+${count}`);
      } else {
        throw new Error(`未知操作：${kind}`);
      }
    } catch (err) {
      throw new Error(`第 ${i + 1} 个操作失败（${kind}）：${err.message}`);
    }
  }
  let target;
  if (output) {
    target = resolveDataPath(String(output), { allowedRoots: ['workspace'] });
    if (path.extname(target).toLowerCase() !== '.xlsx') target += '.xlsx';
  } else {
    const base = path.basename(absPath);
    target = path.join(WORKSPACE_DIR, 'edited', base);
    await fs.mkdir(path.dirname(target), { recursive: true });
    // 避免同名覆盖：加时间戳
    try { await fs.access(target); target = path.join(path.dirname(target), `${path.basename(base, '.xlsx')}-${Date.now().toString(36)}.xlsx`); } catch { /* free */ }
  }
  await fs.mkdir(path.dirname(target), { recursive: true });
  await wb.xlsx.writeFile(target);
  return { ok: true, abs: target, path: toRelPath(target), applied: operations.length, sheets: wb.worksheets.map((w) => w.name), details };
}
