#!/usr/bin/env node
// 50 任务基准运行器：需要真实模型 API Key；无 Key 时只做静态校验并明确退出。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateSuite } from '../evals/validate.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const suitePath = path.join(root, 'evals', '50-task-suite.json');
const dry = process.argv.includes('--dry-run');
const suite = JSON.parse(fs.readFileSync(suitePath, 'utf8'));
const v = validateSuite(suitePath);
if (!v.ok) { console.error('套件校验失败：' + v.errors.join('; ')); process.exit(1); }
console.log(`[eval:50] suite=${v.suite} total=${v.total} counts=${JSON.stringify(v.counts)}`);
if (dry) { console.log('[eval:50] dry-run：静态校验通过（未调用模型）'); process.exit(0); }
const { loadConfig } = await import('../server/config.js');
const cfg = loadConfig();
if (!cfg?.llm?.apiKey) {
  console.error('[eval:50] 未配置模型 API Key（data/config.json 或 DOC_AGENT_API_KEY）。');
  console.error('[eval:50] 已做静态校验；真实基线需要你提供 Key 后运行：npm run eval:50');
  process.exit(2);
}
const { runEvalSuite } = await import('../server/p0/eval.js');
const maxTasks = Number(process.argv.find((a) => a.startsWith('--max='))?.split('=')[1]) || 50;
const autoApprove = process.argv.includes('--auto-approve');
const r = await runEvalSuite({ suite, autoApprove, maxTasks, timeoutMs: 180000 });
console.log(JSON.stringify({ suite: r.suite, total: r.total, passed: r.passed, failed: r.failed, needsReview: r.needsReview, passRate: r.passRate, durationMs: r.durationMs, reportRelPath: r.reportRelPath || '' }, null, 2));
