// 隐藏失败路径：OAuth state 篡改/非法 URL、文件路径遍历、备份坏 zip
import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, apiFetch } from './helpers.js';
import { useIsolatedEnv } from './helpers.js';
const iso = useIsolatedEnv('wh-fuzz-'); process.on('exit', () => iso.cleanup());
test('OAuth/路径/备份 fuzz', async (t) => {
  const s = await startTestServer(); t.after(() => s.stop());
  await apiFetch(s, '/api/connector-hub/install', { method:'POST', body:JSON.stringify({ id:'oauth2' }) });
  await apiFetch(s, '/api/connector-hub/oauth2/enable', { method:'POST', body:'{}' });
  let r = await apiFetch(s, '/api/connector-hub/oauth2/oauth/callback?code=x&state=bogus');
  assert.equal(r.status,400, '伪造 state 必须拒绝');
  r = await apiFetch(s, '/api/connector-hub/oauth2/oauth/start', { method:'POST', body:JSON.stringify({ authUrl:'https://a.example/auth', tokenUrl:'file:///etc/passwd', clientId:'c', redirectUri:'http://127.0.0.1/cb' }) });
  assert.equal(r.status,400, 'file:// tokenUrl 必须拒绝');
  for (const p of ['../../etc/passwd', 'workspace/../../etc/passwd', '/etc/passwd', 'uploads/../config.json']) {
    const resp = await fetch(`${s.url}/api/files/raw?path=${encodeURIComponent(p)}`, { headers: { 'X-WH-Token': s.token } });
    assert.ok([400,403,404].includes(resp.status), '路径应拒绝: ' + p + ' => ' + resp.status);
  }
  // 坏 zip 恢复拒绝
  const fs = await import('node:fs/promises'); const path = await import('node:path');
  const bad = path.join(iso.dataDir, 'bad.zip'); await fs.writeFile(bad, 'not-a-zip');
  const { restoreBackup } = await import('../server/p0/backup.js');
  await assert.rejects(() => restoreBackup({ zipPath: bad, dataDir: path.join(iso.dataDir, 'restore') }));
});
