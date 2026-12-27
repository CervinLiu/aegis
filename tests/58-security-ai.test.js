// v0.9.6 安全扫描、AI 代码审查、CI 工作流生成
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { useIsolatedEnv } from './helpers.js';

const iso = useIsolatedEnv('wh-secai-');
process.on('exit', () => iso.cleanup());

test('安全扫描/CI 生成/AI 代码审查（mock 模型）', async () => {
  const code = path.join(iso.dataDir, 'workspace', 'code');
  fs.mkdirSync(path.join(code, 'src'), { recursive: true });
  fs.writeFileSync(path.join(code, 'src', 'app.js'), `const api_key = "sk-1234567890abcdefghijklmnop";\neval(userInput);\nconst { exec } = require('child_process');\nexec('rm -rf ' + userInput);\nconst q = "SELECT * FROM users WHERE id=" + req.params.id;\nel.innerHTML = userInput;\n// TODO fix\n`);
  const { executeTool } = await import('../server/tools/index.js');
  let r = await executeTool('security_scan', { scope: 'code' });
  assert.equal(r.ok, true, r.result);
  const rules = r.data.findings.map((f) => f.rule);
  for (const rule of ['hardcoded-secret', 'eval', 'child-process', 'sql-injection', 'xss-innerhtml', 'todo']) assert.ok(rules.includes(rule), `应发现 ${rule}，实际 ${rules.join(',')}`);
  assert.ok(r.data.findings.some((f) => f.file === 'code/src/app.js' && f.line === 1 && f.severity === 'high'));
  // CI 生成
  r = await executeTool('ci_generate', { language: 'node', nodeVersion: '22' });
  assert.equal(r.ok, true, r.result);
  const yml = fs.readFileSync(path.join(code, '.github', 'workflows', 'ci.yml'), 'utf8');
  assert.match(yml, /actions\/checkout@v4/);
  assert.match(yml, /npm ci/);
  assert.match(yml, /npm test/);
  assert.ok(fs.existsSync(path.join(code, '.github', 'workflows', 'ci.yml')));
  // AI 代码审查：mock LLM + git diff
  const srv = http.createServer((req, res) => {
    let raw = ''; req.on('data', (c) => (raw += c));
    req.on('end', () => {
      let body = {}; try { body = JSON.parse(raw || '{}'); } catch { /* ignore */ }
      const sys = (body.messages || []).map((m) => String(m.content || '')).join('\n');
      const reply = 'REVIEW-FINDINGS: 严重问题：硬编码密钥 src/app.js:1；建议改用环境变量。';
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: reply }, finish_reason: null }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 30, completion_tokens: 10 } })}\n\n`);
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise((r2) => srv.listen(0, '127.0.0.1', r2));
  srv.unref();
  const { saveConfig } = await import('../server/config.js');
  await saveConfig({ llm: { provider: 'custom', protocol: 'openai', baseUrl: `http://127.0.0.1:${srv.address().port}/v1`, apiKey: 'k', model: 'mock' }, agent: { planMode: false, autoApprove: false, autoMemoryCandidates: false } });
  await executeTool('git_init', {});
  // 修改文件制造 diff
  fs.writeFileSync(path.join(code, 'src', 'app.js'), 'console.log("changed");\nconst api_key = "sk-abcdefghijklmnopqrstuvwxyz123456";\n');
  const store = await import('../server/store.js');
  const conv = await store.createConversation({ title: 'review-parent' });
  r = await executeTool('code_review_ai', { base: 'HEAD' }, { conversationId: conv.id, conversation: conv, depth: 0 });
  assert.equal(r.ok, true, r.result);
  assert.match(r.result, /REVIEW-FINDINGS/);
  assert.equal(r.data.deterministic.findings.some((f) => ['secret', 'hardcoded-secret'].includes(f.rule)), true);
  // 无改动时提示
  await executeTool('git_commit', { message: 'update' });
  r = await executeTool('code_review_ai', { base: 'HEAD' }, { conversationId: conv.id, conversation: conv, depth: 0 });
  assert.equal(r.ok, false);
  assert.match(r.result, /没有可审查|diff 为空/);
  srv.close();
});
