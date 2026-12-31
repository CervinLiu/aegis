// 浏览器 smoke（Playwright Chromium）：单窗口加载 + TaskDrawer 打开（无模型 Key）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startTestServer } from './helpers.js';

function findChromium() {
  const env = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
  if (env && fs.existsSync(env)) return env;
  for (const c of ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable']) if (fs.existsSync(c)) return c;
  const base = path.join(process.env.HOME || '/root', '.cache', 'ms-playwright');
  try {
    for (const d of fs.readdirSync(base).filter((x) => x.startsWith('chromium-')).sort().reverse()) {
      for (const sub of ['chrome-linux-arm64', 'chrome-linux', 'chrome-linux64']) {
        const exe = path.join(base, d, sub, 'chrome');
        if (fs.existsSync(exe)) return exe;
      }
    }
  } catch { /* ignore */ }
  return '';
}

const exe = findChromium();
test('浏览器 smoke：首页加载、TaskDrawer 可打开、无页面异常', { skip: exe ? false : 'no local Chromium executable' }, async (t) => {
  const { chromium } = await import('playwright-core');
  const s = await startTestServer();
  let browser;
  t.after(async () => { try { await browser?.close(); } catch { /* ignore */ } await s.stop(); });
  browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  const resp = await page.goto(s.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  assert.equal(resp.status(), 200);
  await page.waitForSelector('#aegisTaskBtn', { timeout: 15000 });
  await page.click('#aegisTaskBtn');
  await page.waitForSelector('#aegisTaskDrawer.open', { timeout: 10000 });
  const text = await page.locator('#aegisTaskDrawer').innerText();
  assert.match(text, /任务 \/ Tasks/);
  assert.match(text, /待审批|任务|文件/);
  assert.equal(errors.length, 0, `页面异常：${errors.join('; ')}`);
});

test('浏览器 E2E 交互：配置 mock 模型后发送消息并收到助手回复', { skip: exe ? false : 'no local Chromium executable' }, async (t) => {
  const { chromium } = await import('playwright-core');
  const http = await import('node:http');
  const mock = http.createServer((req, res) => {
    let raw = ''; req.on('data', (c) => (raw += c));
    req.on('end', () => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'browser-e2e-ok' }, finish_reason: null }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 3, completion_tokens: 2 } })}\n\n`);
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise((r) => mock.listen(0, '127.0.0.1', r));
  mock.unref();
  const baseUrl = `http://127.0.0.1:${mock.address().port}/v1`;
  const s = await startTestServer({ WH_ALLOW_PRIVATE_FETCH: '1' });
  let browser;
  t.after(async () => { try { await browser?.close(); } catch { /* ignore */ } mock.close(); await s.stop(); });
  const { apiFetch } = await import('./helpers.js');
  let r = await apiFetch(s, '/api/config', { method: 'POST', body: JSON.stringify({ llm: { provider: 'custom', protocol: 'openai', baseUrl, apiKey: 'k', model: 'mock' }, agent: { planMode: false, autoApprove: false } }) });
  assert.equal(r.status, 200);
  browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  await page.goto(s.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.fill('#input', 'browser-e2e-question');
  await page.click('#sendBtn');
  await page.waitForFunction(() => document.querySelector('#messages')?.innerText.includes('browser-e2e-ok'), null, { timeout: 30000 });
  assert.match(await page.locator('#messages').innerText(), /browser-e2e-ok/);
  assert.equal(errors.length, 0, `页面异常：${errors.join('; ')}`);
});

