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

export const L4_ACTIONS = ['lockdown', 'rotate-root-token', 'revoke-all-access', 'disable-remote', 'rotate-l4-keys', 'freeze-outbound', 'clear-pairings', 'deny-pending-approvals', 'reset-permissions', 'rotate-release-key', 'sign-release'];
export function createLockdownChallenge({ ttlMs = TTL_MS, action = 'lockdown' } = {}) {
  prune();
  const act = L4_ACTIONS.includes(String(action)) ? String(action) : 'lockdown';
  const id = 'l4c_' + crypto.randomBytes(10).toString('hex');
  const prefix = act === 'lockdown' ? 'LOCKDOWN' : act.toUpperCase().replace(/[^A-Z0-9]+/g, '-');
  const phrase = prefix + '-' + crypto.randomBytes(4).toString('hex').toUpperCase();
  const expiresAt = Date.now() + Math.max(30000, Math.min(15 * 60 * 1000, Number(ttlMs) || TTL_MS));
  challenges.set(id, { phrase, expiresAt, attempts: 0, used: false, action: act });
  auditLog('l4.' + act + '.challenge', { challengeId: id, expiresAt, action: act }, { source: 'l4' });
  const notes = { lockdown: '会撤销所有会话令牌、清空配对码、轮换本机主令牌并关闭远程访问。', 'rotate-root-token': '只轮换本机主令牌并致所有 Cookie 失效（access tokens 保留）。', 'revoke-all-access': '撤销所有 access tokens 并清空配对码（不轮换主令牌）。', 'disable-remote': '关闭远程访问并绑定 127.0.0.1。', 'rotate-l4-keys': '轮换 L4 Ed25519 审批根密钥；旧 L4 签名全部失效。', 'freeze-outbound': '将 network/browser/mcp/process 门禁设为 deny，冻结外发/自动化。', 'clear-pairings': '只清空所有未使用配对码（不撤销 access tokens/主令牌）。', 'deny-pending-approvals': '拒绝当前所有待审批请求（不可恢复为已批）。', 'reset-permissions': '把 gates/等级恢复默认（可回滚为执行前记录）。', 'rotate-release-key': '轮换本地 Ed25519 发布签名密钥；旧发布签名失效。', 'sign-release': '用本地发布密钥签名 payload（需 payload；返回 signature/publicKey）。' };
  return { risk: 'L4', action: act, challengeId: id, phrase, expiresAt, note: `二次确认：POST /api/l4/${act} {challengeId, phrase}。${notes[act] || ''}` };
}

