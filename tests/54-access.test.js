// v0.9.6 企业治理基础：访问令牌角色、每日额度、吊销、审计导出
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startTestServer, apiFetch } from './helpers.js';

test('访问令牌/角色：admin/editor/viewer、每日请求上限、吊销与哈希存储、审计导出', async (t) => {
  const s = await startTestServer();
  t.after(() => s.stop());
  const call = async (token, pathname, opts = {}) => {
    const resp = await fetch(`${s.url}${pathname}`, { method: opts.method || 'GET', headers: { 'X-WH-Token': token, ...(opts.body ? { 'Content-Type': 'application/json' } : {}) }, body: opts.body ? JSON.stringify(opts.body) : undefined });
    let data = null; try { data = await resp.json(); } catch { /* ignore */ }
    return { status: resp.status, data };
  };
  // 主令牌仍是 admin
  let r = await apiFetch(s, '/api/access-tokens');
  assert.equal(r.status, 200, JSON.stringify(r.data));
  // 创建 viewer / editor / editor-limit
  const v = await apiFetch(s, '/api/access-tokens', { method: 'POST', body: JSON.stringify({ name: '视图观众', role: 'viewer', requestLimitPerDay: 0 }) });
  assert.equal(v.status, 200, JSON.stringify(v.data));
  assert.match(v.data.token, /^wh_/);
  const e = await apiFetch(s, '/api/access-tokens', { method: 'POST', body: JSON.stringify({ name: '编辑', role: 'editor' }) });
  assert.equal(e.status, 200);
  const lim = await apiFetch(s, '/api/access-tokens', { method: 'POST', body: JSON.stringify({ name: '限额', role: 'viewer', requestLimitPerDay: 1 }) });
  assert.equal(lim.status, 200);
  // viewer 只读
  r = await call(v.data.token, '/api/health');
  assert.equal(r.status, 200);
  r = await call(v.data.token, '/api/conversations', { method: 'POST', body: { title: 'x' } });
  assert.equal(r.status, 403);
  assert.match(r.data.error, /只读/);
  // editor 可写普通 API，但不能管理令牌/修改安全配置
  r = await call(e.data.token, '/api/conversations', { method: 'POST', body: { title: 'editor-created' } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  r = await call(e.data.token, '/api/access-tokens');
  assert.equal(r.status, 403);
  r = await call(e.data.token, '/api/access-tokens', { method: 'POST', body: { name: 'x', role: 'viewer' } });
  assert.equal(r.status, 403);
  // 额度：第一个请求成功，第二个 429；其他令牌不受影响
  r = await call(lim.data.token, '/api/health');
  assert.equal(r.status, 200);
  r = await call(lim.data.token, '/api/health');
  assert.equal(r.status, 429, JSON.stringify(r.data));
  r = await call(v.data.token, '/api/health');
  assert.equal(r.status, 200);
  // 列表不泄露 token 明文/hash；文件只存哈希
  const list = await apiFetch(s, '/api/access-tokens');
  assert.equal(list.status, 200);
  const listText = JSON.stringify(list.data);
  assert.ok(!listText.includes(v.data.token), '列表不得含 token 明文');
  assert.ok(!listText.includes(e.data.token));
  const file = path.join(s.iso.dataDir, 'access-tokens.json');
  const raw = fs.readFileSync(file, 'utf8');
  assert.ok(!raw.includes(v.data.token), '磁盘不得存明文 token');
  assert.ok(!raw.includes(e.data.token));
  assert.match(raw, /"hash"/);
  assert.match(raw, /"requestsToday"/.test(raw) ? /.*/ : /"tokens"/);
  // 吊销
  r = await call(e.data.token, '/api/conversations');
  assert.equal(r.status, 200);
  const rev = await apiFetch(s, `/api/access-tokens/${e.data.id}`, { method: 'DELETE' });
  assert.equal(rev.status, 200, JSON.stringify(rev.data));
  r = await call(e.data.token, '/api/conversations');
  assert.equal(r.status, 401);
  // 审计导出
  r = await apiFetch(s, '/api/audit/export?limit=10');
  assert.equal(r.status, 200);
  assert.equal(typeof r.data.count, 'number');
});
