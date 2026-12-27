// 代码运行工具：结构化返回 exitCode/stdout/stderr，超时杀进程树
import { runCodeFileSafe } from '../p0/code-run.js';

export default [
  {
    name: 'code_run',
    description: '运行 workspace/code/ 下的 JS（.js/.mjs/.cjs）或 Python（.py）文件，返回 exitCode/stdout/stderr；支持超时并杀掉整个进程树。适合"改代码→跑测试→读报错→修复"的闭环。',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: '相对 workspace/code/ 的文件路径，如 cli.js 或 tests/run.js' },
        args: { type: 'array', items: { type: 'string' }, description: '可选：传给脚本的命令行参数' },
        timeoutMs: { type: 'number', description: '超时毫秒，默认 30000，最大 600000' },
      },
      required: ['path'],
    },
    async execute(args = {}) {
      const timeoutMs = Math.min(Math.max(Number(args.timeoutMs) || 30000, 1000), 600000);
      const result = await runCodeFileSafe(args.path, {
        args: Array.isArray(args.args) ? args.args.map(String) : [],
        timeoutMs,
      });
      const head = result.ok
        ? `运行成功（exit=${result.exitCode}）：${result.path}`
        : result.timedOut
          ? `运行超时（${timeoutMs}ms），已终止进程树：${result.path}`
          : `运行失败（exit=${result.exitCode ?? '无'}）：${result.path}`;
      const body = [
        head,
        result.stdout ? `--- stdout ---\n${result.stdout.trim().slice(0, 12000)}` : '',
        result.stderr ? `--- stderr ---\n${result.stderr.trim().slice(0, 12000)}` : '',
      ]
        .filter(Boolean)
        .join('\n');
      return {
        ok: result.ok,
        result: body,
        exitCode: result.exitCode,
        stdout: result.stdout.slice(0, 12000),
        stderr: result.stderr.slice(0, 12000),
        timedOut: result.timedOut,
      };
    },
  },
];
