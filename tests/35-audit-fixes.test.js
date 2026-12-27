// 第一轮静态审计问题回归：版本元数据、插件入口移除、急停全覆盖、hooks 信任门禁、符号链接逃逸、browser_evaluate 审批运行层
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { startTestServer, apiFetch, useIsolatedEnv, sleep } from './helpers.js';

const iso = useIsolatedEnv('wh-audit-');
process.on('exit', () => iso.cleanup());
const APP_DIR = path.resolve(import.meta.dirname, '..');

test('v0.9.0 版本元数据一致（package.json / health / meta / About），且插件入口已移除', async (t) => {
  const pkg = JSON.parse(fs.readFileSync(path.join(APP_DIR, 'package.json'), 'utf8'));
  assert.match(pkg.version, /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/);
  const html = fs.readFileSync(path.join(APP_DIR, 'public', 'index.html'), 'utf8');
  assert.ok(html.includes(`id="aboutVersion">v${pkg.version}<`), 'About 版本应与 package.json 一致');
  const s = await startTestServer();
  t.after(() => s.stop());
  const health = await apiFetch(s, '/api/health');
  assert.equal(health.data.version, pkg.version);
  const meta = await apiFetch(s, '/api/meta');
  assert.equal(meta.data.version, pkg.version);
  assert.ok(Array.isArray(meta.data.changelog));
  assert.equal(meta.data.changelog[0].version, pkg.version);
  // 插件清单/示例插件入口已删除（扩展统一走 MCP + 本地 Skills/hooks）
  const plug = await apiFetch(s, '/api/plugins');
  assert.equal(plug.status, 404);
  assert.ok(!fs.existsSync(path.join(APP_DIR, 'server', 'p0', 'plugins.js')));
});

test('急停覆盖全部已注册自动化工具（browser/window/windows/screen/computer/background/code_run）', async (t) => {
  const mod = await import('../server/tools/index.js');
  const computer = await import('../server/p0/computer.js');
  const all = mod.getToolSchemas().map((x) => x.function.name);
  const guarded = all.filter((n) => /^(browser_|window_|windows_|screen_|computer_)|^(background_run|code_run|code_shell)$/.test(n));
  assert.ok(guarded.length >= 25, `受控工具应有 25+ 个，实际 ${guarded.length}`);
  computer.setEmergencyStop(true);
  t.after(() => computer.setEmergencyStop(false));
  for (const name of guarded) {
    const out = await mod.executeTool(name, {});
    assert.equal(out.ok, false, `${name} 在急停时应被拦截`);
    assert.match(out.result, /急停/, `${name} 应提示急停，实际：${out.result}`);
  }
  computer.setEmergencyStop(false);
});

test('外部 hooks 受工作区信任门禁：未信任不执行，信任后才运行', async (t) => {
  const ws = iso.workspaceRoot;
  const marker = path.join(iso.base, 'hook-ran.txt');
  const hookScript = path.join(iso.base, 'hook.js');
  fs.writeFileSync(hookScript, `require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'ran');\n`, 'utf8');
  fs.mkdirSync(path.join(ws, 'config'), { recursive: true });
  fs.writeFileSync(path.join(ws, 'config', 'hooks.json'), JSON.stringify({ hooks: { session_start: [{ command: process.execPath, args: [hookScript] }] } }), 'utf8');
  const trust = await import('../server/p0/trust.js');
  const ext = await import('../server/p0/extensions.js');
  const st = await trust.getTrustStatus();
  assert.equal(st.trusted, false);
  let r = await ext.runHooks('session_start', { conversationId: 'c_hook' });
  assert.equal(r.outputs.length, 0, '未信任时 hooks 不应执行');
  assert.equal(fs.existsSync(marker), false);

  await trust.setTrust(true);
  r = await ext.runHooks('session_start', { conversationId: 'c_hook' });
  assert.equal(r.outputs.length, 1, '信任后 hook 应执行');
  assert.equal(fs.existsSync(marker), true);
  await sleep(10);
});

test('符号链接逃逸：uploads 内指向敏感文件的链接不能经文件接口读取', async (t) => {
  const s = await startTestServer();
  t.after(() => s.stop());
  const uploads = path.join(s.iso.dataDir, 'uploads');
  fs.mkdirSync(uploads, { recursive: true });
  const target = path.join(s.iso.dataDir, 'config.json');
  fs.writeFileSync(target, JSON.stringify({ secret: 'sk-LEAK-CHECK' }), 'utf8');
  const link = path.join(uploads, 'escape.json');
  try {
    fs.symlinkSync(target, link);
  } catch {
    t.skip('当前平台不允许创建符号链接');
    return;
  }
  for (const p of ['/api/files/raw?path=uploads/escape.json', '/api/files/download?path=uploads/escape.json', '/api/files/preview?path=uploads/escape.json']) {
    const r = await apiFetch(s, p);
    assert.ok([400, 403, 404].includes(r.status), `${p} 应拒绝符号链接越界，实际 ${r.status}`);
    assert.ok(!JSON.stringify(r.data || '').includes('sk-LEAK-CHECK'), '不能泄漏目标文件内容');
  }
  // 目录符号链接指向 DATA_DIR：uploads/evil-dir/config.json 也必须被拒
  const dirLink = path.join(uploads, 'evil-dir');
  try {
    fs.symlinkSync(s.iso.dataDir, dirLink);
  } catch {
    return;
  }
  const r2 = await apiFetch(s, '/api/files/raw?path=uploads/evil-dir/config.json');
  assert.ok([400, 403, 404].includes(r2.status), `目录符号链接应被拒绝，实际 ${r2.status}`);
  assert.ok(!JSON.stringify(r2.data || '').includes('sk-LEAK-CHECK'));
});

