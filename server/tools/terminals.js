// 持久终端工具
import { terminalClose, terminalList, terminalOpen, terminalRead, terminalSend, terminalSignal } from '../p0/terminals.js';

export default [
  {
    name: 'terminal_open',
    description: '打开一个持久终端会话（长驻 shell，保持 cwd/环境变量/变量；非 PTY，使用管道+完成标记；默认 Linux bash / Windows PowerShell）。cwd 必须在 workspace 内，默认 workspace/code。',
    parameters: { type: 'object', properties: { name: { type: 'string' }, cwd: { type: 'string', description: 'workspace 内目录（如 workspace/code）' } } },
    async execute(args = {}) {
      const r = terminalOpen({ name: args.name, cwd: args.cwd });
      return { ok: true, result: `已打开持久终端 ${r.id}（${r.shell}，pid ${r.pid}，cwd ${r.cwd}）`, data: r };
    },
  },
  {
    name: 'terminal_send',
    description: '向持久终端发送命令并等待完成（带退出码标记）。支持 cd/export 等状态持久化；可设 timeoutMs。高风险：会执行任意 shell 命令（L3，始终需确认）。',
    parameters: { type: 'object', properties: { id: { type: 'string' }, command: { type: 'string' }, timeoutMs: { type: 'number' } }, required: ['id', 'command'] },
    async execute(args = {}) {
      const r = await terminalSend({ id: args.id, command: args.command, timeoutMs: args.timeoutMs, wait: args.wait !== false });
      const lines = [r.ok ? `命令完成（退出码 ${r.exitCode}）` : `命令${r.timedOut ? '超时' : '失败'}：${r.error || ''}`, r.output ? `输出：\n${r.output}` : '（无输出）'];
      return { ok: r.ok, result: lines.join('\n'), data: r };
    },
  },
  {
    name: 'terminal_read',
    description: '读取持久终端缓冲区最近输出（lines 默认 200，最多 2000；clear 可清空缓冲）。',
    parameters: { type: 'object', properties: { id: { type: 'string' }, lines: { type: 'number' }, clear: { type: 'boolean' } }, required: ['id'] },
    async execute(args = {}) {
      const r = terminalRead({ id: args.id, lines: args.lines, clear: Boolean(args.clear) });
      return { ok: true, result: r.output || '（终端暂无输出）', data: r };
    },
  },
  {
    name: 'terminal_list',
    description: '列出当前所有持久终端会话。',
    parameters: { type: 'object', properties: {} },
    async execute() {
      const list = terminalList();
      return { ok: true, result: list.length ? list.map((s) => `- ${s.id}（${s.name}｜${s.shell}｜cwd ${s.cwd}｜${s.closed ? '已退出' : s.pending ? '运行中' : '空闲'}）`).join('\n') : '（没有持久终端）', data: { terminals: list } };
    },
  },
  {
    name: 'terminal_close',
    description: '关闭持久终端并结束其进程树。',
    parameters: { type: 'object', properties: { id: { type: 'string' }, force: { type: 'boolean' } }, required: ['id'] },
    async execute(args = {}) {
      const r = terminalClose({ id: args.id, force: Boolean(args.force) });
      return { ok: true, result: `已关闭终端 ${r.id}`, data: r };
    },
  },
  {
    name: 'terminal_signal',
    description: '向持久终端发送信号（SIGINT/SIGTERM/SIGKILL/SIGHUP/SIGTSTP）；Linux 发往进程组，Windows 结束进程。',
    parameters: { type: 'object', properties: { id: { type: 'string' }, signal: { type: 'string', enum: ['SIGINT', 'SIGTERM', 'SIGKILL', 'SIGHUP', 'SIGTSTP'] } }, required: ['id'] },
    async execute(args = {}) {
      const r = terminalSignal({ id: args.id, signal: args.signal || 'SIGINT' });
      return { ok: true, result: `已向终端 ${r.id} 发送 ${r.signal}`, data: r };
    },
  },
];
