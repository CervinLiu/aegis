// P0 工具审批：按风险级别决定是否需要用户批准（AutoApprove 可放行低风险操作）
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../config.js';
import { getWorkspaceRoot } from './workspace.js';
import { withFileLockSync } from './file-lock.js';
import { findModuleByTool, moduleApprovalFor } from './modules.js';
import { evaluatePolicyGate, readGatePolicies } from './policy-gates.js';
import { getMcpToolMeta } from './mcp-state.js';

const RISK = {
  L0: 0,
  L1: 1,
  L2: 2,
  L3: 3,
};

const TOOL_RISK = {
  list_files: 'L0',
  read_file: 'L0',
  get_document_info: 'L0',
  web_fetch: 'L0',
  web_search: 'L0',
  browser_snapshot: 'L0',
  browser_extract: 'L0',
  browser_status: 'L0',
  context_search: 'L0',
  session_search: 'L0',
  session_trace: 'L0',
  model_3d_save: 'L1',
  model_3d_generate: 'L1',
  group_info: 'L0',
  group_messages: 'L0',
  group_send_message: 'L1',
  artifact_3d_list: 'L0',
  browser_screenshot: 'L0',
  ocr_file: 'L1',
  write_text_file: 'L1',
  edit_file_text: 'L2',
  make_dir: 'L1',
  create_docx: 'L1',
  create_xlsx: 'L1',
  create_pdf: 'L1',
  create_pptx: 'L1',
  create_html: 'L1',
  convert_document: 'L2',
  delete_file: 'L3',
  browser_open: 'L2',
  browser_click: 'L2',
  browser_fill: 'L1',
  browser_select: 'L1',
  browser_press: 'L1',
  browser_evaluate: 'L3',
  browser_close: 'L2',
  computer_screenshot: 'L3',
  computer_input: 'L3',
  computer_foreground: 'L2',
  computer_click_at: 'L3',
  computer_double_click: 'L3',
  computer_right_click: 'L3',
  computer_drag: 'L3',
  computer_scroll: 'L3',
  computer_type: 'L3',
  computer_key: 'L3',
  computer_wait_window: 'L1',
  background_run: 'L3',
  background_status: 'L0',
  subagent_run: 'L3',
  media_probe: 'L0',
  media_video_trim: 'L1',
  media_video_convert: 'L1',
  media_video_frames: 'L1',
  media_extract_audio: 'L1',
  media_audio_edit: 'L1',
  media_image_edit: 'L1',
  media_video_concat: 'L1',
  media_understand: 'L2',
  media_generate: 'L2',
  media_video_speed: 'L1',
  media_video_reverse: 'L1',
  media_video_rotate: 'L1',
  media_video_fade: 'L1',
  media_images_to_video: 'L1',
  media_video_subtitles: 'L2',
  image_adjust: 'L1',
  image_text: 'L1',
  image_overlay: 'L1',
  image_annotate: 'L1',
  image_border: 'L1',
  image_collage: 'L1',
  image_batch: 'L1',
  windows_list: 'L0',
  window_find: 'L0',
  window_focus: 'L2',
  window_screenshot: 'L2',
  window_uia_tree: 'L1',
  window_topmost: 'L2',
  window_untop: 'L2',
  screen_ocr: 'L2',
  screen_understand: 'L2',
  doc_find_replace: 'L2',
  doc_batch_replace: 'L2',
  doc_count: 'L0',
  code_project_replace: 'L2',
  code_project_check: 'L1',
  code_project_tree: 'L0',
  code_project_stats: 'L0',
  memory_write: 'L2',
  memory_search: 'L0',
  memory_list: 'L0',
  todo_write: 'L0',
  todo_read: 'L0',
  glob_files: 'L0',
  request_tools: 'L0',
  list_skills: 'L0',
  load_skill: 'L0',
  code_run: 'L3',
  git_init: 'L1',
  git_status: 'L0',
  git_diff: 'L0',
  git_log: 'L0',
  git_commit: 'L1',
  git_checkout: 'L2',
  docx_blocks: 'L0',
  docx_set_paragraph: 'L1',
  docx_insert_paragraph: 'L1',
  docx_table_set: 'L1',
  pdf_ops: 'L1',
  local_search: 'L0',
  repo_map: 'L0',
  worktree_create: 'L2',
  worktree_list: 'L0',
  worktree_remove: 'L2',
  knowledge_write: 'L1',
  knowledge_search: 'L0',
  knowledge_list: 'L0',
  knowledge_delete: 'L2',
  spec_create: 'L1',
  spec_tasks: 'L0',
  spec_update_task: 'L1',
  goal_update: 'L0',
  xlsx_add_chart: 'L1',
  xlsx_edit: 'L1',
  pptx_inspect: 'L0',
  pptx_edit: 'L1',
  docx_insert_image: 'L1',
  verifier_set: 'L1',
  verifier_run: 'L1',
  verifier_status: 'L0',
  takeover_status: 'L0',
  takeover_release: 'L1',
  memory_delete: 'L1',
  memory_dedupe: 'L0',
  memory_merge: 'L1',
  code_test: 'L3',
  run_code: 'L2',
  terminal_open: 'L1',
  terminal_send: 'L3',
  terminal_read: 'L0',
  terminal_list: 'L0',
  terminal_close: 'L1',
  terminal_signal: 'L1',
  lsp: 'L1',
  subagent_spawn: 'L2',
  list_agents: 'L0',
  send_message: 'L1',
  wait_agent: 'L0',
  interrupt_agent: 'L1',
  team_task_create: 'L1',
  team_task_list: 'L0',
  team_task_get: 'L0',
  team_task_update: 'L1',
  team_dispatch: 'L2',
  eval_run: 'L2',
  workflow: 'L2',
  ralph: 'L2',
  connector_list: 'L0',
  connector_send: 'L2',
  git_remote: 'L1',
  git_fetch: 'L1',
  git_pull: 'L2',
  git_push: 'L2',
  github_pr_create: 'L2',
  github_pr_list: 'L0',
  github_pr_view: 'L0',
  github_pr_comment: 'L2',
  github_checks: 'L0',
  gitlab_mr_create: 'L2',
  gitlab_mr_list: 'L0',
  computer_playbook_save: 'L1',
  computer_playbook_list: 'L0',
  computer_playbook_delete: 'L1',
  computer_playbook_run: 'L3',
  memory_dream: 'L0',
  session_search: 'L0',
  session_trace: 'L0',
  sandbox_status: 'L0',
  project_list: 'L0',
  project_create: 'L1',
  project_use: 'L1',
  project_update: 'L1',
  security_scan: 'L0',
  code_review_ai: 'L2',
  ci_generate: 'L1',
  site_publish: 'L1',
  site_list: 'L0',
  site_delete: 'L1',
  external_agent_list: 'L0',
  external_agent_run: 'L2',
  agent_interactions: 'L0',
  agent_respond: 'L1',
  code_deps: 'L0',
  code_review: 'L0',
  code_apply_patch: 'L2',
  diagnostics: 'L0',
  extension_audit: 'L0',
  git_branch: 'L2',
  git_stage: 'L1',
  git_unstage: 'L1',
  git_stash: 'L1',
  git_merge: 'L2',
  git_show: 'L0',
  schedule_list: 'L0',
  schedule_runs: 'L0',
  scheduler_status: 'L0',
  scheduler_job_types: 'L0',
  schedule_create: 'L2',
  schedule_register: 'L2',
  schedule_update: 'L2',
  schedule_delete: 'L2',
  schedule_run: 'L2',
  schedule_pause: 'L2',
  schedule_cancel_run: 'L2',
  scheduler_reload_extensions: 'L2',
  scheduler_event_emit: 'L2',
};

