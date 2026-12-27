// Phase 4 竞品本地核心功能（Top10）：信任、Repo Map、worktree、spec、知识库、导出导入、@引用/预算、目标/心跳、只读子代理、角色路由
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { useIsolatedEnv, startTestServer, apiFetch, sleep } from './helpers.js';

const iso = useIsolatedEnv('wh-feat-');
process.on('exit', () => iso.cleanup());

test('L-02 工作区信任：有本地配置未信任时规则为空；信任后加载；配置改动后重新受限', async () => {
  const ws = iso.workspaceRoot;
  fs.writeFileSync(path.join(ws, 'AGENTS.md'), '规则：回答必须带暗号。\n', 'utf8');
  const trust = await import('../server/p0/trust.js');
  let st = await trust.getTrustStatus();
  assert.equal(st.trusted, false);
  assert.equal(st.restricted, true);
  const rulesMod = await import('../server/p0/rules.js');
  let rules = await rulesMod.loadProjectRules();
  assert.equal(rules.text, '');

  await trust.setTrust(true);
  st = await trust.getTrustStatus();
  assert.equal(st.trusted, true);
  rules = await rulesMod.loadProjectRules();
  assert.match(rules.text, /必须带暗号/);

  // 修改本地配置后指纹变化 → 自动回到受限模式
  fs.writeFileSync(path.join(ws, 'AGENTS.md'), '规则：被篡改。\n', 'utf8');
  st = await trust.getTrustStatus();
  assert.equal(st.trusted, false);
  assert.equal(st.reason, 'changed');
  await trust.setTrust(true);
});

test('L-01 仓库地图：TS/Python 符号、预算截断与缓存增量', async () => {
  const { executeTool } = await import('../server/tools/index.js');
  await executeTool('code_write', { path: 'src/math.ts', content: 'export function add(a: number, b: number): number {\n  return a + b;\n}\nexport interface Point { x: number; y: number }\nexport const VERSION = "1.0";\n' });
  await executeTool('code_write', { path: 'src/util.py', content: 'def helper(x):\n    return x * 2\n\nclass Worker:\n    def run(self):\n        pass\n' });
  let r = await executeTool('repo_map', { maxTokens: 4000 });
  assert.equal(r.ok, true, r.result);
  assert.match(r.result, /src\/math\.ts/);
  assert.match(r.result, /function add/);
  assert.match(r.result, /interface Point/);
  assert.match(r.result, /VERSION/);
  assert.match(r.result, /src\/util\.py/);
  assert.match(r.result, /function helper/);
  assert.match(r.result, /class Worker/);
  assert.equal(r.data.files, 2);

  // 第二次走缓存：changed=0
  r = await executeTool('repo_map', { maxTokens: 4000 });
  assert.equal(r.data.changed, 0);
  // 改一个文件只更新该文件
  await executeTool('code_write', { path: 'src/new.ts', content: 'export class NewThing {}\n' });
  r = await executeTool('repo_map', {});
  assert.equal(r.data.changed, 1);
  assert.match(r.result, /NewThing/);
  // 小预算触发截断（先加一个符号较多的文件使地图超过 1200 字符下限）
  const manyFns = Array.from({ length: 25 }, (_, i) => `export function fn${i}(value: number): number {\n  return value + ${i};\n}`).join('\n');
  await executeTool('code_write', { path: 'src/big.ts', content: manyFns });
  r = await executeTool('repo_map', { maxTokens: 150 });
  assert.equal(r.data.truncated, true);
  assert.match(r.result, /已省略/);
});

test('L-05 Git worktree 与 L-07 规格契约 / L-15 知识库', async () => {
  const { executeTool } = await import('../server/tools/index.js');
  await executeTool('git_init', {});
  await executeTool('code_write', { path: 'feature.js', content: 'export const a = 1;\n' });
  await executeTool('git_commit', { message: 'base' });
  let r = await executeTool('worktree_create', { name: 'feat-a' });
  assert.equal(r.ok, true, r.result);
  assert.match(r.result, /worktree/);
  r = await executeTool('worktree_list', {});
  assert.match(r.result, /feat-a/);
  r = await executeTool('worktree_remove', { name: 'feat-a', force: true });
  assert.equal(r.ok, true, r.result);

  r = await executeTool('spec_create', {
    topic: 'demo',
    requirements: '做一个演示功能',
    design: '前后端各一个模块',
    tasks: [{ id: 'T1', title: '搭骨架' }, { id: 'T2', title: '实现接口', depends: ['T1'] }, { id: 'T3', title: '写测试', depends: ['T2'] }],
  });
  assert.equal(r.ok, true, r.result);
  assert.match(r.result, /T1\+T2|T1 → T2/);
  assert.match(r.result, /依赖波次：T1 → T2 → T3/);
  r = await executeTool('spec_update_task', { topic: 'demo', id: 'T1', done: true });
  assert.equal(r.ok, true, r.result);
  assert.match(r.result, /下一波：T2/);
  r = await executeTool('spec_tasks', { topic: 'demo' });
  assert.match(r.result, /\[x\] T1/);
  assert.match(r.result, /下一波可执行：T2/);

  r = await executeTool('knowledge_write', { title: '项目背景', content: '客户是蓝鲸科技，验收标准是零缺陷。', tags: ['背景'] });
  assert.equal(r.ok, true, r.result);
  assert.match(r.result, /workspace\/knowledge/);
  r = await executeTool('knowledge_search', { query: '蓝鲸科技' });
  assert.match(r.result, /项目背景|workspace\/knowledge/);
});

