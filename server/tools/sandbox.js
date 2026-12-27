// 沙箱状态工具
import { buildBwrap, buildDocker, detectSandbox, sandboxStatus } from '../p0/sandbox.js';

export default [
  {
    name: 'sandbox_status',
    description: '查看 OS 级沙箱能力与配置：bwrap/docker 是否可用、当前 mode（off/auto/require）、是否实际 enforced；并展示 bwrap/docker 包装命令预览（不执行）。',
    parameters: { type: 'object', properties: { refresh: { type: 'boolean' } } },
    async execute(args = {}) {
      const s = args.preview === false ? detectSandbox({ refresh: Boolean(args.refresh) }) : sandboxStatus();
      const lines = [
        `平台：${s.platform}/${s.arch}；配置 mode=${s.configuredMode || s.config?.mode}；可用=${s.available ? '是' : '否'}；实际强制=${s.enforced ? '是' : '否'}`,
        ...s.backends.map((b) => `- ${b.name}（${b.platform}）：${b.available ? '可用' : '不可用'} — ${b.note}`),
        s.note || s.effective || '',
        'bwrap 预览：' + buildBwrap('node', ['script.js'], { cwd: process.env.WH_SANDBOX_PREVIEW_CWD || undefined, allowNetwork: Boolean(s.config?.allowNetwork || s.allowNetwork) }).args.slice(0, 12).join(' '),
      ];
      return { ok: true, result: lines.join('\n'), data: s };
    },
  },
];
