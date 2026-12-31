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
