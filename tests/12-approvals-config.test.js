// B1-03/B1-04 审批默认拒绝、权限矩阵文件、会话绑定、配置隔离与模型覆盖不落明文 Key
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startTestServer, apiFetch, useIsolatedEnv } from './helpers.js';

// 同一测试文件共享一个隔离数据目录（服务端模块在首次 import 时读取 WH_DATA_DIR）
const iso = useIsolatedEnv('wh-approval-shared-');
process.on('exit', () => iso.cleanup());

test('审批默认策略：autoApprove=false，L0 自动、L1 需问、L2 询问、L3 始终询问、未知工具 fail-closed', async (t) => {
  const { loadConfig } = await import('../server/config.js');
  const { needsApproval, effectivePermissions, writePermissionsFile, permissionsFilePath } = await import('../server/p0/approvals.js');

  const cfg = loadConfig();
  assert.equal(cfg.agent.autoApprove, false);

  assert.equal(needsApproval('read_file', { conversationId: 'c_1' }).needed, false); // L0 auto
  assert.equal(needsApproval('write_text_file', { conversationId: 'c_1' }).needed, true); // L1 auto-or-ask, autoApprove=false
  assert.equal(needsApproval('browser_click', { conversationId: 'c_1' }).level, 'L2');
  assert.equal(needsApproval('browser_click', { conversationId: 'c_1' }).needed, true);
  assert.equal(needsApproval('delete_file', { conversationId: 'c_1' }).level, 'L3');
  assert.equal(needsApproval('background_run', { conversationId: 'c_1' }).level, 'L3');
  assert.equal(needsApproval('browser_evaluate', { conversationId: 'c_1' }).level, 'L3');
  assert.equal(needsApproval('subagent_run', { conversationId: 'c_1' }).level, 'L3');
  assert.equal(needsApproval('some_unknown_tool_xyz', { conversationId: 'c_1' }).level, 'L3');
  assert.equal(needsApproval('some_unknown_tool_xyz', { conversationId: 'c_1' }).needed, true);

  // permissions.json 真读真生效：把 L1 改为 auto 后 write_text_file 不再需要审批
  fs.mkdirSync(path.dirname(permissionsFilePath()), { recursive: true });
  fs.writeFileSync(permissionsFilePath(), JSON.stringify({ levels: { L1: 'auto' } }), 'utf8');
  assert.equal(effectivePermissions().levels.L1, 'auto');
  assert.equal(needsApproval('write_text_file', { conversationId: 'c_1' }).needed, false);
  // L2 仍询问（即使 autoApprove 打开）
  writePermissionsFile({ autoApprove: true });
  assert.equal(effectivePermissions().levels.L1, 'auto');
  assert.equal(needsApproval('browser_click', { conversationId: 'c_1' }).needed, true);
});

test('审批与 conversationId 绑定：跨会话批准被拒，正确会话可批准', async (t) => {
  const { requestApproval, resolveApproval } = await import('../server/p0/approvals.js');
  let approvalId = '';
  const promise = requestApproval({
    conversationId: 'c_right',
    tool: 'write_text_file',
    args: { path: 'workspace/a.md' },
    risk: 'L1',
    emit: (event, data) => {
      if (event === 'approval_required') approvalId = data.id;
    },
    timeoutMs: 5000,
  });
  assert.ok(approvalId);
  const wrong = resolveApproval(approvalId, { decision: 'allow', scope: 'once' }, { conversationId: 'c_other' });
  assert.equal(wrong.ok, false);
  assert.equal(wrong.code, 'FORBIDDEN');
  const missing = resolveApproval(approvalId, { decision: 'allow', scope: 'once' }, {});
  assert.equal(missing.ok, false);
  const right = resolveApproval(approvalId, { decision: 'allow', scope: 'once' }, { conversationId: 'c_right' });
  assert.equal(right.ok, true);
  const decision = await promise;
  assert.equal(decision.allowed, true);
});

test('配置隔离：resolveConversationConfig 深拷贝、不改写全局缓存、apiId 解析 Key', async (t) => {
  const { loadConfig, saveConfig } = await import('../server/config.js');
  const { resolveConversationConfig } = await import('../server/agent.js');

  await saveConfig({
    llm: { provider: 'custom', protocol: 'openai', baseUrl: 'https://global.example/v1', apiKey: 'sk-global', model: 'global-model' },
    apis: [
      {
        id: 'api_test1',
        name: 'test api',
        provider: 'custom',
        protocol: 'openai',
        baseUrl: 'https://api2.example/v1',
        apiKey: 'sk-session',
        model: 'session-model',
      },
    ],
  });
  const conv = { id: 'c_test', llmOverride: { apiId: 'api_test1', model: 'session-model', effort: 'high' } };
  const eff = await resolveConversationConfig(conv);
  const base = loadConfig();
  assert.notEqual(eff, base);
  assert.notEqual(eff.llm, base.llm);
  assert.equal(eff.llm.model, 'session-model');
  assert.equal(eff.llm.apiKey, 'sk-session');
  assert.equal(base.llm.model, 'global-model');
  assert.equal(base.llm.apiKey, 'sk-global');

  // 修改生效配置不得污染全局缓存
  eff.llm.model = 'MUTATED';
  eff.agent.maxToolRounds = 999;
  assert.equal(loadConfig().llm.model, 'global-model');
  assert.equal(loadConfig().agent.maxToolRounds, 12);
});

test('会话级模型覆盖不落明文 Key：API 与磁盘均只保存 apiId/模型信息', async (t) => {
  const s = await startTestServer();
  t.after(() => s.stop());
  const api = await apiFetch(s, '/api/apis', {
    method: 'POST',
    body: JSON.stringify({
      name: '测试 API',
      provider: 'custom',
      protocol: 'openai',
      baseUrl: 'https://api.example/v1',
      apiKey: 'sk-secret-should-not-leak',
      model: 'model-a',
    }),
  });
  assert.equal(api.status, 200);
  const apiId = api.data.id;
  const convRes = await apiFetch(s, '/api/conversations', { method: 'POST', body: JSON.stringify({ title: 'T' }) });
  assert.equal(convRes.status, 200);
  const convId = convRes.data.conversation.id;
  const setModel = await apiFetch(s, `/api/conversations/${convId}/model`, {
    method: 'POST',
    body: JSON.stringify({ apiId, effort: 'high' }),
  });
  assert.equal(setModel.status, 200);
  assert.equal(setModel.data.ok, true);
  const onDisk = fs.readFileSync(path.join(s.iso.dataDir, 'conversations', `${convId}.json`), 'utf8');
  assert.ok(!onDisk.includes('sk-secret-should-not-leak'), '会话文件不应包含明文 apiKey');
  const parsed = JSON.parse(onDisk);
  assert.equal(parsed.llmOverride.apiId, apiId);
  assert.equal(parsed.llmOverride.apiKey, undefined);

  // /api/permissions 默认 autoApprove=false
  const perm = await apiFetch(s, '/api/permissions');
  assert.equal(perm.data.autoApprove, false);
});
