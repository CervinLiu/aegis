// uploads 按会话隔离：上传路径带 session/project scope；跨会话工具读取失败
import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, apiFetch } from './helpers.js';
test('uploads 会话隔离：两会话上传文件互不可读；files API conversationId 作用域', async (t) => {
  const s = await startTestServer();
  t.after(() => s.stop());
  let r = await apiFetch(s, '/api/sessions', { method: 'POST', body: JSON.stringify({ title: 'up-a' }) }); const a = r.data.sessionId;
  r = await apiFetch(s, '/api/sessions', { method: 'POST', body: JSON.stringify({ title: 'up-b' }) }); const b = r.data.sessionId;
  const paths = {};
  for (const [sid, name] of [[a, 'a.txt'], [b, 'b.txt']]) {
    const fd = new FormData(); fd.append('files', new Blob(['secret-' + sid], { type: 'text/plain' }), name);
    const resp = await fetch(`${s.url}/api/upload?conversationId=${sid}`, { method: 'POST', headers: { 'X-WH-Token': s.token }, body: fd });
    assert.equal(resp.status, 200);
    const data = await resp.json();
    assert.ok(data.files[0].path.includes(`uploads/${'sessions/'}${sid}/`), data.files[0].path);
    paths[sid] = data.files[0].path;
  }
  // files/raw 作用域：A 能读自己的 uploads/a.txt，B 的同名路径读不到 A
  let resp = await fetch(`${s.url}/api/files/raw?path=${encodeURIComponent(paths[a])}&conversationId=${a}`, { headers: { 'X-WH-Token': s.token } });
  assert.equal(resp.status, 200);
  resp = await fetch(`${s.url}/api/files/raw?path=${encodeURIComponent(paths[a])}&conversationId=${b}`, { headers: { 'X-WH-Token': s.token } });
  assert.equal(resp.status, 403, 'B 不应读取 A 的上传');
  resp = await fetch(`${s.url}/api/files/raw?path=${encodeURIComponent(paths[a])}`, { headers: { 'X-WH-Token': s.token } });
  assert.equal(resp.status, 403, '缺少 conversationId 不得读取作用域文件');
  for (const api of ['preview','download']) {
    let q = await fetch(`${s.url}/api/files/${api}?path=${encodeURIComponent(paths[a])}&conversationId=${a}`, { headers: { 'X-WH-Token': s.token } });
    assert.equal(q.status, 200, api + ' 正确作用域应可读');
    q = await fetch(`${s.url}/api/files/${api}?path=${encodeURIComponent(paths[a])}&conversationId=${b}`, { headers: { 'X-WH-Token': s.token } });
    assert.ok([403,404].includes(q.status), api + ' 错作用域应拒绝');
  }
  // files 列表作用域
  r = await apiFetch(s, `/api/files?folder=uploads&conversationId=${a}`);
  assert.ok(r.data.files.some((f) => String(f.name).endsWith('_a.txt')));
  assert.ok(!r.data.files.some((f) => String(f.name).endsWith('_b.txt')));
});