export async function performLockdown({ challengeId = '', phrase = '', actor = 'admin' } = {}) {
  prune();
  const rec = challenges.get(String(challengeId));
  if (!rec) return { ok: false, status: 400, error: '挑战不存在/已过期/已使用（请重新申请）' };
  if (rec.action && rec.action !== 'lockdown') return { ok: false, status: 400, error: '挑战动作不匹配' };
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

/** L4 其他动作：rotate-root-token / revoke-all-access / disable-remote；与 lockdown 共用二次确认，绑定 action */
export async function performL4Action(action, { challengeId = '', phrase = '', actor = 'admin', payload = {} } = {}) {
  const act = String(action || '');
  if (act === 'lockdown') return performLockdown({ challengeId, phrase, actor });
  if (!L4_ACTIONS.includes(act)) return { ok: false, status: 400, error: '未知 L4 动作' };
  prune();
  const rec = challenges.get(String(challengeId));
  if (!rec) return { ok: false, status: 400, error: '挑战不存在/已过期/已使用（请重新申请）' };
  if ((rec.action || 'lockdown') !== act) return { ok: false, status: 400, error: '挑战动作不匹配' };
  if (!same(phrase, rec.phrase)) {
    rec.attempts += 1;
    if (rec.attempts >= 5) { rec.used = true; challenges.delete(String(challengeId)); }
    auditLog('l4.' + act + '.confirm_failed', { challengeId: String(challengeId), attempts: rec.attempts }, { source: 'l4' });
    return { ok: false, status: 403, error: '确认短语不正确' };
  }
  rec.used = true; challenges.delete(String(challengeId));
  const base = { ok: true, risk: 'L4', action: act, actor: String(actor) };
  if (act === 'rotate-root-token') {
    rotateAuthToken();
    const result = { ...base, rotated: 'local auth token rotated; existing cookies/主令牌 invalid; access tokens unchanged', reauthRequired: true, needsRestart: false, rollback: '旧主令牌无法恢复；刷新页面用新主令牌重新认证；如需撤销 access tokens 请另执行 revoke-all-access。' };
    auditLog('l4.' + act, { ...result }, { source: 'l4' }); return result;
  }
  if (act === 'revoke-all-access') {
    const before = pendingPairings(); await revokeAllTokens(); clearPairings();
    const result = { ...base, revoked: 'all access tokens revoked; pairing codes cleared', pairingsCleared: before, rootTokenRotated: false, rollback: '旧 access tokens 无法恢复；重新在本机签发 access tokens；主令牌仍有效。' };
    auditLog('l4.' + act, { ...result }, { source: 'l4' }); return result;
  }
  if (act === 'rotate-release-key') {
    const { rotateReleaseKey } = await import('./release-signing.js');
    const k = rotateReleaseKey();
    const result = { ...base, fingerprint: k.fingerprint, rotatedAt: k.createdAt, rollback: '旧发布签名公钥失效；用新公钥重新签名与分发。' };
    auditLog('l4.' + act, { ...result }, { source: 'l4' }); return result;
  }
  if (act === 'sign-release') {
    const { signReleasePayload } = await import('./release-signing.js');
    if (!payload || typeof payload !== 'object' || !Object.keys(payload).length) return { ok: false, status: 400, error: 'sign-release 需要 payload' };
    const signed = signReleasePayload(payload);
    const result = { ...base, signed };
    auditLog('l4.' + act, { ...base, payloadKeys: Object.keys(payload), signaturePrefix: String(signed.signature).slice(0, 16) }, { source: 'l4' }); return result;
  }
  if (act === 'clear-pairings') {
    const before = pendingPairings(); clearPairings();
    const result = { ...base, cleared: before, rollback: '配对码已清空，无法恢复；需要重新申请配对码。' };
    auditLog('l4.' + act, { ...result }, { source: 'l4' }); return result;
  }
  if (act === 'deny-pending-approvals') {
    const ap = await import('./approvals.js');
    const pending = ap.listPendingApprovals('');
    let denied = 0;
    for (const a of pending) { const r = ap.resolveApproval(a.id, { decision: 'deny' }, { conversationId: a.conversationId }); if (r?.ok) denied += 1; }
    const result = { ...base, denied, total: pending.length, rollback: '已拒绝的审批不能恢复为已批准；需要重新发起工具请求并由人重新审批。' };
    auditLog('l4.' + act, { ...result }, { source: 'l4' }); return result;
  }
  if (act === 'reset-permissions') {
    const pg = await import('./policy-gates.js');
    const ap = await import('./approvals.js');
    const previousGates = pg.readGatePolicies();
    const defaults = {}; for (const g of pg.GATE_NAMES) defaults[g] = pg.DEFAULT_GATE_POLICIES[g] || 'ask';
    pg.writeGatePolicies(defaults);
    ap.writePermissionsFile({ levels: ap.DEFAULT_PERMISSION_LEVELS, autoApprove: false });
    const result = { ...base, previousGates, gates: defaults, autoApprove: false, rollback: '用 previousGates 通过 /api/permissions/gates 恢复；autoApprove 默认关闭。' };
    auditLog('l4.' + act, { ...result }, { source: 'l4' }); return result;
  }
  if (act === 'rotate-l4-keys') {
    const { rotateL4Keys } = await import('./approval-envelope.js');
    const keys = rotateL4Keys();
    const result = { ...base, rotatedAt: Date.now(), publicKeyFingerprint: String(keys.publicKey || '').split('\n').filter(Boolean).slice(-2).join('').slice(0, 32), rollback: '旧 L4 密钥无法恢复；已签发但未使用的旧 envelope 全部失效；请用新公钥重新签名。' };
    auditLog('l4.' + act, { ...result }, { source: 'l4' }); return result;
  }
  if (act === 'freeze-outbound') {
    const pg = await import('./policy-gates.js');
    const previous = pg.readGatePolicies();
    pg.writeGatePolicies({ network: 'deny', browser: 'deny', mcp: 'deny', process: 'deny' });
    const result = { ...base, frozen: ['network', 'browser', 'mcp', 'process'], previousGates: previous, rollback: '确认安全事件后，用 /api/permissions/gates 或 writeGatePolicies 恢复 previousGates；不自动恢复。' };
    auditLog('l4.' + act, { ...result }, { source: 'l4' }); return result;
  }
  // disable-remote
  const cfg = loadConfig();
  await saveConfig({ app: { ...(cfg.app || {}), remoteAccess: false, host: '127.0.0.1' } });
  const result = { ...base, remoteAccess: false, host: '127.0.0.1', envRemoteOverride: process.env.WH_REMOTE_ACCESS === '1' ? 'WH_REMOTE_ACCESS=1 会在重启后继续强制远程访问；请先移除该环境变量' : '', rollback: '本机改回 config.app.host 或通过 /api/remote/enable 重新开启；先确认安全事件已处理。' };
  auditLog('l4.' + act, { ...result }, { source: 'l4' }); return result;
}
