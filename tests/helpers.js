// 测试辅助：隔离数据目录、启动临时服务、等待条件
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** app/ 目录（package.json 所在处） */
export const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function makeTempDir(prefix = 'wh-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

export function isolatedDirs(prefix = 'wh-test-') {
  const base = makeTempDir(prefix);
  const dataDir = path.join(base, 'data');
  const workspaceRoot = path.join(base, 'ws');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(workspaceRoot, { recursive: true });
  return {
    base,
    dataDir,
    workspaceRoot,
    cleanup() {
      try {
        fs.rmSync(base, { recursive: true, force: true });
      } catch {
        /* ignore */
      }
    },
  };
}

/**
 * 在当前测试进程内隔离数据目录（必须在动态 import 服务端模块之前调用）。
 */
export function useIsolatedEnv(prefix = 'wh-inproc-') {
  const iso = isolatedDirs(prefix);
  process.env.WH_DATA_DIR = iso.dataDir;
  process.env.WH_WORKSPACE_ROOT = iso.workspaceRoot;
  return iso;
}

export function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

export function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

export async function waitFor(fn, { timeout = 8000, interval = 80 } = {}) {
  const deadline = Date.now() + timeout;
  let lastErr;
  while (Date.now() < deadline) {
    try {
      const v = await fn();
      if (v) return v;
    } catch (err) {
      lastErr = err;
    }
    await sleep(interval);
  }
  throw lastErr || new Error('waitFor timeout');
}

/**
 * 启动一个隔离数据的临时服务（子进程），等待 /api/health 就绪。
 */
export async function startTestServer(extraEnv = {}) {
  const iso = isolatedDirs('wh-srv-');
  const port = await freePort();
  const child = spawn(process.execPath, ['server/index.js'], {
    cwd: APP_DIR,
    env: {
      ...process.env,
      WH_DATA_DIR: iso.dataDir,
      WH_WORKSPACE_ROOT: iso.workspaceRoot,
      PORT: String(port),
      HOST: '127.0.0.1',
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  child.stdout.on('data', (d) => (logs += String(d)));
  child.stderr.on('data', (d) => (logs += String(d)));
  let exited = false;
  let exitInfo = null;
  child.on('exit', (code, signal) => {
    exited = true;
    exitInfo = { code, signal };
  });
  const url = `http://127.0.0.1:${port}`;
  const tokenFile = path.join(iso.dataDir, 'auth-token');
  const deadline = Date.now() + 90000;
  let healthy = false;
  let token = '';
  while (Date.now() < deadline && !exited) {
    try {
      token = fs.readFileSync(tokenFile, 'utf8').trim();
    } catch {
      token = '';
    }
    try {
      if (token) {
        const r = await fetch(`${url}/api/health`, {
          headers: { 'X-WH-Token': token },
          signal: AbortSignal.timeout(1200),
        });
        if (r.ok) {
          healthy = true;
          break;
        }
      }
    } catch {
      /* retry */
    }
    await sleep(150);
  }
  if (!healthy) {
    try {
      child.kill('SIGKILL');
    } catch {
      /* ignore */
    }
    iso.cleanup();
    throw new Error(`测试服务未能启动 (exit=${JSON.stringify(exitInfo)}，启动等待超时；若机器负载高可重试):\n${logs}`);
  }
  return {
    url,
    port,
    token,
    child,
    iso,
    get logs() {
      return logs;
    },
    async stop() {
      try {
        child.kill('SIGTERM');
      } catch {
        /* ignore */
      }
      if (!exited) {
        await new Promise((resolve) => {
          const t = setTimeout(() => {
            try {
              child.kill('SIGKILL');
            } catch {
              /* ignore */
            }
            resolve();
          }, 3000);
          child.once('exit', () => {
            clearTimeout(t);
            resolve();
          });
        });
      }
      iso.cleanup();
    },
  };
}

export async function jsonFetch(url, pathname, options = {}) {
  const res = await fetch(`${url}${pathname}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
  });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: res.status, data, headers: res.headers };
}

/** 带本机令牌的 API 请求 */
export async function apiFetch(server, pathname, options = {}) {
  return jsonFetch(server.url, pathname, {
    ...options,
    headers: { 'X-WH-Token': server.token, ...(options.headers || {}) },
  });
}
