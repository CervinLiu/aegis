// 工具注册表：汇总所有智能体可调用的工具，并统一执行入口
import fileTools from './files.js';
import docTools from './docs.js';
import webTools from './web.js';
import browserTools from './browser.js';
import interactionTools from './interaction.js';
import codeTools from './code.js';
import codeProjectTools from './code-project.js';
import anchorTools from './anchor.js';
import computerTools from './computer.js';
import backgroundTools from './background.js';
import subagentTools from './subagent.js';
import mediaTools from './media.js';
import mediaAiTools from './media-ai.js';
import mediaAdvancedTools from './media-advanced.js';
import imageEditorTools from './image-editor.js';
import windowsTools from './windows.js';
import docEditTools from './doc-edit.js';
import memoryTools from './memory.js';
import todoTools from './todo.js';
import extensionTools from './extensions.js';
import codeRunTools from './code-run.js';
import gitTools from './git.js';
import docxBlockTools from './docx-blocks.js';
import pdfOpsTools from './pdf-ops.js';
import localSearchTools from './local-search.js';
import repoMapTools from './repomap.js';
import worktreeTools from './worktree.js';
import knowledgeTools from './knowledge.js';
import specTools from './spec.js';
import schedulerTools from './scheduler.js';
import takeoverTools from './takeover.js';
import codeLoopTools from './code-loop.js';
import xlsxEditTools from './xlsx-edit.js';
import diagnosticsTools from './diagnostics.js';
import agentTools from './agents.js';
import teamTaskTools from './team-tasks.js';
import workflowTools from './workflow.js';
import connectorTools from './connectors.js';
import codeHostTools from './code-hosts.js';
import playbookTools from './computer-playbooks.js';
import sessionQueryTools from './session-query.js';
import model3dTools from './model3d.js';
import groupTools from './group.js';
import sandboxTools from './sandbox.js';
import projectTools from './projects.js';
import securityTools from './security.js';
import siteTools from './sites.js';
import externalAgentTools from './external-agents.js';
import evalTools from './eval.js';
import terminalTools from './terminals.js';
import lspTools from './lsp.js';
import pptxEditTools from './pptx-edit.js';
import docxImageTools from './docx-image.js';
import verifierTools from './verifier.js';
import { isEmergencyStopped } from '../p0/computer.js';
import { isToolBlockedBySafeMode } from '../safe-mode.js';
import { runWithAbortSignal } from '../p0/process.js';
import { runWithProjectRoot } from '../util.js';
import { moduleBlockingTool } from '../p0/modules.js';

