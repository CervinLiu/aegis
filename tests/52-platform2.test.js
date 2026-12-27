// v0.9.6 Computer Use playbook、只读分享、远程配对/局域网安全边界
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { useIsolatedEnv, startTestServer, apiFetch, sleep } from './helpers.js';

const iso = useIsolatedEnv('wh-platform2-');
process.on('exit', () => iso.cleanup());

function rawRequest({ port, path: p, host, method = 'GET', headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: p, method, headers: { Host: host, ...headers } }, (res) => {
      let text = '';
      res.on('data', (c) => (text += c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

test('Computer Use playbook：保存/校验/dryRun/变量与断言/调度任务类型', async () => {
  const { executeTool } = await import('../server/tools/index.js');
  let r = await executeTool('computer_playbook_save', { name: 'demo', steps: [{ action: 'click' }] });
  assert.equal(r.ok, false, '缺少 x/y 的 click 应拒绝保存');
  r = await executeTool('computer_playbook_save', { name: 'demo', steps: [
    { action: 'set', key: 'name', value: 'aegis' },
    { action: 'assert', key: 'name', contains: 'aegis' },
    { action: 'log', message: 'hello ${name}' },
    { action: 'wait', ms: 5 },
  ] });
  assert.equal(r.ok, true, r.result);
  r = await executeTool('computer_playbook_list', {});
  assert.equal(r.ok, true, r.result);
  assert.match(r.result, /demo/);
  r = await executeTool('computer_playbook_run', { name: 'demo', dryRun: true });
  assert.equal(r.ok, true, r.result);
  assert.match(r.result, /dryRun 未执行/);
  r = await executeTool('computer_playbook_run', { name: 'demo' });
  assert.equal(r.ok, true, r.result);
  assert.match(r.result, /4\/4/);
  assert.match(r.result, /hello aegis/);
  r = await executeTool('computer_playbook_run', { steps: [{ action: 'log', message: 'hello ${name}' }], vars: { name: 'Override' } });
  assert.equal(r.ok, true, r.result);
  assert.match(r.result, /hello Override/);
  r = await executeTool('computer_playbook_run', { steps: [{ action: 'set', key: 'a', value: 1 }, { action: 'assert', key: 'a', equals: '2' }] });
  assert.equal(r.ok, false);
  assert.match(r.result, /断言失败/);
  r = await executeTool('computer_playbook_run', { steps: [{ action: 'click', x: 10, y: 20 }], dryRun: true });
  assert.equal(r.ok, true, r.result);
  r = await executeTool('computer_playbook_delete', { name: 'demo' });
  assert.equal(r.ok, true, r.result);
  // 调度任务类型存在（注册于 builtins）
  const k = (await import('../server/p0/scheduler/index.js')).schedulerKernel;
  assert.ok(k.registry.getJobType('computer_playbook'), '应注册 computer_playbook 调度任务');
});

test('只读分享链接：文本/文件/会话、无需令牌访问、过期/撤销', async (t) => {
  const s = await startTestServer();
  t.after(() => s.stop());
  // 文本分享
  let r = await apiFetch(s, '/api/shares', { method: 'POST', body: JSON.stringify({ kind: 'text', title: '分享测试', text: '这是只读分享文本 <b>escape</b>' }) });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const token = r.data.token;
  let resp = await fetch(`${s.url}/s/${token}`);
  assert.equal(resp.status, 200);
  let html = await resp.text();
  assert.match(html, /这是只读分享文本/);
  assert.ok(html.includes('&lt;b&gt;escape&lt;/b&gt;'), 'HTML 应转义');
  // 文件分享
  await apiFetch(s, '/api/files/upload');
  const fs = await import('node:fs');
  const path = await import('node:path');
  fs.mkdirSync(path.join(s.iso.dataDir, 'workspace'), { recursive: true });
  fs.writeFileSync(path.join(s.iso.dataDir, 'workspace', 'share-me.txt'), 'shared-file-content');
  r = await apiFetch(s, '/api/shares', { method: 'POST', body: JSON.stringify({ kind: 'file', path: 'share-me.txt' }) });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  resp = await fetch(`${s.url}/s/${r.data.token}`);
  assert.equal(resp.status, 200);
  assert.equal(await resp.text(), 'shared-file-content');
  // 会话分享（新建空会话）
  const created = await apiFetch(s, '/api/conversations', { method: 'POST', body: JSON.stringify({ title: '分享会话' }) });
  r = await apiFetch(s, '/api/shares', { method: 'POST', body: JSON.stringify({ kind: 'conversation', conversationId: created.data.conversation.id }) });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  resp = await fetch(`${s.url}/s/${r.data.token}`);
  assert.equal(resp.status, 200);
  html = await resp.text();
  assert.match(html, /分享会话/);
  // 过期
  r = await apiFetch(s, '/api/shares', { method: 'POST', body: JSON.stringify({ kind: 'text', text: 'short', ttlMs: 60 }) });
  assert.equal(r.status, 200);
  await sleep(130);
  resp = await fetch(`${s.url}/s/${r.data.token}`);
  assert.equal(resp.status, 410);
  // 撤销
  r = await apiFetch(s, '/api/shares', { method: 'POST', body: JSON.stringify({ kind: 'text', text: 'to-delete' }) });
  const tok = r.data.token;
  const del = await apiFetch(s, `/api/shares/${tok}`, { method: 'DELETE' });
  assert.equal(del.status, 200);
  resp = await fetch(`${s.url}/s/${tok}`);
  assert.equal(resp.status, 404);
});

test('远程/局域网访问：配对码换 Cookie、远程 Host 鉴权、未配对不泄露 Cookie、配对码一次性', async (t) => {
  const s = await startTestServer({ HOST: '0.0.0.0', WH_REMOTE_ACCESS: '1' });
  t.after(() => s.stop());
  const port = s.port;
  const remoteHost = `192.168.1.50:${port}`;
  // 远程非本机 Host 无 token：API 401；首页不带 Set-Cookie
  let resp = await rawRequest({ port, path: '/api/health', host: remoteHost });
  assert.equal(resp.status, 401);
  resp = await rawRequest({ port, path: '/', host: remoteHost });
  assert.equal(resp.status, 200);
  assert.ok(!resp.headers['set-cookie'], '远程未配对首页不得下发 Cookie');
  // 远程本机 API 需要 token；本机 token 可 manage pairing
  resp = await rawRequest({ port, path: '/api/remote/status', host: remoteHost });
  assert.equal(resp.status, 401);
  const st = await apiFetch(s, '/api/remote/status');
  assert.equal(st.status, 200);
  assert.equal(st.data.remoteAccess, true);
  const pairing = await apiFetch(s, '/api/remote/pairing', { method: 'POST', body: '{}' });
  assert.equal(pairing.status, 200);
  const code = pairing.data.code;
  assert.match(code, /^[A-Z2-9]{8}$/);
  assert.ok(pairing.data.urls.some((u) => u.includes(`/pair?code=${code}`)));
  // 用配对 URL 换 Cookie
  resp = await rawRequest({ port, path: `/pair?code=${code}`, host: remoteHost });
  assert.equal(resp.status, 302);
  const setCookie = resp.headers['set-cookie']?.[0] || '';
  assert.match(setCookie, /wh_session=/);
  assert.match(setCookie, /HttpOnly/);
  const cookie = setCookie.split(';')[0];
  resp = await rawRequest({ port, path: '/api/health', host: remoteHost, headers: { Cookie: cookie } });
  assert.equal(resp.status, 200);
  // 配对码一次性
  resp = await rawRequest({ port, path: `/pair?code=${code}`, host: remoteHost });
  assert.equal(resp.status, 401);
  // 非法配对码
  resp = await rawRequest({ port, path: '/pair?code=BADCODE1', host: remoteHost });
  assert.equal(resp.status, 401);
});
