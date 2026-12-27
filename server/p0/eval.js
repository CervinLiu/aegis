// Agent 评测基准（v0.9.8+）：读取 suite（任务+提示词+独立 verifier 断言），在全新会话里跑 Agent，自动验收并保存报告
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { WORKSPACE_DIR, resolveDataPath } from '../util.js';
import { normalizeChecks, runVerifier } from './verifier.js';
import { resolveApproval } from './approvals.js';
import { resolveQuestion } from './askuser.js';

async function loadSuite(args = {}) {
  if (args.suite && typeof args.suite === 'object') return args.suite;
  if (args.suitePath) {
    const abs = resolveDataPath(String(args.suitePath), { mustExist: true });
    return JSON.parse(await fs.readFile(abs, 'utf8'));
  }
  throw new Error('需要 suite 对象或 suitePath');
}

export async function runEvalSuite({ suite, suitePath, autoApprove = false, timeoutMs = 180000, maxTasks = 20, save = true } = {}) {
  const s = await loadSuite({ suite, suitePath });
  const tasks = Array.isArray(s?.tasks) ? s.tasks.slice(0, Math.max(1, Math.min(50, Number(maxTasks) || 20))) : [];
  if (!tasks.length) throw new Error('suite.tasks 不能为空');
  const store = await import('../store.js');
  const { runAgentTurn } = await import('../agent.js');
  const startedAt = Date.now();
  const results = [];
  for (const task of tasks) {
    const id = String(task?.id || `task-${results.length + 1}`);
    const prompt = String(task?.prompt || '').trim();
    const checks = Array.isArray(task?.checks) ? normalizeChecks(task.checks) : [];
    const item = { id, prompt, startedAt: Date.now(), status: 'failed', durationMs: 0, error: '', text: '', verification: null };
    if (!prompt) { item.error = '缺少 prompt'; results.push(item); continue; }
    let conv;
    try {
      conv = await store.createConversation({ title: `Eval ${s.name || 'suite'} · ${id}` });
      conv.verifier = checks.length ? { checks, mode: 'post', updatedAt: Date.now() } : null;
      conv.evalSuite = { name: String(s.name || 'suite'), taskId: id, autoApprove: Boolean(autoApprove) };
      await store.saveConversation(conv);
      const controller = new AbortController();
      const perTaskMs = Math.max(5000, Math.min(30 * 60 * 1000, Number(task.timeoutMs) || Number(timeoutMs) || 180000));
      const timer = setTimeout(() => controller.abort(new Error('eval 任务超时')), perTaskMs); timer.unref?.();
      const emit = (event, data = {}) => {
        if (event === 'approval_required' && data?.id) {
          try { const canAuto = autoApprove === true && !['L3'].includes(String(data.risk || '')); resolveApproval(data.id, { decision: canAuto ? 'allow' : 'deny' }, { conversationId: conv.id }); } catch { /* ignore */ }
        } else if (event === 'ask_user' && data?.id) {
          try { resolveQuestion(data.id, '（评测模式无法交互提问，请基于现有信息做合理假设并继续）'); } catch { /* ignore */ }
        }
      };
      try {
        const msg = await runAgentTurn({ conversation: conv, content: prompt, attachments: [], emit, signal: controller.signal });
        item.text = String(msg?.content || '').slice(0, 8000);
      } finally { clearTimeout(timer); }
      if (checks.length) {
        const verification = await runVerifier(checks, { conversationId: conv.id });
        item.verification = verification;
        conv.lastVerification = verification;
        conv.verifier = null; // 一次性任务断言，避免污染后续
        await store.saveConversation(conv);
        item.status = verification.status === 'passed' ? 'passed' : verification.status === 'needs_review' ? 'needs_review' : 'failed';
      } else {
        item.status = 'needs_review';
        item.error = item.error || '未声明 checks（无法自动判定通过）';
      }
    } catch (err) {
      item.error = String(err?.message || err);
      item.status = 'failed';
    }
    item.durationMs = Date.now() - item.startedAt;
    item.conversationId = conv?.id || '';
    results.push(item);
  }
  const passed = results.filter((r) => r.status === 'passed').length;
  const failed = results.filter((r) => r.status === 'failed').length;
  const needsReview = results.filter((r) => r.status === 'needs_review').length;
  const report = {
    ok: true, suite: String(s.name || 'suite'), total: results.length, passed, failed, needsReview,
    passRate: results.length ? Math.round((passed / results.length) * 1000) / 10 : 0,
    durationMs: Date.now() - startedAt, autoApprove: Boolean(autoApprove), startedAt, results,
  };
  let reportPath = '';
  if (save) {
    try {
      const dir = path.join(WORKSPACE_DIR, 'evals'); await fs.mkdir(dir, { recursive: true });
      reportPath = path.join(dir, `eval-${String(s.name || 'suite').replace(/[^\w\u4e00-\u9fa5.-]+/g, '-')}-${Date.now()}.json`);
      await fs.writeFile(reportPath, JSON.stringify(report, null, 2), 'utf8');
      report.reportPath = reportPath;
      report.reportRelPath = path.relative(WORKSPACE_DIR, reportPath).split(path.sep).join('/');
    } catch { /* ignore */ }
  }
  return report;
}
