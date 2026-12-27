// Word 结构化编辑：解析顶级段落/表格块，定点改 XML（保留图片/样式/其他未改动部分）
import fs from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';
import { WORKSPACE_DIR } from '../util.js';
import { decodeXmlText, encodeXmlText } from '../office-text.js';

function escAttr(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

/** 扫描指定 XML 片段中的顶级 w:p / w:tbl 块（含位置） */
export function findTopBlocks(bodyXml) {
  const blocks = [];
  const tagRe = /<(\/?)w:(p|tbl)\b([^>]*?)(\/?)>/g;
  let depth = 0;
  let start = -1;
  let type = '';
  let openCount = 0;
  let m;
  while ((m = tagRe.exec(bodyXml)) !== null) {
    const closing = m[1] === '/';
    const name = m[2];
    const selfClosing = m[4] === '/';
    if (!type) {
      if (!closing && depth === 0) {
        type = name;
        start = m.index;
        openCount = 1;
        if (selfClosing) {
          blocks.push({ type: name, start, end: tagRe.lastIndex });
          type = '';
        }
      }
    } else if (name === type) {
      if (closing) openCount -= 1;
      else if (!selfClosing) openCount += 1;
      if (openCount === 0) {
        blocks.push({ type, start, end: tagRe.lastIndex });
        type = '';
      }
    }
    depth += 0;
  }
  return blocks;
}

function extractText(xml) {
  const parts = [];
  const re = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g;
  let m;
  while ((m = re.exec(xml)) !== null) parts.push(decodeXmlText(m[1]));
  return parts.join('');
}

function paragraphStyle(pXml) {
  const m = pXml.match(/<w:pStyle\s+w:val="([^"]+)"/);
  return m ? m[1] : '';
}

function parseTables(tblXml) {
  const rows = [];
  const trRe = /<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g;
  let tr;
  while ((tr = trRe.exec(tblXml)) !== null) {
    const cells = [];
    const tcRe = /<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g;
    let tc;
    while ((tc = tcRe.exec(tr[1])) !== null) cells.push(extractText(tc[1]).trim());
    rows.push(cells);
  }
  return rows;
}

/** 列出文档块（段落/标题/表格），返回块索引与文本 */
export async function readDocxBlocks(absPath) {
  const zip = await JSZip.loadAsync(await fs.readFile(absPath));
  const docFile = zip.file('word/document.xml');
  if (!docFile) throw new Error('不是有效的 docx 文件（缺少 word/document.xml）');
  const xml = await docFile.async('string');
  const bodyStart = xml.indexOf('<w:body>');
  const bodyEnd = xml.lastIndexOf('</w:body>');
  if (bodyStart < 0 || bodyEnd < 0) throw new Error('无法定位文档正文（w:body）');
  const bodyInner = xml.slice(bodyStart + 8, bodyEnd);
  const top = findTopBlocks(bodyInner);
  const blocks = [];
  let tableIndex = 0;
  top.forEach((b, index) => {
    const xmlBlock = bodyInner.slice(b.start, b.end);
    if (b.type === 'p') {
      const style = paragraphStyle(xmlBlock);
      const headingMatch = style.match(/^(?:Heading|标题)\s*(\d)/i);
      blocks.push({ index, type: headingMatch ? 'heading' : 'paragraph', style, level: headingMatch ? Number(headingMatch[1]) : 0, text: extractText(xmlBlock) });
    } else {
      blocks.push({ index, type: 'table', tableIndex, rows: parseTables(xmlBlock) });
      tableIndex += 1;
    }
  });
  return { blocks, top, bodyInner, xml, zip, bodyStart, bodyEnd };
}

/** 把段落/单元格里的文本改成 text（保留样式与第一个 run 的格式；清空其余文本节点） */
function setBlockText(blockXml, text) {
  const encoded = encodeXmlText(String(text ?? ''));
  const tRe = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:t\s*\/>/g;
  const matches = [];
  let m;
  while ((m = tRe.exec(blockXml)) !== null) matches.push({ start: m.index, end: tRe.lastIndex, full: m[0] });
  if (!matches.length) {
    if (/<w:p\b[^>]*\/\s*>$/.test(blockXml.trim())) {
      return blockXml.replace(/<w:p\b([^>]*?)\/\s*>/, `<w:p$1><w:r><w:t xml:space="preserve">${encoded}</w:t></w:r></w:p>`);
    }
    return blockXml.replace(/<\/w:p>\s*$/, `<w:r><w:t xml:space="preserve">${encoded}</w:t></w:r></w:p>`);
  }
  let out = blockXml;
  for (let i = matches.length - 1; i >= 0; i -= 1) {
    const mm = matches[i];
    if (i === 0) {
      const openTag = /^<w:t\b[^>]*?>/.exec(mm.full)?.[0];
      let attrs = '';
      if (openTag) attrs = openTag.slice(4, -1).replace(/\/$/, '');
      if (/^\s|\s$/.test(String(text ?? '')) && !/xml:space\s*=/.test(attrs)) attrs += ' xml:space="preserve"';
      const rebuilt = `<w:t${attrs}>${encoded}</w:t>`;
      out = out.slice(0, mm.start) + rebuilt + out.slice(mm.end);
    } else {
      out = out.slice(0, mm.start) + '<w:t></w:t>' + out.slice(mm.end);
    }
  }
  return out;
}