test('L-19 只读角色：executeTool 阻断写操作、仅放行只读工具', async () => {
  const tools = await import('../server/tools/index.js');
  assert.equal(tools.isReadOnlyTool('read_file'), true);
  assert.equal(tools.isReadOnlyTool('write_text_file'), false);
  let r = await tools.executeTool('write_text_file', { path: 'workspace/ro.md', content: 'x' }, { readOnly: true });
  assert.equal(r.ok, false);
  assert.match(r.result, /只读/);
  r = await tools.executeTool('list_files', {}, { readOnly: true });
  assert.equal(r.ok, true);
  const conv = { id: 'c_g', goal: { text: '完成目标', criteria: ['标准1'], status: 'active' } };
  r = await tools.executeTool('goal_update', { status: 'done', note: '已自检' }, { conversation: conv });
  assert.equal(r.ok, true);
  assert.equal(conv.goal.status, 'done');
});

test('会话导出/导入/搜索/批量删除、目标与上下文预算、@引用注入（带 mock LLM）', async (t) => {
  const requests = [];
  const mock = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      let body = {};
      try { body = JSON.parse(raw || '{}'); } catch { /* ignore */ }
      requests.push(body);
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: '已读取引用并完成' }, finish_reason: null }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 5, completion_tokens: 5 } })}\n\n`);
      res.write('data: [DONE]\n\n');
      res.end();
    });
  });
  await new Promise((r) => mock.listen(0, '127.0.0.1', r));
  mock.unref();
  const mockBase = `http://127.0.0.1:${mock.address().port}/v1`;
  t.after(() => mock.close());
  const s = await startTestServer();
  t.after(() => s.stop());

  // 角色路由：summary 使用独立 API（mock 记录模型名）
  await apiFetch(s, '/api/apis', { method: 'POST', body: JSON.stringify({ name: 'summary-api', provider: 'custom', protocol: 'openai', baseUrl: mockBase, apiKey: 'k', model: 'summary-model' }) });
  const cfgInfo = await apiFetch(s, '/api/config');
  const apis = cfgInfo.data.config?.apis || [];
  const summaryApi = apis.find((a) => a.name === 'summary-api');
  await apiFetch(s, '/api/config', {
    method: 'POST',
    body: JSON.stringify({
      llm: { provider: 'custom', protocol: 'openai', baseUrl: mockBase, apiKey: 'k', model: 'chat-model' },
      agent: { planMode: false, autoApprove: false, roleApiIds: summaryApi ? { summary: summaryApi.id } : {} },
    }),
  });

  const convId = (await apiFetch(s, '/api/conversations', { method: 'POST', body: JSON.stringify({ title: 'UniqueTitleForSearch' }) })).data.conversation.id;
  // 目标模式
  let g = await apiFetch(s, `/api/conversations/${convId}/goal`, { method: 'POST', body: JSON.stringify({ text: '完成季度报告', criteria: ['包含数据', '含来源'] }) });
  assert.equal(g.data.goal.status, 'active');
  // 准备被 @ 引用的文件
  fs.mkdirSync(path.join(s.iso.dataDir, 'workspace'), { recursive: true });
  fs.writeFileSync(path.join(s.iso.dataDir, 'workspace', 'ref.md'), '这是被引用的独特内容 REF-UNIQUE-9527。\n', 'utf8');

  const chatRes = await fetch(`${s.url}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-WH-Token': s.token },
    body: JSON.stringify({ conversationId: convId, message: '请总结 @workspace/ref.md 的内容' }),
  });
  const sse = await chatRes.text();
  assert.match(sse, /已读取引用并完成/);
  assert.match(sse, /event: heartbeat/);
  const sysPrompt = requests[0].messages.find((m) => m.role === 'system').content;
  assert.match(sysPrompt, /REF-UNIQUE-9527/, '@ 引用内容应注入系统提示');
  assert.match(sysPrompt, /完成季度报告/, '目标模式内容应注入系统提示');
  assert.match(sysPrompt, /含来源/, '验收标准应注入系统提示');

  const ctx = await apiFetch(s, `/api/conversations/${convId}/context`);
  assert.ok(ctx.data.contextChars > 0);
  assert.ok(ctx.data.estimatedTokens > 0);
  assert.ok(ctx.data.usagePercent >= 0);

  // 导出 → 导入
  const exported = await apiFetch(s, '/api/conversations/export', { method: 'POST', body: JSON.stringify({ ids: [convId] }) });
  assert.equal(exported.data.bundle.conversations.length, 1);
  assert.ok(exported.data.bundle.conversations[0].messages.length >= 2);
  const imported = await apiFetch(s, '/api/conversations/import', { method: 'POST', body: JSON.stringify({ bundle: exported.data.bundle }) });
  assert.equal(imported.data.imported.length, 1);
  const newId = imported.data.imported[0].id;
  assert.notEqual(newId, convId);
  const importedConv = await apiFetch(s, `/api/conversations/${newId}`);
  assert.equal(importedConv.data.messages.length, exported.data.bundle.conversations[0].messages.length);
  assert.equal(importedConv.data.goal?.text, '完成季度报告');

  // 搜索
  const sr = await apiFetch(s, '/api/conversations/search?q=UniqueTitleForSearch');
  assert.ok(sr.data.conversations.some((c) => c.id === convId));

  // 批量删除
  const del = await apiFetch(s, '/api/conversations/batch-delete', { method: 'POST', body: JSON.stringify({ ids: [newId] }) });
  assert.equal(del.data.deleted, 1);
});
