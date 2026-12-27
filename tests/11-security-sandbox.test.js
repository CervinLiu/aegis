// B1-02/B1-06 路径沙箱、敏感文件、uploads 只读、XSS 头、代码工程越界、SSRF 直接 URL 校验
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { startTestServer, apiFetch, useIsolatedEnv } from './helpers.js';

test('敏感文件/穿越路径/上传目录保护（HTTP 接口）', async (t) => {
  const s = await startTestServer();
  t.after(() => s.stop());

  for (const p of [
    '/api/files/raw?path=config.json',
    '/api/files/raw?path=workspace/../config.json',
    '/api/files/raw?path=conversations/x.json',
    '/api/files/raw?path=runtime.json',
    '/api/files/download?path=config.json',
    '/api/files/preview?path=config.json',
    '/api/files/raw?path=workspace/%2e%2e/config.json',
    '/api/files/raw?path=/etc/passwd',
  ]) {
    const r = await apiFetch(s, p);
    assert.ok([400, 403, 404].includes(r.status), `${p} 应被拒绝，实际 ${r.status}`);
    assert.notEqual(r.status, 200, `${p} 不应返回 200`);
  }

  // 上传目录只读：保存时另存到 workspace，原文件不变
  const uploads = path.join(s.iso.dataDir, 'uploads');
  fs.mkdirSync(uploads, { recursive: true });
  const src = path.join(uploads, 'note.txt');
  fs.writeFileSync(src, '原始内容', 'utf8');
  const saved = await apiFetch(s, '/api/files/save', {
    method: 'POST',
    body: JSON.stringify({ path: 'uploads/note.txt', editKind: 'text', text: '修改后的内容' }),
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.data.copied, true);
  assert.match(saved.data.path, /^workspace\/note-编辑版\.txt$/);
  assert.equal(fs.readFileSync(src, 'utf8'), '原始内容');
  assert.equal(fs.readFileSync(path.join(s.iso.dataDir, saved.data.path), 'utf8'), '修改后的内容');

  // 写入 config.json 的路径穿越被拒
  const evil = await apiFetch(s, '/api/files/save', {
    method: 'POST',
    body: JSON.stringify({ path: 'workspace/../config.json', editKind: 'text', text: '{}' }),
  });
  assert.equal(evil.status, 403);

  // 上传 HTML 的 raw 响应：不按 HTML 渲染（text/plain + attachment + CSP）
  fs.writeFileSync(path.join(uploads, 'evil.html'), '<script>alert(document.cookie)</script>', 'utf8');
  const res = await fetch(`${s.url}/api/files/raw?path=uploads/evil.html`, {
    headers: { 'X-WH-Token': s.token },
  });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') || '', /^text\/plain/);
  assert.match(res.headers.get('content-disposition') || '', /attachment/);
  assert.match(res.headers.get('content-security-policy') || '', /sandbox/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');

  // 上传 SVG 的 raw 响应：CSP 沙箱 + nosniff
  fs.writeFileSync(path.join(uploads, 'evil.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', 'utf8');
  const svgRes = await fetch(`${s.url}/api/files/raw?path=uploads/evil.svg`, {
    headers: { 'X-WH-Token': s.token },
  });
  assert.equal(svgRes.status, 200);
  assert.match(svgRes.headers.get('content-type') || '', /image\/svg\+xml/);
  assert.match(svgRes.headers.get('content-security-policy') || '', /sandbox/);

  // /api/code/check 不能读取 config.json
  const chk = await apiFetch(s, '/api/code/check', {
    method: 'POST',
    body: JSON.stringify({ path: 'config.json' }),
  });
  assert.equal(chk.status, 200);
  assert.equal(chk.data.ok, false);
});

test('docx 富文本保存保护：含页眉/图片等复杂元素的 docx 拒绝保存并返回 409', async (t) => {
  const s = await startTestServer();
  t.after(() => s.stop());
  // 构造一个最小 docx（带 word/header1.xml）
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"></Types>');
  zip.file('word/document.xml', '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Hello</w:t></w:r></w:p></w:body></w:document>');
  zip.file('word/header1.xml', '<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>页眉</w:t></w:r></w:p></w:hdr>');
  const buf = await zip.generateAsync({ type: 'nodebuffer' });
  fs.mkdirSync(path.join(s.iso.dataDir, 'uploads'), { recursive: true });
  fs.writeFileSync(path.join(s.iso.dataDir, 'uploads', 'lossy.docx'), buf);
  const r = await apiFetch(s, '/api/files/save', {
    method: 'POST',
    body: JSON.stringify({ path: 'uploads/lossy.docx', editKind: 'html', html: '<p>改</p>' }),
  });
  assert.equal(r.status, 409);
  assert.match(String(r.data.error || ''), /页眉页脚|在线编辑/);
  // 原文件未被改写、也没有生成编辑版
  const wsFiles = fs.existsSync(path.join(s.iso.dataDir, 'workspace'))
    ? fs.readdirSync(path.join(s.iso.dataDir, 'workspace')).filter((f) => f.includes('编辑版'))
    : [];
  assert.equal(wsFiles.length, 0);
});

test('工具层路径沙箱与代码工程 safeRoot', async (t) => {
  const iso = useIsolatedEnv('wh-sandbox-');
  t.after(() => iso.cleanup());
  const { executeTool } = await import('../server/tools/index.js');
  const { projectSearchReplace } = await import('../server/p0/code-project.js');

  // 写入越界到 config.json
  let out = await executeTool('write_text_file', { path: 'workspace/../config.json', content: '{"hacked":true}' });
  assert.equal(out.ok, false);
  assert.match(out.result, /失败|越界|禁止/);
  assert.equal(fs.existsSync(path.join(iso.dataDir, 'config.json')), false);

  // 写入越界到 uploads
  out = await executeTool('write_text_file', { path: 'workspace/../uploads/x.md', content: 'x' });
  assert.equal(out.ok, false);

  // 合法写入成功
  out = await executeTool('write_text_file', { path: 'workspace/ok.md', content: 'ok' });
  assert.equal(out.ok, true, out.result);

  // 读取 config.json（把密钥读入上下文）
  out = await executeTool('read_file', { path: 'workspace/../config.json' });
  assert.equal(out.ok, false);

  // code project root 越界（code vs code-evil 前缀）
  const codeRoot = path.join(iso.dataDir, 'workspace', 'code');
  fs.mkdirSync(codeRoot, { recursive: true });
  fs.mkdirSync(path.join(iso.dataDir, 'workspace', 'code-evil'), { recursive: true });
  fs.writeFileSync(path.join(iso.dataDir, 'workspace', 'code-evil', 'a.js'), 'const a = 1;');
  await assert.rejects(() => projectSearchReplace({ root: '../code-evil', find: 'a', dryRun: true }), /越界/);

  // 不存在的 workspace 目录下创建文件仍允许（根目录尚未创建）
  const out2 = await executeTool('write_text_file', { path: 'workspace/sub/new.md', content: 'hi' });
  assert.equal(out2.ok, true, out2.result);
});
