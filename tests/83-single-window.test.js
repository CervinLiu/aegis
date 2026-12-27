// 单窗口 MVP：/api/tasks、/api/artifacts、模块 API 与 TaskDrawer 静态安全检查
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startTestServer, apiFetch } from './helpers.js';

test('单窗口 MVP API：任务/产物/模块权限与 TaskDrawer 安全渲染', async (t) => {
  const s = await startTestServer();
  t.after(() => s.stop());
  const ed = await apiFetch(s, '/api/access-tokens', { method: 'POST', body: JSON.stringify({ name: 'sw-editor', role: 'editor' }) });
  const editor = ed.data.token;
  const call = async (token, pathname, opts = {}) => {
    const resp = await fetch(`${s.url}${pathname}`, { method: opts.method || 'GET', headers: { ...(token ? { 'X-WH-Token': token } : {}), ...(opts.body ? { 'Content-Type': 'application/json' } : {}) }, body: opts.body ? (typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body)) : undefined });
    let data = null; try { data = await resp.json(); } catch { /* ignore */ }
    return { status: resp.status, data };
  };
  // 任务/产物/模块列表（admin）
  let r = await apiFetch(s, '/api/tasks');
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.ok(Array.isArray(r.data.tasks));
  r = await apiFetch(s, '/api/artifacts');
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(r.data.artifacts));
  r = await apiFetch(s, '/api/durable/tasks');
  assert.equal(r.status, 200);
  r = await apiFetch(s, '/api/modules');
  assert.equal(r.status, 200);
  assert.ok(r.data.modules.length >= 3);
  // editor 可以看模块列表但不能禁用（config.write 仅 admin）
  r = await call(editor, '/api/modules');
  assert.equal(r.status, 200);
  r = await call(editor, '/api/modules/tool.documents/disable', { method: 'POST', body: '{}' });
  assert.equal(r.status, 403);
  // 取消不存在任务 404
  r = await apiFetch(s, '/api/tasks/not_exist/cancel', { method: 'POST', body: '{}' });
  assert.equal(r.status, 404);
  // 页面头部/CSP 与 TaskDrawer 静态安全：不含 innerHTML
  const html = await (await fetch(`${s.url}/`)).text();
  assert.match(html, /task-drawer\.js/);
  const drawer = fs.readFileSync(path.join(process.cwd(), 'public', 'task-drawer.js'), 'utf8');
  assert.ok(!/innerHTML/.test(drawer), 'TaskDrawer 不得使用 innerHTML 渲染用户数据');
  assert.ok(/textContent/.test(drawer));
  const cspResp = await fetch(`${s.url}/`);
  assert.match(cspResp.headers.get('content-security-policy') || '', /script-src 'self'/);
});
