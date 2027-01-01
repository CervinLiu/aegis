// 多实例模式（AEGIS_MULTI_INSTANCE=1）：runtime 不再独占；仅 leader 启动 scheduler/auto-resume/channels/agent 后台任务
// 状态写入仍由各模块文件锁保护；leader 通过 data/locks/leader.lock 选举，stale 由 singleton 接管
import { acquireSingleton } from './singleton.js';
export function multiInstanceEnabled() { return process.env.AEGIS_MULTI_INSTANCE === '1'; }
export function acquireRole(role) {
  const name = 'role-' + String(role || '').replace(/[^A-Za-z0-9_.-]/g, '-');
  return acquireSingleton(name);
}
export function acquireClusterLeader() {
  const r = acquireSingleton('leader');
  return { ...r, isLeader: Boolean(r.ok) };
}
