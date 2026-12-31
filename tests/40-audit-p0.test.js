// P0-A：环境自检、独立 verifier、动作级 policy gates、人工接管互斥
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { useIsolatedEnv, sleep, startTestServer, apiFetch } from './helpers.js';

const iso = useIsolatedEnv('wh-p0a-');
process.on('exit', () => iso.cleanup());

function startMockLlm(handler) {
  const requests = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', async () => {
      let body = {};
      try { body = JSON.parse(raw || '{}'); } catch { /* ignore */ }
      requests.push(body);
      const out = await handler(body, requests.length);
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      if (out.toolCalls) {
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { tool_calls: out.toolCalls.map((c, i) => ({ index: i, id: c.id || `call_${i}`, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args || {}) } })) }, finish_reason: null }] })}\n\n`);
        res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] })}\n\n`);
      } else {
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: out.content || '' }, finish_reason: null }] })}\n\n`);
        res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 4, completion_tokens: 4 } })}\n\n`);
      }
      res.end('data: [DONE]\n\n');
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => { server.unref(); resolve({ server, requests, baseUrl: `http://127.0.0.1:${server.address().port}/v1` }); }));
}

test('环境自检：报告 Node/canvas/ffmpeg/浏览器/OCR/Office/PowerShell/模型/搜索/存储/MCP 状态与能力矩阵', async () => {
  const { auditEnvironment, formatAuditText } = await import('../server/p0/env-audit.js');
  let a = await auditEnvironment({ includeOffice: false, includeProbes: true });
  assert.equal(a.ok, true);
  assert.match(a.version, /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/);
  const byId = Object.fromEntries(a.checks.map((c) => [c.id, c]));
  assert.equal(byId.node.status, 'available');
  assert.equal(byId.canvas.status, 'available', JSON.stringify(byId.canvas));
  // v0.9.18+：环境自检必须如实反映媒体依赖（available 仅在 -version 探针成功后成立）；
  // 测试不再假设机器上的原生二进制一定可执行，而是验证状态/证据语义与能力矩阵一致。
  for (const id of ['ffmpeg', 'ffprobe']) {
    assert.ok(['available', 'missing', 'not_executable', 'arch_mismatch', 'degraded'].includes(byId[id].status), `${id} 状态非法：${byId[id].status}`);
    if (byId[id].status === 'available') {
      assert.match(byId[id].detail, /version|已定位/);
      assert.ok(byId[id].path, `${id} available 时必须带路径`);
      assert.ok(byId[id].mode, `${id} available 时应记录权限 mode`);
      assert.ok(byId[id].arch, `${id} available 时应记录架构`);
    } else {
      assert.ok(byId[id].detail.length > 0, `${id} 非 available 应有诊断说明`);
    }
  }
  assert.equal(byId.storage.status, 'available');
  assert.equal(byId.mcp.status, 'available');
  assert.ok(['available', 'missing'].includes(byId.browser.status));
  assert.equal(byId.ocr.status, process.platform === 'win32' ? byId.ocr.status : 'missing');
  assert.equal(byId.office.status, 'missing');
  assert.equal(byId.powershell.status, 'missing');
  assert.equal(typeof a.capabilities.documents, 'boolean');
  assert.equal(a.capabilities.documents, true);
  assert.equal(a.capabilities.media, byId.ffmpeg.status === 'available' && byId.ffprobe.status === 'available', '能力矩阵应与媒体自检状态一致');
  assert.equal(typeof a.counts.available, 'number');
  const text = formatAuditText(a);
  assert.match(text, /环境自检/);
  assert.match(text, /Node.js/);
  // 模型配置：本地端点免 Key → available；云端无 Key → missing/degraded
  const { saveConfig } = await import('../server/config.js');
  await saveConfig({ llm: { provider: 'custom', protocol: 'openai', baseUrl: 'http://127.0.0.1:11434/v1', apiKey: '', model: 'local-model' } });
  a = await auditEnvironment({ includeOffice: false, includeProbes: false });
  assert.equal(a.checks.find((c) => c.id === 'model').status, 'available');
  assert.equal(a.capabilities.chat, true);
  await saveConfig({ llm: { baseUrl: 'https://api.example.com/v1', apiKey: '', model: 'cloud-model' } });
  a = await auditEnvironment({ includeOffice: false, includeProbes: false });
  assert.ok(['degraded', 'missing'].includes(a.checks.find((c) => c.id === 'model').status));
  assert.equal(a.capabilities.chat, false);
  await saveConfig({ llm: { provider: 'custom', baseUrl: 'http://127.0.0.1:11434/v1', apiKey: '', model: 'local-model' } });
});

