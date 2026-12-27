// v0.9.8+ MCP Streamable HTTP 端点（鉴权、工具列表、调用）
import test from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { startTestServer } from './helpers.js';

test('MCP HTTP：需要令牌（无令牌 401），Streamable HTTP 连接列出并调用只读工具', async (t) => {
  const s = await startTestServer();
  t.after(() => s.stop());
  // 无令牌拒绝
  const unauth = await fetch(`${s.url}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }) });
  assert.equal(unauth.status, 401);
  // SDK 客户端连接
  const transport = new StreamableHTTPClientTransport(new URL(`${s.url}/mcp`), { requestInit: { headers: { 'X-WH-Token': s.token } } });
  const client = new Client({ name: 'wh-mcp-http-test', version: '1.0.0' }, { capabilities: {} });
  await client.connect(transport);
  const list = await client.listTools();
  assert.ok(Array.isArray(list.tools) && list.tools.length > 20, `应有可用工具，实际 ${list.tools?.length}`);
  assert.ok(list.tools.some((x) => x.name === 'sandbox_status'));
  assert.ok(!list.tools.some((x) => x.name === 'ask_user'), 'ask_user 不应暴露');
  const out = await client.callTool({ name: 'sandbox_status', arguments: { refresh: false } });
  const text = (out.content || []).map((c) => c.text || '').join('\n');
  assert.match(text, /bwrap|docker|mode/);
  // Resources：技能
  const resources = await client.listResources();
  assert.ok(resources.resources.some((r) => r.uri === 'wh://skills/code-review'), JSON.stringify(resources.resources?.slice(0, 5)));
  const res = await client.readResource({ uri: 'wh://skills/code-review' });
  assert.ok((res.contents?.[0]?.text || '').includes('代码审查'), '资源应返回技能正文');
  // Prompts：skill-* 模板
  const prompts = await client.listPrompts();
  assert.ok(prompts.prompts.some((p) => p.name === 'skill-code-review'));
  const prompt = await client.getPrompt({ name: 'skill-code-review', arguments: { input: '审查本次改动' } });
  assert.match(prompt.messages?.[0]?.content?.text || '', /审查本次改动/);
  await client.close();
});
