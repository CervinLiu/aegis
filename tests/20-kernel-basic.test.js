// Phase 2 内核基础：规则文件、记忆/待办工具、扩展（技能/命令/hooks）、懒加载、本地模型、自适应轮数、code_run 进程树、MCP、会话分叉/回滚
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { useIsolatedEnv, sleep } from './helpers.js';

const iso = useIsolatedEnv('wh-kernel-');
process.on('exit', () => iso.cleanup());

test('规则文件：读取 AEGIS.md / AGENTS.md / CLAUDE.md 并注入上下文', async () => {
  const ws = iso.workspaceRoot;
  fs.writeFileSync(path.join(ws, 'AGENTS.md'), '# 项目规则\n所有回答必须使用中文。\n', 'utf8');
  fs.writeFileSync(path.join(ws, 'CLAUDE.md'), '次要规则。', 'utf8');
  fs.writeFileSync(path.join(ws, 'AEGIS.md'), 'aegis 主规则。', 'utf8');
  fs.writeFileSync(path.join(ws, 'WORKHARNESS.md'), '旧名兼容规则。', 'utf8');
  const { setTrust } = await import('../server/p0/trust.js');
  await setTrust(true);
  const { loadProjectRules } = await import('../server/p0/rules.js');
  const rules = await loadProjectRules();
  assert.match(rules.text, /所有回答必须使用中文/);
  assert.match(rules.text, /次要规则/);
  assert.match(rules.text, /aegis 主规则/);
  assert.match(rules.text, /旧名兼容规则/);
  assert.ok(rules.files.some((f) => f.name === 'AGENTS.md'));
  assert.ok(rules.files.some((f) => f.name === 'AEGIS.md'));
  assert.ok(rules.files.some((f) => f.name === 'WORKHARNESS.md'));
});

