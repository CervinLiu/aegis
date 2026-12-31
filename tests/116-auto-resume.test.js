// kill -9 自动恢复：启动扫描 checkpoint 并自动续跑（skipUserTurn）
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { useIsolatedEnv } from './helpers.js';
const iso = useIsolatedEnv('wh-autoresume-');
process.on('exit', () => iso.cleanup());
function startMock(handler){const reqs=[];const srv=http.createServer((req,res)=>{let raw='';req.on('data',(c)=>raw+=c);req.on('end',async()=>{let b={};try{b=JSON.parse(raw||'{}');}catch{}reqs.push(b);const out=await handler(b,reqs.length);res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8'});res.write(`data: ${JSON.stringify({choices:[{delta:{content:out.content||''},finish_reason:null}]})}\n\n`);res.write(`data: ${JSON.stringify({choices:[{delta:{},finish_reason:'stop'}],usage:{prompt_tokens:1,completion_tokens:1}})}\n\n`);res.end('data: [DONE]\n\n');});});return new Promise((resolve)=>srv.listen(0,'127.0.0.1',()=>{srv.unref();resolve({srv,reqs,baseUrl:`http://127.0.0.1:${srv.address().port}/v1`});}));}
test('启动自动恢复：pending checkpoint 自动续跑并清除，不重复用户消息', async () => {
  const mock = await startMock(async (body) => {
    const isResume = (body.messages||[]).some((m)=>m.role==='system' && String(m.content||'').includes('自动续跑'));
    return { content: isResume ? 'AUTO-RESUMED-OK' : 'normal' };
  });
  const { saveConfig } = await import('../server/config.js');
  const store = await import('../server/store.js');
  const { writeCheckpoint, readCheckpoint } = await import('../server/p0/checkpoint.js');
  const { autoResumePending } = await import('../server/p0/auto-resume.js');
  await saveConfig({ llm: { provider: 'custom', protocol: 'openai', baseUrl: mock.baseUrl, apiKey: 'k', model: 'm' }, agent: { planMode: false, autoApprove: true } });
  const conv = await store.createConversation({ title: 'auto-resume' });
  store.appendUserTurn(conv, { content: 'original-task' });
  await store.saveConversation(conv);
  await writeCheckpoint(conv.id, { status: 'running', round: 1, maxRounds: 12, lastUserContent: 'original-task', lastTool: 'write_text_file', note: 'killed' });
  const r = await autoResumePending({ max: 5 });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.resumed, 1);
  const cp = await readCheckpoint(conv.id);
  assert.equal(cp, null, '续跑成功后应清除 checkpoint');
  const final = await store.getConversation(conv.id);
  const users = (final.messages || []).filter((m) => m.role === 'user').map((m) => String(m.content || ''));
  assert.equal(users.filter((x) => x === 'original-task').length, 1, '自动续跑不得重复用户消息');
  assert.ok((final.llm || []).some((m) => m.role === 'assistant' && String(m.content || '').includes('AUTO-RESUMED-OK')));
  mock.srv.close();
});
