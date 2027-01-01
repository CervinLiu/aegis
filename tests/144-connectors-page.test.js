// OAuth 连接器前端入口页面
import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';
test('connectors.html 存在且含 OAuth 表单', async (t) => {
  const s = await startTestServer(); t.after(() => s.stop());
  const r = await fetch(s.url + '/connectors.html'); const html = await r.text();
  assert.equal(r.status, 200); assert.match(html, /OAuth2 连接器/); assert.match(html, /开始授权/);
  assert.match(html, /connectors.js/);
});
