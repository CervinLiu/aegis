// Phase 3 B3-01 代码工程：TypeScript/PostCSS 检查、精确编辑 diff、项目搜索预览、git 工具
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { useIsolatedEnv } from './helpers.js';

const iso = useIsolatedEnv('wh-code-');
process.on('exit', () => iso.cleanup());

test('TypeScript 项目类型检查与 CSS 解析检查', async () => {
  const { executeTool } = await import('../server/tools/index.js');
  const { projectCheck } = await import('../server/p0/code-project.js');
  await executeTool('code_write', { path: 'src/math.ts', content: 'export function add(a: number, b: number): number {\n  return a + b;\n}\n' });
  await executeTool('code_write', { path: 'src/app.ts', content: "import { add } from './math';\nexport const x: number = add(1, '2');\n" });
  await executeTool('code_write', { path: 'src/ok.ts', content: 'export const ok: string = "hi";\n' });
  await executeTool('code_write', { path: 'src/bad.css', content: '.a { color: red; ' });
  await executeTool('code_write', { path: 'src/good.css', content: '.a { content: "}{"; color: red; }\n' });

  const check = await projectCheck({});
  assert.equal(check.ok, false);
  const tsIssue = check.issues.find((i) => i.path.includes('app.ts'));
  assert.ok(tsIssue, `应报告 app.ts 类型错误，实际：${JSON.stringify(check.issues)}`);
  assert.match(tsIssue.message, /string|number|类型/);
  assert.ok(!check.issues.some((i) => i.path.includes('ok.ts')), '正确 TS 文件不应报错');
  assert.ok(!check.issues.some((i) => i.path.includes('good.css')), '字符串里的大括号不应误报');
  const cssIssue = check.issues.find((i) => i.path.includes('bad.css'));
  assert.ok(cssIssue && /CSS|Unclosed|Syntax/i.test(cssIssue.message));
});

test('精确编辑：多处匹配报候选行号、唯一匹配返回 diff、replace_all 全部替换', async () => {
  const { executeTool } = await import('../server/tools/index.js');
  await executeTool('write_text_file', { path: 'workspace/note.md', content: '第一行 同名\n第二行 其他\n第三行 同名\n' });

  let r = await executeTool('edit_file_text', { path: 'workspace/note.md', find: '同名', replace: '唯一' });
  assert.equal(r.ok, false, '多处匹配默认应拒绝');
  assert.match(r.result, /2 处/);
  assert.match(r.result, /1、3/);

  r = await executeTool('edit_file_text', { path: 'workspace/note.md', find: '第二行 其他', replace: '第二行 已改' });
  assert.equal(r.ok, true, r.result);
  assert.match(r.diff, /@@/);
  assert.match(r.diff, /- 第二行 其他/);
  assert.match(r.diff, /\+ 第二行 已改/);

  r = await executeTool('edit_file_text', { path: 'workspace/note.md', find: '同名', replace: '都改', replace_all: true });
  assert.equal(r.ok, true, r.result);
  const text = fs.readFileSync(path.join(iso.dataDir, 'workspace', 'note.md'), 'utf8');
  assert.match(text, /第一行 都改/);
  assert.match(text, /第三行 都改/);
});

test('项目搜索替换：dryRun 返回行号+上下文，include glob 过滤，写入生效', async () => {
  const { executeTool } = await import('../server/tools/index.js');
  await executeTool('code_write', { path: 'src/a.ts', content: 'const oldName = 1;\nconsole.log(oldName);\n' });
  await executeTool('code_write', { path: 'src/sub/b.ts', content: 'export const oldName = 2;\n' });
  await executeTool('code_write', { path: 'docs/readme.md', content: 'oldName in docs\n' });

  const preview = await executeTool('code_project_replace', { find: 'oldName', replace: 'newName', include: 'src/**/*.ts', dryRun: true });
  assert.equal(preview.ok, true);
  assert.match(preview.result, /2 个文件、共 3 处/);
  assert.match(preview.result, /src\/a\.ts/);
  assert.match(preview.result, /> 1 \| const oldName/);
  assert.match(preview.result, /src\/sub\/b\.ts/);
  assert.ok(!preview.result.includes('docs/readme.md'));

  const applied = await executeTool('code_project_replace', { find: 'oldName', replace: 'newName', include: 'src/**/*.ts', dryRun: false });
  assert.equal(applied.ok, true);
  const a = fs.readFileSync(path.join(iso.dataDir, 'workspace', 'code', 'src', 'a.ts'), 'utf8');
  assert.match(a, /const newName/);
  assert.match(a, /console\.log\(newName\)/);
  const doc = fs.readFileSync(path.join(iso.dataDir, 'workspace', 'code', 'docs', 'readme.md'), 'utf8');
  assert.match(doc, /oldName in docs/, '未匹配 include 的文件不应被改');
});

test('git 工具：init/status/diff/commit/log/checkout', async () => {
  const { executeTool } = await import('../server/tools/index.js');
  let r = await executeTool('git_init', {});
  assert.equal(r.ok, true, r.result);
  await executeTool('code_write', { path: 'hello.js', content: 'console.log("v1");\n' });
  r = await executeTool('git_status', {});
  assert.match(r.result, /hello\.js/);
  r = await executeTool('git_commit', { message: 'add hello' });
  assert.equal(r.ok, true, r.result);
  await executeTool('code_write', { path: 'hello.js', content: 'console.log("v2");\n' });
  r = await executeTool('git_diff', {});
  assert.match(r.result, /\+console\.log\("v2"\)/);
  assert.match(r.result, /-console\.log\("v1"\)/);
  r = await executeTool('git_log', { limit: 5 });
  assert.match(r.result, /add hello/);
  r = await executeTool('git_checkout', { ref: 'HEAD', file: 'hello.js' });
  assert.equal(r.ok, true, r.result);
  const after = fs.readFileSync(path.join(iso.dataDir, 'workspace', 'code', 'hello.js'), 'utf8');
  assert.match(after, /v1/);
});
