// L4 具体本地动作：lockdown（撤销所有会话令牌/配对码/主令牌轮换 + 关闭远程 + 二次确认 + 审计）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startTestServer, apiFetch } from './helpers.js';

test('L4 lockdown：二次确认、撤销全部令牌、清配对码、关远程、主令牌轮换、审计', async (t) => {
  const s = await startTestServer({ AEGIS_SAFE_MODE: '0' });
  t.after(() => s.stop());
  // 先开启远程（保存配置）并签发 editor + 配对码
  let r = await apiFetch(s, '/api/remote/enable', { method: 'POST', body: JSON.stringify({ host: '0.0.0.0' }) });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  r = await apiFetch(s, '/api/access-tokens', { method: 'POST', body: JSON.stringify({ name: 'lockdown-editor', role: 'editor' }) });
  const editor = r.data.token;
  r = await apiFetch(s, '/api/remote/pairing', { method: 'POST', body: JSON.stringify({ role: 'editor' }) });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  r = await apiFetch(s, '/api/remote/status');
  assert.equal(r.data.remoteAccess, true);
  assert.ok(r.data.pairings >= 1);
  // 申请挑战；错误短语不执行（挑战仍可用于正确短语）
  r = await apiFetch(s, '/api/l4/lockdown/challenge', { method: 'POST', body: '{}' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const { challengeId, phrase } = r.data;
  assert.match(phrase, /^LOCKDOWN-/);
  r = await apiFetch(s, '/api/l4/lockdown', { method: 'POST', body: JSON.stringify({ challengeId, phrase: 'WRONG' }) });
  assert.equal(r.status, 403);
  // 正确短语执行
  r = await apiFetch(s, '/api/l4/lockdown', { method: 'POST', body: JSON.stringify({ challengeId, phrase }) });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.risk, 'L4');
  assert.equal(r.data.reauthRequired, true);
  assert.equal(r.data.remoteAccess, false);
  assert.match(r.data.rollback, /旧令牌无法恢复/);
  // 旧 admin 主令牌立即失效
  let resp = await fetch(`${s.url}/api/health`, { headers: { 'X-WH-Token': s.token } });
  assert.equal(resp.status, 401);
  // 旧 editor 令牌失效
  resp = await fetch(`${s.url}/api/health`, { headers: { 'X-WH-Token': editor } });
  assert.equal(resp.status, 401);
  // 新主令牌（文件）可用；远程已关、配对码清零
  const newToken = fs.readFileSync(path.join(s.iso.dataDir, 'auth-token'), 'utf8').trim();
  assert.notEqual(newToken, s.token);
  r = await apiFetch({ ...s, token: newToken }, '/api/health');
  assert.equal(r.status, 200);
  r = await apiFetch({ ...s, token: newToken }, '/api/remote/status');
  assert.equal(r.data.remoteAccess, false);
  assert.equal(r.data.pairings, 0);
  // 挑战一次性
  r = await apiFetch({ ...s, token: newToken }, '/api/l4/lockdown', { method: 'POST', body: JSON.stringify({ challengeId, phrase }) });
  assert.equal(r.status, 400);
  // 审计日志有记录
  const auditFile = path.join(s.iso.workspaceRoot, 'logs', 'computer-actions.jsonl');
  const audit = fs.readFileSync(auditFile, 'utf8');
  assert.match(audit, /l4\.lockdown/);
  assert.match(audit, /l4\.lockdown\.challenge/);
});
