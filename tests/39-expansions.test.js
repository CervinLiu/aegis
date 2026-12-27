// 能力扩展：多语言仓库地图、Git 分支/暂存/合并/暂存区工具
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { useIsolatedEnv } from './helpers.js';

const iso = useIsolatedEnv('wh-expand-');
process.on('exit', () => iso.cleanup());

test('仓库地图多语言：Go / Rust / Java / Ruby / SQL 符号', async () => {
  const { executeTool } = await import('../server/tools/index.js');
  await executeTool('code_write', { path: 'src/main.go', content: 'package main\n\ntype Server struct {\n  Port int\n}\n\nfunc StartServer(p int) error {\n  return nil\n}\n\nfunc (s *Server) Stop() {}\n' });
  await executeTool('code_write', { path: 'src/lib.rs', content: 'pub struct Config {\n  pub name: String,\n}\npub enum Mode { Fast, Slow }\npub fn run_job(x: i32) -> i32 { x }\n' });
  await executeTool('code_write', { path: 'src/App.java', content: 'public class App {\n  public static void main(String[] args) {\n  }\n}\ninterface Runner { void run(); }\n' });
  await executeTool('code_write', { path: 'src/tool.rb', content: 'class Worker\n  def perform(task)\n  end\nend\ndef helper(x)\nend\n' });
  await executeTool('code_write', { path: 'sql/schema.sql', content: 'CREATE TABLE users (id INT, name TEXT);\nCREATE VIEW active_users AS SELECT * FROM users;\n' });
  const r = await executeTool('repo_map', { maxTokens: 8000, refresh: true });
  assert.equal(r.ok, true, r.result);
  assert.match(r.result, /src\/main\.go/);
  assert.match(r.result, /function StartServer/);
  assert.match(r.result, /type Server/);
  assert.match(r.result, /src\/lib\.rs/);
  assert.match(r.result, /pub|\[export\]/);
  assert.match(r.result, /Config/);
  assert.match(r.result, /run_job/);
  assert.match(r.result, /src\/App\.java/);
  assert.match(r.result, /class App/);
  assert.match(r.result, /Runner/);
  assert.match(r.result, /src\/tool\.rb/);
  assert.match(r.result, /Worker/);
  assert.match(r.result, /helper/);
  assert.match(r.result, /sql\/schema\.sql/);
  assert.match(r.result, /CREATE TABLE users|users/);
});

test('Git 扩展工具：分支创建/切换、暂存/取消暂存、提交、合并、stash、show', async () => {
  const { executeTool } = await import('../server/tools/index.js');
  await executeTool('git_init', {});
  let r = await executeTool('git_status', {});
  const mainBranch = String(r.data?.branch || 'main').split(/[\s.]+/)[0] || 'main';
  await executeTool('code_write', { path: 'base.txt', content: 'base\n' });
  await executeTool('git_stage', { files: ['base.txt'] });
  await executeTool('git_commit', { message: 'base commit' });

  r = await executeTool('git_branch', { action: 'create', name: 'feat-a' });
  assert.equal(r.ok, true, r.result);
  r = await executeTool('git_branch', { action: 'switch', name: 'feat-a' });
  assert.equal(r.ok, true, r.result);
  r = await executeTool('git_branch', { action: 'list' });
  assert.match(r.result, /feat-a/);
  await executeTool('code_write', { path: 'feature.txt', content: 'feature work\n' });
  // 取消暂存后再暂存
  await executeTool('git_stage', { all: true });
  r = await executeTool('git_unstage', {});
  assert.equal(r.ok, true, r.result);
  r = await executeTool('git_status', {});
  assert.match(r.result, /feature\.txt/);
  await executeTool('git_stage', { files: ['feature.txt'] });
  r = await executeTool('git_commit', { message: 'add feature' });
  assert.equal(r.ok, true, r.result);
  // stash push/list/pop
  await executeTool('code_write', { path: 'temp.txt', content: 'temp\n' });
  r = await executeTool('git_stash', { action: 'push', message: 'wip' });
  assert.equal(r.ok, true, r.result);
  r = await executeTool('git_stash', { action: 'list' });
  assert.match(r.result, /wip|stash/);
  r = await executeTool('git_stash', { action: 'pop' });
  assert.equal(r.ok, true, r.result);
  assert.ok(fs.existsSync(path.join(iso.dataDir, 'workspace', 'code', 'temp.txt')));
  // 切回主分支并合并 feat-a
  r = await executeTool('git_branch', { action: 'switch', name: mainBranch });
  assert.equal(r.ok, true, r.result);
  r = await executeTool('git_merge', { branch: 'feat-a' });
  assert.equal(r.ok, true, r.result);
  assert.ok(fs.existsSync(path.join(iso.dataDir, 'workspace', 'code', 'feature.txt')));
  r = await executeTool('git_show', { ref: 'HEAD' });
  assert.match(r.result, /add feature|feature/);
  r = await executeTool('git_branch', { action: 'delete', name: 'feat-a' });
  assert.equal(r.ok, true, r.result);
  // 拒绝删除主分支
  r = await executeTool('git_branch', { action: 'delete', name: mainBranch });
  assert.equal(r.ok, false);
  assert.match(r.result, /拒绝/);
});
