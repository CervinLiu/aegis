// Phase 3 B3-02 文档能力：docx 解析修复/结构化编辑/页眉页脚页码、xlsx 公式、PDF 操作
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import ExcelJS from 'exceljs';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { useIsolatedEnv } from './helpers.js';

const iso = useIsolatedEnv('wh-docs-');
process.on('exit', () => iso.cleanup());

test('docx 生成质量：snake_case 不误斜体、真外链、真实编号列表、表格转义', async () => {
  const { executeTool } = await import('../server/tools/index.js');
  const md = [
    '# 标题',
    '',
    '变量 snake_case_name 和 two_words 应该原样保留；**加粗里有 *斜体* 嵌套**。',
    '',
    '链接：[示例站](https://example.com/path_(1))',
    '',
    '- 第一项',
    '- 第二项',
    '',
    '1. 有序一',
    '2. 有序二',
    '',
    '| 列A | 列B |',
    '| --- | --- |',
    '| `a\\|b` | 含\\|竖线的文字 |',
  ].join('\n');
  const r = await executeTool('create_docx', { path: 'workspace/q.docx', title: '测试文档', markdown: md, header: '页眉测试', footer: '页脚测试', page_numbers: true });
  assert.equal(r.ok, true, r.result);
  const file = path.join(iso.dataDir, 'workspace', 'q.docx');
  const raw = await mammoth.extractRawText({ path: file });
  assert.match(raw.value, /snake_case_name/);
  assert.match(raw.value, /two_words/);
  assert.ok(!raw.value.includes('snakecase'), '下划线不应被吃掉');
  assert.match(raw.value, /加粗里有 斜体 嵌套|加粗里有斜体嵌套/);
  assert.match(raw.value, /示例站/);
  assert.match(raw.value, /第一项/);
  assert.match(raw.value, /有序一/);

  const zip = await JSZip.loadAsync(fs.readFileSync(file));
  const xml = await zip.file('word/document.xml').async('string');
  assert.ok(xml.includes('<w:hyperlink') || (await zip.file('word/_rels/document.xml.rels').async('string')).includes('https://example.com/path_(1)'), '应写入真实外链');
  assert.ok(xml.includes('<w:numPr'), '列表应使用 Word 真实编号（numbering）');
  assert.ok(zip.file('word/numbering.xml'), '应包含 numbering.xml');
  assert.ok(zip.file('word/header1.xml'), '应包含页眉部件');
  assert.ok(zip.file('word/footer1.xml'), '应包含页脚部件');
  const footerXml = await zip.file('word/footer1.xml').async('string');
  assert.ok(footerXml.includes('PAGE') || footerXml.includes('页'), '页脚应包含页码字段');
  const docXml = xml.replace(/<[^>]+>/g, '');
  assert.ok(docXml.includes('a|b'), '表格中代码内的转义竖线应保留为 a|b');
  assert.ok(docXml.includes('含|竖线的文字'), '表格中 \\| 应保留为普通竖线');
});

test('docx 结构化编辑：块列表、改段落、插标题段落、改表格单元格，保留媒体文件', async () => {
  const { executeTool } = await import('../server/tools/index.js');
  const md = ['# 报告标题', '', '第一段正文。', '', '## 第二节', '', '| 名称 | 数量 |', '| --- | --- |', '| 苹果 | 3 |', '| 梨 | 5 |'].join('\n');
  const gen = await executeTool('create_docx', { path: 'workspace/struct.docx', markdown: md });
  assert.equal(gen.ok, true, gen.result);
  const base = path.join(iso.dataDir, 'workspace', 'struct.docx');
  // 加入一个媒体文件，模拟含图文档
  const zip = await JSZip.loadAsync(fs.readFileSync(base));
  zip.file('word/media/image1.png', Buffer.from([1, 2, 3, 4]));
  fs.writeFileSync(base, await zip.generateAsync({ type: 'nodebuffer' }));

  const blocks = await executeTool('docx_blocks', { path: 'workspace/struct.docx' });
  assert.equal(blocks.ok, true, blocks.result);
  const headings = blocks.blocks.filter((b) => b.type === 'heading');
  assert.ok(headings.length >= 2);
  assert.match(blocks.result, /报告标题/);
  assert.ok(blocks.result.includes('表格0'));

  // 改第一段正文（找到文本为“第一段正文。”的块）
  const para = blocks.blocks.find((b) => b.type === 'paragraph' && b.text.includes('第一段正文'));
  assert.ok(para);
  const r1 = await executeTool('docx_set_paragraph', { path: 'workspace/struct.docx', index: para.index, text: '修改后的正文 & <测试>' });
  assert.equal(r1.ok, true, r1.result);
  const edited1 = r1.files[0].path;
  const raw1 = await mammoth.extractRawText({ path: path.join(iso.dataDir, edited1) });
  assert.match(raw1.value, /修改后的正文 & <测试>/);
  assert.match(raw1.value, /苹果/);

  // 插到最前的标题段落
  const r2 = await executeTool('docx_insert_paragraph', { path: edited1, afterIndex: -1, text: '新增前言标题', heading: 1 });
  assert.equal(r2.ok, true, r2.result);
  const edited2 = r2.files[0].path;
  const blocks2 = await executeTool('docx_blocks', { path: edited2 });
  assert.match(blocks2.blocks[0].text, /新增前言标题/);
  assert.equal(blocks2.blocks[0].type, 'heading');

  // 改表格单元格（第 0 个表格，0 起始：第 1 行第 1 列 "3" → "99"）
  const r3 = await executeTool('docx_table_set', { path: edited2, tableIndex: 0, row: 1, col: 1, text: '99' });
  assert.equal(r3.ok, true, r3.result);
  const edited3 = r3.files[0].path;
  const raw3 = await mammoth.extractRawText({ path: path.join(iso.dataDir, edited3) });
  assert.match(raw3.value, /苹果[\s\S]*99/);
  assert.match(raw3.value, /梨[\s\S]*5/);
  // 媒体文件保留
  const zip3 = await JSZip.loadAsync(fs.readFileSync(path.join(iso.dataDir, edited3)));
  assert.ok(zip3.file('word/media/image1.png'), '未改动的媒体文件应保留');
});

