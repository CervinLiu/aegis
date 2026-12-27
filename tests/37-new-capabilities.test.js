// 补齐能力：docx 内嵌图片、xlsx 图表、PDF 中文水印、Anthropic extended thinking、多轮上下文
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import JSZip from 'jszip';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { useIsolatedEnv, sleep } from './helpers.js';

const iso = useIsolatedEnv('wh-newcap-');
process.on('exit', () => iso.cleanup());

function sseAnthropic(events) {
  return events.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join('');
}

function anthropicThinkingReply({ text, signature, tool }) {
  const events = [
    ['message_start', { type: 'message_start', message: { usage: { input_tokens: 12, output_tokens: 1 } } }],
    ['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } }],
    ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: '先分析需求，再读取文件' } }],
    ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature } }],
    ['content_block_stop', { type: 'content_block_stop', index: 0 }],
  ];
  if (tool) {
    events.push(['content_block_start', { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: tool.id, name: tool.name, input: {} } }]);
    events.push(['content_block_delta', { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{}' } }]);
    events.push(['content_block_stop', { type: 'content_block_stop', index: 1 }]);
    events.push(['message_delta', { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 8 } }]);
  } else {
    events.push(['content_block_start', { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } }]);
    events.push(['content_block_delta', { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text } }]);
    events.push(['content_block_stop', { type: 'content_block_stop', index: 1 }]);
    events.push(['message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 9 } }]);
  }
  events.push(['message_stop', { type: 'message_stop' }]);
  return sseAnthropic(events);
}

test('docx 内嵌图片：Markdown / HTML 图片写入 media，缺失图片降级为占位文字', async () => {
  const sharp = (await import('sharp')).default;
  const dataDir = iso.dataDir;
  const ws = path.join(dataDir, 'workspace');
  fs.mkdirSync(ws, { recursive: true });
  const png = await sharp({ create: { width: 320, height: 120, channels: 3, background: { r: 30, g: 90, b: 200 } } }).png().toBuffer();
  fs.writeFileSync(path.join(ws, 'fig.png'), png);
  const { createDocxFile } = await import('../server/doc-preview.js');
  const out = path.join(ws, 'img.docx');
  await createDocxFile(out, { markdown: '# 图文\n\n![架构图](workspace/fig.png)\n\n![缺图](workspace/nope.png)\n\n正文\n' });
  const zip = await JSZip.loadAsync(fs.readFileSync(out));
  assert.ok(Object.keys(zip.files).some((f) => f.startsWith('word/media/')), '应包含 word/media 图片');
  const doc = await zip.file('word/document.xml').async('string');
  assert.ok(doc.includes('<w:drawing'), 'document.xml 应含 drawing');
  assert.match(doc, /图片未能嵌入/);
  const { buildDocxFromHtml, docxBufferFromHtml } = await import('../server/docx-build.js');
  const htmlBuf = await docxBufferFromHtml('<p>html 图</p><img src="workspace/fig.png" alt="HTML 图" />');
  const hz = await JSZip.loadAsync(htmlBuf);
  assert.ok(Object.keys(hz.files).some((f) => f.startsWith('word/media/')), 'HTML img 也应嵌入');
  // 无法访问的越界路径/外部不存在图片：不阻塞文档
  const fallbackDoc = buildDocxFromHtml('<img src="../config.json" alt="越界">');
  assert.ok(fallbackDoc);
});

