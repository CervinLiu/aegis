// AgentGroup 多成员多轮群聊：提及/线程/有限轮次/群审
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startTestServer, apiFetch } from './helpers.js';
test('AgentGroup 多轮群聊：2 成员×2 轮，群线程与 @mention 可见', async (t) => {
  const mock = http.createServer((req, res) => {
    let raw=''; req.on('data',(c)=>raw+=c);
    req.on('end',()=>{
      let b={}; try{b=JSON.parse(raw||'{}');}catch{}
      const sys=(b.messages||[]).find((m)=>m.role==='system')?.content||'';
      const groupId=(/群组ID: (grp_[a-z0-9]+)/.exec(sys)||[])[1]||'';
      const member=(/你是成员 ([a-z0-9_-]+)/.exec(sys)||[])[1]||'m';
      const round=(/第 (\d+)\/(\d+) 轮/.exec(sys)||[])[1]||'?';
      const hasTool=(b.messages||[]).some((m)=>m.role==='tool');
      res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8'});
      if(!hasTool && groupId){res.write('data: '+JSON.stringify({choices:[{delta:{tool_calls:[{index:0,id:'gm',type:'function',function:{name:'group_send_message',arguments:JSON.stringify({groupId,content:`${member} 第${round}轮：同意方案，@bob 请补充`,mentions:['bob']})}}]},finish_reason:null}]})+'\n\n');res.write('data: '+JSON.stringify({choices:[{delta:{},finish_reason:'tool_calls'}]})+'\n\n');}
      else{res.write('data: '+JSON.stringify({choices:[{delta:{content:`${member} 第${round}轮结论：方案通过`},finish_reason:null}]})+'\n\n');res.write('data: '+JSON.stringify({choices:[{delta:{},finish_reason:'stop'}],usage:{prompt_tokens:2,completion_tokens:2}})+'\n\n');}
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise((r)=>mock.listen(0,'127.0.0.1',r)); mock.unref();
  const s = await startTestServer(); t.after(async()=>{mock.close(); await s.stop();});
  let r = await apiFetch(s, '/api/config', { method:'POST', body:JSON.stringify({ llm:{provider:'custom',protocol:'openai',baseUrl:`http://127.0.0.1:${mock.address().port}/v1`,apiKey:'k',model:'mock'}, agent:{planMode:false,autoApprove:true} }) });
  assert.equal(r.status,200);
  r = await apiFetch(s, '/api/groups', { method:'POST', body:JSON.stringify({ name:'群聊组', members:[{name:'alice'},{name:'bob'}], maxMessages:60 }) });
  const g = r.data.group;
  r = await apiFetch(s, `/api/groups/${g.id}/chat`, { method:'POST', body:JSON.stringify({ prompt:'请讨论接口并达成结论', rounds:2 }) });
  assert.equal(r.status,200,JSON.stringify(r.data));
  assert.equal(r.data.ok,true);
  assert.equal(r.data.rounds,2);
  assert.equal(r.data.transcript.length,4);
  assert.ok(r.data.transcript.some((x)=>x.member==='alice'));
  assert.ok(r.data.transcript.some((x)=>x.member==='bob'));
  assert.ok(r.data.messages.some((m)=>m.sender==='alice' && Array.isArray(m.mentions) && m.mentions.includes('bob')), '应保留 @mention');
  assert.ok(r.data.messages.some((m)=>m.content.includes('第2轮')), '应有第二轮发言');
  assert.ok(r.data.review && typeof r.data.review === 'object');
});
