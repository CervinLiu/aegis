// 文档智能体 · 本地服务入口
// 启动方式：node server/index.js [--open]  （--open 表示启动后自动打开浏览器）
import crypto from 'node:crypto';
import { exec } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import express from 'express';
import multer from 'multer';

import {
  ensureDataDirs,
  getPublicConfig,
  loadConfig,
  pickPort,
  saveConfig,
  setPassword,
  verifyPassword,
  writeRuntime,
} from './config.js';
import { clearCookieHeader, cookieHeader, isUnlocked, login, logout } from './auth.js';
import { getProvider, listProviders } from './providers.js';
import { testConnection } from './llm.js';
import * as store from './store.js';
import { maybeAutoCompress, runAgentTurn } from './agent.js';
import {
  DATA_DIR,
  HttpError,
  PUBLIC_DIR,
  ROOT,
  UPLOADS_DIR,
  WORKSPACE_DIR,
  fileInfo,
  formatBytes,
  listFilesRecursive,
  mimeOf,
  resolveDataPath,
  sanitizeFilename,
  toRelPath,
} from './util.js';
import { docxLossyFeatures, previewFile, saveEditedFile } from './doc-preview.js';
import { closeBrowserSession, getBrowserStatus, openEmbeddedBrowser, navigateBrowserPage } from './tools/browser.js';
import {
  ensureWorkspace,
  getWorkspaceRoot,
  migrateLegacyData,
  workspaceSummary,
} from './p0/workspace.js';
import { indexFileContents, reindexConversations, searchFileContents, searchFiles, searchMessages } from './p0/search.js';
import { appendGlobalFact, deleteGlobalFact, exportGlobalFacts, findDuplicateGlobalFacts, importGlobalFacts, mergeGlobalFacts, readGlobalFacts, readSummary, readTrajectory, recordEvent, writeSummary } from './p0/trajectory.js';
import { completeText } from './llm.js';
import { classifyTask, generateAnchorPlan, readAnchorPlan, saveAnchorPlan } from './p0/task-planner.js';
import { effectivePermissions, listPendingApprovals, resolveApproval, writePermissionsFile } from './p0/approvals.js';
import { listQuestions, resolveQuestion } from './p0/askuser.js';
import { checkCode } from './p0/code.js';
import { changeSpeed as mediaSpeed, fadeVideo as mediaFade, generateAndBurnSubtitles as mediaSubtitles, imagesToVideo as mediaImagesToVideo, reverseVideo as mediaReverse, rotateFlipVideo as mediaRotateFlip } from './p0/video-advanced.js';
import {
  describeImage as mediaDescribeImage,
  describeVideo as mediaDescribeVideo,
  generateImage as mediaGenImage,
  generateVideo as mediaGenVideo,
  synthesizeSpeech as mediaGenSpeech,
  transcribeAudio as mediaTranscribe,
} from './p0/media-ai.js';
import {
  concatVideos as mediaConcat,
  convertVideo as mediaConvert,
  editAudio as mediaAudioEdit,
  editImage as mediaImageEdit,
  extractAudio as mediaExtractAudio,
  extractFrames as mediaFrames,
  probeImage as mediaProbeImage,
  probeMedia as mediaProbe,
  trimVideo as mediaTrim,
} from './p0/media.js';
import { selfCheckConversation } from './p0/selfcheck.js';
import { checkpointSummary, listPendingCheckpoints, readCheckpoint } from './p0/checkpoint.js';
import { getMcpStatus, mcpConfigPath, normalizeImportConfig, readMcpServers, refreshMcpTools, shutdownMcp, testMcpServer, writeMcpServers } from './p0/mcp.js';
import { extensionsOverview, resolveCommand } from './p0/extensions.js';
import { getTrustStatus, setTrust } from './p0/trust.js';
import { buildRefsContext } from './p0/refs.js';
import { auditEnvironment, formatAuditText } from './p0/env-audit.js';
import { normalizeChecks, runVerifier, criteriaToChecks } from './p0/verifier.js';
import { status as takeoverStatus, acquireTakeover, releaseTakeover, snapshotTakeover } from './p0/takeover.js';
import { readGatePolicies, writeGatePolicies, GATE_NAMES, DEFAULT_GATE_POLICIES } from './p0/policy-gates.js';
import { getWebhook, listWebhooks, removeWebhook, signWebhook, upsertWebhook, verifyWebhookSignature } from './p0/webhooks.js';
import { collectDiagnostics, formatDiagnosticsText } from './p0/diagnostics.js';
import { listConnectors, removeConnector, sendConnector, upsertConnector, connectorTypes } from './p0/connectors.js';
import { listCodeHosts, removeCodeHost, setCodeHost } from './p0/code-hosts.js';
import { createPairing, pendingPairings, redeemPairing, lanAddresses } from './p0/remote-access.js';
import { listAgents, spawnAgent, sendAgentMessage, waitAgent, interruptAgent, listAgentInteractions, respondAgentInteraction } from './p0/agents.js';
import { createTeamTask, getTeamTask, listTeamTasks, updateTeamTask } from './p0/team-tasks.js';
import { listExternalAgents } from './p0/external-agents.js';
import { handleMcpHttp } from './p0/mcp-http.js';
import { runEvalSuite } from './p0/eval.js';
import { summarizeUsage, updateUsageConfig } from './p0/usage.js';
import { listTasks as listDurableTasks, getTask as getDurableTask, finishTask as finishDurableTask, recoverInterruptedTasks, taskSummary as durableTaskSummary, createTask as createDurableTask, retryTask as retryDurableTask } from './p0/durable-tasks.js';
import { createShare, getShare, listShares, removeShare } from './p0/shares.js';
import { approveCandidate, dreamMemory, listCandidates, rejectCandidate } from './p0/memory-candidates.js';
import { searchSessions, traceSession } from './p0/session-query.js';
import { createAccessToken, listAccessTokens, revokeAccessToken } from './p0/access.js';
import { auditLogPath } from './p0/audit-log.js';
import { sandboxStatus } from './p0/sandbox.js';
import { securityScan } from './p0/security-scan.js';
import { listSites, publishSite, removeSite, sitesDir } from './p0/sites.js';
import { getModelCapabilities, capabilityRegistry, routeFor } from './kernel/model-capabilities.js';
import { listArtifacts3d, getArtifact3d, buildArtifact3dPreviewHtml } from './kernel/artifacts3d.js';
import { acquireSingleton } from './p0/singleton.js';
import { recoverStateTransactions } from './p0/state-tx.js';
import { multiInstanceEnabled, acquireRole } from './p0/cluster.js';
import { autoResumePending } from './p0/auto-resume.js';
import { canAccessProject, createProject, getProject, listProjects, removeProject, setConversationProject, updateProject } from './p0/projects.js';
import { listGroups, getGroup, createGroup, addGroupMember, postGroupMessage, listGroupMessages, createGroupTask, updateGroupTask, reviewGroup, dispatchGroupTasks, runGroupChat, adjudicateGroup } from './p0/groups.js';
import { applyHeartbeat, heartbeatStatus } from './p0/heartbeat.js';
import { channelStatus, startChannels, stopChannels } from './p0/channels.js';
import { runExtensionAudit } from './p0/extension-audit.js';
import { runModelContract, contractSummary } from './p0/model-contract.js';
import { forkConversation, listSnapshots, rewindConversation } from './p0/branches.js';
import { runCodeFileSafe } from './p0/code-run.js';
import { addSchedule, initScheduler, listSchedules, removeSchedule, schedulerKernel, stopAllSchedules } from './p0/scheduler/index.js';
import { getForeground, input, screenshot, setEmergencyStop } from './p0/computer.js';
import { attachBrowserWebSocket, closeBrowserBridge } from './browser-bridge.js';
import { closePdfBrowser, findBrowserExecutable } from './edge.js';
import { apiAuth, getAuthToken, hostGuard, originGuard, pageCookie, sessionCookie, requireCapability, requireRootOrLocal, denyInSafeMode, isRemoteAccessEnabled, clearSessionCookie } from './security.js';
import { listModules, getModule, setModuleEnabled, moduleHealth } from './p0/modules.js';
import { readTrajectoryPage, verifyTrajectoryChain } from './p0/trajectory.js';
import { createLockdownChallenge, performLockdown, performL4Action, L4_ACTIONS } from './p0/lockdown.js';
import { contractStatus } from './kernel/index.js';
import { listTargets } from './kernel/execution-target.js';
import { listConnectors as listHubConnectors, installConnector, enableConnector, disableConnector, uninstallConnector, healthConnector, invokeConnector } from './kernel/connector-hub.js';
import { startOAuth, completeOAuth, refreshOAuth, oauthStatus, OAUTH_PROVIDERS } from './kernel/connector-oauth.js';
import { createBackup, restoreBackup } from './p0/backup.js';
import { isMaintenance, setMaintenance, clearMaintenance } from './p0/maintenance.js';
import { isSafeMode } from './safe-mode.js';

const __filename = fileURLToPath(import.meta.url);
const VERSION = '1.0.0-rc.31';
const APP_NAME = 'aegis';

/** 品牌 / 关于页 / 版本日志（前端也可本地兜底） */
// 同一对话同一时间只允许一个执行流（插话排队的并发保护基础）
const busyConversations = new Set();
const activeTurnControllers = new Map(); // conversationId -> AbortController（当前执行中的轮次，支持取消）
const conversationQueues = new Map(); // conversationId -> [{id,message,attachments,createdAt}]
const queuedTurnEvents = new Map(); // conversationId -> [{seq,event,data}] 供前端轮询审批/提问
let queuedEventSeq = 0;
function pushQueuedEvent(conversationId, event, data) {
  if (event !== 'approval_required' && event !== 'ask_user' && event !== 'error') return;
  const list = queuedTurnEvents.get(conversationId) || [];
  list.push({ seq: ++queuedEventSeq, event, data });
  if (list.length > 50) list.splice(0, list.length - 50);
  queuedTurnEvents.set(conversationId, list);
}
function sanitizeChatAttachments(attachments) {
  const safe = [];
  for (const attachment of Array.isArray(attachments) ? attachments : []) {
    if (!attachment?.path) continue;
    try {
      const abs = resolveDataPath(String(attachment.path), { mustExist: true });
      const rel = toRelPath(abs);
      if (!rel.startsWith('uploads/') && !rel.startsWith('workspace/')) continue;
      safe.push({ path: rel, name: attachment.name || path.basename(abs) });
    } catch { /* 忽略无效附件 */ }
  }
  return safe;
}
function scheduleQueuedEventsCleanup(conversationId) {
  setTimeout(() => {
    if (!busyConversations.has(conversationId) && !(conversationQueues.get(conversationId) || []).length) {
      queuedTurnEvents.delete(conversationId);
    }
  }, 600000).unref?.();
}

/** 释放当前会话的执行锁；若队列还有消息则原子地立刻启动下一条（无空窗期） */
function releaseOrContinue(conversationId) {
  const queued = conversationQueues.get(conversationId) || [];
  if (queued.length) {
    // 保持 busy=true，直接继续，避免新请求在 300ms 空窗期内并发进入
    processQueuedTurn(conversationId).catch((err) => {
      console.error('[queue] 排队任务启动失败：', err?.message || err);
      busyConversations.delete(conversationId);
      scheduleQueuedEventsCleanup(conversationId);
    });
    return;
  }
  busyConversations.delete(conversationId);
  scheduleQueuedEventsCleanup(conversationId);
}

async function processQueuedTurn(conversationId) {
  const list = conversationQueues.get(conversationId) || [];
  const next = list.shift();
  if (!list.length) conversationQueues.delete(conversationId);
  if (!next) {
    busyConversations.delete(conversationId);
    scheduleQueuedEventsCleanup(conversationId);
    return;
  }
  busyConversations.add(conversationId);
  const controller = new AbortController();
  activeTurnControllers.set(conversationId, controller);
  try {
    const conv = await store.getConversation(conversationId);
    if (controller.signal.aborted) throw new Error('已取消');
    await runAgentTurn({
      conversation: conv,
      content: next.message,
      attachments: next.attachments || [],
      emit: (event, data) => pushQueuedEvent(conversationId, event, data),
      signal: controller.signal,
    });
  } catch (err) {
    console.error('[queue] 排队消息执行失败：', err?.message || err);
    pushQueuedEvent(conversationId, 'error', { message: '排队任务执行失败：' + (err?.message || String(err)) });
  } finally {
    if (activeTurnControllers.get(conversationId) === controller) activeTurnControllers.delete(conversationId);
    releaseOrContinue(conversationId);
  }
}