/** 工具组：懒加载模式下，模型先用 request_tools 加载一组再调用 */
export const TOOL_GROUPS = [
  { name: 'docs', label: '文档生成', description: '生成 Word/Excel/PPT/PDF/HTML、格式转换、文档信息、OCR', patterns: [/^create_(docx|xlsx|pptx|pdf|html)$/, /^convert_document$/, /^get_document_info$/, /^ocr_file$/, /^pdf_ops$/, /^xlsx_add_chart$/] },
  { name: 'docedit', label: '文档编辑', description: 'Word/Excel/PPT/文本 查找替换、批量替换、计数、Word 结构化块编辑', patterns: [/^doc_(find_replace|batch_replace|count)$/, /^docx_/, /^xlsx_edit$/, /^pptx_/] },
  { name: 'browser', label: '网页自动化', description: '内置浏览器打开/快照/点击/填写/按键/下载/上传/多标签等', patterns: [/^browser_/] },
  { name: 'desktop', label: '桌面/Computer Use', description: '窗口枚举与聚焦、截图、UIA 控件树、屏幕 OCR/理解、鼠标键盘输入', patterns: [/^computer_/, /^window_/, /^windows_/, /^screen_/] },
  { name: 'media', label: '媒体处理', description: '音视频/图片探测、剪辑、变速、转码、字幕、图片编辑、AI 理解与生成', patterns: [/^media_/, /^image_/] },
  { name: 'code', label: '代码工程', description: '代码写入/检查/运行、Git、项目搜索替换、项目检查与统计', patterns: [/^code_/, /^git_/, /^repo_map$/, /^worktree_/] },
  { name: 'subagent', label: '子代理', description: '并行子智能体', patterns: [/^subagent_/] },
  { name: 'background', label: '后台任务', description: '后台运行命令与查看状态', patterns: [/^background_/] },
  { name: 'scheduler', label: '调度框架', description: '定时/cron/事件/工作流调度、运行历史和受信扩展注册', patterns: [/^schedule_/, /^scheduler_/] },
  { name: 'verifier', label: '独立验证', description: '声明后置断言、运行独立验证（passed/failed/needs_review）', patterns: [/^verifier_/] },
  { name: 'takeover', label: '人工接管', description: '查看/释放人工接管（浏览器/桌面）', patterns: [/^takeover_/] },
  { name: 'diagnostics', label: '诊断/审计', description: '诊断摘要、本地扩展静态审计与沙箱状态', patterns: [/^diagnostics$/, /^extension_audit$/, /^sandbox_status$/] },
  { name: 'terminal', label: '持久终端', description: '长期 shell 会话（打开/发送/读取/列表/关闭/信号）', patterns: [/^terminal_/] },
  { name: 'lsp', label: 'LSP 语言服务', description: '诊断/悬停/定义/引用/符号/补全', patterns: [/^lsp$/] },
  { name: 'agents', label: '持久子代理', description: '可继续对话的后台子代理与 agent 控制', patterns: [/^(subagent_spawn|list_agents|send_message|wait_agent|interrupt_agent|agent_interactions|agent_respond|external_agent_list|external_agent_run)$/] },
  { name: 'teams', label: 'Agent Teams 任务板', description: '共享团队任务板与自动派发', patterns: [/^team_task_/, /^team_dispatch$/] },
  { name: 'workflow', label: '工作流/Ralph', description: 'JS 编排子代理与 Ralph 循环', patterns: [/^(workflow|ralph)$/] },
  { name: 'connectors', label: '连接器/通知', description: 'Webhook/Slack/飞书/企微/钉钉/Telegram/SMTP 发送', patterns: [/^connector_/] },
  { name: 'projects', label: '项目/团队上下文', description: '项目共享指令/范围/连接器/成员', patterns: [/^project_/] },
  { name: 'security', label: '安全/审查/CI', description: '静态安全扫描、AI 代码审查、CI 工作流生成', patterns: [/^security_scan$/, /^code_review_ai$/, /^ci_generate$/] },
  { name: 'sites', label: '本地站点发布', description: '发布/列出/删除本机静态站点', patterns: [/^site_/] },
  { name: 'eval', label: 'Agent 评测', description: '评测套件运行与独立断言判分', patterns: [/^eval_/] },
  { name: 'memory', label: '记忆整理/会话检索', description: '记忆去重/合并/删除/做梦、跨会话检索与轨迹', patterns: [/^(memory_(dream|dedupe|merge|delete)|session_search|session_trace|context_search)$/] },
  { name: 'model3d', label: '3D 产物', description: 'GLB/GLTF/OBJ/STL/opaque 产物保存与列表', patterns: [/^(model_3d_save|model_3d_generate|artifact_3d_list)$/] },
  { name: 'group', label: 'AgentGroup 群协作', description: '群信息/群线程/成员发言', patterns: [/^group_(info|messages|send_message)$/] },
  { name: 'codehosts', label: '代码托管', description: 'GitHub PR/评论/checks 与 GitLab MR', patterns: [/^(github_|gitlab_)/] },
  { name: 'knowledge', label: '知识库', description: '本地知识库读写与列表', patterns: [/^knowledge_/] },
  { name: 'spec', label: '规格/任务', description: '规格与任务清单', patterns: [/^spec_/] },
];

const CORE_TOOL_NAMES = new Set([
  'list_files', 'read_file', 'write_text_file', 'edit_file_text', 'delete_file', 'make_dir',
  'ask_user', 'todo_read', 'todo_write', 'memory_search', 'memory_list', 'memory_write',
  'web_fetch', 'web_search', 'request_tools', 'list_skills', 'load_skill', 'local_search', 'knowledge_search', 'spec_tasks', 'goal_update',
]);

function groupOfTool(toolName) {
  const name = String(toolName || '');
  if (CORE_TOOL_NAMES.has(name)) return 'core';
  for (const g of TOOL_GROUPS) {
    if (g.patterns.some((re) => re.test(name))) return g.name;
  }
  return 'core';
}