/** @type {Map<string, {resolve:Function, timer:any, conversationId:string, tool:string, risk:string}>} */
const pending = new Map();
/** 会话级"本对话不再询问"集合：conversationId -> Set(tool) */
const sessionAllows = new Map();

function cleanup(conversationId) {
  for (const [id, item] of pending) {
    if (item.conversationId === conversationId) {
      try {
        clearTimeout(item.timer);
      } catch {
        /* ignore */
      }
      pending.delete(id);
    }
  }
  sessionAllows.delete(conversationId);
}

export const DEFAULT_PERMISSION_LEVELS = { L0: 'auto', L1: 'ask', L2: 'ask', L3: 'always-ask' };
const VALID_MODES = new Set(['auto', 'auto-or-ask', 'ask', 'always-ask']);

export function permissionsFilePath() {
  return path.join(getWorkspaceRoot(), 'config', 'permissions.json');
}

function readPermissionsFile() {
  try {
    const raw = JSON.parse(fs.readFileSync(permissionsFilePath(), 'utf8'));
    if (raw && typeof raw === 'object') return raw;
  } catch {
    /* 文件不存在/损坏时使用默认策略 */
  }
  return {};
}

/** 写入权限镜像文件（与 config.json 的 autoApprove 保持同步） */
export function writePermissionsFile(patch = {}) {
  return withFileLockSync(permissionsFilePath() + '.lock', () => {
  const current = readPermissionsFile();
  const levels = { ...DEFAULT_PERMISSION_LEVELS, ...(current.levels || {}), ...(patch.levels || {}) };
  for (const k of Object.keys(levels)) {
    if (!VALID_MODES.has(levels[k])) levels[k] = DEFAULT_PERMISSION_LEVELS[k] || 'ask';
  }
  const next = {
    ...current,
    ...patch,
    levels,
    updatedAt: Date.now(),
  };
  try {
    fs.mkdirSync(path.dirname(permissionsFilePath()), { recursive: true });
    fs.writeFileSync(permissionsFilePath(), JSON.stringify(next, null, 2), 'utf8');
  } catch {
    /* ignore */
  }
  return next;
  });
}