test('xlsx 公式：显式 {formula} 对象写成 Excel 公式，普通字符串不自动成公式（防注入）', async () => {
  const { executeTool } = await import('../server/tools/index.js');
  const r = await executeTool('create_xlsx', {
    path: 'workspace/calc.xlsx',
    sheets: [{ name: '汇总', rows: [['项目', '金额'], ['A', 10], ['B', 20], ['合计', { formula: 'SUM(B2:B3)' }], ['注入文本', '=HYPERLINK("http://evil")']] }],
  });
  assert.equal(r.ok, true, r.result);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(path.join(iso.dataDir, 'workspace', 'calc.xlsx'));
  const ws = wb.getWorksheet('汇总');
  const cell = ws.getCell('B4');
  assert.ok(cell.formula, `B4 应为公式，实际 value=${JSON.stringify(cell.value)}`);
  assert.match(cell.formula, /SUM\(B2:B3\)/);
  const inj = ws.getCell('B5');
  assert.equal(inj.formula, undefined, '普通字符串不得被写成公式');
  assert.equal(inj.value, '=HYPERLINK("http://evil")');
});

test('pdf_ops：合并/拆分/重排/水印', async () => {
  const { executeTool } = await import('../server/tools/index.js');
  const { pdfExtractText } = await import('../server/doc-preview.js');
  const ws = path.join(iso.dataDir, 'workspace');
  fs.mkdirSync(ws, { recursive: true });
  async function makePdf(name, labels) {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    for (const label of labels) {
      const page = doc.addPage([300, 200]);
      page.drawText(label, { x: 30, y: 100, size: 20, font });
    }
    const out = path.join(ws, name);
    fs.writeFileSync(out, await doc.save());
    return name;
  }
  const a = await makePdf('a.pdf', ['PageOne', 'PageTwo']);
  const b = await makePdf('b.pdf', ['PageThree']);

  const merged = await executeTool('pdf_ops', { action: 'merge', paths: [`workspace/${a}`, `workspace/${b}`] });
  assert.equal(merged.ok, true, merged.result);
  assert.equal(merged.files[0].path.endsWith('.pdf'), true);
  const mergedDoc = await PDFDocument.load(fs.readFileSync(path.join(iso.dataDir, merged.files[0].path)));
  assert.equal(mergedDoc.getPageCount(), 3);

  const split = await executeTool('pdf_ops', { action: 'split', path: merged.files[0].path, pages: '1,3' });
  assert.equal(split.ok, true, split.result);
  const splitDoc = await PDFDocument.load(fs.readFileSync(path.join(iso.dataDir, split.files[0].path)));
  assert.equal(splitDoc.getPageCount(), 2);

  const reordered = await executeTool('pdf_ops', { action: 'reorder', path: merged.files[0].path, order: [3, 1, 2] });
  assert.equal(reordered.ok, true, reordered.result);
  const text = await pdfExtractText(path.join(iso.dataDir, reordered.files[0].path));
  assert.ok(text.indexOf('PageThree') < text.indexOf('PageOne'), '第一页应为 PageThree');
  assert.ok(text.indexOf('PageOne') < text.indexOf('PageTwo'));

  const wm = await executeTool('pdf_ops', { action: 'watermark', path: merged.files[0].path, text: 'DRAFT' });
  assert.equal(wm.ok, true, wm.result);
  const wmText = await pdfExtractText(path.join(iso.dataDir, wm.files[0].path));
  assert.match(wmText, /DRAFT/);

  const bad = await executeTool('pdf_ops', { action: 'split', path: merged.files[0].path, pages: '9' });
  assert.equal(bad.ok, false);
  assert.match(bad.result, /超出范围/);
});