export async function writeEdited(absPath, xml, zip, tag = 'edited') {
  const dir = path.join(WORKSPACE_DIR, 'edited');
  await fs.mkdir(dir, { recursive: true });
  const base = path.basename(absPath, path.extname(absPath));
  const out = path.join(dir, `${base}-${tag}-${Date.now().toString(36)}.docx`);
  zip.file('word/document.xml', xml);
  await fs.writeFile(out, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
  return { abs: out, rel: 'workspace/edited/' + path.basename(out) };
}

function assertParagraph(parsed, index) {
  const block = parsed.top[index];
  if (!block) throw new Error(`段落索引 ${index} 超出范围（共 ${parsed.top.length} 块）`);
  if (block.type !== 'p') throw new Error(`第 ${index} 块是表格不是段落，请用 docx_table_set`);
  return block;
}

/** 替换第 index 个块（段落）的文本 */
export async function setDocxParagraph(absPath, index, text) {
  const parsed = await readDocxBlocks(absPath);
  const block = assertParagraph(parsed, Number(index));
  const oldXml = parsed.bodyInner.slice(block.start, block.end);
  const newXml = setBlockText(oldXml, text);
  const newBody = parsed.bodyInner.slice(0, block.start) + newXml + parsed.bodyInner.slice(block.end);
  const xml = parsed.xml.slice(0, parsed.bodyStart + 8) + newBody + parsed.xml.slice(parsed.bodyEnd);
  const out = await writeEdited(absPath, xml, parsed.zip, 'par-edited');
  return { ok: true, path: out.rel, abs: out.abs };
}

/** 在段落 afterIndex 之后插入新段落（afterIndex=-1 表示插到最前面） */
export async function insertDocxParagraph(absPath, afterIndex, text, { style = '', heading = 0 } = {}) {
  const parsed = await readDocxBlocks(absPath);
  const idx = Number(afterIndex);
  if (idx < -1 || idx >= parsed.top.length) throw new Error(`插入位置 ${afterIndex} 超出范围`);
  const pos = idx === -1 ? 0 : parsed.top[idx].end;
  let styleXml = '';
  const useStyle = heading ? `Heading${Number(heading)}` : style;
  if (useStyle) styleXml = `<w:pPr><w:pStyle w:val="${escAttr(useStyle)}"/></w:pPr>`;
  const newPara = `<w:p>${styleXml}<w:r><w:t xml:space="preserve">${encodeXmlText(String(text ?? ''))}</w:t></w:r></w:p>`;
  const newBody = parsed.bodyInner.slice(0, pos) + newPara + parsed.bodyInner.slice(pos);
  const xml = parsed.xml.slice(0, parsed.bodyStart + 8) + newBody + parsed.xml.slice(parsed.bodyEnd);
  const out = await writeEdited(absPath, xml, parsed.zip, 'inserted');
  return { ok: true, path: out.rel, abs: out.abs };
}

/** 更新表格单元格文本（tableIndex/row/col 均从 0 开始） */
export async function setDocxTableCell(absPath, tableIndex, row, col, text) {
  const parsed = await readDocxBlocks(absPath);
  const ti = Number(tableIndex);
  const ri = Number(row);
  const ci = Number(col);
  const tables = parsed.top.filter((b) => b.type === 'tbl');
  const tbl = tables[ti];
  if (!tbl) throw new Error(`表格索引 ${tableIndex} 超出范围（共 ${tables.length} 个表格）`);
  const tblXml = parsed.bodyInner.slice(tbl.start, tbl.end);
  const trRe = /<w:tr\b[^>]*>[\s\S]*?<\/w:tr>/g;
  const trs = [];
  let m;
  while ((m = trRe.exec(tblXml)) !== null) trs.push({ start: m.index, end: trRe.lastIndex, xml: m[0] });
  const tr = trs[ri];
  if (!tr) throw new Error(`行索引 ${row} 超出范围（表格共 ${trs.length} 行）`);
  const tcRe = /<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g;
  const tcs = [];
  const rowXml = tr.xml;
  while ((m = tcRe.exec(rowXml)) !== null) tcs.push({ start: m.index, end: tcRe.lastIndex, xml: m[0] });
  const tc = tcs[ci];
  if (!tc) throw new Error(`列索引 ${col} 超出范围（该行共 ${tcs.length} 列）`);
  // 在单元格内找到第一个 w:p 改文本；若没有段落则插入一个
  const pMatch = tc.xml.match(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/);
  const newTc = pMatch ? tc.xml.replace(pMatch[0], setBlockText(pMatch[0], text)) : tc.xml.replace(/<\/w:tc>\s*$/, `<w:p><w:r><w:t xml:space="preserve">${encodeXmlText(String(text ?? ''))}</w:t></w:r></w:p></w:tc>`);
  const newRow = rowXml.slice(0, tc.start) + newTc + rowXml.slice(tc.end);
  const newTbl = tblXml.slice(0, tr.start) + newRow + tblXml.slice(tr.end);
  const newBody = parsed.bodyInner.slice(0, tbl.start) + newTbl + parsed.bodyInner.slice(tbl.end);
  const xml = parsed.xml.slice(0, parsed.bodyStart + 8) + newBody + parsed.xml.slice(parsed.bodyEnd);
  const out = await writeEdited(absPath, xml, parsed.zip, 'cell-edited');
  return { ok: true, path: out.rel, abs: out.abs };
}
