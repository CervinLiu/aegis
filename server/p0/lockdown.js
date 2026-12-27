// L4 具体本地动作：lockdown —— 撤销所有会话/令牌、关闭远程访问、强制重新认证；二次确认 + 审计 + 回滚说明
import crypto from 'node:crypto';
import { revokeAllTokens } from './access.js';
import { clearPairings, pendingPairings } from './remote-access.js';
import { rotateAuthToken } from '../security.js';
import { loadConfig, saveConfig } from '../config.js';
import { auditLog } from './audit-log.js';
import { isSafeMode } from '../safe-mode.js';

const challenges = new Map(); // id -> { phrase, expiresAt, attempts, used }
const TTL_MS = 5 * 60 * 1000;

function prune() {
  const now = Date.now();
  for (const [id, c] of challenges) if (c.expiresAt <= now || c.used) challenges.delete(id);
}
function same(a, b) {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

export function createLockdownChallenge({ ttlMs = TTL_MS } = {}) {
  prune();
  const id = 'l4c_' + crypto.randomBytes(10).toString('hex');
  // 二次确认短语：人工抄写；一次性、5 分钟过期
  const phrase = 'LOCKDOWN-' + crypto.randomBytes(4).toString('hex').toUpperCase();
  const expiresAt = Date.now() + Math.max(30000, Math.min(15 * 60 * 1000, Number(ttlMs) || TTL_MS));
  challenges.set(id, { phrase, expiresAt, attempts: 0, used: false });
  auditLog('l4.lockdown.challenge', { challengeId: id, expiresAt }, { source: 'l4' });
  return { risk: 'L4', challengeId: id, phrase, expiresAt, note: '二次确认：POST /api/l4/lockdown {challengeId, phrase}。会撤销所有会话令牌、清空配对码、轮换本机主令牌并关闭远程访问。' };
}

export async function performLockdown({ challengeId = '', phrase = '', actor = 'admin' } = {}) {
  prune();
  const rec = challenges.get(String(challengeId));
  if (!rec) return { ok: false, status: 400, error: '挑战不存在/已过期/已使用（请重新申请）' };
  if (!same(phrase, rec.phrase)) {
    rec.attempts += 1;
    if (rec.attempts >= 5) { rec.used = true; challenges.delete(String(challengeId)); }
    auditLog('l4.lockdown.confirm_failed', { challengeId: String(challengeId), attempts: rec.attempts }, { source: 'l4' });
    return { ok: false, status: 403, error: '确认短语不正确' };
  }
  rec.used = true;
  challenges.delete(String(challengeId));
  const beforePairings = pendingPairings();
  await revokeAllTokens();
  clearPairings();
  rotateAuthToken();
  const cfg = loadConfig();
  await saveConfig({ app: { ...(cfg.app || {}), remoteAccess: false, host: '127.0.0.1' } });
  const result = {
    ok: true, risk: 'L4', action: 'lockdown', actor: String(actor),
    revoked: 'all access tokens revoked; pairing codes cleared; local auth token rotated (all existing cookies/主令牌 invalid)',
    pairingsCleared: beforePairings,
    remoteAccess: false, host: '127.0.0.1', safeMode: isSafeMode(),
    reauthRequired: true, needsRestart: true,
    envRemoteOverride: process.env.WH_REMOTE_ACCESS === '1' ? 'WH_REMOTE_ACCESS=1 会在重启后继续强制远程访问；请先移除该环境变量' : '',
    rollback: '旧令牌无法恢复；重新认证后可在本机通过 /api/remote/enable 重新开启远程访问（或手动恢复 config.app），重新签发 access tokens；请先确认安全事件已处理。',
  };
  auditLog('l4.lockdown', { ...result }, { source: 'l4' });
  return result;
}
export function resetLockdownChallengesForTests() { challenges.clear(); }
