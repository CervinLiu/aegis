// v0.9.14+ 工具覆盖审计：懒加载工具组覆盖、只读分类、急停覆盖
import test from 'node:test';
import assert from 'node:assert/strict';
import { useIsolatedEnv } from './helpers.js';

const iso = useIsolatedEnv('wh-toolcov-');
process.on('exit', () => iso.cleanup());

test('所有非核心工具都被工具组覆盖；只读/急停标注完整', async () => {
  const idx = await import('../server/tools/index.js');
  const { ALL_TOOLS, TOOL_GROUPS, getToolSchemas, isReadOnlyTool } = idx;
  const tools = ALL_TOOLS.map((t) => t.name);
  const core = new Set(['list_files', 'read_file', 'write_text_file', 'edit_file_text', 'delete_file', 'make_dir', 'ask_user', 'todo_read', 'todo_write', 'memory_search', 'memory_list', 'memory_write', 'web_fetch', 'web_search', 'request_tools', 'list_skills', 'load_skill', 'local_search', 'knowledge_search', 'spec_tasks', 'goal_update']);
  const covered = new Set();
  for (const g of TOOL_GROUPS) for (const t of tools) if ((g.patterns || []).some((re) => re.test(t))) covered.add(t);
  const missing = tools.filter((t) => !core.has(t) && !covered.has(t));
  assert.deepEqual(missing, [], '未归组的非核心工具：' + missing.join(', '));
  // 懒加载：默认不暴露这些组工具，加载对应组后出现
  const lazyDefault = getToolSchemas({ lazy: true }).map((t) => t.function.name);
  assert.ok(!lazyDefault.includes('team_dispatch'));
  assert.ok(!lazyDefault.includes('github_pr_create'));
  assert.ok(!lazyDefault.includes('memory_dream'));
  const teams = getToolSchemas({ lazy: true, groups: ['teams'] }).map((t) => t.function.name);
  assert.ok(teams.includes('team_dispatch'));
  const memory = getToolSchemas({ lazy: true, groups: ['memory'] }).map((t) => t.function.name);
  assert.ok(memory.includes('memory_dream') && memory.includes('session_search'));
  const hosts = getToolSchemas({ lazy: true, groups: ['codehosts'] }).map((t) => t.function.name);
  assert.ok(hosts.includes('github_pr_create') && hosts.includes('gitlab_mr_create'));
  const docedit = getToolSchemas({ lazy: true, groups: ['docedit'] }).map((t) => t.function.name);
  assert.ok(docedit.includes('xlsx_edit') && docedit.includes('pptx_inspect') && docedit.includes('pptx_edit'));
  // 只读分类
  for (const name of ['computer_playbook_list', 'memory_dedupe', 'session_search', 'sandbox_status', 'list_agents', 'team_task_list']) assert.equal(isReadOnlyTool(name), true, name + ' 应为只读');
  for (const name of ['team_dispatch', 'eval_run', 'external_agent_run', 'computer_playbook_run']) assert.equal(isReadOnlyTool(name), false, name + ' 不应只读');
  // 急停覆盖：team_dispatch / eval_run 在急停时被 STOP_GUARDED_RE 拦截（通过 context 无法直接触发，用工具执行检查）
  const computer = await import('../server/p0/computer.js');
  computer.setEmergencyStop(true);
  try {
    const r1 = await idx.executeTool('team_dispatch', {});
    assert.equal(r1.ok, false);
    assert.match(r1.result, /急停/);
    const r2 = await idx.executeTool('eval_run', { suite: { name: 'x', tasks: [{ prompt: 'x', checks: [] }] } });
    assert.equal(r2.ok, false);
    assert.match(r2.result, /急停/);
  } finally { computer.setEmergencyStop(false); }
});
