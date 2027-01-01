// 多实例启动：两个 server 共用 data 目录，均能 health；leader 锁存在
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
async function waitHealth(port, tokenFile){for(let i=0;i<180;i++){try{const token=fs.existsSync(tokenFile)?fs.readFileSync(tokenFile,'utf8').trim():'';const r=await fetch(`http://127.0.0.1:${port}/api/health`,{headers:token?{'X-WH-Token':token}:{}});if(r.ok)return true;}catch{}await new Promise(r=>setTimeout(r,300));}return false;}
test('多实例：两个 server 同 data 同时启动，角色租约存在', async (t) => {
  const dataDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'aegis-multi-'));
  const env = { ...process.env, WH_DATA_DIR: dataDir, AEGIS_MULTI_INSTANCE: '1', AEGIS_SAFE_MODE: '1', HOST: '127.0.0.1' };
  const kids = [];
  const ports = [await freePort(), await freePort()];
  try {
    for (const p of ports) kids.push(spawn(process.execPath, [path.join(root,'server/index.js')], { env: { ...env, PORT: String(p) }, stdio: ['ignore','pipe','pipe'] }));
    const tf = path.join(dataDir, 'auth-token'); const h1 = await waitHealth(ports[0], tf); const h2 = await waitHealth(ports[1], tf);
    assert.equal(h1 && h2, true, '两个实例都应 health');
    assert.ok(fs.existsSync(path.join(dataDir, 'locks', 'role-scheduler.lock')), '应有 scheduler 角色租约');
  } finally { for (const k of kids) { try { k.kill('SIGKILL'); } catch {} } await new Promise(r=>setTimeout(r,500)); await fsp.rm(dataDir, { recursive: true, force: true }); }
});