test('L3 高风险不可被 autoApprove / permissions.json 自动放行（browser_evaluate/delete_file/未知工具）', async () => {
  const { needsApproval, writePermissionsFile } = await import('../server/p0/approvals.js');
  const { saveConfig } = await import('../server/config.js');
  writePermissionsFile({ levels: { L3: 'auto', L2: 'auto', L1: 'auto' } });
  await saveConfig({ agent: { autoApprove: true } });
  for (const tool of ['browser_evaluate', 'delete_file', 'code_run', 'background_run', 'some_unknown_tool_xyz']) {
    const r = needsApproval(tool, { conversationId: 'c_l3' });
    assert.equal(r.needed, true, `${tool} 属于 L3，任何配置下都必须逐次确认`);
    assert.equal(r.level, 'L3');
  }
  writePermissionsFile({ levels: { L3: 'always-ask', L2: 'ask', L1: 'auto-or-ask' } });
  await saveConfig({ agent: { autoApprove: false } });
});

test('browser_evaluate（L3）运行时审批：未批准前不执行，拒绝后把拒绝结果回填工具消息', async (t) => {
  const requests = [];
  const mock = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      let body = {};
      try { body = JSON.parse(raw || '{}'); } catch { /* ignore */ }
      requests.push(body);
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      if (requests.length === 1) {
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_eval', type: 'function', function: { name: 'browser_evaluate', arguments: JSON.stringify({ script: '1+1' }) } }] }, finish_reason: null }] })}\n\n`);
        res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] })}\n\n`);
      } else {
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: '未执行浏览器脚本' }, finish_reason: null }] })}\n\n`);
        res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 5, completion_tokens: 5 } })}\n\n`);
      }
      res.write('data: [DONE]\n\n');
      res.end();
    });
  });
  await new Promise((r) => mock.listen(0, '127.0.0.1', r));
  mock.unref();
  t.after(() => mock.close());
  const s = await startTestServer();
  t.after(() => s.stop());
  await apiFetch(s, '/api/config', {
    method: 'POST',
    body: JSON.stringify({
      llm: { provider: 'custom', protocol: 'openai', baseUrl: `http://127.0.0.1:${mock.address().port}/v1`, apiKey: 'k', model: 'm' },
      agent: { planMode: false, autoApprove: false },
    }),
  });
  const convId = (await apiFetch(s, '/api/conversations', { method: 'POST', body: JSON.stringify({ title: 'approval-eval' }) })).data.conversation.id;
  const resp = await fetch(`${s.url}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-WH-Token': s.token },
    body: JSON.stringify({ conversationId: convId, message: '执行浏览器脚本' }),
  });
  assert.equal(resp.status, 200);
  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let approval = null;
  let sawDone = false;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buffer.indexOf('\n\n')) >= 0) {
      const block = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      const ev = block.match(/^event: (.+)$/m)?.[1];
      const dataLine = block.match(/^data: (.+)$/m)?.[1];
      if (!ev || !dataLine) continue;
      let data;
      try { data = JSON.parse(dataLine); } catch { continue; }
      if (ev === 'approval_required' && !approval) {
        approval = data;
        // 审批前：模型只被调用 1 次，说明工具尚未执行、流程在等审批
        assert.equal(requests.length, 1, '未批准前不应继续调用模型或执行工具');
        assert.equal(data.tool, 'browser_evaluate');
        assert.equal(data.risk, 'L3');
        const resolved = await apiFetch(s, `/api/approvals/${data.id}`, { method: 'POST', body: JSON.stringify({ decision: 'deny', conversationId: convId }) });
        assert.equal(resolved.status, 200, JSON.stringify(resolved.data));
      }
      if (ev === 'done') sawDone = true;
    }
  }
  assert.ok(approval, '应出现 approval_required 事件');
  assert.ok(sawDone, '应正常完成并发送 done 事件');
  assert.equal(requests.length, 2, '拒绝后应只再调用一次模型生成收尾');
  const toolMsg = (requests[1].messages || []).find((m) => m.role === 'tool');
  assert.match(String(toolMsg?.content || ''), /拒绝/, '工具结果应回填拒绝原因');
  const conv = await apiFetch(s, `/api/conversations/${convId}`);
  const last = (conv.data.messages || []).filter((m) => m.role === 'assistant').pop();
  assert.match(String(last?.content || ''), /未执行浏览器脚本/);
});
