// 安全扫描 + AI 代码审查 + CI 工作流生成工具
import { securityScan } from '../p0/security-scan.js';
import { reviewCode } from '../p0/code-loop.js';
import { hasRepo, runGit } from '../p0/git.js';
import { runEphemeralAgent } from '../p0/agents.js';
import { githubCommentPr } from '../p0/code-hosts.js';
import { WORKSPACE_DIR } from '../util.js';
import fs from 'node:fs/promises';
import path from 'node:path';

export default [
  {
    name: 'security_scan',
    description: '静态安全扫描（只读）：扫描 workspace/code 或整个 workspace 的代码/配置文本，发现硬编码密钥、eval、命令/SQL 注入、innerHTML、明文 HTTP、禁用 TLS、弱随机、调试残留等；输出严重级别/规则/文件行号/片段。',
    parameters: { type: 'object', properties: { scope: { type: 'string', enum: ['workspace', 'code'] }, maxFiles: { type: 'number' } } },
    async execute(args = {}) {
      try { const r = await securityScan({ scope: args.scope || 'workspace', maxFiles: args.maxFiles }); return { ok: true, result: r.result, data: r.data }; } catch (err) { return { ok: false, result: '安全扫描失败：' + String(err?.message || err) }; }
    },
  },
  {
    name: 'code_review_ai',
    description: 'AI 代码审查（L2）：读取 workspace/code 未提交 diff（相对 base，默认 HEAD）与确定性风险扫描结果，派发只读 review 子代理给出问题清单/严重级别/建议；可选 postToPr + prNumber + repo 将评审写入 GitHub PR 评论。',
    parameters: { type: 'object', properties: { base: { type: 'string' }, postToPr: { type: 'boolean' }, prNumber: { type: 'number' }, repo: { type: 'string' }, timeoutMs: { type: 'number' } } },
    async execute(args = {}, context = {}) {
      try {
        if (!(await hasRepo())) return { ok: false, result: 'workspace/code 尚未初始化 Git 仓库' };
        const base = String(args.base || 'HEAD');
        const diff = await runGit(['diff', '--no-color', base]);
        const diffText = diff.ok ? (diff.stdout || '') : '';
        if (!diffText.trim()) return { ok: false, result: '没有可审查的未提交改动（diff 为空）' };
        const det = await reviewCode({ base });
        const prompt = `请对以下未提交代码改动做严格但务实的代码审查。\n\n请输出：1) 严重问题（正确性/安全/数据丢失） 2) 中等问题（边界/错误处理/测试缺失） 3) 建议与需运行的验证命令。每条给文件与行号（如可定位）和具体修复建议；没有问题时明确指出。\n\n【确定性扫描结果】\n${det.result.slice(0, 4000)}\n\n【Diff（可能截断）】\n${diffText.slice(0, 14000)}`;
        const r = await runEphemeralAgent({ prompt, role: 'review', parentConversationId: context.conversationId || '', parentDepth: Number(context.depth) || 0, signal: context.signal || null, title: 'AI code review' });
        if (!r.ok) return { ok: false, result: 'AI 审查失败：' + r.error };
        const review = String(r.text || '');
        let posted = null;
        if (args.postToPr && args.prNumber) {
          posted = await githubCommentPr({ number: args.prNumber, body: `## AI Code Review\n\n${review.slice(0, 30000)}`, repo: args.repo });
        }
        return { ok: true, result: `AI 代码审查完成${posted ? `（已评论 PR #${posted.number}）` : ''}：\n\n${review}`, data: { review, conversationId: r.conversationId, posted, deterministic: det.data } };
      } catch (err) { return { ok: false, result: 'AI 代码审查失败：' + String(err?.message || err) }; }
    },
  },
  {
    name: 'ci_generate',
    description: '生成 GitHub Actions CI 工作流到 workspace/code/.github/workflows/ci.yml：node（npm ci/npm test）或 python（pytest）；可直接 git add/commit/push 后作为 PR 检查。',
    parameters: { type: 'object', properties: { language: { type: 'string', enum: ['node', 'python', 'go', 'rust'] }, nodeVersion: { type: 'string' }, command: { type: 'string' } } },
    async execute(args = {}) {
      try {
        const lang = args.language || 'node';
        let steps;
        if (lang === 'python') steps = `      - uses: actions/setup-python@v5\n        with:\n          python-version: '3.12'\n      - run: python -m pip install -r requirements.txt\n      - run: ${args.command || 'python -m pytest -q'}`;
        else if (lang === 'go') steps = `      - uses: actions/setup-go@v5\n        with:\n          go-version: 'stable'\n      - run: ${args.command || 'go test ./...'}`;
        else if (lang === 'rust') steps = `      - uses: dtolnay/rust-toolchain@stable\n      - run: ${args.command || 'cargo test'}`;
        else steps = `      - uses: actions/setup-node@v4\n        with:\n          node-version: '${args.nodeVersion || '22'}'\n          cache: 'npm'\n      - run: npm ci\n      - run: ${args.command || 'npm test'}`;
        const yml = `name: CI\non:\n  push:\n    branches: [main, master]\n  pull_request:\npermissions:\n  contents: read\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n${steps}\n`;
        const dir = path.join(WORKSPACE_DIR, 'code', '.github', 'workflows');
        await fs.mkdir(dir, { recursive: true });
        const file = path.join(dir, 'ci.yml');
        await fs.writeFile(file, yml, 'utf8');
        return { ok: true, result: `已生成 CI 工作流：workspace/code/.github/workflows/ci.yml（${lang}）`, files: [{ path: 'workspace/code/.github/workflows/ci.yml', name: 'ci.yml' }], data: { language: lang } };
      } catch (err) { return { ok: false, result: '生成 CI 失败：' + String(err?.message || err) }; }
    },
  },
];
