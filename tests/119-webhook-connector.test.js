// 真实本地 HTTP Webhook ExternalConnector：install/enable/invoke/auth/SSRF/审计
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startTestServer, apiFetch } from './helpers.js';
test('Webhook ExternalConnector：真实 HTTP POST、token 授权、SSRF/file URL 拒绝', async (t) => {
  const got = [];
  const hook = http.createServer((req, res) => { let raw=''; req.on('data',(c)=>raw+=c); req.on('end',()=>{ got.push({ auth: req.headers.authorization, body: raw }); res.writeHead(200,{'Content-Type':'application/json'}); res.end(JSON.stringify({ ok:true, received: JSON.parse(raw||'{}').text })); }); });
  await new Promise((r)=>hook.listen(0,'127.0.0.1',r)); hook.unref();
  const s = await startTestServer({ WH_ALLOW_PRIVATE_FETCH: '1' });
  t.after(async()=>{ hook.close(); await s.stop(); });
  let r = await apiFetch(s, '/api/connector-hub/install', { method: 'POST', body: JSON.stringify({ id: 'webhook' }) });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.connector.auth.type, 'apiKey');
  r = await apiFetch(s, '/api/connector-hub/webhook/enable', { method: 'POST', body: '{}' });
  assert.equal(r.status, 200);
  const url = `http://127.0.0.1:${hook.address().port}/hook`;
  r = await apiFetch(s, '/api/connector-hub/webhook/invoke', { method: 'POST', body: JSON.stringify({ action: 'send', args: { url, text: 'hello-webhook', token: 'secret-token' } }) });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.result.status, 200);
  assert.match(r.data.result.body, /hello-webhook/);
  assert.equal(got.length, 1);
  assert.equal(got[0].auth, 'Bearer secret-token');
  r = await apiFetch(s, '/api/connector-hub/webhook/invoke', { method: 'POST', body: JSON.stringify({ action: 'send', args: { url, text: 'no-token' } }) });
  assert.equal(r.status, 400, '无 token 不应调用');
  r = await apiFetch(s, '/api/connector-hub/webhook/invoke', { method: 'POST', body: JSON.stringify({ action: 'send', args: { url: 'file:///etc/passwd', text: 'x', token: 't' } }) });
  assert.equal(r.status, 400, 'file URL 应被 SSRF 拒绝');
});
