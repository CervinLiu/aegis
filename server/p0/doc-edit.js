// 文档编辑增强：Word/Excel/PPT/文本 查找替换与批处理
import fs from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';
import XLSX from 'xlsx';
import ExcelJS from 'exceljs';
import iconv from 'iconv-lite';
import { WORKSPACE_DIR } from '../util.js';
import {
  DOCX_TEXT_PART_RE,
  PPTX_TEXT_PART_RE,
  countMatches,
  countOfficeXmlText,
  replaceOfficeXmlText,
} from '../office-text.js';
import { readTextFileAuto } from '../doc-preview.js';
import { isFormulaValue } from '../sheet.js';

function outDir() {
  const dir = path.join(WORKSPACE_DIR, 'edited');
  fs.mkdir(dir, { recursive: true }).catch(() => {});
  return dir;
}
function outFile(input, tag = 'edited') {
  const base = path.basename(input, path.extname(input));
  const ext = path.extname(input);
  return path.join(outDir(), `${base}-${tag}-${Date.now().toString(36)}${ext}`);
}
function toRel(abs) {
  return 'workspace/edited/' + path.basename(abs);
}

/** 读取文本并识别编码，返回编码名以便按原编码写回（GBK/UTF-16 不乱码） */
async function readTextWithEncoding(input) {
  const buf = await fs.readFile(input);
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return { text: buf.slice(2).toString('utf16le'), encoding: 'utf16-le' };
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    const body = Buffer.from(buf.slice(2));
    if (body.length % 2 === 1) body.write('\0', body.length - 1);
    body.swap16();
    return { text: body.toString('utf16le'), encoding: 'utf16-be' };
  }
  const utf8 = buf.toString('utf8');
  const bad = (utf8.match(/\uFFFD/g) || []).length;
  if (bad > 0 && bad / Math.max(1, utf8.length) > 0.002) {
    try {
      return { text: iconv.decode(buf, 'gbk'), encoding: 'gbk' };
    } catch {
      return { text: utf8, encoding: 'utf8' };
    }
  }
  return { text: utf8.replace(/^\uFEFF/, ''), encoding: 'utf8' };
}

function encodeWithEncoding(text, encoding) {
  if (encoding === 'utf16-le') return Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);
  if (encoding === 'utf16-be') return Buffer.concat([Buffer.from([0xfe, 0xff]), iconv.encode(text, 'utf16-be')]);
  if (encoding === 'gbk') return iconv.encode(text, 'gbk');
  return Buffer.from(text, 'utf8');
}

