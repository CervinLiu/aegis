// OS 级沙箱接口（v0.9.6）：检测可用后端（Linux bubblewrap / Docker / Windows 无可用后端时明确降级）
// 配置 sandbox: { mode: 'off'|'auto'|'require', backend: 'auto'|'bwrap'|'docker', allowNetwork?: boolean, image?: string }
// 说明：这是真正进程隔离的适配层；本测试机（Android proot）无 bwrap/docker/userns，因此只能验证检测与降级/失败闭环。
import { spawnSync } from 'node:child_process';
import { loadConfig } from '../config.js';
import { WORKSPACE_DIR } from '../util.js';

const cache = new Map();
function hasCommand(name) {
  if (cache.has(name)) return cache.get(name);
  let ok = false;
  try {
    const r = spawnSync(process.platform === 'win32' ? 'where' : 'which', [name], { encoding: 'utf8', timeout: 2500, windowsHide: true });
    ok = r.status === 0 && Boolean(String(r.stdout || '').trim());
  } catch { ok = false; }
  cache.set(name, ok);
  return ok;
}
function bwrapWorks() {
  if (!hasCommand('bwrap')) return false;
  try {
    const r = spawnSync('bwrap', ['--ro-bind', '/', '/', '--unshare-all', '--', '/bin/true'], { encoding: 'utf8', timeout: 4000, windowsHide: true });
    return r.status === 0;
  } catch { return false; }
}
function dockerWorks() {
  if (!hasCommand('docker')) return false;
  try {
    const r = spawnSync('docker', ['info'], { encoding: 'utf8', timeout: 5000, windowsHide: true });
    return r.status === 0;
  } catch { return false; }
}

export function sandboxConfig() {
  const cfg = loadConfig();
  const s = cfg.sandbox && typeof cfg.sandbox === 'object' ? cfg.sandbox : {};
  return {
    mode: ['off', 'auto', 'require'].includes(s.mode) ? s.mode : 'off',
    backend: ['auto', 'bwrap', 'docker'].includes(s.backend) ? s.backend : 'auto',
    allowNetwork: s.allowNetwork === true,
    image: String(s.image || ''),
  };
}

export function detectSandbox({ refresh = false } = {}) {
  if (refresh) cache.clear();
  const cfg = sandboxConfig();
  const bwrap = process.platform === 'linux' ? bwrapWorks() : false;
  const docker = dockerWorks();
  const available = bwrap || docker;
  return {
    platform: process.platform,
    arch: process.arch,
    configuredMode: cfg.mode,
    configuredBackend: cfg.backend,
    allowNetwork: cfg.allowNetwork,
    backends: [
      { name: 'bwrap', platform: 'linux', available: bwrap, note: bwrap ? '可用：将隔离文件系统/进程/网络' : '不可用（未安装或无 user namespace 权限）' },
      { name: 'docker', platform: 'any', available: docker, note: docker ? '可用：容器隔离（需配置 sandbox.image）' : '不可用（未安装或 daemon 未运行）' },
      { name: 'windows-acl', platform: 'win32', available: false, note: 'Windows 受限令牌/ACL 适配尚未实现；当前版本在 Windows 上为 policy gates + 审批，不是 OS 隔离' },
    ],
    available,
    enforced: cfg.mode !== 'off' && available && (cfg.backend === 'auto' || (cfg.backend === 'bwrap' && bwrap) || (cfg.backend === 'docker' && docker)),
    effective: cfg.mode === 'off' ? 'off（仅策略门禁/审批，无 OS 隔离）' : (available ? (cfg.mode === 'require' ? 'required' : 'auto') : 'unavailable（未强制；如需 fail-closed 设 sandbox.mode=require）'),
    note: '默认 mode=off 以保持兼容；mode=auto 在可用时自动包裹命令；mode=require 在无可用后端时拒绝执行 shell/code_run。',
  };
}

/** 构造 bubblewrap 包装命令 */
export function buildBwrap(command, args = [], { cwd = WORKSPACE_DIR, workspace = WORKSPACE_DIR, allowNetwork = false } = {}) {
  const bargs = ['--die-with-parent', '--unshare-all'];
  if (allowNetwork) bargs.push('--share-net');
  bargs.push('--ro-bind', '/', '/', '--dev', '/dev', '--proc', '/proc', '--tmpfs', '/tmp', '--bind', workspace, workspace, '--chdir', cwd, '--', command, ...args);
  return { command: 'bwrap', args: bargs };
}

/** 构造 docker 包装命令（镜像需自行配置） */
export function buildDocker(command, args = [], { cwd = WORKSPACE_DIR, workspace = WORKSPACE_DIR, allowNetwork = false, image = '' } = {}) {
  const rel = cwd.startsWith(workspace) ? (cwd === workspace ? '/workspace' : '/workspace/' + cwd.slice(workspace.length + 1).replace(/\\/g, '/')) : '/workspace';
  const dargs = ['run', '--rm', '--init', '--network', allowNetwork ? 'bridge' : 'none', '-v', `${workspace}:/workspace`, '-w', rel, String(image || 'node:22-alpine'), command, ...args];
  return { command: 'docker', args: dargs };
}

/**
 * 包装一条将被执行的命令。返回 {command,args,enforced,backend,note}。
 * mode=require 且无可用后端 → 抛出错误（fail-closed）。
 */
export function wrapCommand(command, args = [], { cwd = WORKSPACE_DIR } = {}) {
  const cfg = sandboxConfig();
  const det = detectSandbox();
  if (cfg.mode === 'off') return { command, args, enforced: false, backend: 'none', note: 'sandbox.mode=off（仅策略门禁）' };
  if (!det.available) {
    if (cfg.mode === 'require') throw new Error('sandbox.mode=require 但当前没有可用的 OS 沙箱后端（bwrap/docker）；已拒绝执行命令');
    return { command, args, enforced: false, backend: 'none', note: '无可用 OS 沙箱后端，已按 auto 模式降级为策略门禁（非 OS 隔离）' };
  }
  const workspace = WORKSPACE_DIR;
  const allowNetwork = cfg.allowNetwork === true;
  if ((cfg.backend === 'auto' || cfg.backend === 'bwrap') && det.backends.find((b) => b.name === 'bwrap')?.available) {
    const w = buildBwrap(command, args, { cwd, workspace, allowNetwork });
    return { ...w, enforced: true, backend: 'bwrap', note: allowNetwork ? 'bubblewrap（网络允许）' : 'bubblewrap（无网络）' };
  }
  if ((cfg.backend === 'auto' || cfg.backend === 'docker') && det.backends.find((b) => b.name === 'docker')?.available) {
    if (!cfg.image) {
      if (cfg.mode === 'require') throw new Error('sandbox.backend=docker 但未配置 sandbox.image；已拒绝执行');
      return { command, args, enforced: false, backend: 'docker', note: 'docker 可用但未配置 sandbox.image，降级为策略门禁' };
    }
    const w = buildDocker(command, args, { cwd, workspace, allowNetwork, image: cfg.image });
    return { ...w, enforced: true, backend: 'docker', note: allowNetwork ? 'docker（网络允许）' : 'docker（无网络）' };
  }
  if (cfg.mode === 'require') throw new Error('sandbox.mode=require 但配置的后端不可用；已拒绝执行命令');
  return { command, args, enforced: false, backend: 'none', note: '配置的后端不可用，降级为策略门禁（非 OS 隔离）' };
}

export function sandboxStatus() {
  return { ...detectSandbox({ refresh: true }), config: sandboxConfig() };
}
