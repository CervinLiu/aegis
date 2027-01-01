// 能力广度扩展：代码工程闭环（code_test/code_deps/code_review/code_apply_patch）、签名 webhook、知识库 list/delete
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { useIsolatedEnv, sleep, startTestServer, apiFetch } from './helpers.js';

const iso = useIsolatedEnv('wh-breadth-');
process.on('exit', () => iso.cleanup());

test('代码工程闭环：测试探测/失败分类、依赖自检、diff 风险审查、patch 应用与越界拒绝', async () => {
  const { executeTool } = await import('../server/tools/index.js');
  const codeRoot = path.join(iso.dataDir, 'workspace', 'code');
  fs.mkdirSync(path.join(codeRoot, 'src'), { recursive: true });
  const pkg = { name: 'demo-project', version: '1.0.0', scripts: { test: 'node test.js' }, dependencies: { 'left-pad': '^1.3.0' } };
  fs.writeFileSync(path.join(codeRoot, 'package.json'), JSON.stringify(pkg));
  fs.writeFileSync(path.join(codeRoot, 'test.js'), "console.log('ok 1 - demo'); process.exit(0);\n");
  let r = await executeTool('code_deps', {});
  assert.equal(r.ok, false);
  assert.match(r.result, /缺失依赖：left-pad/);
  r = await executeTool('code_test', { timeoutMs: 60000 });
  assert.equal(r.ok, true, r.result);
  assert.equal(r.data.classification, 'ok');
  assert.match(r.result, /测试通过/);
  // 失败分类
  fs.writeFileSync(path.join(codeRoot, 'test.js'), "console.log('not ok 1 - failing case'); process.exit(1);\n");
  r = await executeTool('code_test', { timeoutMs: 60000 });
  assert.equal(r.ok, false);
  assert.equal(r.data.classification, 'test_failure');
  assert.ok(r.data.failures.some((x) => /not ok/.test(x)), JSON.stringify(r.data.failures));
  // 缺少依赖
  r = await executeTool('code_test', { command: 'node missing-module.js' });
  assert.equal(r.ok, false);
  assert.equal(r.data.classification, 'deps_missing');
  // 自检命令拒绝 shell 元字符
  r = await executeTool('code_test', { command: 'node test.js; rm -rf /' });
  assert.equal(r.ok, false);
  assert.equal(r.data.classification, 'invalid_command');
  // 依赖就绪
  fs.mkdirSync(path.join(codeRoot, 'node_modules', 'left-pad'), { recursive: true });
  fs.writeFileSync(path.join(codeRoot, 'node_modules', 'left-pad', 'package.json'), JSON.stringify({ name: 'left-pad', version: '1.3.0' }));
  r = await executeTool('code_deps', {});
  assert.equal(r.ok, true, r.result);
  // 恢复测试通过并提交基线
  fs.writeFileSync(path.join(codeRoot, 'test.js'), "console.log('ok 1 - demo'); process.exit(0);\n");
  await executeTool('git_init', {});
  // 只改源码引入风险 → review 发现 tests-missing 与风险规则
  fs.writeFileSync(path.join(codeRoot, 'src', 'app.js'), 'const api_key = "sk-1234567890abcdefghijklmnop";\neval("1+1");\nconsole.log("debug");\n// TODO: remove\n');
  r = await executeTool('code_review', {});
  assert.equal(r.ok, true, r.result);
  const rules = r.data.findings.map((f) => f.rule);
  for (const rule of ['secret', 'dangerous-eval', 'debug-log', 'todo', 'tests-missing']) assert.ok(rules.includes(rule), `应发现 ${rule}，实际：${rules.join(',')}`);
  assert.ok(r.data.findings.some((f) => f.file === 'src/app.js' && f.severity === 'high'));
  // patch 检查 → 应用 → 越界拒绝
  fs.writeFileSync(path.join(codeRoot, 'stable.txt'), 'old\n');
  await executeTool('git_stage', { all: true });
  await executeTool('git_commit', { message: 'baseline' });
  const patch = '--- a/stable.txt\n+++ b/stable.txt\n@@ -1 +1 @@\n-old\n+new\n';
  r = await executeTool('code_apply_patch', { patch, checkOnly: true });
  assert.equal(r.ok, true, r.result);
  assert.equal(fs.readFileSync(path.join(codeRoot, 'stable.txt'), 'utf8'), 'old\n');
  r = await executeTool('code_apply_patch', { patch });
  assert.equal(r.ok, true, r.result);
  assert.equal(fs.readFileSync(path.join(codeRoot, 'stable.txt'), 'utf8'), 'new\n');
  r = await executeTool('code_apply_patch', { patch: '--- a/../escape.txt\n+++ b/../escape.txt\n@@ -1 +1 @@\n-a\n+b\n' });
  assert.equal(r.ok, false);
  assert.match(r.result, /拒绝|非法/);
  // 知识库 list/delete
  r = await executeTool('knowledge_write', { title: '扩展知识', content: '知识库 list/delete 测试内容', tags: ['测试'] });
  assert.equal(r.ok, true, r.result);
  r = await executeTool('knowledge_list', { query: '扩展知识' });
  assert.equal(r.ok, true);
  assert.match(r.result, /扩展知识/);
  r = await executeTool('knowledge_delete', { path: r.data[0].path });
  assert.equal(r.ok, true, r.result);
  r = await executeTool('knowledge_list', { query: '扩展知识' });
  assert.ok(!/扩展知识/.test(r.result));
});

