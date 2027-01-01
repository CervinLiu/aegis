// 备份 API：创建/列出/受权
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startTestServer, apiFetch } from './helpers.js';
test('备份 API：创建+列出；未授权拒绝', async (t) => {
  const s = await startTestServer(); t.after(() => s.stop());
  let r = await apiFetch(s, '/api/backup', { method:'POST', body:'{}' });
  assert.equal(r.status,200,JSON.stringify(r.data)); assert.ok(fs.existsSync(r.data.path));
  r = await apiFetch(s, '/api/backups');
  assert.equal(r.status,200); assert.ok(r.data.backups.some((b)=>b.name.endsWith('.zip')));
  const unauth = await fetch(`${s.url}/api/backups`); assert.equal(unauth.status,401);
  // 远程 admin token 不能恢复数据（只允许本机/root）
  let tok = await apiFetch(s, '/api/access-tokens', { method:'POST', body:JSON.stringify({ name:'admin-remote', role:'admin' }) });
  const resp = await fetch(`${s.url}/api/backup/restore`, { method:'POST', headers:{ 'Content-Type':'application/json', 'X-WH-Token': tok.data.token }, body:JSON.stringify({ zipPath: r.data.backups[0].path }) });
  assert.equal(resp.status,403);
  assert.ok(path.basename(r.data.backups[0].name).startsWith('aegis-backup-'));
});
