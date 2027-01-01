// 双实例共享群状态：并发写入群消息不丢/不坏
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import net from 'node:net';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
function freePort(){return new Promise((resolve,reject)=>{const srv=net.createServer();srv.on('error',reject);srv.listen(0,'127.0.0.1',()=>{const p=srv.address().port;srv.close(()=>resolve(p));});});}
async function waitHealth(port, tf){for(let i=0;i<100;i++){try{const t=fs.existsSync(tf)?fs.readFileSync(tf,'utf8').trim():'';const r=await fetch(`http://127.0.0.1:${port}/api/health`,{headers:t?{'X-WH-Token':t}:{}});if(r.ok)return t;}catch{}await new Promise(r=>setTimeout(r,300));}return '';}
async function api(port, token, p, opts={}){const r=await fetch(`http://127.0.0.1:${port}${p}`,{...opts,headers:{'Content-Type':'application/json','X-WH-Token':token,...(opts.headers||{})}});const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(JSON.stringify(j));return j;}
test('双实例共享群消息：并发 20 条不丢不坏', async (t) => {
  const dataDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'aegis-migrp-'));
  const env = { ...process.env, WH_DATA_DIR: dataDir, AEGIS_MULTI_INSTANCE: '1', AEGIS_SAFE_MODE: '1', HOST: '127.0.0.1' };
  const ports = [await freePort(), await freePort()]; const kids = [];
  try {
    for (const p of ports) kids.push(spawn(process.execPath, [path.join(root,'server/index.js')], { env: { ...env, PORT: String(p) }, stdio: ['ignore','pipe','pipe'] }));
    const tf = path.join(dataDir, 'auth-token'); const t1 = await waitHealth(ports[0], tf); const t2 = await waitHealth(ports[1], tf);
    assert.ok(t1 && t2, '两实例 health');
    const g = (await api(ports[0], t1, '/api/groups', { method:'POST', body:JSON.stringify({ name:'并发组', members:[{name:'alice'}], maxMessages:1000 }) })).group;
    const jobs = [];
    for (let i = 0; i < 20; i += 1) { const port = ports[i % 2]; const token = i % 2 ? t2 : t1; jobs.push(api(port, token, `/api/groups/${g.id}/messages`, { method:'POST', body:JSON.stringify({ sender:'user', content:'m' + i }) })); }
    await Promise.all(jobs);
    const msgs = (await api(ports[0], t1, `/api/groups/${g.id}/messages`)).messages;
    assert.equal(msgs.length, 20);
    assert.equal(new Set(msgs.map((m)=>m.content)).size, 20);
  } finally { for (const k of kids) { try { k.kill('SIGKILL'); } catch {} } await new Promise(r=>setTimeout(r,500)); await fsp.rm(dataDir, { recursive: true, force: true }); }
});
