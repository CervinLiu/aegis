// a11y 语义：skip link、landmark、aria-expanded 状态
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startTestServer } from './helpers.js';
function findChromium(){const env=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;if(env&&fs.existsSync(env))return env;for(const c of ['/usr/bin/chromium','/usr/bin/chromium-browser','/usr/bin/google-chrome','/usr/bin/google-chrome-stable'])if(fs.existsSync(c))return c;const base=path.join(process.env.HOME||'/root','.cache','ms-playwright');try{for(const d of fs.readdirSync(base).filter(x=>x.startsWith('chromium-')).sort().reverse())for(const sub of ['chrome-linux-arm64','chrome-linux','chrome-linux64']){const e=path.join(base,d,sub,'chrome');if(fs.existsSync(e))return e;}}catch{}return '';}
const exe=findChromium();
test('a11y 语义：skip link/landmark/aria-expanded', { skip: exe ? false : 'no Chromium' }, async (t) => {
  const { chromium } = await import('playwright-core'); const s=await startTestServer(); let browser;
  t.after(async()=>{try{await browser?.close();}catch{} await s.stop();});
  browser=await chromium.launch({executablePath:exe,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']}); const page=await browser.newPage();
  await page.goto(s.url,{waitUntil:'domcontentloaded'}); await page.waitForTimeout(600);
  assert.equal(await page.locator('a.skip-link').count(),1);
  await page.focus('a.skip-link'); await page.keyboard.press('Enter'); await page.waitForTimeout(200);
  assert.equal(await page.evaluate(()=>document.activeElement?.id||''),'input');
  await page.focus('#openSettingsBtn'); await page.keyboard.press('Enter'); await page.waitForTimeout(400);
  assert.equal(await page.locator('#openSettingsBtn').getAttribute('aria-expanded'),'true');
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  assert.equal(await page.locator('#openSettingsBtn').getAttribute('aria-expanded'),'false');
  await page.focus('#aegisTaskBtn'); await page.keyboard.press('Enter'); await page.waitForTimeout(300);
  assert.equal(await page.locator('#aegisTaskBtn').getAttribute('aria-expanded'),'true');
  await page.goto(s.url+'/groups.html',{waitUntil:'domcontentloaded'}); await page.waitForTimeout(300);
  assert.equal(await page.locator('main').count(),1);
});
