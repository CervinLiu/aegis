// v0.9.6 代码托管闭环：本地 git remote/push/pull/fetch + GitHub PR/评论/检查 + GitLab MR（mock API）
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { useIsolatedEnv } from './helpers.js';

const iso = useIsolatedEnv('wh-codehosts-');
process.on('exit', () => iso.cleanup());

test('Git 远程：remote add/list、push 到本地 bare、fetch、pull', async () => {
  const { executeTool } = await import('../server/tools/index.js');
  const code = path.join(iso.dataDir, 'workspace', 'code');
  fs.mkdirSync(code, { recursive: true });
  fs.writeFileSync(path.join(code, 'a.txt'), 'one\n');
  let r = await executeTool('git_init', {});
  assert.equal(r.ok, true, r.result);
  const bare = path.join(iso.base, 'remote.git');
  execFileSync('git', ['init', '--bare', bare], { stdio: 'ignore' });
  r = await executeTool('git_remote', { action: 'add', name: 'origin', url: bare });
  assert.equal(r.ok, true, r.result);
  r = await executeTool('git_remote', { action: 'list' });
  assert.equal(r.ok, true, r.result);
  assert.match(r.result, /origin/);
  r = await executeTool('git_push', { remote: 'origin' });
  assert.equal(r.ok, true, r.result);
  // bare 中应出现提交
  const log = execFileSync('git', ['--git-dir', bare, 'log', '--oneline', '-1'], { encoding: 'utf8' });
  assert.match(log, /init|snapshot|harness/i);
  // 另建克隆提交并 push，再在原仓库 pull
  const other = path.join(iso.base, 'other');
  execFileSync('git', ['clone', '-q', bare, other], { stdio: 'ignore' });
  execFileSync('git', ['config', 'user.name', 'Other'], { cwd: other });
  execFileSync('git', ['config', 'user.email', 'other@example.test'], { cwd: other });
  fs.writeFileSync(path.join(other, 'b.txt'), 'two\n');
  execFileSync('git', ['add', '-A'], { cwd: other });
  execFileSync('git', ['commit', '-q', '-m', 'second'], { cwd: other });
  execFileSync('git', ['push', '-q', 'origin', 'HEAD'], { cwd: other });
  r = await executeTool('git_fetch', { remote: 'origin' });
  assert.equal(r.ok, true, r.result);
  r = await executeTool('git_pull', { remote: 'origin', rebase: true });
  assert.equal(r.ok, true, r.result);
  assert.ok(fs.existsSync(path.join(code, 'b.txt')), 'pull 后应拿到 b.txt');
  r = await executeTool('git_remote', { action: 'remove', name: 'origin' });
  assert.equal(r.ok, true, r.result);
  // 非法 URL 拒绝
  r = await executeTool('git_remote', { action: 'add', name: 'bad', url: 'ext::sh -c whoami' });
  assert.equal(r.ok, false);
});

test('GitHub/GitLab API：PR 创建/列表/查看/评论/checks 与 MR 创建（本地 mock，无需网络）', async () => {
  const calls = [];
  const srv = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      let body = null; try { body = raw ? JSON.parse(raw) : null; } catch { /* ignore */ }
      calls.push({ method: req.method, url: req.url, headers: req.headers, body });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (req.url.includes('/pulls') && req.method === 'POST') {
        res.end(JSON.stringify({ number: 7, html_url: 'https://github.test/acme/demo/pull/7', title: body?.title }));
      } else if (req.url.includes('/pulls/7')) {
        res.end(JSON.stringify({ number: 7, title: 'PR seven', state: 'open', merged: false, head: { ref: 'feature' }, base: { ref: 'main' }, html_url: 'https://github.test/acme/demo/pull/7', body: 'desc' }));
      } else if (req.url.includes('/pulls?')) {
        res.end(JSON.stringify([{ number: 7, title: 'PR seven', state: 'open', head: { ref: 'feature' }, base: { ref: 'main' }, html_url: 'https://github.test/acme/demo/pull/7' }]));
      } else if (req.url.includes('/issues/7/comments')) {
        res.end(JSON.stringify({ id: 99, html_url: 'https://github.test/c/99' }));
      } else if (req.url.includes('/check-runs')) {
        res.end(JSON.stringify({ total_count: 1, check_runs: [{ name: 'build', status: 'completed', conclusion: 'success', html_url: 'https://github.test/check/1' }] }));
      } else if (req.url.includes('/merge_requests') && req.method === 'POST') {
        res.end(JSON.stringify({ iid: 3, web_url: 'https://gitlab.test/group/sub/-/merge_requests/3', title: body?.title }));
      } else if (req.url.includes('/merge_requests?')) {
        res.end(JSON.stringify([{ iid: 3, title: 'MR three', state: 'opened', source_branch: 'feature', target_branch: 'main', web_url: 'https://gitlab.test/group/sub/-/merge_requests/3' }]));
      } else res.end(JSON.stringify({ ok: true }));
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  srv.unref();
  const base = `http://127.0.0.1:${srv.address().port}`;
  process.env.GITHUB_TOKEN = 'gh-test-token';
  process.env.GITHUB_API_BASE = base;
  process.env.GITLAB_TOKEN = 'gl-test-token';
  process.env.GITLAB_API_BASE = base;
  const { executeTool } = await import('../server/tools/index.js');
  let r = await executeTool('github_pr_create', { repo: 'acme/demo', title: 'PR seven', head: 'feature', base: 'main', body: 'desc' });
  assert.equal(r.ok, true, r.result);
  assert.match(r.result, /#7/);
  assert.equal(calls[0].headers.authorization, 'Bearer gh-test-token');
  assert.equal(calls[0].body.title, 'PR seven');
  r = await executeTool('github_pr_list', { repo: 'acme/demo' });
  assert.equal(r.ok, true, r.result);
  assert.match(r.result, /#7/);
  r = await executeTool('github_pr_view', { repo: 'acme/demo', number: 7 });
  assert.equal(r.ok, true, r.result);
  assert.match(r.result, /PR seven/);
  r = await executeTool('github_pr_comment', { repo: 'acme/demo', number: 7, body: 'review ok' });
  assert.equal(r.ok, true, r.result);
  assert.match(r.result, /comment 99/);
  r = await executeTool('github_checks', { repo: 'acme/demo', ref: 'abc123' });
  assert.equal(r.ok, true, r.result);
  assert.match(r.result, /build: completed\/success/);
  r = await executeTool('gitlab_mr_create', { repo: 'group/sub', title: 'MR three', source_branch: 'feature', target_branch: 'main', description: 'desc' });
  assert.equal(r.ok, true, r.result);
  assert.match(r.result, /!3/);
  const glCall = calls.find((c) => c.url.includes('/projects/group%2Fsub/merge_requests'));
  assert.ok(glCall);
  assert.equal(glCall.headers['private-token'], 'gl-test-token');
  assert.equal(glCall.body.title, 'MR three');
  r = await executeTool('gitlab_mr_list', { repo: 'group/sub' });
  assert.equal(r.ok, true, r.result);
  assert.match(r.result, /!3/);
  // 缺少 token 报错（清掉 env + code-hosts）
  delete process.env.GITHUB_TOKEN;
  r = await executeTool('github_pr_list', { repo: 'acme/demo' });
  assert.equal(r.ok, false);
  assert.match(r.result, /token/i);
});
