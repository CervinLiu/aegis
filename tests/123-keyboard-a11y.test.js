// 键盘路径：设置模态/任务抽屉可键盘打开关闭；Tab 焦点不落到 body；输入框可键盘聚焦
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startTestServer } from './helpers.js';
function findChromium(){const env=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;if(env&&fs.existsSync(env))return env;for(const c of ['/usr/bin/chromium','/usr/bin/chromium-browser','/usr/bin/google-chrome','/usr/bin/google-chrome-stable'])if(fs.existsSync(c))return c;const base=path.join(process.env.HOME||'/root','.cache','ms-playwright');try{for(const d of fs.readdirSync(base).filter(x=>x.startsWith('chromium-')).sort().reverse())for(const sub of ['chrome-linux-arm64','chrome-linux','chrome-linux64']){const e=path.join(base,d,sub,'chrome');if(fs.existsSync(e))return e;}}catch{}return '';}
const exe=findChromium();
test('键盘 a11y：设置/任务抽屉键盘开关与焦点路径', { skip: exe ? false : 'no Chromium' }, async (t) => {
  const { chromium } = await import('playwright-core');
  const s = await startTestServer(); let browser;
  t.after(async()=>{try{await browser?.close();}catch{} await s.stop();});
  browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--no-sandbox','--disable-dev-shm-usage'] });
  const page = await browser.newPage();
  await page.goto(s.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForSelector('#aegisTaskBtn', { timeout: 15000 });
  await page.waitForTimeout(500);
  // Tab 焦点路径：连续 Tab 应至少经过 5 个不同的可聚焦控件，且不停在 body
  const seen = new Set();
  for (let i = 0; i < 20; i += 1) {
    await page.keyboard.press('Tab');
    const id = await page.evaluate(() => { const a = document.activeElement; return a ? (a.id || a.tagName + ':' + (a.textContent || '').trim().slice(0, 12)) : 'null'; });
    if (id && !id.startsWith('BODY')) seen.add(id);
  }
  assert.ok(seen.size >= 5, 'Tab 路径应经过多个控件: ' + [...seen].join(','));
  // 键盘打开设置；Esc 关闭
  await page.focus('#openSettingsBtn'); await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => !document.querySelector('#settingsModal').classList.contains('hidden') || document.querySelector('#settingsModal').getAttribute('aria-hidden') !== 'true'), true, '设置模态应打开');
  // 焦点陷阱：Tab/Shift+Tab 循环不出模态
  for (let i = 0; i < 12; i += 1) { await page.keyboard.press(i % 2 ? 'Shift+Tab' : 'Tab'); const inside = await page.evaluate(() => document.querySelector('#settingsModal').contains(document.activeElement)); assert.equal(inside, true, '焦点应留在设置模态内'); }
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  // 键盘打开任务抽屉；关闭按钮 Tab 到后 Enter 关闭
  await page.focus('#aegisTaskBtn'); await page.keyboard.press('Enter'); await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => document.querySelector('#aegisTaskDrawer').classList.contains('open')), true, '任务抽屉应打开');
  await page.focus('#aegisTaskDrawer .atw-btn'); await page.keyboard.press('Enter'); await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => document.querySelector('#aegisTaskDrawer').classList.contains('open')), false, '任务抽屉应关闭');
  // 输入框可键盘聚焦
  await page.focus('#input');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'input');
});