const requestTools = {
  name: 'request_tools',
  description: '按需加载一组工具（工具懒加载模式下使用）。先用本工具加载需要的工具组，下一轮就能调用该组工具。',
  parameters: {
    type: 'object',
    properties: {
      group: { type: 'string', enum: TOOL_GROUPS.map((g) => g.name), description: '工具组名' },
    },
    required: ['group'],
  },
  async execute(args = {}) {
    const group = TOOL_GROUPS.find((g) => g.name === String(args.group || ''));
    if (!group) {
      return { ok: false, result: `未知工具组：${args.group || ''}。可用：${TOOL_GROUPS.map((g) => g.name).join('/')}` };
    }
    const names = ALL_TOOLS.filter((t) => group.patterns.some((re) => re.test(t.name))).map((t) => t.name);
    const lines = ALL_TOOLS.filter((t) => names.includes(t.name)).map((t) => `- ${t.name}：${String(t.description || '').split('。')[0]}`).join('\n');
    return { ok: true, result: `已加载工具组「${group.label}」（${names.length} 个工具）：\n${lines}`, activatedGroups: [group.name] };
  },
};

export const ALL_TOOLS = [...fileTools, ...docTools, ...webTools, ...browserTools, ...interactionTools, ...codeTools, ...codeProjectTools, ...anchorTools, ...computerTools, ...backgroundTools, ...subagentTools, ...mediaTools, ...mediaAiTools, ...mediaAdvancedTools, ...imageEditorTools, ...windowsTools, ...docEditTools, ...memoryTools, ...todoTools, ...extensionTools, ...codeRunTools, ...gitTools, ...docxBlockTools, ...pdfOpsTools, ...localSearchTools, ...repoMapTools, ...worktreeTools, ...knowledgeTools, ...specTools, ...schedulerTools, ...verifierTools, ...takeoverTools, ...codeLoopTools, ...xlsxEditTools, ...diagnosticsTools, ...pptxEditTools, ...docxImageTools, ...terminalTools, ...lspTools, ...agentTools, ...teamTaskTools, ...workflowTools, ...connectorTools, ...codeHostTools, ...playbookTools, ...sessionQueryTools, ...model3dTools, ...groupTools, ...sandboxTools, ...projectTools, ...securityTools, ...siteTools, ...externalAgentTools, ...evalTools, requestTools];
const TOOL_MAP = new Map(ALL_TOOLS.map((tool) => [tool.name, tool]));
/** 动态工具（MCP 等外部注册） */
const dynamicTools = new Map();

export function setDynamicTools(tools = []) {
  dynamicTools.clear();
  for (const t of tools) {
    if (t && t.name) dynamicTools.set(t.name, t);
  }
}

export function getDynamicToolNames() {
  return [...dynamicTools.keys()];
}

export function getToolGroups() {
  return TOOL_GROUPS.map((g) => ({ name: g.name, label: g.label, description: g.description, count: ALL_TOOLS.filter((t) => g.patterns.some((re) => re.test(t.name))).length }));
}

/** 急停生效范围：所有浏览器、窗口、屏幕、桌面自动化与后台执行工具 */
const STOP_GUARDED_RE = /^(browser_|window_|windows_|screen_|computer_|terminal_)|^(background_run|code_run|code_shell|run_code|workflow|ralph|subagent_spawn|external_agent_run|team_dispatch|eval_run)$/;

/** 生成 OpenAI 协议的 tools 参数；lazy=true 时只包含核心工具 + 已加载组 + request_tools */
export function getToolSchemas({ lazy = false, groups = [] } = {}) {
  const active = new Set(Array.isArray(groups) ? groups : []);
  const selected = lazy
    ? ALL_TOOLS.filter((tool) => {
        if (tool.name === 'request_tools' || CORE_TOOL_NAMES.has(tool.name)) return true;
        const g = groupOfTool(tool.name);
        return active.has(g);
      })
    : ALL_TOOLS;
  const allSelected = [...selected, ...dynamicTools.values()];
  return allSelected.map((tool) => ({
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters || { type: 'object', properties: {} },
    },
  }));
}

export function getToolNames() {
  return [...ALL_TOOLS.map((tool) => tool.name), ...dynamicTools.keys()];
}

