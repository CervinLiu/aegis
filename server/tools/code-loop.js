// 代码工程闭环工具：测试运行/失败分类、依赖自检、diff 审查、应用 patch
import { applyCodePatch, checkProjectDependencies, reviewCode, runProjectTests } from '../p0/code-loop.js';

export default [
  {
    name: 'code_test',
    description: '自动探测并运行项目测试（workspace/code）：package.json scripts.test / pytest / go test / cargo test / make test；输出退出码、失败分类（ok/test_failure/deps_missing/no_tests/timeout）与失败线索。可用 command 覆盖为常见测试运行器命令（禁止 shell 元字符）。',
    parameters: { type: 'object', properties: { command: { type: 'string', description: '可选：仅允许 npm/pnpm/yarn/npx/node/python/pytest/go/cargo/dotnet/mvn/gradle/make 开头且不含 ; & | < > $() 等' }, timeoutMs: { type: 'number' } } },
    async execute(args = {}) {
      const r = await runProjectTests({ command: args.command || '', timeoutMs: args.timeoutMs });
      return { ok: r.ok, result: r.result, data: r.data || { classification: r.classification, error: r.error } };
    },
  },
  {
    name: 'code_deps',
    description: '项目依赖自检：检查 package.json 依赖是否已安装到 workspace/code/node_modules、是否有锁文件；列出 requirements.txt（不替用户 pip install）。',
    parameters: { type: 'object', properties: {} },
    async execute() {
      const r = await checkProjectDependencies();
      return { ok: r.ok, result: r.result, data: r.data };
    },
  },
  {
    name: 'code_review',
    description: '本地确定性代码审查：对 workspace/code 未提交 diff（默认相对 HEAD）扫描硬编码密钥、eval、innerHTML、shell/SQL 拼接、调试残留、TODO、缺少测试改动与大 diff，输出带文件/严重级别/片段的问题清单；不能替代完整人工/模型审查。',
    parameters: { type: 'object', properties: { base: { type: 'string', description: 'diff 基准引用，默认 HEAD' } } },
    async execute(args = {}) {
      const r = await reviewCode({ base: args.base || 'HEAD' });
      return { ok: r.ok, result: r.result, data: r.data };
    },
  },
  {
    name: 'code_apply_patch',
    description: '把 unified diff 应用到 workspace/code（git apply；先 --check，支持 checkOnly 只检查不写入）；拒绝绝对路径、.. 与 .git/ 越界路径。',
    parameters: { type: 'object', properties: { patch: { type: 'string', description: 'unified diff 文本' }, checkOnly: { type: 'boolean' } }, required: ['patch'] },
    async execute(args = {}) {
      const r = await applyCodePatch({ patch: args.patch, checkOnly: Boolean(args.checkOnly) });
      return { ok: r.ok, result: r.result, data: r.data };
    },
  },
];
