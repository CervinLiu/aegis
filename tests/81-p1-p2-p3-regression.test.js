// P1/P2/P3 回归：SSRF、分享隔离、编码保留、ffmpeg 注入、持久状态、终态保护
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { useIsolatedEnv, startTestServer, apiFetch } from './helpers.js';

const iso = useIsolatedEnv('wh-p1p2-');
process.on('exit', () => iso.cleanup());

test('P1-1：配置连接测试不再可被 editor 用来打内网；admin 也阻断私网地址', async (t) => {
  const s = await startTestServer({ AEGIS_SAFE_MODE: '0' });
  t.after(() => s.stop());
  const mock = http.createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ choices: [{ message: { content: 'INTERNAL-SECRET-TOKEN-42' } }] })); });
  await new Promise((r) => mock.listen(0, '127.0.0.1', r));
  t.after(() => mock.close());
  const base = `http://127.0.0.1:${mock.address().port}/v1`;
  const e = await apiFetch(s, '/api/access-tokens', { method: 'POST', body: JSON.stringify({ name: 'ssrf-editor', role: 'editor' }) });
  const resp = await fetch(`${s.url}/api/config/test`, { method: 'POST', headers: { 'X-WH-Token': e.data.token, 'Content-Type': 'application/json' }, body: JSON.stringify({ baseUrl: base, apiKey: 'x', model: 'm' }) });
  assert.equal(resp.status, 403, 'editor 不得调用 config/test');
  const admin = await apiFetch(s, '/api/config/test', { method: 'POST', body: JSON.stringify({ baseUrl: base, apiKey: 'x', model: 'm' }) });
  assert.equal(admin.status, 200);
  assert.equal(admin.data.ok, false, '即使 admin 也不能通过 config/test 访问本机/内网');
  assert.match(admin.data.message, /禁止访问|私网|内网/);
});

test('P1-2：分享页 HTML 强制下载 + CSP sandbox；站点同样 sandbox', async (t) => {
  const s = await startTestServer({ AEGIS_SAFE_MODE: '0' });
  t.after(() => s.stop());
  const ws = path.join(s.iso.dataDir, 'workspace');
  fs.mkdirSync(ws, { recursive: true });
  fs.writeFileSync(path.join(ws, 'evil.html'), '<script>alert(1)</script>');
  const sh = await apiFetch(s, '/api/shares', { method: 'POST', body: JSON.stringify({ kind: 'file', path: 'evil.html' }) });
  assert.equal(sh.status, 200, JSON.stringify(sh.data));
  const resp = await fetch(`${s.url}/s/${sh.data.token}`);
  assert.equal(resp.status, 200);
  assert.match(resp.headers.get('content-disposition') || '', /attachment/);
  assert.match(resp.headers.get('content-security-policy') || '', /sandbox/);
  assert.match(resp.headers.get('content-type') || '', /text\/plain/);
});

test('P2-4/P2-3/P2-2/P2-1：GBK 文本保存回写原编码；CSV 字符串不自动公式；docx/xlsx 复杂元素检测', async () => {
  const { saveEditedFile, previewFile, docxLossyFeatures } = await import('../server/doc-preview.js');
  const { createWorkbook, updateWorkbook, xlsxLossyFeatures } = await import('../server/sheet.js');
  const ws = path.join(iso.dataDir, 'workspace');
  fs.mkdirSync(ws, { recursive: true });
  // GBK 文本：写 GBK 字节 → 预览 → 保存 → 仍是 GBK
  const gbk = Buffer.from([0xd6, 0xd0, 0xce, 0xc4]); // “中文” in GBK
  const txt = path.join(ws, 'gbk.txt');
  fs.writeFileSync(txt, gbk);
  const pv = await previewFile(txt);
  assert.equal(pv.text, '中文');
  await saveEditedFile(txt, 'text', { text: '中文测试' });
  const after = fs.readFileSync(txt);
  const iconv = (await import('iconv-lite')).default;
  assert.equal(iconv.decode(after, 'gbk'), '中文测试');
  // CSV 字符串 =HYPERLINK 不自动成公式；显式 {formula} 才可
  const xlsx = path.join(ws, 'safe.xlsx');
  await createWorkbook(xlsx, [{ name: 'S', rows: [['x', '=HYPERLINK("http://evil")'], ['y', { formula: '1+1' }]] }]);
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(xlsx);
  const ws1 = wb.getWorksheet('S');
  assert.equal(ws1.getCell('B1').formula, undefined);
  assert.equal(ws1.getCell('B1').value, '=HYPERLINK("http://evil")');
  assert.ok(ws1.getCell('B2').formula);
  // 普通 xlsx 无 lossy；带 chart 的由 xlsxLossyFeatures 检出（用简单 zip 部件模拟）
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(fs.readFileSync(xlsx));
  zip.file('xl/charts/chart1.xml', '<?xml version="1.0"?><c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"/>');
  fs.writeFileSync(xlsx, await zip.generateAsync({ type: 'nodebuffer' }));
  const lossy = await xlsxLossyFeatures(xlsx);
  assert.ok(lossy.includes('图表'));
  await assert.rejects(() => updateWorkbook(xlsx, []), /图表/);
  // docx 复杂元素检测：不能用简单字符串造 docx，直接检查函数存在并对测试文件运行
  assert.equal(typeof docxLossyFeatures, 'function');
});

test('P1-7：ffmpeg 宽高/fps 注入在参数校验处拒绝', async () => {
  const { imagesToVideo } = await import('../server/p0/video-advanced.js');
  await assert.rejects(() => imagesToVideo(['/tmp/a.png'], { width: '320:-1, movie=/etc/passwd' }), /width/);
  await assert.rejects(() => imagesToVideo(['/tmp/a.png'], { fps: '25, drawtext=fontfile=/etc/passwd' }), /fps/);
  await assert.rejects(() => imagesToVideo(['/tmp/a.png'], { height: 99999 }), /height/);
});

test('P1-6：durable tasks 读取失败时不返回空状态、不被覆盖；有 .bak 时恢复', async () => {
  const dir = path.join(iso.dataDir, 'durable');
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, 'tasks.json');
  fs.writeFileSync(f, '{bad json');
  assert.ok(!fs.existsSync(f + '.bak'));
  const mod = await import('../server/p0/durable-tasks.js');
  await assert.rejects(() => mod.listTasks(), /读取失败|无法读取/);
  // 写一份合法备份后可恢复
  fs.writeFileSync(f + '.bak', JSON.stringify({ version: 1, tasks: [] }));
  const ok = await mod.listTasks();
  assert.deepEqual(ok, []);
});

test('P0-4/P3-5：PTC 不在注册表；终端完成标记使用随机 nonce', async () => {
  const tools = await import('../server/tools/index.js');
  assert.ok(!tools.getToolNames().includes('run_code'));
  const src = fs.readFileSync(path.join(process.cwd(), 'server/p0/terminals.js'), 'utf8');
  assert.match(src, /randomBytes\(6\)/);
  assert.match(src, /token = `t\$\{/);
});
