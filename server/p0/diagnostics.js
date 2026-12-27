// 诊断包（P2）：汇总版本/环境自检/扩展审计/调度/信任/MCP/权限/配置(脱敏)，用于问题排查与验收证据
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { ROOT, DATA_DIR, WORKSPACE_DIR } from '../util.js';
import { getPublicConfig } from '../config.js';
import { getWorkspaceRoot } from './workspace.js';
import { auditEnvironment } from './env-audit.js';
import { getTrustStatus } from './trust.js';
import { listWebhooks } from './webhooks.js';
import { getMcpStatus } from './mcp.js';
import { readGatePolicies } from './policy-gates.js';
import { schedulerKernel } from './scheduler/index.js';

export async function collectDiagnostics({ includeProbes = true, includeOffice = false } = {}) {
  const generatedAt = Date.now();
  let version = '';
  try { version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version || ''; } catch { /* ignore */ }
  let env = null;
  try { env = await auditEnvironment({ includeOffice, includeProbes }); } catch (err) { env = { error: String(err?.message || err) }; }
  let trust = { trusted: false, reason: 'unknown' };
  try { trust = await getTrustStatus(); } catch { /* ignore */ }
  let scheduler = null;
  try {
    const st = schedulerKernel.status();
    scheduler = { loaded: schedulerKernel.loaded, started: st.started, schedules: st.schedules, enabled: st.enabledSchedules, active: st.active, queued: st.queued, deadLetters: st.deadLetters, jobTypes: st.jobTypes?.map((j) => j.name), triggerTypes: st.triggerTypes?.map((t) => t.name), extensionsLoaded: st.extensions?.loaded?.length || 0, extensionsErrors: st.extensions?.errors || [], extensionTrusted: st.extensions?.trusted };
  } catch (err) { scheduler = { error: String(err?.message || err) }; }
  let configPublic = null;
  try { configPublic = getPublicConfig({ unlocked: false }); } catch { /* ignore */ }
  // 不包含 conversation 内容、记忆正文、日志原文、webhook 明文 secret、API Key
  const diag = {
    kind: 'aegis-diagnostics',
    version: 1,
    appVersion: version,
    generatedAt,
    platform: { os: process.platform, arch: process.arch, release: process.release?.name || '', node: process.version },
    runtime: { uptimeSec: Math.round(process.uptime()), memoryMB: Math.round(process.memoryUsage().rss / 1024 / 1024) },
    paths: { dataDir: DATA_DIR, workspaceDir: WORKSPACE_DIR, whWorkspaceRoot: getWorkspaceRoot() },
    envAudit: env && env.checks ? { counts: env.counts, missing: env.missing, capabilities: env.capabilities, checks: env.checks.map((c) => ({ id: c.id, status: c.status, detail: c.detail })) } : env,
    trust: { trusted: trust.trusted, reason: trust.reason, files: trust.files || [] },
    scheduler,
    mcp: (() => { try { const s = getMcpStatus(); return { connected: s.connected, toolCount: s.toolCount, servers: (s.servers || []).map((x) => ({ name: x.name, status: x.status, toolCount: x.toolCount, error: x.error || '' })) }; } catch { return null; } })(),
    permissions: { gates: readGatePolicies(), autoApprove: configPublic?.agent?.autoApprove, planMode: configPublic?.agent?.planMode },
    webhooks: listWebhooks(),
    configSummary: configPublic ? {
      llm: { provider: configPublic.llm?.provider, protocol: configPublic.llm?.protocol, model: configPublic.llm?.model, baseUrl: configPublic.llm?.baseUrl, hasApiKey: Boolean(configPublic.llm?.apiKeyMasked) || String(configPublic.llm?.apiKeyMasked || '').length > 0 },
      search: { provider: configPublic.search?.provider },
      apis: (configPublic.apis || []).map((a) => ({ name: a.name, provider: a.provider, model: a.model, hasKey: Boolean(a.apiKeyMasked) })),
      agent: { lazyTools: configPublic.agent?.lazyTools, maxToolRounds: configPublic.agent?.maxToolRounds, maxSubagentConcurrency: configPublic.agent?.maxSubagentConcurrency, maxTurnSeconds: configPublic.agent?.maxTurnSeconds },
      scheduler: configPublic.scheduler,
    } : null,
    notes: ['诊断包不含会话正文、记忆正文、API Key/secret 明文；分享前请自行检查路径与设备信息。'],
  };
  return diag;
}

export function formatDiagnosticsText(d) {
  const lines = [];
  lines.push(`aegis 诊断包 v${d.appVersion || '?'} · ${d.platform.os}/${d.platform.arch} · Node ${d.platform.node}`);
  lines.push(`生成时间：${new Date(d.generatedAt).toLocaleString()}`);
  lines.push(`环境自检：可用 ${d.envAudit?.counts?.available ?? '?'}，降级 ${d.envAudit?.counts?.degraded ?? '?'}，缺失 ${d.envAudit?.counts?.missing ?? '?'}`);
  if (d.envAudit?.checks) for (const c of d.envAudit.checks) if (c.status !== 'available') lines.push(`- [${c.status}] ${c.id}: ${c.detail}`);
  lines.push(`工作区信任：${d.trust?.trusted ? '已信任' : '受限模式（' + (d.trust?.reason || '') + '）'}`);
  lines.push(`调度器：计划 ${d.scheduler?.schedules ?? '?'}，启用 ${d.scheduler?.enabled ?? '?'}，运行中 ${d.scheduler?.active ?? '?'}，死信 ${d.scheduler?.deadLetters ?? '?'}，扩展 ${d.scheduler?.extensionsLoaded ?? '?'}`);
  lines.push(`MCP：连接 ${d.mcp?.connected ?? '?'} 个，动态工具 ${d.mcp?.toolCount ?? '?'}`);
  lines.push(`门禁：${JSON.stringify(d.permissions?.gates || {})}`);
  lines.push(`模型：${d.configSummary?.llm?.provider || '?'} / ${d.configSummary?.llm?.model || '?'}；Key 已配置：${d.configSummary?.llm?.hasApiKey ? '是' : '否'}`);
  lines.push('说明：诊断包不含会话正文/记忆正文/明文密钥；分享前请检查路径与设备信息。');
  return lines.join('\n');
}

export async function writeDiagnosticsFile(fileAbs) {
  const diag = await collectDiagnostics();
  await fsp.mkdir(path.dirname(fileAbs), { recursive: true });
  await fsp.writeFile(fileAbs, JSON.stringify(diag, null, 2), 'utf8');
  return diag;
}
