// 外部 Agent 工具
import { listExternalAgents, runExternalAgent } from '../p0/external-agents.js';

export default [
  {
    name: 'external_agent_list',
    description: '列出可作为子代理调用的外部编码 Agent 后端（Claude Code/Codex/Gemini CLI/OpenCode/Goose/Qwen Code/Aider/自定义 config.externalAgents），并检测本机是否已安装。',
    parameters: { type: 'object', properties: {} },
    async execute() {
      const list = listExternalAgents();
      return { ok: true, result: list.map((a) => `- ${a.name}（${a.title}）${a.available ? '可用' : '未安装'}：${a.note}`).join('\n'), data: { agents: list } };
    },
  },
  {
    name: 'external_agent_run',
    description: '把一个任务交给外部编码 Agent（Claude Code/Codex/Gemini CLI 等）在本机 workspace 内非交互执行，返回其输出。会启动外部进程并可能修改文件（process 门禁/L2 审批）；不含 ACP 协议。',
    parameters: { type: 'object', properties: { name: { type: 'string' }, prompt: { type: 'string' }, cwd: { type: 'string', description: 'workspace 内工作目录，默认 workspace/code' }, timeoutMs: { type: 'number' } }, required: ['name', 'prompt'] },
    async execute(args = {}) {
      try {
        const r = await runExternalAgent({ name: args.name, prompt: args.prompt, cwd: args.cwd, timeoutMs: args.timeoutMs });
        return { ok: r.ok, result: `${r.title || r.name}${r.ok ? ' 完成' : ' 失败'}（${r.durationMs}ms，退出码 ${r.exitCode ?? '无'}）\n${r.output || ''}${r.error ? '\n' + r.error : ''}`, data: r };
      } catch (err) { return { ok: false, result: '外部 Agent 调用失败：' + String(err?.message || err) }; }
    },
  },
];
