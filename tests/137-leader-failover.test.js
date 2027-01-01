// leader 故障接管：杀死 leader 后 worker 晋升，leader.lock 的 pid 变化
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
async function waitHealth(port, tf){for(let i=0;i<180;i++){try{const t=fs.existsSync(tf)?fs.readFileSync(tf,'utf8').trim():'';const r=await fetch(`http://127.0.0.1:${port}/api/health`,{headers:t?{'X-WH-Token':t}:{}});if(r.ok)return true;}catch{}await new Promise(r=>setTimeout(r,300));}return false;}
test('无主角色租约故障接管：scheduler 角色被接管', async (t) => {
  const dataDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'aegis-failover-'));
  const env = { ...process.env, WH_DATA_DIR: dataDir, AEGIS_MULTI_INSTANCE: '1', AEGIS_SAFE_MODE: '1', HOST: '127.0.0.1' };
  const ports = [await freePort(), await freePort()]; const kids = [];
  try {
    for (const p of ports) kids.push(spawn(process.execPath, [path.join(root,'server/index.js')], { env: { ...env, PORT: String(p) }, stdio: ['ignore','pipe','pipe'] }));
    const tf = path.join(dataDir, 'auth-token');
    assert.equal(await waitHealth(ports[0], tf) && await waitHealth(ports[1], tf), true, '两实例 health');
    const lockFile = path.join(dataDir, 'locks', 'role-scheduler.lock', 'owner');
    await new Promise(r=>setTimeout(r,800));
    const leader = JSON.parse(fs.readFileSync(lockFile,'utf8')); assert.ok(leader.pid);
    const idx = kids.findIndex(k=>k.pid===leader.pid); assert.ok(idx>=0, 'leader pid 应是某个子进程');
    kids[idx].kill('SIGKILL');
    let newOwner = null;
    for (let i=0;i<80;i++) { await new Promise(r=>setTimeout(r,300)); try { const o=JSON.parse(fs.readFileSync(lockFile,'utf8')); if(o.pid!==leader.pid){newOwner=o;break;} } catch {} }
    assert.ok(newOwner && newOwner.pid!==leader.pid, '另一实例应接管 scheduler 角色锁');
  } finally { for (const k of kids) { try { k.kill('SIGKILL'); } catch {} } await new Promise(r=>setTimeout(r,500)); await fsp.rm(dataDir, { recursive: true, force: true }); }
});
