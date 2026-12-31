// OAuth provider 预设：GitHub/Google/Notion/Feishu 端点与 scope；真实凭证仍外部
import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, apiFetch } from './helpers.js';
test('OAuth provider 预设：端点/scope 可选，不包含真实凭证', async (t) => {
  const s = await startTestServer(); t.after(() => s.stop());
  let r = await apiFetch(s, '/api/connector-hub/oauth/providers');
  assert.equal(r.status,200);
  for (const p of ['github','google','notion','feishu']) assert.ok(r.data.providers[p], '缺少 ' + p);
  assert.match(r.data.providers.github.authUrl, /github\.com\/login\/oauth\/authorize/);
  r = await apiFetch(s, '/api/connector-hub/install', { method:'POST', body:JSON.stringify({ id:'oauth2' }) }); assert.equal(r.status,200);
  await apiFetch(s, '/api/connector-hub/oauth2/enable', { method:'POST', body:'{}' });
  r = await apiFetch(s, '/api/connector-hub/oauth2/oauth/start', { method:'POST', body:JSON.stringify({ provider:'github', clientId:'cid', redirectUri:'http://127.0.0.1/cb' }) });
  assert.equal(r.status,200,JSON.stringify(r.data));
  const u = new URL(r.data.authorizeUrl);
  assert.equal(u.origin + u.pathname, 'https://github.com/login/oauth/authorize');
  assert.match(u.searchParams.get('scope'), /read:user/);
});