test('独立 verifier：文件/哈希/文档可打开/图片/命令/git diff/人工断言与三态聚合', async () => {
  const sharp = (await import('sharp')).default;
  const { runVerifier } = await import('../server/p0/verifier.js');
  const ws = path.join(iso.dataDir, 'workspace');
  fs.mkdirSync(ws, { recursive: true });
  const report = path.join(ws, 'report.md');
  fs.writeFileSync(report, '# 报告\n\n结论：成功\n', 'utf8');
  const hash = crypto.createHash('sha256').update(fs.readFileSync(report)).digest('hex');
  fs.writeFileSync(path.join(ws, 'img.png'), await sharp({ create: { width: 64, height: 48, channels: 3, background: { r: 10, g: 20, b: 30 } } }).png().toBuffer());
  fs.writeFileSync(path.join(ws, 'bad.docx'), 'not a docx');
  const { createDocxFile, createXlsxFile } = await import('../server/doc-preview.js');
  await createDocxFile(path.join(ws, 'ok.docx'), { markdown: '# 标题\n\n内容\n' });
  await createXlsxFile(path.join(ws, 'ok.xlsx'), { sheets: [{ name: 'S1', rows: [['a', 'b'], [1, 2]] }] });
  const { PDFDocument } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  pdf.addPage([300, 200]);
  fs.writeFileSync(path.join(ws, 'ok.pdf'), await pdf.save());

  const checks = [
    { type: 'file_exists', path: 'workspace/report.md' },
    { type: 'file_not_exists', path: 'workspace/nope.txt' },
    { type: 'file_contains', path: 'workspace/report.md', text: '结论：成功' },
    { type: 'file_hash', path: 'workspace/report.md', sha256: hash },
    { type: 'file_size', path: 'workspace/report.md', min: 10, max: 1000 },
    { type: 'docx_openable', path: 'workspace/ok.docx' },
    { type: 'xlsx_openable', path: 'workspace/ok.xlsx' },
    { type: 'pdf_openable', path: 'workspace/ok.pdf' },
    { type: 'image_probe', path: 'workspace/img.png', minWidth: 50, minHeight: 40 },
    { type: 'manual', label: '人工确认版式' },
  ];
  const r = await runVerifier(checks);
  assert.equal(r.status, 'needs_review', '包含 manual 断言时应为 needs_review');
  assert.equal(r.passed, 9);
  assert.equal(r.needsReview, 1);
  assert.equal(r.failed, 0);
  assert.equal(r.checks.find((c) => c.type === 'file_hash').status, 'passed');
  assert.equal(r.checks.find((c) => c.type === 'docx_openable').status, 'passed');
  assert.ok(r.checks.find((c) => c.type === 'image_probe').evidence.width === 64);
  // 去掉 manual → passed
  const r2 = await runVerifier(checks.filter((c) => c.type !== 'manual'));
  assert.equal(r2.status, 'passed');
  // v0.9.21：command 类型验证器已禁用
  const cmd = await runVerifier([{ type: 'command', command: 'exit 0' }]);
  assert.equal(cmd.status, 'failed');
  assert.match(cmd.checks[0].detail, /关闭/);
  // 各种失败：文件不存在、哈希不匹配、错误格式、命令失败、文件仍存在
  const bad = await runVerifier([
    { type: 'file_exists', path: 'workspace/nope.md' },
    { type: 'file_hash', path: 'workspace/report.md', sha256: '0'.repeat(64) },
    { type: 'docx_openable', path: 'workspace/bad.docx' },
    { type: 'command', command: `${JSON.stringify(process.execPath)} -e "process.exit(3)"`, expectExitCode: 0 },
    { type: 'file_not_exists', path: 'workspace/report.md' },
    { type: 'file_contains', path: 'workspace/report.md', text: '不存在的内容' },
    { type: 'file_exists', path: 'config.json' },
    { type: 'unknown_kind' },
    { type: 'command', command: `${JSON.stringify(process.execPath)} -e "setTimeout(()=>{},2000)"`, timeoutMs: 200 },
  ]);
  assert.equal(bad.status, 'failed');
  assert.equal(bad.failed, 8);
  assert.equal(bad.needsReview, 1);
  const badTypes = bad.checks.map((c) => c.status);
  assert.equal(badTypes[0], 'failed');
  assert.equal(badTypes[1], 'failed');
  assert.equal(badTypes[2], 'failed');
  assert.equal(badTypes[3], 'failed');
  assert.equal(badTypes[4], 'failed');
  assert.equal(badTypes[5], 'failed');
  assert.equal(badTypes[6], 'failed', '数据目录外的 config.json 不能作为证据文件');
  assert.equal(badTypes[7], 'needs_review');
  assert.equal(badTypes[8], 'failed');
  assert.equal((await runVerifier([])).status, 'needs_review');
});

