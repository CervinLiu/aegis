// v0.9.6 本地站点发布与托管
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startTestServer, apiFetch } from './helpers.js';

test('本地站点发布：目录/单 HTML、静态访问、列表、删除、越界拒绝', async (t) => {
  const s = await startTestServer();
  t.after(() => s.stop());
  const siteDir = path.join(s.iso.dataDir, 'workspace', 'site');
  fs.mkdirSync(path.join(siteDir, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(siteDir, 'index.html'), '<!doctype html><title>demo</title><h1>站点首页</h1><script src="/assets/app.js"></script>');
  fs.writeFileSync(path.join(siteDir, 'assets', 'app.js'), 'console.log("site-js")');
  let r = await apiFetch(s, '/api/sites', { method: 'POST', body: JSON.stringify({ source: 'workspace/site', name: 'demo-site' }) });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.url, '/sites/demo-site/');
  let resp = await fetch(`${s.url}/sites/demo-site/`);
  assert.equal(resp.status, 200);
  assert.match(await resp.text(), /站点首页/);
  resp = await fetch(`${s.url}/sites/demo-site/assets/app.js`);
  assert.equal(resp.status, 200);
  assert.match(await resp.text(), /site-js/);
  r = await apiFetch(s, '/api/sites');
  assert.equal(r.status, 200);
  assert.ok(r.data.sites.some((x) => x.name === 'demo-site'));
  // 单 HTML 发布
  fs.writeFileSync(path.join(s.iso.dataDir, 'workspace', 'one.html'), '<h1>single</h1>');
  r = await apiFetch(s, '/api/sites', { method: 'POST', body: JSON.stringify({ source: 'workspace/one.html', name: 'one' }) });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  resp = await fetch(`${s.url}/sites/one/`);
  assert.match(await resp.text(), /single/);
  // 缺少 index.html 拒绝
  fs.mkdirSync(path.join(s.iso.dataDir, 'workspace', 'bad-site'), { recursive: true });
  fs.writeFileSync(path.join(s.iso.dataDir, 'workspace', 'bad-site', 'x.txt'), 'x');
  r = await apiFetch(s, '/api/sites', { method: 'POST', body: JSON.stringify({ source: 'workspace/bad-site', name: 'bad' }) });
  assert.equal(r.status, 500);
  // 越界拒绝
  r = await apiFetch(s, '/api/sites', { method: 'POST', body: JSON.stringify({ source: '../../etc', name: 'evil' }) });
  assert.equal(r.status, 500);
  // 删除
  r = await apiFetch(s, '/api/sites/demo-site', { method: 'DELETE' });
  assert.equal(r.status, 200);
  resp = await fetch(`${s.url}/sites/demo-site/`);
  assert.equal(resp.status, 404);
});