test('xlsx 图表：create_xlsx 写入原生图表 XML + xlsx_add_chart 追加，ExcelJS 可重新打开', async () => {
  const { executeTool } = await import('../server/tools/index.js');
  const r = await executeTool('create_xlsx', {
    path: 'workspace/chart.xlsx',
    sheets: [{ name: '销售', rows: [['月份', '销量', '利润'], ['1月', 120, 30], ['2月', 150, 45], ['3月', 170, 50]] }],
    charts: [{ sheet: '销售', type: 'column', title: '月度销量', categories: 'A2:A4', series: [{ name: '销量', values: 'B2:B4', color: '4472C4' }, { name: '利润', values: 'C2:C4' }], anchor: 'E2' }],
  });
  assert.equal(r.ok, true, r.result);
  assert.match(r.result, /含 1 个图表/);
  const abs = path.join(iso.dataDir, 'workspace', 'chart.xlsx');
  let zip = await JSZip.loadAsync(fs.readFileSync(abs));
  let chart = await zip.file('xl/charts/chart1.xml').async('string');
  assert.match(chart, /月度销量/);
  assert.match(chart, /<c:barChart>/);
  assert.match(chart, /<c:numCache>/);
  assert.match(chart, /\$B\$2:\$B\$4/);
  assert.match(chart, /4472C4/);
  assert.ok(zip.file('xl/drawings/drawing1.xml'));
  const sheetXml = await zip.file('xl/worksheets/sheet1.xml').async('string');
  assert.match(sheetXml, /<drawing r:id="rId\d+"\/>/);
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(abs);
  assert.equal(wb.worksheets[0].getCell('B2').value, 120);

  const r2 = await executeTool('xlsx_add_chart', {
    path: 'workspace/chart.xlsx',
    charts: [{ sheet: '销售', type: 'pie', title: '占比', categories: 'A2:A4', series: [{ name: '销量', values: 'B2:B4' }], anchor: 'E20' }],
  });
  assert.equal(r2.ok, true, r2.result);
  zip = await JSZip.loadAsync(fs.readFileSync(abs));
  assert.ok(zip.file('xl/charts/chart2.xml'));
  assert.match(await zip.file('xl/charts/chart2.xml').async('string'), /<c:pieChart>/);
  const wb2 = new ExcelJS.Workbook();
  await wb2.xlsx.readFile(abs);
  assert.equal(wb2.worksheets[0].name, '销售');
});

