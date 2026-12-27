// Phase 0 基线冒烟：服务启动、配置隔离、文档/表格/PPT 工具在隔离数据目录下可用
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startTestServer, useIsolatedEnv, apiFetch } from './helpers.js';

test('服务能启动：健康检查、配置接口、数据/工作目录隔离', async (t) => {
  const s = await startTestServer();
  t.after(() => s.stop());

  const health = await apiFetch(s, '/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.ok, true);
  assert.equal(health.data.name, 'aegis');

  const cfg = await apiFetch(s, '/api/config');
  assert.equal(cfg.status, 200);
  assert.equal(cfg.data.runtime.workspaceRoot, s.iso.workspaceRoot);

  const saved = await apiFetch(s, '/api/config', {
    method: 'POST',
    body: JSON.stringify({ agent: { maxToolRounds: 17 } }),
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.data.ok, true);
  const onDisk = JSON.parse(fs.readFileSync(path.join(s.iso.dataDir, 'config.json'), 'utf8'));
  assert.equal(onDisk.agent.maxToolRounds, 17);

  // 工作目录结构已按 WH_WORKSPACE_ROOT 初始化
  assert.ok(fs.existsSync(path.join(s.iso.workspaceRoot, 'memory', 'global')));
  assert.ok(fs.existsSync(path.join(s.iso.workspaceRoot, 'sessions')));
});

test('文档/表格/PPT 生成与读取工具冒烟', async (t) => {
  const iso = useIsolatedEnv('wh-tools-');
  t.after(() => iso.cleanup());
  const { executeTool } = await import('../server/tools/index.js');

  const out = await executeTool('create_docx', {
    path: 'workspace/冒烟测试.docx',
    markdown: '# 标题\n\n正文 **加粗** 与列表：\n\n- 第一项\n- 第二项\n',
  });
  assert.equal(out.ok, true, out.result);

  const read = await executeTool('read_file', { path: 'workspace/冒烟测试.docx' });
  assert.equal(read.ok, true, read.result);
  assert.match(read.result, /标题/);
  assert.match(read.result, /第一项/);

  const w = await executeTool('write_text_file', { path: 'workspace/hello.md', content: '你好，aegis' });
  assert.equal(w.ok, true, w.result);
  assert.equal(fs.readFileSync(path.join(iso.dataDir, 'workspace', 'hello.md'), 'utf8'), '你好，aegis');

  const x = await executeTool('create_xlsx', {
    path: 'workspace/表.xlsx',
    sheets: [{ name: 'Sheet1', rows: [['名称', '数量'], ['苹果', 3]] }],
  });
  assert.equal(x.ok, true, x.result);

  const p = await executeTool('create_pptx', {
    path: 'workspace/演示.pptx',
    slides: [{ title: '第一页', bullets: ['要点一', '要点二'] }],
  });
  assert.equal(p.ok, true, p.result);

  const files = await executeTool('list_files', {});
  assert.equal(files.ok, true, files.result);
  assert.match(files.result, /workspace\/冒烟测试\.docx/);
});
