// B1-07/B1-08/B1-09 文档：XML 安全替换（跨 run / 转义 / 计数）、PPT 替换、docx 保真、死分支
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import { useIsolatedEnv } from './helpers.js';

// 同一测试文件共享一个隔离数据目录（服务端模块在首次 import 时读取 WH_DATA_DIR）
const iso = useIsolatedEnv('wh-office-shared-');
process.on('exit', () => iso.cleanup());

function escapeXml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

test('docx 查找替换：跨 run 匹配、XML 转义、计数只统计文本节点、产物可读回', async (t) => {
  const { executeTool } = await import('../server/tools/index.js');
  const { findReplaceDocx, countInFile } = await import('../server/p0/doc-edit.js');

  const gen = await executeTool('create_docx', {
    path: 'workspace/base.docx',
    markdown: '# 标题\n\n公司名 A 与 Company A 以及 R&D 部门。\n\n- 列表项一\n',
  });
  assert.equal(gen.ok, true, gen.result);
  const basePath = path.join(iso.dataDir, 'workspace', 'base.docx');

  // 把 "公司名 A 与 Company A 以及 R&D 部门。" 拆到两个 run（模拟 Word 的跨 run 文本）
  const zip = await JSZip.loadAsync(fs.readFileSync(basePath));
  let xml = await zip.file('word/document.xml').async('string');
  const oldText = `公司名 A 与 Company A 以及 R&amp;D 部门。`;
  const needle = `<w:t xml:space="preserve">${oldText}</w:t>`;
  assert.ok(xml.includes(needle), '生成文档中应能找到待拆分的文本节点');
  xml = xml.replace(
    needle,
    `<w:t xml:space="preserve">公司名 </w:t></w:r><w:r><w:t xml:space="preserve">A 与 Company A 以及 R&amp;D 部门。</w:t>`,
  );
  zip.file('word/document.xml', xml);
  const crossPath = path.join(iso.dataDir, 'workspace', 'cross.docx');
  fs.writeFileSync(crossPath, await zip.generateAsync({ type: 'nodebuffer' }));

  // 计数：跨 run 命中 1 次；标签名不计入
  assert.equal((await countInFile(crossPath, { find: '公司名 A' })).count, 1);
  assert.equal((await countInFile(crossPath, { find: 'w:t' })).count, 0);

  // 跨 run 替换，替换值含 & < >，需 XML 转义
  const r = await findReplaceDocx(crossPath, { find: '公司名 A', replace: '集团 B & <C>' });
  assert.equal(r.ok, true);
  assert.equal(r.replacements, 1);
  assert.ok(r.abs);
  const outZip = await JSZip.loadAsync(fs.readFileSync(r.abs));
  const outXml = await outZip.file('word/document.xml').async('string');
  assert.ok(outXml.includes('集团 B &amp; &lt;C&gt;'), '替换值必须被 XML 转义');
  assert.ok(!outXml.includes('公司名 A'));
  assert.ok(!/[^<]&(?!amp;|lt;|gt;|quot;|apos;)/.test(outXml.replace(/<\?xml[^>]*\?>/, '')), '不应产生未转义的裸 &');
  const raw = await mammoth.extractRawText({ path: r.abs });
  assert.match(raw.value, /集团 B & <C>/);
  assert.match(raw.value, /列表项一/);

  // 查找值本身含 &（文档里是 &amp;）
  const r2 = await findReplaceDocx(crossPath, { find: 'R&D', replace: '研发&测试' });
  assert.equal(r2.replacements, 1);
  const raw2 = await mammoth.extractRawText({ path: r2.abs });
  assert.match(raw2.value, /研发&测试/);
  const out2 = await (await JSZip.loadAsync(fs.readFileSync(r2.abs))).file('word/document.xml').async('string');
  assert.ok(out2.includes('研发&amp;测试'));
});

test('pptx 查找替换：文本节点替换、XML 转义、不破坏文件', async (t) => {
  const { executeTool } = await import('../server/tools/index.js');
  const { findReplacePptx, countInFile } = await import('../server/p0/doc-edit.js');
  const gen = await executeTool('create_pptx', {
    path: 'workspace/base.pptx',
    slides: [{ title: '第一页', bullets: ['要点一', '要点二'] }],
  });
  assert.equal(gen.ok, true, gen.result);
  const base = path.join(iso.dataDir, 'workspace', 'base.pptx');
  assert.equal((await countInFile(base, { find: '要点一' })).count, 1);
  const r = await findReplacePptx(base, { find: '要点一', replace: '新要点 <x> & y' });
  assert.equal(r.ok, true);
  assert.ok(r.replacements >= 1);
  const zip = await JSZip.loadAsync(fs.readFileSync(r.abs));
  const slide = await zip.file('ppt/slides/slide1.xml').async('string');
  assert.ok(slide.includes('新要点 &lt;x&gt; &amp; y'));
  // 读回文本
  const { extractPptxText } = await import('../server/pptx.js');
  const text = await extractPptxText(r.abs);
  assert.match(text, /新要点 <x> & y/);
});