const APP_META = {
  name: 'aegis',
  nameZh: 'aegis',
  tagline: 'Autonomous Work Agent · by FromAlpha',
  formerName: 'Work Harness',
  rebrandedAt: '2026-12-23',
  versionDate: '2026-12-27',
  license: 'MIT — © 2026 FromAlpha',
  versionScheme: '1.0.0-preview.N for preview releases; 1.0.0 only after production acceptance',
  studio: 'FromAlpha',
  copyright: '© 2026 FromAlpha (MIT license; see LICENSE)',
  author: { zh: '刘彦辰', en: 'Cervin Liu' },
  released: '2026-12-09',
  version: VERSION,
  credits: [
    '部分代码由 DeepSeek Harness 0.2.2-rc.5 by DeepSeek-V4.1-Flash 1017 Max 编写，更多请联系开发者',
  ],
  changelog: [
    {
      version: VERSION,
      date: '2027-01-01',
      itemsZh: [
        'v1.0.0-rc.31：embedding 字段中英文 i18n；生成 STATE-WRITE-INVENTORY 状态写入点清单（scripts/audit-state-writes.mjs）',
      ],
      itemsEn: [
        'v1.0.0-rc.31: embedding field zh/en i18n; generated STATE-WRITE-INVENTORY from audit-state-writes script',
      ],
    },
    {
      version: '1.0.0-rc.30',
      date: '2027-01-01',
      itemsZh: [
        'v1.0.0-rc.30：备份恢复维护模式；状态写入点清单脚本（audit:state-writes）与测试；CLI 恢复设维护标记',
      ],
      itemsEn: [
        'v1.0.0-rc.30: backup restore maintenance mode; state write inventory script (audit:state-writes) and test; CLI restore marks maintenance',
      ],
    },
    {
      version: '1.0.0-rc.29',
      date: '2027-01-01',
      itemsZh: [
        'v1.0.0-rc.29：会话保存（消息/LLM sidecar/meta/快照）接入状态事务 WAL；connectors/backup 静态页面 i18n；auth-token 竞态修复与更新根剥离保留',
      ],
      itemsEn: [
        'v1.0.0-rc.29: conversation save (messages/LLM sidecar/meta/snapshot) wired into state transaction WAL; connectors/backup static i18n; auth-token race fix and update root strip retained',
      ],
    },
    {
      version: '1.0.0-rc.28',
      date: '2027-01-01',
      itemsZh: [
        'v1.0.0-rc.28：更新包剥离单一根目录+跨进程 update 锁；跨主机租约 30s 心跳 TTL；connectors/backup 页面 label 与 axe',
      ],
      itemsEn: [
        'v1.0.0-rc.28: update package single-root stripping + cross-process update lock; cross-host lease 30s heartbeat TTL; connectors/backup labels and axe',
      ],
    },
    {
      version: '1.0.0-rc.27',
      date: '2027-01-01',
      itemsZh: [
        'v1.0.0-rc.27：文件级多资源状态事务 WAL（快照/失败回滚/启动恢复），会话删除接入；跨进程锁串行化',
      ],
      itemsEn: [
        'v1.0.0-rc.27: file-level multi-resource state transaction WAL (snapshots/rollback/startup recovery), wired into conversation delete; cross-process lock serialization',
      ],
    },
    {
      version: '1.0.0-rc.26',
      date: '2027-01-01',
      itemsZh: [
        'v1.0.0-rc.26：备份恢复 UI 页面（创建/列表/恢复）；OAuth redirect 跳转测试；更新篡改拒绝、远程 admin 恢复拒绝测试',
      ],
      itemsEn: [
        'v1.0.0-rc.26: backup/restore UI page (create/list/restore); OAuth redirect test; update tamper rejection and remote-admin restore rejection tests',
      ],
    },
    {
      version: '1.0.0-rc.25',
      date: '2027-01-01',
      itemsZh: [
        'v1.0.0-rc.25：embedding provider 配置 UI；设置 password/about tabs axe 修复（滚动区可聚焦/对比度）；状态锁审计矩阵与测试',
      ],
      itemsEn: [
        'v1.0.0-rc.25: embedding provider settings UI; settings password/about axe fixes (scrollable focus/contrast); state-lock audit matrix/test',
      ],
    },
    {
      version: '1.0.0-rc.24',
      date: '2027-01-01',
      itemsZh: [
        'v1.0.0-rc.24：更新包实际 apply/rollback CLI；备份 API（创建/列表/恢复）；OAuth 浏览器连接器页面与回调跳转；sphere/cylinder 3D',
      ],
      itemsEn: [
        'v1.0.0-rc.24: update apply/rollback CLI; backup API (create/list/restore); OAuth browser connector page and callback redirect; sphere/cylinder 3D',
      ],
    },
    {
      version: '1.0.0-rc.23',
      date: '2027-01-01',
      itemsZh: [
        'v1.0.0-rc.23：无主多实例角色租约（autoresume/scheduler/channels 独立抢占+3s 故障接管，无固定 leader）；backup/restore/verify-update CLI；embedding provider（rc.22）',
      ],
      itemsEn: [
        'v1.0.0-rc.23: leaderless multi-instance role leases (autoresume/scheduler/channels independently claimed with 3s failover, no fixed leader); backup/restore/verify-update CLI; embedding provider (rc.22)',
      ],
    },
    {
      version: '1.0.0-rc.22',
      date: '2027-01-01',
      itemsZh: [
        'v1.0.0-rc.22：可选外部 OpenAI-compatible embedding provider（mode=provider，未配置回退错误/本地 PPMI+Skip-gram）；配置脱敏展示',
      ],
      itemsEn: [
        'v1.0.0-rc.22: optional external OpenAI-compatible embedding provider (mode=provider; unconfigured error/local fallback); masked config display',
      ],
    },
    {
      version: '1.0.0-rc.21',
      date: '2027-01-01',
      itemsZh: [
        'v1.0.0-rc.21：移动端 375/320 窄屏 axe+无横向溢出；convList navigation 语义；preview/download 会话作用域测试',
      ],
      itemsEn: [
        'v1.0.0-rc.21: mobile 375/320 axe + no horizontal overflow; convList navigation semantics; preview/download scoped tests',
      ],
    },
    {
      version: '1.0.0-rc.20',
      date: '2027-01-01',
      itemsZh: [
        'v1.0.0-rc.20：群消息写入跨实例锁；双实例并发 20 条消息不丢不坏测试',
      ],
      itemsEn: [
        'v1.0.0-rc.20: cross-instance locking for group message append; two-instance concurrent 20-message test',
      ],
    },
    {
      version: '1.0.0-rc.19',
      date: '2027-01-01',
      itemsZh: [
        'v1.0.0-rc.19：多实例 leader 故障接管（worker 晋升 + 启动 scheduler/auto-resume/channels）及测试',
      ],
      itemsEn: [
        'v1.0.0-rc.19: multi-instance leader failover (worker promotion + scheduler/auto-resume/channels) and test',
      ],
    },
    {
      version: '1.0.0-rc.18',
      date: '2027-01-01',
      itemsZh: [
        'v1.0.0-rc.18：英文 groups/ask axe 0；OAuth state/路径/坏备份 fuzz；word2vec 混合 PPMI 语义命中；修复语言按钮覆盖',
      ],
      itemsEn: [
        'v1.0.0-rc.18: English groups/ask axe 0; OAuth state/path/bad-backup fuzz; word2vec hybrid PPMI semantic hit; language button override fix',
      ],
    },
    {
      version: '1.0.0-rc.17',
      date: '2027-01-01',
      itemsZh: [
        'v1.0.0-rc.17：a11y skip link/landmark/aria-expanded；OAuth state 重放拒绝测试；anchor 写入异步锁；人工 a11y 核对清单',
      ],
      itemsEn: [
        'v1.0.0-rc.17: a11y skip link/landmark/aria-expanded; OAuth state replay rejection test; anchor write async lock; manual a11y checklist',
      ],
    },
    {
      version: '1.0.0-rc.16',
      date: '2027-01-01',
      itemsZh: [
        'v1.0.0-rc.16：groups/ask 动态文案完整 i18n；双实例 server 集成测试（多实例 leader 锁）；自审清单更新',
      ],
      itemsEn: [
        'v1.0.0-rc.16: full dynamic i18n for groups/ask; two-instance server integration test (multi-instance leader lock); self-audit update',
      ],
    },
    {
      version: '1.0.0-rc.15',
      date: '2027-01-01',
      itemsZh: [
        'v1.0.0-rc.15：OAuth provider 特化（Notion Basic+JSON、Feishu JSON 嵌套 data、refresh 适配）；非外部缺口自审清单',
      ],
      itemsEn: [
        'v1.0.0-rc.15: OAuth provider adapters (Notion Basic+JSON, Feishu nested data, refresh); non-external gap self-audit',
      ],
    },
    {
      version: '1.0.0-rc.14',
      date: '2026-12-31',
      itemsZh: [
        'v1.0.0-rc.14：上下文快照分享（脱敏/目标/事件）；Skip-gram+负采样 word2vec；OAuth provider 预设；AgentGroup 多轮群聊/裁决；多实例 leader 选举；本地更新验签链；程序化 3D 金字塔；备份恢复；groups/ask 响应式+中英文切换',
      ],
      itemsEn: [
        'v1.0.0-rc.14: context snapshot shares (redaction/goal/events); skip-gram+negative-sampling word2vec; OAuth provider presets; AgentGroup multi-round chat/adjudication; multi-instance leader election; local update signature verification; procedural pyramid 3D; backup/restore; responsive bilingual groups/ask pages',
      ],
    },
    {
      version: '1.0.0-rc.13',
      date: '2026-12-31',
      itemsZh: [
        'v1.0.0-rc.13：通用 OAuth2 连接器（state/PKCE/callback/token/refresh/授权 GET，本地 mock OAuth 测试）；AgentGroup 冲突自动裁决（规则/多数决/升级人工+持久化）；durable task/产物与 takeover 状态锁；模态焦点陷阱/焦点恢复/aria-live',
      ],
      itemsEn: [
        'v1.0.0-rc.13: generic OAuth2 connector (state/PKCE/callback/token/refresh/authorized GET, local mock OAuth); AgentGroup conflict adjudication (rules/majority/escalation+persistence); durable task/artifact and takeover locks; modal focus trap/restore/aria-live',
      ],
    },
    {
      version: '1.0.0-rc.12',
      date: '2026-12-31',
      itemsZh: [
        'v1.0.0-rc.12：本地学习型 PPMI 共现 embedding（semantic/embedding 模式）；context_search 支持 200000 事件；AgentGroup 多成员多轮群聊/mention；MCP state 持久化+文件锁；axe 覆盖设置/任务抽屉；键盘焦点测试；API 路由/权限清单审计',
      ],
      itemsEn: [
        'v1.0.0-rc.12: local learned PPMI co-occurrence embeddings (semantic/embedding modes); context_search up to 200000 events; AgentGroup multi-member multi-round chat/mentions; persisted locked MCP state; axe settings/task drawer; keyboard focus tests; API route/permission audit',
      ],
    },
    {
      version: '1.0.0-rc.11',
      date: '2026-12-31',
      itemsZh: [
        'v1.0.0-rc.11：独立 root 应急身份层（root 令牌拥有全部能力+L4，但 adminOnly 管理路径仍只认 admin）；L4 只允许本机管理会话或 root；测试 120',
      ],
      itemsEn: [
        'v1.0.0-rc.11: independent root emergency identity (root token has all capabilities + L4, adminOnly management paths still admin-only); L4 only local admin or root; tests/120',
      ],
    },
    {
      version: '1.0.0-rc.10',
      date: '2026-12-31',
      itemsZh: [
        'v1.0.0-rc.10：真实本地 HTTP Webhook ExternalConnector（token/SSRF/审计）；L4 release signing rotate/sign；AgentGroup 并行派发；axe WCAG 扩展到 ask/groups/英文首页；L4 共 11 动作',
      ],
      itemsEn: [
        'v1.0.0-rc.10: real local HTTP webhook ExternalConnector (token/SSRF/audit); L4 release signing rotate/sign; AgentGroup parallel dispatch; axe WCAG expanded to ask/groups/en home; 11 L4 actions',
      ],
    },
    {
      version: '1.0.0-rc.9',
      date: '2026-12-31',
      itemsZh: [
        'v1.0.0-rc.9：文件 API 强制 conversationId 作用域+前端传参；Group 成员群消息工具/派发使用；context_search 全量 flow 事件/更长工具输出；goal.criteria 结构化转可执行 verifier；readability/uuid/css-what 升级，audit 全 0；axe-core WCAG 首页 0 违规；L4 reset-permissions/clear-pairings/deny-pending-approvals；agents 状态锁',
      ],
      itemsEn: [
        'v1.0.0-rc.9: scoped files API + conversationId in UI; AgentGroup member messaging tools used in dispatch; context_search all flow events/longer tool output; structured goal criteria to executable verifier; readability/uuid/css-what upgrades, audit all 0; axe-core WCAG home 0 violations; L4 reset-permissions/clear-pairings/deny-pending-approvals; agents state lock',
      ],
    },
    {
      version: '1.0.0-rc.8',
      date: '2026-12-31',
      itemsZh: [
        'v1.0.0-rc.8：启动自动续跑 checkpoint（不重复用户消息）；AgentGroup 自动派发成员执行；Only Ask 自动注入父会话摘要/事件；context_search 本地 hashed 向量；data.workspace 模块策略接入审批；3D 本地 GLB code-render fallback；uploads 会话隔离与 files API 作用域；L4 rotate-l4-keys/freeze-outbound；goal.criteria 自动接 verifier；元数据 append-only 日志+快照；更完整 a11y 检查',
      ],
      itemsEn: [
        'v1.0.0-rc.8: startup auto-resume checkpoints (no duplicate user message); AgentGroup auto-dispatch to members; Only Ask auto-injects parent summary/events; local hashed-vector context_search; data.workspace module policy into approvals; local GLB code-render fallback; uploads per-session isolation and scoped files API; L4 rotate-l4-keys/freeze-outbound; goal.criteria to verifier; append-only metadata log + snapshots; expanded a11y checks',
      ],
    },
    {
      version: '1.0.0-rc.7',
      date: '2026-12-31',
      itemsZh: [
        'v1.0.0-rc.7：非外部边界收口——单实例运行时租约；Only Ask/AgentGroup 专属页面；context_search semantic bigram；浏览器审批卡点击与下载 E2E；mock 模型原生 3D 工具调用端到端；只读工具风险登记',
      ],
      itemsEn: [
        'v1.0.0-rc.7: non-external boundaries closed — single-instance runtime lease; dedicated Only Ask/AgentGroup pages; semantic bigram context_search; browser approval-card click and download E2E; mock-model native 3D tool-call E2E; read-only tool risk entries',
      ],
    },
    {
      version: '1.0.0-rc.6',
      date: '2026-12-31',
      itemsZh: [
        'v1.0.0-rc.6：未绑定会话也隔离到 sessions/<id>；L4 其他动作 rotate-root-token/revoke-all-access/disable-remote；剩余 high 依赖 5→0（domutils 兼容补丁、@e965/xlsx、htmlparser2/unzipper/pdfjs 等）；新增事件级 context_search、Only Ask、AgentGroup、四层模块、模型能力注册+3D 产物、Goal 背景/来源/Plan 锚点；浏览器 E2E 上传与可访问性',
      ],
      itemsEn: [
        'v1.0.0-rc.6: unbound sessions isolated under sessions/<id>; L4 rotate-root-token/revoke-all-access/disable-remote; high dependencies 5→0 (domutils shim, @e965/xlsx, htmlparser2/unzipper/pdfjs); event-level context_search, Only Ask, AgentGroup, four-layer modules, model-capability registry + 3D artifacts, Goal background/sourceRefs/plan anchors; browser E2E upload/accessibility',
      ],
    },
    {
      version: '1.0.0-rc.5',
      date: '2026-12-31',
      itemsZh: [
        'v1.0.0-rc.5：项目 rootDir 文件工具/verifier 隔离（tests/101）；会话消息/LLM 侧边 append-only JSONL（tests/102）；项目/配置/模块/连接器跨进程锁（tests/103）；浏览器 E2E 发送消息（tests/95 扩展）；ws/unzipper/image-size/parse5/htmlparser2/pdfjs 升级，audit high 15→5',
      ],
      itemsEn: [
        'v1.0.0-rc.5: project rootDir file-tool/verifier isolation (tests/101); append-only conversation sidecar logs (tests/102); cross-process locks for projects/config/modules/connectors (tests/103); browser send-message E2E; ws/unzipper/image-size/parse5/htmlparser2/pdfjs upgrades, audit high 15→5',
      ],
    },
    {
      version: '1.0.0-rc.4',
      date: '2026-12-31',
      itemsZh: [
        'v1.0.0-rc.4：按 rc.3 审阅修复 P0——flow 分段轮转/跨段哈希链/跨段 cursor；主循环接入 ContextEngine/tokenizer；全会话写 API 加锁；自动摘要写 summary.md；Linux/macOS/Playwright 浏览器探测与平台提示；移除 sessions 脚手架；kill -9 明确为手动续跑；移除失真的仓库 URL 占位',
      ],
      itemsEn: [
        'v1.0.0-rc.4: rc.3 review P0 fixes — segmented flow rotation/cross-segment hash chain/cursor; main loop uses ContextEngine/tokenizer; all conversation write APIs locked; auto summary writes summary.md; Linux/macOS/Playwright browser detection and platform prompt; remove sessions scaffold; kill -9 documented as manual resume; remove fake repository URL',
      ],
    },
    {
      version: '1.0.0-rc.3',
      date: '2026-12-29',
      itemsZh: [
        'v1.0.0-rc.3：ContextEngine 改用 gpt-tokenizer 真实计数 + 抽取式 compact/检索边界；团队任务创建/更新跨进程文件锁；扩展 tests/92 并发创建；保留 rc.2 kill -9 手动续跑与跨进程会话锁',
      ],
      itemsEn: [
        'v1.0.0-rc.3: ContextEngine uses gpt-tokenizer for real token counts + extractive compact/retrieval bounds; team task create/update cross-process file lock; tests/92 concurrent creation; carries rc.2 kill -9 manual resume and cross-process conversation lock',
      ],
    },
    {
      version: '1.0.0-rc.2',
      date: '2026-12-27',
      itemsZh: [
        'v1.0.0-rc.2：kill -9 手动续跑端到端回归（真实子进程 SIGKILL + step checkpoint，由上层重新调用续跑）；withConversationLock 增加跨进程文件锁（两进程读改写同一会话不丢更新）；新增 tests/97–98',
      ],
      itemsEn: [
        'v1.0.0-rc.2: end-to-end kill -9 manual-resume regression (real child SIGKILL + step checkpoint; upper layer invokes resume); withConversationLock gains cross-process file lock; tests/97–98',
      ],
    },
    {
      version: '1.0.0-rc.1',
      date: '2026-12-27',
      itemsZh: [
        'v1.0.0-rc.1：发布工程收尾——P0-CLOSURE 重新生成；SECURITY/CODE_OF_CONDUCT/Issue-PR 模板；仓库元数据占位；Session API mock LLM 成功回合 E2E + Playwright 浏览器 smoke；file-lock 心跳/崩溃接管；P1-5/P1-9 回归；npm audit critical 清零 + 已记录 high 接受 + audit gate；bundle/回滚/tag 历史说明',
      ],
      itemsEn: [
        'v1.0.0-rc.1: release engineering — regenerated P0-CLOSURE; SECURITY/CODE_OF_CONDUCT/issue-PR templates; placeholder repo metadata; Session API mock LLM success E2E + Playwright browser smoke; file-lock heartbeat/crash takeover; P1-5/P1-9 regressions; npm audit critical zero + documented high acceptances + audit gate; bundle/rollback/tag history notes',
      ],
    },
    {
      version: '1.0.0-preview.3',
      date: '2026-12-27',
      itemsZh: [
        'v1.0.0-preview.3：多代理每代理预算/权限（maxTurns 执行门禁；角色只读/读写元数据）；新增 tests/93；其余延续 preview.2 的 L4 lockdown、ConnectorHub echo mock、ExecutionTarget mocks 与内核增量',
      ],
      itemsEn: [
        'v1.0.0-preview.3: per-agent budget/permissions (maxTurns enforcement; read-only/read-write role metadata); tests/93; carries preview.2 L4 lockdown, ConnectorHub echo mock, ExecutionTarget mocks and kernel increments',
      ],
    },
    {
      version: '1.0.0-preview.2',
      date: '2026-12-27',
      itemsZh: [
        'v1.0.0-preview.2：L4 lockdown 本地动作（撤销全部令牌/配对码、轮换主令牌、关远程、二次确认、审计与回滚说明）；ConnectorHub 协议 v0 + echo mock 全生命周期；ExecutionTarget mock ssh/docker/cloud（超时/取消/产物）',
        '内核增量：step 级 checkpoint、取消传播、ContextEngine token 预算裁剪、durable 任务幂等重试、跨进程状态锁、团队任务原子认领；模块 health 接口；新增 tests/87–92',
      ],
      itemsEn: [
        'v1.0.0-preview.2: L4 lockdown local action (revoke all tokens/pairing codes, rotate local token, disable remote, two-step confirmation, audit/rollback); ConnectorHub protocol v0 + echo mock lifecycle; ExecutionTarget mock ssh/docker/cloud (timeout/cancel/artifacts)',
        'Kernel increments: step checkpoint, cancellation propagation, ContextEngine token budget, durable idempotent retry, cross-process state lock, atomic team claim; module health endpoint; tests/87–92',
      ],
    },
    {
      version: '1.0.0-preview.1',
      date: '2026-12-27',
      itemsZh: [
        'v1.0.0-preview.1：1.0 预览安全点——P0-1..P0-4 关闭、Session API（/api/sessions 创建/列表/详情/消息/事件）、TaskDrawer/ApprovalCard/ArtifactShelf、模块契约 + 启停 audit、L4 Ed25519 协议、审计哈希链、静态 50 任务评估框架',
        '恢复仓库卫生：不跟踪 node_modules/test-reports/EXE/DLL/密钥；MIT 元数据 + repository/homepage/bugs；README/SECURITY/CONTRIBUTING/P0-CLOSURE/release-check/CI 安全子集 + release job；测试总数以最终报告为准',
      ],
      itemsEn: [
        'v1.0.0-preview.1: 1.0 preview security point — P0-1..P0-4 closed, Session API (/api/sessions create/list/detail/messages/events), TaskDrawer/ApprovalCard/ArtifactShelf, module contract + enable/disable audit, L4 Ed25519 protocol, audit hash chain, static 50-task evaluation framework',
        'Repo hygiene restored: node_modules/test-reports/EXE/DLL/keys not tracked; MIT metadata + repository/homepage/bugs; README/SECURITY/CONTRIBUTING/P0-CLOSURE/release-check/CI security subset + release job; final test count in the final report',
      ],
    },
    {
      version: '0.9.22-alpha.2',
      date: '2026-12-27',
      itemsZh: [
        'v0.9.22-alpha.2：50 任务评估框架（15 编码/10 文档/10 研究/10 运维/5 多模态）——evals/50-task-suite.json、validate.mjs、scripts/run-50-task-eval.mjs、npm run eval:50；无真实模型 Key 时仅静态校验，不伪造基线',
        '新增 tests/86；保留 alpha.1 内核契约/审计链/L4、alpha.2 单窗口/模块/事件与 P0-P3 修复；测试总数 178',
      ],
      itemsEn: [
        'v0.9.22-alpha.2: 50-task evaluation framework (15 code/10 docs/10 research/10 ops/5 multimodal) — evals/50-task-suite.json, validate.mjs, scripts/run-50-task-eval.mjs, npm run eval:50; static validation only without real model key (no fabricated baseline)',
        'Added tests/86; keeps alpha.1 kernel/audit/L4, alpha.2 single-window/modules/events and P0-P3 fixes; 178 tests total',
      ],
    },
    {
      version: '0.9.22-alpha.1',
      date: '2026-12-27',
      itemsZh: [
        'v0.9.22-alpha.1：1.0 内核契约最小适配层——ModelGateway/AgentLoop/ContextEngine/ToolRuntime/PolicyEngine/Scheduler/MultiAgent/Artifacts + ExecutionTarget（local 真实可用；ssh/docker/cloud declared planned）',
        '审计哈希链：事件追加 prevHash/hash（sha256）与 verifyTrajectoryChain + /events/verify；审批 L4 Ed25519 envelope（actor/resource/diffHash/nonce/expires/oneTime，一次性/过期/篡改可拒绝）',
        '新增 /api/kernel/contracts、/api/targets 与 tests/84、tests/85；保留 alpha.2 单窗口/模块/事件与 alpha.1 全部安全修复；测试总数 177',
      ],
      itemsEn: [
        'v0.9.22-alpha.1: minimal kernel contract adapters — ModelGateway/AgentLoop/ContextEngine/ToolRuntime/PolicyEngine/Scheduler/MultiAgent/Artifacts + ExecutionTarget (local real; ssh/docker/cloud planned)',
        'Audit hash chain: append-only events get prevHash/hash (sha256), verifyTrajectoryChain + /events/verify; approval L4 Ed25519 envelope (actor/resource/diffHash/nonce/expires/oneTime; replay/expiry/tamper rejected)',
        'Added /api/kernel/contracts, /api/targets, tests/84 and tests/85; keeps alpha.2 single-window/modules/events and alpha.1 security fixes; 177 tests total',
      ],
    },
    {
      version: '0.9.21-alpha.2',
      date: '2026-12-27',
      itemsZh: [
        'v0.9.21-alpha.2：单窗口 MVP——任务抽屉（任务/待审批/产物，可取消任务、审批、查看文件），新增 /api/tasks、/api/tasks/:id/cancel、/api/artifacts；复用 durable task，不另建任务表',
        '模块契约 API /api/modules（3 个真实模块，admin 启停，禁用真实阻断工具）+ append-only 事件游标 /api/conversations/:id/events；新增 tests/82、tests/83；测试总数 173',
        '保留 v0.9.21-alpha.1 的安全预览全部修复：默认安全模式、六条命令路径 editor 403、配对独立令牌、PTC 移除、P0-P3 修复',
      ],
      itemsEn: [
        'v0.9.21-alpha.2: single-window MVP — TaskDrawer (tasks/pending approvals/files, cancel/approve/view files) with /api/tasks, /api/tasks/:id/cancel, /api/artifacts; reuses durable tasks, no second task table',
        'Module contract API /api/modules (3 real modules, admin enable/disable, real tool blocking) + append-only event cursor /api/conversations/:id/events; tests/82 and tests/83; 173 tests total',
        'Keeps all v0.9.21-alpha.1 security preview fixes: safe mode default, six editor-forbidden command paths, independent pairing tokens, PTC removal, P0-P3 fixes',
      ],
    },
    {
      version: '0.9.21-alpha.1',
      date: '2026-12-27',
      itemsZh: [
        'v0.9.21-alpha.1 安全预览（Developer Preview，非生产版）：默认 AEGIS_SAFE_MODE=1；远程访问/PTC/电脑控制/shell 调度/code-run 默认关闭；六条命令路径 editor 令牌全部 403/能力门禁',
        'P0-2：配对仅 admin，签发独立短期 editor/viewer 令牌（role/projectIds/exp/jti），绝不返回主令牌；远程 GET / 不再自动下发 Cookie；设置页去 innerHTML；CSP 收紧',
        'P0-3：关闭 verifier command；eval autoApprove 只允许 L1/L2；agent_respond 仅人类；code_test/package.json 写入提级 L3；P0-4：PTC 从工具注册表移除',
        'P1/P2/P3：SSRF 统一 safeFetch + DNS 绑定、分享页/站点 sandbox+强制下载、项目 ACL 全覆盖、会话锁/状态文件 .bak、Office 禁宏、ffmpeg 数值校验、审批 ACL/动态理由、记忆/MCP 不可信标注、文档保真/编码/资源上限/调度积压/审批gate 等修复；新增 77-81 回归测试',
      ],
      itemsEn: [
        'v0.9.21-alpha.1 security preview (Developer Preview, not production): default AEGIS_SAFE_MODE=1; remote access/PTC/computer/shell schedules/code-run disabled; six command paths blocked for editor tokens via capabilities',
        'P0-2: pairing admin-only, issues independent short-lived editor/viewer token (role/projectIds/exp/jti), never main token; remote GET / no longer auto-issues cookie; settings XSS removed; stricter CSP',
        'P0-3: verifier command disabled; eval autoApprove limited to L1/L2; agent_respond human-only; code_test/package.json writes elevated to L3; P0-4: PTC removed from tool registry',
        'P1/P2/P3: unified safeFetch with DNS binding, sandboxed shares/sites, full project ACL, conversation lock/state .bak, Office macro disable, ffmpeg validation, approval ACL/reasons, untrusted memory/MCP, document fidelity/encoding/resource limits, scheduler backlog/gates; new regression tests 77-81',
      ],
    },
    {
      version: '0.9.20',
      date: '2026-12-27',
      itemsZh: [
        '版本号纠正：按用户确认的序列 0.9.19 → 0.9.20 → 1.0.0；此前内部误用的 0.10.x 已撤回，0.9.20 为 aegis 品牌版（0.9 系列最后一版）',
        '品牌更名：Work Harness → aegis（FromAlpha 工作室）；Logo 沿用旧压缩包 v0.8.0 中已设计的薄荷绿交织环标记（原 Work Harness 标记），不使用临时 A 标记；新 aegis 字标；恢复原设计方形应用图标；宣传图/品牌包加入 FromAlpha 工作室标（fromalpha.png）',
        '版本文件与元数据：About/README/使用说明/版权/品牌/版本文档统一；规则文件 AEGIS.md（兼容 WORKHARNESS.md）；SDK 主类 AegisClient（保留 WorkHarnessClient 别名）；MCP/ACP/CLI/诊断/导出标识统一为 aegis；测试 160 项（以随包报告为准）',
      ],
      itemsEn: [
        'Version corrected per user: sequence is 0.9.19 → 0.9.20 → 1.0.0; the internally misused 0.10.x series is withdrawn; current public version is aegis 0.9.20 (next milestone 1.0.0)',
        'Rebrand: Work Harness → aegis (FromAlpha studio); logo reuses the previously designed mint intertwined-loop mark from the old v0.8.0 package (no temporary A mark); new aegis wordmark; original square app icon restored; FromAlpha studio mark (fromalpha.png) included in poster/brand kit',
        'Version metadata and docs unified; AEGIS.md rules (WORKHARNESS.md compatible); SDK AegisClient with WorkHarnessClient alias; MCP/ACP/CLI/diagnostics/export identifiers unified to aegis; 160 tests (see bundled report)',
      ],
    },
    {
      version: '0.9.19',
      date: '2026-12-23',
      itemsZh: [
        '统一 durable 运行时（审阅最小清单 4）：server/p0/durable-tasks.js 持久任务表 + API/CLI；Agent turn 创建任务并记录 running/waiting_approval/waiting_input/waiting_subagent/completed/failed/cancelled/interrupted、checkpoint 与 outputs；审批/ask_user/子代理等待进入 waitingOn；子代理任务 parentId 关联父 turn；scheduler run 投影到 scheduler_run 任务；启动恢复遗留 running/waiting 任务为 interrupted；API /api/durable/tasks、/api/durable/summary、/recover；CLI tasks',
        'tests/76（4 项）覆盖普通 turn、审批等待→批准→完成→中断恢复、子代理父子、scheduler 投影；测试总数 160（以最终报告为准）',
        '诚实边界：scheduler 仍保留原 taskStore（投影双写）；workflow step 尚未拆为子任务；durable checkpoint 尚未自动驱动 Agent 续跑（仍由现有 conversation/checkpoint 机制恢复）',
      ],
      itemsEn: [
        'Unified durable runtime (review minimum item 4): server/p0/durable-tasks.js persistent task table + API/CLI; Agent turns record task state running/waiting_approval/waiting_input/waiting_subagent/completed/failed/cancelled/interrupted, checkpoint and outputs; approval/ask_user/subagent waits populate waitingOn; subagent tasks link parentId to parent turn; scheduler runs projected as scheduler_run tasks; startup recovery marks stale running/waiting tasks interrupted; API /api/durable/tasks, /api/durable/summary, /recover; CLI tasks',
        'tests/76 (4 tests): normal turn, approval wait→approve→complete→interrupted recovery, subagent parent/child, scheduler projection; tests total 160 (see final report)',
        'Honest limits: scheduler still keeps its original taskStore (dual-write projection); workflow steps are not projected as child tasks yet; durable checkpoint does not auto-resume Agent turns yet (existing conversation/checkpoint recovery remains)',
      ],
    },
    {
      version: '0.9.18',
      date: '2026-12-23',
      itemsZh: [
        '独立审阅响应（v0.9.17 审阅报告）：修复 ffmpeg/ffprobe 存在但无执行位（自动 chmod +x 修复；失败时明确 not_executable），新增架构识别（ELF/PE/Mach-O）与缺失/不可执行/架构不匹配诊断；测试 15/40 不再假定二进制可用；新增 tests/74 媒体二进制诊断（3 项）',
        '环境自检：available 仅在 -version 探针实际成功时成立；probes=0 标记 degraded（未执行探针，不宣称可用）；报告权限 mode、架构、路径、是否运行时修复',
        '可复现测试报告：tests/report.mjs / npm run test:report（WH_TEST_REPORT=1）；生成 JSON+原始日志，包含平台/架构/Node/npm/应用版本/git commit、源码/测试/package-lock/package.json SHA256、测试计数与耗时',
        '统一 durable task schema：docs/durable-task-schema.md + server/p0/durable-task-schema.js（scheduler_run/agent_turn/subagent_task/workflow_step/approval_wait 状态机与校验）+ tests/75；明确仅为 schema/校验，运行时尚未全部迁移',
        '文档：docs/审计响应-独立审阅-v0.9.17.md 逐项回应审阅意见；测试总数 156（以本次机器可读报告为准）',
      ],
      itemsEn: [
        'Independent review response (v0.9.17 review): fix ffmpeg/ffprobe existing without execute bit (auto chmod +x; explicit not_executable if repair fails), architecture detection (ELF/PE/Mach-O), missing/not_executable/arch_mismatch diagnostics; tests 15/40 no longer assume binaries; tests/74 (3 tests)',
        'Environment audit: available only after -version probe succeeds; probes=0 reports degraded (unverified); evidence includes mode/arch/path/repaired',
        'Reproducible test reporting: tests/report.mjs / npm run test:report / WH_TEST_REPORT=1; JSON + raw log with platform/arch/Node/npm/app version/git commit, source/test/lockfile/package.json SHA256, counts and duration',
        'Unified durable task schema: docs/durable-task-schema.md + server/p0/durable-task-schema.js + tests/75; explicitly schema/validation only, runtime migration pending',
        'Docs: docs/审计响应-独立审阅-v0.9.17.md point-by-point response; tests total 156 (see generated machine-readable report)',
      ],
    },
    {
      version: '0.9.17',
      date: '2026-12-20',
      itemsZh: [
        '最终收尾：152 项自动化测试在最终代码上分 6 批全量通过（tests/00–73）；报告 docs/验收报告-v0.9.17-最终.md',
        '本轮 5 小时冲刺累计交付 v0.9.6–v0.9.17：多智能体/团队/工作流/Ralph、ACP/MCP/SDK/headless、PTC/LSP/终端、代码托管/PR/CI/安全审查、连接器/IM/Heartbeat、项目/团队/权限/用量成本、记忆自动化/语义检索、Computer Use playbook、站点/分享/远程配对/PWA/语音、外部 Agent 后端、评测基准、模型降级、内置技能包与工具链细节修复',
        '真实环境未验收项见 docs/真实环境验收清单.md；不再新增功能，等待真实环境验收与下一轮需求',
      ],
      itemsEn: [
        'Final wrap: all 152 automated tests pass in 6 full-regression batches on the final code (tests 00–73); report docs/验收报告-v0.9.17-最终.md',
        '5-hour sprint delivered v0.9.6–v0.9.17: multi-agent/teams/workflow/Ralph, ACP/MCP/SDK/headless, PTC/LSP/terminals, code hosting/PR/CI/security review, connectors/IM/Heartbeat, projects/teams/permissions/usage/cost, memory automation/semantic search, Computer Use playbooks, sites/share/remote pairing/PWA/voice, external agent backends, eval harness, model fallback, built-in skills and tool-chain detail fixes',
        'Unverified real-environment items listed in docs/真实环境验收清单.md; no new features, awaiting real-environment acceptance and next-round requests',
      ],
    },
    {
      version: '0.9.16',
      date: '2026-12-20',
      itemsZh: [
        '设置页细节：创建访问令牌时可填项目 ID（projectIds）；新增“设置预算”入口（日/月 token 预算与货币），写入 /api/usage/config',
        '测试总数 152（UI 改动未新增自动化测试；后端字段由 tests/70/71 覆盖）',
      ],
      itemsEn: [
        'Settings details: access token creation accepts project IDs (projectIds); new "set budget" entry (daily/monthly token budgets, currency) via /api/usage/config',
        'Tests total 152 (UI-only change, no new automated tests; backend fields covered by tests/70/71)',
      ],
    },
    {
      version: '0.9.15',
      date: '2026-12-20',
      itemsZh: [
        '工具链细节修复：补齐懒加载工具组覆盖（memory 整理/会话检索、codehosts GitHub/GitLab、docedit xlsx_edit/pptx_*、teams team_dispatch、knowledge、spec、diagnostics sandbox_status、goal_update 核心）；此前懒加载模式下这些工具无法通过 request_tools 加载',
        '只读分类补齐（computer_playbook_list、memory_dedupe）；急停覆盖 team_dispatch/eval_run；新增 tests/73 工具覆盖审计（非核心工具必须归组、只读/急停检查）',
        '测试总数 152；v0.9.14 的 151 项全量回归通过记录保留',
      ],
      itemsEn: [
        'Tooling detail fixes: complete lazy tool-group coverage (memory dedupe/session search, codehosts GitHub/GitLab, docedit xlsx_edit/pptx_*, teams team_dispatch, knowledge, spec, diagnostics sandbox_status, core goal_update); these were unreachable via request_tools in lazy mode',
        'Read-only classification fixes (computer_playbook_list, memory_dedupe); emergency-stop coverage for team_dispatch/eval_run; tests/73 tool coverage audit added',
        'Tests total 152; v0.9.14 151-test full regression record retained',
      ],
    },
    {
      version: '0.9.14',
      date: '2026-12-20',
      itemsZh: [
        '全量回归：151 项自动化测试在最终代码上分 11 批全部通过（tests/00–72；含 v0.9.6 起新增 37 项）；报告 docs/验收报告-v0.9.14-全量回归.md',
        '本版本为验证/文档里程碑，无功能代码变更；真实环境验收清单见 docs/真实环境验收清单.md',
      ],
      itemsEn: [
        'Full regression: 151 automated tests pass across 11 batches on the final code (tests 00–72; 37 new since v0.9.6); report docs/验收报告-v0.9.14-全量回归.md',
        'Verification/docs milestone, no functional code changes; real-environment checklist in docs/真实环境验收清单.md',
      ],
    },
    {
      version: '0.9.13',
      date: '2026-12-20',
      itemsZh: [
        '连接器管理入口：设置页“＋连接器”（类型+名称+配置 JSON）、“测试/删除连接器”；CLI connectors add/delete（list/test 已有）；配置脱敏、测试发送真实 webhook',
        '真实环境验收清单 docs/真实环境验收清单.md：OS 沙箱、Windows 真机/Office/UIA、第三方 IM/邮件、GitHub/GitLab/CI、外部 Agent、ACP/MCP/SDK、模型降级、评测/用量、远程/分享/语音、项目/团队/权限，逐项验收步骤与未闭环声明',
        '测试总数 151',
      ],
      itemsEn: [
        'Connector management: settings +connector (type/name/config JSON) and test/delete; CLI connectors add/delete; masked config and real test send',
        'Real-environment acceptance checklist docs/真实环境验收清单.md covering OS sandbox, Windows/Office/UIA, third-party IM/SMTP, GitHub/GitLab/CI, external agents, ACP/MCP/SDK, model fallback, eval/usage, remote/share/voice, projects/teams/ACL',
        'Tests total 151',
      ],
    },
    {
      version: '0.9.12',
      date: '2026-12-20',
      itemsZh: [
        '用量与成本观测：GET /api/usage/summary（按会话 stats 汇总 token/轮次/模型调用/估算成本；按日、模型、Top 会话；近 N 天）、POST /api/usage/config 设置日/月 token 预算与价格表、预算超限 warnings；CLI usage / usage set；设置页“用量/成本”按钮',
        '价格估算：config.usage.pricing 按模型（inputPer1M/outputPer1M）计费，未配置价格的 token 统计到 costUnpricedTokens；按日/模型分布基于会话最后更新时间（近似，已在 note 说明）',
        '测试总数 150',
      ],
      itemsEn: [
        'Usage & cost observability: GET /api/usage/summary (aggregates conversation stats: tokens/turns/model calls/estimated cost; by day, model, top conversations; last N days), POST /api/usage/config for daily/monthly token budgets and price table, budget overrun warnings; CLI usage / usage set; settings "usage/cost" button',
        'Cost estimation: config.usage.pricing by model (inputPer1M/outputPer1M); unpriced tokens counted in costUnpricedTokens; day/model distribution based on conversation last-updated time (approximate, noted)',
        'Tests total 150',
      ],
    },
    {
      version: '0.9.11',
      date: '2026-12-20',
      itemsZh: [
        '项目级令牌权限：访问令牌支持 projectIds / 项目 members 按令牌名称授权；非管理员仅能看到/修改有权限的项目与归属该项目的会话；聊天/exec/会话详情/列表/项目绑定均有 403 拦截；管理员/本机令牌全权；editor 创建项目自动加入成员',
        '设置页管理入口：＋项目、＋令牌、＋站点、＋文本分享、＋团队任务（浏览器 prompt 输入）；CLI tokens create 支持 --project <id>',
        '会话列表返回 projectId/projectName；访问令牌列表显示 projectIds',
        '测试总数 149',
      ],
      itemsEn: [
        'Project-scoped token permissions: access tokens support projectIds / project members by token name; non-admin tokens only see/modify permitted projects and their project-bound conversations; chat/exec/conversation detail/list/project binding return 403 when unauthorized; admin/local tokens full access; editor-created projects auto-include the token name',
        'Settings management entries: +project, +token, +site, +text share, +team task (browser prompt); CLI tokens create supports --project',
        'Conversation list includes projectId/projectName; token list shows projectIds',
        'Tests total 149',
      ],
    },
    {
      version: '0.9.10',
      date: '2026-12-20',
      itemsZh: [
        '模型自动降级：主模型调用失败且本轮尚未输出任何 delta 时，按 config.agent.fallbackApiIds 依次切换备用 API（记录 model_fallback 事件与 stats.modelFallback）',
        'MCP Resources / Prompts：技能作为资源（wh://skills/<name>）与提示词模板（skill-<name>，支持 input 参数）；workspace 文本文件只读资源（wh://workspace/<path>，限 200KB）',
        '测试总数 148',
      ],
      itemsEn: [
        'Automatic model fallback: when the primary model call fails before any delta is emitted, try config.agent.fallbackApiIds in order (model_fallback event and stats.modelFallback)',
        'MCP Resources / Prompts: skills exposed as resources (wh://skills/<name>) and prompt templates (skill-<name> with optional input); workspace text files as read-only resources (wh://workspace/<path>, 200KB limit)',
        'Tests total 148',
      ],
    },
    {
      version: '0.9.9',
      date: '2026-12-20',
      itemsZh: [
        'Agent 评测基准：eval_run 工具 / POST /api/eval/run / CLI eval；suite 任务在全新会话运行，可 autoApprove，独立 verifier 判分，报告保存 workspace/evals/；ask_user 评测模式自动占位',
        'MCP Streamable HTTP 端点 /mcp（无状态，apiAuth 令牌/已配对 Cookie 鉴权，默认只读；WH_MCP_HTTP_MODE=write|all 显式开启写模式，viewer 令牌只读）；mcp-core 重构供 stdio（mcp-server.js）与 HTTP 共用',
        '测试总数 147',
      ],
      itemsEn: [
        'Agent eval harness: eval_run tool / POST /api/eval/run / CLI eval; suite tasks run in fresh conversations, optional autoApprove, independent verifier scoring, reports saved under workspace/evals/; ask_user auto-placeholder in eval mode',
        'MCP Streamable HTTP endpoint /mcp (stateless, apiAuth token/paired cookie auth, read-only by default; WH_MCP_HTTP_MODE=write|all for write mode, viewer tokens read-only); mcp-core shared by stdio (mcp-server.js) and HTTP',
        'Tests total 147',
      ],
    },
    {
      version: '0.9.8',
      date: '2026-12-20',
      itemsZh: [
        'ACP v1 Agent Server（stdio NDJSON）：acp-server.js 支持 initialize/session/new/session/prompt/session/cancel；工具审批映射 session/request_permission，流式 agent_message_chunk / tool_call / tool_call_update；可被 Zed/DSH-Go 等 ACP 客户端作为代理后端（loadSession=false，ask_user 自动默认继续）',
        'JS SDK（sdk.js）：零依赖 AegisClient/createClient，封装 health/chat/exec/会话/子代理/团队任务/审批交互/项目/令牌/站点/分享/记忆候选/会话检索/外部 Agent/沙箱/远程/Heartbeat/连接器/安全扫描',
        '后台子代理审批与提问队列：agent_interactions / agent_respond（也可 /api/agent-interactions 或 CLI agents interactions|respond），不再一律自动拒绝；默认 10 分钟超时，设置页可批准/拒绝',
        '团队自动派发 team_dispatch：把依赖已完成的 pending 任务交给已有/新建 idle 持久子代理并等待，要求代理完成后更新任务板',
        '测试总数 145',
      ],
      itemsEn: [
        'ACP v1 agent server (stdio NDJSON): acp-server.js supports initialize/session/new/session/prompt/session/cancel; tool approvals map to session/request_permission; streams agent_message_chunk/tool_call/tool_call_update; usable from Zed/DSH-Go and other ACP clients (loadSession=false, ask_user auto-continues)',
        'JS SDK (sdk.js): zero-dependency AegisClient/createClient wrapping health/chat/exec/conversations/agents/team tasks/agent interactions/projects/tokens/sites/shares/memory candidates/session search/external agents/sandbox/remote/heartbeat/connectors/security scan',
        'Background subagent approval/question queue: agent_interactions / agent_respond (also /api/agent-interactions and CLI agents interactions|respond); no longer auto-denied; 10-minute timeout; settings UI can approve/deny',
        'Team auto-dispatch team_dispatch: hands dependency-ready pending tasks to existing/idle persistent subagents, waits, asks them to update the task board',
        'Tests total 145',
      ],
    },
    {
      version: '0.9.7',
      date: '2026-12-20',
      itemsZh: [
        '外部编码 Agent 后端：external_agent_list/run——Claude Code、Codex、Gemini CLI、OpenCode、Goose、Qwen Code、Aider 或 config.externalAgents 自定义命令，在 workspace 内非交互执行（不拼 shell，process 门禁/L2，急停覆盖）',
        '子代理/团队任务/外部 Agent/项目/访问令牌/站点/分享的 HTTP API 与 CLI 命令（agents/team/projects/tokens/sites/shares/external）；设置页显示子代理/团队/项目/令牌/站点摘要',
        '记忆检索本地语义近似 fallback（字符 unigram/bigram 相似度，中文短句可用，无需 embedding 服务）',
        '内置 7 个技能包（代码审查/测试修复/办公报告/数据分析/会议纪要/建站/研究）随应用发布，工作区未信任也可用；工作区同名技能可覆盖',
        'OS 沙箱/远程配对/连接器/站点的安全边界与设置页入口；CLI remote/connectors/heartbeat',
        '测试总数 141',
      ],
      itemsEn: [
        'External coding agent backends: external_agent_list/run — Claude Code, Codex, Gemini CLI, OpenCode, Goose, Qwen Code, Aider or custom config.externalAgents commands, non-interactive within workspace (no shell interpolation, process gate/L2, emergency-stop guarded)',
        'HTTP APIs and CLI commands for agents/team tasks/external agents/projects/access tokens/sites/shares; settings panel summaries',
        'Local semantic-ish memory fallback (character unigram/bigram similarity for Chinese short queries, no embedding service)',
        '7 built-in skill packs shipped with the app (code review/test-fix/office report/data analysis/meeting minutes/web builder/research), usable even when workspace is untrusted; workspace skills can override',
        'Settings/CLI entries for OS sandbox/remote pairing/connectors/sites; CLI remote/connectors/heartbeat',
        'Tests total 141',
      ],
    },
    {
      version: '0.9.6',
      date: '2026-12-20',
      itemsZh: [
        '多智能体：持久子代理（spawn/list/send_message/wait_agent/interrupt_agent、可继续会话、模型覆盖、只读角色、持久化）、Agent Teams 共享任务板、workflow（JS 编排并行子代理）、Ralph 循环',
        'PTC 程序化工具调用 run_code（受限 vm、工具编排/并行、L0/L1+门禁限制、调用预算/超时）；MCP server（stdio，read/write/all 三种权限模式）；headless /api/exec 与 CLI exec；LSP 工具（诊断/悬停/定义/引用/符号/补全）；持久终端（terminal_open/send/read/list/close/signal）',
        '代码托管闭环：git remote/fetch/pull/push；GitHub PR 创建/列表/查看/评论/checks；GitLab MR 创建/列表；安全扫描 security_scan；AI 代码审查 code_review_ai（可回填 PR 评论）；CI 工作流生成 ci_generate',
        '通知与 IM：连接器 Webhook/Slack/飞书/企业微信/钉钉/Telegram/SMTP；调度 notify 渠道推送；Telegram 入站轮询（allowedChatIds、/approve /deny /answer）；主动助理 Heartbeat（定时 agent_prompt ± 推送）',
        '项目与团队：projects（共享指令、项目范围记忆隔离、连接器/成员）；访问令牌角色 admin/editor/viewer、每日请求额度、吊销、审计导出；本地静态站点发布 /sites；只读分享链接（会话/文件/文本、过期/撤销）',
        '安全与远程：OS 沙箱适配层（bwrap/docker 检测、off/auto/require、fail-closed、code_run/shell 包装；本机无后端时明确降级）；远程/局域网配对码换 Cookie、远程 Host 校验、未配对不下发 Cookie；PWA manifest；浏览器语音输入/回复朗读',
        '自动记忆与会话：用户“记住/偏好”句生成待确认候选（批准/拒绝）、memory_dream 整理建议、会话搜索 session_search/轨迹 session_trace；Computer Use playbook（保存/运行/定时、OCR/断言/变量）与调度任务 computer_playbook',
        '测试总数 137',
      ],
      itemsEn: [
        'Multi-agent: persistent subagents (spawn/list/send_message/wait_agent/interrupt_agent, resumable sessions, model override, read-only roles, persistence), Agent Teams shared task board, JS workflow over subagents, Ralph loop',
        'PTC run_code (restricted vm, tool orchestration/parallelism, L0/L1+gate limits, call budget/timeout); stdio MCP server (read/write/all modes); headless /api/exec and CLI exec; LSP tool (diagnostics/hover/definition/references/symbols/completion); persistent terminals',
        'Code hosting loop: git remote/fetch/pull/push; GitHub PR create/list/view/comment/checks; GitLab MR create/list; security_scan; AI review code_review_ai (optional PR comment); CI workflow generator',
        'Notifications/IM: connectors for Webhook/Slack/Feishu/WeCom/DingTalk/Telegram/SMTP; scheduler notify channel delivery; Telegram inbound polling (allowedChatIds, /approve /deny /answer); Heartbeat proactive assistant',
        'Projects & teams: projects (shared instructions, project-scoped memory, connectors/members); access tokens with admin/editor/viewer, daily request limits, revocation, audit export; local static site publishing /sites; read-only share links (conversation/file/text, expiry/revoke)',
        'Security & remote: OS sandbox adapter (bwrap/docker detection, off/auto/require, fail-closed, code_run/shell wrapping; explicit degradation when unavailable); LAN/remote pairing-code cookies, remote Host checks, no cookie before pairing; PWA manifest; browser voice input/read-aloud',
        'Memory & sessions: auto candidates from “remember/preference” utterances (approve/reject), memory_dream suggestions, session_search/session_trace; Computer Use playbooks (save/run/schedule with OCR/assertions/variables) and computer_playbook job',
        'Tests total 137',
      ],
    },
    {
      version: '0.9.5',
      date: '2026-12-20',
      itemsZh: [
        'PPT 结构化编辑：pptx_inspect / pptx_edit——按页改标题与要点、重排、删除幻灯片（默认另存，保留其余 XML/版式；支持占位符与字号/文本框推断）',
        'Word 图片插入：docx_insert_image——在已有 docx 指定块后插入本地图片（media 关系/drawing XML/ContentTypes/尺寸与替代文字，默认另存）',
        '调度工作流：步骤 when 条件（字符串/对象 all/any/not、比较/contains/&&/||/!；条件不满足跳过且不产生副作用）；parallel 内置任务并发执行分支（maxConcurrency/allowPartialFailures，分支单独风险校验）',
        '记忆治理：memory_dedupe（完全相同+近似重复分组，规范化编辑距离/bigram 相似度）、memory_merge（合并为新记录并把旧记录标记 supersededBy，保留可审计且不再注入/检索）、/api/memory/duplicates|merge',
        '设置页新增：诊断包下载、扩展静态审计、模型合同录制回放、记忆导出/导入与重复检查合并',
        '测试总数 114',
      ],
      itemsEn: [
        'Structured PowerPoint editing: pptx_inspect / pptx_edit — set title/bullets per slide, reorder and delete slides (copy by default, preserves other XML/layout; placeholder or font-size/text-box inference)',
        'Word image insertion: docx_insert_image — insert a local image after a block in an existing docx (media relationship/drawing XML/ContentTypes/size/alt text; copy by default)',
        'Scheduler workflow: per-step when conditions (string/object all/any/not, comparisons/contains/&&/||/!; false skips without side effects); parallel built-in job for concurrent branches (maxConcurrency/allowPartialFailures, per-branch risk checks)',
        'Memory governance: memory_dedupe (exact + near-duplicate grouping via normalized edit distance/bigram similarity), memory_merge (new merged record; old records marked supersededBy, retained for audit but excluded from injection/search), /api/memory/duplicates|merge',
        'Settings panel: diagnostics download, extension static audit, recorded model contract, memory export/import and duplicate check/merge',
        'Tests total 114',
      ],
    },
    {
      version: '0.9.4',
      date: '2026-12-20',
      itemsZh: [
        'Excel 结构化编辑 xlsx_edit：set_cell（值/公式/样式）、append_rows、column_widths/autoFit、freeze、auto_filter、merge、style_range、add_sheet/rename_sheet/remove_sheet、delete_rows；默认另存 workspace/edited/ 保留原件',
        '扩展静态审计：extension_audit / GET /api/extensions/audit / CLI extensions——只读扫描 Skills/命令/hooks/MCP/webhooks/调度扩展，输出 sha256 清单、权限推断（process/network/fs-write/eval/env）、风险发现并写 config/extension-manifest.json；绝不加载/执行扩展代码',
        '诊断包：diagnostics 工具 / GET /api/diagnostics（?format=text）/ CLI diagnose [--json] [--out]——版本、环境自检、信任、调度、MCP、门禁、配置状态（脱敏，不含会话/记忆正文与密钥明文）',
        'CLI memory export/import；测试总数 110',
      ],
      itemsEn: [
        'Structured Excel editing xlsx_edit: set_cell (value/formula/style), append_rows, column_widths/autoFit, freeze, auto_filter, merge, style_range, add_sheet/rename_sheet/remove_sheet, delete_rows; saves to workspace/edited/ by default',
        'Extension static audit: extension_audit / GET /api/extensions/audit / CLI extensions — read-only scan of skills/commands/hooks/MCP/webhooks/scheduler extensions with sha256 manifest, inferred permissions and findings, writes config/extension-manifest.json; never loads or executes extension code',
        'Diagnostics bundle: diagnostics tool / GET /api/diagnostics (?format=text) / CLI diagnose [--json] [--out] — version, env selfcheck, trust, scheduler, MCP, gates, config summary (redacted; no conversation/memory text or plaintext keys)',
        'CLI memory export/import; tests total 110',
      ],
    },
    {
      version: '0.9.3',
      date: '2026-12-20',
      itemsZh: [
        '代码工程闭环：code_test（自动探测测试命令、失败分类 ok/test_failure/deps_missing/no_tests/timeout/invalid_command）、code_deps（依赖自检）、code_review（未提交 diff + 未跟踪文件的风险扫描：密钥/eval/XSS/shell/SQL/调试残留/TODO/缺少测试/大 diff）、code_apply_patch（unified diff 检查/应用，拒绝越界路径）',
        '签名 webhook：/api/hooks/:name 使用 HMAC-SHA256 + 时间戳窗口 + 签名重放保护 + dedupeField 去重，触发调度事件；/api/webhooks 管理与 CLI webhook 命令，secret 只在创建/更新时返回',
        '知识库管理：knowledge_list（标题/标签/大小/关键词过滤）、knowledge_delete（限制 workspace/knowledge/）',
        'CLI 增加 webhook 与文档补充；测试总数 107',
      ],
      itemsEn: [
        'Code engineering loop: code_test (auto-detect commands, failure classification), code_deps, code_review (working diff + untracked files risk scan), code_apply_patch (check/apply unified diff with path guard)',
        'Signed webhooks: /api/hooks/:name with HMAC-SHA256 + timestamp window + replay guard + dedupeField, emitting scheduler events; /api/webhooks management and CLI webhook commands, secret returned only on create/update',
        'Knowledge base management: knowledge_list (title/tags/size/query), knowledge_delete (workspace/knowledge only)',
        'CLI webhook commands; tests total 107',
      ],
    },
    {
      version: '0.9.2',
      date: '2026-12-20',
      itemsZh: [
        'P0 内核：环境自检（/api/environment/selfcheck、CLI doctor、设置页）+ 独立 verifier（声明断言/证据/passed-failed-needs_review，轮末自动验证）',
        'P0 安全：动作级 policy gates（文件/网络/凭据/浏览器/桌面/MCP/进程，allow/ask/deny）+ 浏览器/桌面人工接管互斥（面板输入占锁→智能体暂停）',
        'P0 可靠性：durable task 状态机（任务/步骤/checkpoint/产物引用落盘，中断后自动恢复、跳过已完成步骤、不可逆不确定步骤 needs_review）',
        'P0 模型合同：录制回放 + 可选 live 合同测试（OpenAI/Anthropic 普通/推理/工具/usage 缓存/429/500/401/超时/取消/thinking 降级）',
        'P1 MCP：分页 listTools、list_changed 全量刷新、annotations 风险分层、HTTP Bearer/Basic 认证、取消传播、denyTools、elicitation 安全拒绝',
        'P2 治理：记忆来源/可信度/作用域/过期/溯源与导出导入删除；调度事件去重键+持久化、死信队列与重试、IANA 时区 cron；usage 来源（provider/estimated）与账单口径说明',
      ],
      itemsEn: [
        'P0 kernel: environment selfcheck (API/CLI doctor/settings panel) + independent verifier (declared assertions/evidence/passed-failed-needs_review, auto-run after each turn)',
        'P0 security: action-level policy gates (file/network/credentials/browser/desktop/MCP/process; allow/ask/deny) + human takeover mutual exclusion for browser/desktop',
        'P0 reliability: durable task state machine (task/steps/checkpoint/artifact refs persisted; auto-resume after interruption, skip completed steps, uncertain irreversible steps → needs_review)',
        'P0 model contracts: recorded replay + optional live contract tests (OpenAI/Anthropic normal/reasoning/tools/usage cache/429/500/401/timeout/cancel/thinking fallback)',
        'P1 MCP: paginated listTools, list_changed full refresh, annotations risk tiers, HTTP Bearer/Basic auth, cancellation propagation, denyTools, safe elicitation decline',
        'P2 governance: memory source/confidence/scope/expiry/provenance + export/import/delete; scheduler event dedupe keys + persistence, dead-letter queue/retry, IANA timezone cron; usage source (provider/estimated) and billing wording',
      ],
    },
    {
      version: '0.9.1',
      date: '2026-12-20',
      itemsZh: [
        '调度内核与框架：interval/cron/once/event/manual/自定义触发器、DAG 工作流与模板变量、重试退避/超时/并发/优先级队列、运行历史与持久化、误触发策略、事件总线',
        '任务注册体系：内置 8 类任务（agent_prompt/tool_call/http_request/shell/reindex_files/notify/delay/emit_event）；工作区 scheduler-extensions/ 受信扩展模块可注册任务/触发器/事件监听',
        '调度入口：调度工具（schedule_* / scheduler_*）、完整 HTTP API、CLI sched 子命令、设置页调度计划面板',
        '补齐能力：docx 内嵌图片、xlsx 原生图表（柱/条/折线/面积/饼/环形，可追加）、PDF 中文/平铺水印、Anthropic extended thinking 与降级、多轮上下文修复',
        '能力扩展：仓库地图支持 Go/Rust/Java/Kotlin/C#/C/C++/Ruby/PHP/Swift/Scala/SQL；Git 分支/暂存/取消暂存/stash/merge/show',
        '低危项清零：浏览器会话生命周期与页面操作串行锁、ffmpeg 超时/半截输出清理/日志上限、进程树终止、统一审计日志（窗口/OCR/浏览器/WS 人工操作脱敏）、EnumWindows 窗口枚举、单进程等待窗口',
      ],
      itemsEn: [
        'Scheduler kernel & framework: interval/cron/once/event/manual/custom triggers, DAG workflows with templates, retries/backoff/timeouts/concurrency/priority queue, run history persistence, misfire policies, event bus',
        'Job registry: 8 built-in job types (agent_prompt/tool_call/http_request/shell/reindex_files/notify/delay/emit_event); trusted workspace scheduler-extensions/ modules can register jobs/triggers/event listeners',
        'Scheduler entry points: agent tools (schedule_* / scheduler_*), full HTTP API, CLI sched commands, settings-panel schedule manager',
        'Completed capabilities: embedded docx images, native xlsx charts (column/bar/line/area/pie/doughnut, appendable), Chinese/tiled PDF watermark, Anthropic extended thinking with fallback, multi-turn context fix',
        'Expanded capabilities: repo map for Go/Rust/Java/Kotlin/C#/C/C++/Ruby/PHP/Swift/Scala/SQL; Git branch/stage/unstage/stash/merge/show',
        'Low-risk fixes: browser lifecycle/page serialization, ffmpeg timeouts/partial cleanup/log caps, process-tree termination, unified redacted audit log (windows/OCR/browser/WS), EnumWindows enumeration, single-process wait',
      ],
    },
    {
      version: '0.9.0',
      date: '2026-12-19',
      itemsZh: [
        '安全与数据底线：本机令牌 + Host/Origin 校验、敏感文件/路径沙箱、审批默认拒绝、配置隔离、急停全覆盖、SSRF/XSS 防护',
        '内核升级：并行工具、自适应轮数、结构化压缩、checkpoint 续跑、子代理治理、工具懒加载、MCP 客户端、重试、记忆/待办、规则文件、会话分叉/回滚',
        '能力增强：精确编辑、Git、TypeScript/PostCSS 检查、Word 结构化编辑、PDF 合并拆分重排水印、Readability 抓取、搜索 API、文件内容 FTS、CLI、插队、思考强度',
        '竞品本地核心功能：工作区信任/受限模式、仓库地图、只读角色子代理、规格契约、会话导出导入、@引用与上下文预算、目标模式/心跳、worktree、按角色模型路由、项目知识库',
        '移除未成熟的插件清单/示例插件入口；扩展能力统一由 MCP 客户端 + 本地 Skills/斜杠命令/hooks 承担（受工作区信任门禁保护）',
      ],
      itemsEn: [
        'Security & data integrity: local token + Host/Origin checks, sensitive-file/path sandbox, default-deny approvals, config isolation, full emergency stop, SSRF/XSS protections',
        'Kernel upgrades: parallel tools, adaptive rounds, structured compression, checkpoint/resume, subagent governance, lazy tools, MCP client, retries, memory/todo, rules files, session fork/rewind',
        'Capability upgrades: precise edit, Git, TypeScript/PostCSS checks, structured Word editing, PDF merge/split/watermark, Readability fetch, search APIs, file-content FTS, CLI, priority queue, thinking effort',
        'Local features from competitor research: workspace trust/restricted mode, repo map, read-only role subagents, spec contracts, session export/import, @refs & context budget, goal mode/heartbeat, worktree, per-role routing, knowledge base',
        'Removed immature plugin manifest/example-plugin entry points; extensions are now MCP client + local skills/slash commands/hooks behind workspace trust',
      ],
    },
    {
      version: '0.8.0',
      date: '2026-12-12',
      itemsZh: [
        '全新现代界面：暖白底、统一圆角与清晰层级，去除旧式边框和原生菜单，重做首屏“今天，想完成什么？”',
        '全新品牌标识：横版 wordmark、方形应用图标、FromAlpha 工作室署名；替换全部旧 logo 与图标',
        '重做启动动画与首屏加载体验；应用窗口改为无边框统一顶栏（品牌、更多菜单、最小化/最大化/关闭）并支持高 DPI',
        '首页按“开始任务并拿到成果”重构：能力状态、带材料/交付说明的示例任务、最近工作',
        '修复语言词典重复导致的英文覆盖中文问题；补齐 plan/approval/ask/stats/home 等中英文案',
        '新增带自有安装界面与动画的 Windows 安装包，并对 EXE/安装包做代码签名（自签名，如实说明信任限制）',
      ],
      itemsEn: [
        'Modern UI overhaul: warm neutral palette, unified radii and hierarchy; removed legacy frame/native menu; new “What do you want to accomplish today?” home',
        'New brand assets: horizontal wordmark, square app icon, FromAlpha studio credit; all legacy logos/icons replaced',
        'New startup animation and loading experience; borderless unified window header (brand, more menu, min/max/close) with high-DPI support',
        'Home rebuilt around starting a task and receiving deliverables: capability states, example tasks with required input/deliverables, recent work',
        'Fixed i18n duplicate-key issue that let English override Chinese; completed plan/approval/ask/stats/home strings',
        'Windows installer with its own UI and animation; EXE and installer code-signed with a self-signed certificate (trust caveat documented)',
      ],
    },
    {
      version: '0.7.0',
      date: '2026-12-11',
      itemsZh: [
        "Computer Use 强化：窗口枚举/聚焦/置顶、窗口截图（PrintWindow 防遮挡）、UIA 控件树、OCR 文字坐标定位、单击/双击/右键/拖拽/滚轮/键盘输入、等待窗口、操作日志、急停与黑名单",
        "网页自动化强化：等待元素/文字、文件上传、下载保存、标签页新建/切换/关闭",
        "图片编辑增强：亮度/对比度/饱和度/色相/伽马/色温、模糊/锐化/阈值、裁剪旋转、文字/形状箭头标注、图层合成、拼图、边框、批量处理",
        "视频剪辑增强：变速、倒放、旋转翻转、淡入淡出、图片序列转视频、自动字幕（语音转写→SRT→烧录）、多段拼接",
        "文档编辑：Word/Excel/PPT/文本查找替换、批量替换、出现次数统计（生成副本不覆盖原件）",
        "代码工程：项目级搜索替换（预览/写入）、批量语法检查、文件树与统计；ANCHOR/运行/预览/打包继续可用",
      ],
      itemsEn: [
        "Computer Use: window list/focus/topmost, occlusion-safe PrintWindow capture, UIA tree, OCR text coordinates, click/double/right/drag/scroll/keyboard, wait-window, action log, emergency stop and blacklist",
        "Web automation: wait for elements/text, file upload, download saving, tab new/switch/close",
        "Image editing: brightness/contrast/saturation/hue/gamma/temperature, blur/sharpen/threshold, crop/rotate, text/shape annotations, layers, collage, border, batch",
        "Video editing: speed, reverse, rotate/flip, fade, images-to-video, auto subtitles (speech-to-SRT burn-in), concat",
        "Document editing: find & replace for Word/Excel/PPT/text, batch replace, occurrence count (copies, originals preserved)",
        "Code projects: project-wide search/replace (preview/apply), batch syntax check, file tree and stats; ANCHOR/run/preview/package remain available",
      ],
    },
    {
      version: '0.6.0',
      date: '2026-12-11',
      itemsZh: [
        "媒体能力：视频编辑（裁剪/拼接/转码/抽帧/提取音轨）、图片编辑、音频编辑",
        "媒体理解：看图片、看视频（关键帧+音轨转写）、听音频（语音转写）",
        "媒体生成：生图、生视频、生语音（设置页「媒体 API」可配置，OpenAI 兼容优先）",
        "聊天支持上传视频/音频并内嵌预览播放；内置 ffmpeg/ffprobe/sharp",
      ],
      itemsEn: [
        "Media: video editing (trim/concat/transcode/frames/audio extraction), image editing, audio editing",
        "Media understanding: image description, video analysis (frames + audio transcript), audio transcription",
        "Media generation: image, video and speech with configurable media APIs",
        "Video/audio upload with in-app playback; bundled ffmpeg/ffprobe/sharp",
      ],
    },
    {
      version: '0.5.0',
      date: '2026-12-11',
      itemsZh: [
        "跨对话长期记忆与本地 SQLite FTS 检索",
        "本地技能/斜杠命令/hooks、CLI 与 HTTP API（/api/public/run）",
        "定时任务、全局统计接口、权限矩阵接口与设置面板",
        "每轮自动自检/反幻觉检查；上下文自动压缩/摘要",
      ],
      itemsEn: [
        "Cross-conversation long-term memory and local SQLite FTS search",
        "Plugin system basics, CLI (node cli.js) and HTTP API (/api/public/run)",
        "Scheduled tasks, global stats, permission matrix API and settings panel",
        "Automatic self-check/anti-hallucination per turn; automatic context compression/summary",
      ],
    },
    {
      version: '0.4.0',
      date: '2026-12-11',
      itemsZh: [
        "代码工程：代码文件读写/语法检查/预览/本地运行/项目打包，ANCHOR.md 自动生成",
        "Computer Use 基础：截图、鼠标键盘输入、急停、窗口黑名单",
        "后台任务：启动/状态/日志/取消；子智能体并行执行并汇总",
      ],
      itemsEn: [
        "Code projects: write/check/preview/run/package code files; auto-generated ANCHOR.md",
        "Computer Use basics: screenshots, mouse/keyboard input, emergency stop, window blacklist",
        "Background tasks: run/status/logs/cancel; parallel sub-agents with aggregated results",
      ],
    },
    {
      version: '0.3.0',
      date: '2026-12-11',
      itemsZh: [
        "P0 工作台底座：D:/WH workspace + memory 体系，每个对话独立产出/上传目录",
        "长任务判定 + 锚点计划（先规划后执行，可编辑/批准/取消）",
        "审批系统（AutoApprove/AskUser/插话排队）；多 API + 模型/思考强度选择",
        "底部统计（轮次/步骤/缓存/Token/上下文）、轨迹记录、SQLite 本地检索、上下文压缩",
      ],
      itemsEn: [
        "P0 workbench: D:/WH workspace + memory, per-conversation artifact/upload folders",
        "Long-task detection and anchor plans (plan first, editable/approvable)",
        "Approvals (AutoApprove/AskUser/message queue); multi-API with per-chat model/thinking effort",
        "Footer stats (turns/steps/cache/tokens/context), trajectory, SQLite local search, context compression",
      ],
    },
    {
      version: '0.2.0',
      date: '2026-12-09',
      itemsZh: [
        "品牌升级为 aegis（FromAlpha 工作室），支持中英双语界面",
        "文件库改为右侧边栏，侧边栏/右侧面板宽度可拖动调整",
        "内置实时浏览器面板：画面实时投屏，支持鼠标/键盘随时人工接管",
        "Logo 加大，设置-关于改为版权声明、作者、制作日期、版本日志与鸣谢",
        "EXE 改为内嵌应用窗口（WebView2）启动，不再跳转默认浏览器；修复“打开界面”打不开的问题",
      ],
      itemsEn: [
        "Rebranded as aegis by FromAlpha, with Chinese/English UI",
        "File library moved to a right sidebar; sidebar and panel widths are draggable",
        "Built-in live browser panel with real-time screen streaming and mouse/keyboard takeover",
        "Larger logo; About now shows copyright, author, release date, changelog and credits",
        "EXE now opens a native app window (WebView2) instead of the default browser; fixed the broken “Open” button",
      ],
    },
    {
      version: '0.1.0',
      date: '2026-12-09',
      itemsZh: [
        "首版：对话、文档生成/预览/编辑、网页抓取与浏览器自动化、EXE 便携版",
        "支持 Word/Excel/PPT/PDF/HTML/Markdown 等格式，扫描件 OCR",
        "11 家模型服务商预设，本地数据与密钥保护",
      ],
      itemsEn: [
        "Initial release: chat, document generation/preview/edit, web fetch and browser automation, portable EXE",
        "Word/Excel/PPT/PDF/HTML/Markdown support, OCR for scanned files",
        "11 provider presets, local data and API key protection",
      ],
    },
  ],
};

