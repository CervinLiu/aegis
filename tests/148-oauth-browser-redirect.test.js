// OAuth 浏览器回调：redirect=1 -> 302 到 connectors 页面
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startTestServer, apiFetch } from './helpers.js';
test('OAuth callback redirect=1', async (t) => {
  const mock = http.createServer((req,res)=>{let raw='';req.on('data',(c)=>raw+=c);req.on('end',()=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({access_token:'at',refresh_token:'rt',expires_in:3600}));});});
  await new Promise((r)=>mock.listen(0,'127.0.0.1',r)); mock.unref();
  const s = await startTestServer({ WH_ALLOW_PRIVATE_FETCH:'1' }); t.after(async()=>{mock.close();await s.stop();});
  const base=`http://127.0.0.1:${mock.address().port}`;
  await apiFetch(s, '/api/connector-hub/install', { method:'POST', body:JSON.stringify({ id:'oauth2' }) }); await apiFetch(s, '/api/connector-hub/oauth2/enable', { method:'POST', body:'{}' });
  let r = await apiFetch(s, '/api/connector-hub/oauth2/oauth/start', { method:'POST', body:JSON.stringify({ authUrl:base+'/a', tokenUrl:base+'/t', clientId:'c', redirectUri:'http://127.0.0.1/cb' }) });
  const state = r.data.state;
  const resp = await fetch(`${s.url}/api/connector-hub/oauth2/oauth/callback?code=c1&state=${state}&redirect=1`, { headers: { 'X-WH-Token': s.token }, redirect:'manual' });
  assert.ok([302,303].includes(resp.status), '应重定向，实际 '+resp.status);
  assert.match(resp.headers.get('location') || '', /\/connectors\.html\?connected=1/);
});
