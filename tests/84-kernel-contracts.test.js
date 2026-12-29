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
  // Phase 2：ContextEngine 估算 token 预算（保留 system + 最后一条，裁剪较早消息）
  const many = { llm: Array.from({ length: 30 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `message-${i}-` + 'x'.repeat(400) })) };
  const tb = kernel.contextEngine.build({ systemPrompt: 'SYSTEM-KEEP', conversation: many, maxTokens: 800, maxChars: 100000 });
  assert.equal(tb.messages[0].role, 'system');
  assert.ok(tb.messages[0].content.includes('SYSTEM-KEEP'));
  assert.ok(tb.estimatedTokens <= 800, `estimated ${tb.estimatedTokens}`);
  assert.ok(tb.trimmed > 0);
  assert.equal(tb.messages[tb.messages.length - 1].content.startsWith('message-29-'), true);
  // 真实 tokenizer（gpt-tokenizer）与 compact 抽取摘要
  const { countTokens } = await import('gpt-tokenizer');
  assert.equal(kernel.contextEngine.estimateTokens([{ role: 'user', content: 'hello world' }]), countTokens(JSON.stringify([{ role: 'user', content: 'hello world' }])));
  const comp = await kernel.contextEngine.compact({ transcript: '目标：发布\n无关内容'.repeat(300) + '\n验收：health 200\n未完成：kill -9\n结论：通过', maxTokens: 200 });
  assert.equal(comp.source, 'det-extractive');
  assert.match(comp.summary, /目标：发布/);
  assert.match(comp.summary, /未完成：kill -9/);
  assert.ok(comp.tokens <= 200, `compact tokens ${comp.tokens}`);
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
  // Phase 1：mock ssh/docker/cloud 接口 + 超时/取消/产物
  const mocks = kernel.executionTarget.listTargets().filter((t) => t.availability === 'mock');
  assert.equal(mocks.length, 3);
  const mssh = kernel.executionTarget.getTarget('mock:ssh');
  const mres = await mssh.exec('echo-mock', { timeoutMs: 1000, delayMs: 5 });
  assert.equal(mres.ok, true);
  assert.match(mres.stdout, /mock:ssh/);
  assert.equal(mres.artifacts[0].name, 'mock-ssh.txt');
  const mtimeout = await mssh.exec('slow', { timeoutMs: 20, delayMs: 100 });
  assert.equal(mtimeout.timedOut, true);
  const ac = new AbortController();
  const p = mssh.exec('cancel-me', { delayMs: 1000, signal: ac.signal });
  ac.abort();
  await assert.rejects(p, /cancelled/);
  for (const k of ['docker', 'cloud']) {
    const mt = kernel.executionTarget.getTarget('mock:' + k);
    const rr = await mt.exec('x', { delayMs: 1 });
    assert.equal(rr.ok, true);
    assert.match(rr.stdout, new RegExp('mock:' + k));
  }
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
