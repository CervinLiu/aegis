// P0-08：项目 rootDir 文件工具隔离；两个项目会话不能通过 workspace/ 互读；符号链接逃逸仍被拒
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { useIsolatedEnv } from './helpers.js';

const iso = useIsolatedEnv('wh-projwork-');
process.on('exit', () => iso.cleanup());

test('项目 rootDir：项目会话 workspace/ 映射到独立 cwd；跨项目不可读；symlink 拒绝', async () => {
  const { executeTool } = await import('../server/tools/index.js');
  const { getProject } = await import('../server/p0/projects.js');
  const store = await import('../server/store.js');
  let r = await executeTool('project_create', { name: '工作目录甲', instructions: '甲' });
  assert.equal(r.ok, true, r.result);
  const p1 = r.data;
  assert.equal(p1.rootDir, `projects/${p1.id}`);
  r = await executeTool('project_create', { name: '工作目录乙' });
  assert.equal(r.ok, true, r.result);
  const p2 = r.data;
  const c1 = await store.createConversation({ title: 'projwork-1' });
  const c2 = await store.createConversation({ title: 'projwork-2' });
  r = await executeTool('project_use', { projectId: p1.id }, { conversationId: c1.id, conversation: c1 });
  assert.equal(r.ok, true, r.result);
  r = await executeTool('project_use', { projectId: p2.id }, { conversationId: c2.id, conversation: c2 });
  assert.equal(r.ok, true, r.result);
  const a = await store.getConversation(c1.id); const b = await store.getConversation(c2.id);
  assert.equal(a.projectRoot, `projects/${p1.id}`);
  assert.equal(b.projectRoot, `projects/${p2.id}`);
  // 甲写 workspace/note.md → 落盘在 projects/<甲>/note.md
  r = await executeTool('write_text_file', { path: 'workspace/note.md', content: '甲的内容' }, { conversationId: a.id, conversation: a });
  assert.equal(r.ok, true, r.result);
  const f1 = path.join(iso.dataDir, 'workspace', 'projects', p1.id, 'note.md');
  assert.equal(fs.readFileSync(f1, 'utf8'), '甲的内容');
  // 乙读自己的 workspace/note.md 不应看到甲的
  r = await executeTool('read_file', { path: 'workspace/note.md' }, { conversationId: b.id, conversation: b });
  assert.equal(r.ok, false, '乙项目不应读到甲项目的文件');
  // 乙写自己的同名文件，互不影响
  r = await executeTool('write_text_file', { path: 'workspace/note.md', content: '乙的内容' }, { conversationId: b.id, conversation: b });
  assert.equal(r.ok, true, r.result);
  const f2 = path.join(iso.dataDir, 'workspace', 'projects', p2.id, 'note.md');
  assert.equal(fs.readFileSync(f2, 'utf8'), '乙的内容');
  r = await executeTool('read_file', { path: 'workspace/note.md' }, { conversationId: a.id, conversation: a });
  assert.match(r.result, /甲的内容/);
  // 符号链接逃逸：项目目录内链到 data/config.json，读取应被拒绝
  const outside = path.join(iso.workspaceRoot, 'outside.txt');
  fs.writeFileSync(outside, 'outside-project');
  const evil = path.join(iso.dataDir, 'workspace', 'projects', p1.id, 'evil.md');
  fs.symlinkSync(outside, evil);
  r = await executeTool('read_file', { path: 'workspace/evil.md' }, { conversationId: a.id, conversation: a });
  assert.equal(r.ok, false, 'symlink 读写必须被拒绝');
  assert.match(r.result, /禁止访问|越界|非法/);
  // rootDir 校验
  r = await executeTool('project_update', { id: p1.id, rootDir: '../escape' });
  assert.equal(r.ok, false);
});

test('未绑定项目也按会话隔离 workspace；sessions/<id> 下产物不被另一会话读取', async () => {
  const { executeTool } = await import('../server/tools/index.js');
  const store = await import('../server/store.js');
  const a = await store.createConversation({ title: 'sess-a' });
  const b = await store.createConversation({ title: 'sess-b' });
  let r = await executeTool('write_text_file', { path: 'workspace/private.md', content: 'A-only' }, { conversationId: a.id, conversation: a });
  assert.equal(r.ok, true, r.result);
  assert.ok(fs.existsSync(path.join(iso.dataDir, 'workspace', 'sessions', a.id, 'private.md')));
  r = await executeTool('read_file', { path: 'workspace/private.md' }, { conversationId: b.id, conversation: b });
  assert.equal(r.ok, false, '另一会话不应读到该会话的 workspace');
});
