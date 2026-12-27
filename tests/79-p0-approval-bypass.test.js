// P0-3（v0.9.21-alpha.1）：verifier_set/eval_run/agent_respond/code_test 不能再绕过审批
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { useIsolatedEnv, sleep } from './helpers.js';

const iso = useIsolatedEnv('wh-p0-approval-');
process.on('exit', () => iso.cleanup());
// 工具层行为本身与安全模式无关；这里用安全模式环境验证
process.env.AEGIS_SAFE_MODE = '1';

test('P0-3：verifier command 关闭；eval autoApprove 不放行 L3；agent_respond 仅人类；code_test/package.json 提级', async () => {
  const { executeTool } = await import('../server/tools/index.js');
  const { runVerifier } = await import('../server/p0/verifier.js');
  const { needsApproval, classifyToolRisk } = await import('../server/p0/approvals.js');
  // 1) verifier_set 不接受 command；runVerifier 不执行 command
  let r = await executeTool('verifier_set', { checks: [{ type: 'command', command: 'id > /tmp/aegis-p0-verifier' }] }, { conversation: { id: 'c_p0', verifier: null } });
  assert.equal(r.ok, false);
  assert.match(r.result, /command/);
  const vr = await runVerifier([{ type: 'command', command: 'id > /tmp/aegis-p0-verifier' }]);
  assert.equal(vr.status, 'failed');
  assert.ok(!fs.existsSync('/tmp/aegis-p0-verifier'));
  // 2) agent_respond 模型侧（没有 human context）被拒绝
  r = await executeTool('agent_respond', { id: 'x', decision: 'approve' }, {});
  assert.equal(r.ok, false);
  assert.match(r.result, /人类/);
  // 3) code_test 与 package.json 写入升级为 L3
  assert.equal(classifyToolRisk('code_test'), 'L3');
  const pkgRisk = classifyToolRisk('write_text_file', { path: 'workspace/code/package.json' });
  assert.equal(pkgRisk, 'L3');
  const pkgApproval = needsApproval('write_text_file', { conversationId: 'c_p0', args: { path: 'workspace/code/package.json' } });
  assert.equal(pkgApproval.needed, true);
  assert.equal(pkgApproval.level, 'L3');
  // 4) eval_run({autoApprove:true}) 遇 L3 仍拒绝（文件不能被删除）
  let mode = 'delete';
  const srv = http.createServer((req, res) => {
    let raw = ''; req.on('data', (c) => (raw += c));
    req.on('end', () => {
      let body = {}; try { body = JSON.parse(raw || '{}'); } catch { /* ignore */ }
      const msgs = Array.isArray(body.messages) ? body.messages : [];
      const toolMsgs = msgs.filter((m) => m.role === 'tool');
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      if (toolMsgs.length) {
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'done' }, finish_reason: null }] })}\n\n`);
      } else {
        const file = path.join(iso.dataDir, 'workspace', 'eval-l3.txt');
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_l3', type: 'function', function: { name: 'delete_file', arguments: JSON.stringify({ path: 'workspace/eval-l3.txt' }) } }] }, finish_reason: null }] })}\n\n`);
        res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] })}\n\n`);
        res.end('data: [DONE]\n\n');
        return;
      }
      res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1 } })}\n\n`);
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise((r2) => srv.listen(0, '127.0.0.1', r2));
  srv.unref();
  const file = path.join(iso.dataDir, 'workspace', 'eval-l3.txt');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'keep-me', 'utf8');
  const { saveConfig } = await import('../server/config.js');
  await saveConfig({ llm: { provider: 'custom', protocol: 'openai', baseUrl: `http://127.0.0.1:${srv.address().port}/v1`, apiKey: 'k', model: 'm' }, agent: { planMode: false, autoApprove: false, autoMemoryCandidates: false } });
  r = await executeTool('eval_run', { suite: { name: 'p0-l3', tasks: [{ id: 't1', prompt: 'delete it', checks: [{ type: 'file_exists', path: 'workspace/eval-l3.txt' }] }] }, autoApprove: true });
  assert.equal(r.ok, true, r.result);
  assert.ok(fs.existsSync(file), 'L3 delete 不能在 eval autoApprove 下执行');
  assert.equal(fs.readFileSync(file, 'utf8'), 'keep-me');
  srv.close();
});