/** Word 文档查找替换（只改文本节点；支持跨 run 文本；替换值做 XML 转义） */
export async function findReplaceDocx(input, { find, replace = '', output } = {}) {
  if (!find) throw new Error('缺少 find');
  const buf = await fs.readFile(input);
  const zip = await JSZip.loadAsync(buf);
  let total = 0;
  const names = Object.keys(zip.files).filter((n) => DOCX_TEXT_PART_RE.test(n));
  for (const name of names) {
    const file = zip.file(name);
    if (!file) continue;
    const xml = await file.async('string');
    const res = replaceOfficeXmlText(xml, 'docx', String(find), String(replace));
    if (res.count) {
      zip.file(name, res.xml);
      total += res.count;
    }
  }
  if (!total) return { ok: true, path: null, abs: null, replacements: 0 };
  const out = output || outFile(input, 'docx-replaced');
  await fs.mkdir(path.dirname(out), { recursive: true });
  await fs.writeFile(out, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
  return { ok: true, path: toRel(out), abs: out, replacements: total };
}

/** PPT 查找替换（ppt/slides 与 notesSlides 的 a:t 文本节点） */
export async function findReplacePptx(input, { find, replace = '', output } = {}) {
  if (!find) throw new Error('缺少 find');
  const buf = await fs.readFile(input);
  const zip = await JSZip.loadAsync(buf);
  let total = 0;
  const names = Object.keys(zip.files).filter((n) => PPTX_TEXT_PART_RE.test(n));
  for (const name of names) {
    const file = zip.file(name);
    if (!file) continue;
    const xml = await file.async('string');
    const res = replaceOfficeXmlText(xml, 'pptx', String(find), String(replace));
    if (res.count) {
      zip.file(name, res.xml);
      total += res.count;
    }
  }
  if (!total) return { ok: true, path: null, abs: null, replacements: 0 };
  const out = output || outFile(input, 'pptx-replaced');
  await fs.mkdir(path.dirname(out), { recursive: true });
  await fs.writeFile(out, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
  return { ok: true, path: toRel(out), abs: out, replacements: total };
}

function cellTextOf(cell) {
  const v = cell.value;
  if (v == null) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'object') {
    if (Array.isArray(v.richText)) return v.richText.map((t) => t.text || '').join('');
    if (v.richText) return v.richText.map((t) => t.text || '').join('');
    if (typeof v.text === 'string') return v.text;
  }
  return null; // 数字/日期/公式等不参与文本替换
}

/** 遍历 xlsx 中所有可替换文本单元格 */
function forEachStringCell(workbook, visitor) {
  for (const ws of workbook.worksheets) {
    ws.eachRow({ includeEmpty: false }, (row) => {
      row.eachCell({ includeEmpty: false }, (cell) => {
        if (isFormulaValue(cell)) return;
        const text = cellTextOf(cell);
        if (text === null) return;
        visitor(cell, text, ws);
      });
    });
  }
}

/** Excel 查找替换（exceljs 保样式/公式/合并；只替换文本单元格，不覆盖公式） */
export async function findReplaceXlsx(input, { find, replace = '', output } = {}) {
  if (!find) throw new Error('缺少 find');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(input);
  let total = 0;
  forEachStringCell(wb, (cell, text) => {
    const count = countMatches(text, String(find));
    if (!count) return;
    total += count;
    cell.value = text.split(String(find)).join(String(replace));
  });
  if (!total) return { ok: true, path: null, abs: null, replacements: 0 };
  const out = output || outFile(input, 'xlsx-replaced');
  await fs.mkdir(path.dirname(out), { recursive: true });
  await wb.xlsx.writeFile(out);
  return { ok: true, path: toRel(out), abs: out, replacements: total };
}

/** 纯文本/代码/Markdown 查找替换（自动识别编码，按原编码写回） */
export async function findReplaceText(input, { find, replace = '', output, all = true } = {}) {
  if (!find) throw new Error('缺少 find');
  const { text, encoding } = await readTextWithEncoding(input);
  const count = countMatches(text, String(find));
  if (!count) return { ok: true, path: null, abs: null, replacements: 0 };
  const next = all ? text.split(String(find)).join(String(replace)) : text.replace(String(find), String(replace));
  const out = output || outFile(input, 'text-replaced');
  await fs.mkdir(path.dirname(out), { recursive: true });
  await fs.writeFile(out, encodeWithEncoding(next, encoding));
  return { ok: true, path: toRel(out), abs: out, replacements: all ? count : 1, encoding };
}

/** 按扩展名分派查找替换 */
export async function findReplaceFile(input, options = {}) {
  const ext = path.extname(input).toLowerCase();
  if (ext === '.docx') return findReplaceDocx(input, options);
  if (ext === '.pptx') return findReplacePptx(input, options);
  if (ext === '.xlsx') return findReplaceXlsx(input, options);
  if (['.txt', '.md', '.markdown', '.csv', '.json', '.html', '.htm', '.js', '.mjs', '.ts', '.py', '.css', '.xml', '.yml', '.yaml', '.log'].includes(ext)) return findReplaceText(input, options);
  throw new Error(`暂不支持 ${ext || '该'} 格式的查找替换（支持 docx/xlsx/pptx/txt/md/csv/json/html/js/ts/py/css 等）`);
}

/** 批量查找替换（每个文件输出副本，不覆盖原文件） */
export async function batchFindReplace(inputs, { find, replace = '', tag = 'batch' } = {}) {
  const files = Array.isArray(inputs) ? inputs : [];
  const outputs = [];
  const errors = [];
  let total = 0;
  for (const input of files) {
    try {
      const r = await findReplaceFile(input, { find, replace });
      total += r.replacements;
      if (r.path) outputs.push({ input, output: r.path, replacements: r.replacements });
    } catch (err) {
      errors.push({ input, error: err.message });
    }
  }
  return { ok: errors.length === 0, files: outputs.map((o) => o.output), outputs, errors, totalReplacements: total, tag };
}

/** 只统计出现次数，不写文件（只统计文本节点，不统计标签/属性） */
export async function countInFile(input, { find } = {}) {
  const ext = path.extname(input).toLowerCase();
  if (!find) return { count: 0 };
  if (ext === '.docx' || ext === '.pptx') {
    const buf = await fs.readFile(input);
    const zip = await JSZip.loadAsync(buf);
    const kind = ext === '.docx' ? 'docx' : 'pptx';
    const re = kind === 'docx' ? DOCX_TEXT_PART_RE : PPTX_TEXT_PART_RE;
    let count = 0;
    for (const name of Object.keys(zip.files)) {
      if (!re.test(name)) continue;
      const file = zip.file(name);
      if (!file) continue;
      count += countOfficeXmlText(await file.async('string'), kind, String(find));
    }
    return { count };
  }
  if (ext === '.xlsx') {
    try {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.readFile(input);
      let count = 0;
      forEachStringCell(wb, (cell, text) => {
        count += countMatches(text, String(find));
      });
      return { count };
    } catch {
      const wb = XLSX.read(await fs.readFile(input), { type: 'buffer' });
      let text = '';
      for (const name of wb.SheetNames) {
        for (const addr of Object.keys(wb.Sheets[name])) {
          const cell = wb.Sheets[name][addr];
          if (cell && cell.t === 's') text += String(cell.v) + '\n';
        }
      }
      return { count: countMatches(text, String(find)) };
    }
  }
  let text;
  try {
    text = await readTextFileAuto(input);
  } catch {
    text = await fs.readFile(input, 'utf8');
  }
  return { count: countMatches(text, String(find)) };
}