test('PDF 中文水印（图片模式）与平铺水印可生成有效 PDF', async () => {
  const { watermarkPdf } = await import('../server/p0/pdf-ops.js');
  const doc = await PDFDocument.create();
  doc.addPage([420, 300]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.getPage(0).drawText('body', { x: 40, y: 40, size: 12, font });
  const src = path.join(iso.dataDir, 'workspace', 'in.pdf');
  fs.mkdirSync(path.dirname(src), { recursive: true });
  fs.writeFileSync(src, await doc.save());
  const r = await watermarkPdf(src, '机密文件·内部资料', { opacity: 0.2, size: 44 });
  assert.equal(r.ok, true);
  assert.equal(r.mode, 'image');
  const out = await PDFDocument.load(fs.readFileSync(r.abs));
  assert.equal(out.getPageCount(), 1);
  const r2 = await watermarkPdf(src, '内部', { tile: true, size: 30 });
  assert.equal(r2.ok, true);
  assert.ok(fs.statSync(r2.abs).size > 500);
  const r3 = await watermarkPdf(src, 'CONFIDENTIAL', { tile: true });
  assert.equal(r3.mode, 'vector');
  const out3 = await PDFDocument.load(fs.readFileSync(r3.abs));
  assert.equal(out3.getPageCount(), 1);
});

test('Anthropic extended thinking：发送 thinking 预算并回传带签名的 thinking 块；不支持时自动降级', async () => {
  const requests = [];
  const mock = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const body = JSON.parse(raw || '{}');
      requests.push(body);
      // 不支持 thinking 的模型：带 thinking 的请求返回 400，由 streamChat 自动去掉 thinking 重试
      if (body.model === 'claude-no-thinking') {
        if (body.thinking) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { message: 'thinking is not supported for this model' } }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
        res.end(sseAnthropic([
          ['message_start', { type: 'message_start', message: { usage: { input_tokens: 3, output_tokens: 1 } } }],
          ['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }],
          ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '降级成功' } }],
          ['content_block_stop', { type: 'content_block_stop', index: 0 }],
          ['message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 4 } }],
          ['message_stop', { type: 'message_stop' }],
        ]));
        return;
      }
      if (body.thinking) {
        res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
        if (body.model === 'claude-think' && requests.filter((r) => r.model === 'claude-think').length === 1) {
          res.end(anthropicThinkingReply({ text: '', signature: 'SIG-THINK-1', tool: { id: 'tu_1', name: 'list_files' } }));
        } else {
          res.end(anthropicThinkingReply({ text: '已完成思考回答' }));
        }
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      res.end(anthropicThinkingReply({ text: '普通回答' }));
    });
  });
  await new Promise((r) => mock.listen(0, '127.0.0.1', r));
  mock.unref();
  const base = `http://127.0.0.1:${mock.address().port}/v1`;
  const { saveConfig } = await import('../server/config.js');
  const store = await import('../server/store.js');
  const { runAgentTurn } = await import('../server/agent.js');
  await saveConfig({
    llm: { provider: 'anthropic', protocol: 'anthropic', baseUrl: base, apiKey: 'k', model: 'claude-think', effort: 'high' },
    agent: { planMode: false, autoApprove: false },
  });
  const conv = await store.createConversation({ title: 'thinking' });
  const turn = await runAgentTurn({ conversation: conv, content: '请列出文件', attachments: [], emit: () => {} });
  assert.match(String(turn.content), /已完成思考回答/);
  assert.equal(requests.length, 2, '应经历 thinking+tool_use 两轮');
  assert.equal(requests[0].thinking?.type, 'enabled');
  assert.equal(requests[0].thinking?.budget_tokens, 8192);
  assert.equal(requests[0].temperature, 1);
  assert.ok(requests[0].max_tokens > 8192);
  // 第二轮必须原样回传带签名的 thinking 块（在 assistant 消息里）
  const assistantMsg = requests[1].messages.find((m) => m.role === 'assistant');
  assert.ok(Array.isArray(assistantMsg.content));
  const thinkingBlock = assistantMsg.content.find((b) => b.type === 'thinking');
  assert.ok(thinkingBlock, 'assistant 消息应包含 thinking 块');
  assert.equal(thinkingBlock.signature, 'SIG-THINK-1');
  assert.match(thinkingBlock.thinking, /先分析需求/);
  assert.ok(assistantMsg.content.some((b) => b.type === 'tool_use' && b.id === 'tu_1'));
  assert.ok(requests[1].messages.some((m) => m.role === 'user' && Array.isArray(m.content) && m.content.some((b) => b.type === 'tool_result' && b.tool_use_id === 'tu_1')));
  // 关闭思考：不带 thinking 参数
  await saveConfig({ llm: { model: 'claude-no-thinking', effort: 'low' }, agent: { planMode: false, autoApprove: false } });
  const conv2 = await store.createConversation({ title: 'no-thinking' });
  const before = requests.length;
  const turn2 = await runAgentTurn({ conversation: conv2, content: '你好', attachments: [], emit: () => {} });
  assert.match(String(turn2.content), /降级成功/);
  assert.equal(requests.length - before, 2, '首次带 thinking 失败后去掉 thinking 重试');
  assert.ok(requests[before].thinking, '第一次请求应带 thinking');
  assert.ok(!requests[before + 1].thinking, '重试请求不应带 thinking');
  mock.close();
});

test('多轮上下文：最终助手回复写入 llm 历史，下一轮模型可见', async () => {
  const requests = [];
  const mock = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const body = JSON.parse(raw || '{}');
      requests.push(body);
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      const text = requests.length === 1 ? '第一轮回答' : '第二轮回答';
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: text }, finish_reason: null }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 3, completion_tokens: 3 } })}\n\n`);
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise((r) => mock.listen(0, '127.0.0.1', r));
  mock.unref();
  const { saveConfig } = await import('../server/config.js');
  await saveConfig({
    llm: { provider: 'custom', protocol: 'openai', baseUrl: `http://127.0.0.1:${mock.address().port}/v1`, apiKey: 'k', model: 'm' },
    agent: { planMode: false, autoApprove: false },
  });
  const store = await import('../server/store.js');
  const { runAgentTurn } = await import('../server/agent.js');
  const conv = await store.createConversation({ title: 'multi' });
  await runAgentTurn({ conversation: conv, content: '第一问', attachments: [], emit: () => {} });
  await runAgentTurn({ conversation: conv, content: '第二问', attachments: [], emit: () => {} });
  const second = requests[1].messages;
  assert.ok(second.some((m) => m.role === 'assistant' && String(m.content).includes('第一轮回答')), '第二轮请求应包含上一轮助手回复');
  assert.ok(second.some((m) => m.role === 'user' && String(m.content) === '第二问'));
  assert.ok(!JSON.stringify(second).includes('thinking_blocks'));
  mock.close();
});
