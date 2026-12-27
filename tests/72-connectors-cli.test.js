// v0.9.12+ CLI 连接器管理
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import http from 'node:http';
import path from 'node:path';
import { startTestServer } from './helpers.js';

// 测试用本地 mock webhook；生产默认禁止访问本机/内网（SSRF）
process.env.WH_ALLOW_PRIVATE_FETCH = '1';

test('CLI connectors add/list/test/delete（mock webhook）', async (t) => {
  const received = [];
  const hook = http.createServer((req, res) => { let raw = ''; req.on('data', (c) => (raw += c)); req.on('end', () => { try { received.push({ url: req.url, body: JSON.parse(raw || '{}'), sig: req.headers['x-wh-signature'] || '' }); } catch { /* ignore */ } res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"ok":true}'); }); });
  await new Promise((r) => hook.listen(0, '127.0.0.1', r));
  hook.unref();
  const s = await startTestServer();
  t.after(() => { s.stop(); hook.close(); });
  const cli = path.resolve(import.meta.dirname, '..', 'cli.js');
  const execFileP = promisify(execFile);
  const run = async (...args) => (await execFileP(process.execPath, [cli, '--url', s.url, '--token', s.token, ...args], { encoding: 'utf8', timeout: 60000 })).stdout;
  const cfg = JSON.stringify({ url: `http://127.0.0.1:${hook.address().port}/hook`, secret: 'test-secret' });
  let out = await run('connectors', 'add', 'cli-hook', 'webhook', cfg);
  assert.match(out, /已保存连接器：cli-hook/);
  out = await run('connectors', 'list');
  assert.match(out, /cli-hook（webhook/);
  assert.ok(!out.includes('test-secret'), '列表不应泄露 secret 明文');
  assert.match(out, /test\*\*\*\*/);
  out = await run('connectors', 'test', 'cli-hook');
  assert.match(out, /"ok": true/);
  assert.equal(received.length, 1);
  assert.equal(received[0].body.text, 'aegis CLI 测试消息');
  assert.match(received[0].sig, /^sha256=/);
  out = await run('connectors', 'delete', 'cli-hook');
  assert.match(out, /已删除连接器/);
  out = await run('connectors', 'list');
  assert.match(out, /没有连接器/);
});
