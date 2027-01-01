// WCAG 自动审计：axe-core 在首页（zh）运行，critical/serious/moderate/minor 违规均应为 0
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startTestServer } from './helpers.js';
function findChromium(){const env=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;if(env&&fs.existsSync(env))return env;for(const c of ['/usr/bin/chromium','/usr/bin/chromium-browser','/usr/bin/google-chrome','/usr/bin/google-chrome-stable'])if(fs.existsSync(c))return c;const base=path.join(process.env.HOME||'/root','.cache','ms-playwright');try{for(const d of fs.readdirSync(base).filter(x=>x.startsWith('chromium-')).sort().reverse())for(const sub of ['chrome-linux-arm64','chrome-linux','chrome-linux64']){const e=path.join(base,d,sub,'chrome');if(fs.existsSync(e))return e;}}catch{}return '';}
const exe=findChromium();
test('axe-core WCAG 审计：首页无违规', { skip: exe ? false : 'no local Chromium executable' }, async (t) => {
  const { chromium } = await import('playwright-core');
  const s = await startTestServer();
  let browser;
  t.after(async()=>{try{await browser?.close();}catch{} await s.stop();});
  browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--no-sandbox','--disable-dev-shm-usage'] });
  const page = await browser.newPage();
  await page.goto(s.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(800);
  await page.addScriptTag({ url: s.url + '/vendor/axe/axe.min.js' });
  const runAxe = async () => page.evaluate(async () => await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa'] } }));
  let res = await runAxe();
  assert.equal(res.violations.length, 0, 'home-zh ' + JSON.stringify(res.violations.map((v)=>({id:v.id,impact:v.impact,nodes:v.nodes.length}))));
  await page.click('#languageBtn'); await page.waitForTimeout(800); await page.addScriptTag({ url: s.url + '/vendor/axe/axe.min.js' });
  res = await runAxe();
  assert.equal(res.violations.length, 0, 'home-en ' + JSON.stringify(res.violations.map((v)=>({id:v.id,impact:v.impact,nodes:v.nodes.length}))));
  // 设置模态与任务抽屉
  await page.goto(s.url, { waitUntil: 'domcontentloaded', timeout: 30000 }); await page.waitForTimeout(600);
  await page.addScriptTag({ url: s.url + '/vendor/axe/axe.min.js' });
  await page.click('#openSettingsBtn'); await page.waitForTimeout(300);
  res = await runAxe();
  assert.equal(res.violations.length, 0, 'settings ' + JSON.stringify(res.violations.map((v)=>({id:v.id,impact:v.impact,nodes:v.nodes.length}))));
  for (const tab of ['password','about']) {
    await page.click(`[data-settings-tab="${tab}"]`); await page.waitForTimeout(400);
    res = await runAxe();
    assert.equal(res.violations.length, 0, 'settings-'+tab+' ' + JSON.stringify(res.violations.map((v)=>({id:v.id,impact:v.impact,nodes:v.nodes.length,targets:v.nodes.map(n=>n.target)}))));
  }
  await page.click('#settingsModal button[data-close]'); await page.waitForTimeout(200);
  await page.click('#aegisTaskBtn'); await page.waitForTimeout(300);
  res = await runAxe();
  assert.equal(res.violations.length, 0, 'tasks ' + JSON.stringify(res.violations.map((v)=>({id:v.id,impact:v.impact,nodes:v.nodes.length,targets:v.nodes.map(n=>n.target)}))));
  for (const p of ['/groups.html', '/ask.html']) {
    await page.goto(s.url + p, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(300);
    await page.addScriptTag({ url: s.url + '/vendor/axe/axe.min.js' });
    res = await runAxe();
    assert.equal(res.violations.length, 0, p + ' ' + JSON.stringify(res.violations.map((v)=>({id:v.id,impact:v.impact,nodes:v.nodes.length}))));
    await page.click('#pageLang'); await page.waitForTimeout(400);
    await page.addScriptTag({ url: s.url + '/vendor/axe/axe.min.js' });
    res = await runAxe();
    assert.equal(res.violations.length, 0, p + '-en ' + JSON.stringify(res.violations.map((v)=>({id:v.id,impact:v.impact,nodes:v.nodes.length,targets:v.nodes.map(n=>n.target)}))));
  }
});
