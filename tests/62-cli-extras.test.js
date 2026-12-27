// v0.9.6 CLI 扩展：agents/team/projects/tokens/sites/shares 命令
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { startTestServer } from './helpers.js';

test('CLI 扩展命令：项目/团队/令牌/站点/分享/子代理/外部 Agent', async (t) => {
  const s = await startTestServer();
  t.after(() => s.stop());
  const cli = path.resolve(import.meta.dirname, '..', 'cli.js');
  const run = (...args) => execFileSync(process.execPath, [cli, '--url', s.url, '--token', s.token, ...args], { encoding: 'utf8', timeout: 60000 });
  // 项目
  let out = run('projects', 'create', 'CLI项目', '--instructions', '回答结尾加[CLI]');
  assert.match(out, /已创建项目：proj_/);
  out = run('projects', 'list');
  assert.match(out, /CLI项目/);
  const projId = /proj_[a-f0-9]+/.exec(out)?.[0];
  // 会话 + 绑定项目
  const conv = await fetch(`${s.url}/api/conversations`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-WH-Token': s.token }, body: JSON.stringify({ title: 'CLI会话' }) }).then((r) => r.json());
  const convId = conv.conversation.id;
  out = run('projects', 'use', convId, projId);
  assert.match(out, /已绑定/);
  // 团队任务
  out = run('team', 'create', 'CLI任务A', '--assignee', 'worker', '--desc', 'cli');
  assert.match(out, /已创建：task_/);
  out = run('team', 'list');
  assert.match(out, /CLI任务A/);
  // 令牌
  out = run('tokens', 'create', 'CLI只读', '--role', 'viewer', '--limit', '3');
  assert.match(out, /已创建访问令牌（仅显示一次）：wh_/);
  out = run('tokens', 'list');
  assert.match(out, /CLI只读/);
  // 站点发布
  fs.mkdirSync(path.join(s.iso.dataDir, 'workspace', 'cli-site'), { recursive: true });
  fs.writeFileSync(path.join(s.iso.dataDir, 'workspace', 'cli-site', 'index.html'), '<h1>CLI site</h1>');
  out = run('sites', 'publish', 'workspace/cli-site', '--name', 'cli-site');
  assert.match(out, /已发布：.*\/sites\/cli-site\//);
  out = run('sites', 'list');
  assert.match(out, /cli-site/);
  // 分享
  out = run('shares', 'create', '--text', 'CLI 分享内容', '--title', 'CLI分享');
  assert.match(out, /分享链接：.*\/s\/[a-f0-9]+/);
  out = run('shares', 'list');
  assert.match(out, /CLI分享/);
  // 子代理列表 / 外部 Agent 列表（空也可）
  out = run('agents', 'list');
  assert.match(out, /没有子代理|agent/);
  out = run('external', 'list');
  assert.match(out, /claude|codex|可用|未安装/);
});