ensureDataDirs();
getAuthToken();
const app = express();
app.disable('x-powered-by');
app.use(hostGuard);
app.use((req, res, next) => {
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});
app.use(express.json({ limit: '10mb', verify: (req, res, buf) => { try { req.rawBody = Buffer.from(buf); } catch { /* ignore */ } } }));
app.use(pageCookie);
// 远程配对页（v0.9.6）：一次性配对码换 Cookie；必须在 apiAuth 之前
app.get('/pair', async (req, res, next) => {
  try {
    if (isSafeMode()) {
      res.status(403).type('text/plain; charset=utf-8').send('安全模式已禁用远程配对；设置 AEGIS_SAFE_MODE=0 并显式开启远程访问后才可用');
      return;
    }
    const code = String(req.query.code || '');
    const r = redeemPairing(code, { ip: req.ip || req.socket?.remoteAddress || '' });
    if (!r.ok) {
      res.status(401).type('html').send(`<!doctype html><meta charset="utf-8"><title>aegis 配对</title><body style="font-family:sans-serif;padding:24px"><h2>配对失败</h2><p>${String(r.error).replace(/[<>&]/g, '')}</p><p>请在本机 aegis 重新生成配对码（CLI: node cli.js remote 或 POST /api/remote/pairing）。</p></body>`);
      return;
    }
    // P0-2：配对签发独立、短期、可吊销的 editor/viewer 会话令牌；绝不复用本机 admin 主令牌
    const pairRole = ['viewer', 'editor'].includes(String(r.role || '')) ? r.role : 'editor';
    const pairTtlMs = Math.max(5 * 60 * 1000, Math.min(24 * 3600 * 1000, Number(r.ttlMs) || 8 * 3600 * 1000));
    const issued = await createAccessToken({ name: 'pairing-' + (r.jti || Date.now().toString(36)), role: pairRole, ttlMs: pairTtlMs, projectIds: Array.isArray(r.projectIds) ? r.projectIds : [] });
    res.setHeader('Set-Cookie', sessionCookie(issued.token, { secure: Boolean(isRemoteAccessEnabled() || req.secure), maxAgeSec: Math.floor(pairTtlMs / 1000) }));
    res.redirect(302, '/');
  } catch (err) { next(err); }
});
// 只读分享页（v0.9.6）：显式创建的 token 链接，不需要本机令牌；支持会话/文本/workspace 文件
app.get('/s/:token', async (req, res, next) => {
  try {
    const rec = await getShare(req.params.token);
    if (!rec) return res.status(404).type('text/plain; charset=utf-8').send('分享不存在或已撤销');
    if (rec.expired) return res.status(410).type('text/plain; charset=utf-8').send('分享已过期');
    // P1-2：分享页位于应用同源，禁止脚本执行；HTML 文件强制下载
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; sandbox");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    if (rec.kind === 'text') {
      res.type('html; charset=utf-8').send(`<!doctype html><meta charset="utf-8"><title>${esc(rec.title || '分享')}</title><body style="font-family:system-ui,sans-serif;max-width:800px;margin:24px auto;line-height:1.7"><h1>${esc(rec.title || '分享')}</h1><pre style="white-space:pre-wrap;font-family:inherit">${esc(rec.text)}</pre></body>`);
      return;
    }
    if (rec.kind === 'file') {
      const abs = path.resolve(WORKSPACE_DIR, rec.path);
      if (!abs.startsWith(path.resolve(WORKSPACE_DIR) + path.sep)) return res.status(400).json({ error: '非法路径' });
      let buf; try { buf = await fsp.readFile(abs); } catch { return res.status(404).send('文件不存在'); }
      const ext = path.extname(abs).toLowerCase();
      const types = { '.txt': 'text/plain; charset=utf-8', '.md': 'text/markdown; charset=utf-8', '.json': 'application/json', '.html': 'text/html; charset=utf-8', '.csv': 'text/csv; charset=utf-8', '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation' };
      const active = ['.html', '.htm', '.xhtml', '.svg'].includes(ext);
      res.setHeader('Content-Type', active ? 'text/plain; charset=utf-8' : (types[ext] || 'application/octet-stream'));
      res.setHeader('Content-Disposition', `${active ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(path.basename(abs))}`);
      if (active) res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      res.send(buf);
      return;
    }
    if (rec.kind === 'context') {
      const c = rec.context || {};
      const goal = c.goal ? `<section><h2>目标</h2><pre style="white-space:pre-wrap">${esc(JSON.stringify(c.goal, null, 2))}</pre></section>` : '';
      const msgs = (c.messages || []).map((m) => `<div style="margin:10px 0;padding:8px 12px;border-radius:8px;background:${m.role === 'user' ? '#eef2ff' : '#f8fafc'};white-space:pre-wrap"><b>${esc(m.role)}</b><br>${esc(String(m.content || '').slice(0, 8000))}</div>`).join('');
      const evs = (c.events || []).map((e) => `<li>#${esc(e.seq)} ${esc(e.event)}：${esc(String(e.content || '').slice(0, 500))}</li>`).join('');
      res.type('html; charset=utf-8').send(`<!doctype html><meta charset="utf-8"><title>${esc(rec.title || c.title || '上下文分享')}</title><meta name="robots" content="noindex"><body style="font-family:system-ui,sans-serif;max-width:860px;margin:24px auto;line-height:1.7"><h1>${esc(rec.title || c.title || '上下文分享')}</h1><p>快照时间：${new Date(c.generatedAt || 0).toISOString()}；消息 ${(c.messages || []).length}；事件 ${(c.events || []).length}</p>${c.summary ? `<section><h2>摘要</h2><pre style="white-space:pre-wrap">${esc(c.summary)}</pre></section>` : ''}${goal}<section><h2>消息</h2>${msgs || '<p>（无）</p>'}</section><section><h2>事件</h2><ul>${evs || '<li>（无）</li>'}</ul></section></body>`);
      return;
    }
    const conv = await store.getConversation(rec.conversationId);
    const lines = (conv.messages || []).map((m) => `<div style="margin:12px 0;padding:10px 14px;border-radius:10px;background:${m.role === 'user' ? '#eef2ff' : '#f8fafc'};white-space:pre-wrap"><b>${m.role === 'user' ? '用户' : 'aegis'}</b><br>${esc(String(m.content || '').slice(0, 20000))}</div>`).join('');
    res.type('html; charset=utf-8').send(`<!doctype html><meta charset="utf-8"><title>${esc(rec.title || conv.title || '分享会话')}</title><meta name="robots" content="noindex"><body style="font-family:system-ui,sans-serif;max-width:860px;margin:24px auto;line-height:1.7"><h1>${esc(rec.title || conv.title || '分享会话')}</h1>${lines}</body>`);
  } catch (err) { next(err); }
});
// 签名 webhook 入口（P2）：不依赖本机会话令牌，但必须通过 HMAC-SHA256 + 时间戳窗口校验
const webhookReplayGuard = new Map(); // signature -> expiresAt
const webhookDedupeGuard = new Map(); // webhook:name:dedupeValue -> expiresAt
app.post('/api/hooks/:name', async (req, res, next) => {
  try {
    const name = String(req.params.name || '');
    const hook = getWebhook(name);
    if (!hook || hook.enabled === false) return res.status(404).json({ ok: false, error: 'webhook 不存在或已停用' });
    const raw = req.rawBody || Buffer.from(JSON.stringify(req.body || {}), 'utf8');
    const signature = String(req.headers['x-wh-signature'] || '');
    const timestamp = String(req.headers['x-wh-timestamp'] || '');
    const verdict = verifyWebhookSignature(hook.secret, raw, { signature, timestamp });
    if (!verdict.ok) return res.status(401).json({ ok: false, error: 'webhook 签名校验失败：' + verdict.reason });
    const replayKey = `${name}:${verdict.signature}:${verdict.timestamp}`;
    const now = Date.now();
    for (const [k, exp] of webhookReplayGuard) if (exp <= now) webhookReplayGuard.delete(k);
    if (verdict.signature && webhookReplayGuard.has(replayKey)) return res.status(409).json({ ok: false, error: '重复的 webhook 投递（相同签名在重放窗口内已处理）' });
    if (verdict.signature) webhookReplayGuard.set(replayKey, now + 6 * 60 * 1000);
    const payload = req.body && typeof req.body === 'object' ? req.body : {};
    if (hook.dedupeField && payload[hook.dedupeField] !== undefined) {
      const dv = String(payload[hook.dedupeField]);
      const dk = `${name}:${dv}`;
      for (const [k, exp] of webhookDedupeGuard) if (exp <= now) webhookDedupeGuard.delete(k);
      const last = webhookDedupeGuard.get(dk);
      if (last && last > now) return res.json({ ok: true, webhook: name, event: hook.event, deduped: true, skipped: true, message: '重复投递按 dedupeField 去重，未再次触发' });
      webhookDedupeGuard.set(dk, now + 60 * 1000);
    }
    const result = await schedulerKernel.emitEvent(hook.event, payload);
    res.json({ ok: true, webhook: name, event: hook.event, listeners: result.listeners, triggered: result.triggered, deduped: result.deduped || [] });
  } catch (err) { next(err); }
});
// 本地站点静态托管（发布后的静态文件；不经过 /api 鉴权；远程访问需配对/令牌）
app.use('/sites', (req, res, next) => {
  // P1-2：静态站点不与应用同源执行脚本；强制 sandbox CSP；HTML 强制下载
  res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; sandbox");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (/\.html?$/i.test(String(req.path || ''))) res.setHeader('Content-Disposition', 'attachment');
  next();
}, express.static(sitesDir(), { index: 'index.html', maxAge: 0 }));
// MCP Streamable HTTP（v0.9.8+）：需要令牌/已配对 Cookie；默认只读，写模式用 WH_MCP_HTTP_MODE=write|all 显式开启（建议仅本机）
app.use('/mcp', apiAuth, async (req, res) => {
  try {
    const mode = ['read', 'write', 'all'].includes(String(process.env.WH_MCP_HTTP_MODE || '')) ? String(process.env.WH_MCP_HTTP_MODE) : 'read';
    if (mode !== 'read' && req.auth?.role === 'viewer') { res.status(403).json({ error: 'viewer 令牌只能使用只读 MCP' }); return; }
    await handleMcpHttp(req, res, { mode });
  } catch (err) {
    if (!res.headersSent) res.status(500).json({ error: 'MCP HTTP 处理失败：' + String(err?.message || err) });
  }
});
app.use('/api', originGuard, apiAuth);
app.use('/api', (req, res, next) => {
  if (!isMaintenance()) return next();
  const p = String(req.path || ''); if (p === '/maintenance' || p === '/backup/restore' || ['GET', 'HEAD', 'OPTIONS'].includes(String(req.method || '').toUpperCase())) return next();
  res.status(503).json({ error: '维护模式中：正在恢复备份/升级，写操作暂时不可用', code: 'MAINTENANCE' });
});

