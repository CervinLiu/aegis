// 上下文分享增强：快照消息/事件/goal/摘要，敏感信息脱敏，可吊销
import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, apiFetch } from './helpers.js';
test('context 分享：快照+脱敏+公开页+吊销', async (t) => {
  const s = await startTestServer(); t.after(() => s.stop());
  let r = await apiFetch(s, '/api/sessions', { method:'POST', body:JSON.stringify({ title:'ctx share' }) });
  const id = r.data.sessionId;
  r = await apiFetch(s, `/api/conversations/${id}/goal`, { method:'POST', body:JSON.stringify({ text:'分享目标 sk-secret123456 password=hunter2', criteria:['file_exists:workspace/a'] }) });
  assert.equal(r.status,200);
  r = await apiFetch(s, '/api/shares', { method:'POST', body:JSON.stringify({ kind:'context', conversationId:id, title:'上下文快照', contextOptions:{ eventLimit:20 }, ttlMs:60000 }) });
  assert.equal(r.status,200,JSON.stringify(r.data));
  const token = r.data.token;
  const page = await fetch(`${s.url}/s/${token}`); const html = await page.text();
  assert.equal(page.status,200);
  assert.match(html, /上下文快照/);
  assert.match(html, /分享目标/);
  assert.match(html, /\[REDACTED_KEY\]/); // 目标里的密钥应脱敏
  assert.ok(!html.includes('sk-secret123456'), '公开页不应包含原始密钥');
  r = await apiFetch(s, `/api/shares/${token}`, { method:'DELETE' });
  assert.equal(r.status,200);
  const gone = await fetch(`${s.url}/s/${token}`); assert.equal(gone.status,404);
});
