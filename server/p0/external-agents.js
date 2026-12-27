// 外部 Agent 后端（v0.9.6+）：把本机已安装的 Claude Code / Codex / Gemini CLI / OpenCode / Goose / Qwen Code / Aider 等作为子代理调用
// 不含 ACP 协议实现；通过命令行非交互模式运行，提示词作为单个参数（不拼 shell）
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { loadConfig } from '../config.js';
import { runProcess } from './process.js';
import { WORKSPACE_DIR } from '../util.js';

const BUILTINS = {
  claude: { title: 'Claude Code CLI', command: 'claude', args: ['-p', '{prompt}'], note: '需本机安装并登录 Claude Code CLI' },
  codex: { title: 'OpenAI Codex CLI', command: 'codex', args: ['exec', '{prompt}'], note: '需本机安装并登录 Codex CLI' },
  gemini: { title: 'Gemini CLI', command: 'gemini', args: ['-p', '{prompt}'], note: '需本机安装并登录 Gemini CLI' },
  opencode: { title: 'OpenCode', command: 'opencode', args: ['run', '{prompt}'], note: '需本机安装 OpenCode' },
  goose: { title: 'Goose', command: 'goose', args: ['run', '-t', '{prompt}'], note: '需本机安装 Goose' },
  qwen: { title: 'Qwen Code', command: 'qwen', args: ['-p', '{prompt}'], note: '需本机安装 Qwen Code' },
  aider: { title: 'Aider', command: 'aider', args: ['--yes', '--message', '{prompt}'], note: '需本机安装 Aider' },
};
function hasCommand(cmd) {
  try {
    const r = spawnSync(process.platform === 'win32' ? 'where' : 'which', [cmd], { encoding: 'utf8', timeout: 2500, windowsHide: true });
    return r.status === 0 && Boolean(String(r.stdout || '').trim());
  } catch { return false; }
}
function configured() {
  const cfg = loadConfig();
  const custom = cfg.externalAgents && typeof cfg.externalAgents === 'object' ? cfg.externalAgents : {};
  return Object.fromEntries(Object.entries(custom).map(([name, d]) => [name, {
    title: d.title || name,
    command: String(d.command || name),
    args: Array.isArray(d.args) ? d.args.map(String) : ['{prompt}'],
    note: String(d.note || '自定义外部 Agent'),
  }]));
}
export function listExternalAgents() {
  const all = { ...BUILTINS, ...configured() };
  return Object.entries(all).map(([name, d]) => ({ name, title: d.title, command: d.command, args: d.args, note: d.note, available: hasCommand(d.command) }));
}
export async function runExternalAgent({ name = '', prompt = '', cwd = '', timeoutMs = 180000, extraArgs = [] } = {}) {
  const key = String(name || '').trim();
  if (!key) throw new Error('name 不能为空');
  const all = { ...BUILTINS, ...configured() };
  const d = all[key];
  if (!d) throw new Error(`未知外部 Agent：${key}。可用：${Object.keys(all).join('、')}（可在 config.externalAgents 添加自定义）`);
  if (!hasCommand(d.command)) throw new Error(`外部 Agent ${key} 未安装：找不到命令 ${d.command}`);
  const text = String(prompt || '').trim();
  if (!text) throw new Error('prompt 不能为空');
  if (text.length > 100000) throw new Error('prompt 过长');
  let root = path.resolve(WORKSPACE_DIR, 'code');
  if (cwd) {
    const cand = path.resolve(WORKSPACE_DIR, String(cwd).replace(/^workspace\//, ''));
    if (!cand.startsWith(path.resolve(WORKSPACE_DIR) + path.sep) && cand !== path.resolve(WORKSPACE_DIR)) throw new Error('cwd 必须在 workspace 内');
    root = cand;
  }
  const args = (Array.isArray(extraArgs) && extraArgs.length ? extraArgs.map(String) : d.args).map((a) => a.replace(/\{prompt\}/g, text));
  await fs.mkdir(root, { recursive: true }).catch(() => {});
  const ms = Math.max(1000, Math.min(30 * 60 * 1000, Number(timeoutMs) || 180000));
  const started = Date.now();
  const r = await runProcess(d.command, args, { cwd: root, timeoutMs: ms, maxStdout: 512 * 1024, maxStderr: 128 * 1024 });
  const out = [r.stdout, r.stderr ? `[stderr]\n${r.stderr}` : ''].filter(Boolean).join('\n').trim();
  return {
    ok: r.ok && !r.timedOut,
    name: key, title: d.title, command: d.command, exitCode: r.exitCode, timedOut: r.timedOut, durationMs: Date.now() - started,
    output: out.slice(0, 30000), error: r.error || (r.timedOut ? `外部 Agent 超时（${ms}ms）` : ''),
  };
}
