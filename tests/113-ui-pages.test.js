// 专属 UI 页面：AgentGroup 创建/展示；Only Ask 创建（readOnly）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startTestServer, apiFetch } from './helpers.js';
function findChromium(){const env=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;if(env&&fs.existsSync(env))return env;for(const c of ['/usr/bin/chromium','/usr/bin/chromium-browser','/usr/bin/google-chrome','/usr/bin/google-chrome-stable'])if(fs.existsSync(c))return c;const base=path.join(process.env.HOME||'/root','.cache','ms-playwright');try{for(const d of fs.readdirSync(base).filter(x=>x.startsWith('chromium-')).sort().reverse())for(const sub of ['chrome-linux-arm64','chrome-linux','chrome-linux64']){const e=path.join(base,d,sub,'chrome');if(fs.existsSync(e))return e;}}catch{}return '';}
const exe=findChromium();
test('专属 UI：主界面入口、AgentGroup 页面、Only Ask 页面', { skip: exe ? false : 'no local Chromium executable' }, async (t) => {
  const { chromium } = await import('playwright-core');
  const s = await startTestServer();
  let browser;
  t.after(async()=>{ try{await browser?.close();}catch{} await s.stop(); });
  let r = await apiFetch(s, '/api/sessions', { method: 'POST', body: JSON.stringify({ title: 'parent-ui' }) });
  const parent = r.data.sessionId;
  browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--no-sandbox','--disable-dev-shm-usage'] });
  const page = await browser.newPage();
  const errors = []; page.on('pageerror', (e)=>errors.push(String(e.message||e)));
  await page.goto(s.url, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('a[href="/groups.html"]', { timeout: 10000 });
  await page.click('a[href="/groups.html"]');
  await page.waitForSelector('#gname');
  await page.fill('#gname', 'UI小组');
  await page.fill('#gmembers', 'alice,bob,carol');
  await page.click('#createGroup');
  await page.waitForFunction(() => document.body.innerText.includes('alice') && document.body.innerText.includes('群线程'), null, { timeout: 10000 });
  assert.match(await page.locator('body').innerText(), /alice/);
  await page.goto(`${s.url}/ask.html?parent=${encodeURIComponent(parent)}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#create');
  await page.fill('#title', 'UI Ask');
  await page.click('#create');
  await page.waitForFunction(() => document.body.innerText.includes('readOnly=true'), null, { timeout: 10000 });
  assert.equal(errors.length, 0, errors.join('; '));
});
