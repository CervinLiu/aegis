// v0.9.6+ 平台互操作：PTC 默认关闭、持久终端、LSP、MCP server
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { useIsolatedEnv, sleep } from './helpers.js';

const iso = useIsolatedEnv('wh-platform-');
process.on('exit', () => iso.cleanup());

test('PTC run_code 已默认关闭并从工具注册表移除（P0-4）', async () => {
  const { executeTool, getToolNames } = await import('../server/tools/index.js');
  assert.ok(!getToolNames().includes('run_code'), '默认安全模式/注册表不应包含 run_code');
  const r = await executeTool('run_code', { code: 'return 1' });
  assert.equal(r.ok, false);
  assert.match(r.result, /未知工具|不在工具注册表/);
});

test('持久终端：保持 cwd/变量，退出码与输出读取，关闭', async () => {
  const { executeTool } = await import('../server/tools/index.js');
  fs.mkdirSync(path.join(iso.dataDir, 'workspace', 'code'), { recursive: true });
  let r = await executeTool('terminal_open', { name: 'test-shell', cwd: 'workspace/code' });
  assert.equal(r.ok, true, r.result);
  const id = r.data.id;
  try {
    r = await executeTool('terminal_send', { id, command: 'export WH_TERM_X=42 && mkdir -p sub && cd sub && pwd' });
    assert.equal(r.ok, true, r.result);
    assert.match(r.data.output, /sub/);
    assert.equal(r.data.exitCode, 0);
    r = await executeTool('terminal_send', { id, command: 'echo "X=$WH_TERM_X"; pwd' });
    assert.equal(r.ok, true, r.result);
    assert.match(r.data.output, /X=42/);
    assert.match(r.data.output, /sub/);
    assert.equal(r.data.exitCode, 0);
    r = await executeTool('terminal_send', { id, command: 'echo fail >&2; exit 3' });
    assert.equal(r.ok, false, '非零退出码应标 ok=false');
    assert.equal(r.data.exitCode, 3);
    assert.match(r.data.output, /fail/);
    r = await executeTool('terminal_list', {});
    assert.equal(r.ok, true);
    assert.ok(r.data.terminals.some((x) => x.id === id));
    r = await executeTool('terminal_read', { id, lines: 50 });
    assert.equal(r.ok, true);
    assert.match(r.result, /fail/);
  } finally {
    const closed = await executeTool('terminal_close', { id });
    assert.equal(closed.ok, true, closed.result);
  }
  const list = await executeTool('terminal_list', {});
  assert.ok(!list.data.terminals.some((x) => x.id === id));
});

test('LSP：诊断/悬停/定义/引用/符号/补全（mock 语言服务器）', async () => {
  const dir = path.join(iso.base, 'lsp-mock');
  fs.mkdirSync(dir, { recursive: true });
  const script = path.join(dir, 'server.js');
  fs.writeFileSync(script, `let buf = Buffer.alloc(0);
const send = (obj) => { const s = JSON.stringify(obj); process.stdout.write('Content-Length: ' + Buffer.byteLength(s) + '\\r\\n\\r\\n' + s); };
const handle = (msg) => {
  if (msg.id !== undefined && msg.method === 'initialize') { send({ jsonrpc: '2.0', id: msg.id, result: { capabilities: { textDocumentSync: 1, hoverProvider: true, definitionProvider: true, referencesProvider: true, documentSymbolProvider: true, workspaceSymbolProvider: true, completionProvider: {} } } }); return; }
  if (msg.method === 'initialized') return;
  if (msg.method === 'textDocument/didOpen') {
    const uri = msg.params.textDocument.uri;
    send({ jsonrpc: '2.0', method: 'textDocument/publishDiagnostics', params: { uri, diagnostics: [{ range: { start: { line: 0, character: 0 }, end: { line: 0, character: 3 } }, severity: 1, message: 'mock diagnostic error', source: 'mock-lsp' }] } });
    return;
  }
  if (msg.id === undefined) return;
  const uri = msg.params && msg.params.textDocument ? msg.params.textDocument.uri : '';
  if (msg.method === 'textDocument/hover') { send({ jsonrpc: '2.0', id: msg.id, result: { contents: { kind: 'markdown', value: 'mock hover info' } } }); return; }
  if (msg.method === 'textDocument/definition') { send({ jsonrpc: '2.0', id: msg.id, result: [{ uri, range: { start: { line: 1, character: 0 }, end: { line: 1, character: 4 } } }] }); return; }
  if (msg.method === 'textDocument/references') { send({ jsonrpc: '2.0', id: msg.id, result: [{ uri, range: { start: { line: 0, character: 0 }, end: { line: 0, character: 4 } } }] }); return; }
  if (msg.method === 'textDocument/documentSymbol') { send({ jsonrpc: '2.0', id: msg.id, result: [{ name: 'mockFn', kind: 12, range: { start: { line: 0, character: 0 }, end: { line: 2, character: 0 } }, selectionRange: { start: { line: 0, character: 0 }, end: { line: 0, character: 6 } } }] }); return; }
  if (msg.method === 'workspace/symbol') { send({ jsonrpc: '2.0', id: msg.id, result: [{ name: 'mockFn', kind: 12, location: { uri, range: { start: { line: 0, character: 0 }, end: { line: 0, character: 6 } } } }] }); return; }
  if (msg.method === 'textDocument/completion') { send({ jsonrpc: '2.0', id: msg.id, result: { items: [{ label: 'mockItem', detail: 'function' }] } }); return; }
  if (msg.method === 'shutdown') { send({ jsonrpc: '2.0', id: msg.id, result: null }); return; }
  if (msg.method === 'exit') { process.exit(0); return; }
  send({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'Method not found' } });
};
process.stdin.on('data', (chunk) => { buf = Buffer.concat([buf, chunk]); for (;;) { const sep = buf.indexOf('\\r\\n\\r\\n'); if (sep < 0) break; const head = buf.slice(0, sep).toString('ascii'); const m = /Content-Length:\\s*(\\d+)/i.exec(head); if (!m) { buf = buf.slice(sep + 4); continue; } const len = Number(m[1]); if (buf.length < sep + 4 + len) break; const body = buf.slice(sep + 4, sep + 4 + len).toString('utf8'); buf = buf.slice(sep + 4 + len); try { handle(JSON.parse(body)); } catch {} } });
`, 'utf8');
  const codeDir = path.join(iso.dataDir, 'workspace', 'code');
  fs.mkdirSync(codeDir, { recursive: true });
  fs.writeFileSync(path.join(codeDir, 'demo.ts'), 'const x: number = 1;\nconsole.log(x);\n');
  const { saveConfig } = await import('../server/config.js');
  await saveConfig({ lsp: { servers: { typescript: { command: process.execPath, args: [script], languageId: 'typescript' } } } });
  const { executeTool } = await import('../server/tools/index.js');
  let r = await executeTool('lsp', { action: 'diagnostics', path: 'workspace/code/demo.ts' });
  assert.equal(r.ok, true, r.result);
  assert.match(r.result, /mock diagnostic error/);
  assert.equal(r.data.diagnostics.length, 1);
  r = await executeTool('lsp', { action: 'hover', path: 'workspace/code/demo.ts', line: 1, column: 7 });
  assert.equal(r.ok, true, r.result);
  assert.match(r.result, /mock hover info/);
  r = await executeTool('lsp', { action: 'definition', path: 'workspace/code/demo.ts', line: 2, column: 13 });
  assert.equal(r.ok, true, r.result);
  assert.match(r.result, /demo\.ts:2:1/);
  r = await executeTool('lsp', { action: 'references', path: 'workspace/code/demo.ts', line: 1, column: 7 });
  assert.equal(r.ok, true, r.result);
  assert.match(r.result, /demo\.ts:1:1/);
  r = await executeTool('lsp', { action: 'document_symbols', path: 'workspace/code/demo.ts' });
  assert.equal(r.ok, true, r.result);
  assert.match(r.result, /mockFn/);
  r = await executeTool('lsp', { action: 'workspace_symbols', query: 'mockFn' });
  assert.equal(r.ok, true, r.result);
  assert.match(r.result, /mockFn/);
  r = await executeTool('lsp', { action: 'completion', path: 'workspace/code/demo.ts', line: 2, column: 14 });
  assert.equal(r.ok, true, r.result);
  assert.match(r.result, /mockItem/);
});

