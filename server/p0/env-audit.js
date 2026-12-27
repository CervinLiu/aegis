// 环境自检（P0）：启动/接口/CLI 统一报告各依赖 available/missing/degraded，缺失能力不得显示为已完成
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { ROOT, DATA_DIR, WORKSPACE_DIR } from '../util.js';
import { loadConfig } from '../config.js';
import { runProcess } from './process.js';
import { getWorkspaceRoot } from './workspace.js';

function localEndpoint(baseUrl) {
  return /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/i.test(String(baseUrl || '').trim());
}

function entry(id, label, category, status, detail, extra = {}) {
  return { id, label, category, status, detail: String(detail || ''), ...extra };
}

async function probeExecutable(bin, args = ['-version'], timeoutMs = 6000) {
  if (!bin) return { ok: false, error: '未找到可执行文件' };
  const r = await runProcess(bin, args, { timeoutMs, maxStdout: 64 * 1024, maxStderr: 16 * 1024 }).catch((e) => ({ ok: false, error: e.message, stdout: '', stderr: '' }));
  if (r.ok) {
    const version = String(r.stdout || '').split('\n').find((l) => l.trim())?.trim().slice(0, 160) || '';
    return { ok: true, version };
  }
  return { ok: false, error: r.timedOut ? '执行超时' : (r.error || r.stderr || '退出码非 0').slice(0, 240) };
}

/**
 * 环境能力自检
 * @param {{includeOffice?: boolean, includeProbes?: boolean}} options
 */
