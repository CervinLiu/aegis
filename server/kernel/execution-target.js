// 1.0 Kernel contract: ExecutionTarget（本地可用；ssh/docker/cloud 声明为 planned，不伪造）
import fs from 'node:fs/promises';
import path from 'node:path';
import { runProcess } from '../p0/process.js';
import { resolveDataPath } from '../util.js';

export const TARGET_SCHEMA = 1;
const localCapabilities = {
  exec: true, readFile: true, writeFile: true, snapshot: false, restore: false,
  sandbox: 'best-effort (process tree, optional bwrap/docker via sandbox.js)', network: 'host', platform: process.platform, arch: process.arch,
};
export const TARGETS = [
  { id: 'local', kind: 'local', availability: 'available', capabilities: localCapabilities },
  { id: 'ssh', kind: 'ssh', availability: 'planned', capabilities: { exec: false, readFile: false, writeFile: false, note: 'SSH transport not implemented in alpha preview' } },
  { id: 'docker', kind: 'docker', availability: 'planned', capabilities: { exec: false, readFile: false, writeFile: false, note: 'Docker target not implemented in alpha preview' } },
  { id: 'cloud', kind: 'cloud', availability: 'planned', capabilities: { exec: false, readFile: false, writeFile: false, note: 'Cloud VM target not implemented in alpha preview' } },
  { id: 'mock:ssh', kind: 'ssh', availability: 'mock', capabilities: { exec: true, readFile: true, writeFile: true, artifacts: true, timeout: true, cancel: true, note: 'mock only; real SSH not implemented' } },
  { id: 'mock:docker', kind: 'docker', availability: 'mock', capabilities: { exec: true, readFile: true, writeFile: true, artifacts: true, timeout: true, cancel: true, note: 'mock only; real Docker not tested' } },
  { id: 'mock:cloud', kind: 'cloud', availability: 'mock', capabilities: { exec: true, readFile: true, writeFile: true, artifacts: true, timeout: true, cancel: true, note: 'mock only; real cloud not implemented' } },
];
function mockTarget(entry) {
  return {
    id: entry.id, kind: entry.kind, capabilities: () => ({ ...entry.capabilities }),
    async exec(cmd, opts = {}) {
      const timeoutMs = Math.max(10, Math.min(600000, Number(opts.timeoutMs) || 30000));
      const delayMs = Math.max(0, Math.min(120000, Number(opts.delayMs) || 5));
      if (opts.signal?.aborted) { const e = new Error('cancelled'); e.name = 'AbortError'; throw e; }
      if (delayMs > timeoutMs) return { ok: false, code: null, stdout: '', stderr: 'mock timeout', timedOut: true, durationMs: timeoutMs, artifacts: [] };
      await new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, Math.min(delayMs, timeoutMs));
        const onAbort = () => { clearTimeout(timer); const e = new Error('cancelled'); e.name = 'AbortError'; reject(e); };
        if (opts.signal) { if (opts.signal.aborted) onAbort(); else opts.signal.addEventListener('abort', onAbort, { once: true }); }
      });
      return { ok: true, code: 0, stdout: `[mock:${entry.kind}] ${String(cmd || '')}`, stderr: '', timedOut: false, durationMs: delayMs, artifacts: [{ name: `mock-${entry.kind}.txt`, mime: 'text/plain', size: String(cmd || '').length, content: String(cmd || '') }] };
    },
    async readFile(filePath) { return Buffer.from(`[mock:${entry.kind}] read ${filePath}`, 'utf8'); },
    async writeFile(filePath, data) { return { ok: true, path: filePath, bytes: Buffer.byteLength(data), mock: true }; },
    async snapshot() { return { ok: false, error: 'mock only' }; },
    async restore() { return { ok: false, error: 'mock only' }; },
  };
}
export function listTargets() { return TARGETS.map((t) => ({ ...t, schema: TARGET_SCHEMA })); }
export function getTarget(id = 'local') {
  const t = TARGETS.find((x) => x.id === String(id));
  if (!t) throw new Error('未知执行目标：' + id);
  if (t.availability === 'mock') return mockTarget(t);
  if (t.availability !== 'available') throw new Error(`执行目标 ${id} 尚未实现（planned）`);
  return {
    id: 'local', kind: 'local', capabilities: () => ({ ...localCapabilities }),
    async exec(cmd, opts = {}) {
      const command = String(cmd || '');
      const timeoutMs = Math.max(1000, Math.min(600000, Number(opts.timeoutMs) || 60000));
      const cwd = opts.cwd ? resolveDataPath(String(opts.cwd), { allowedRoots: ['workspace'] }) : undefined;
      const shell = process.platform === 'win32' ? ['cmd.exe', ['/d', '/s', '/c', command]] : ['/bin/sh', ['-c', command]];
      const r = await runProcess(shell[0], shell[1], { cwd, timeoutMs, maxStdout: 1024 * 1024, maxStderr: 128 * 1024 });
      return { ok: r.ok, code: r.code, stdout: r.stdout, stderr: r.stderr, timedOut: r.timedOut, durationMs: r.durationMs };
    },
    async readFile(filePath) {
      const abs = resolveDataPath(String(filePath), { mustExist: true });
      return fs.readFile(abs);
    },
    async writeFile(filePath, data) {
      const abs = resolveDataPath(String(filePath), { mustExist: false });
      await fs.mkdir(path.dirname(abs), { recursive: true });
      await fs.writeFile(abs, data);
      return { ok: true, path: filePath, bytes: Buffer.byteLength(data) };
    },
    async snapshot() { throw new Error('snapshot 未实现（planned）'); },
    async restore() { throw new Error('restore 未实现（planned）'); },
  };
}
