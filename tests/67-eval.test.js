// v0.9.8+ Agent 评测基准（suite + verifier + 报告）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { useIsolatedEnv } from './helpers.js';

const iso = useIsolatedEnv('wh-eval-');
process.on('exit', () => iso.cleanup());
function findFile(name) {
  const roots = [path.join(iso.dataDir, 'workspace'), iso.workspaceRoot];
  const walk = (dir) => { let entries = []; try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return null; } for (const e of entries) { const abs = path.join(dir, e.name); if (e.isDirectory()) { const f = walk(abs); if (f) return f; } else if (e.name === name) return abs; } return null; };
  for (const r of roots) { const f = walk(r); if (f) return f; } return null;
}


test('eval_run：在全新会话执行任务，独立 verifier 判分，autoApprove 生效并保存报告', async () => {
  const srv = http.createServer((req, res) => {
    let raw = ''; req.on('data', (c) => (raw += c));
    req.on('end', () => {
      let body = {}; try { body = JSON.parse(raw || '{}'); } catch { /* ignore */ }
      const msgs = Array.isArray(body.messages) ? body.messages : [];
      const toolMsgs = msgs.filter((m) => m.role === 'tool');
      const lastUser = [...msgs].reverse().find((m) => m.role === 'user');
      const userText = String(lastUser?.content || '');
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      if (toolMsgs.length) {
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'eval-write-done' }, finish_reason: null }] })}\n\n`);
        res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 4 } })}\n\n`);
      } else if (userText.includes('写文件')) {
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_eval_w', type: 'function', function: { name: 'write_text_file', arguments: JSON.stringify({ path: 'workspace/eval-out.txt', content: 'eval-ok' }) } }] }, finish_reason: null }] })}\n\n`);
        res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] })}\n\n`);
      } else {
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'eval-answer' }, finish_reason: null }] })}\n\n`);
        res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 5, completion_tokens: 2 } })}\n\n`);
      }
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  srv.unref();
  const { saveConfig } = await import('../server/config.js');
  await saveConfig({ llm: { provider: 'custom', protocol: 'openai', baseUrl: `http://127.0.0.1:${srv.address().port}/v1`, apiKey: 'k', model: 'mock' }, agent: { planMode: false, autoApprove: false, autoMemoryCandidates: false } });
  const { executeTool } = await import('../server/tools/index.js');
  const suite = {
    name: 'smoke-eval',
    tasks: [
      { id: 'write-task', prompt: '写文件到 workspace/eval-out.txt', checks: [{ type: 'file_exists', path: 'workspace/eval-out.txt' }, { type: 'file_contains', path: 'workspace/eval-out.txt', text: 'eval-ok' }] },
      { id: 'answer-task', prompt: '回答一个简单问题', checks: [{ type: 'file_not_exists', path: 'workspace/not-created.txt' }] },
    ],
  };
  let r = await executeTool('eval_run', { suite, autoApprove: true });
  assert.equal(r.ok, true, r.result);
  assert.equal(r.data.total, 2);
  assert.equal(r.data.passed, 2, JSON.stringify(r.data.results));
  assert.equal(r.data.failed, 0);
  assert.equal(r.data.passRate, 100);
  assert.ok(r.data.reportRelPath);
  const reportAbs = path.join(iso.dataDir, 'workspace', r.data.reportRelPath);
  assert.ok(fs.existsSync(reportAbs));
  const report = JSON.parse(fs.readFileSync(reportAbs, 'utf8'));
  assert.equal(report.passed, 2);
  const evalFile = findFile('eval-out.txt'); assert.ok(evalFile, 'eval 应写入会话 workspace'); assert.equal(fs.readFileSync(evalFile, 'utf8'), 'eval-ok');
  // autoApprove=false 时写文件应被拒绝 → 断言失败
  const evalFile2 = findFile('eval-out.txt'); if (evalFile2) fs.rmSync(evalFile2, { force: true });
  const suite2 = { name: 'deny-eval', tasks: [{ id: 'write-denied', prompt: '写文件到 workspace/eval-out.txt', checks: [{ type: 'file_exists', path: 'workspace/eval-out.txt' }] }] };
  r = await executeTool('eval_run', { suite: suite2, autoApprove: false });
  assert.equal(r.ok, true, r.result);
  assert.equal(r.data.passed, 0);
  assert.equal(r.data.failed, 1);
  assert.ok(!fs.existsSync(path.join(iso.dataDir, 'workspace', 'eval-out.txt')));
  srv.close();
});
