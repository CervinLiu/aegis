// 移动端/窄屏 a11y：主要页面无横向溢出、axe 通过
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startTestServer } from './helpers.js';
function findChromium(){const env=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;if(env&&fs.existsSync(env))return env;for(const c of ['/usr/bin/chromium','/usr/bin/chromium-browser','/usr/bin/google-chrome','/usr/bin/google-chrome-stable'])if(fs.existsSync(c))return c;const base=path.join(process.env.HOME||'/root','.cache','ms-playwright');try{for(const d of fs.readdirSync(base).filter(x=>x.startsWith('chromium-')).sort().reverse())for(const sub of ['chrome-linux-arm64','chrome-linux','chrome-linux64']){const e=path.join(base,d,sub,'chrome');if(fs.existsSync(e))return e;}}catch{}return '';}
const exe=findChromium();
test('移动端 375/320：无横向溢出 + axe', { skip: exe ? false : 'no Chromium' }, async (t) => {
  const { chromium } = await import('playwright-core'); const s=await startTestServer(); let browser;
  t.after(async()=>{try{await browser?.close();}catch{} await s.stop();});
  browser=await chromium.launch({executablePath:exe,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
  for (const width of [375, 320]) {
    const page=await browser.newPage({ viewport:{ width, height:740 } });
    await page.goto(s.url,{waitUntil:'domcontentloaded'}); await page.waitForTimeout(500);
    await page.addScriptTag({url:s.url+'/vendor/axe/axe.min.js'});
    const res=await page.evaluate(async()=>await window.axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}}));
    assert.equal(res.violations.length,0,'home axe '+width+' '+JSON.stringify(res.violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target),html:v.nodes.map(n=>n.html&&n.html.slice(0,120))}))));
    for (const p of ['/groups.html','/ask.html']) {
      await page.goto(s.url+p,{waitUntil:'domcontentloaded'}); await page.waitForTimeout(400);
      const over=await page.evaluate(()=>document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(over<=1,`${p} 横向溢出 ${over}px @${width}`);
    }
    await page.close();
  }
});
