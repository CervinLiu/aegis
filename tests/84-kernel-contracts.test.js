// 1.0 内核最小真实契约：8 个接口 + ExecutionTarget + API 暴露
import test from 'node:test';
import assert from 'node:assert/strict';
import { useIsolatedEnv, startTestServer, apiFetch } from './helpers.js';

const iso = useIsolatedEnv('wh-kernel-');
process.on('exit', () => iso.cleanup());

test('内核契约目录：8 接口方法齐全，ToolRuntime/ContextEngine/PolicyEngine/ExecutionTarget 真实工作', async () => {
  const kernel = await import('../server/kernel/index.js');
  const cs = kernel.contractStatus();
  assert.equal(cs.length, 9);
  for (const c of cs) assert.equal(c.methodsPresent, true, `${c.name} 缺少方法`);
  // ToolRuntime
  const specs = kernel.toolRuntime.list();
  assert.ok(specs.some((s) => s.name === 'read_file' && s.risk === 'L0'));
  const unknown = await kernel.toolRuntime.execute({ name: 'not_a_tool' });
  assert.equal(unknown.ok, false);
  // ContextEngine build/retrieve
  const built = kernel.contextEngine.build({ systemPrompt: 'SYSTEM', conversation: { llm: [{ role: 'user', content: 'hi' }] } });
  assert.ok(Array.isArray(built.messages));
  assert.equal(built.messages[0].role, 'system');
  assert.ok(Array.isArray(await kernel.contextEngine.retrieve('x')));
  // PolicyEngine
  const pol = kernel.policyEngine.evaluate({ tool: 'delete_file' }, { conversationId: 'c_test' });
  assert.equal(pol.decision, 'ask');
  assert.equal(pol.risk, 'L3');
  assert.equal(typeof kernel.policyEngine.audit({ type: 'test_audit', conversationId: 'c_test' }), 'object');
  // ExecutionTarget local works; planned targets fail closed
  const targets = kernel.executionTarget.listTargets();
  assert.ok(targets.some((t) => t.id === 'local' && t.availability === 'available'));
  const local = kernel.executionTarget.getTarget('local');
  const res = await local.exec('printf kernel-ok', { timeoutMs: 5000 });
  assert.match(res.stdout, /kernel-ok/);
  assert.throws(() => kernel.executionTarget.getTarget('ssh'), /尚未实现/);
  // ModelGateway capability/cost (no network)
  assert.equal(typeof kernel.modelGateway.capabilities('x').tools, 'boolean');
  assert.equal(kernel.modelGateway.estimateCost({ messages: [{ role: 'user', content: 'hi' }] }).costUsd, null);
});

test('内核契约 API：/api/kernel/contracts 与 /api/targets 需鉴权', async (t) => {
  const s = await startTestServer();
  t.after(() => s.stop());
  let r = await apiFetch(s, '/api/kernel/contracts');
  assert.equal(r.status, 200);
  assert.equal(r.data.contracts.length, 9);
  r = await apiFetch(s, '/api/targets');
  assert.equal(r.status, 200);
  assert.ok(r.data.targets.some((x) => x.id === 'local'));
  const noAuth = await fetch(`${s.url}/api/kernel/contracts`);
  assert.equal(noAuth.status, 401);
});
