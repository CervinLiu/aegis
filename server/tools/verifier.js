// 独立 verifier 工具：为当前会话设定断言并在结束时/按需运行；输出 passed/failed/needs_review
import { normalizeChecks, runVerifier } from '../p0/verifier.js';

export default [
  {
    name: 'verifier_set',
    description: '为当前会话声明独立验证断言（后置条件）。断言类型：file_exists/file_not_exists/file_contains/file_hash/file_size/docx_openable/xlsx_openable/pptx_openable/pdf_openable/image_probe/media_probe/command/git_diff_nonempty/manual。支持字段：path、text、sha256、min/max、minWidth/minHeight、minDuration、command/expectExitCode/expectOutput/timeoutMs/cwd、label。设定后，每轮结束时自动运行；失败会在回复中明确标注。',
    parameters: {
      type: 'object',
      properties: {
        checks: {
          type: 'array',
          description: '断言数组，例如 [{type:"file_exists",path:"workspace/报告.docx"},{type:"docx_openable",path:"workspace/报告.docx"},{type:"command",command:"node -e \\"process.exit(0)\\""}]',
          items: { type: 'object' },
        },
      },
      required: ['checks'],
    },
    async execute(args = {}, context = {}) {
      const conv = context.conversation;
      if (!conv) return { ok: false, result: '缺少会话上下文，无法设置断言' };
      const checks = normalizeChecks(args.checks || []);
      const disabled = checks.filter((c) => c.type === 'command');
      if (disabled.length) return { ok: false, result: 'command 类型断言已在 v0.9.21 关闭（避免模型侧持久命令执行）；请使用 file_exists/file_contains/docx_openable 等文件断言' };
      conv.verifier = { checks, updatedAt: Date.now(), mode: 'post' };
      return { ok: true, result: `已为当前会话设置 ${checks.length} 条独立验证断言（类型：${checks.map((c) => c.type).join('、')}）；任务结束时自动验证。` };
    },
  },
  {
    name: 'verifier_run',
    description: '立即运行独立验证（默认使用 verifier_set 设定的断言，也可传入 checks 覆盖），返回 passed/failed/needs_review 与逐条证据。',
    parameters: { type: 'object', properties: { checks: { type: 'array', items: { type: 'object' }, description: '可选：临时断言数组' } } },
    async execute(args = {}, context = {}) {
      const conv = context.conversation;
      const checks = Array.isArray(args.checks) && args.checks.length ? normalizeChecks(args.checks) : (conv?.verifier?.checks || []);
      if (!checks.length) return { ok: false, result: '当前会话没有声明验证断言（先用 verifier_set 设置）' };
      const result = await runVerifier(checks, { conversationId: conv?.id });
      if (conv) {
        conv.lastVerification = result;
      }
      const lines = result.checks.map((c) => `- [${c.status}] ${c.type}${c.path ? ' ' + c.path : ''}：${c.detail}`);
      return { ok: result.status === 'passed', result: `独立验证：${result.status}（通过 ${result.passed}/${result.total}，失败 ${result.failed}，待人工 ${result.needsReview}）\n${lines.join('\n')}`, data: result };
    },
  },
  {
    name: 'verifier_status',
    description: '查看当前会话声明的断言与最近一次独立验证结果（只读）。',
    parameters: { type: 'object', properties: {} },
    async execute(args = {}, context = {}) {
      const conv = context.conversation;
      return { ok: true, result: JSON.stringify({ verifier: conv?.verifier || null, lastVerification: conv?.lastVerification || null }, null, 2) };
    },
  },
];
