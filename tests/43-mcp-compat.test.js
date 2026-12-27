// P1 MCP 规范兼容：分页、list_changed 通知刷新、tool annotations 风险分层、HTTP 认证头、取消、denyTools、elicitation 安全回复
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { useIsolatedEnv, sleep } from './helpers.js';

const iso = useIsolatedEnv('wh-mcp-');
process.on('exit', () => iso.cleanup());

test('MCP 兼容：分页/annotations/denyTools/list_changed/取消/elicitation', async (t) => {
  const dir = path.join(iso.base, 'mcp-mock');
  fs.mkdirSync(dir, { recursive: true });
  const script = path.join(dir, 'server.js');
  fs.writeFileSync(script, `let buf = '';
let phase = 0;
let pendingElicit = null;
process.stdin.on('data', (d) => {
  buf += d;
  let idx;
  while ((idx = buf.indexOf('\\n')) >= 0) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (!line) continue;
    let msg;
    try { msg = JSON.parse(line); } catch { continue; }
    handle(msg);
  }
});
function send(obj) { process.stdout.write(JSON.stringify(obj) + '\\n'); }
function toolsPage(cursor) {
  if (cursor === 'p2') return { tools: [{ name: 'plain', description: '普通工具', inputSchema: { type: 'object', properties: {} } }, { name: 'slow', description: '慢工具', inputSchema: { type: 'object', properties: {} } }, { name: 'elicit', description: '请求输入', inputSchema: { type: 'object', properties: {} } }] };
  return { tools: [
    { name: 'read_only', description: '只读工具', annotations: { readOnlyHint: true, destructiveHint: false }, inputSchema: { type: 'object', properties: {} } },
    { name: 'destructive', description: '破坏性工具', annotations: { destructiveHint: true }, inputSchema: { type: 'object', properties: {} } },
    { name: 'denied', description: '被配置拒绝的工具', annotations: { readOnlyHint: true }, inputSchema: { type: 'object', properties: {} } },
    ...(phase >= 1 ? [{ name: 'fresh', description: '通知后新增工具', inputSchema: { type: 'object', properties: {} } }] : []),
  ], nextCursor: 'p2' };
}
function handle(msg) {
  if (msg.method === 'initialize') {
    send({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: (msg.params && msg.params.protocolVersion) || '2025-06-18', capabilities: { tools: { listChanged: true } }, serverInfo: { name: 'mock-mcp-compat', version: '1.0.0' } } });
    return;
  }
  if (msg.method === 'notifications/initialized') return;
  if (msg.method === 'tools/list') {
    send({ jsonrpc: '2.0', id: msg.id, result: toolsPage(msg.params && msg.params.cursor) });
    return;
  }
  if (msg.method === 'tools/call') {
    const name = msg.params && msg.params.name;
    if (name === 'slow') {
      setTimeout(() => { try { send({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: 'slow-done' }], isError: false } }); } catch {} }, 5000);
      return;
    }
    if (name === 'elicit') {
      pendingElicit = msg.id;
      send({ jsonrpc: '2.0', id: 'el-1', method: 'elicitation/create', params: { message: '请提供名字', requestedSchema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] } } });
      return;
    }
    if (name === 'read_only') {
      phase = 1;
      send({ jsonrpc: '2.0', method: 'notifications/tools/list_changed' });
      setTimeout(() => send({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: 'read-ok' }], isError: false } }), 100);
      return;
    }
    send({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: 'call:' + name }], isError: false } });
    return;
  }
  // 客户端对 elicitation/create 的响应
  if (msg.id === 'el-1' && msg.result && pendingElicit != null) {
    const callId = pendingElicit;
    pendingElicit = null;
    send({ jsonrpc: '2.0', id: callId, result: { content: [{ type: 'text', text: 'elicitation:' + JSON.stringify(msg.result) }], isError: false } });
    return;
  }
  if (msg.id != null) send({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'Method not found' } });
}
`, 'utf8');

  const mcp = await import('../server/p0/mcp.js');
  const toolsMod = await import('../server/tools/index.js');
  const approvals = await import('../server/p0/approvals.js');
  await mcp.writeMcpServers({ mock: { command: process.execPath, args: [script], denyTools: ['denied'] } });
  const { setTrust } = await import('../server/p0/trust.js');
  await setTrust(true);
  t.after(async () => { await mcp.shutdownMcp(); });

  const status = await mcp.refreshMcpTools();
  const server = status.servers.find((s) => s.name === 'mock');
  assert.equal(server.status, 'connected');
  assert.equal(server.pages, 2, '应通过 nextCursor 分页拉取 2 页');
  assert.deepEqual(server.blockedTools, ['denied']);
  // 分页后的全部工具都注册；denied 被拒绝
  const names = toolsMod.getToolNames();
  for (const n of ['read_only', 'destructive', 'plain', 'slow', 'elicit']) assert.ok(names.includes(`mcp__mock__${n}`), `缺少 mcp__mock__${n}`);
  assert.ok(!names.includes('mcp__mock__denied'), 'denyTools 应拒绝注册该工具');
  // annotations 风险分层
  assert.equal(approvals.classifyToolRisk('mcp__mock__read_only'), 'L2');
  assert.equal(approvals.classifyToolRisk('mcp__mock__destructive'), 'L3');
  assert.equal(approvals.classifyToolRisk('mcp__mock__plain'), 'L2');
  const meta = (await import('../server/p0/mcp-state.js')).getMcpToolMeta('mcp__mock__destructive');
  assert.equal(meta.annotations.destructiveHint, true);

  // 工具调用 + list_changed 通知 → 自动刷新出新工具 fresh
  const out = await toolsMod.executeTool('mcp__mock__read_only', {});
  assert.equal(out.ok, true, out.result);
  assert.match(out.result, /read-ok/);
  let freshSeen = false;
  for (let i = 0; i < 30 && !freshSeen; i += 1) {
    await sleep(100);
    freshSeen = toolsMod.getToolNames().includes('mcp__mock__fresh');
  }
  assert.equal(freshSeen, true, '收到 notifications/tools/list_changed 后应刷新工具列表并注册 fresh');
  const status2 = mcp.getMcpStatus();
  assert.ok(status2.servers.find((s) => s.name === 'mock').tools.includes('fresh'));

  // 取消传播：慢工具在 signal 中止后应尽快失败返回
  const ac = new AbortController();
  setTimeout(() => ac.abort(), 150).unref?.();
  const started = Date.now();
  const slowOut = await toolsMod.executeTool('mcp__mock__slow', {}, { signal: ac.signal });
  assert.equal(slowOut.ok, false, '取消后工具应失败');
  assert.ok(Date.now() - started < 3000, `取消应尽快生效，实际 ${Date.now() - started}ms`);

  // elicitation 多轮：默认安全 decline（不伪造用户输入）
  const elOut = await toolsMod.executeTool('mcp__mock__elicit', {});
  assert.equal(elOut.ok, true, elOut.result);
  assert.match(elOut.result, /"action":"decline"/);
});

test('MCP HTTP 认证头：bearerToken / basicAuth 传入请求', async (t) => {
  const seen = [];
  const srv = http.createServer((req, res) => {
    seen.push({ auth: req.headers.authorization || '', url: req.url });
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'unauthorized' }));
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  srv.unref();
  t.after(() => srv.close());
  const mcp = await import('../server/p0/mcp.js');
  const url = `http://127.0.0.1:${srv.address().port}/mcp`;
  let r = await mcp.testMcpServer({ url, bearerToken: 'tok-123' });
  assert.equal(r.ok, false);
  assert.ok(seen.some((x) => x.auth === 'Bearer tok-123'), JSON.stringify(seen));
  r = await mcp.testMcpServer({ url, basicAuth: { username: 'u', password: 'p' } });
  assert.equal(r.ok, false);
  assert.ok(seen.some((x) => x.auth === 'Basic ' + Buffer.from('u:p').toString('base64')));
});
