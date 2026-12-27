// B1-01 本机 API 鉴权 + Host/Origin + Cookie + WebSocket 握手校验
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import WebSocket from 'ws';
import { startTestServer, apiFetch, jsonFetch } from './helpers.js';

function rawRequest(port, { method = 'GET', path = '/', headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path, headers }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

function wsTry(url, headers = {}) {
  return new Promise((resolve) => {
    const ws = new WebSocket(url, { headers });
    let settled = false;
    const done = (r) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        ws.terminate();
      } catch {
        /* ignore */
      }
      resolve(r);
    };
    const timer = setTimeout(() => done({ opened: false, reason: 'timeout' }), 4000);
    ws.on('open', () => done({ opened: true }));
    ws.on('unexpected-response', (req, res) => {
      try {
        res.resume();
      } catch {
        /* ignore */
      }
      done({ opened: false, status: res.statusCode });
    });
    ws.on('error', (err) => done({ opened: false, error: err.message }));
  });
}

test('API 鉴权：无 token/错 token 401，正确 token 200，Origin/Host 校验生效', async (t) => {
  const s = await startTestServer();
  t.after(() => s.stop());

  let r = await jsonFetch(s.url, '/api/health');
  assert.equal(r.status, 401);

  r = await jsonFetch(s.url, '/api/health', { headers: { 'X-WH-Token': 'wrong-token' } });
  assert.equal(r.status, 401);

  r = await apiFetch(s, '/api/health');
  assert.equal(r.status, 200);
  assert.equal(r.data.ok, true);

  // 携带有效 token 但 Origin 是外部站点 → 拒绝
  r = await apiFetch(s, '/api/health', { headers: { Origin: 'http://evil.example' } });
  assert.equal(r.status, 403);

  // 同源 Origin → 允许
  r = await apiFetch(s, '/api/health', { headers: { Origin: s.url } });
  assert.equal(r.status, 200);

  // Sec-Fetch-Site cross-site → 拒绝
  r = await apiFetch(s, '/api/health', { headers: { 'Sec-Fetch-Site': 'cross-site' } });
  assert.equal(r.status, 403);

  // Host 伪造（DNS rebinding 场景）→ 403
  const spoof = await rawRequest(s.port, { path: '/api/health', headers: { Host: 'evil.example' } });
  assert.equal(spoof.status, 403);

  // Bearer token 也可用（CLI 场景）
  r = await jsonFetch(s.url, '/api/health', { headers: { Authorization: `Bearer ${s.token}` } });
  assert.equal(r.status, 200);

  // 鉴权覆盖 /api/public/run、/api/code/*、/api/files/raw
  for (const p of ['/api/files/raw?path=workspace/none.md', '/api/public/run', '/api/code/write']) {
    const res = await jsonFetch(s.url, p, { method: p.includes('run') || p.includes('write') ? 'POST' : 'GET' });
    assert.equal(res.status, 401, `${p} 应要求鉴权`);
  }
});

test('页面下发 HttpOnly+SameSite=Strict Cookie；仅凭 Cookie 可访问 API，跨端口 Origin 被拒', async (t) => {
  const s = await startTestServer();
  t.after(() => s.stop());

  const page = await rawRequest(s.port, { path: '/', headers: { Host: `127.0.0.1:${s.port}` } });
  assert.equal(page.status, 200);
  const sc = String(page.headers['set-cookie'] || '');
  assert.match(sc, /wh_session=/);
  assert.match(sc, /HttpOnly/);
  assert.match(sc, /SameSite=Strict/);
  const cookie = sc.split(';')[0];

  const ok = await jsonFetch(s.url, '/api/health', { headers: { Cookie: cookie } });
  assert.equal(ok.status, 200);

  const cross = await jsonFetch(s.url, '/api/health', {
    headers: { Cookie: cookie, Origin: 'http://127.0.0.1:9999' },
  });
  assert.equal(cross.status, 403);
});

test('WebSocket /ws/browser：无 token/跨站 Origin 拒绝，同源+有效 Cookie 允许', async (t) => {
  const s = await startTestServer();
  t.after(() => s.stop());
  const wsUrl = `ws://127.0.0.1:${s.port}/ws/browser`;

  const noAuth = await wsTry(wsUrl, {});
  assert.equal(noAuth.opened, false, '无 token 不应建立连接');

  const badOrigin = await wsTry(wsUrl, { Cookie: `wh_session=${s.token}`, Origin: 'http://evil.example' });
  assert.equal(badOrigin.opened, false, '跨站 Origin 不应建立连接');

  const ok = await wsTry(wsUrl, { Cookie: `wh_session=${s.token}`, Origin: s.url });
  assert.equal(ok.opened, true, '同源+有效 Cookie 应允许连接');
});