test('浏览器 E2E：上传附件 chip、缩略/下载按钮、基本可访问性', { skip: exe ? false : 'no local Chromium executable' }, async (t) => {
  const { chromium } = await import('playwright-core');
  const s = await startTestServer();
  let browser;
  t.after(async () => { try { await browser?.close(); } catch { /* ignore */ } await s.stop(); });
  browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  await page.goto(s.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForSelector('#composerFileInput', { state: 'attached', timeout: 15000 });
  await page.setInputFiles('#composerFileInput', { name: 'e2e-upload.txt', mimeType: 'text/plain', buffer: Buffer.from('browser-upload-content') });
  await page.waitForSelector('#attachChips .attach-chip', { timeout: 15000 });
  assert.match(await page.locator('#attachChips').innerText(), /e2e-upload\.txt/);
  // 点击附件 chip 打开预览，再点击下载按钮，验证下载事件
  await page.click('#attachChips .attach-chip');
  await page.waitForSelector('#viewerDownloadBtn', { state: 'visible', timeout: 15000 });
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.click('#viewerDownloadBtn')]);
  assert.match(download.suggestedFilename(), /e2e-upload\.txt/);
  const a11y = await page.evaluate(() => ({
    lang: document.documentElement.lang,
    title: document.title,
    inputs: [...document.querySelectorAll('input, textarea, button')].filter((el) => el.offsetParent !== null).map((el) => ({ label: el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent.trim() || el.placeholder || '' })).filter((x) => !x.label).length,
    landmark: Boolean(document.querySelector('main, [role="main"], #messages')),
    imagesWithoutAlt: [...document.querySelectorAll('img')].filter((img) => !img.hasAttribute('alt')).length,
    positiveTabindex: [...document.querySelectorAll('[tabindex]')].filter((el) => Number(el.getAttribute('tabindex')) > 0).length,
    controlLabels: [...document.querySelectorAll('input, select, textarea, button')].filter((el) => el.offsetParent !== null && !(el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent.trim() || el.placeholder || el.labels?.length)).length,
  }));
  assert.match(a11y.lang || '', /zh/i);
  assert.ok(a11y.title.length > 0);
  assert.ok(a11y.landmark, '应有 main/messages 地标');
  assert.equal(a11y.inputs, 0, '可见输入/按钮应有可访问名称');
  assert.equal(a11y.imagesWithoutAlt, 0, '图片应有 alt 属性');
  assert.equal(a11y.positiveTabindex, 0, '不应使用正 tabindex');
  assert.equal(a11y.controlLabels, 0, '表单控件应有标签/aria-label');
  assert.equal(errors.length, 0, `页面异常：${errors.join('; ')}`);
});


test('浏览器 E2E 审批卡：触发写文件审批，点击允许后继续完成', { skip: exe ? false : 'no local Chromium executable' }, async (t) => {
  const { chromium } = await import('playwright-core');
  const http = await import('node:http');
  const { apiFetch } = await import('./helpers.js');
  const requests = [];
  const mock = http.createServer((req, res) => { let raw=''; req.on('data',(c)=>raw+=c); req.on('end',()=>{ let b={}; try{b=JSON.parse(raw||'{}');}catch{} requests.push(b); const hasTool=(b.messages||[]).some((m)=>m.role==='tool'); res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8'}); if(!hasTool){res.write(`data: ${JSON.stringify({choices:[{delta:{tool_calls:[{index:0,id:'approve1',type:'function',function:{name:'write_text_file',arguments:JSON.stringify({path:'workspace/approval-e2e.txt',content:'approved-by-browser'})}}]},finish_reason:null}]})}\n\n`);res.write(`data: ${JSON.stringify({choices:[{delta:{},finish_reason:'tool_calls'}]})}\n\n`);}else{res.write(`data: ${JSON.stringify({choices:[{delta:{content:'approval-e2e-done'},finish_reason:null}]})}\n\n`);res.write(`data: ${JSON.stringify({choices:[{delta:{},finish_reason:'stop'}],usage:{prompt_tokens:2,completion_tokens:2}})})\n\n`);} res.end('data: [DONE]\n\n'); }); });
  await new Promise((r)=>mock.listen(0,'127.0.0.1',r)); mock.unref();
  const s = await startTestServer();
  let browser;
  t.after(async()=>{ try{await browser?.close();}catch{} mock.close(); await s.stop(); });
  let r = await apiFetch(s, '/api/config', { method: 'POST', body: JSON.stringify({ llm: { provider: 'custom', protocol: 'openai', baseUrl: `http://127.0.0.1:${mock.address().port}/v1`, apiKey: 'k', model: 'mock' }, agent: { planMode: false, autoApprove: false } }) });
  assert.equal(r.status, 200);
  browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--no-sandbox','--disable-dev-shm-usage'] });
  const page = await browser.newPage();
  const errors=[]; page.on('pageerror',(e)=>errors.push(String(e.message||e)));
  await page.goto(s.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.fill('#input', '给我写审批文件');
  await page.click('#sendBtn');
  await page.waitForSelector('.approval-card', { timeout: 30000 });
  assert.match(await page.locator('.approval-card').innerText(), /write_text_file/);
  await page.click('.approval-card [data-approval-act="allow"]');
  await page.waitForFunction(() => document.querySelector('#messages')?.innerText.includes('approval-e2e-done'), null, { timeout: 30000 });
  assert.equal(errors.length, 0, errors.join('; '));
});