export async function auditEnvironment({ includeOffice = true, includeProbes = true, mediaInfo = null } = {}) {
  const startedAt = Date.now();
  const checks = [];
  let pkgVersion = '';
  try {
    pkgVersion = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version || '';
  } catch { /* ignore */ }
  const isWin = process.platform === 'win32';

  // Node / 平台
  const major = Number(String(process.versions.node || '0').split('.')[0]);
  checks.push(entry('node', 'Node.js 运行时', 'runtime', major >= 20 ? 'available' : 'degraded', `Node ${process.version} · ${process.platform}/${process.arch}`, {
    version: process.version,
    action: major >= 20 ? '' : '建议升级到 Node.js 20+',
  }));

  // 应用版本
  checks.push(entry('app', 'aegis 应用', 'runtime', pkgVersion ? 'available' : 'degraded', pkgVersion ? `v${pkgVersion}` : '未读取到 package.json 版本', { version: pkgVersion }));

  // 原生 canvas（PDF 渲染 / OCR / 图像处理依赖）
  try {
    const mod = await import('../pdfjs-setup.js');
    const canvas = mod.getCanvasModule ? mod.getCanvasModule() : null;
    if (canvas) {
      checks.push(entry('canvas', '原生 canvas（PDF 渲染/OCR）', 'native', 'available', '已加载 @napi-rs/canvas'));
    } else {
      checks.push(entry('canvas', '原生 canvas（PDF 渲染/OCR）', 'native', 'missing', '未加载到 @napi-rs/canvas 原生绑定', { action: '在应用目录执行 npm ci 安装当前平台原生依赖；便携包内是 Windows 版依赖，不能直接在 Linux 使用' }));
    }
  } catch (err) {
    checks.push(entry('canvas', '原生 canvas（PDF 渲染/OCR）', 'native', 'missing', String(err?.message || err).slice(0, 200), { action: '在应用目录执行 npm ci 安装当前平台原生依赖（Linux 可用 scripts/test-linux.sh 自动准备）' }));
  }

  // ffmpeg / ffprobe（v0.9.18+：存在性/执行权限/架构/版本分层诊断；available 必须实际执行 -version 成功）
  try {
    const media = await import('./media.js');
    for (const kind of ['ffmpeg', 'ffprobe']) {
      const info = typeof mediaInfo === 'function' ? await mediaInfo(kind) : media.mediaBinaryInfo(kind);
      const label = kind === 'ffmpeg' ? 'ffmpeg（音视频处理）' : 'ffprobe（媒体探测）';
      const evidence = {
        path: info.path || info.candidate || '',
        source: info.source || '',
        exists: Boolean(info.exists),
        executable: Boolean(info.executable),
        repaired: Boolean(info.repaired),
        mode: info.mode || '',
        arch: info.arch || 'unknown',
        expectedArch: info.expectedArch || '',
        size: Number(info.size) || 0,
      };
      if (!info.path) {
        const status = info.status === 'not_executable' ? 'not_executable' : info.status === 'arch_mismatch' ? 'arch_mismatch' : 'missing';
        const detail = info.note || (status === 'missing' ? `未找到 ${kind}` : `${kind} 不可用（${status}）`);
        checks.push(entry(kind, label, 'native', status, detail, {
          action: status === 'not_executable' ? `对 ${evidence.path || kind} 执行 chmod +x（或重新 npm ci）` : status === 'arch_mismatch' ? '请在目标平台重新 npm ci 安装对应架构依赖' : `安装 @${kind}-installer/${kind} 或设置 WH_${kind.toUpperCase()}_PATH`,
          ...evidence,
        }));
        continue;
      }
      if (!includeProbes) {
        // 未执行探针时不得宣称 available（available 必须意味着 -version 探针实际成功）
        checks.push(entry(kind, label, 'native', 'degraded', '已定位文件但未执行探针（probes=0），可用性未验证', {
          action: '以 includeProbes=true（API: probes=1）运行完整环境自检',
          ...evidence,
        }));
        continue;
      }
      const probe = await probeExecutable(info.path, ['-version']);
      if (probe.ok) {
        if (info.repaired) evidence.note = '检测到缺失执行位，已在运行时修复（chmod +x）';
        checks.push(entry(kind, label, 'native', 'available', probe.version || '已定位', { version: probe.version || '', ...evidence }));
      } else {
        const status = info.status === 'arch_mismatch' ? 'arch_mismatch' : 'degraded';
        checks.push(entry(kind, label, 'native', status, `存在但探针执行失败：${probe.error || '未知错误'}`, {
          action: '检查二进制架构/依赖/执行权限，重新 npm ci 或设置正确路径',
          ...evidence,
          probeError: String(probe.error || '').slice(0, 300),
        }));
      }
    }
  } catch (err) {
    checks.push(entry('ffmpeg', 'ffmpeg（音视频处理）', 'native', 'missing', String(err?.message || err).slice(0, 200)));
    checks.push(entry('ffprobe', 'ffprobe（媒体探测）', 'native', 'missing', String(err?.message || err).slice(0, 200)));
  }

  // 浏览器
  try {
    const edge = await import('../edge.js');
    const bin = edge.findBrowserExecutable ? edge.findBrowserExecutable() : '';
    if (bin) checks.push(entry('browser', 'Edge/Chrome 浏览器（网页自动化/PDF）', 'external', 'available', bin, { path: bin }));
    else checks.push(entry('browser', 'Edge/Chrome 浏览器（网页自动化/PDF）', 'external', 'missing', '未找到 Edge/Chrome 可执行文件', { action: '安装 Microsoft Edge 或 Google Chrome' }));
  } catch (err) {
    checks.push(entry('browser', 'Edge/Chrome 浏览器（网页自动化/PDF）', 'external', 'missing', String(err?.message || err).slice(0, 200)));
  }

  // Git
  if (includeProbes) {
    const git = await probeExecutable('git', ['--version'], 5000);
    checks.push(entry('git', 'Git（代码工程版本管理）', 'external', git.ok ? 'available' : 'missing', git.ok ? git.version : git.error, { action: git.ok ? '' : '安装 Git' }));
  } else {
    checks.push(entry('git', 'Git（代码工程版本管理）', 'external', 'degraded', '未执行探测'));
  }

  // OCR
  try {
    const ocr = await import('../ocr.js');
    const ok = await ocr.isOcrAvailable();
    if (ok) checks.push(entry('ocr', '系统 OCR（WinRT）', 'platform', 'available', 'Windows OCR 可用'));
    else checks.push(entry('ocr', '系统 OCR（WinRT）', 'platform', 'missing', isWin ? 'Windows OCR 不可用（可能缺少中文语言包）' : '仅 Windows 10/11 支持；当前平台不可用', { action: isWin ? '在系统设置 → 时间与语言 → 语言中添加中文语言包；或配置视觉模型 API' : '需 Windows 环境，或改用视觉模型 API' }));
  } catch (err) {
    checks.push(entry('ocr', '系统 OCR（WinRT）', 'platform', 'missing', String(err?.message || err).slice(0, 200)));
  }

  // Office COM
  if (!isWin) {
    checks.push(entry('office', 'Microsoft Office COM 桥接', 'platform', 'missing', '仅 Windows 支持；当前平台不可用', { action: '需 Windows 且安装 Microsoft Office' }));
  } else if (!includeOffice) {
    checks.push(entry('office', 'Microsoft Office COM 桥接', 'platform', 'degraded', '未执行探测'));
  } else {
    try {
      const office = await import('../office-com.js');
      const apps = [['word', 'Word'], ['excel', 'Excel'], ['powerpoint', 'PowerPoint']];
      const found = [];
      for (const [key, label] of apps) {
        try { if (await office.isOfficeAvailable(key)) found.push(label); } catch { /* ignore */ }
      }
      checks.push(entry('office', 'Microsoft Office COM 桥接', 'platform', found.length ? 'available' : 'missing', found.length ? `可用：${found.join(' / ')}` : '未探测到可用 Office COM 应用', { action: found.length ? '' : '安装 Microsoft Office（Word/Excel/PowerPoint）', apps: found }));
    } catch (err) {
      checks.push(entry('office', 'Microsoft Office COM 桥接', 'platform', 'missing', String(err?.message || err).slice(0, 200)));
    }
  }

  // PowerShell / UIA
  if (!isWin) {
    checks.push(entry('powershell', 'PowerShell / UIA（桌面 Computer Use）', 'platform', 'missing', '仅 Windows 支持；当前平台不可用', { action: '需 Windows 10/11' }));
  } else {
    const r = await runProcess('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "$PSVersionTable.PSVersion.ToString(); try { Add-Type -AssemblyName UIAutomationClient -ErrorAction Stop; Write-Output 'UIA_OK' } catch { Write-Output 'UIA_FAIL' }"], { timeoutMs: 15000, maxStdout: 8192, maxStderr: 8192 });
    const outText = String(r.stdout || '');
    const psOk = r.ok && /UIA_OK/.test(outText);
    checks.push(entry('powershell', 'PowerShell / UIA（桌面 Computer Use）', 'platform', psOk ? 'available' : (r.ok ? 'degraded' : 'missing'), psOk ? `PowerShell ${outText.split('\n')[0].trim()}，UIA 可用` : (r.ok ? 'PowerShell 可用，但 UIAutomationClient 加载失败' : (r.error || r.stderr || 'PowerShell 不可用').slice(0, 200)), { action: psOk ? '' : '确认 Windows PowerShell 与 .NET UIAutomation 可用' }));
    // 窗口截图依赖 System.Drawing / PrintWindow；能力归入 Computer Use，可用性由 PowerShell 检查体现
  }

  // 模型配置
  try {
    const cfg = loadConfig();
    const llm = cfg.llm || {};
    const hasBase = Boolean(String(llm.baseUrl || '').trim());
    const hasModel = Boolean(String(llm.model || '').trim());
    const hasKey = Boolean(String(llm.apiKey || '').trim()) || localEndpoint(llm.baseUrl);
    if (hasBase && hasModel && hasKey) {
      checks.push(entry('model', '模型 API 配置', 'config', 'available', `${llm.provider || 'custom'} · ${llm.protocol || 'openai'} · ${llm.model}${localEndpoint(llm.baseUrl) ? '（本地端点，免 Key）' : ''}`, { model: llm.model, protocol: llm.protocol || 'openai' }));
    } else {
      checks.push(entry('model', '模型 API 配置', 'config', hasBase && hasModel ? 'degraded' : 'missing', !hasBase ? '未配置 API 地址' : !hasModel ? '未配置模型名称' : '缺少 API Key（非本地端点）', { action: '在设置中配置模型服务商与 API Key' }));
    }
  } catch (err) {
    checks.push(entry('model', '模型 API 配置', 'config', 'missing', String(err?.message || err).slice(0, 200)));
  }

  // 搜索配置
  try {
    const cfg = loadConfig();
    const s = cfg.search || {};
    const providers = s.providers || {};
    const keys = ['bocha', 'tavily', 'serper', 'brave'].filter((k) => String(providers[k]?.apiKey || '').trim());
    if (keys.length) checks.push(entry('search', '联网搜索服务', 'config', 'available', `${keys.join('/')} 已配置 Key（provider=${s.provider || 'auto'}）`));
    else checks.push(entry('search', '联网搜索服务', 'config', 'degraded', '未配置搜索 API Key，将回退到 Bing/百度网页抓取（可能受限/稳定性差）', { action: '在「记忆与扩展」→ 搜索服务中配置博查/Tavily/Serper/Brave Key' }));
  } catch (err) {
    checks.push(entry('search', '联网搜索服务', 'config', 'degraded', String(err?.message || err).slice(0, 200)));
  }

  // 数据目录可写
  try {
    await fsp.mkdir(DATA_DIR, { recursive: true });
    await fsp.mkdir(WORKSPACE_DIR, { recursive: true });
    await fsp.access(DATA_DIR, fs.constants.W_OK);
    await fsp.access(WORKSPACE_DIR, fs.constants.W_OK);
    checks.push(entry('storage', '数据目录可写', 'runtime', 'available', `数据：${DATA_DIR}；工作区：${WORKSPACE_DIR}`));
  } catch (err) {
    checks.push(entry('storage', '数据目录可写', 'runtime', 'missing', String(err?.message || err).slice(0, 200), { action: '检查目录权限与磁盘空间' }));
  }

  // MCP SDK / 配置
  try {
    await import('@modelcontextprotocol/sdk/client/index.js');
    let count = 0;
    try {
      const raw = JSON.parse(await fsp.readFile(path.join(getWorkspaceRoot(), 'config', 'mcp.json'), 'utf8'));
      count = Object.keys(raw.mcpServers || {}).length;
    } catch { /* 无配置 */ }
    checks.push(entry('mcp', 'MCP 客户端（stdio/HTTP）', 'integration', 'available', `SDK 已加载${count ? `，已配置 ${count} 个服务器` : '，未配置服务器'}`));
  } catch (err) {
    checks.push(entry('mcp', 'MCP 客户端（stdio/HTTP）', 'integration', 'missing', String(err?.message || err).slice(0, 180), { action: '在 app 目录执行 npm ci 安装 @modelcontextprotocol/sdk' }));
  }

  const counts = { available: 0, degraded: 0, missing: 0 };
  for (const c of checks) counts[c.status] = (counts[c.status] || 0) + 1;
  const missing = checks.filter((c) => c.status === 'missing').map((c) => c.id);
  return {
    ok: true,
    version: pkgVersion,
    platform: { os: process.platform, arch: process.arch, node: process.version },
    generatedAt: Date.now(),
    durationMs: Date.now() - startedAt,
    counts,
    checks,
    missing,
    capabilities: {
      chat: checks.find((c) => c.id === 'model')?.status === 'available',
      documents: checks.find((c) => c.id === 'canvas')?.status === 'available',
      media: ['ffmpeg', 'ffprobe'].every((id) => checks.find((c) => c.id === id)?.status === 'available'),
      browser: checks.find((c) => c.id === 'browser')?.status === 'available',
      ocr: checks.find((c) => c.id === 'ocr')?.status === 'available',
      office: checks.find((c) => c.id === 'office')?.status === 'available',
      desktop: checks.find((c) => c.id === 'powershell')?.status === 'available',
      searchConfigured: checks.find((c) => c.id === 'search')?.status === 'available',
    },
  };
}

export function formatAuditText(audit) {
  const icon = { available: '✓', degraded: '!', missing: '✗' };
  const lines = [];
  lines.push(`环境自检 v${audit.version || '?'} · ${audit.platform.os}/${audit.platform.arch} · Node ${audit.platform.node}`);
  lines.push(`可用 ${audit.counts.available} · 降级 ${audit.counts.degraded} · 缺失 ${audit.counts.missing}`);
  for (const c of audit.checks) {
    lines.push(`${icon[c.status] || '?'} [${c.status}] ${c.label}: ${c.detail}${c.action ? ` → ${c.action}` : ''}`);
  }
  return lines.join('\n');
}
