// provider 特化：Notion Basic+JSON、Feishu JSON 嵌套 data、刷新
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startTestServer, apiFetch } from './helpers.js';
test('OAuth provider 特化：Notion/Feishu token 请求与嵌套响应', async (t) => {
  let notionAuth = ''; let notionJson = null; let feishuJson = null;
  const mock = http.createServer((req,res)=>{let raw='';req.on('data',(c)=>raw+=c);req.on('end',()=>{ if(req.url==='/notion/token'){notionAuth=req.headers.authorization||'';notionJson=JSON.parse(raw||'{}');res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({access_token:'notion-at',refresh_token:'notion-rt',token_type:'bearer',expires_in:3600}));} else if(req.url==='/feishu/token'){feishuJson=JSON.parse(raw||'{}');res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({code:0,data:{access_token:'feishu-at',refresh_token:'feishu-rt',expires_in:7200}}));} else {res.writeHead(404);res.end('no');}});});
  await new Promise((r)=>mock.listen(0,'127.0.0.1',r)); mock.unref();
  const s=await startTestServer({WH_ALLOW_PRIVATE_FETCH:'1'}); t.after(async()=>{mock.close();await s.stop();});
  const base=`http://127.0.0.1:${mock.address().port}`;
  await apiFetch(s,'/api/connector-hub/install',{method:'POST',body:JSON.stringify({id:'oauth2'})}); await apiFetch(s,'/api/connector-hub/oauth2/enable',{method:'POST',body:'{}'});
  let r=await apiFetch(s,'/api/connector-hub/oauth2/oauth/start',{method:'POST',body:JSON.stringify({provider:'notion',authUrl:base+'/a',tokenUrl:base+'/notion/token',clientId:'cid',clientSecret:'sec',redirectUri:'http://127.0.0.1/cb'})});
  assert.equal(r.status,200,JSON.stringify(r.data)); let st=r.data.state;
  r=await apiFetch(s,`/api/connector-hub/oauth2/oauth/callback?code=n1&state=${st}`); assert.equal(r.status,200,JSON.stringify(r.data));
  assert.match(notionAuth,/^Basic /); assert.equal(notionJson.grant_type,'authorization_code'); assert.equal(notionJson.code,'n1');
  r=await apiFetch(s,'/api/connector-hub/oauth2/oauth/status'); assert.equal(r.data.connected,true);
  r=await apiFetch(s,'/api/connector-hub/oauth2/oauth/refresh',{method:'POST',body:'{}'}); assert.equal(r.status,200,JSON.stringify(r.data));
  // 重新连接 Feishu，验证嵌套 data
  r=await apiFetch(s,'/api/connector-hub/oauth2/oauth/start',{method:'POST',body:JSON.stringify({provider:'feishu',authUrl:base+'/a',tokenUrl:base+'/feishu/token',clientId:'cid',clientSecret:'sec',redirectUri:'http://127.0.0.1/cb'})});
  st=r.data.state; r=await apiFetch(s,`/api/connector-hub/oauth2/oauth/callback?code=f1&state=${st}`); assert.equal(r.status,200,JSON.stringify(r.data));
  assert.equal(feishuJson.grant_type,'authorization_code');
  r=await apiFetch(s,'/api/connector-hub/oauth2/oauth/status'); assert.equal(r.data.connected,true);
});
