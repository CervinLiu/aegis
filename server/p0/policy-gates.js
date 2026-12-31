// 动作级 policy gate（P0）：把工具动作按文件/网络/凭据/浏览器/MCP/桌面/外部进程拆分独立门禁，
// 策略存于 <WH workspace>/config/permissions.json 的 gates 字段：allow | ask | deny。
import fs from 'node:fs';
import path from 'node:path';
import { getWorkspaceRoot } from './workspace.js';
import { withFileLockSync } from './file-lock.js';

export const GATE_NAMES = ['file_write', 'file_delete', 'network', 'credentials', 'browser', 'desktop', 'mcp', 'process', 'general'];
export const DEFAULT_GATE_POLICIES = {
  file_write: 'allow',
  file_delete: 'ask',
  network: 'allow',
  credentials: 'deny',
  browser: 'allow',
  desktop: 'allow',
  mcp: 'ask',
  process: 'ask',
  general: 'allow',
};
const VALID = new Set(['allow', 'ask', 'deny']);

export function gateForTool(toolName) {
  const name = String(toolName || '');
  if (!name) return 'general';
  if (name.startsWith('mcp__')) return 'mcp';
  if (name === 'delete_file' || /^delete_|_delete$/.test(name)) return 'file_delete';
  if (/^(web_fetch|web_search|http_request|media_understand|media_generate)$/.test(name)) return 'network';
  if (/^browser_/.test(name)) return 'browser';
  if (/^(computer_|window_|windows_|screen_)/.test(name)) return 'desktop';
  if (/^(code_run|code_shell|background_run|terminal_send|external_agent_run|run_code|workflow|ralph|subagent_spawn|team_dispatch|eval_run)$/.test(name)) return 'process';
  if (/(login|credential|password|secret|oauth|keychain)/i.test(name)) return 'credentials';
  if (
    /^create_(docx|xlsx|pdf|pptx|html)$/.test(name) ||
    /^(write_text_file|edit_file_text|make_dir|copy_file|move_file|write_file|append_file)$/.test(name) ||
    /^(doc_|docx_|pdf_ops$|xlsx_add_chart$|convert_document$|code_write$|code_project_replace$|git_(init|commit|stage|unstage|stash|checkout|merge))/.test(name) ||
    /^(memory_write|knowledge_write|spec_(create|update_task)|image_|media_|worktree_(create|remove)|pptx_edit|pptx_|xlsx_edit|xlsx_|docx_|code_apply_patch|code_write|repo_map|git_)/.test(name)
  ) return 'file_write';
  return 'general';
}

function permissionsFilePath() {
  return path.join(getWorkspaceRoot(), 'config', 'permissions.json');
}

function readRaw() {
  try {
    const raw = JSON.parse(fs.readFileSync(permissionsFilePath(), 'utf8'));
    if (raw && typeof raw === 'object') return raw;
  } catch { /* ignore */ }
  return {};
}

export function readGatePolicies() {
  const raw = readRaw();
  const gates = { ...DEFAULT_GATE_POLICIES };
  if (raw.gates && typeof raw.gates === 'object') {
    for (const name of GATE_NAMES) {
      const v = String(raw.gates[name] || '').toLowerCase();
      if (VALID.has(v)) gates[name] = v;
    }
  }
  return gates;
}

/** 写入 gate 策略（合并到 permissions.json） */
export function writeGatePolicies(patch = {}) {
  return withFileLockSync(permissionsFilePath() + '.lock', () => {
  const raw = readRaw();
  const gates = readGatePolicies();
  for (const [name, value] of Object.entries(patch || {})) {
    if (!GATE_NAMES.includes(name)) continue;
    const v = String(value || '').toLowerCase();
    if (VALID.has(v)) gates[name] = v;
  }
  const next = { ...raw, gates, updatedAt: Date.now() };
  try {
    fs.mkdirSync(path.dirname(permissionsFilePath()), { recursive: true });
    fs.writeFileSync(permissionsFilePath(), JSON.stringify(next, null, 2), 'utf8');
  } catch { /* ignore */ }
  return gates;
  });
}

/** 评估某工具的动作门禁（返回 gate + policy；不读取风险等级） */
export function evaluatePolicyGate(toolName, { gates } = {}) {
  const gate = gateForTool(toolName);
  const policies = gates || readGatePolicies();
  const policy = policies[gate] || DEFAULT_GATE_POLICIES[gate] || 'allow';
  return { gate, policy };
}
