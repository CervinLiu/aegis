// P0-2（v0.9.21-alpha.1）：配对不能提权为 admin、根路径不下发主令牌、XSS/CSP 回归
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { startTestServer, apiFetch, APP_DIR } from './helpers.js';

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

test('P0-2：editor 不能创建配对；配对 Cookie 是独立短期 editor 令牌；远程 GET / 不发主令牌；CSP/XSS 加固', async (t) => {
  // 明确开启不安全模式 + 远程访问，才能测配对路径；默认安全模式下配对直接 403（另测）
  const s = await startTestServer({ AEGIS_SAFE_MODE: '0', WH_REMOTE_ACCESS: '1', HOST: '0.0.0.0' });
  t.after(() => s.stop());
  const remoteHost = `192.168.1.50:${s.port}`;
  const e = await apiFetch(s, '/api/access-tokens', { method: 'POST', body: JSON.stringify({ name: 'p0-editor-2', role: 'editor' }) });
  assert.equal(e.status, 200, JSON.stringify(e.data));
  const call = async (token, pathname, opts = {}) => {
    const resp = await fetch(`${s.url}${pathname}`, { method: opts.method || 'GET', headers: { 'X-WH-Token': token, ...(opts.body ? { 'Content-Type': 'application/json' } : {}) }, body: opts.body ? JSON.stringify(opts.body) : undefined });
    let data = null; try { data = await resp.json(); } catch { /* ignore */ }
    return { status: resp.status, data };
  };
  // editor 不能申请配对码
  let r = await call(e.data.token, '/api/remote/pairing', { method: 'POST', body: {} });
  assert.equal(r.status, 403);
  // editor 不得访问 access-tokens（模板 P0-2 明确要求）
  r = await call(e.data.token, '/api/access-tokens');
  assert.equal(r.status, 403);
  // admin 申请配对 → 独立 editor 短期令牌，不能是主令牌
  const pairing = await apiFetch(s, '/api/remote/pairing', { method: 'POST', body: JSON.stringify({ role: 'editor', ttlMs: 3600000 }) });
  assert.equal(pairing.status, 200, JSON.stringify(pairing.data));
  assert.ok(['editor', 'viewer'].includes(pairing.data.role));
  const code = pairing.data.code;
  // 远程首页（未配对）不下发任何 Cookie
  let resp = await rawRequest({ port: s.port, path: '/', host: remoteHost });
  assert.equal(resp.status, 200);
  assert.ok(!resp.headers['set-cookie'], '远程未配对首页不得下发 Cookie');
  // 配对换取 Cookie
  resp = await rawRequest({ port: s.port, path: `/pair?code=${code}`, host: remoteHost });
  assert.equal(resp.status, 302);
  const setCookie = resp.headers['set-cookie']?.[0] || '';
  assert.match(setCookie, /wh_session=/);
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /Secure/, '远程配对 Cookie 应带 Secure');
  const cookie = setCookie.split(';')[0];
  const cookieValue = decodeURIComponent(cookie.slice('wh_session='.length));
  assert.notEqual(cookieValue, s.token, '配对绝不能复用本机 admin 主令牌');
  assert.match(cookieValue, /^wh_/, '配对应使用独立访问令牌');
  // 配对会话不能访问管理员接口
  resp = await rawRequest({ port: s.port, path: '/api/access-tokens', host: remoteHost, headers: { Cookie: cookie } });
  assert.equal(resp.status, 403, '配对会话不得访问 admin 接口');
  // 配对会话可正常访问普通只读 API
  resp = await rawRequest({ port: s.port, path: '/api/health', host: remoteHost, headers: { Cookie: cookie } });
  assert.equal(resp.status, 200);
  // CSP 与页面安全头
  resp = await rawRequest({ port: s.port, path: '/', host: '127.0.0.1:' + s.port });
  const csp = resp.headers['content-security-policy'] || '';
  assert.match(csp, /script-src 'self'/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /frame-ancestors 'none'/);
  // p0-apis.js 动态渲染不再使用 innerHTML 拼接
  const src = fs.readFileSync(path.join(APP_DIR, 'public', 'p0-apis.js'), 'utf8');
  assert.ok(!/row\.innerHTML\s*=/.test(src), 'API 行不得用 innerHTML 拼接用户字段');
  assert.ok(!/list\.innerHTML\s*=/.test(src), 'API 列表不得用 innerHTML 拼接用户字段');
  assert.ok(/textContent/.test(src));
  // 安全模式（默认）下配对入口 403
  const safe = await startTestServer({ AEGIS_SAFE_MODE: '1' });
  t.after(() => safe.stop());
  const sp = await apiFetch(safe, '/api/remote/pairing', { method: 'POST', body: '{}' });
  assert.equal(sp.status, 403);
  assert.equal(sp.data.code, 'SAFE_MODE');
});
