// Agent 评测基准工具
import { runEvalSuite } from '../p0/eval.js';

export default [
  {
    name: 'eval_run',
    description: 'Agent 评测套件（L2）：suite={name,tasks:[{id,prompt,checks?:[verifier断言]}]} 或 suitePath=workspace 内 JSON；每个任务在全新会话运行 Agent，支持 autoApprove（允许工具），用独立 verifier 判分并保存报告到 workspace/evals/。',
    parameters: { type: 'object', properties: { suite: { type: 'object' }, suitePath: { type: 'string' }, autoApprove: { type: 'boolean' }, timeoutMs: { type: 'number' }, maxTasks: { type: 'number' } } },
    async execute(args = {}) {
      try {
        const r = await runEvalSuite({ suite: args.suite, suitePath: args.suitePath, autoApprove: args.autoApprove === true, timeoutMs: args.timeoutMs, maxTasks: args.maxTasks });
        const lines = [`评测 ${r.suite}：${r.passed}/${r.total} 通过（passRate ${r.passRate}%），失败 ${r.failed}，待人工 ${r.needsReview}，耗时 ${r.durationMs}ms`];
        for (const x of r.results) lines.push(`- ${x.id} [${x.status}] ${x.error || (x.verification ? `${x.verification.passed}/${x.verification.total} 断言通过` : '')}`);
        if (r.reportRelPath) lines.push(`报告：workspace/${r.reportRelPath}`);
        return { ok: true, result: lines.join('\n'), data: r };
      } catch (err) { return { ok: false, result: '评测失败：' + String(err?.message || err) }; }
    },
  },
];