test('签名 webhook：HMAC 校验、时间戳防重放、投递去重、触发事件计划；管理 API 脱敏', async (t) => {
  const s = await startTestServer();
  t.after(() => s.stop());
  await new Promise((r) => setTimeout(r, 1500));
  // 事件计划
  const sched = await apiFetch(s, '/api/schedules', { method: 'POST', body: JSON.stringify({ title: 'hook-target', trigger: { type: 'event', event: 'ext.demo' }, job: { type: 'notify', args: { message: 'hook x=${payload.x}' } } }) });
  assert.equal(sched.status, 200, JSON.stringify(sched.data));
  const secret = 'super-secret-value-1234567890';
  let r = await apiFetch(s, '/api/webhooks', { method: 'POST', body: JSON.stringify({ name: 'demo', event: 'ext.demo', secret, dedupeField: 'id' }) });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.webhook.secret, secret);
  const list = await apiFetch(s, '/api/webhooks');
  assert.ok(list.data.webhooks.some((w) => w.name === 'demo' && w.secretMasked.includes('****')));
  assert.ok(!JSON.stringify(list.data).includes(secret), '列表不得返回明文 secret');

  const { signWebhook } = await import('../server/p0/webhooks.js');
  const body = JSON.stringify({ id: 'evt-1', x: 42 });
  const ts = Date.now();
  const sig = signWebhook(secret, Buffer.from(body), ts);
  const post = (bodyStr, headers) => fetch(`${s.url}/api/hooks/demo`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: bodyStr });
  // 无 Authorization/Cookie 也应可通过签名校验
  let resp = await post(body, { 'X-WH-Signature': sig.signature, 'X-WH-Timestamp': sig.timestamp });
  let data = await resp.json();
  assert.equal(resp.status, 200, JSON.stringify(data));
  assert.equal(data.triggered.length, 1);
  // 等待通知运行完成
  let runs = [];
  for (let i = 0; i < 40; i += 1) {
    await sleep(100);
    const rr = await apiFetch(s, `/api/schedules/${sched.data.id}/runs`);
    runs = rr.data.runs || [];
    if (runs[0] && !['queued', 'running'].includes(runs[0].status)) break;
  }
  assert.equal(runs[0].status, 'success');
  assert.match(runs[0].output, /hook x=42/);
  // 同一请求重放 → 409 重放保护
  resp = await post(body, { 'X-WH-Signature': sig.signature, 'X-WH-Timestamp': sig.timestamp });
  assert.equal(resp.status, 409);
  // 错误签名 → 401
  resp = await post(body, { 'X-WH-Signature': 'sha256=' + '0'.repeat(64), 'X-WH-Timestamp': sig.timestamp });
  assert.equal(resp.status, 401);
  // 过期时间戳（签名正确）→ 401
  const oldTs = Date.now() - 10 * 60 * 1000;
  const oldSig = signWebhook(secret, Buffer.from(body), oldTs);
  resp = await post(body, { 'X-WH-Signature': oldSig.signature, 'X-WH-Timestamp': oldSig.timestamp });
  assert.equal(resp.status, 401);
  // 新签名但同 id → 投递去重（不重复触发）
  const ts2 = Date.now();
  const sig2 = signWebhook(secret, Buffer.from(body), ts2);
  resp = await post(body, { 'X-WH-Signature': sig2.signature, 'X-WH-Timestamp': sig2.timestamp });
  data = await resp.json();
  assert.equal(resp.status, 200);
  assert.equal(data.skipped, true);
  assert.equal(data.deduped, true);
  await sleep(150);
  const rr2 = await apiFetch(s, `/api/schedules/${sched.data.id}/runs`);
  assert.equal(rr2.data.runs.length, 1, '去重后不应新增运行');
  // 新 id 新签名 → 再触发
  const body2 = JSON.stringify({ id: 'evt-2', x: 7 });
  const ts3 = Date.now();
  const sig3 = signWebhook(secret, Buffer.from(body2), ts3);
  resp = await post(body2, { 'X-WH-Signature': sig3.signature, 'X-WH-Timestamp': sig3.timestamp });
  data = await resp.json();
  assert.equal(resp.status, 200);
  assert.equal(data.triggered.length, 1);
  // 删除 webhook
  r = await apiFetch(s, '/api/webhooks/demo', { method: 'DELETE' });
  assert.equal(r.status, 200);
  resp = await post(body2, { 'X-WH-Signature': sig3.signature, 'X-WH-Timestamp': ts3 });
  assert.equal(resp.status, 404);
});
