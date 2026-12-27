// ConnectorHub 协议 v0 + mock echo connector 全生命周期（真实 OAuth 仍为 C）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startTestServer, apiFetch } from './helpers.js';

test('ConnectorHub：install/enable/health/invoke/disable/uninstall + audit + OAuth fail-closed', async (t) => {
  const s = await startTestServer({ AEGIS_SAFE_MODE: '1' });
  t.after(() => s.stop());
  let r = await apiFetch(s, '/api/connector-hub');
  assert.equal(r.status, 200);
  assert.ok(r.data.connectors.some((c) => c.id === 'echo' && c.available && !c.installed));
  // 安装
  r = await apiFetch(s, '/api/connector-hub/install', { method: 'POST', body: JSON.stringify({ id: 'echo' }) });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.connector.installed, true);
  assert.equal(r.data.connector.enabled, false);
  // 未启用不能 invoke
  r = await apiFetch(s, '/api/connector-hub/echo/invoke', { method: 'POST', body: JSON.stringify({ action: 'echo', args: { text: 'hi' } }) });
  assert.equal(r.status, 400);
  // 启用 + 健康 + 端到端 echo
  r = await apiFetch(s, '/api/connector-hub/echo/enable', { method: 'POST', body: '{}' });
  assert.equal(r.status, 200);
  r = await apiFetch(s, '/api/connector-hub/echo/health');
  assert.equal(r.status, 200);
  assert.equal(r.data.healthy, true);
  r = await apiFetch(s, '/api/connector-hub/echo/invoke', { method: 'POST', body: JSON.stringify({ action: 'echo', args: { text: 'hello-hub' } }) });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.result.text, 'hello-hub');
  // 禁用后拒绝 invoke
  r = await apiFetch(s, '/api/connector-hub/echo/disable', { method: 'POST', body: '{}' });
  assert.equal(r.status, 200);
  r = await apiFetch(s, '/api/connector-hub/echo/invoke', { method: 'POST', body: JSON.stringify({ action: 'echo', args: { text: 'x' } }) });
  assert.equal(r.status, 400);
  // 卸载
  r = await apiFetch(s, '/api/connector-hub/echo', { method: 'DELETE' });
  assert.equal(r.status, 200);
  r = await apiFetch(s, '/api/connector-hub');
  assert.ok(r.data.connectors.find((c) => c.id === 'echo').installed === false);
  // manifest 校验：OAuth2 mock 可以安装，但真实 invoke 明确拒绝
  r = await apiFetch(s, '/api/connector-hub/install', { method: 'POST', body: JSON.stringify({ manifest: { id: 'mock-oauth', name: 'Mock OAuth', version: '1.0.0', kind: 'connector', auth: { type: 'oauth2', scopes: ['read'] }, tools: [{ name: 'read', risk: 'L0' }], permissions: ['network.outbound'], health: { type: 'http' }, configSchema: {} } }) });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  await apiFetch(s, '/api/connector-hub/mock-oauth/enable', { method: 'POST', body: '{}' });
  r = await apiFetch(s, '/api/connector-hub/mock-oauth/invoke', { method: 'POST', body: JSON.stringify({ action: 'read', args: {} }) });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /OAuth2/);
  // 审计
  const audit = fs.readFileSync(path.join(s.iso.workspaceRoot, 'logs', 'computer-actions.jsonl'), 'utf8');
  for (const a of ['connector.install', 'connector.enable', 'connector.health', 'connector.invoke', 'connector.disable', 'connector.uninstall']) assert.match(audit, new RegExp(a.replace('.', '\\.')));
});