// P0-04：所有会话写路由共用 withConversationLock（取消/队列除外，避免阻塞取消）；agent turn 自己也在锁内
app.use('/api/conversations/:id', async (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (!/^c_[A-Za-z0-9]+$/.test(String(req.params.id || ''))) return next();
  if (/^\/(cancel|queue)(\/|$)/.test(req.path)) return next();
  try {
    await store.withConversationLock(req.params.id, () => new Promise((resolve) => {
      let settled = false;
      const done = () => { if (settled) return; settled = true; res.off('finish', done); res.off('close', done); resolve(); };
      res.once('finish', done); res.once('close', done);
      next();
    }));
  } catch (err) { next(err); }
});

// ───────────────────────────── 静态资源 ─────────────────────────────

app.use(express.static(PUBLIC_DIR, { index: 'index.html', maxAge: 0 }));
// 前端使用的两个第三方库（从 node_modules 直接提供，无需 CDN）
app.use('/vendor/markdown-it', express.static(path.join(ROOT, 'node_modules/markdown-it'), { maxAge: 0 }));
app.use('/vendor/pdfjs', express.static(path.join(ROOT, 'node_modules/pdfjs-dist'), { maxAge: 0 }));
app.use('/vendor/three', express.static(path.join(ROOT, 'node_modules/three'), { maxAge: 0 }));
app.use('/vendor/axe', express.static(path.join(ROOT, 'node_modules/axe-core'), { maxAge: 0 }));

// ───────────────────────────── 上传配置 ─────────────────────────────

const ALLOWED_UPLOAD_EXT = new Set([
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.csv', '.txt', '.md', '.markdown',
  '.html', '.htm', '.json', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.rtf', '.xml', '.log',
  '.mp4', '.mov', '.webm', '.mkv', '.avi', '.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac',
]);
const MAX_UPLOAD_BYTES = 500 * 1024 * 1024;

/** 修复中文文件名被当成 latin1 解码导致的乱码 */
function decodeOriginalName(name) {
  const raw = String(name || '');
  try {
    const utf8 = Buffer.from(raw, 'latin1').toString('utf8');
    if (!utf8.includes('\uFFFD')) return utf8;
  } catch {
    /* ignore */
  }
  return raw;
}

async function uploadScopeFor(req) {
  const id = String(req.query.conversationId || req.headers['x-conversation-id'] || '').trim();
  if (!/^c_[a-zA-Z0-9]+$/.test(id)) return '';
  try { const conv = await store.getConversation(id); return String(conv.projectRoot || `sessions/${id}`); } catch { return ''; }
}
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    uploadScopeFor(req).then((scope) => {
      const dir = scope ? path.join(UPLOADS_DIR, scope) : UPLOADS_DIR;
      return fsp.mkdir(dir, { recursive: true }).then(() => cb(null, dir));
    }).catch((err) => cb(err));
  },
  filename: (req, file, cb) => {
    const originalName = decodeOriginalName(file.originalname);
    const ext = path.extname(originalName).toLowerCase();
    const base = sanitizeFilename(path.basename(originalName, ext), 'file').slice(0, 60);
    cb(null, `${Date.now()}_${crypto.randomBytes(3).toString('hex')}_${base}${ext}`);
  },
});
const upload = multer({
  storage,
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 10 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(decodeOriginalName(file.originalname)).toLowerCase();
    if (!ALLOWED_UPLOAD_EXT.has(ext)) {
      cb(new HttpError(415, `不支持的上传类型：${ext || '未知格式'}`));
      return;
    }
    cb(null, true);
  },
});

// ───────────────────────────── 基础接口 ─────────────────────────────

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    version: VERSION,
    name: APP_NAME,
    browserAvailable: Boolean(findBrowserExecutable()),
    office: process.platform === 'win32',
  });
});

app.get('/api/providers', (req, res) => {
  res.json({ providers: listProviders() });
});

