// Git 远程 + GitHub/GitLab 代码托管工具
import { gitPush, gitPull, gitFetch, gitRemote, runGit } from '../p0/git.js';
import { githubChecks, githubCommentPr, githubCreatePr, githubListPrs, githubViewPr, gitlabCreateMr, gitlabListMrs } from '../p0/code-hosts.js';

export default [
  {
    name: 'git_remote',
    description: '管理 workspace/code 的 Git 远程：action=list/add/set-url/remove（name/url）。',
    parameters: { type: 'object', properties: { action: { type: 'string', enum: ['list', 'add', 'set-url', 'remove'] }, name: { type: 'string' }, url: { type: 'string' } }, required: ['action'] },
    async execute(args = {}) {
      const r = await gitRemote(args);
      return { ok: true, result: r.remotes || r.output, data: r };
    },
  },
  {
    name: 'git_fetch',
    description: '从远程 fetch 更新引用（不合并工作区）。',
    parameters: { type: 'object', properties: { remote: { type: 'string' }, prune: { type: 'boolean' } } },
    async execute(args = {}) {
      const r = await gitFetch({ remote: args.remote, prune: Boolean(args.prune) });
      return { ok: true, result: r.output, data: r };
    },
  },
  {
    name: 'git_pull',
    description: '拉取远程分支并合并（可选 rebase；冲突会报错并保留现场）。',
    parameters: { type: 'object', properties: { remote: { type: 'string' }, branch: { type: 'string' }, rebase: { type: 'boolean' } } },
    async execute(args = {}) {
      const r = await gitPull({ remote: args.remote, branch: args.branch, rebase: Boolean(args.rebase) });
      return { ok: true, result: r.output, data: r };
    },
  },
  {
    name: 'git_push',
    description: '推送当前分支到远程（URL 使用数组参数，不拼 shell）。',
    parameters: { type: 'object', properties: { remote: { type: 'string' }, branch: { type: 'string' }, setUpstream: { type: 'boolean' }, force: { type: 'boolean' } } },
    async execute(args = {}) {
      const r = await gitPush({ remote: args.remote, branch: args.branch, setUpstream: args.setUpstream !== false, force: Boolean(args.force) });
      return { ok: true, result: r.output, data: r };
    },
  },
  {
    name: 'github_pr_create',
    description: '创建 GitHub Pull Request（需 GITHUB_TOKEN 或 code-hosts 配置；repo=owner/repo，可从 git origin 推断）。',
    parameters: { type: 'object', properties: { title: { type: 'string' }, head: { type: 'string' }, base: { type: 'string' }, body: { type: 'string' }, draft: { type: 'boolean' }, repo: { type: 'string' } }, required: ['title', 'head', 'base'] },
    async execute(args = {}) {
      const r = await githubCreatePr(args);
      return { ok: true, result: `已创建 PR #${r.number}：${r.url || ''}`, data: r };
    },
  },
  {
    name: 'github_pr_list',
    description: '列出 GitHub PR（state=open/closed/all，repo 可选）。',
    parameters: { type: 'object', properties: { state: { type: 'string' }, repo: { type: 'string' } } },
    async execute(args = {}) {
      const r = await githubListPrs({ state: args.state || 'open', repo: args.repo });
      return { ok: true, result: r.prs.length ? r.prs.map((p) => `- #${p.number} [${p.state}] ${p.title}（${p.head}→${p.base}）${p.url || ''}`).join('\n') : '（没有 PR）', data: r };
    },
  },
  {
    name: 'github_pr_view',
    description: '查看 GitHub PR 详情（标题/状态/合并/head/base/正文）。',
    parameters: { type: 'object', properties: { number: { type: 'number' }, repo: { type: 'string' } }, required: ['number'] },
    async execute(args = {}) {
      const r = await githubViewPr(args);
      return { ok: true, result: `#${r.number} ${r.title}\n状态：${r.state}${r.merged ? '（已合并）' : ''} ${r.head}→${r.base}\n${r.url || ''}\n${r.body || ''}`, data: r };
    },
  },
  {
    name: 'github_pr_comment',
    description: '给 GitHub PR 添加评论（可用于审查意见/测试报告回填）。',
    parameters: { type: 'object', properties: { number: { type: 'number' }, body: { type: 'string' }, repo: { type: 'string' } }, required: ['number', 'body'] },
    async execute(args = {}) {
      const r = await githubCommentPr(args);
      return { ok: true, result: `已评论 PR #${r.number}（comment ${r.commentId}）${r.url || ''}`, data: r };
    },
  },
  {
    name: 'github_checks',
    description: '查看 GitHub 某个 ref 的 check-runs（CI 状态）。',
    parameters: { type: 'object', properties: { ref: { type: 'string' }, repo: { type: 'string' } }, required: ['ref'] },
    async execute(args = {}) {
      const r = await githubChecks(args);
      return { ok: true, result: r.checks.length ? r.checks.map((c) => `- ${c.name}: ${c.status}${c.conclusion ? '/' + c.conclusion : ''}${c.url ? ' ' + c.url : ''}`).join('\n') : '（没有 check-runs）', data: r };
    },
  },
  {
    name: 'gitlab_mr_create',
    description: '创建 GitLab Merge Request（需 GITLAB_TOKEN 或 code-hosts 配置；repo=group/project）。',
    parameters: { type: 'object', properties: { title: { type: 'string' }, source_branch: { type: 'string' }, target_branch: { type: 'string' }, description: { type: 'string' }, repo: { type: 'string' }, draft: { type: 'boolean' } }, required: ['title', 'source_branch'] },
    async execute(args = {}) {
      const r = await gitlabCreateMr({ title: args.title, sourceBranch: args.source_branch, targetBranch: args.target_branch || 'main', description: args.description || '', repo: args.repo, draft: Boolean(args.draft) });
      return { ok: true, result: `已创建 MR !${r.iid}：${r.url || ''}`, data: r };
    },
  },
  {
    name: 'gitlab_mr_list',
    description: '列出 GitLab Merge Request（state=opened/merged/closed/all，repo 可选）。',
    parameters: { type: 'object', properties: { repo: { type: 'string' }, state: { type: 'string' } } },
    async execute(args = {}) {
      const r = await gitlabListMrs({ repo: args.repo, state: args.state || 'opened' });
      return { ok: true, result: r.mrs.length ? r.mrs.map((m) => `- !${m.iid} [${m.state}] ${m.title}（${m.source_branch}→${m.target_branch}）${m.url || ''}`).join('\n') : '（没有 MR）', data: r };
    },
  },
];
