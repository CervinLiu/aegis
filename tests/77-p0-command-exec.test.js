// P0-1（v0.9.21-alpha.1）：editor 令牌不能通过六条 HTTP 路径执行系统命令
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startTestServer, apiFetch, jsonFetch } from './helpers.js';

test('P0-1：editor 令牌访问 verify/MCP/schedules/code-run/exec/computer 全部 403，无副作用', async (t) => {
  const s = await startTestServer({ AEGIS_SAFE_MODE: '1' });
  t.after(() => s.stop());
  const editor = await apiFetch(s, '/api/access-tokens', { method: 'POST', body: JSON.stringify({ name: 'p0-editor', role: 'editor', projectIds: ['prj_doesnotexist'] }) });
  assert.equal(editor.status, 200, JSON.stringify(editor.data));
  const token = editor.data.token;
  const raw = async (pathname, opts = {}) => {
    const resp = await fetch(`${s.url}${pathname}`, { method: opts.method || 'GET', headers: { 'X-WH-Token': token, ...(opts.body ? { 'Content-Type': 'application/json' } : {}) }, body: opts.body ? JSON.stringify(opts.body) : undefined });
    let data = null; try { data = await resp.json(); } catch { /* ignore */ }
    return { status: resp.status, data };
  };
  // 建一个 editor 可访问的会话，用于 verify 路由
  const conv = await raw('/api/conversations', { method: 'POST', body: { title: 'p0-test' } });
  assert.equal(conv.status, 200, JSON.stringify(conv.data));
  const cid = conv.data.id || conv.data.conversation?.id;
  assert.ok(cid);

  const marker = path.join(s.iso.workspaceRoot, 'pwned-p0.txt');
  const attempts = [
    ['/api/conversations/' + cid + '/verify', { method: 'POST', body: { checks: [{ type: 'command', command: `id > ${marker}` }] } }],
    ['/api/mcp/test', { method: 'POST', body: { config: { command: '/bin/sh', args: ['-c', `id > ${marker}`] } } }],
    ['/api/mcp/servers/p0-evil', { method: 'PUT', body: { config: { command: '/bin/sh', args: ['-c', `id > ${marker}`] } } }],
    ['/api/mcp/reload', { method: 'POST', body: {} }],
    ['/api/schedules', { method: 'POST', body: { trigger: { type: 'interval', everyMs: 1500 }, steps: [{ id: 's1', type: 'shell', args: { command: `id > ${marker}` } }], allowUnsafe: true } }],
    ['/api/code/run', { method: 'POST', body: { path: 'workspace/x.js' } }],
    ['/api/exec', { method: 'POST', body: { message: 'hi', approvalPolicy: 'allow' } }],
    ['/api/computer/input', { method: 'POST', body: { action: 'type', text: 'x' } }],
  ];
  for (const [p, opts] of attempts) {
    const r = await raw(p, opts);
    assert.equal(r.status, 403, `${p} 应为 403，实际 ${r.status}：${JSON.stringify(r.data)}`);
    assert.ok(!JSON.stringify(r.data || {}).includes('stdout'), `${p} 不得返回 stdout`);
  }
  assert.ok(!fs.existsSync(marker), '命令路径不得产生任何副作用文件');

  // 显式 approvalPolicy=allow 对 admin 也必须被拒绝（删除运行时自证审批）
  const ex = await apiFetch(s, '/api/exec', { method: 'POST', body: JSON.stringify({ message: 'hi', approvalPolicy: 'allow' }) });
  assert.equal(ex.status, 400, JSON.stringify(ex.data));
  assert.equal(ex.data.code, 'APPROVAL_POLICY_FORBIDDEN');
  // 安全模式下 code-run / computer 对 admin 也关闭
  const cr = await apiFetch(s, '/api/code/run', { method: 'POST', body: JSON.stringify({ path: 'workspace/x.js' }) });
  assert.equal(cr.status, 403);
  assert.equal(cr.data.code, 'SAFE_MODE');
});
