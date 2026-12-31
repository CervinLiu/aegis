// mock 模型原生 3D：模型第一轮调用 model_3d_save，真实落盘注册并用 three 预览
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { useIsolatedEnv } from './helpers.js';
const iso = useIsolatedEnv('wh-native3d-');
process.on('exit', () => iso.cleanup());
function startMock(handler){const reqs=[];const srv=http.createServer((req,res)=>{let raw='';req.on('data',(c)=>raw+=c);req.on('end',async()=>{let b={};try{b=JSON.parse(raw||'{}');}catch{}reqs.push(b);const out=await handler(b,reqs.length);res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8'});if(out.toolCalls){res.write(`data: ${JSON.stringify({choices:[{delta:{tool_calls:out.toolCalls.map((c,i)=>({index:i,id:c.id||'c'+i,type:'function',function:{name:c.name,arguments:JSON.stringify(c.args||{})}}))},finish_reason:null}]})}\n\n`);res.write(`data: ${JSON.stringify({choices:[{delta:{},finish_reason:'tool_calls'}]})}\n\n`);}else{res.write(`data: ${JSON.stringify({choices:[{delta:{content:out.content||''},finish_reason:null}]})}\n\n`);res.write(`data: ${JSON.stringify({choices:[{delta:{},finish_reason:'stop'}],usage:{prompt_tokens:1,completion_tokens:1}})}\n\n`);}res.end('data: [DONE]\n\n');});});return new Promise((resolve)=>srv.listen(0,'127.0.0.1',()=>{srv.unref();resolve({srv,reqs,baseUrl:`http://127.0.0.1:${srv.address().port}/v1`});}));}
test('mock 模型原生 3D：调用 model_3d_save → 落盘/注册/预览', async () => {
  const glb = Buffer.from('glTF\x02\x00\x00\x00native-e2e-glb');
  const mock = await startMock(async (body, n) => {
    if (n === 1) return { toolCalls: [{ id: 'glb1', name: 'model_3d_save', args: { path: 'workspace/native.glb', format: 'glb', base64: glb.toString('base64'), name: 'native.glb' } }] };
    const toolMsg = (body.messages || []).find((m) => m.role === 'tool');
    return { content: 'NATIVE-3D-OK ' + String(toolMsg?.content || '').includes('glb') };
  });
  const { saveConfig } = await import('../server/config.js');
  const store = await import('../server/store.js');
  const { runAgentTurn } = await import('../server/agent.js');
  const { listArtifacts3d, buildArtifact3dPreviewHtml } = await import('../server/kernel/artifacts3d.js');
  await saveConfig({ llm: { provider: 'custom', protocol: 'openai', baseUrl: mock.baseUrl, apiKey: 'k', model: 'mock', capabilities: { modalities: ['text', '3d'], native3d: true } }, agent: { planMode: false, autoApprove: true } });
  const conv = await store.createConversation({ title: 'native3d' });
  const msg = await runAgentTurn({ conversation: conv, content: '生成一个 GLB 模型', attachments: [], emit: () => {} });
  assert.match(String(msg.content), /NATIVE-3D-OK true/);
  const list = await listArtifacts3d(20);
  const art = list.find((a) => a.name === 'native.glb');
  assert.ok(art, '应注册 native.glb');
  assert.equal(art.format, 'glb');
  assert.equal(art.preview, 'threejs');
  const html = await buildArtifact3dPreviewHtml(art);
  assert.match(html, /GLTFLoader/);
  assert.equal(mock.reqs.length, 2, '应经过工具调用后第二轮回复');
  mock.srv.close();
});