test('独立 verifier 与智能体集成：声称完成但无产物 → failed；产物/内容满足 → passed', async () => {
  const mock = await startMockLlm(async () => ({ content: '任务已完成，已生成 workspace/claim.md' }));
  const { saveConfig } = await import('../server/config.js');
  const store = await import('../server/store.js');
  const { runAgentTurn } = await import('../server/agent.js');
  await saveConfig({
    llm: { provider: 'custom', protocol: 'openai', baseUrl: mock.baseUrl, apiKey: 'k', model: 'm' },
    agent: { planMode: false, autoApprove: false },
  });
  const conv = await store.createConversation({ title: 'verifier-fail' });
  conv.verifier = { checks: [{ type: 'file_exists', path: 'workspace/claim.md' }] };
  const msg = await runAgentTurn({ conversation: conv, content: '请生成 claim.md', attachments: [], emit: () => {} });
  assert.equal(msg.verification?.status, 'failed');
  assert.match(msg.content, /独立验证未通过/);
  assert.equal(conv.lastVerification.status, 'failed');

  // 用工具真正写文件 + 声明断言 → passed
  const mock2 = await startMockLlm(async (body, n) => {
    if (n === 1) return { toolCalls: [{ id: 'c1', name: 'write_text_file', args: { path: 'workspace/verified.md', content: '验证通过内容' } }] };
    return { content: '已生成 workspace/verified.md' };
  });
  await saveConfig({ llm: { baseUrl: mock2.baseUrl }, agent: { planMode: false, autoApprove: true } });
  const conv2 = await store.createConversation({ title: 'verifier-pass' });
  conv2.verifier = { checks: [{ type: 'file_exists', path: 'workspace/verified.md' }, { type: 'file_contains', path: 'workspace/verified.md', text: '验证通过内容' }] };
  const msg2 = await runAgentTurn({ conversation: conv2, content: '写文件', attachments: [], emit: () => {} });
  assert.equal(msg2.verification?.status, 'passed', JSON.stringify(msg2.verification));
  assert.ok(!/独立验证未通过/.test(msg2.content));
  mock.server.close();
  mock2.server.close();
});

