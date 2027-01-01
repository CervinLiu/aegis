// 新页面静态 i18n 入口
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startTestServer } from './helpers.js';
function findChromium(){const env=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;if(env&&fs.existsSync(env))return env;for(const c of ['/usr/bin/chromium','/usr/bin/chromium-browser','/usr/bin/google-chrome','/usr/bin/google-chrome-stable'])if(fs.existsSync(c))return c;const base=path.join(process.env.HOME||'/root','.cache','ms-playwright');try{for(const d of fs.readdirSync(base).filter(x=>x.startsWith('chromium-')).sort().reverse())for(const sub of ['chrome-linux-arm64','chrome-linux','chrome-linux64']){const e=path.join(base,d,sub,'chrome');if(fs.existsSync(e))return e;}}catch{}return '';}
const exe=findChromium();
test('connectors/backup 页面 i18n', { skip: exe ? false : 'no Chromium' }, async (t) => {
  const { chromium } = await import('playwright-core'); const s=await startTestServer(); let browser;
  t.after(async()=>{try{await browser?.close();}catch{} await s.stop();});
  browser=await chromium.launch({executablePath:exe,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']}); const page=await browser.newPage();
  await page.goto(s.url,{waitUntil:'domcontentloaded'}); await page.waitForTimeout(300);
  let first = true;
  for (const p of ['/connectors.html','/backup.html']) {
    await page.goto(s.url+p,{waitUntil:'domcontentloaded'}); await page.waitForTimeout(300);
    if (first) { await page.click('#pageLang'); await page.waitForTimeout(300); first = false; }
    const h = await page.locator('header strong').first().innerText();
    assert.match(h, /Connectors|Backup/);
  }
});