/** 执行工具，统一返回 { ok, result, files }，异常转为可读错误 */
/** 并发安全（只读/无共享副作用）工具：同一轮里可并行执行 */
const PARALLEL_SAFE_TOOLS = new Set([
  'list_files',
  'read_file',
  'get_document_info',
  'media_probe',
  'doc_count',
  'web_fetch',
  'web_search',
  'code_project_tree',
  'code_project_stats',
  'background_status',
  'windows_list',
  'window_find',
  'memory_search',
  'memory_list',
  'todo_read',
  'glob_files',
]);

/** 只读工具集合：只读子代理（explore/review/research/plan）只能调用这些工具 */
const READ_ONLY_EXTRA = new Set([
  'docx_blocks',
  'code_project_check',
  'git_status',
  'git_diff',
  'git_log',
  'worktree_list',
  'ask_user',
  'list_skills',
  'load_skill',
  'local_search',
  'knowledge_search',
  'spec_tasks',
  'todo_read',
  'memory_search',
  'memory_list',
  'goal_update',
  'schedule_list',
  'schedule_runs',
  'scheduler_status',
  'scheduler_job_types',
  'verifier_status',
  'takeover_status',
  'terminal_list',
  'terminal_read',
  'lsp',
  'list_agents',
  'wait_agent',
  'agent_interactions',
  'team_task_list',
  'team_task_get',
  'connector_list',
  'github_pr_list',
  'github_pr_view',
  'github_checks',
  'gitlab_mr_list',
  'session_search',
  'session_trace',
  'context_search',
  'session_trace',
  'memory_dream',
  'sandbox_status',
  'project_list',
  'security_scan',
  'site_list',
  'external_agent_list',
  'computer_playbook_list',
  'memory_dedupe',
]);

export function isReadOnlyTool(name) {
  const n = String(name || '');
  return PARALLEL_SAFE_TOOLS.has(n) || READ_ONLY_EXTRA.has(n);
}

export function isParallelSafeTool(name) {
  return PARALLEL_SAFE_TOOLS.has(String(name || ''));
}

export async function executeTool(name, args = {}, context = {}) {
  if (context.signal?.aborted) return { ok: false, result: '任务已取消' };
  if (isToolBlockedBySafeMode(name)) {
    return { ok: false, result: `安全模式已禁用工具：${name}（设置 AEGIS_SAFE_MODE=0 可显式开启不安全模式；不建议）` };
  }
  const blockedModule = moduleBlockingTool(name);
  if (blockedModule) return { ok: false, result: `模块「${blockedModule.name}」已禁用（${blockedModule.id}）；请在设置/API 启用后再调用 ${name}` };
  const tool = TOOL_MAP.get(name) || dynamicTools.get(name);
  if (!tool) {
    return { ok: false, result: `未知工具：${name}` };
  }
  if (STOP_GUARDED_RE.test(name) && isEmergencyStopped()) {
    return { ok: false, result: '已触发急停，所有自动化操作被阻止（请先在界面中解除急停）' };
  }
  // 动作级门禁（P0）：deny 在执行器层直接阻止（不依赖 UI/审批）
  try {
    const { evaluatePolicyGate } = await import('../p0/policy-gates.js');
    const g = evaluatePolicyGate(name);
    if (g.policy === 'deny') {
      return { ok: false, result: `策略门禁拒绝：${g.gate} 动作被禁止（permissions.json gates.${g.gate}=deny）` };
    }
  } catch { /* ignore */ }
  if (context.readOnly && !isReadOnlyTool(name)) {
    return { ok: false, result: `当前为只读角色，不允许调用工具：${name}（只允许读取/搜索/规划类工具）` };
  }
  try {
    const projectRoot = String(context.conversation?.projectRoot || (context.conversation?.id ? `sessions/${context.conversation.id}` : ''));
    const invoke = () => runWithAbortSignal(context.signal, () => tool.execute(args || {}, context));
    const outcome = await (projectRoot ? runWithProjectRoot(projectRoot, invoke) : invoke());
    if (!outcome || typeof outcome !== 'object') {
      return { ok: true, result: String(outcome ?? '') };
    }
    const { ok: outcomeOk, result: outcomeResult, files: outcomeFiles, ...extra } = outcome;
    return {
      ok: outcomeOk !== false,
      result: String(outcomeResult ?? ''),
      files: Array.isArray(outcomeFiles) ? outcomeFiles : [],
      ...extra,
    };
  } catch (err) {
    return {
      ok: false,
      result: `工具 ${name} 执行失败：${err?.message || '未知错误'}`,
    };
  }
}