test('动作级 policy gates：deny 在审批/执行器层拒绝；ask 强制确认；agent 不弹审批直接回填拒绝', async () => {
  const gates = await import('../server/p0/policy-gates.js');
  const approvals = await import('../server/p0/approvals.js');
  const { executeTool } = await import('../server/tools/index.js');
  const old = gates.readGatePolicies();
  const { saveConfig } = await import('../server/config.js');
  await saveConfig({ agent: { autoApprove: false, planMode: false } });
  gates.writeGatePolicies({ network: 'deny', browser: 'ask', credentials: 'deny' });
  try {
    let n = approvals.needsApproval('web_fetch', { conversationId: 'c1' });
    assert.equal(n.denied, true);
    assert.equal(n.gate, 'network');
    assert.match(n.reason, /门禁/);
    n = approvals.needsApproval('browser_click', { conversationId: 'c1' });
    assert.equal(n.needed, true);
    assert.equal(n.needed && n.denied, undefined);
    assert.equal(n.gate, 'browser');
    assert.match(n.reason, /门禁/);
    n = approvals.needsApproval('list_files', { conversationId: 'c1' });
    assert.equal(n.needed, false);
    assert.equal(approvals.needsApproval('web_login', { conversationId: 'c1' }).denied, true, '凭据类动作默认 deny');
    n = approvals.needsApproval('takeover_release', { conversationId: 'c1' });
    assert.equal(n.needed, true);
    assert.equal(gates.evaluatePolicyGate('takeover_release').gate, 'general');
    // 执行器层直接拒绝
    const out = await executeTool('web_fetch', { url: 'https://example.com' });
    assert.equal(out.ok, false);
    assert.match(out.result, /策略门禁拒绝/);
    // agent 调用被门禁拒绝的网络工具：不等待审批，工具消息回填拒绝原因
    const mock = await startMockLlm(async (body, count) => {
      if (count === 1) return { toolCalls: [{ id: 'net1', name: 'web_fetch', args: { url: 'https://example.com/a' } }] };
      return { content: '网络动作被拒绝，已停止' };
    });
    await saveConfig({ llm: { provider: 'custom', protocol: 'openai', baseUrl: mock.baseUrl, apiKey: 'k', model: 'm' }, agent: { planMode: false, autoApprove: false } });
    const store = await import('../server/store.js');
    const { runAgentTurn } = await import('../server/agent.js');
    const conv = await store.createConversation({ title: 'gate-deny' });
    const msg = await runAgentTurn({ conversation: conv, content: '抓取网页', attachments: [], emit: () => {} });
    assert.equal(mock.requests.length, 2, '门禁拒绝后直接回填工具消息，不等待审批');
    const toolMsg = (mock.requests[1].messages || []).find((m) => m.role === 'tool');
    assert.match(String(toolMsg?.content || ''), /策略门禁拒绝/);
    assert.match(String(msg.content), /网络动作被拒绝/);
    mock.server.close();
  } finally {
    gates.writeGatePolicies({ network: old.network, browser: old.browser, credentials: old.credentials });
  }
});

test('人工接管互斥：浏览器工具/桌面输入在接管期间被阻止，释放后恢复；API 读/写接管状态', async (t) => {
  const takeover = await import('../server/p0/takeover.js');
  const { executeTool } = await import('../server/tools/index.js');
  takeover.releaseTakeover('all');
  takeover.acquireTakeover('browser', { ttlMs: 5000, reason: '用户接管浏览器' });
  assert.equal(takeover.isTakeoverActive('browser'), true);
  let out = await executeTool('browser_snapshot', {});
  assert.equal(out.ok, false);
  assert.match(out.result, /人工接管/);
  out = await executeTool('takeover_status', {});
  assert.match(out.result, /浏览器接管中/);
  takeover.acquireTakeover('desktop', { ttlMs: 5000, reason: '用户接管桌面' });
  out = await executeTool('computer_input', {});
  assert.equal(out.ok, false);
  assert.match(out.result, /人工接管/);
  out = await executeTool('takeover_release', { kind: 'all' });
  assert.equal(out.ok, true);
  assert.equal(takeover.status().active, false);
  // 释放后 browser_snapshot 不再被接管拦截（会因本机无浏览器失败，但不是接管错误）
  out = await executeTool('browser_snapshot', {});
  assert.ok(!/人工接管/.test(out.result), `释放后不应再报接管：${out.result}`);
  // 若本机有 Chromium，browser_snapshot 会启动会话；测试结束前关闭，避免子进程让全量测试悬挂
  await executeTool('browser_close', {});

  // HTTP API：acquire / status / release
  const s = await startTestServer();
  t.after(async () => { await s.stop(); takeover.releaseTakeover('all'); });
  let r = await apiFetch(s, '/api/takeover', { method: 'POST', body: JSON.stringify({ action: 'acquire', kind: 'browser', ttlMs: 3000, reason: '测试接管' }) });
  assert.equal(r.status, 200);
  assert.equal(r.data.browser?.active, true);
  const st = await apiFetch(s, '/api/takeover');
  assert.equal(st.data.browser?.active, true);
  r = await apiFetch(s, '/api/takeover', { method: 'POST', body: JSON.stringify({ action: 'release', kind: 'browser' }) });
  assert.equal(r.data.browser, null);
  const perm = await apiFetch(s, '/api/permissions');
  assert.ok(perm.data.gates && typeof perm.data.gates === 'object');
  assert.equal(perm.data.gates.credentials, 'deny');
  const saved = await apiFetch(s, '/api/permissions', { method: 'POST', body: JSON.stringify({ gates: { network: 'ask' } }) });
  assert.equal(saved.data.gates.network, 'ask');
  await apiFetch(s, '/api/permissions', { method: 'POST', body: JSON.stringify({ gates: { network: 'allow' } }) });
});
