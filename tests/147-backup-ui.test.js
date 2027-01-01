// 备份页面入口
import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';
test('backup.html 入口', async (t) => { const s=await startTestServer(); t.after(()=>s.stop()); const r=await fetch(s.url+'/backup.html'); const h=await r.text(); assert.equal(r.status,200); assert.match(h,/创建备份/); assert.match(h,/backup\.js/); });