test('MCP server：只读/写入模式工具白名单与调用（stdio 客户端）', async () => {
  const appDir = path.resolve(import.meta.dirname, '..');
  const serverPath = path.join(appDir, 'mcp-server.js');
  fs.mkdirSync(path.join(iso.dataDir, 'workspace'), { recursive: true });
  fs.writeFileSync(path.join(iso.dataDir, 'workspace', 'mcp-hello.txt'), 'mcp-hello');
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
  const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js');
  const makeClient = async (extra) => {
    const transport = new StdioClientTransport({ command: process.execPath, args: [serverPath, ...extra], env: { ...process.env, WH_DATA_DIR: iso.dataDir, WH_WORKSPACE_ROOT: iso.workspaceRoot }, cwd: appDir, stderr: 'ignore' });
    const client = new Client({ name: 'wh-mcp-test', version: '1.0.0' });
    await client.connect(transport);
    return { client, transport };
  };
  // 只读模式
  let c = await makeClient([]);
  try {
    const tools = await c.client.listTools();
    const names = tools.tools.map((t) => t.name);
    assert.ok(names.includes('read_file'), '只读模式应暴露 read_file');
    assert.ok(names.includes('diagnostics'));
    assert.ok(!names.includes('write_text_file'), '只读模式不应暴露写工具');
    assert.ok(!names.includes('delete_file'), '只读模式不应暴露删除');
    assert.ok(!names.includes('run_code'));
    const out = await c.client.callTool({ name: 'read_file', arguments: { path: 'workspace/mcp-hello.txt' } });
    assert.equal(out.isError, false);
    assert.match(out.content[0].text, /mcp-hello/);
    const denied = await c.client.callTool({ name: 'write_text_file', arguments: { path: 'workspace/mcp-write.txt', content: 'x' } });
    assert.equal(denied.isError, true);
  } finally { await c.client.close(); await c.transport.close(); }
  // 写入模式
  c = await makeClient(['--write']);
  try {
    const tools = await c.client.listTools();
    const names = tools.tools.map((t) => t.name);
    assert.ok(names.includes('write_text_file'), '写入模式应暴露 L1 写工具');
    assert.ok(!names.includes('delete_file'), '写入模式不应暴露 L3');
    assert.ok(!names.includes('terminal_send'), '写入模式不应暴露 L3 终端发送');
    assert.ok(names.includes('terminal_open'), 'L1 terminal_open 可暴露（门禁 allow）');
    const out = await c.client.callTool({ name: 'write_text_file', arguments: { path: 'workspace/mcp-write.txt', content: 'mcp-write-ok' } });
    assert.equal(out.isError, false, JSON.stringify(out));
    assert.equal(fs.readFileSync(path.join(iso.dataDir, 'workspace', 'mcp-write.txt'), 'utf8'), 'mcp-write-ok');
  } finally { await c.client.close(); await c.transport.close(); }
});