test('docx 保存保真：含页眉/复杂元素的文档设为只读并拒绝重建保存', async (t) => {
  const { executeTool } = await import('../server/tools/index.js');
  const { previewFile, saveEditedFile } = await import('../server/doc-preview.js');
  const gen = await executeTool('create_docx', { path: 'workspace/simple.docx', markdown: '# 标题\n\n正文段落。' });
  assert.equal(gen.ok, true, gen.result);
  const simple = path.join(iso.dataDir, 'workspace', 'simple.docx');

  // 纯文本文档可预览可编辑
  const p1 = await previewFile(simple);
  assert.equal(p1.kind, 'html');
  assert.equal(p1.editable, true);

  // 加入页眉后 → 只读 + note
  const zip = await JSZip.loadAsync(fs.readFileSync(simple));
  zip.file('word/header1.xml', '<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>页眉</w:t></w:r></w:p></w:hdr>');
  const lossyPath = path.join(iso.dataDir, 'workspace', 'lossy.docx');
  fs.writeFileSync(lossyPath, await zip.generateAsync({ type: 'nodebuffer' }));
  const p2 = await previewFile(lossyPath);
  assert.equal(p2.editable, false);
  assert.equal(p2.editKind, null);
  assert.match(p2.note, /页眉页脚|复杂元素/);

  await assert.rejects(
    () => saveEditedFile(lossyPath, 'html', { html: '<p>覆盖</p>' }),
    (err) => err && err.status === 409 && /页眉页脚|复杂元素|在线编辑/.test(err.message),
  );
  // 原文件未被覆盖（仍是有效 docx）
  const before = await mammoth.extractRawText({ path: lossyPath });
  assert.match(before.value, /正文段落/);
});

test('死分支：.pptx 预览不再落到"暂不支持"，纯文本 docx 富文本保存仍可用', async (t) => {
  const { executeTool } = await import('../server/tools/index.js');
  const { previewFile, saveEditedFile, extractDocumentText } = await import('../server/doc-preview.js');

  const gen = await executeTool('create_pptx', { path: 'workspace/b.pptx', slides: [{ title: '标题', bullets: ['内容A'] }] });
  assert.equal(gen.ok, true, gen.result);
  const pptxPath = path.join(iso.dataDir, 'workspace', 'b.pptx');
  const p = await previewFile(pptxPath);
  assert.notEqual(p.kind, 'unsupported', 'pptx 预览不应是 unsupported');
  assert.ok(['pdf', 'html'].includes(p.kind), `pptx 预览类型：${p.kind}`);
  const text = await extractDocumentText(pptxPath);
  assert.match(text, /内容A/);

  // 纯文本 docx 保存成功
  const gen2 = await executeTool('create_docx', { path: 'workspace/s.docx', markdown: '# 标题\n\n原内容' });
  assert.equal(gen2.ok, true, gen2.result);
  const sPath = path.join(iso.dataDir, 'workspace', 's.docx');
  await saveEditedFile(sPath, 'html', { html: '<h1>标题</h1><p>新内容</p>' });
  const raw = await mammoth.extractRawText({ path: sPath });
  assert.match(raw.value, /新内容/);

  // 旧版 .doc 不可在线保存（不会被误写成 docx 字节）
  const docPath = path.join(iso.dataDir, 'workspace', 'legacy.doc');
  fs.writeFileSync(docPath, Buffer.from('fake-doc-bytes'));
  await assert.rejects(() => saveEditedFile(docPath, 'html', { html: '<p>x</p>' }), (err) => err && err.status === 400);
  // .doc 读取走 Office 分支（Linux 无 Office 时应报 Office/转换错误，而不是 mammoth 解析错误）
  await assert.rejects(
    () => extractDocumentText(docPath),
    (err) => err && /Office|转换|docx|powershell|不支持|失败/i.test(err.message),
  );
});

test('GBK 文本查找替换：按原编码读取与写回，不乱码', async (t) => {
  const iso = useIsolatedEnv('wh-gbk-');
  t.after(() => iso.cleanup());
  const iconv = (await import('iconv-lite')).default;
  const { findReplaceText } = await import('../server/p0/doc-edit.js');
  const ws = path.join(iso.dataDir, 'workspace');
  fs.mkdirSync(ws, { recursive: true });
  const input = path.join(ws, 'gbk.txt');
  const original = '公司名 A 年度报告：这是 GBK 编码的旧文件。';
  fs.writeFileSync(input, iconv.encode(original, 'gbk'));
  const r = await findReplaceText(input, { find: '公司名 A', replace: '集团 B' });
  assert.equal(r.ok, true);
  assert.equal(r.replacements, 1);
  const buf = fs.readFileSync(r.abs);
  const text = iconv.decode(buf, 'gbk');
  assert.match(text, /集团 B 年度报告/);
  assert.ok(!text.includes('\uFFFD'), '不应有乱码替换符');
});