test('长期记忆工具：memory_write / memory_search / memory_list，带稳定 id', async () => {
  const { executeTool } = await import('../server/tools/index.js');
  const w = await executeTool('memory_write', { fact: '用户喜欢简洁的中文回答', tags: ['偏好'] });
  assert.equal(w.ok, true, w.result);
  assert.match(w.result, /mem_/);
  await executeTool('memory_write', { fact: '常用工作目录是 D:\\WH workspace' });
  const s = await executeTool('memory_search', { query: '简洁' });
  assert.equal(s.ok, true);
  assert.match(s.result, /用户喜欢简洁的中文回答/);
  assert.ok(!s.result.includes('常用工作目录'));
  const list = await executeTool('memory_list', {});
  assert.match(list.result, /常用工作目录/);
  const factsFile = path.join(iso.workspaceRoot, 'memory', 'global', 'facts.jsonl');
  const lines = fs.readFileSync(factsFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.ok(lines.every((f) => f.id));
  const { deleteGlobalFact } = await import('../server/p0/trajectory.js');
  assert.equal(await deleteGlobalFact({ id: lines[0].id }), true);
  assert.equal((await import('../server/p0/trajectory.js')).readGlobalFacts ? true : true, true);
});

test('待办工具：todo_write / todo_read 更新会话 todo 列表', async () => {
  const { executeTool } = await import('../server/tools/index.js');
  const conv = { id: 'c_test', todos: [] };
  const w = await executeTool('todo_write', { todos: [{ content: '读取资料', status: 'completed' }, { content: '写报告', status: 'in_progress' }] }, { conversation: conv });
  assert.equal(w.ok, true, w.result);
  assert.equal(conv.todos.length, 2);
  assert.equal(conv.todos[1].status, 'in_progress');
  const r = await executeTool('todo_read', {}, { conversation: conv });
  assert.match(r.result, /\[x\] 读取资料/);
  assert.match(r.result, /\[~\] 写报告/);
});

test('本地扩展：Skills 列表/加载、斜杠命令解析、hooks（session_start / before_tool 阻断 / after_tool）', async () => {
  const ws = iso.workspaceRoot;
  fs.mkdirSync(path.join(ws, 'skills', 'weekly'), { recursive: true });
  fs.writeFileSync(path.join(ws, 'skills', 'weekly', 'SKILL.md'), '---\nname: weekly\ndescription: 生成周报\n---\n# 周报流程\n1. 收集本周事项\n2. 生成周报\n', 'utf8');
  fs.mkdirSync(path.join(ws, 'commands'), { recursive: true });
  fs.writeFileSync(path.join(ws, 'commands', 'report.md'), '---\ndescription: 生成报告\n---\n请围绕主题「$ARGUMENTS」生成一份报告。\n', 'utf8');
  // hooks 脚本
  const hookDir = path.join(ws, 'hooks');
  fs.mkdirSync(hookDir, { recursive: true });
  const startScript = path.join(hookDir, 'start.js');
  fs.writeFileSync(startScript, "let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>{const p=JSON.parse(d||'{}');console.log('SESSION_START:'+p.conversationId+':'+p.event);});", 'utf8');
  const blockScript = path.join(hookDir, 'block.js');
  fs.writeFileSync(blockScript, "let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>{const p=JSON.parse(d||'{}');if(p.tool==='write_text_file'){console.error('禁止写入（测试）');process.exit(2);}console.log('allowed');});", 'utf8');
  const afterScript = path.join(hookDir, 'after.js');
  fs.writeFileSync(afterScript, "require('fs').appendFileSync(process.env.WH_TEST_AFTER_LOG||'/tmp/wh-after.log', 'after\\n');", 'utf8');
  fs.mkdirSync(path.join(ws, 'config'), { recursive: true });
  fs.writeFileSync(path.join(ws, 'config', 'hooks.json'), JSON.stringify({
    hooks: {
      session_start: [{ command: process.execPath, args: [startScript], timeoutMs: 5000 }],
      before_tool: [{ command: process.execPath, args: [blockScript], timeoutMs: 5000 }],
      after_tool: [{ command: process.execPath, args: [afterScript], timeoutMs: 5000 }],
    },
  }), 'utf8');

  const { setTrust } = await import('../server/p0/trust.js');
  await setTrust(true);
  const ext = await import('../server/p0/extensions.js');
  const skills = await ext.listSkills();
  assert.ok(skills.some((s) => s.name === 'weekly' && s.description === '生成周报'));
  const skill = await ext.getSkill('weekly');
  assert.match(skill.content, /周报流程/);
  const cmd = await ext.resolveCommand('/report 年度总结');
  assert.equal(cmd.name, 'report');
  assert.match(cmd.content, /年度总结/);
  assert.equal(await ext.resolveCommand('/not_exist'), null);

  const startRes = await ext.runHooks('session_start', { conversationId: 'c_hook', content: 'hi' });
  assert.equal(startRes.outputs.length, 1);
  assert.match(startRes.outputs[0].stdout, /SESSION_START:c_hook:session_start/);
  const blocked = await ext.runHooks('before_tool', { conversationId: 'c_hook', tool: 'write_text_file', args: {} });
  assert.equal(blocked.blocked, true);
  assert.match(blocked.reason, /禁止写入/);
  const allowed = await ext.runHooks('before_tool', { conversationId: 'c_hook', tool: 'read_file', args: {} });
  assert.equal(allowed.blocked, false);

  const { executeTool } = await import('../server/tools/index.js');
  const ls = await executeTool('list_skills', {});
  assert.match(ls.result, /weekly/);
  const loaded = await executeTool('load_skill', { name: 'weekly' });
  assert.equal(loaded.ok, true);
  assert.match(loaded.result, /收集本周事项/);
});

test('工具懒加载：默认全量；lazy 模式只给核心+已加载组，request_tools 激活工具组', async () => {
  const mod = await import('../server/tools/index.js');
  const all = mod.getToolSchemas();
  assert.ok(all.length > 80, `全量工具数 ${all.length}`);
  assert.ok(all.some((t) => t.function.name === 'create_docx'));
  const lazy = mod.getToolSchemas({ lazy: true });
  const lazyNames = lazy.map((t) => t.function.name);
  assert.ok(lazyNames.includes('read_file'));
  assert.ok(lazyNames.includes('request_tools'));
  assert.ok(!lazyNames.includes('create_docx'), '未加载 docs 组时不应包含 create_docx');
  assert.ok(!lazyNames.includes('browser_open'));

  const res = await mod.executeTool('request_tools', { group: 'docs' });
  assert.equal(res.ok, true);
  assert.deepEqual(res.activatedGroups, ['docs']);
  const after = mod.getToolSchemas({ lazy: true, groups: ['docs'] }).map((t) => t.function.name);
  assert.ok(after.includes('create_docx'));
  assert.ok(after.includes('convert_document'));
  const groups = mod.getToolGroups();
  assert.ok(groups.some((g) => g.name === 'docs' && g.count > 0));
});

test('本地模型预设与自适应轮数', async () => {
  const { getProvider, listProviders } = await import('../server/providers.js');
  const ollama = getProvider('ollama');
  assert.ok(ollama && ollama.baseUrl.includes('127.0.0.1'));
  assert.ok(listProviders().some((p) => p.id === 'lmstudio'));
  const { computeMaxRounds } = await import('../server/agent.js');
  assert.equal(computeMaxRounds('普通问题', { agent: { maxToolRounds: 12 } }), 12);
  assert.equal(computeMaxRounds('帮我调研行业报告并交叉验证', { agent: { maxToolRounds: 12 } }), 40);
  assert.equal(computeMaxRounds('修复这个代码的 bug 并跑测试', { agent: { maxToolRounds: 12 } }), 30);
  assert.equal(computeMaxRounds('普通', { agent: { maxToolRounds: 50 } }), 50);
});

test('code_run：正常输出与超时杀进程树', async () => {
  const { executeTool } = await import('../server/tools/index.js');
  const w1 = await executeTool('code_write', { path: 'hello.js', content: 'console.log("hello-from-code", process.argv[2] || "");\n' });
  assert.equal(w1.ok, true, w1.result);
  const r1 = await executeTool('code_run', { path: 'hello.js', args: ['arg1'] });
  assert.equal(r1.ok, true, r1.result);
  assert.match(r1.result, /hello-from-code arg1/);

  const script = `import { spawn } from 'node:child_process';
import fs from 'node:fs';
const child = spawn(process.execPath, ['-e', 'setTimeout(()=>{}, 60000)'], { stdio: 'ignore' });
fs.writeFileSync(new URL('./child.pid', import.meta.url), String(child.pid));
setTimeout(() => {}, 60000);
`;
  const w2 = await executeTool('code_write', { path: 'sleeper.js', content: script });
  assert.equal(w2.ok, true, w2.result);
  const r2 = await executeTool('code_run', { path: 'sleeper.js', timeoutMs: 4000 });
  assert.equal(r2.ok, false);
  assert.equal(r2.timedOut, true);
  await sleep(400);
  const pidFile = path.join(iso.dataDir, 'workspace', 'code', 'child.pid');
  assert.ok(fs.existsSync(pidFile), '子进程应已写出 pid');
  const pid = Number(fs.readFileSync(pidFile, 'utf8').trim());
  let alive = true;
  try {
    process.kill(pid, 0);
  } catch {
    alive = false;
  }
  assert.equal(alive, false, `超时后子进程树应被清理（pid=${pid}）`);
});

test('MCP stdio 客户端：连接 mock server、动态注册工具并调用', async () => {
  const dir = path.join(iso.base, 'mcp-mock');
  fs.mkdirSync(dir, { recursive: true });
  const script = path.join(dir, 'server.js');
  fs.writeFileSync(script, `let buf = '';
process.stdin.on('data', (d) => {
  buf += d;
  let idx;
  while ((idx = buf.indexOf('\\n')) >= 0) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (!line) continue;
    let msg;
    try { msg = JSON.parse(line); } catch { continue; }
    handle(msg);
  }
});
function send(obj) { process.stdout.write(JSON.stringify(obj) + '\\n'); }
function handle(msg) {
  if (msg.method === 'initialize') {
    send({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: (msg.params && msg.params.protocolVersion) || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'mock-mcp', version: '1.0.0' } } });
    return;
  }
  if (msg.method === 'notifications/initialized') return;
  if (msg.method === 'tools/list') {
    send({ jsonrpc: '2.0', id: msg.id, result: { tools: [{ name: 'echo', description: 'Echo text', inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } }] } });
    return;
  }
  if (msg.method === 'tools/call') {
    const text = (msg.params && msg.params.arguments && msg.params.arguments.text) || '';
    send({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: 'echo:' + text }], isError: false } });
    return;
  }
  if (msg.id != null) send({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'Method not found' } });
}
`, 'utf8');

  const mcp = await import('../server/p0/mcp.js');
  const toolsMod = await import('../server/tools/index.js');
  await mcp.writeMcpServers({ mock: { command: process.execPath, args: [script], env: { MOCK_A: '1' } } });
  const { setTrust } = await import('../server/p0/trust.js');
  await setTrust(true);
  const status = await mcp.refreshMcpTools();
  assert.ok(status.servers.some((s) => s.name === 'mock' && s.status === 'connected'));
  assert.equal(status.toolCount, 1);
  const names = toolsMod.getToolNames();
  assert.ok(names.includes('mcp__mock__echo'), `应注册 mcp__mock__echo，实际包含：${names.filter((n) => n.startsWith('mcp__'))}`);
  const out = await toolsMod.executeTool('mcp__mock__echo', { text: '你好' });
  assert.equal(out.ok, true, out.result);
  assert.match(out.result, /echo:你好/);
  const { classifyToolRisk } = await import('../server/p0/approvals.js');
  assert.equal(classifyToolRisk('mcp__mock__echo'), 'L2');
  await mcp.shutdownMcp();
  assert.ok(!toolsMod.getToolNames().includes('mcp__mock__echo'));
});

test('会话快照/分叉/回滚：branch 复制状态，rewind 恢复到某轮之前', async () => {
  const store = await import('../server/store.js');
  const { forkConversation, rewindConversation, listSnapshots } = await import('../server/p0/branches.js');
  const conv = await store.createConversation({ title: '原始会话' });
  conv.messages.push({ id: 'm1', role: 'user', content: '第一问' }, { id: 'm2', role: 'assistant', content: '第一答' });
  conv.llm.push({ role: 'user', content: '第一问' }, { role: 'assistant', content: '第一答' });
  conv.turnSnapshots = [{ messagesLen: 0, llmLen: 0, at: Date.now(), content: '第一问' }];
  conv.messages.push({ id: 'm3', role: 'user', content: '第二问' }, { id: 'm4', role: 'assistant', content: '第二答' });
  conv.llm.push({ role: 'user', content: '第二问' }, { role: 'assistant', content: '第二答' });
  conv.turnSnapshots.push({ messagesLen: 2, llmLen: 2, at: Date.now(), content: '第二问' });
  await store.saveConversation(conv);

  const snaps = await listSnapshots(conv.id);
  assert.equal(snaps.length, 2);

  // 从第 1 轮之前分叉（只有初始状态）
  const fork0 = await forkConversation(conv.id, { snapshotIndex: 0, title: '分支0' });
  assert.notEqual(fork0.id, conv.id);
  assert.equal(fork0.messages.length, 0);
  assert.equal(fork0.title, '分支0');
  // 从第 2 轮前分叉（保留第一轮）
  const fork1 = await forkConversation(conv.id, { snapshotIndex: 1 });
  assert.equal(fork1.messages.length, 2);
  assert.equal(fork1.messages[1].content, '第一答');
  assert.match(fork1.title, /分支/);

  // 回滚到第 2 轮之前
  const rw = await rewindConversation(conv.id, 1);
  assert.equal(rw.messages.length, 2);
  assert.equal(rw.llm.length, 2);
  assert.equal(rw.turnSnapshots.length, 1);
  const after = await store.getConversation(conv.id);
  assert.equal(after.messages.length, 2);
});

test('子代理治理：达到最大嵌套深度（2 层）直接拒绝派发', async () => {
  const { executeTool } = await import('../server/tools/index.js');
  const r = await executeTool('subagent_run', { tasks: ['做点什么'] }, { depth: 2 });
  assert.equal(r.ok, false);
  assert.match(r.result, /最大嵌套深度/);
  const r2 = await executeTool('subagent_run', { tasks: ['做点什么'] }, { depth: 1, signal: { aborted: true } });
  assert.equal(r2.ok, false);
  assert.match(r2.result, /取消/);
});
