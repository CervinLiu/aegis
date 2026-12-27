// 诊断与扩展审计工具
import { collectDiagnostics, formatDiagnosticsText } from '../p0/diagnostics.js';
import { runExtensionAudit } from '../p0/extension-audit.js';

export default [
  {
    name: 'diagnostics',
    description: '收集诊断摘要（版本/环境自检/信任/调度/MCP/门禁/模型配置状态，不含会话正文、记忆正文、明文密钥），用于排障与验收。',
    parameters: { type: 'object', properties: {} },
    async execute() {
      const d = await collectDiagnostics({ includeProbes: true, includeOffice: false });
      return { ok: true, result: formatDiagnosticsText(d), data: d };
    },
  },
  {
    name: 'extension_audit',
    description: '对工作区本地扩展（Skills/斜杠命令/hooks/MCP/webhooks/scheduler-extensions/规则）做只读静态审计：计算文件 sha256 清单、静态规则扫描（进程/网络/文件写/eval/env/可疑指令）、生成 config/extension-manifest.json；不加载、不执行扩展代码。',
    parameters: { type: 'object', properties: {} },
    async execute() {
      const r = await runExtensionAudit({ write: true });
      return { ok: true, result: r.result, data: { counts: r.manifest.counts, trust: r.manifest.trust, files: r.manifest.files.length } };
    },
  },
];