/** 生效的权限策略：autoApprove 以 config.json 为准，等级矩阵从 permissions.json 读取 */
export function effectivePermissions() {
  const cfg = loadConfig();
  const file = readPermissionsFile();
  const levels = {};
  for (const k of ['L0', 'L1', 'L2', 'L3']) {
    const mode = file.levels?.[k];
    levels[k] = VALID_MODES.has(mode) ? mode : DEFAULT_PERMISSION_LEVELS[k];
  }
  return {
    autoApprove: cfg.agent.autoApprove === true,
    planMode: cfg.agent.planMode !== false,
    levels,
    gates: readGatePolicies(),
    allowOutsideWorkspace: Boolean(file.allowOutsideWorkspace),
  };
}

/** 未知工具按高风险处理（fail-closed） */
export function classifyToolRisk(toolName, args = {}) {
  const name = String(toolName || '');
  // P0-3：package.json 是“写文件 L1 → 运行测试 L2 → 任意命令”的组合拳入口，写入统一升为 L3
  try {
    const a = args && typeof args === 'object' ? args : {};
    const pkgTarget = String(a.path || a.file || a.target || '').replace(/\\/g, '/').toLowerCase();
    const writeTools = new Set(['write_text_file', 'edit_file_text', 'code_write', 'code_edit', 'doc_write', 'code_apply_patch', 'delete_file']);
    if (writeTools.has(name)) {
      if (/package\.json$/.test(pkgTarget) || /package\.json/.test(String(a.patch || ''))) return 'L3';
    }
  } catch { /* ignore */ }
  // MCP 外部工具：按 server 声明的 annotations 分层（destructive→L3、readOnly→L1，其余默认 L2）
  if (name.startsWith('mcp__')) {
    const meta = getMcpToolMeta(name);
    const ann = meta?.annotations || {};
    if (ann.destructiveHint === true) return 'L3';
    // P2-9：MCP 的自报注解不可作为安全依据；写/未声明工具最低 L2，只读提示也不降到 L1
    return 'L2';
  }
  if (Object.prototype.hasOwnProperty.call(TOOL_RISK, name)) return TOOL_RISK[name];
  // 外部 MCP 工具默认按中风险处理（仍需用户批准），未知内置工具保持 fail-closed（L3）
  if (name.startsWith('mcp__')) return 'L2';
  return 'L3';
}

