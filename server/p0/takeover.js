// 人工接管仲裁（P0）：浏览器/桌面被人工接管时，智能体在下一动作前停止，且接管与急停/审批互不绕过。
import fs from 'node:fs';
import path from 'node:path';
import { getWorkspaceRoot } from './workspace.js';
import { withFileLockSync } from './file-lock.js';

const DEFAULT_TTL_MS = 20000;
const states = new Map(); // kind -> { active, since, expiresAt, reason, by, source }

function nowMs() { return Date.now(); }

function prune(kind) {
  const s = states.get(kind);
  if (s && nowMs() >= s.expiresAt) states.delete(kind);
}

export function acquireTakeover(kind, { ttlMs = DEFAULT_TTL_MS, reason = '', by = 'user', source = 'api' } = {}) {
  const k = String(kind || '').trim();
  if (!['browser', 'desktop', 'all'].includes(k)) throw new Error('kind 仅支持 browser / desktop / all');
  const ttl = Math.max(1000, Math.min(10 * 60 * 1000, Number(ttlMs) || DEFAULT_TTL_MS));
  const at = nowMs();
  const kinds = k === 'all' ? ['browser', 'desktop'] : [k];
  for (const kk of kinds) {
    const prev = states.get(kk);
    states.set(kk, {
      active: true,
      since: prev?.active && prev.expiresAt > at ? prev.since : at,
      expiresAt: at + ttl,
      reason: String(reason || prev?.reason || '人工接管').slice(0, 200),
      by: String(by || 'user').slice(0, 60),
      source: String(source || 'api').slice(0, 60),
    });
  }
  return status();
}

export function releaseTakeover(kind = 'all') {
  const k = String(kind || 'all');
  if (k === 'all') states.clear();
  else if (['browser', 'desktop'].includes(k)) states.delete(k);
  else throw new Error('kind 仅支持 browser / desktop / all');
  return status();
}

export function isTakeoverActive(kind, now = nowMs()) {
  const k = String(kind || '');
  const s = states.get(k);
  if (!s) return false;
  if (now >= s.expiresAt) { states.delete(k); return false; }
  return true;
}

export function takeoverInfo(kind, now = nowMs()) {
  const k = String(kind || '');
  const s = states.get(k);
  if (!s) return null;
  if (now >= s.expiresAt) { states.delete(k); return null; }
  return { kind: k, active: true, since: s.since, expiresAt: s.expiresAt, remainingMs: Math.max(0, s.expiresAt - now), reason: s.reason, by: s.by, source: s.source };
}

export function status() {
  const now = nowMs();
  return {
    browser: takeoverInfo('browser', now),
    desktop: takeoverInfo('desktop', now),
    active: ['browser', 'desktop'].some((k) => Boolean(takeoverInfo(k, now))),
    now,
  };
}

export function takeoverAuditPath() {
  return path.join(getWorkspaceRoot(), 'config', 'takeover.json');
}

/** 把接管状态写入配置目录便于诊断（非权威状态；权威状态在内存，重启即清空接管） */
export function snapshotTakeover() {
  try {
    const dir = path.dirname(takeoverAuditPath());
    fs.mkdirSync(dir, { recursive: true });
    withFileLockSync(takeoverAuditPath() + '.lock', () => fs.writeFileSync(takeoverAuditPath(), JSON.stringify(status(), null, 2), 'utf8'));
  } catch { /* ignore */ }
}
