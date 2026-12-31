// 多实例 leader 选举：两个进程只有一个 leader；SIGKILL 后接管；多实例模式不再独占 runtime
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { useIsolatedEnv } from './helpers.js';
import { acquireSingleton } from '../server/p0/singleton.js';
const iso = useIsolatedEnv('wh-cluster-');
process.on('exit', () => iso.cleanup());
function child(){return spawn(process.execPath,['-e',`import('${new URL('../server/p0/cluster.js', import.meta.url).href}').then(async m=>{const r=m.acquireClusterLeader(); console.log('LEADER='+r.isLeader); if(r.isLeader) setInterval(()=>{},1000); else process.exit(0);})`],{env:{...process.env,WH_DATA_DIR:iso.dataDir},stdio:['ignore','pipe','inherit']});}
test('cluster leader：唯一 leader + SIGKILL 接管', async () => {
  const c1=child(); let out1=''; c1.stdout.on('data',(b)=>out1+=b);
  await new Promise((r)=>{const t=setInterval(()=>{if(/LEADER=true/.test(out1)){clearInterval(t);r();}},20);setTimeout(()=>{clearInterval(t);r();},5000);});
  assert.match(out1,/LEADER=true/);
  const c2=child(); let out2=''; c2.stdout.on('data',(b)=>out2+=b); await new Promise((r)=>setTimeout(r,1500));
  assert.match(out2,/LEADER=false/);
  c1.kill('SIGKILL'); await new Promise((r)=>setTimeout(r,300));
  const c3=child(); let out3=''; c3.stdout.on('data',(b)=>out3+=b); await new Promise((r)=>setTimeout(r,1500));
  assert.match(out3,/LEADER=true/);
  c3.kill('SIGKILL');
  // 多实例模式允许第二个 runtime 租约（不同于单实例）
  process.env.AEGIS_MULTI_INSTANCE='1';
  const r=acquireSingleton('runtime'); assert.equal(r.ok,true); r.release();
});