/** 判断某个工具调用是否需要用户批准 */
export function needsApproval(toolName, { conversationId, args } = {}) {
  const policy = effectivePermissions();
  let level = classifyToolRisk(toolName, args);
  // P1-05：模块层策略接入审批：data 层强制 L0，external 层强制 L3，execution/control 保持动作风险
  try {
    const mod = findModuleByTool(toolName);
    if (mod) { const mapped = moduleApprovalFor(mod, level); if (mapped === 'L0' || mapped === 'L3' || mapped === 'L1' || mapped === 'L2') level = mapped; }
  } catch { /* ignore */ }
  // 动作级 policy gate：deny 直接拒绝；ask 强制进入确认（优先于风险矩阵的自动放行）
  let gateInfo = { gate: 'general', policy: 'allow' };
  try {
    gateInfo = evaluatePolicyGate(toolName);
  } catch { /* 门禁读取失败时按风险矩阵处理 */ }
  if (gateInfo.policy === 'deny') {
    return { needed: true, denied: true, level, gate: gateInfo.gate, reason: `策略门禁拒绝：${gateInfo.gate} 动作被禁止（permissions.json gates.${gateInfo.gate}=deny）` };
  }
  // L3 高风险始终需要逐次确认：即使 config/autoApprove 或 permissions.json 被改动也不能自动放行
  if (level === 'L3') return { needed: true, level, gate: gateInfo.gate, reason: '高风险操作（L3）始终需要确认' };
  if (gateInfo.policy === 'ask') {
    return { needed: true, level, gate: gateInfo.gate, reason: `动作门禁 ${gateInfo.gate} 要求确认` };
  }
  const mode = policy.levels[level] || 'always-ask';
  if (mode === 'auto') return { needed: false, level, reason: '自动允许（L0）' };
  if (mode === 'auto-or-ask') {
    if (sessionAllows.get(conversationId)?.has(toolName)) return { needed: false, level, reason: '本对话已允许' };
    if (policy.autoApprove) return { needed: false, level, reason: '自动批准已开启（低风险）' };
    return { needed: true, level, reason: '当前未开启自动批准' };
  }
  if (mode === 'ask') {
    if (sessionAllows.get(conversationId)?.has(toolName)) return { needed: false, level, reason: '本对话已允许' };
    // P3-2 默认 L1=ask 后，保留显式 autoApprove 对 L1 的自动放行语义（L2/L3 仍必须确认）
    if (policy.autoApprove && level === 'L1') return { needed: false, level, reason: '自动批准已开启（L1 低风险）' };
    return { needed: true, level, reason: '中风险操作需要确认' };
  }
  // always-ask：每次都必须确认，不应用会话级免问
  return { needed: true, level, reason: '高风险操作（L3）始终需要确认' };
}

/**
 * 请求用户批准；返回 Promise<{allowed:boolean, scope?:'once'|'session', reason?:string}>
 */
export function requestApproval({ conversationId, tool, args, risk, reason = '', emit, signal, timeoutMs = 10 * 60 * 1000 }) {
  return new Promise((resolve) => {
    const id = 'ap_' + crypto.randomBytes(6).toString('hex');
    const createdAt = Date.now();
    const entry = {
      createdAt,
      conversationId,
      tool,
      risk,
      reason,
      resolve: (decision) => {
        try {
          clearTimeout(entry.timer);
        } catch {
          /* ignore */
        }
        pending.delete(id);
        resolve(decision);
      },
      timer: null,
    };
    entry.timer = setTimeout(() => entry.resolve({ allowed: false, reason: '审批超时（10 分钟未响应），已跳过该操作' }), timeoutMs);
    pending.set(id, entry);
    if (signal) {
      if (signal.aborted) entry.resolve({ allowed: false, reason: '任务已取消' });
      else signal.addEventListener('abort', () => entry.resolve({ allowed: false, reason: '任务已取消' }), { once: true });
    }
    try {
      emit('approval_required', {
        id,
        conversationId,
        tool,
        args,
        risk,
        level: risk,
        reason: reason || (risk === 'L3' ? '高风险操作（L3）始终需要确认' : '该操作需要确认'),
        createdAt: Date.now(),
      });
    } catch {
      /* ignore */
    }
  });
}

/** 处理一次审批决定（供 API 调用） */
export function resolveApproval(id, { decision, scope } = {}, { conversationId } = {}) {
  const entry = pending.get(id);
  if (!entry) return { ok: false, code: 'NOT_FOUND', message: '审批请求不存在或已过期' };
  if (!conversationId || String(conversationId) !== entry.conversationId) {
    return { ok: false, code: 'FORBIDDEN', message: '审批请求与当前会话不匹配' };
  }
  const allowed = decision === 'allow' || decision === 'approve' || decision === 'yes';
  if (allowed && scope === 'session') {
    if (!sessionAllows.has(entry.conversationId)) sessionAllows.set(entry.conversationId, new Set());
    sessionAllows.get(entry.conversationId).add(entry.tool);
  }
  entry.resolve({ allowed, scope: scope || 'once', reason: allowed ? '' : '用户拒绝了该操作' });
  return { ok: true, id, allowed, tool: entry.tool };
}

export function listPendingApprovals(conversationId = '') {
  const items = [];
  for (const [id, entry] of pending) {
    if (conversationId && entry.conversationId !== conversationId) continue;
    items.push({ id, conversationId: entry.conversationId, tool: entry.tool, risk: entry.risk, reason: entry.reason || '', createdAt: entry.createdAt || 0 });
  }
  return items;
}

export function clearConversationApprovals(conversationId) {
  cleanup(conversationId);
}
