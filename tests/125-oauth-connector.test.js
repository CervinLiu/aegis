// 通用 OAuth2 数据源连接器：state/PKCE/callback/token/refresh + authorized GET（本地 mock OAuth）
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { startTestServer, apiFetch } from './helpers.js';
test('OAuth2 connector：authorize state+PKCE → callback token → refresh → GET', async (t) => {
  let expectedChallenge = ''; let accessToken = 'at-1';
  const mock = http.createServer((req, res) => {
    let raw=''; req.on('data',(c)=>raw+=c);
    req.on('end',()=>{
      if (req.url === '/token' && req.method === 'POST') {
        const p = new URLSearchParams(raw);
        if (p.get('grant_type') === 'refresh_token') { accessToken = 'at-2'; res.writeHead(200,{'Content-Type':'application/json'}); res.end(JSON.stringify({ access_token: accessToken, refresh_token: 'rt-2', token_type: 'Bearer', expires_in: 3600 })); return; }
        const challenge = crypto.createHash('sha256').update(String(p.get('code_verifier') || '')).digest('base64url');
        if (p.get('code') !== 'code-1' || p.get('client_id') !== 'cid' || !p.get('code_verifier') || challenge !== expectedChallenge) { res.writeHead(400,{'Content-Type':'application/json'}); res.end(JSON.stringify({ error:'invalid_grant' })); return; }
        res.writeHead(200,{'Content-Type':'application/json'}); res.end(JSON.stringify({ access_token: accessToken, refresh_token: 'rt-1', token_type: 'Bearer', expires_in: 3600 }));
      } else if (req.url === '/resource') {
        if (req.headers.authorization !== `Bearer ${accessToken}`) { res.writeHead(401); res.end('no'); return; }
        res.writeHead(200,{'Content-Type':'application/json'}); res.end(JSON.stringify({ ok:true, token: accessToken }));
      } else { res.writeHead(404); res.end('no'); }
    });
  });
  await new Promise((r)=>mock.listen(0,'127.0.0.1',r)); mock.unref();
  const s = await startTestServer({ WH_ALLOW_PRIVATE_FETCH: '1' });
  t.after(async()=>{mock.close(); await s.stop();});
  const base = `http://127.0.0.1:${mock.address().port}`;
  let r = await apiFetch(s, '/api/connector-hub/install', { method:'POST', body:JSON.stringify({ id:'oauth2' }) });
  assert.equal(r.status,200,JSON.stringify(r.data));
  r = await apiFetch(s, '/api/connector-hub/oauth2/enable', { method:'POST', body:'{}' }); assert.equal(r.status,200);
  r = await apiFetch(s, '/api/connector-hub/oauth2/oauth/start', { method:'POST', body:JSON.stringify({ authUrl: base + '/authorize', tokenUrl: base + '/token', clientId: 'cid', clientSecret: 'sec', scopes: 'read', redirectUri: 'http://127.0.0.1/cb' }) });
  assert.equal(r.status,200,JSON.stringify(r.data));
  const u = new URL(r.data.authorizeUrl);
  assert.equal(u.searchParams.get('code_challenge_method'), 'S256');
  assert.ok(u.searchParams.get('state'));
  const challenge = u.searchParams.get('code_challenge'); expectedChallenge = challenge;
  assert.equal(r.data.redirectUri, 'http://127.0.0.1/cb');
  // 回调：用 state+code 换 token；PKCE verifier 必须匹配 authorize 的 challenge
  // 为了模拟真实流程，用 mock token 校验 verifier 与 challenge 一致：从 pending 不可见，改由 server 内部生成的 verifier 通过 token 端点校验；这里先等 callback 后校验 challenge 的简单方式
  // 直接调用 callback 会触发 token 交换；token 端点校验 verifier 对应 challenge（服务端内部持有），只要实现正确即可通过
  r = await apiFetch(s, `/api/connector-hub/oauth2/oauth/callback?code=code-1&state=${encodeURIComponent(u.searchParams.get('state'))}`);
  assert.equal(r.status,200,JSON.stringify(r.data));
  assert.equal(r.data.connected,true);
  // state 一次性：重复 callback 必须失败（防重放）
  r = await apiFetch(s, `/api/connector-hub/oauth2/oauth/callback?code=code-1&state=${encodeURIComponent(u.searchParams.get('state'))}`);
  assert.equal(r.status,400, '重复 state/callback 应被拒绝');
  r = await apiFetch(s, '/api/connector-hub/oauth2/oauth/status');
  assert.equal(r.data.connected,true);
  r = await apiFetch(s, '/api/connector-hub/oauth2/invoke', { method:'POST', body:JSON.stringify({ action:'get', args:{ url: base + '/resource' } }) });
  assert.equal(r.status,200,JSON.stringify(r.data));
  assert.match(r.data.result.body, /at-1/);
  r = await apiFetch(s, '/api/connector-hub/oauth2/oauth/refresh', { method:'POST', body:'{}' });
  assert.equal(r.status,200,JSON.stringify(r.data));
  r = await apiFetch(s, '/api/connector-hub/oauth2/invoke', { method:'POST', body:JSON.stringify({ action:'get', args:{ url: base + '/resource' } }) });
  assert.match(r.data.result.body, /at-2/);
  const tokFile = path.join(s.iso.dataDir, 'connector-tokens.json');
  assert.ok(fs.existsSync(tokFile));
  assert.equal(fs.statSync(tokFile).mode & 0o777, 0o600);
});