// 多 API 配置管理（P0）
function maskKey(key) {
  const k = String(key || '');
  if (!k) return '';
  if (k.length <= 8) return '****';
  return k.slice(0, 3) + '****' + k.slice(-4);
}
app.get('/api/apis', (req, res) => {
  const cfg = loadConfig();
  res.json({ ok: true, apis: (cfg.apis || []).map((a) => ({ ...a, apiKey: undefined, apiKeyMasked: maskKey(a.apiKey), hasApiKey: Boolean(a.apiKey) })) });
});
app.post('/api/apis', async (req, res, next) => {
  try {
    const body = req.body || {};
    if (!body.name || !body.baseUrl || !body.model) throw new HttpError(400, '需要 name、baseUrl、model');
    const cfg = loadConfig();
    const apis = Array.isArray(cfg.apis) ? cfg.apis.slice() : [];
    const id = String(body.id || 'api_' + Date.now().toString(36));
    const idx = apis.findIndex((a) => a.id === id);
    const record = {
      id,
      name: String(body.name).slice(0, 80),
      provider: body.provider || 'custom',
      protocol: body.protocol === 'anthropic' ? 'anthropic' : 'openai',
      baseUrl: String(body.baseUrl).trim(),
      model: String(body.model).trim(),
      models: Array.isArray(body.models) ? body.models : [],
      contextWindow: Number(body.contextWindow) || 128000,
      apiKey: typeof body.apiKey === 'string' && body.apiKey ? body.apiKey : (idx >= 0 ? apis[idx].apiKey : ''),
      updatedAt: Date.now(),
    };
    if (idx >= 0) apis[idx] = { ...apis[idx], ...record }; else apis.push(record);
    await saveConfig({ apis });
    res.json({ ok: true, id });
  } catch (err) {
    next(err);
  }
});
app.post('/api/apis/:id/activate', async (req, res, next) => {
  try {
    const cfg = loadConfig();
    const api = (cfg.apis || []).find((a) => a.id === req.params.id);
    if (!api) throw new HttpError(404, 'API 配置不存在');
    await saveConfig({ llm: { provider: api.provider || 'custom', protocol: api.protocol === 'anthropic' ? 'anthropic' : 'openai', baseUrl: api.baseUrl, apiKey: api.apiKey, model: api.model } });
    const nextCfg = getPublicConfig({ unlocked: isUnlocked(req) });
    res.json({ ok: true, llm: nextCfg.llm });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/apis/:id', async (req, res, next) => {
  try {
    const cfg = loadConfig();
    const apis = (cfg.apis || []).filter((a) => a.id !== req.params.id);
    await saveConfig({ apis });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// 品牌 / 关于页信息（版权、作者、版本日志、鸣谢）
app.get('/api/meta', (req, res) => {
  res.json(APP_META);
});

// Webhook 管理（需本机令牌/Cookie）
// 连接器/通知渠道管理（v0.9.6）
app.get('/api/connectors', async (req, res, next) => {
  try { res.json({ ok: true, connectors: await listConnectors(), types: connectorTypes() }); } catch (err) { next(err); }
});
app.post('/api/connectors', async (req, res, next) => {
  try {
    const b = req.body || {};
    const c = await upsertConnector(b.name, { type: b.type, config: b.config || b, enabled: b.enabled, description: b.description });
    res.json({ ok: true, connector: c });
  } catch (err) { next(err); }
});
app.delete('/api/connectors/:name', async (req, res, next) => {
  try {
    const r = await removeConnector(req.params.name);
    if (!r.ok) return res.status(404).json(r);
    res.json(r);
  } catch (err) { next(err); }
});
app.post('/api/connectors/:name/test', async (req, res, next) => {
  try {
    const r = await sendConnector(req.params.name, { text: String(req.body?.text || 'aegis 连接器测试消息'), subject: String(req.body?.subject || 'aegis 测试') });
    res.json({ ok: true, result: r });
  } catch (err) { next(err); }
});

// GitHub/GitLab 代码托管配置（token 掩码；写入 DATA_DIR/code-hosts.json）
app.get('/api/code-hosts', async (req, res, next) => {
  try { res.json({ ok: true, hosts: await listCodeHosts() }); } catch (err) { next(err); }
});
app.post('/api/code-hosts', async (req, res, next) => {
  try {
    const b = req.body || {};
    const h = await setCodeHost(b.name, { type: b.type, token: b.token, apiBase: b.apiBase, repo: b.repo });
    res.json({ ok: true, host: h });
  } catch (err) { next(err); }
});
app.delete('/api/code-hosts/:name', async (req, res, next) => {
  try { const ok = await removeCodeHost(req.params.name); if (!ok) return res.status(404).json({ ok: false, error: '不存在' }); res.json({ ok: true }); } catch (err) { next(err); }
});

// 主动助理 Heartbeat 与 IM 通道（v0.9.6）
app.get('/api/heartbeat', async (req, res, next) => { try { res.json({ ok: true, ...(await heartbeatStatus()) }); } catch (err) { next(err); } });
app.post('/api/heartbeat', async (req, res, next) => {
  try {
    const b = req.body || {};
    const prev = loadConfig().assistant?.heartbeat || {};
    const next = { enabled: b.enabled !== undefined ? Boolean(b.enabled) : Boolean(prev.enabled), everyMin: b.everyMin !== undefined ? Number(b.everyMin) : (prev.everyMin || 30), prompt: b.prompt !== undefined ? String(b.prompt) : (prev.prompt || ''), channel: b.channel !== undefined ? String(b.channel) : (prev.channel || '') };
    await saveConfig({ assistant: { heartbeat: next } });
    const applied = await applyHeartbeat();
    res.json({ ok: true, applied, status: await heartbeatStatus() });
  } catch (err) { next(err); }
});
app.get('/api/channels/status', (req, res) => res.json({ ok: true, ...channelStatus() }));
app.post('/api/channels/telegram', async (req, res, next) => {
  try {
    const b = req.body || {};
    const prev = loadConfig().channels?.telegram || {};
    const next = {
      enabled: b.enabled !== undefined ? Boolean(b.enabled) : Boolean(prev.enabled),
      botToken: b.botToken !== undefined && String(b.botToken) && !/^\S{3}\*{4}\S{3}$/.test(String(b.botToken)) ? String(b.botToken) : (prev.botToken || ''),
      allowedChatIds: Array.isArray(b.allowedChatIds) ? b.allowedChatIds.map(String) : (prev.allowedChatIds || []),
      apiBase: b.apiBase !== undefined ? String(b.apiBase) : (prev.apiBase || 'https://api.telegram.org'),
      pollMs: b.pollMs !== undefined ? Number(b.pollMs) : (prev.pollMs || 3000),
    };
    await saveConfig({ channels: { telegram: next } });
    const started = await startChannels();
    res.json({ ok: true, started, status: channelStatus() });
  } catch (err) { next(err); }
});

// 安全扫描（v0.9.6）
app.get('/api/security/scan', async (req, res, next) => {
  try { const r = await securityScan({ scope: req.query.scope === 'code' ? 'code' : 'workspace', maxFiles: req.query.maxFiles }); res.json({ ok: true, ...r.data, result: r.result }); } catch (err) { next(err); }
});

// 统一 durable 任务观测（v0.9.19+）
app.get('/api/durable/tasks', async (req, res, next) => {
  try { res.json({ ok: true, tasks: await listDurableTasks({ kind: req.query.kind || '', status: req.query.status || '', conversationId: req.query.conversationId || '', scheduleId: req.query.scheduleId || '', limit: req.query.limit }) }); } catch (err) { next(err); }
});
app.get('/api/durable/tasks/:id', async (req, res, next) => {
  try { const t = await getDurableTask(req.params.id); if (!t) return res.status(404).json({ ok: false, error: '任务不存在' }); res.json({ ok: true, task: t }); } catch (err) { next(err); }
});
app.post('/api/durable/tasks/recover', async (req, res, next) => {
  try { const r = await recoverInterruptedTasks({ all: req.body?.all === true, staleMs: Number(req.body?.staleMs) || undefined }); res.json({ ok: true, ...r }); } catch (err) { next(err); }
});
app.get('/api/durable/summary', async (req, res, next) => { try { res.json({ ok: true, ...(await durableTaskSummary()) }); } catch (err) { next(err); } });
// 1.0 单窗口 MVP：/api/tasks 与 /api/artifacts（复用 durable task，不建第二张任务表）
app.post('/api/tasks', requireCapability('chat.run'), async (req, res, next) => {
  try {
    const b = req.body || {};
    if (b.conversationId) {
      const c = await store.getConversation(b.conversationId).catch(() => null);
      if (c && !(await conversationProjectAllowed(req, c))) return res.status(403).json({ ok: false, error: '无权访问该会话所属项目', code: 'FORBIDDEN_PROJECT' });
    }
    const task = await createDurableTask({ kind: b.kind || 'agent_turn', conversationId: b.conversationId || '', inputs: b.inputs || {}, idempotencyKey: b.idempotencyKey || '', tags: Array.isArray(b.tags) ? b.tags : [] });
    res.json({ ok: true, task });
  } catch (err) { next(err); }
});
app.post('/api/tasks/:id/retry', requireCapability('chat.run'), async (req, res, next) => {
  try {
    const t = await getDurableTask(req.params.id);
    if (!t) return res.status(404).json({ ok: false, error: '任务不存在' });
    if (t.conversationId) {
      const c = await store.getConversation(t.conversationId).catch(() => null);
      if (c && !(await conversationProjectAllowed(req, c))) return res.status(403).json({ ok: false, error: '无权重试该任务所属项目', code: 'FORBIDDEN_PROJECT' });
    }
    const r = await retryDurableTask(t.id);
    if (!r.ok) return res.status(400).json(r);
    if (t.conversationId) { try { recordEvent(t.conversationId, 'task_retry', { taskId: t.id, newTaskId: r.task.id, resumed: Boolean(r.resumed) }); } catch { /* ignore */ } }
    res.json(r);
  } catch (err) { next(err); }
});
app.get('/api/tasks', async (req, res, next) => {
  try {
    const tasks = await listDurableTasks({ status: req.query.status || '', conversationId: req.query.conversationId || '', scheduleId: req.query.scheduleId || '', limit: req.query.limit || 100 });
    const visible = [];
    for (const t of tasks) {
      if (t.conversationId && req.auth && req.auth.role !== 'admin' && req.auth.kind !== 'local') {
        try { const c = await store.getConversation(t.conversationId); if (!(await conversationProjectAllowed(req, c))) continue; } catch { /* keep if conversation missing */ }
      }
      visible.push(t);
    }
    res.json({ ok: true, tasks: visible });
  } catch (err) { next(err); }
});
app.get('/api/tasks/:id', async (req, res, next) => {
  try {
    const t = await getDurableTask(req.params.id);
    if (!t) return res.status(404).json({ ok: false, error: '任务不存在' });
    if (t.conversationId && req.auth && req.auth.role !== 'admin' && req.auth.kind !== 'local') {
      const c = await store.getConversation(t.conversationId).catch(() => null);
      if (c && !(await conversationProjectAllowed(req, c))) return res.status(403).json({ ok: false, error: '无权访问该任务所属项目', code: 'FORBIDDEN_PROJECT' });
    }
    res.json({ ok: true, task: t });
  } catch (err) { next(err); }
});
app.post('/api/tasks/:id/cancel', requireCapability('chat.run'), async (req, res, next) => {
  try {
    const t = await getDurableTask(req.params.id);
    if (!t) return res.status(404).json({ ok: false, error: '任务不存在' });
    if (t.conversationId) {
      const c = await store.getConversation(t.conversationId).catch(() => null);
      if (c && !(await conversationProjectAllowed(req, c))) return res.status(403).json({ ok: false, error: '无权取消该任务所属项目', code: 'FORBIDDEN_PROJECT' });
      const ctrl = activeTurnControllers.get(t.conversationId);
      if (ctrl) { try { ctrl.abort(new Error('用户取消任务')); } catch { /* ignore */ } }
    }
    const done = await finishDurableTask(t.id, 'cancelled', { error: '用户取消' }).catch((err) => ({ error: String(err?.message || err) }));
    res.json({ ok: true, task: done && done.id ? done : await getDurableTask(t.id) });
  } catch (err) { next(err); }
});
app.get('/api/artifacts', async (req, res, next) => {
  try {
    let tasks;
    if (req.query.taskId) { const t = await getDurableTask(req.query.taskId); tasks = t ? [t] : []; }
    else tasks = await listDurableTasks({ limit: 200 });
    const artifacts = [];
    const seen = new Set();
    for (const t of tasks) {
      for (const f of Array.isArray(t.outputs?.files) ? t.outputs.files : []) {
        const p = typeof f === 'string' ? f : f?.path;
        if (!p || seen.has(p)) continue;
        seen.add(p);
        artifacts.push({ taskId: t.id, conversationId: t.conversationId || '', path: p, name: p.split('/').pop(), source: 'task', status: t.status, updatedAt: t.updatedAt || 0 });
      }
    }
    res.json({ ok: true, artifacts: artifacts.slice(0, 100) });
  } catch (err) { next(err); }
});


// 用量与成本（v0.9.11+）
app.get('/api/usage/summary', async (req, res, next) => {
  try { res.json(await summarizeUsage({ days: req.query.days })); } catch (err) { next(err); }
});
app.post('/api/usage/config', async (req, res, next) => {
  try { const usage = await updateUsageConfig(req.body || {}); res.json({ ok: true, usage }); } catch (err) { next(err); }
});

// Agent 评测（v0.9.8+）
app.post('/api/eval/run', async (req, res, next) => {
  try {
    const b = req.body || {};
    const r = await runEvalSuite({ suite: b.suite, suitePath: b.suitePath, autoApprove: b.autoApprove === true, timeoutMs: b.timeoutMs, maxTasks: b.maxTasks });
    res.json(r);
  } catch (err) { next(err); }
});

// 本地站点管理（v0.9.6）
app.get('/api/sites', async (req, res, next) => { try { res.json({ ok: true, sites: await listSites() }); } catch (err) { next(err); } });
app.post('/api/sites', async (req, res, next) => { try { const r = await publishSite(req.body || {}); const base = `${req.protocol}://${req.headers.host || ''}`; res.json({ ok: true, ...r, fullUrl: base + r.url }); } catch (err) { next(err); } });
app.delete('/api/sites/:name', async (req, res, next) => { try { const ok = await removeSite(req.params.name); if (!ok) return res.status(404).json({ ok: false, error: '不存在' }); res.json({ ok: true }); } catch (err) { next(err); } });

// 项目上下文（v0.9.6；v0.9.10+ 项目级令牌权限）
async function conversationProjectAllowed(req, conv) {
  if (!conv || !conv.projectId) return true;
  if (!req.auth || req.auth.kind === 'local' || req.auth.role === 'admin') return true;
  const p = await getProject(conv.projectId).catch(() => null);
  if (!p) return true;
  return canAccessProject(req.auth, p);
}
async function requireProjectAccess(req, res, projectId, { allowEmpty = true } = {}) {
  const id = String(projectId || '');
  if (!id) return true;
  const p = await getProject(id);
  if (!p) { res.status(404).json({ ok: false, error: '项目不存在' }); return false; }
  if (!canAccessProject(req.auth, p)) { res.status(403).json({ ok: false, error: '无权访问该项目', code: 'FORBIDDEN_PROJECT' }); return false; }
  return true;
}
// P1-3：所有 /api/conversations/:id* 路由统一走项目 ACL（search/export/import/batch-delete 单独处理）
app.use('/api/conversations/:id', async (req, res, next) => {
  try {
    const id = String(req.params.id || '');
    if (['search', 'export', 'import', 'batch-delete'].includes(id)) return next();
    if (!req.auth || req.auth.role === 'admin' || req.auth.kind === 'local') return next();
    let conv;
    try { conv = await store.getConversation(id); } catch { return next(); }
    if (!(await conversationProjectAllowed(req, conv))) return res.status(403).json({ ok: false, error: '无权访问该会话所属项目', code: 'FORBIDDEN_PROJECT' });
    return next();
  } catch { return next(); }
});
app.get('/api/projects', async (req, res, next) => {
  try {
    const all = await listProjects();
    res.json({ ok: true, projects: all.filter((p) => canAccessProject(req.auth, p)) });
  } catch (err) { next(err); }
});
app.post('/api/projects', async (req, res, next) => {
  try {
    const b = req.body || {};
    const auth = req.auth || {};
    if (auth.kind !== 'local' && auth.role !== 'admin') {
      const members = Array.isArray(b.members) ? b.members.map(String) : [];
      if (auth.name && !members.includes(auth.name)) members.push(auth.name);
      b.members = members;
      b.createdBy = auth.name || b.createdBy || '';
    }
    const p = await createProject(b);
    res.json({ ok: true, project: p });
  } catch (err) { next(err); }
});
app.patch('/api/projects/:id', async (req, res, next) => {
  try {
    if (!(await requireProjectAccess(req, res, req.params.id))) return;
    const p = await updateProject(req.params.id, req.body || {});
    res.json({ ok: true, project: p });
  } catch (err) { next(err); }
});
app.delete('/api/projects/:id', async (req, res, next) => {
  try {
    if (!(await requireProjectAccess(req, res, req.params.id))) return;
    const ok = await removeProject(req.params.id);
    if (!ok) return res.status(404).json({ ok: false, error: '不存在' });
    res.json({ ok: true });
  } catch (err) { next(err); }
});
app.post('/api/conversations/:id/project', async (req, res, next) => {
  try {
    let conv = null;
    try { conv = await store.getConversation(req.params.id); } catch { conv = null; }
    if (!conv) return res.status(404).json({ ok: false, error: '会话不存在' });
    if (!(await conversationProjectAllowed(req, conv))) return res.status(403).json({ ok: false, error: '无权访问该会话所属项目', code: 'FORBIDDEN_PROJECT' });
    const pid = String(req.body?.projectId || '');
    if (pid && !(await requireProjectAccess(req, res, pid))) return;
    const r = await setConversationProject(req.params.id, pid);
    res.json({ ok: true, ...r });
  } catch (err) { next(err); }
});

// OS 沙箱状态（v0.9.6）
app.get('/api/sandbox/status', (req, res) => { res.json({ ok: true, ...sandboxStatus() }); });

// 访问令牌/角色管理（admin）与审计导出（v0.9.6）
app.get('/api/access-tokens', async (req, res, next) => { try { res.json({ ok: true, tokens: await listAccessTokens() }); } catch (err) { next(err); } });
app.post('/api/access-tokens', async (req, res, next) => {
  try {
    const b = req.body || {};
    const r = await createAccessToken({ name: b.name, role: b.role || 'editor', ttlMs: b.ttlMs, requestLimitPerDay: b.requestLimitPerDay, projectIds: b.projectIds });
    res.json({ ok: true, ...r });
  } catch (err) { next(err); }
});
app.delete('/api/access-tokens/:id', async (req, res, next) => { try { const r = await revokeAccessToken(req.params.id); if (!r.ok) return res.status(404).json(r); res.json(r); } catch (err) { next(err); } });
app.get('/api/audit/export', async (req, res, next) => {
  try {
    const limit = Math.max(1, Math.min(5000, Number(req.query.limit) || 200));
    let lines = [];
    try { const raw = await fsp.readFile(auditLogPath(), 'utf8'); lines = raw.split('\n').filter(Boolean).slice(-limit); } catch { lines = []; }
    const events = lines.map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
    res.json({ ok: true, count: events.length, path: 'workspace/logs/computer-actions.jsonl', events });
  } catch (err) { next(err); }
});

// 子代理 / Agent Teams / 外部 Agent API（v0.9.6）
app.get('/api/agents', async (req, res, next) => {
  try { res.json({ ok: true, agents: await listAgents({ all: req.query.all === '1', parentConversationId: String(req.query.conversationId || '') }) }); } catch (err) { next(err); }
});
app.post('/api/agents', async (req, res, next) => {
  try {
    const b = req.body || {};
    let convId = String(b.conversationId || '');
    if (!convId) { const conv = await store.createConversation({ title: 'API Lead' }); convId = conv.id; await store.saveConversation(conv); }
    const conv = await store.getConversation(convId);
    const agent = await spawnAgent({ name: b.name, prompt: b.prompt, role: b.role, apiId: b.apiId, model: b.model, parentConversationId: conv.id, parentDepth: Number(conv.subagentDepth) || 0, wait: b.wait === true });
    res.json({ ok: true, agent });
  } catch (err) { next(err); }
});
app.post('/api/agents/:id/message', async (req, res, next) => { try { const r = await sendAgentMessage({ agent: req.params.id, message: req.body?.message }); res.json({ ok: true, ...r }); } catch (err) { next(err); } });
app.post('/api/agents/:id/wait', async (req, res, next) => { try { const a = await waitAgent({ agent: req.params.id, timeoutMs: req.body?.timeoutMs }); res.json({ ok: true, agent: a }); } catch (err) { next(err); } });
app.post('/api/agents/:id/interrupt', async (req, res, next) => { try { const r = await interruptAgent({ agent: req.params.id, clearQueue: req.body?.clearQueue !== false }); res.json({ ok: true, ...r }); } catch (err) { next(err); } });
app.get('/api/agent-interactions', (req, res) => { try { res.json({ ok: true, interactions: listAgentInteractions({ agentId: req.query.agent || '', all: true }) }); } catch (err) { res.status(500).json({ ok: false, error: String(err?.message || err) }); } });
app.post('/api/agent-interactions/:id/respond', (req, res, next) => {
  try { const r = respondAgentInteraction({ id: req.params.id, decision: req.body?.decision, answer: req.body?.answer }); res.json({ ok: true, ...r }); } catch (err) { next(err); }
});
app.get('/api/team/tasks', async (req, res, next) => { try { res.json({ ok: true, tasks: await listTeamTasks({ status: req.query.status || '', assignee: req.query.assignee || '', limit: req.query.limit }) }); } catch (err) { next(err); } });
app.post('/api/team/tasks', async (req, res, next) => { try { const t = await createTeamTask(req.body || {}); res.json({ ok: true, task: t }); } catch (err) { next(err); } });
app.get('/api/team/tasks/:id', async (req, res, next) => { try { const t = await getTeamTask(req.params.id); if (!t) return res.status(404).json({ ok: false, error: '不存在' }); res.json({ ok: true, task: t }); } catch (err) { next(err); } });
app.patch('/api/team/tasks/:id', async (req, res, next) => { try { const t = await updateTeamTask(req.params.id, req.body || {}); res.json({ ok: true, task: t }); } catch (err) { next(err); } });
app.get('/api/external-agents', (req, res) => { res.json({ ok: true, agents: listExternalAgents() }); });

// 自动记忆候选（v0.9.6）
app.get('/api/memory/candidates', async (req, res, next) => {
  try { res.json({ ok: true, candidates: await listCandidates({ status: req.query.status || 'pending', limit: req.query.limit }) }); } catch (err) { next(err); }
});
app.post('/api/memory/candidates/:id/approve', async (req, res, next) => {
  try { const r = await approveCandidate(req.params.id, req.body || {}); res.json({ ok: true, ...r }); } catch (err) { next(err); }
});
app.post('/api/memory/candidates/:id/reject', async (req, res, next) => {
  try { const r = await rejectCandidate(req.params.id); res.json({ ok: true, ...r }); } catch (err) { next(err); }
});
app.get('/api/memory/dream', async (req, res, next) => { try { res.json({ ok: true, ...(await dreamMemory({ threshold: req.query.threshold })) }); } catch (err) { next(err); } });
app.get('/api/sessions/search', async (req, res, next) => { try { res.json({ ok: true, ...(await searchSessions({ query: req.query.q || '', limit: req.query.limit })) }); } catch (err) { next(err); } });
app.get('/api/sessions/:id/trace', async (req, res, next) => { try { res.json({ ok: true, ...(await traceSession({ conversationId: req.params.id, event: req.query.event || '', limit: req.query.limit })) }); } catch (err) { next(err); } });



// P1-05/06：模型能力注册 + 3D 产物注册/预览（GLB/GLTF/OBJ/STL/opaque）
app.get('/api/model-capabilities', (req, res) => { const cfg = loadConfig(); res.json({ ok: true, capabilities: getModelCapabilities(cfg), registry: capabilityRegistry(), routes: { '3d': routeFor(cfg, '3d') } }); });
app.get('/api/artifacts3d', async (req, res, next) => { try { res.json({ ok: true, artifacts: await listArtifacts3d(req.query.limit) }); } catch (err) { next(err); } });
app.get('/api/artifacts3d/:id', async (req, res, next) => { try { const a = await getArtifact3d(req.params.id); if (!a) return res.status(404).json({ ok: false, error: '产物不存在' }); res.json({ ok: true, artifact: a }); } catch (err) { next(err); } });
app.get('/api/artifacts3d/:id/preview', async (req, res, next) => { try { const a = await getArtifact3d(req.params.id); if (!a) return res.status(404).send('not found'); const html = await buildArtifact3dPreviewHtml(a); res.type('html').send(html); } catch (err) { next(err); } });

// P1-04：AgentGroup（平等群组、独立成员会话、群线程、群任务板、群审）
app.get('/api/groups', async (req, res, next) => { try { res.json({ ok: true, groups: await listGroups() }); } catch (err) { next(err); } });
app.post('/api/groups', requireCapability('chat.run'), async (req, res, next) => { try { const g = await createGroup(req.body || {}); res.json({ ok: true, group: g }); } catch (err) { res.status(400).json({ ok: false, error: String(err?.message || err) }); } });
app.get('/api/groups/:id', async (req, res, next) => { try { res.json({ ok: true, group: await getGroup(req.params.id) }); } catch (err) { res.status(404).json({ ok: false, error: String(err?.message || err) }); } });
app.post('/api/groups/:id/members', requireCapability('config.write'), async (req, res, next) => { try { res.json({ ok: true, group: await addGroupMember(req.params.id, req.body || {}) }); } catch (err) { res.status(400).json({ ok: false, error: String(err?.message || err) }); } });
app.get('/api/groups/:id/messages', async (req, res, next) => { try { res.json({ ok: true, messages: await listGroupMessages(req.params.id, { limit: req.query.limit }) }); } catch (err) { res.status(404).json({ ok: false, error: String(err?.message || err) }); } });
app.post('/api/groups/:id/messages', requireCapability('chat.run'), async (req, res, next) => { try { res.json({ ok: true, message: await postGroupMessage(req.params.id, req.body || {}) }); } catch (err) { res.status(400).json({ ok: false, error: String(err?.message || err) }); } });
app.post('/api/groups/:id/tasks', requireCapability('chat.run'), async (req, res, next) => { try { res.json({ ok: true, task: await createGroupTask(req.params.id, req.body || {}) }); } catch (err) { res.status(400).json({ ok: false, error: String(err?.message || err) }); } });
app.put('/api/groups/:id/tasks/:taskId', requireCapability('chat.run'), async (req, res, next) => { try { res.json({ ok: true, task: await updateGroupTask(req.params.id, req.params.taskId, req.body || {}) }); } catch (err) { res.status(400).json({ ok: false, error: String(err?.message || err) }); } });
app.post('/api/groups/:id/review', requireCapability('chat.run'), async (req, res, next) => { try { res.json({ ok: true, review: await reviewGroup(req.params.id) }); } catch (err) { res.status(404).json({ ok: false, error: String(err?.message || err) }); } });
app.post('/api/groups/:id/dispatch', requireCapability('chat.run'), async (req, res, next) => { try { res.json({ ok: true, ...(await dispatchGroupTasks(req.params.id, { maxTasks: req.body?.maxTasks, autoApprove: req.body?.autoApprove, parallel: req.body?.parallel === true })) }); } catch (err) { res.status(400).json({ ok: false, error: String(err?.message || err) }); } });
app.post('/api/groups/:id/chat', requireCapability('chat.run'), async (req, res, next) => { try { res.json({ ok: true, ...(await runGroupChat(req.params.id, { prompt: req.body?.prompt || '', rounds: req.body?.rounds, members: Array.isArray(req.body?.members) ? req.body.members.map(String) : [] })) }); } catch (err) { res.status(400).json({ ok: false, error: String(err?.message || err) }); } });
app.post('/api/groups/:id/adjudicate', requireCapability('chat.run'), async (req, res, next) => { try { res.json(await adjudicateGroup(req.params.id, { rules: req.body?.rules || {} })); } catch (err) { res.status(400).json({ ok: false, error: String(err?.message || err) }); } });

// Session API 最小集（1.0 合同 9.1）：/api/sessions 创建/列表/详情/消息/事件，兼容现有 conversations 存储与项目 ACL
const sessionMessageIdempotency = new Map();
app.get('/api/sessions', async (req, res, next) => {
  try {
    let items = await store.listConversations();
    if (req.auth && req.auth.kind !== 'local' && req.auth.role !== 'admin') {
      const visible = [];
      for (const c of items) {
        if (!c.projectId) { visible.push(c); continue; }
        const p = await getProject(c.projectId).catch(() => null);
        if (!p || canAccessProject(req.auth, p)) visible.push(c);
      }
      items = visible;
    }
    const status = String(req.query.status || '');
    if (status) items = items.filter((c) => String(c.status || 'idle') === status);
    res.json({ ok: true, sessions: items.map((c) => ({ id: c.id, sessionId: c.id, title: c.title, kind: c.kind || 'chat', parentSessionId: c.parentSessionId || '', projectId: c.projectId || null, createdAt: c.createdAt, updatedAt: c.updatedAt, status: c.status || 'idle' })), items });
  } catch (err) { next(err); }
});
app.post('/api/sessions', async (req, res, next) => {
  try {
    const kind = req.body?.kind === 'ask' ? 'ask' : 'chat';
    const parentSessionId = String(req.body?.parentSessionId || '').trim();
    let parent = null;
    if (kind === 'ask') { if (!parentSessionId) return res.status(400).json({ ok: false, error: 'Only Ask 需要 parentSessionId' }); try { parent = await store.getConversation(parentSessionId); } catch { return res.status(404).json({ ok: false, error: '父会话不存在' }); } }
    const conv = await store.createConversation({ title: req.body?.title || (kind === 'ask' ? 'Only Ask' : undefined), kind, parentSessionId, readOnly: kind === 'ask' });
    schedulerKernel.emitEvent('conversation.created', { conversationId: conv.id, title: conv.title }).catch(() => {});
    res.json({ ok: true, sessionId: conv.id, kind: conv.kind || 'chat', parentSessionId: conv.parentSessionId || '', readOnly: Boolean(conv.readOnly), projectId: conv.projectId || null, createdAt: conv.createdAt, session: publicConversation(conv), conversation: publicConversation(conv) });
  } catch (err) { next(err); }
});
app.get('/api/sessions/:id/events', async (req, res, next) => {
  try {
    const conv = await store.getConversation(req.params.id);
    if (!(await conversationProjectAllowed(req, conv))) return res.status(403).json({ ok: false, error: '无权访问该会话所属项目', code: 'FORBIDDEN_PROJECT' });
    res.json({ ok: true, ...(await readTrajectoryPage(conv.id, { cursor: Number(req.query.cursor) || 0, limit: Number(req.query.limit) || 500 })) });
  } catch (err) { next(err); }
});
app.get('/api/sessions/:id/events/verify', async (req, res, next) => {
  try {
    let conv;
    try { conv = await store.getConversation(req.params.id); } catch { return res.status(404).json({ ok: false, error: '会话不存在' }); }
    if (!(await conversationProjectAllowed(req, conv))) return res.status(403).json({ ok: false, error: '无权访问该会话所属项目', code: 'FORBIDDEN_PROJECT' });
    res.json({ ok: true, ...(await verifyTrajectoryChain(conv.id)) });
  } catch (err) { next(err); }
});
app.post('/api/sessions/:id/messages', requireCapability('chat.run'), async (req, res, next) => {
  const body = req.body || {};
  const content = String(body.content ?? body.message ?? '').trim();
  if (!content) return res.status(400).json({ ok: false, error: 'content 不能为空' });
  const idemKey = String(req.get('Idempotency-Key') || body.idempotencyKey || '').trim();
  if (idemKey) {
    const hit = sessionMessageIdempotency.get(`${req.params.id}:${idemKey}`);
    if (hit && Date.now() - hit.at < 10 * 60 * 1000) return res.json(hit.result);
  }
  let conversation;
  try { conversation = await store.getConversation(req.params.id); } catch { return res.status(404).json({ ok: false, error: '会话不存在' }); }
  if (!(await conversationProjectAllowed(req, conversation))) return res.status(403).json({ ok: false, error: '无权访问该会话所属项目', code: 'FORBIDDEN_PROJECT' });
  if (busyConversations.has(conversation.id)) return res.status(409).json({ ok: false, error: '该会话正在执行中', busy: true });
  busyConversations.add(conversation.id);
  const controller = new AbortController();
  activeTurnControllers.set(conversation.id, controller);
  const timer = setTimeout(() => controller.abort(new Error('Session messages 超时')), Math.max(1000, Math.min(30 * 60 * 1000, Number(body.timeoutMs) || 10 * 60 * 1000)));
  timer.unref?.();
  const events = [];
  try {
    const emit = (event, data = {}) => {
      events.push({ event, data: event === 'approval_required' ? { id: data?.id, tool: data?.tool, risk: data?.risk } : (event === 'ask_user' ? { id: data?.id, question: String(data?.question || '').slice(0, 200) } : data) });
      if (event === 'approval_required' && data?.id) { try { resolveApproval(data.id, { decision: 'deny' }, { conversationId: conversation.id }); } catch { /* ignore */ } }
      if (event === 'ask_user' && data?.id) { try { resolveQuestion(data.id, '（非交互 API 请求：请基于现有信息做合理假设并继续）'); } catch { /* ignore */ } }
    };
    const message = await runAgentTurn({ conversation, content, attachments: Array.isArray(body.attachments) ? body.attachments : [], emit, signal: controller.signal });
    const result = { ok: true, sessionId: conversation.id, turnId: String(message?.id || `turn_${Date.now()}`), message: message || null, text: String(message?.content || ''), events, approvalPolicy: 'deny' };
    if (idemKey) sessionMessageIdempotency.set(`${conversation.id}:${idemKey}`, { at: Date.now(), result });
    res.json(result);
  } catch (err) {
    const st = Number.isInteger(err?.status) && err.status >= 400 && err.status <= 599 ? err.status : 500;
    res.status(st).json({ ok: false, error: String(err?.message || err), sessionId: conversation.id, events });
  } finally {
    clearTimeout(timer);
    if (activeTurnControllers.get(conversation.id) === controller) activeTurnControllers.delete(conversation.id);
    busyConversations.delete(conversation.id);
  }
});
app.post('/api/sessions/:id/cancel', (req, res) => {
  const controller = activeTurnControllers.get(req.params.id);
  if (controller) controller.abort(new Error('用户取消'));
  conversationQueues.delete(req.params.id);
  try { recordEvent(req.params.id, 'turn_cancelled', { hadRunningTurn: Boolean(controller) }); } catch { /* ignore */ }
  res.json({ ok: true, cancelled: Boolean(controller) });
});
app.get('/api/sessions/:id', async (req, res, next) => {
  try {
    let conv;
    try { conv = await store.getConversation(req.params.id); } catch { return res.status(404).json({ ok: false, error: '会话不存在' }); }
    if (!(await conversationProjectAllowed(req, conv))) return res.status(403).json({ ok: false, error: '无权访问该会话所属项目', code: 'FORBIDDEN_PROJECT' });
    res.json({ ok: true, sessionId: conv.id, projectId: conv.projectId || null, createdAt: conv.createdAt, session: publicConversation(conv) });
  } catch (err) { next(err); }
});

// 远程访问/配对码（v0.9.6）
app.get('/api/remote/status', (req, res) => {
  const cfg = loadConfig();
  const port = req.socket.localPort || cfg.app.port;
  res.json({ ok: true, remoteAccess: isRemoteAccessEnabled(), safeMode: isSafeMode(), host: cfg.app?.host || '127.0.0.1', envHost: process.env.HOST || '', port, lan: lanAddresses(), pairings: pendingPairings(), note: '局域网访问需以 HOST=0.0.0.0 启动（或 config.app.host=0.0.0.0）并开启 app.remoteAccess；配对码一次性、默认 10 分钟有效。' });
});
app.post('/api/remote/pairing', denyInSafeMode('远程配对'), requireCapability('remote.pair'), (req, res, next) => {
  try {
    const cfg = loadConfig();
    const port = req.socket.localPort || cfg.app.port;
    const requestedRole = String(req.body?.role || 'editor');
    if (!['viewer', 'editor'].includes(requestedRole)) throw new HttpError(400, '配对角色只能是 viewer 或 editor（不能通过配对签发 admin）');
    const p = createPairing({ ttlMs: req.body?.ttlMs, role: requestedRole, projectIds: Array.isArray(req.body?.projectIds) ? req.body.projectIds.map(String).slice(0, 50) : [] });
    const urls = lanAddresses().map((x) => `http://${x.address}:${port}/pair?code=${p.code}`);
    if (cfg.app?.host === '127.0.0.1' && !process.env.HOST?.includes('0.0.0.0')) urls.unshift(`http://127.0.0.1:${port}/pair?code=${p.code}`);
    res.json({ ok: true, code: p.code, role: p.role, projectIds: p.projectIds, expiresAt: p.expiresAt, urls, loopbackOnly: !(cfg.app?.host === '0.0.0.0' || process.env.HOST === '0.0.0.0'), note: '配对码只显示一次；用手机/其他设备打开配对 URL 后获得会话 Cookie；也可直接用本机令牌。' });
  } catch (err) { next(err); }
});
app.post('/api/remote/enable', denyInSafeMode('远程访问'), requireCapability('remote.enable'), async (req, res, next) => {
  try {
    const cfg = loadConfig();
    const nextCfg = { ...cfg, app: { ...(cfg.app || {}), host: req.body?.host || '0.0.0.0', remoteAccess: true } };
    await saveConfig({ app: nextCfg.app });
    res.json({ ok: true, needsRestart: true, host: nextCfg.app.host, remoteAccess: true, note: '已保存配置；需重启服务/应用才会以新 host 监听。' });
  } catch (err) { next(err); }
});
// L4 具体本地动作：lockdown（撤销全部会话令牌 + 远程访问关闭 + 强制重新认证；二次确认）

// L4 其他动作（与 lockdown 共用二次确认；动作绑定 challenge）
app.post('/api/l4/:action/challenge', requireRootOrLocal, (req, res) => {
  const action = String(req.params.action || '');
  if (!L4_ACTIONS.includes(action)) return res.status(400).json({ ok: false, error: '未知 L4 动作' });
  try { res.json({ ok: true, ...createLockdownChallenge({ ttlMs: req.body?.ttlMs, action }) }); } catch (err) { res.status(500).json({ ok: false, error: String(err?.message || err) }); }
});
app.post('/api/l4/:action', requireRootOrLocal, async (req, res, next) => {
  const action = String(req.params.action || '');
  if (!L4_ACTIONS.includes(action)) return res.status(400).json({ ok: false, error: '未知 L4 动作' });
  try {
    const r = await performL4Action(action, { challengeId: req.body?.challengeId || '', phrase: req.body?.phrase || '', actor: req.auth?.name || req.auth?.role || 'admin', payload: req.body?.payload || {} });
    if (!r.ok) return res.status(r.status || 400).json(r);
    if (action === 'lockdown' || action === 'rotate-root-token' || action === 'revoke-all-access') clearSessionCookie(res, { secure: isRemoteAccessEnabled() });
    res.json({ ...r, message: `L4 ${action} 已执行。` });
  } catch (err) { next(err); }
});

app.post('/api/l4/lockdown/challenge', requireRootOrLocal, (req, res) => {
  try { res.json({ ok: true, ...createLockdownChallenge({ ttlMs: req.body?.ttlMs }) }); } catch (err) { res.status(500).json({ ok: false, error: String(err?.message || err) }); }
});
app.post('/api/l4/lockdown', requireRootOrLocal, async (req, res, next) => {
  try {
    const r = await performLockdown({ challengeId: req.body?.challengeId || '', phrase: req.body?.phrase || '', actor: req.auth?.name || req.auth?.role || 'admin' });
    if (!r.ok) return res.status(r.status || 400).json(r);
    clearSessionCookie(res, { secure: isRemoteAccessEnabled() });
    res.json({ ...r, message: 'Lockdown 已执行；所有会话/主令牌失效，请刷新页面重新认证。' });
  } catch (err) { next(err); }
});

// 只读分享链接管理
app.get('/api/shares', async (req, res, next) => {
  try {
    const all = await listShares();
    const visible = [];
    for (const sh of all) {
      if (sh.conversationId) {
        try { const c = await store.getConversation(sh.conversationId); if (!(await conversationProjectAllowed(req, c))) continue; } catch { /* ignore */ }
      }
      visible.push(sh);
    }
    res.json({ ok: true, shares: visible });
  } catch (err) { next(err); }
});
app.post('/api/shares', async (req, res, next) => {
  try {
    const b = req.body || {};
    if ((b.kind === 'conversation' || b.kind === 'context') && b.conversationId) {
      const c = await store.getConversation(String(b.conversationId)).catch(() => null);
      if (!c) throw new HttpError(404, '会话不存在');
      if (!(await conversationProjectAllowed(req, c))) return res.status(403).json({ ok: false, error: '无权分享该会话所属项目', code: 'FORBIDDEN_PROJECT' });
    }
    const r = await createShare({ kind: b.kind, conversationId: b.conversationId, path: b.path, text: b.text, title: b.title, ttlMs: b.ttlMs, contextOptions: b.contextOptions || {} });
    const base = `${req.protocol}://${req.headers.host || ''}`;
    res.json({ ok: true, ...r, fullUrl: base + r.url });
  } catch (err) { next(err); }
});
app.delete('/api/shares/:token', async (req, res, next) => { try { const ok = await removeShare(req.params.token); if (!ok) return res.status(404).json({ ok: false, error: '不存在' }); res.json({ ok: true }); } catch (err) { next(err); } });

// 1.0 内核契约/执行目标观测（最小真实适配层；见 docs/内核契约.md）
app.get('/api/kernel/contracts', (req, res) => { res.json({ ok: true, contracts: contractStatus() }); });
app.get('/api/targets', (req, res) => { res.json({ ok: true, targets: listTargets() }); });

// ConnectorHub 协议 v0（mock echo 全生命周期；真实 OAuth 仍未实现）
app.get('/api/connector-hub', (req, res) => { res.json({ ok: true, connectors: listHubConnectors(), note: 'protocol v0; echo is a local mock; real OAuth connectors are not implemented' }); });
app.get('/api/connector-hub/:id', (req, res) => { const c = listHubConnectors().find((x) => x.id === req.params.id); if (!c) return res.status(404).json({ ok: false, error: '连接器不存在' }); res.json({ ok: true, connector: c }); });
app.post('/api/connector-hub/install', requireCapability('config.write'), (req, res) => { const r = installConnector(req.body?.id, { manifest: req.body?.manifest }); if (!r.ok) return res.status(400).json(r); res.json(r); });
async function connectorManage(req, res, fn) { const r = await fn(req.params.id); if (!r.ok) return res.status(400).json(r); res.json(r); }
app.post('/api/connector-hub/:id/enable', requireCapability('config.write'), (req, res) => connectorManage(req, res, enableConnector));
app.post('/api/connector-hub/:id/disable', requireCapability('config.write'), (req, res) => connectorManage(req, res, disableConnector));
app.delete('/api/connector-hub/:id', requireCapability('config.write'), (req, res) => connectorManage(req, res, uninstallConnector));
app.get('/api/connector-hub/:id/health', (req, res) => { const r = healthConnector(req.params.id); if (!r.ok) return res.status(404).json(r); res.json(r); });
app.post('/api/maintenance', requireRootOrLocal, (req, res) => { if (req.body?.on === false) clearMaintenance(); else setMaintenance(req.body?.reason || 'manual', req.auth?.name || 'local'); res.json({ ok: true, on: isMaintenance() }); });
app.post('/api/backup', requireCapability('config.write'), async (req, res, next) => {
  try { const dir = path.join(DATA_DIR, 'backups'); await fsp.mkdir(dir, { recursive: true }); const name = `aegis-backup-${Date.now()}.zip`; const r = await createBackup({ outPath: path.join(dir, name) }); res.json({ ...r, name }); } catch (err) { next(err); }
});
app.get('/api/backups', requireCapability('config.write'), async (req, res, next) => {
  try { const dir = path.join(DATA_DIR, 'backups'); let names = []; try { names = await fsp.readdir(dir); } catch {} const out = []; for (const n of names.filter((x) => x.endsWith('.zip'))) { const st = await fsp.stat(path.join(dir, n)); out.push({ name: n, size: st.size, mtime: st.mtimeMs, path: path.join(dir, n) }); } res.json({ ok: true, backups: out.sort((a, b) => b.mtime - a.mtime) }); } catch (err) { next(err); }
});
app.post('/api/backup/restore', requireRootOrLocal, requireCapability('config.write'), async (req, res, next) => {
  try { const zipPath = String(req.body?.zipPath || ''); if (!zipPath) throw new HttpError(400, '需要 zipPath'); setMaintenance('restore', req.auth?.name || 'local'); let r; try { r = await restoreBackup({ zipPath }); } finally { clearMaintenance(); } res.json({ ...r, note: '恢复后请重启服务；正在运行的旧状态可能存在于内存' }); } catch (err) { clearMaintenance(); next(err); }
});
app.post('/api/connector-hub/:id/invoke', requireCapability('chat.run'), async (req, res) => { const r = await invokeConnector(req.params.id, req.body?.action, req.body?.args || {}); if (!r.ok) return res.status(400).json(r); res.json(r); });
app.post('/api/connector-hub/:id/oauth/start', requireCapability('config.write'), (req, res) => {
  const c = listHubConnectors().find((x) => x.id === req.params.id);
  if (!c || !c.installed || c.auth?.type !== 'oauth2') return res.status(400).json({ ok: false, error: '需要已安装的 OAuth2 连接器' });
  const host = req.get('host') || `127.0.0.1`; const redirectUri = req.body?.redirectUri || `${req.protocol}://${host}/api/connector-hub/${c.id}/oauth/callback`;
  const r = startOAuth(c.id, { provider: req.body?.provider, authUrl: req.body?.authUrl, tokenUrl: req.body?.tokenUrl, clientId: req.body?.clientId, clientSecret: req.body?.clientSecret, scopes: req.body?.scopes, redirectUri });
  if (!r.ok) return res.status(400).json(r); res.json(r);
});
app.get('/api/connector-hub/:id/oauth/callback', async (req, res) => {
  const r = await completeOAuth(req.params.id, { code: String(req.query.code || ''), state: String(req.query.state || '') });
  if (!r.ok) return res.status(400).json(r);
  if (req.query.redirect === '1') return res.redirect('/connectors.html?connected=1&id=' + encodeURIComponent(req.params.id));
  res.json(r);
});
app.post('/api/connector-hub/:id/oauth/refresh', requireCapability('chat.run'), async (req, res) => { const r = await refreshOAuth(req.params.id); if (!r.ok) return res.status(400).json(r); res.json(r); });
app.get('/api/connector-hub/oauth/providers', (req, res) => { res.json({ ok: true, providers: Object.fromEntries(Object.entries(OAUTH_PROVIDERS).map(([k, v]) => [k, { name: v.name, authUrl: v.authUrl, tokenUrl: v.tokenUrl, scopes: v.scopes }])) }); });
app.get('/api/connector-hub/:id/oauth/status', (req, res) => { const c = listHubConnectors().find((x) => x.id === req.params.id); if (!c) return res.status(404).json({ ok: false, error: '连接器不存在' }); res.json({ ok: true, connectorId: c.id, ...oauthStatus(c.id) }); });


// 模块合同（v0.9.21-alpha.1）：manifest/actions/permissions/health/enable/disable
app.get('/api/modules', (req, res) => { res.json({ ok: true, modules: listModules() }); });
app.get('/api/modules/:id', (req, res) => { const m = getModule(req.params.id); if (!m) return res.status(404).json({ ok: false, error: '模块不存在' }); res.json({ ok: true, module: m }); });
app.get('/api/modules/:id/health', (req, res) => { const h = moduleHealth(req.params.id); if (!h.ok) return res.status(404).json(h); res.json(h); });
app.post('/api/modules/:id/enable', requireCapability('config.write'), (req, res) => { const r = setModuleEnabled(req.params.id, true); if (!r.ok) return res.status(404).json(r); res.json({ ok: true, ...r, module: getModule(req.params.id) }); });
app.post('/api/modules/:id/disable', requireCapability('config.write'), (req, res) => { const r = setModuleEnabled(req.params.id, false); if (!r.ok) return res.status(404).json(r); res.json({ ok: true, ...r, module: getModule(req.params.id) }); });

app.get('/api/diagnostics', async (req, res, next) => {
  try {
    const diag = await collectDiagnostics({ includeProbes: req.query.probes !== '0', includeOffice: req.query.office === '1' && process.platform === 'win32' });
    if (String(req.query.format || '') === 'text') {
      res.type('text/plain; charset=utf-8').send(formatDiagnosticsText(diag));
      return;
    }
    res.json({ ok: true, diagnostics: diag });
  } catch (err) { next(err); }
});
app.get('/api/extensions/audit', async (req, res, next) => {
  try {
    const r = await runExtensionAudit({ write: req.query.write !== '0' });
    res.json({ ok: true, summary: r.manifest.counts, trust: r.manifest.trust, files: r.manifest.files, permissions: r.manifest.permissions, findings: r.manifest.findings, result: r.result });
  } catch (err) { next(err); }
});

app.get('/api/webhooks', (req, res) => res.json({ ok: true, webhooks: listWebhooks() }));
app.post('/api/webhooks', async (req, res, next) => {
  try {
    const body = req.body || {};
    const rec = upsertWebhook(body.name, { event: body.event, secret: body.secret, enabled: body.enabled, dedupeField: body.dedupeField, description: body.description });
    res.json({ ok: true, webhook: rec, note: 'secret 仅在创建/更新响应中返回一次，请妥善保存' });
  } catch (err) { next(err); }
});
app.delete('/api/webhooks/:name', (req, res) => {
  const r = removeWebhook(req.params.name);
  if (!r.ok) { res.status(404).json(r); return; }
  res.json(r);
});

app.get('/api/environment/selfcheck', async (req, res, next) => {
  try {
    const audit = await auditEnvironment({
      includeOffice: req.query.office !== '0' && process.platform === 'win32',
      includeProbes: req.query.probes !== '0',
    });
    if (String(req.query.format || '') === 'text') {
      res.type('text/plain; charset=utf-8').send(formatAuditText(audit));
      return;
    }
    res.json(audit);
  } catch (err) { next(err); }
});
app.get('/api/selfcheck/environment', async (req, res, next) => {
  try { res.json(await auditEnvironment({ includeOffice: process.platform === 'win32', includeProbes: true })); } catch (err) { next(err); }
});

app.get('/api/config', (req, res) => {
  const config = getPublicConfig({ unlocked: isUnlocked(req) });
  config.runtime = { ...(config.runtime || {}), workspaceRoot: getWorkspaceRoot() };
  res.json(config);
});

app.post('/api/config', async (req, res, next) => {
  try {
    const body = req.body || {};
    const patch = {};
    if (body.llm && typeof body.llm === 'object') {
      patch.llm = {};
      for (const key of ['provider', 'protocol', 'baseUrl', 'apiKey', 'model', 'temperature', 'maxTokens']) {
        if (body.llm[key] !== undefined) patch.llm[key] = body.llm[key];
      }
      if (patch.llm.baseUrl === '') throw new HttpError(400, '接口地址不能为空');
      if (patch.llm.model === '') throw new HttpError(400, '模型名称不能为空');
    }
    if (body.agent && typeof body.agent === 'object') {
      patch.agent = {};
      if (body.agent.maxToolRounds !== undefined) patch.agent.maxToolRounds = body.agent.maxToolRounds;
      if (body.agent.planMode !== undefined) patch.agent.planMode = Boolean(body.agent.planMode);
      if (body.agent.autoApprove !== undefined) patch.agent.autoApprove = Boolean(body.agent.autoApprove);
      if (body.agent.contextCompressChars !== undefined) patch.agent.contextCompressChars = Math.max(10, Number(body.agent.contextCompressChars) || 90000);
      if (body.agent.contextCompressTokens !== undefined) patch.agent.contextCompressTokens = Math.max(0, Number(body.agent.contextCompressTokens) || 0);
      if (body.agent.lazyTools !== undefined) patch.agent.lazyTools = Boolean(body.agent.lazyTools);
      if (body.agent.maxSubagentConcurrency !== undefined) patch.agent.maxSubagentConcurrency = Math.min(6, Math.max(1, Number(body.agent.maxSubagentConcurrency) || 3));
      if (body.agent.maxTurnSeconds !== undefined) patch.agent.maxTurnSeconds = Math.min(7200, Math.max(30, Number(body.agent.maxTurnSeconds) || 900));
      if (body.agent.roleApiIds && typeof body.agent.roleApiIds === 'object') {
        patch.agent.roleApiIds = {
          chat: String(body.agent.roleApiIds.chat || ''),
          summary: String(body.agent.roleApiIds.summary || ''),
          subagent: String(body.agent.roleApiIds.subagent || ''),
        };
      }
    }
    if (body.embedding && typeof body.embedding === 'object') { patch.embedding = { baseUrl: String(body.embedding.baseUrl || ''), model: String(body.embedding.model || '') }; if (body.embedding.apiKey) patch.embedding.apiKey = String(body.embedding.apiKey); }
    if (body.media && typeof body.media === 'object') patch.media = body.media;
    if (body.scheduler && typeof body.scheduler === 'object') {
      patch.scheduler = {};
      const sb = body.scheduler;
      if (sb.tickMs !== undefined) patch.scheduler.tickMs = Math.min(60000, Math.max(50, Number(sb.tickMs) || 1000));
      if (sb.maxConcurrent !== undefined) patch.scheduler.maxConcurrent = Math.min(32, Math.max(1, Number(sb.maxConcurrent) || 4));
      if (sb.defaultTimeoutMs !== undefined) patch.scheduler.defaultTimeoutMs = Math.min(3600000, Math.max(100, Number(sb.defaultTimeoutMs) || 120000));
      if (sb.historyLimit !== undefined) patch.scheduler.historyLimit = Math.min(2000, Math.max(10, Number(sb.historyLimit) || 200));
      if (['skip', 'run_once', 'catch_up'].includes(sb.misfirePolicy)) patch.scheduler.misfirePolicy = sb.misfirePolicy;
      if (sb.maxCatchUp !== undefined) patch.scheduler.maxCatchUp = Math.min(50, Math.max(1, Number(sb.maxCatchUp) || 5));
    }
    const next = await saveConfig(patch);
    if (patch.scheduler) {
      const prevTick = schedulerKernel.config.tickMs;
      schedulerKernel.applyConfig(next);
      if (schedulerKernel.started && schedulerKernel.config.tickMs !== prevTick) schedulerKernel.start({ tickMs: schedulerKernel.config.tickMs });
    }
    if (patch.agent && patch.agent.autoApprove !== undefined) {
      writePermissionsFile({ autoApprove: next.agent.autoApprove === true });
    }
    res.json({ ok: true, config: getPublicConfig({ unlocked: isUnlocked(req) }), saved: { provider: next.llm.provider, model: next.llm.model } });
  } catch (err) {
    next(err);
  }
});

// 模型合同测试（P0）：recorded=录制回放（仅协议证据）；live=真实调用当前配置（明确标记）
app.post('/api/model/contract', async (req, res, next) => {
  try {
    const mode = req.body?.live === true ? 'live' : 'recorded';
    const result = await runModelContract({ mode });
    res.json({ ok: true, result, summary: contractSummary(result) });
  } catch (err) { next(err); }
});

app.post('/api/config/test', requireCapability('config.write'), async (req, res, next) => {
  try {
    const body = req.body || {};
    const result = await testConnection({
      baseUrl: body.baseUrl,
      apiKey: body.apiKey,
      model: body.model,
      provider: body.provider,
      protocol: body.protocol,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// ───────────────────────────── 密码 / 高级模式 ─────────────────────────────

app.get('/api/auth/status', (req, res) => {
  const cfg = loadConfig();
  res.json({ enabled: Boolean(cfg.password.enabled), unlocked: isUnlocked(req) });
});

app.post('/api/auth/set-password', async (req, res, next) => {
  try {
    const { newPassword, currentPassword } = req.body || {};
    await setPassword(newPassword, currentPassword);
    res.json({ ok: true, enabled: true });
  } catch (err) {
    res.status(400).json({ ok: false, message: err.message });
  }
});

app.post('/api/auth/login', (req, res, next) => {
  try {
    const { password } = req.body || {};
    const result = login(req, password);
    if (!result.ok) {
      res.status(result.status || 401).json({ ok: false, message: result.message });
      return;
    }
    res.setHeader('Set-Cookie', cookieHeader(result.token));
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/logout', (req, res) => {
  logout(req);
  res.setHeader('Set-Cookie', clearCookieHeader());
  res.json({ ok: true });
});

// ───────────────────────────── 会话 ─────────────────────────────

function publicConversation(conv) {
  return {
    id: conv.id,
    title: conv.title,
    createdAt: conv.createdAt,
    updatedAt: conv.updatedAt,
    stats: conv.stats || null,
    llmOverride: conv.llmOverride ? Object.assign({}, conv.llmOverride, { apiKey: undefined }) : null,
    pendingPlan: conv.pendingPlan && conv.pendingPlan.status === 'pending' ? conv.pendingPlan : null,
    goal: conv.goal || null,
    verifier: conv.verifier || null,
    lastVerification: conv.lastVerification || null,
    messages: conv.messages || [],
    turnSnapshots: (conv.turnSnapshots || []).map((s, i) => ({ index: i, at: s.at, content: s.content || '' })),
  };
}

app.get('/api/conversations', async (req, res, next) => {
  try {
    let items = await store.listConversations();
    if (req.auth && req.auth.kind !== 'local' && req.auth.role !== 'admin') {
      const visible = [];
      for (const c of items) {
        if (!c.projectId) { visible.push(c); continue; }
        const p = await getProject(c.projectId).catch(() => null);
        if (!p || canAccessProject(req.auth, p)) visible.push(c);
      }
      items = visible;
    }
    res.json({ items });
  } catch (err) {
    next(err);
  }
});

app.post('/api/conversations', async (req, res, next) => {
  try {
    const conv = await store.createConversation({ title: req.body?.title });
    res.json({ conversation: publicConversation(conv) });
    schedulerKernel.emitEvent('conversation.created', { conversationId: conv.id, title: conv.title }).catch(() => {});
  } catch (err) {
    next(err);
  }
});

app.get('/api/conversations/search', async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    if (!q) return res.json({ ok: true, conversations: [] });
    const hits = searchMessages(q, { limit: 60 });
    const bySession = new Map();
    for (const h of hits) {
      if (!bySession.has(h.sessionId)) bySession.set(h.sessionId, h);
    }
    const all = await store.listConversations();
    const out = [];
    for (const item of all) {
      if (!(await conversationProjectAllowed(req, item))) continue;
      if (bySession.has(item.id)) {
        out.push({ id: item.id, title: item.title, updatedAt: item.updatedAt, snippet: bySession.get(item.id).snippet });
      } else if (String(item.title || '').toLowerCase().includes(q.toLowerCase())) {
        out.push({ id: item.id, title: item.title, updatedAt: item.updatedAt, snippet: '（标题匹配）' });
      }
    }
    out.sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
    res.json({ ok: true, conversations: out.slice(0, 30) });
  } catch (err) {
    next(err);
  }
});

app.get('/api/conversations/:id', async (req, res, next) => {
  try {
    const conv = await store.getConversation(req.params.id);
    if (!(await conversationProjectAllowed(req, conv))) return res.status(403).json({ ok: false, error: '无权访问该会话所属项目', code: 'FORBIDDEN_PROJECT' });
    res.json(publicConversation(conv));
  } catch (err) {
    next(err);
  }
});

app.patch('/api/conversations/:id', async (req, res, next) => {
  try {
    try { const c = await store.getConversation(req.params.id); if (!(await conversationProjectAllowed(req, c))) return res.status(403).json({ ok: false, error: '无权访问该会话所属项目', code: 'FORBIDDEN_PROJECT' }); } catch { /* ignore */ }
    await store.renameConversation(req.params.id, req.body?.title);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// 会话导出 / 导入 / 批量删除（L-08）
app.post('/api/conversations/export', async (req, res, next) => {
  try {
    const body = req.body || {};
    const requestedIds = Array.isArray(body.ids) && body.ids.length ? body.ids.map(String) : null;
    const all = await store.listConversations();
    const ids = requestedIds || all.map((c) => c.id);
    const conversations = [];
    for (const id of ids.slice(0, 200)) {
      try {
        const conv = await store.getConversation(id);
        if (!(await conversationProjectAllowed(req, conv))) {
          if (requestedIds) return res.status(403).json({ ok: false, error: '无权导出该会话所属项目', code: 'FORBIDDEN_PROJECT' });
          continue;
        }
        const copy = {
          title: conv.title,
          createdAt: conv.createdAt,
          updatedAt: conv.updatedAt,
          messages: conv.messages || [],
          llm: conv.llm || [],
          turnSnapshots: conv.turnSnapshots || [],
          stats: conv.stats || {},
          summary: conv.summary || '',
          summaryAt: conv.summaryAt || 0,
          goal: conv.goal || null,
          todos: conv.todos || [],
        };
        if (copy.llmOverride) delete copy.llmOverride; // 导出不含密钥/模型覆盖
        conversations.push(copy);
      } catch {
        /* 跳过不存在/损坏会话 */
      }
    }
    res.json({ ok: true, bundle: { version: 1, app: 'aegis', exportedAt: Date.now(), conversations } });
  } catch (err) {
    next(err);
  }
});

app.post('/api/conversations/import', async (req, res, next) => {
  try {
    const body = req.body || {};
    const bundle = body.bundle || body;
    const list = Array.isArray(bundle) ? bundle : Array.isArray(bundle.conversations) ? bundle.conversations : null;
    if (!list) throw new HttpError(400, '导入数据格式不正确：需要 { bundle: { conversations: [...] } }');
    const imported = [];
    for (const item of list.slice(0, 100)) {
      if (!item || typeof item !== 'object') continue;
      const conv = await store.createConversation({ title: `${String(item.title || '导入会话').slice(0, 60)}` });
      if (Array.isArray(item.messages)) conv.messages = item.messages;
      if (Array.isArray(item.llm)) conv.llm = item.llm;
      if (Array.isArray(item.turnSnapshots)) conv.turnSnapshots = item.turnSnapshots;
      if (item.stats && typeof item.stats === 'object') conv.stats = { ...conv.stats, ...item.stats };
      conv.summary = String(item.summary || '');
      conv.summaryAt = Number(item.summaryAt) || 0;
      if (item.goal && typeof item.goal === 'object') conv.goal = item.goal;
      if (Array.isArray(item.todos)) conv.todos = item.todos;
      await store.saveConversation(conv);
      imported.push({ id: conv.id, title: conv.title });
    }
    res.json({ ok: true, imported });
  } catch (err) {
    next(err);
  }
});

app.post('/api/conversations/batch-delete', async (req, res, next) => {
  try {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String).slice(0, 200) : [];
    if (!ids.length) throw new HttpError(400, '缺少 ids');
    let deleted = 0;
    for (const id of ids) {
      try {
        const conv = await store.getConversation(id);
        if (!(await conversationProjectAllowed(req, conv))) return res.status(403).json({ ok: false, error: '无权删除该会话所属项目', code: 'FORBIDDEN_PROJECT' });
        await store.deleteConversation(id);
        deleted += 1;
      } catch {
        /* ignore */
      }
    }
    res.json({ ok: true, deleted });
  } catch (err) {
    next(err);
  }
});

// 会话目标（L-03）与上下文预算（L-16）
app.get('/api/conversations/:id/goal', async (req, res, next) => {
  try {
    const conv = await store.getConversation(req.params.id);
    res.json({ ok: true, goal: conv.goal || null });
  } catch (err) {
    next(err);
  }
});

app.post('/api/conversations/:id/goal', async (req, res, next) => {
  try {
    const body = req.body || {};
    const conv = await store.getConversation(req.params.id);
    if (body.clear === true) {
      conv.goal = null;
      await store.saveConversation(conv);
      return res.json({ ok: true, goal: null });
    }
    const text = String(body.text || '').trim();
    if (!text) throw new HttpError(400, '目标内容不能为空');
    const sourceRefs = Array.isArray(body.sourceRefs) ? body.sourceRefs.slice(0, 50).map((x) => typeof x === 'string' ? { kind: 'file', ref: x.slice(0, 300) } : { kind: String(x?.kind || 'file').slice(0, 20), ref: String(x?.ref || x?.path || x?.url || '').slice(0, 500), sha256: String(x?.sha256 || '').slice(0, 64), note: String(x?.note || '').slice(0, 200) }).filter((x) => x.ref) : (conv.goal?.sourceRefs || []);
    conv.goal = {
      text: text.slice(0, 1000),
      criteria: Array.isArray(body.criteria) ? body.criteria.map(String).filter(Boolean).slice(0, 12) : [],
      status: ['active', 'done'].includes(body.status) ? body.status : 'active',
      background: String(body.background ?? conv.goal?.background ?? '').slice(0, 4000),
      sourceRefs,
      planId: String(body.planId ?? conv.goal?.planId ?? '').slice(0, 80),
      planSnapshot: String(body.planSnapshot ?? conv.goal?.planSnapshot ?? '').slice(0, 12000),
      constraints: Array.isArray(body.constraints) ? body.constraints.map(String).filter(Boolean).slice(0, 20) : (conv.goal?.constraints || []),
      createdAt: conv.goal?.createdAt || Date.now(),
      updatedAt: Date.now(),
      note: String(body.note || '').slice(0, 500),
    };
    // 目标验收标准自动接入 verifier（无 verifier 时转成 manual checks，避免只存文字不验证）
    if (Array.isArray(conv.goal.criteria) && conv.goal.criteria.length && !conv.verifier) {
      conv.verifier = { checks: criteriaToChecks(conv.goal.criteria), updatedAt: Date.now(), mode: 'post', source: 'goal.criteria' };
    }
    await store.saveConversation(conv);
    res.json({ ok: true, goal: conv.goal, verifier: conv.verifier || null });
  } catch (err) {
    next(err);
  }
});

// 独立 verifier（P0）：声明任务断言并运行独立验证
app.get('/api/conversations/:id/verifier', async (req, res, next) => {
  try {
    const conv = await store.getConversation(req.params.id);
    res.json({ ok: true, verifier: conv.verifier || null, lastVerification: conv.lastVerification || null });
  } catch (err) { next(err); }
});
app.post('/api/conversations/:id/verifier', async (req, res, next) => {
  try {
    const conv = await store.getConversation(req.params.id);
    const checks = normalizeChecks(req.body?.checks || []);
    conv.verifier = { checks, updatedAt: Date.now(), mode: String(req.body?.mode || 'post') };
    await store.saveConversation(conv);
    res.json({ ok: true, verifier: conv.verifier });
  } catch (err) { next(err); }
});
app.delete('/api/conversations/:id/verifier', async (req, res, next) => {
  try {
    const conv = await store.getConversation(req.params.id);
    conv.verifier = null;
    await store.saveConversation(conv);
    res.json({ ok: true });
  } catch (err) { next(err); }
});
app.post('/api/conversations/:id/verify', requireCapability('process.exec'), async (req, res, next) => {
  try {
    const conv = await store.getConversation(req.params.id);
    const checks = Array.isArray(req.body?.checks) ? normalizeChecks(req.body.checks) : (conv.verifier?.checks || []);
    const result = await runVerifier(checks, { conversationId: conv.id });
    conv.lastVerification = result;
    await store.saveConversation(conv);
    res.json({ ok: true, verification: result });
  } catch (err) { next(err); }
});

app.get('/api/conversations/:id/context', async (req, res, next) => {
  try {
    const conv = await store.getConversation(req.params.id);
    const stats = conv.stats || {};
    const contextChars = Number(stats.contextChars) || 0;
    const contextWindow = Number(stats.contextWindow) || Number(loadConfig().llm.contextWindow) || 128000;
    const estimatedTokens = Math.ceil(contextChars / 2.2);
    res.json({
      ok: true,
      contextChars,
      estimatedTokens,
      contextWindow,
      usagePercent: contextWindow ? Math.min(100, Math.round((estimatedTokens / contextWindow) * 1000) / 10) : 0,
      messageCount: (conv.messages || []).length,
      hasSummary: Boolean(conv.summary),
      summaryChars: String(conv.summary || '').length,
      compressTokens: Number(loadConfig().agent.contextCompressTokens) || Math.min(30000, Math.round(contextWindow * 0.35)),
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/conversations/:id/model', async (req, res, next) => {
  try {
    const conv = await store.getConversation(req.params.id);
    const body = req.body || {};
    // 恢复“继承全局模型”：清除本会话覆盖（不把 Key 留在会话对象里）
    if (body.clearOverride === true || (!body.apiId && !body.model)) {
      delete conv.llmOverride;
      conv.updatedAt = Date.now();
      await store.saveConversation(conv);
      const globalCfg = loadConfig();
      res.json({ ok: true, cleared: true, model: String((globalCfg.llm && globalCfg.llm.model) || '') });
      return;
    }
    let source = null;
    if (body.apiId) {
      const cfg = loadConfig();
      source = (cfg.apis || []).find((x) => x.id === body.apiId) || null;
      if (!source) throw new HttpError(404, 'API 配置不存在');
    }
    const model = String(body.model || (source && source.model) || '').trim();
    if (!model) throw new HttpError(400, '缺少模型名称');
    // 会话级覆盖只保存 apiId 与非敏感字段，绝不把明文 apiKey 落盘到会话文件
    conv.llmOverride = {
      apiId: source ? source.id : '',
      provider: (source && source.provider) || body.provider || loadConfig().llm.provider,
      protocol: (source && source.protocol) || body.protocol || loadConfig().llm.protocol,
      baseUrl: (source && source.baseUrl) || body.baseUrl || loadConfig().llm.baseUrl,
      model,
      effort: body.effort || '',
    };
    conv.updatedAt = Date.now();
    await store.saveConversation(conv);
    res.json({ ok: true, model: conv.llmOverride.model, effort: conv.llmOverride.effort });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/conversations/:id', async (req, res, next) => {
  try {
    await store.deleteConversation(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// 搜索服务商配置（博查/Tavily/Serper/Brave，BYO Key；Key 不回传明文）
app.get('/api/search/config', (req, res) => {
  const cfg = loadConfig();
  const providers = {};
  for (const name of ['bocha', 'tavily', 'serper', 'brave']) {
    const p = (cfg.search && cfg.search.providers && cfg.search.providers[name]) || {};
    providers[name] = { baseUrl: p.baseUrl || '', hasApiKey: Boolean(p.apiKey), apiKeyMasked: maskKey(p.apiKey) };
  }
  res.json({ ok: true, provider: (cfg.search && cfg.search.provider) || 'auto', providers });
});

app.post('/api/search/config', async (req, res, next) => {
  try {
    const body = req.body || {};
    const patch = {};
    if (typeof body.provider === 'string' && ['auto', 'bocha', 'tavily', 'serper', 'brave', 'scrape'].includes(body.provider)) {
      patch.provider = body.provider;
    }
    if (body.providers && typeof body.providers === 'object') {
      patch.providers = {};
      for (const name of ['bocha', 'tavily', 'serper', 'brave']) {
        const incoming = body.providers[name];
        if (!incoming || typeof incoming !== 'object') continue;
        const nextProvider = {};
        if (typeof incoming.baseUrl === 'string' && incoming.baseUrl.trim()) nextProvider.baseUrl = incoming.baseUrl.trim();
        if (typeof incoming.apiKey === 'string' && incoming.apiKey.trim()) nextProvider.apiKey = incoming.apiKey.trim();
        if (Object.keys(nextProvider).length) patch.providers[name] = nextProvider;
      }
    }
    if (!Object.keys(patch).length) throw new HttpError(400, '没有可保存的搜索配置');
    await saveConfig({ search: patch });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// 工作区信任（受限模式）
app.get('/api/workspace/trust', async (req, res, next) => {
  try {
    res.json({ ok: true, ...(await getTrustStatus()) });
  } catch (err) {
    next(err);
  }
});
app.post('/api/workspace/trust', async (req, res, next) => {
  try {
    const trusted = req.body?.trusted !== false;
    const r = await setTrust(trusted);
    if (trusted) {
      refreshMcpTools().catch(() => {});
    }
    res.json({ ok: true, ...r });
  } catch (err) {
    next(err);
  }
});

// ───────────────────────────── 本地扩展（Skills/命令/Hooks） ─────────────────────────────

app.get('/api/extensions', async (req, res, next) => {
  try {
    res.json({ ok: true, ...(await extensionsOverview()) });
  } catch (err) {
    next(err);
  }
});

// ───────────────────────────── MCP 客户端管理 ─────────────────────────────

app.get('/api/mcp/servers', requireCapability('mcp.manage'), async (req, res, next) => {
  try {
    res.json({ ok: true, configPath: mcpConfigPath(), servers: await readMcpServers(), status: getMcpStatus() });
  } catch (err) {
    next(err);
  }
});

app.put('/api/mcp/servers/:name', requireCapability('mcp.manage'), async (req, res, next) => {
  try {
    const name = String(req.params.name || '').trim();
    if (!/^[a-zA-Z0-9_-]{1,40}$/.test(name)) throw new HttpError(400, 'MCP server 名称只能包含字母/数字/下划线/短横线（1-40 字符）');
    const config = req.body?.config ?? req.body;
    if (!config || typeof config !== 'object' || (typeof config.command !== 'string' && typeof config.url !== 'string')) {
      throw new HttpError(400, 'MCP server 配置必须包含 command（stdio）或 url（HTTP）');
    }
    const servers = await readMcpServers();
    servers[name] = config;
    await writeMcpServers(servers);
    const status = await refreshMcpTools();
    res.json({ ok: true, name, status });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/mcp/servers/:name', requireCapability('mcp.manage'), async (req, res, next) => {
  try {
    const servers = await readMcpServers();
    if (!servers[req.params.name]) throw new HttpError(404, 'MCP server 不存在');
    delete servers[req.params.name];
    await writeMcpServers(servers);
    const status = await refreshMcpTools();
    res.json({ ok: true, status });
  } catch (err) {
    next(err);
  }
});

app.post('/api/mcp/test', requireCapability('mcp.manage'), async (req, res, next) => {
  try {
    const body = req.body || {};
    let config = body.config;
    if (!config && body.name) {
      const servers = await readMcpServers();
      config = servers[body.name];
    }
    if (!config) throw new HttpError(400, '请提供 MCP server 配置或已保存的名称');
    res.json(await testMcpServer(config));
  } catch (err) {
    next(err);
  }
});

app.post('/api/mcp/import', requireCapability('mcp.manage'), async (req, res, next) => {
  try {
    const body = req.body || {};
    const imported = normalizeImportConfig(body.config ?? body.mcpServers ?? body);
    const merged = { ...(await readMcpServers()), ...imported };
    await writeMcpServers(merged);
    const status = await refreshMcpTools();
    res.json({ ok: true, imported: Object.keys(imported), status });
  } catch (err) {
    next(err);
  }
});

app.post('/api/mcp/reload', requireCapability('mcp.manage'), async (req, res, next) => {
  try {
    res.json({ ok: true, status: await refreshMcpTools() });
  } catch (err) {
    next(err);
  }
});

// 会话分叉 / 回滚 / 快照
app.get('/api/conversations/:id/snapshots', async (req, res, next) => {
  try {
    res.json({ ok: true, snapshots: await listSnapshots(req.params.id) });
  } catch (err) {
    next(err);
  }
});
app.post('/api/conversations/:id/fork', async (req, res, next) => {
  try {
    const conv = await forkConversation(req.params.id, { snapshotIndex: req.body?.snapshotIndex ?? null, title: req.body?.title });
    try { recordEvent(req.params.id, 'forked', { newConversationId: conv.id, snapshotIndex: req.body?.snapshotIndex ?? null }); } catch { /* ignore */ }
    res.json({ ok: true, conversation: publicConversation(conv) });
  } catch (err) {
    next(err);
  }
});
app.post('/api/conversations/:id/rewind', async (req, res, next) => {
  try {
    const conv = await rewindConversation(req.params.id, req.body?.snapshotIndex);
    try { recordEvent(req.params.id, 'rewound', { snapshotIndex: req.body?.snapshotIndex }); } catch { /* ignore */ }
    res.json({ ok: true, conversation: publicConversation(conv) });
  } catch (err) {
    next(err);
  }
});

// ───────────────────────────── 对话（SSE） ─────────────────────────────

app.get('/api/chat/state', (req, res) => {
  const conversationId = String(req.query.conversationId || '');
  const since = Number(req.query.since) || 0;
  const queued = conversationQueues.get(conversationId) || [];
  const events = (queuedTurnEvents.get(conversationId) || []).filter((item) => item.seq > since);
  res.json({
    ok: true,
    busy: busyConversations.has(conversationId),
    queued: queued.length,
    position: queued.length,
    events,
    nextSeq: events.length ? events[events.length - 1].seq : since,
    queue: queued.map((item) => ({ id: item.id, message: String(item.message || '').slice(0, 120), createdAt: item.createdAt, priority: Boolean(item.priority), hasAttachments: Array.isArray(item.attachments) && item.attachments.length > 0 })),
  });
});

// Headless/程序化执行（v0.9.6）：非流式 JSON 结果；审批默认拒绝，可显式 approvalPolicy=allow（本机令牌保护）
app.post('/api/exec', requireCapability('process.exec'), async (req, res, next) => {
  const body = req.body || {};
  const message = String(body.message || '').trim();
  if (!message) return res.status(400).json({ error: 'message 不能为空' });
  if (String(body.approvalPolicy || '').toLowerCase() === 'allow') return res.status(400).json({ ok: false, error: 'approvalPolicy=allow 已移除；所有高风险工具必须由人类在界面中审批', code: 'APPROVAL_POLICY_FORBIDDEN' });
  const approvalPolicy = 'deny';
  let conversation;
  try {
    if (body.conversationId) conversation = await store.getConversation(String(body.conversationId));
    else conversation = await store.createConversation({ title: String(body.title || message.slice(0, 30)) });
  } catch (err) { return next(err); }
  if (!(await conversationProjectAllowed(req, conversation))) return res.status(403).json({ ok: false, error: '无权访问该会话所属项目', code: 'FORBIDDEN_PROJECT' });
  if (busyConversations.has(conversation.id)) return res.status(409).json({ error: '该会话正在执行中', busy: true, conversationId: conversation.id });
  busyConversations.add(conversation.id);
  const events = [];
  const controller = new AbortController();
  const timeoutMs = Math.max(1000, Math.min(30 * 60 * 1000, Number(body.timeoutMs) || 10 * 60 * 1000));
  const timer = setTimeout(() => controller.abort(new Error('headless 执行超时')), timeoutMs);
  timer.unref?.();
  try {
    const emit = (event, data) => {
      events.push({ event, data: event === 'approval_required' ? { id: data?.id, tool: data?.tool, risk: data?.risk } : data });
      if (event === 'approval_required' && data?.id) {
        try { resolveApproval(data.id, { decision: approvalPolicy === 'allow' ? 'allow' : 'deny' }, { conversationId: conversation.id }); } catch { /* ignore */ }
      }
    };
    const assistantMessage = await runAgentTurn({ conversation, content: message, attachments: Array.isArray(body.attachments) ? body.attachments : [], emit, signal: controller.signal });
    const out = {
      ok: true,
      conversationId: conversation.id,
      text: String(assistantMessage?.content || ''),
      message: assistantMessage || null,
      verification: conversation.lastVerification || assistantMessage?.verification || null,
      stats: conversation.stats || {},
      approvalPolicy,
      events: events.slice(-200),
    };
    res.json(out);
  } catch (err) {
    res.status(500).json({ ok: false, error: String(err?.message || err), conversationId: conversation.id, events: events.slice(-200) });
  } finally {
    clearTimeout(timer);
    busyConversations.delete(conversation.id);
  }
});

app.post('/api/chat', async (req, res, next) => {
  const { conversationId, message, attachments, approvalPlanId } = req.body || {};
  if (!conversationId) {
    res.status(400).json({ error: '缺少会话 ID' });
    return;
  }
  const approvalId = typeof approvalPlanId === 'string' ? approvalPlanId.trim() : '';
  let messageText = typeof message === 'string' ? message.trim() : '';
  const resume = req.body?.resume === true;
  if (!approvalId && !messageText && !resume) {
    res.status(400).json({ error: '消息内容不能为空' });
    return;
  }
  // 用户自定义斜杠命令：/name args → 展开为命令模板
  if (!approvalId && !resume && messageText.startsWith('/')) {
    try {
      const cmd = await resolveCommand(messageText);
      if (cmd) messageText = cmd.content;
    } catch {
      /* ignore */
    }
  }

  let conversation;
  try {
    conversation = await store.getConversation(conversationId);
  } catch (err) {
    res.status(404).json({ error: '会话不存在' });
    return;
  }

  try {
    const earlyConv = await store.getConversation(conversationId);
    if (earlyConv && !(await conversationProjectAllowed(req, earlyConv))) return res.status(403).json({ error: '无权访问该会话所属项目', code: 'FORBIDDEN_PROJECT' });
  } catch { /* ignore */ }
  if (busyConversations.has(conversationId)) {
    if (messageText) {
      const priority = req.body?.priority === true;
      const item = {
        id: 'q_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
        message: messageText,
        attachments: sanitizeChatAttachments(attachments),
        createdAt: Date.now(),
        priority,
      };
      const list = conversationQueues.get(conversationId) || [];
      // 插队：优先级消息放到队首，当前执行流结束后优先于普通排队消息执行
      if (priority) list.unshift(item);
      else list.push(item);
      conversationQueues.set(conversationId, list);
      const position = priority ? 1 : list.length;
      res.status(202).json({ queued: true, priority, queueId: item.id, position });
      return;
    }
    res.status(409).json({ busy: true, error: '该对话正在执行中' });
    return;
  }

  busyConversations.add(conversationId);
  let sseStarted = false;
  let controller = null;
  let send = () => {};

  try {
    // 锚点计划批准校验（全部在 try 内，失败会走 finally 释放 busy 锁）
    let planContext = '';
    if (approvalId) {
      const pending = conversation.pendingPlan;
      if (!pending || pending.id !== approvalId || pending.status !== 'pending') {
        throw new HttpError(400, '锚点计划不存在或已被处理，请刷新后重试');
      }
      planContext = pending.plan;
      pending.status = 'approved';
      pending.approvedAt = Date.now();
      if (typeof req.body?.planText === 'string' && req.body.planText.trim()) {
        planContext = req.body.planText.trim();
        pending.plan = planContext;
        await saveAnchorPlan(conversation.id, planContext).catch(() => {});
      }
      recordEvent(conversation.id, 'plan_approved', { planId: approvalId });
      await store.saveConversation(conversation);
    }

    // 校验附件路径，只允许 uploads/ workspace/
    const safeAttachments = sanitizeChatAttachments(attachments);
    let pendingRefsContext = '';
    if (approvalId) pendingRefsContext = conversation.pendingPlan?.refsContext || '';
    let refsContext = '';
    if (!approvalId && !resume && messageText.includes('@')) {
      try {
        const refsResult = await buildRefsContext(messageText);
        refsContext = refsResult.context || '';
      } catch {
        /* @ 引用失败不阻塞对话 */
      }
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    if (typeof res.flushHeaders === 'function') res.flushHeaders();
    sseStarted = true;

    send = (event, data) => {
      if (res.writableEnded) return;
      try {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      } catch {
        /* 客户端已断开 */
      }
    };

    controller = new AbortController();
    activeTurnControllers.set(conversationId, controller);
    // 注意：Node 的 req 'close' 在请求体读完时就可能触发，不能用来判断客户端断开；用 res 'close'
    res.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });

    send('meta', { conversationId });
    if (resume) {
      const cp = await readCheckpoint(conversationId);
      if (!cp) throw new HttpError(409, '没有可续跑的检查点（任务可能已完成）');
      recordEvent(conversationId, 'resume', { round: cp.round, maxRounds: cp.maxRounds, status: cp.status });
      send('resume', { checkpoint: cp });
      const assistantMessage = await runAgentTurn({
        conversation,
        content: '',
        attachments: [],
        emit: send,
        signal: controller.signal,
        systemContext: `【续跑任务】\n${checkpointSummary(cp)}\n请从中断处继续完成原始任务，不要重复已经完成的步骤；完成后简要说明结果。`,
        skipUserTurn: true,
      });
      send('message', { message: assistantMessage, title: conversation.title, resumed: true });
      return;
    }
    if (approvalId) {
      // 执行已批准的锚点计划：不再追加用户消息，直接带计划上下文执行
      send('plan_approved', { planId: approvalId });
      const assistantMessage = await runAgentTurn({
        conversation,
        content: '',
        attachments: [],
        emit: send,
        signal: controller.signal,
        systemContext: `【用户已批准以下任务锚点计划，请按计划逐步执行，完成一步更新进度，最后按验收标准自检】\n\n${planContext}${pendingRefsContext ? `\n\n${pendingRefsContext}` : ''}`,
        skipUserTurn: true,
      });
      send('message', { message: assistantMessage, title: conversation.title, planId: approvalId });
      return;
    }

    const cfg = loadConfig();
    const planningEnabled = cfg.agent.planMode !== false;
    const classification = classifyTask(messageText, { attachments: safeAttachments });
    if (planningEnabled && classification.level !== 'short') {
      // 长/不确定任务：先规划，不执行工具
      store.appendUserTurn(conversation, { content: messageText, attachments: safeAttachments });
      conversation.stats = conversation.stats || {};
      conversation.stats.turns = Number(conversation.stats.turns || 0) + 1;
      conversation.stats.estimated = true;
      conversation.stats.updatedAt = Date.now();
      await store.saveConversation(conversation);
      send('plan_generating', { level: classification.level, reasons: classification.reasons });
      const { planText } = await generateAnchorPlan({
        conversation,
        content: messageText,
        attachments: safeAttachments,
        signal: controller.signal,
        config: cfg,
      });
      const planId = 'plan_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      await saveAnchorPlan(conversation.id, planText).catch(() => {});
      conversation.pendingPlan = {
        id: planId,
        status: 'pending',
        plan: planText,
        userContent: messageText,
        attachments: safeAttachments,
        refsContext,
        level: classification.level,
        reasons: classification.reasons,
        createdAt: Date.now(),
      };
      recordEvent(conversation.id, 'plan_created', {
        planId,
        level: classification.level,
        reasons: classification.reasons,
        steps: classification.estimatedSteps,
      });
      await store.saveConversation(conversation);
      send('plan_ready', {
        planId,
        plan: planText,
        level: classification.level,
        reasons: classification.reasons,
        estimatedSteps: classification.estimatedSteps,
      });
      return;
    }

    const assistantMessage = await runAgentTurn({
      conversation,
      content: messageText,
      attachments: safeAttachments,
      emit: send,
      signal: controller.signal,
      systemContext: refsContext,
    });
    send('message', { message: assistantMessage, title: conversation.title });
  } catch (err) {
    if (!sseStarted) {
      const status = Number.isInteger(err?.status) ? err.status : 500;
      if (status >= 500) console.error('[chat] 对话失败：', err);
      if (!res.headersSent) res.status(status).json({ error: err?.message || '对话失败' });
    } else {
      console.error('[chat] 对话失败：', err);
      send('error', { message: err?.message || '对话失败，请稍后重试' });
    }
  } finally {
    if (controller && activeTurnControllers.get(conversationId) === controller) activeTurnControllers.delete(conversationId);
    if (sseStarted) {
      send('done', {});
      try {
        res.end();
      } catch {
        /* ignore */
      }
    }
    releaseOrContinue(conversationId);
  }
});

app.post('/api/conversations/:id/cancel', (req, res) => {
  const id = req.params.id;
  const controller = activeTurnControllers.get(id);
  if (controller) controller.abort();
  conversationQueues.delete(id);
  try { recordEvent(id, 'turn_cancelled', { hadRunningTurn: Boolean(controller) }); } catch { /* ignore */ }
  res.json({ ok: true, cancelled: Boolean(controller) });
});

app.get('/api/conversations/:id/busy', (req, res) => {
  res.json({
    ok: true,
    busy: busyConversations.has(req.params.id),
    queue: (conversationQueues.get(req.params.id) || []).map((x) => ({ id: x.id, message: x.message, createdAt: x.createdAt })),
  });
});
app.delete('/api/conversations/:id/queue', (req, res) => {
  conversationQueues.delete(req.params.id);
  res.json({ ok: true });
});

// 会话检查点 / 续跑查询
app.get('/api/conversations/:id/checkpoint', async (req, res, next) => {
  try {
    const cp = await readCheckpoint(req.params.id);
    res.json({ ok: true, checkpoint: cp, summary: cp ? checkpointSummary(cp) : '' });
  } catch (err) {
    next(err);
  }
});
app.get('/api/checkpoints/pending', async (req, res, next) => {
  try {
    const list = await listPendingCheckpoints();
    res.json({ ok: true, checkpoints: list.map((c) => ({ ...c, summary: checkpointSummary(c) })) });
  } catch (err) {
    next(err);
  }
});

// 工具审批（AutoApprove 关闭时的关键操作）
app.get('/api/approvals', async (req, res, next) => {
  try {
    const all = listPendingApprovals(String(req.query.conversationId || ''));
    const visible = [];
    for (const a of all) {
      let conv = null;
      try { conv = await store.getConversation(a.conversationId); } catch { /* ignore */ }
      if (conv && !(await conversationProjectAllowed(req, conv))) continue;
      visible.push(a);
    }
    res.json({ ok: true, approvals: visible });
  } catch (err) { next(err); }
});

app.post('/api/approvals/:id', async (req, res, next) => {
  try {
    const { decision, scope, conversationId } = req.body || {};
    const pending = listPendingApprovals('').find((a) => a.id === req.params.id);
    if (!pending) { res.status(404).json({ ok: false, message: '审批请求不存在或已过期' }); return; }
    let conv = null;
    try { conv = await store.getConversation(pending.conversationId); } catch { /* ignore */ }
    if (conv && !(await conversationProjectAllowed(req, conv))) { res.status(403).json({ ok: false, message: '无权审批该会话所属项目', code: 'FORBIDDEN_PROJECT' }); return; }
    const result = resolveApproval(req.params.id, { decision, scope }, { conversationId: conversationId || req.query.conversationId });
    if (!result.ok) {
      res.status(result.code === 'FORBIDDEN' ? 403 : 404).json({ ok: false, message: result.message });
      return;
    }
    res.json(result);
  } catch (err) { next(err); }
});

// P2 自检 / 反幻觉
app.post('/api/conversations/:id/selfcheck', async (req, res, next) => {
  try {
    const conv = await store.getConversation(req.params.id);
    res.json({ ok: true, ...selfCheckConversation(conv) });
  } catch (err) { next(err); }
});

// P2 统计图表 / 权限矩阵
app.get('/api/stats/global', async (req, res, next) => {
  try {
    const list = await store.listConversations();
    let turns = 0, steps = 0, tokens = 0, cached = 0, prompt = 0;
    for (const item of list) {
      const conv = await store.getConversation(item.id).catch(() => null);
      const st = (conv && conv.stats) || {};
      turns += Number(st.turns || 0);
      steps += Number(st.steps || 0);
      tokens += Number(st.totalTokens || 0);
      cached += Number(st.cachedTokens || 0);
      prompt += Number(st.promptTokens || 0);
    }
    res.json({
      ok: true,
      conversations: list.length,
      turns,
      steps,
      tokens,
      cacheHitRate: prompt ? Math.min(1, cached / prompt) : 0,
      usageNote: '本地统计来自供应商返回的 usage 或本地 token 估算（estimated）；不等同于供应商账单，也不代表实际计费',
    });
  } catch (err) { next(err); }
});
// 人工接管/释放（P0）：浏览器/桌面
app.get('/api/takeover', (req, res) => res.json({ ok: true, ...takeoverStatus() }));
app.post('/api/takeover', (req, res, next) => {
  try {
    const body = req.body || {};
    const action = String(body.action || 'status');
    const kind = String(body.kind || 'all');
    let st;
    if (action === 'acquire') st = acquireTakeover(kind === 'all' ? 'all' : kind, { ttlMs: body.ttlMs, reason: body.reason || '人工接管', by: body.by || 'user', source: 'api' });
    else if (action === 'release') st = releaseTakeover(kind);
    else st = takeoverStatus();
    snapshotTakeover();
    res.json({ ok: true, ...st });
  } catch (err) { next(err); }
});

app.get('/api/permissions', (req, res) => {
  const cfg = loadConfig();
  const policy = effectivePermissions();
  res.json({ ok: true, autoApprove: policy.autoApprove, planMode: policy.planMode, blacklist: cfg.computer?.blacklist || [], levels: policy.levels, gates: readGatePolicies(), defaultGates: DEFAULT_GATE_POLICIES, gateNames: GATE_NAMES });
});
app.post('/api/permissions', async (req, res, next) => {
  try {
    const body = req.body || {};
    const patch = {};
    if (body.autoApprove !== undefined || body.planMode !== undefined) {
      patch.agent = {};
      if (body.autoApprove !== undefined) patch.agent.autoApprove = Boolean(body.autoApprove);
      if (body.planMode !== undefined) patch.agent.planMode = Boolean(body.planMode);
    }
    if (Array.isArray(body.blacklist)) patch.computer = { blacklist: body.blacklist.map(String).slice(0, 50) };
    const next = await saveConfig(patch);
    if (patch.agent && patch.agent.autoApprove !== undefined) {
      writePermissionsFile({ autoApprove: next.agent.autoApprove === true });
    }
    if (body.gates && typeof body.gates === 'object') writeGatePolicies(body.gates);
    res.json({ ok: true, gates: readGatePolicies() });
  } catch (err) { next(err); }
});

// ───────────────────────────── 调度内核 / 定时任务框架 ─────────────────────────────
app.get('/api/schedules', (req, res) => {
  res.json({ ok: true, schedules: listSchedules(), status: schedulerKernel.status() });
});
app.get('/api/scheduler/status', (req, res) => res.json({ ok: true, ...schedulerKernel.status() }));
app.get('/api/scheduler/job-types', (req, res) => res.json({ ok: true, jobTypes: schedulerKernel.registry.listJobTypes(), triggerTypes: schedulerKernel.registry.listTriggerTypes() }));
app.get('/api/scheduler/dead-letters', (req, res) => {
  res.json({ ok: true, deadLetters: schedulerKernel.listDeadLetters({ scheduleId: String(req.query.scheduleId || ''), limit: Number(req.query.limit) || 50 }) });
});
app.post('/api/scheduler/dead-letters/:id/retry', (req, res, next) => {
  try {
    const r = schedulerKernel.retryDeadLetter(req.params.id);
    res.status(202).json({ ok: true, runId: r.run.id, run: schedulerKernel.publicRun(r.run), deadLetter: r.deadLetter });
  } catch (err) { next(err); }
});
app.get('/api/scheduler/runs', (req, res) => {
  res.json({ ok: true, runs: schedulerKernel.listRuns({ scheduleId: String(req.query.scheduleId || ''), status: String(req.query.status || ''), limit: Number(req.query.limit) || 50 }) });
});
app.post('/api/scheduler/reload-extensions', async (req, res, next) => {
  try {
    const info = await schedulerKernel.loadExtensions();
    await schedulerKernel.saveSchedules();
    res.json({ ok: true, extensions: info, status: schedulerKernel.status() });
  } catch (err) { next(err); }
});
app.post('/api/scheduler/emit', async (req, res, next) => {
  try {
    const event = String(req.body?.event || '').trim();
    if (!event) throw new HttpError(400, 'event 不能为空');
    const r = await schedulerKernel.emitEvent(event, req.body?.payload && typeof req.body.payload === 'object' ? req.body.payload : {});
    res.json(r);
  } catch (err) { next(err); }
});
app.post('/api/scheduler/pause', (req, res) => { schedulerKernel.paused = req.body?.paused !== false; res.json({ ok: true, paused: schedulerKernel.paused }); });
app.post('/api/scheduler/runs/:runId/cancel', (req, res) => {
  const r = schedulerKernel.cancelRun(req.params.runId);
  if (!r.ok) { res.status(404).json(r); return; }
  res.json(r);
});
app.post('/api/schedules', requireCapability('schedule.manage'), async (req, res, next) => {
  try {
    const body = req.body || {};
    const schedule = schedulerKernel.createSchedule(body);
    await schedulerKernel.saveSchedules();
    res.json({ ok: true, id: schedule.id, schedule: schedulerKernel.publicSchedule(schedule), nextAt: schedule.nextAt });
  } catch (err) { next(err); }
});
app.get('/api/schedules/:id', (req, res, next) => {
  try {
    const s = schedulerKernel.schedules.get(String(req.params.id));
    if (!s) throw new HttpError(404, '定时任务不存在');
    res.json({ ok: true, schedule: schedulerKernel.publicSchedule(s) });
  } catch (err) { next(err); }
});
app.patch('/api/schedules/:id', requireCapability('schedule.manage'), async (req, res, next) => {
  try {
    const s = schedulerKernel.updateSchedule(req.params.id, req.body || {});
    await schedulerKernel.saveSchedules();
    res.json({ ok: true, schedule: schedulerKernel.publicSchedule(s) });
  } catch (err) { next(err); }
});
app.delete('/api/schedules/:id', requireCapability('schedule.manage'), async (req, res) => {
  const result = schedulerKernel.removeSchedule(req.params.id);
  if (!result.ok) { res.status(404).json(result); return; }
  await schedulerKernel.saveSchedules().catch(() => {});
  res.json(result);
});
app.post('/api/schedules/:id/run', requireCapability('schedule.manage'), (req, res, next) => {
  try {
    const run = schedulerKernel.runNow(req.params.id, { payload: req.body?.payload && typeof req.body.payload === 'object' ? req.body.payload : null });
    res.status(202).json({ ok: true, runId: run.id, run: schedulerKernel.publicRun(run) });
  } catch (err) { next(err); }
});
app.post('/api/schedules/:id/pause', requireCapability('schedule.manage'), async (req, res, next) => {
  try {
    schedulerKernel.updateSchedule(req.params.id, { enabled: false });
    await schedulerKernel.saveSchedules();
    res.json({ ok: true, id: req.params.id, enabled: false });
  } catch (err) { next(err); }
});
app.post('/api/schedules/:id/resume', requireCapability('schedule.manage'), async (req, res, next) => {
  try {
    const cur = schedulerKernel.schedules.get(String(req.params.id));
    if (!cur) throw new HttpError(404, '定时任务不存在');
    const patch = { enabled: true };
    if (cur.trigger.type !== 'event' && cur.trigger.type !== 'manual' && (cur.nextAt === null || cur.nextAt === undefined)) {
      patch.trigger = cur.trigger; // 触发重算 nextAt
    }
    schedulerKernel.updateSchedule(req.params.id, patch);
    await schedulerKernel.saveSchedules();
    res.json({ ok: true, id: req.params.id, enabled: true, nextAt: schedulerKernel.schedules.get(String(req.params.id)).nextAt });
  } catch (err) { next(err); }
});
app.get('/api/schedules/:id/runs', (req, res) => {
  res.json({ ok: true, runs: schedulerKernel.listRuns({ scheduleId: req.params.id, limit: Number(req.query.limit) || 50, status: String(req.query.status || '') }) });
});

// P2 对外 HTTP API（供 CLI/自动化调用）
app.post('/api/public/run', async (req, res, next) => {
  try {
    const message = String((req.body || {}).message || '').trim();
    if (!message) throw new HttpError(400, 'message 不能为空');
    const conv = await store.createConversation({ title: message.slice(0, 30) });
    const assistant = await runAgentTurn({ conversation: conv, content: message, attachments: [], emit: () => {} });
    res.json({ ok: true, conversationId: conv.id, content: String(assistant?.content || ''), selfCheck: assistant?.selfCheck || conv.lastSelfCheck || null });
  } catch (err) { next(err); }
});

// 媒体理解 / 生成 API
app.post('/api/media/understand', async (req, res, next) => {
  try {
    const { kind, path: rel, prompt } = req.body || {};
    const abs = resolveDataPath(String(rel || ''), { mustExist: true });
    if (kind === 'image') {
      res.json({ ok: true, text: await mediaDescribeImage(abs, { prompt }) });
      return;
    }
    if (kind === 'video') {
      res.json({ ok: true, ...(await mediaDescribeVideo(abs, { prompt })) });
      return;
    }
    if (kind === 'audio') {
      res.json({ ok: true, text: await mediaTranscribe(abs) });
      return;
    }
    throw new HttpError(400, 'kind 仅支持 image/video/audio');
  } catch (err) { next(err); }
});
app.post('/api/media/generate', async (req, res, next) => {
  try {
    const { kind, prompt, options } = req.body || {};
    if (kind === 'image') {
      res.json({ ok: true, ...(await mediaGenImage(String(prompt || ''), options || {})) });
      return;
    }
    if (kind === 'audio') {
      res.json({ ok: true, ...(await mediaGenSpeech(String(prompt || ''), options || {})) });
      return;
    }
    if (kind === 'video') {
      res.json({ ok: true, ...(await mediaGenVideo(String(prompt || ''), options || {})) });
      return;
    }
    throw new HttpError(400, 'kind 仅支持 image/audio/video');
  } catch (err) { next(err); }
});

// 媒体编辑 API
app.post('/api/media/op', async (req, res, next) => {
  try {
    const { op, path: rel, ...options } = req.body || {};
    const abs = resolveDataPath(String(rel || ''), { mustExist: true });
    let result;
    if (op === 'probe') {
      const ext = path.extname(abs).toLowerCase();
      const isImage = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.tiff'].includes(ext);
      result = isImage ? await mediaProbeImage(abs) : await mediaProbe(abs);
    } else if (op === 'video_trim') result = await mediaTrim(abs, options);
    else if (op === 'video_convert') result = await mediaConvert(abs, options);
    else if (op === 'video_frames') result = await mediaFrames(abs, options);
    else if (op === 'extract_audio') result = await mediaExtractAudio(abs, options);
    else if (op === 'audio_edit') result = await mediaAudioEdit(abs, options);
    else if (op === 'image_edit') result = await mediaImageEdit(abs, options);
    else if (op === 'video_speed') result = await mediaSpeed(abs, options);
    else if (op === 'video_reverse') result = await mediaReverse(abs);
    else if (op === 'video_rotate') result = await mediaRotateFlip(abs, options);
    else if (op === 'video_fade') result = await mediaFade(abs, options);
    else if (op === 'video_subtitles') result = await mediaSubtitles(abs, options);
    else if (op === 'images_to_video') {
      const images = (options.paths || []).map((p) => resolveDataPath(String(p), { mustExist: true }));
      result = await mediaImagesToVideo(images, options);
    }
    else if (op === 'video_concat') {
      const inputs = (options.paths || []).map((p) => resolveDataPath(String(p), { mustExist: true }));
      if (inputs.length < 2) throw new HttpError(400, '至少需要两个视频');
      result = await mediaConcat(inputs, {});
    } else throw new HttpError(400, '不支持的操作：' + op);
    res.json({ ok: true, result });
  } catch (err) { next(err); }
});

// P1 代码工程：写入 / 预览
function codeDirSafe(rel) {
  const root = path.join(WORKSPACE_DIR, 'code');
  const clean = String(rel || '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!clean || clean.includes('..') || clean.includes('\0')) throw new HttpError(400, '非法路径');
  const abs = path.resolve(root, clean);
  const relToRoot = path.relative(root, abs);
  if (!relToRoot || relToRoot.startsWith('..') || path.isAbsolute(relToRoot)) throw new HttpError(400, '路径越界');
  return { root, abs, rel: relToRoot.split(path.sep).join('/') };
}
app.post('/api/code/write', async (req, res, next) => {
  try {
    const { path: rel, content } = req.body || {};
    const { abs, rel: safeRel } = codeDirSafe(rel);
    await fsp.mkdir(path.dirname(abs), { recursive: true });
    await fsp.writeFile(abs, String(content ?? ''), 'utf8');
    const check = await checkCode({ content: String(content ?? ''), language: path.extname(safeRel).slice(1) }).catch((err) => ({ ok: false, message: err.message }));
    res.json({ ok: true, path: 'workspace/code/' + safeRel, check });
  } catch (err) { next(err); }
});
app.get('/api/code/preview', async (req, res, next) => {
  try {
    const { abs } = codeDirSafe(req.query.path);
    const text = await fsp.readFile(abs);
    const ext = path.extname(abs).toLowerCase();
    const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.md': 'text/markdown; charset=utf-8', '.svg': 'image/svg+xml' };
    res.type(types[ext] || 'text/plain; charset=utf-8').send(text);
  } catch (err) { next(err); }
});

// P1 Computer Use 屏幕操控（急停优先）
app.get('/api/computer/foreground', requireCapability('computer.input'), denyInSafeMode('电脑控制'), async (req, res, next) => {
  try { res.json({ ok: true, ...(await getForeground()) }); } catch (err) { next(err); }
});
app.post('/api/computer/stop', (req, res) => {
  const stopped = setEmergencyStop(Boolean((req.body || {}).stop));
  res.json({ ok: true, stopped });
});
app.post('/api/computer/screenshot', requireCapability('computer.input'), denyInSafeMode('电脑控制'), async (req, res, next) => {
  try { res.json({ ok: true, ...(await screenshot()) }); } catch (err) { next(new HttpError(400, err.message)); }
});
app.post('/api/computer/input', requireCapability('computer.input'), denyInSafeMode('电脑控制'), async (req, res, next) => {
  try { res.json({ ok: true, ...(await input(req.body || {})) }); } catch (err) { next(new HttpError(400, err.message)); }
});

// P1 代码工程：本地运行 / 打包
app.post('/api/code/run', requireCapability('code.run'), denyInSafeMode('code-run'), async (req, res, next) => {
  try {
    const { path: rel, args: runArgs, timeoutMs } = req.body || {};
    const result = await runCodeFileSafe(String(rel || ''), {
      args: Array.isArray(runArgs) ? runArgs.map(String) : [],
      timeoutMs: Math.min(Math.max(Number(timeoutMs) || 15000, 1000), 600000),
    });
    res.json({
      ok: result.ok,
      path: result.path,
      code: result.exitCode,
      exitCode: result.exitCode,
      stdout: result.stdout,
      stderr: result.stderr,
      timedOut: result.timedOut,
    });
  } catch (err) { next(err); }
});
app.post('/api/code/pack', async (req, res, next) => {
  try {
    const artifacts = path.join(WORKSPACE_DIR, 'artifacts');
    await fsp.mkdir(artifacts, { recursive: true });
    const zipPath = path.join(artifacts, 'code-' + Date.now().toString(36) + '.zip');
    const src = path.join(WORKSPACE_DIR, 'code');
    const result = await new Promise((resolve) => {
      const cmd = "Compress-Archive -Path '" + src + "\\*' -DestinationPath '" + zipPath + "' -Force";
      const child = spawn('powershell.exe', ['-NoProfile', '-Command', cmd], { windowsHide: true });
      let stderr = '';
      child.stderr.on('data', (c) => (stderr += c.toString()));
      child.on('error', (err) => resolve({ ok: false, message: err.message }));
      child.on('close', (code) => resolve(code === 0 ? { ok: true } : { ok: false, message: stderr }));
    });
    if (!result.ok) throw new HttpError(500, '打包失败：' + (result.message || ''));
    const stat = await fsp.stat(zipPath);
    res.json({ ok: true, path: 'workspace/artifacts/' + path.basename(zipPath), size: stat.size });
  } catch (err) { next(err); }
});

// P1 代码语法检查
app.post('/api/code/check', async (req, res, next) => {
  try {
    const result = await checkCode(req.body || {});
    res.json({ ok: result.ok === true, ...result });
  } catch (err) {
    next(err);
  }
});

// AskUser 主动提问
app.get('/api/questions', (req, res) => {
  res.json({ ok: true, questions: listQuestions(String(req.query.conversationId || '')) });
});
app.post('/api/questions/:id', (req, res) => {
  const result = resolveQuestion(req.params.id, (req.body || {}).answer);
  if (!result.ok) {
    res.status(404).json({ ok: false, message: result.message });
    return;
  }
  res.json(result);
});

// 锚点计划：查看 / 修改 / 取消
app.get('/api/conversations/:id/plan', async (req, res, next) => {
  try {
    const conv = await store.getConversation(req.params.id);
    res.json({
      ok: true,
      pendingPlan: conv.pendingPlan || null,
      anchorPlan: await readAnchorPlan(req.params.id),
      path: `memory/conversations/${req.params.id}/anchor-plan.md`,
    });
  } catch (err) {
    next(err);
  }
});

app.put('/api/conversations/:id/plan', async (req, res, next) => {
  try {
    const conv = await store.getConversation(req.params.id);
    const planText = String(req.body?.planText || '').trim();
    if (!planText) throw new HttpError(400, '计划内容不能为空');
    if (!conv.pendingPlan || conv.pendingPlan.status !== 'pending') throw new HttpError(400, '当前没有待确认的锚点计划');
    conv.pendingPlan.plan = planText;
    conv.pendingPlan.editedAt = Date.now();
    await saveAnchorPlan(conv.id, planText);
    recordEvent(conv.id, 'plan_edited', { planId: conv.pendingPlan.id });
    await store.saveConversation(conv);
    res.json({ ok: true, plan: planText });
  } catch (err) {
    next(err);
  }
});

app.post('/api/conversations/:id/plan/reject', async (req, res, next) => {
  try {
    const conv = await store.getConversation(req.params.id);
    const planId = String(req.body?.planId || '');
    if (!conv.pendingPlan || (planId && conv.pendingPlan.id !== planId)) throw new HttpError(400, '没有待确认的锚点计划');
    conv.pendingPlan.status = 'rejected';
    conv.pendingPlan.rejectedAt = Date.now();
    recordEvent(conv.id, 'plan_rejected', { planId: conv.pendingPlan.id });
    await store.saveConversation(conv);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ───────────────────────────── 文件 ─────────────────────────────

app.post('/api/upload', (req, res, next) => {
  upload.array('files', 10)(req, res, async (err) => {
    if (err) {
      const status = err.status || (err.code === 'LIMIT_FILE_SIZE' ? 413 : 400);
      const message =
        err.code === 'LIMIT_FILE_SIZE'
          ? `文件太大，单个文件不能超过 ${Math.round(MAX_UPLOAD_BYTES / 1024 / 1024)}MB`
          : err.message || '上传失败';
      res.status(status).json({ error: message });
      return;
    }
    try {
      const files = (req.files || []).map((file) => {
        const info = fileInfo(file.path);
        return { path: info.path, name: decodeOriginalName(file.originalname), size: info.size, mime: mimeOf(file.path) };
      });
      res.json({ files });
    } catch (error) {
      next(error);
    }
  });
});

app.get('/api/files', async (req, res, next) => {
  try {
    const folder = req.query.folder || 'all';
    let dirs;
    const convId = String(req.query.conversationId || '').trim();
    let scope = '';
    if (/^c_[a-zA-Z0-9]+$/.test(convId)) { try { const c = await store.getConversation(convId); scope = String(c.projectRoot || `sessions/${convId}`); } catch { /* ignore */ } }
    if (folder === 'uploads') dirs = [scope ? path.join(UPLOADS_DIR, scope) : UPLOADS_DIR];
    else if (folder === 'workspace') dirs = [scope ? path.join(WORKSPACE_DIR, scope) : WORKSPACE_DIR];
    else dirs = [scope ? path.join(WORKSPACE_DIR, scope) : WORKSPACE_DIR, scope ? path.join(UPLOADS_DIR, scope) : UPLOADS_DIR];
    let files = dirs.flatMap((dir) => listFilesRecursive(dir, { maxFiles: 500 }));
    if (!scope) files = files.filter((f) => !/^(?:workspace|uploads)\/(?:sessions|projects)\/[A-Za-z0-9_]+(?:\/|$)/.test(String(f.path || '').replace(/\\/g, '/')));
    files.sort((a, b) => b.mtime - a.mtime);
    res.json({ files });
  } catch (err) {
    next(err);
  }
});

async function scopedResolveDataPath(req, relPath, opts = {}) {
  const id = String(req.query.conversationId || req.body?.conversationId || '').trim();
  const raw = String(relPath || '').replace(/\\/g, '/');
  const hasScope = /^(?:workspace|uploads)\/(?:sessions|projects)\/[A-Za-z0-9_]+(?:\/|$)/.test(raw);
  let root = '';
  if (/^c_[a-zA-Z0-9]+$/.test(id)) {
    try { const conv = await store.getConversation(id); root = String(conv.projectRoot || `sessions/${id}`); } catch { root = ''; }
  }
  if (hasScope) {
    if (!root) throw new HttpError(403, '访问会话作用域文件需要匹配的 conversationId');
    if (!raw.startsWith(`workspace/${root}/`) && !raw.startsWith(`uploads/${root}/`)) throw new HttpError(403, '禁止跨会话访问文件');
    const { runWithProjectRoot } = await import('./util.js');
    return runWithProjectRoot(root, () => resolveDataPath(raw, opts));
  }
  if (!root) return resolveDataPath(raw, opts);
  const { runWithProjectRoot } = await import('./util.js');
  // 不捕获 resolveDataPath 的 404/403 后回退全局，否则会话隔离会被绕过
  return runWithProjectRoot(root, () => resolveDataPath(raw, opts));
}

app.get('/api/files/raw', async (req, res, next) => {
  try {
    const abs = await scopedResolveDataPath(req, String(req.query.path || ''), { mustExist: true });
    const stat = await fsp.stat(abs);
    const ext = path.extname(abs).toLowerCase();
    const isActiveHtml = ['.html', '.htm', '.xhtml'].includes(ext);
    const isSvg = ext === '.svg';
    const filename = encodeURIComponent(path.basename(abs));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // 防同源存储型 XSS：HTML 一律按纯文本/附件返回；SVG 禁脚本并加 CSP 沙箱
    if (isActiveHtml) {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${filename}`);
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    } else if (isSvg) {
      res.setHeader('Content-Type', 'image/svg+xml');
      res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${filename}`);
      res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    } else {
      res.setHeader('Content-Type', mimeOf(abs));
      res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${filename}`);
    }
    res.setHeader('Content-Length', stat.size);
    res.setHeader('Cache-Control', 'no-cache');
    fs.createReadStream(abs).pipe(res);
  } catch (err) {
    next(err);
  }
});

app.get('/api/files/download', async (req, res, next) => {
  try {
    const abs = await scopedResolveDataPath(req, String(req.query.path || ''), { mustExist: true });
    res.download(abs, path.basename(abs), (err) => {
      if (err && !res.headersSent) next(err);
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/files/preview', async (req, res, next) => {
  try {
    const abs = await scopedResolveDataPath(req, String(req.query.path || ''), { mustExist: true });
    const data = await previewFile(abs);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

app.post('/api/files/save', async (req, res, next) => {
  try {
    const { path: relPath, editKind, html, text, sheets } = req.body || {};
    const abs = await scopedResolveDataPath(req, String(relPath || ''), { mustExist: true, allowedRoots: ['uploads', 'workspace'] });
    let targetRel = toRelPath(abs);
    let targetAbs = abs;
    let copied = false;

    // 富文本编辑只允许 .docx，且保存前检查是否会丢失图片/页眉页脚等复杂元素
    if (editKind === 'html') {
      if (path.extname(abs).toLowerCase() !== '.docx') throw new HttpError(400, '仅 .docx 文档支持在线富文本保存');
      const lossy = await docxLossyFeatures(abs);
      if (lossy.length) {
        throw new HttpError(409, `该 Word 文档包含 ${lossy.join('、')} 等复杂元素，在线编辑保存会丢失这些内容，已阻止保存。请改用查找替换（doc_find_replace）或下载后用 Word 编辑。`);
      }
    }

    // 保护用户上传的原文件：对 uploads/ 下的文件保存时自动另存到 workspace/
    if (targetRel.startsWith('uploads/')) {
      const name = path.basename(abs, path.extname(abs));
      const ext = path.extname(abs);
      const baseName = `${sanitizeFilename(name)}-编辑版`;
      let outName = `${baseName}${ext}`;
      for (let i = 2; i <= 50 && fs.existsSync(path.join(WORKSPACE_DIR, outName)); i += 1) {
        outName = `${baseName}-${i}${ext}`;
      }
      targetAbs = resolveDataPath(`workspace/${outName}`, { allowedRoots: ['workspace'] });
      await fsp.mkdir(WORKSPACE_DIR, { recursive: true });
      await fsp.copyFile(abs, targetAbs);
      targetRel = toRelPath(targetAbs);
      copied = true;
    }

    const result = await saveEditedFile(targetAbs, editKind, { html, text, sheets });
    const stat = await fsp.stat(targetAbs);
    res.json({ ok: true, path: toRelPath(targetAbs), size: stat.size, copied, files: [fileInfo(targetAbs)] });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/files', async (req, res, next) => {
  try {
    const abs = await scopedResolveDataPath(req, String(req.query.path || ''), { mustExist: true });
    const rel = toRelPath(abs);
    if (!rel.startsWith('uploads/') && !rel.startsWith('workspace/')) {
      throw new HttpError(400, '只能删除上传文件或生成文件');
    }
    await fsp.unlink(abs);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ───────────────────────────── P0 工作台 / 轨迹 / 检索 / 记忆 ─────────────────────────────

app.get('/api/workspace', (req, res, next) => {
  try {
    res.json({ ok: true, ...workspaceSummary() });
  } catch (err) {
    next(err);
  }
});

app.get('/api/conversations/:id/events/verify', async (req, res, next) => {
  try {
    const conv = await store.getConversation(req.params.id);
    if (!(await conversationProjectAllowed(req, conv))) return res.status(403).json({ ok: false, error: '无权访问该会话所属项目', code: 'FORBIDDEN_PROJECT' });
    res.json({ ok: true, ...(await verifyTrajectoryChain(conv.id)) });
  } catch (err) { next(err); }
});
app.get('/api/conversations/:id/events', async (req, res, next) => {
  try {
    const conv = await store.getConversation(req.params.id);
    if (!(await conversationProjectAllowed(req, conv))) return res.status(403).json({ ok: false, error: '无权访问该会话所属项目', code: 'FORBIDDEN_PROJECT' });
    const page = await readTrajectoryPage(conv.id, { cursor: Number(req.query.cursor) || 0, limit: Number(req.query.limit) || 500 });
    res.json({ ok: true, ...page });
  } catch (err) { next(err); }
});
app.get('/api/conversations/:id/trajectory', async (req, res, next) => {
  try {
    await store.getConversation(req.params.id);
    const limit = Number(req.query.limit) || 200;
    res.json({ ok: true, events: await readTrajectory(req.params.id, { limit }) });
  } catch (err) {
    next(err);
  }
});

app.post('/api/conversations/:id/summary', async (req, res, next) => {
  try {
    const conv = await store.getConversation(req.params.id);
    const transcript = (conv.messages || []).map((m) => m.role + ': ' + String(m.content || '').slice(0, 800)).join('\n').slice(-20000);
    const text = await completeText({
      messages: [{ role: 'user', content: '请用 200 字以内总结以下对话的目标、已完成事项、关键结论和待办，只输出摘要正文：\n\n' + transcript }],
      maxTokens: 400,
      temperature: 0.2,
    });
    const summary = String(text || '').trim();
    if (!summary) throw new HttpError(500, '摘要生成失败');
    conv.summary = summary;
    conv.updatedAt = Date.now();
    await store.saveConversation(conv);
    await writeSummary(conv.id, summary);
    recordEvent(conv.id, 'context_summary', { chars: summary.length });
    res.json({ ok: true, summary });
  } catch (err) {
    next(err);
  }
});

app.post('/api/conversations/:id/compress', async (req, res, next) => {
  try {
    const conv = await store.getConversation(req.params.id);
    await maybeAutoCompress(conv, loadConfig());
    res.json({ ok: true, summary: conv.summary || '' });
  } catch (err) {
    next(err);
  }
});

app.get('/api/conversations/:id/summary', async (req, res, next) => {
  try {
    const conv = await store.getConversation(req.params.id);
    const fileSummary = await readSummary(req.params.id);
    const summary = fileSummary || conv.summary || '';
    res.json({ ok: true, summary, source: fileSummary ? 'summary.md' : (conv.summary ? 'conversation.summary' : '') });
  } catch (err) {
    next(err);
  }
});

app.get('/api/conversations/:id/stats', async (req, res, next) => {
  try {
    const conv = await store.getConversation(req.params.id);
    const stats = conv.stats || {};
    const contextTokens = Math.ceil((stats.contextChars || 0) / 2.2);
    const contextWindow = Number(stats.contextWindow) || Number(loadConfig().llm.contextWindow) || 128000;
    res.json({
      ok: true,
      stats: {
        ...stats,
        contextTokens,
        contextWindow,
        contextUsageRatio: contextWindow ? Math.min(1, contextTokens / contextWindow) : 0,
        cacheHitRate: stats.promptTokens ? Math.min(1, (stats.cachedTokens || 0) / stats.promptTokens) : 0,
      },
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/search', async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    if (!q) {
      res.json({ ok: true, query: q, messages: [], files: [] });
      return;
    }
    const limit = Number(req.query.limit) || 20;
    const sessionId = String(req.query.sessionId || '');
    const [messages, files] = await Promise.all([
      Promise.resolve(searchMessages(q, { limit, sessionId })),
      searchFiles(q, { limit }),
    ]);
    let contents = [];
    try {
      await indexFileContents();
      contents = searchFileContents(q, { limit });
    } catch {
      /* 索引失败不影响搜索 */
    }
    res.json({ ok: true, query: q, messages, files, contents });
  } catch (err) {
    next(err);
  }
});

app.post('/api/memory/global', async (req, res, next) => {
  try {
    const body = req.body || {};
    const fact = String(body.fact || '').trim();
    if (!fact) throw new HttpError(400, '内容不能为空');
    const record = await appendGlobalFact(fact.slice(0, 1000), {
      tags: body.tags,
      source: body.source || 'api',
      confidence: body.confidence,
      scope: body.scope,
      expiresAt: body.expiresAt,
      provenance: body.provenance,
    });
    res.json({ ok: true, record });
  } catch (err) {
    next(err);
  }
});
// 记忆去重/合并（治理）
app.get('/api/memory/duplicates', async (req, res, next) => {
  try { res.json({ ok: true, ...(await findDuplicateGlobalFacts({ threshold: req.query.threshold })) }); } catch (err) { next(err); }
});
app.post('/api/memory/merge', async (req, res, next) => {
  try {
    const b = req.body || {};
    const result = await mergeGlobalFacts({ ids: b.ids, fact: b.fact, tags: b.tags, confidence: b.confidence, scope: b.scope, source: b.source || 'api_merge', provenance: b.provenance || {} });
    res.json({ ok: true, ...result });
  } catch (err) { next(err); }
});
// 记忆治理：导出/导入（含来源/可信度/作用域/过期/溯源）
app.get('/api/memory/export', async (req, res, next) => {
  try { res.json({ ok: true, ...(await exportGlobalFacts()) }); } catch (err) { next(err); }
});
app.post('/api/memory/import', async (req, res, next) => {
  try {
    const payload = req.body?.bundle || req.body;
    const result = await importGlobalFacts(payload);
    res.json({ ok: true, ...result });
  } catch (err) { next(err); }
});

app.get('/api/memory/global', async (req, res, next) => {
  try {
    const facts = await readGlobalFacts({
      limit: Math.min(1000, Math.max(1, Number(req.query.limit) || 200)),
      includeExpired: req.query.includeExpired === '1',
      scope: req.query.scope ? String(req.query.scope) : null,
      includeAllScopes: req.query.allScopes === '1',
    });
    let profile = {};
    try {
      profile = JSON.parse(await fsp.readFile(path.join(getWorkspaceRoot(), 'memory/global/profile.json'), 'utf8'));
    } catch {
      profile = {};
    }
    res.json({ ok: true, profile, facts });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/memory/global/:id', async (req, res, next) => {
  try {
    const removed = await deleteGlobalFact({ id: req.params.id });
    if (!removed) throw new HttpError(404, '记忆不存在');
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ───────────────────────────── 浏览器状态 / 内嵌浏览器 ─────────────────────────────

app.get('/api/browser/status', async (req, res, next) => {
  try {
    res.json(await getBrowserStatus());
  } catch (err) {
    next(err);
  }
});

// 打开内嵌浏览器（界面右侧「打开浏览器」按钮）
app.post('/api/browser/open', async (req, res, next) => {
  try {
    const url = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    const status = await openEmbeddedBrowser(url || 'about:blank');
    res.json({ ok: true, status });
  } catch (err) {
    next(err);
  }
});

// 地址栏导航
app.post('/api/browser/navigate', async (req, res, next) => {
  try {
    const url = String(req.body?.url || '').trim();
    if (!url) throw new HttpError(400, '请输入要打开的网址');
    const status = await navigateBrowserPage(url);
    res.json({ ok: true, status });
  } catch (err) {
    next(err);
  }
});

app.post('/api/browser/close', async (req, res, next) => {
  try {
    await closeBrowserSession();
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ───────────────────────────── 错误处理 ─────────────────────────────

app.use((req, res) => {
  if (req.path.startsWith('/api/')) {
    res.status(404).json({ error: '接口不存在' });
    return;
  }
  res.status(404).send('Not found');
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (res.headersSent) {
    return next(err);
  }
  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error('[server] 错误：', err);
  res.status(status).json({ error: err.message || '服务器内部错误' });
});

// ───────────────────────────── 启动 ─────────────────────────────

function openBrowser(url) {
  try {
    const child =
      process.platform === 'win32'
        ? spawn('cmd', ['/c', 'start', '', url], { windowsHide: true, stdio: 'ignore', detached: true })
        : process.platform === 'darwin'
          ? spawn('open', [url], { stdio: 'ignore', detached: true })
          : spawn('xdg-open', [url], { stdio: 'ignore', detached: true });
    child.on('error', () => {});
    child.unref?.();
  } catch {
    /* 打开浏览器失败不影响服务 */
  }
}

export async function startServer({ open = false } = {}) {
  const multi = multiInstanceEnabled();
  const lease = multi ? { ok: true, multi: true } : acquireSingleton('runtime');
  if (!lease.ok) throw new Error(lease.error);

  const cfg = loadConfig();
  const workspaceRoot = ensureWorkspace();
  recoverStateTransactions().catch(() => {});
  migrateLegacyData().catch((err) => console.warn('旧数据迁移失败：', err.message));
  reindexConversations().catch((err) => console.warn('会话索引构建失败：', err.message));
  indexFileContents().catch(() => {});
  const desiredPort = Number(process.env.PORT) || cfg.app.port || 31888;
  const port = await pickPort(desiredPort);
  const host = isSafeMode() ? '127.0.0.1' : (process.env.HOST || loadConfig().app?.host || '127.0.0.1');
  return new Promise((resolve, reject) => {
    const server = app.listen(port, host, async () => {
      const actualPort = server.address().port;
      const url = `http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${actualPort}`;
      server.requestTimeout = 30 * 60 * 1000;
      server.headersTimeout = 120 * 1000;
      attachBrowserWebSocket(server);
      await writeRuntime({ port: actualPort, url, pid: process.pid, startedAt: Date.now(), version: VERSION });
      refreshMcpTools()
        .then((st) => {
          if (st.servers?.length) console.log(`   MCP 服务器：${st.servers.map((x) => `${x.name}=${x.status}`).join(', ')}，动态工具 ${st.toolCount} 个`);
        })
        .catch((err) => console.warn('MCP 初始化失败：', err?.message || err));
      // 无主多实例：每个后台角色独立租约（auto-resume/scheduler/channels），所有实例都可竞争；owner 死亡后其他实例 3s 内接管
      const roleDefs = [
        { name: 'autoresume', run: async () => { await autoResumePending({ max: 5 }).catch(() => {}); } },
        { name: 'scheduler', run: async () => {
            const st = await initScheduler({ runAgentTurn, createConversation: store.createConversation, getConversation: store.getConversation, store });
            console.log(`   调度器：${st.schedules} 个计划（启用 ${st.enabledSchedules}），${st.jobTypes.length} 个任务类型，${st.triggerTypes.length} 个触发器，并发上限 ${st.maxConcurrent}`);
            if (st.extensions?.loaded?.length) console.log(`   调度扩展：已加载 ${st.extensions.loaded.map((e) => e.file).join(', ')}`);
            try { const hb = await applyHeartbeat(); if (hb.enabled) console.log(`   主动助理 Heartbeat：每 ${hb.everyMin} 分钟` + (hb.channel ? `，推送 ${hb.channel}` : '')); } catch (e) { console.warn('Heartbeat 启动失败：', e?.message || e); }
            try { const rec = await recoverInterruptedTasks({ all: true }); if (rec.recovered) console.log(`   统一 durable 任务：启动恢复 ${rec.recovered} 个中断任务`); } catch (e) { console.warn('durable 任务恢复失败：', e?.message || e); }
            if (st.extensions?.errors?.length) console.warn('   调度扩展加载错误：', st.extensions.errors.map((e) => `${e.file}: ${e.error}`).join(' | '));
            if (st.extensions?.trusted === false) console.log('   调度扩展：工作区未信任，扩展模块未加载（受限模式）');
          } },
        { name: 'channels', run: async () => {
            const ch = await startChannels();
            if (ch.telegram?.enabled) console.log(`   Telegram 入站已启动：允许 ${ch.telegram.allowedChatIds.length} 个聊天`); else if (ch.telegram?.error) console.log(`   Telegram 入站未启动：${ch.telegram.error}`);
          } },
      ];
      const bootedRoles = new Map();
      const tryRole = (def) => {
        if (bootedRoles.get(def.name)) return;
        let r; try { r = acquireRole(def.name); } catch (e) { return; }
        if (!r.ok) return;
        bootedRoles.set(def.name, true);
        console.log(`   角色租约 ${def.name}：本实例持有`);
        Promise.resolve().then(def.run).catch((e) => console.warn(`角色 ${def.name} 启动失败：`, e?.message || e));
      };
      for (const def of roleDefs) tryRole(def);
      if (multi) { const promote = setInterval(() => { for (const def of roleDefs) tryRole(def); }, 3000); promote.unref?.(); }
      else console.log('   多实例模式关闭：本机持有全部后台角色');
      // 环境自检（异步，不阻塞启动）：缺失能力在日志中明确提示
      setTimeout(() => {
        auditEnvironment({ includeOffice: process.platform === 'win32', includeProbes: true })
          .then((a) => {
            const miss = a.checks.filter((c) => c.status !== 'available').map((c) => `${c.id}=${c.status}`);
            console.log(`   环境自检：可用 ${a.counts.available}，降级 ${a.counts.degraded}，缺失 ${a.counts.missing}${miss.length ? '（' + miss.join('，') + '）' : ''}`);
          })
          .catch(() => {});
      }, 800).unref?.();
      console.log('');
      console.log('  ╔═══════════════════════════════════════════════════╗');
      console.log('  ║      aegis by FromAlpha · 已启动 / Ready    ║');
      console.log('  ╚═══════════════════════════════════════════════════╝');
      console.log(`   访问地址 / URL：${url}`);
      console.log(`   安全模式 / SAFE MODE：${isSafeMode() ? 'ON — 远程/PTC/电脑控制/shell 调度/code-run 默认关闭' : 'OFF（显式不安全模式 AEGIS_SAFE_MODE=0）'}`);
      console.log(`   工作目录 / WH workspace：${workspaceRoot}`);
      console.log(`   旧数据目录 / Legacy data：${WORKSPACE_DIR}`);
      console.log(`   上传目录 / Uploads：${UPLOADS_DIR}`);
      console.log('   关闭窗口或按 Ctrl+C 即可停止服务');
      console.log('');
      if (open) setTimeout(() => openBrowser(url), 800);
      resolve({ server, port: actualPort, url });
    });
    server.on('error', reject);
  });
}

const isMainModule = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMainModule) {
  startServer({ open: process.argv.includes('--open') })
    .then(({ server }) => {
      const shutdown = async (signal) => {
        console.log(`\n收到 ${signal}，正在关闭……`);
        try {
          await closeBrowserBridge();
        } catch {
          /* ignore */
        }
        try {
          await closeBrowserSession();
        } catch {
          /* ignore */
        }
        try {
          await shutdownMcp();
        } catch {
          /* ignore */
        }
        try {
          await closePdfBrowser();
        } catch {
          /* ignore */
        }
        try {
          await stopAllSchedules();
        } catch {
          /* ignore */
        }
        try { lease.release(); } catch { /* ignore */ }
        server.close(() => process.exit(0));
        setTimeout(() => process.exit(0), 3000).unref();
      };
      process.on('SIGINT', () => shutdown('SIGINT'));
      process.on('SIGTERM', () => shutdown('SIGTERM'));
    })
    .catch((err) => {
      console.error('启动失败：', err);
      process.exit(1);
    });
}

export default app;
