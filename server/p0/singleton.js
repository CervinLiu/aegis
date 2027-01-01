// 单实例运行时租约：scheduler/agents/Telegram runtime 是进程内单例；同一 data 目录只允许一个实例拥有
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { DATA_DIR } from '../util.js';
const HOST = os.hostname();
function alive(pid) { if (!Number.isInteger(pid) || pid <= 0) return false; if (pid === process.pid) return true; try { process.kill(pid, 0); return true; } catch (e) { return e?.code === 'EPERM'; } }
function lockDir(name) { return path.join(DATA_DIR, 'locks', `${name}.lock`); }
export function acquireSingleton(name = 'runtime') {
  const dir = lockDir(name);
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  try {
    fs.mkdirSync(dir);
  } catch (err) {
    if (err?.code !== 'EEXIST') throw err;
    let owner = null;
    try { owner = JSON.parse(fs.readFileSync(path.join(dir, 'owner'), 'utf8')); } catch { /* ignore */ }
    if (owner && owner.host === HOST && alive(Number(owner.pid)) && Number(owner.pid) !== process.pid) {
      return { ok: false, name, owner, error: `${name} 已由 pid=${owner.pid} 持有；同一 data 目录只允许一个运行时实例（scheduler/agents/Telegram 为进程内单例）` };
    }
    if (owner && owner.host !== HOST) {
      const hb = Number(owner.heartbeatAt || owner.createdAt || 0);
      if (hb && Date.now() - hb < 30000) return { ok: false, name, owner, error: `${name} 由其他主机 ${owner.host} 持有，心跳仍新鲜（<30s）；跨主机租约以共享 data 目录心跳为准` };
    }
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
    fs.mkdirSync(dir);
  }
  const token = `${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  const writeOwner = () => { try { fs.writeFileSync(path.join(dir, 'owner'), JSON.stringify({ pid: process.pid, host: HOST, token, heartbeatAt: Date.now(), name }), 'utf8'); } catch { /* ignore */ } };
  writeOwner();
  const timer = setInterval(writeOwner, 5000); timer.unref?.();
  let released = false;
  const release = () => { if (released) return; released = true; clearInterval(timer); try { const o = JSON.parse(fs.readFileSync(path.join(dir, 'owner'), 'utf8')); if (o.token === token) fs.rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ } };
  process.once('exit', release);
  return { ok: true, name, pid: process.pid, token, dir, release };
}
