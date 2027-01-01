// 应用配置：LLM API、智能体参数、高级模式密码。全部保存在本机 data/config.json
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import crypto from 'node:crypto';
import path from 'node:path';
import {
  CONFIG_FILE,
  DATA_DIR,
  RUNTIME_FILE,
  UPLOADS_DIR,
  WORKSPACE_DIR,
  readJsonSync,
  writeJsonAtomic,
} from './util.js';
import { withFileLock } from './p0/file-lock.js';

const DEFAULT_CONFIG = {
  llm: {
    provider: 'deepseek',
    protocol: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    apiKey: '',
    model: 'deepseek-chat',
    temperature: 0.7,
    maxTokens: 4096,
    contextWindow: 128000,
  },
  scheduler: {
    tickMs: 1000,
    maxConcurrent: 4,
    defaultTimeoutMs: 120000,
    historyLimit: 200,
    misfirePolicy: 'skip',
    maxCatchUp: 5,
  },
  agent: {
    maxToolRounds: 12,
    planMode: true,
    autoApprove: false,
    lazyTools: false,
    maxSubagentConcurrency: 3,
    maxTurnSeconds: 900,
    roleApiIds: { chat: '', summary: '', subagent: '' },
    fallbackApiIds: [],
    autoMemoryCandidates: true,
  },
  computer: {
    // 默认避让的高敏感窗口关键词（不区分大小写）；用户可在设置里修改
    blacklist: ['银行', '支付宝', '微信支付', '银联', '密码', '验证码'],
  },
  password: {
    enabled: false,
    salt: '',
    hash: '',
    iterations: 210000,
  },
  media: { vision: {}, asr: {}, imageGen: {}, tts: {}, videoGen: {} },
  search: {
    provider: 'auto',
    providers: {
      bocha: { apiKey: '', baseUrl: 'https://api.bochaai.com/v1/web-search' },
      tavily: { apiKey: '', baseUrl: 'https://api.tavily.com/search' },
      serper: { apiKey: '', baseUrl: 'https://google.serper.dev/search' },
      brave: { apiKey: '', baseUrl: 'https://api.search.brave.com/res/v1/web/search' },
    },
  },
  apis: [],
  lsp: { servers: {} },
  sandbox: { mode: 'off', backend: 'auto', allowNetwork: false, image: '' },
  assistant: { heartbeat: { enabled: false, everyMin: 30, prompt: '', channel: '' } },
  channels: { telegram: { enabled: false, botToken: '', allowedChatIds: [], apiBase: 'https://api.telegram.org', pollMs: 3000 } },
  usage: { dailyTokenBudget: 0, monthlyTokenBudget: 0, currency: 'USD', pricing: {} },
  app: {
    port: 31888,
    host: '127.0.0.1',
    remoteAccess: false,
    workspaceRoot: '',
  },
};

let cached = null;

function deepMerge(base, patch) {
  const out = { ...base };
  for (const [key, value] of Object.entries(patch || {})) {
    if (value && typeof value === 'object' && !Array.isArray(value) && typeof base[key] === 'object' && base[key] !== null) {
      out[key] = deepMerge(base[key], value);
    } else if (value !== undefined) {
      out[key] = value;
    }
  }
  return out;
}

export function loadConfig({ force = false } = {}) {
  if (cached && !force) return cached;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const saved = readJsonSync(CONFIG_FILE, {});
  cached = deepMerge(DEFAULT_CONFIG, saved);
  // 旧配置升级：补齐服务商标识
  if (!saved?.llm?.provider) {
    cached.llm.provider = cached.llm.baseUrl === DEFAULT_CONFIG.llm.baseUrl ? 'deepseek' : 'custom';
  }
  if (!saved?.llm?.protocol) {
    cached.llm.protocol = /anthropic/i.test(cached.llm.baseUrl) ? 'anthropic' : 'openai';
  }
  // 兼容环境变量配置 API Key（可选，便于高级用户）
  if (process.env.DOC_AGENT_API_KEY) cached.llm.apiKey = process.env.DOC_AGENT_API_KEY;
  if (process.env.DOC_AGENT_BASE_URL) cached.llm.baseUrl = process.env.DOC_AGENT_BASE_URL;
  if (process.env.DOC_AGENT_MODEL) cached.llm.model = process.env.DOC_AGENT_MODEL;
  return cached;
}

export async function saveConfig(patch) {
  return withFileLock(CONFIG_FILE + '.lock', async () => {
    // 锁内重新读盘，避免多进程同时 patch 后缓存覆盖
    cached = null;
    const current = loadConfig();
    const next = deepMerge(current, patch || {});
    if (patch?.llm && (patch.llm.apiKey === undefined || patch.llm.apiKey === '')) next.llm.apiKey = current.llm.apiKey;
    if (patch?.llm?.provider && !patch.llm.protocol) {
      const { getProvider } = await import('./providers.js');
      const preset = getProvider(patch.llm.provider);
      if (preset) next.llm.protocol = preset.protocol;
    }
    if (!['openai', 'anthropic'].includes(next.llm.protocol)) next.llm.protocol = 'openai';
    next.llm.temperature = clampNumber(next.llm.temperature, 0, 2, 0.7);
    next.llm.maxTokens = clampNumber(next.llm.maxTokens, 64, 32768, 4096);
    next.agent.maxToolRounds = clampNumber(next.agent.maxToolRounds, 1, 40, 12);
    await writeJsonAtomic(CONFIG_FILE, next);
    cached = next;
    return next;
  });
}

function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/** 用 apis[] 中指定 id 的 API 覆盖 cfg.llm（用于按角色路由/会话模型覆盖） */
export function applyApiById(cfg, apiId) {
  if (!apiId) return null;
  const api = (cfg.apis || []).find((a) => a.id === apiId);
  if (!api) return null;
  return {
    ...cfg,
    llm: {
      ...cfg.llm,
      provider: api.provider || cfg.llm.provider,
      protocol: api.protocol || cfg.llm.protocol,
      baseUrl: api.baseUrl || cfg.llm.baseUrl,
      apiKey: api.apiKey || cfg.llm.apiKey,
      model: api.model || cfg.llm.model,
      effort: '',
    },
  };
}

export function maskApiKey(key) {
  if (!key) return '';
  if (key.length <= 8) return '****';
  return `${key.slice(0, 3)}****${key.slice(-4)}`;
}

export function getPublicConfig(runtime = {}) {
  const cfg = loadConfig();
  return {
    embedding: { baseUrl: cfg.embedding?.baseUrl || '', model: cfg.embedding?.model || '', hasApiKey: Boolean(cfg.embedding?.apiKey), apiKeyMasked: maskApiKey(cfg.embedding?.apiKey || '') },
    llm: {
      provider: cfg.llm.provider,
      protocol: cfg.llm.protocol,
      baseUrl: cfg.llm.baseUrl,
      model: cfg.llm.model,
      temperature: cfg.llm.temperature,
      maxTokens: cfg.llm.maxTokens,
      contextWindow: cfg.llm.contextWindow || 128000,
      hasApiKey: Boolean(cfg.llm.apiKey),
      apiKeyMasked: maskApiKey(cfg.llm.apiKey),
    },
    agent: {
      maxToolRounds: cfg.agent.maxToolRounds,
      planMode: cfg.agent.planMode !== false,
      autoApprove: Boolean(cfg.agent.autoApprove),
      lazyTools: cfg.agent.lazyTools === true,
      contextCompressChars: Number(cfg.agent.contextCompressChars) || 90000,
      contextCompressTokens: Number(cfg.agent.contextCompressTokens) || 0,
      maxSubagentConcurrency: Number(cfg.agent.maxSubagentConcurrency) || 3,
      maxTurnSeconds: Number(cfg.agent.maxTurnSeconds) || 900,
      roleApiIds: { chat: cfg.agent.roleApiIds?.chat || '', summary: cfg.agent.roleApiIds?.summary || '', subagent: cfg.agent.roleApiIds?.subagent || '' },
      fallbackApiIds: Array.isArray(cfg.agent?.fallbackApiIds) ? cfg.agent.fallbackApiIds : [],
    },
    scheduler: {
      tickMs: Number(cfg.scheduler?.tickMs) || 1000,
      maxConcurrent: Number(cfg.scheduler?.maxConcurrent) || 4,
      defaultTimeoutMs: Number(cfg.scheduler?.defaultTimeoutMs) || 120000,
      historyLimit: Number(cfg.scheduler?.historyLimit) || 200,
      misfirePolicy: cfg.scheduler?.misfirePolicy || 'skip',
      maxCatchUp: Number(cfg.scheduler?.maxCatchUp) || 5,
    },
    media: Object.fromEntries(['vision', 'asr', 'imageGen', 'tts', 'videoGen'].map((kind) => {
      const m = (cfg.media && cfg.media[kind]) || {};
      return [kind, { baseUrl: m.baseUrl || '', model: m.model || '', hasApiKey: Boolean(m.apiKey), apiKeyMasked: maskApiKey(m.apiKey) }];
    })),
    search: {
      provider: (cfg.search && cfg.search.provider) || 'auto',
      providers: Object.fromEntries(
        ['bocha', 'tavily', 'serper', 'brave'].map((name) => {
          const p = (cfg.search && cfg.search.providers && cfg.search.providers[name]) || {};
          return [name, { baseUrl: p.baseUrl || '', hasApiKey: Boolean(p.apiKey), apiKeyMasked: maskApiKey(p.apiKey) }];
        }),
      ),
    },
    passwordEnabled: Boolean(cfg.password.enabled),
    unlocked: runtime.unlocked ?? false,
    runtime: {
      port: runtime.port ?? cfg.app.port,
      workspaceDir: WORKSPACE_DIR,
      uploadsDir: UPLOADS_DIR,
    },
  };
}

function hashPassword(password, salt, iterations) {
  return crypto.pbkdf2Sync(String(password), salt, iterations, 32, 'sha512').toString('hex');
}

export async function setPassword(newPassword, currentPassword) {
  const cfg = loadConfig();
  if (typeof newPassword !== 'string' || newPassword.trim().length < 4) {
    throw new Error('密码至少 4 个字符');
  }
  if (newPassword.length > 128) {
    throw new Error('密码过长');
  }
  if (cfg.password.enabled) {
    if (!currentPassword) throw new Error('请输入当前密码');
    if (!verifyPassword(currentPassword)) throw new Error('当前密码错误');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const iterations = 210000;
  const hash = hashPassword(newPassword, salt, iterations);
  await saveConfig({ password: { enabled: true, salt, hash, iterations } });
  return true;
}

export function verifyPassword(password) {
  const cfg = loadConfig();
  if (!cfg.password.enabled) return false;
  try {
    const expected = Buffer.from(cfg.password.hash, 'hex');
    const actual = Buffer.from(hashPassword(password, cfg.password.salt, cfg.password.iterations), 'hex');
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

export function passwordEnabled() {
  return Boolean(loadConfig().password.enabled);
}

/** 端口探测：从配置端口开始，最多尝试 10 个 */
export async function pickPort(startPort) {
  const net = await import('node:net');
  const isFree = (port) =>
    new Promise((resolve) => {
      const server = net.createServer();
      server.once('error', () => resolve(false));
      server.once('listening', () => server.close(() => resolve(true)));
      server.listen(port, '127.0.0.1');
    });
  const base = Number(startPort) || 31888;
  for (let i = 0; i < 10; i += 1) {
    const port = base + i;
    if (await isFree(port)) return port;
  }
  return 0; // 交给系统随机分配
}

export async function writeRuntime(info) {
  try {
    await writeJsonAtomic(RUNTIME_FILE, info);
  } catch (err) {
    console.warn('写入 runtime.json 失败：', err.message);
  }
}

export function ensureDataDirs() {
  for (const dir of [DATA_DIR, UPLOADS_DIR, WORKSPACE_DIR, path.join(DATA_DIR, 'conversations'), path.join(WORKSPACE_DIR, 'screenshots')]) {
    fs.mkdirSync(dir, { recursive: true });
  }
  // 首次运行生成 config.json，方便用户直接查看/备份
  if (!fs.existsSync(CONFIG_FILE)) {
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(DEFAULT_CONFIG, null, 2), 'utf8');
    try {
      fs.chmodSync(CONFIG_FILE, 0o600);
    } catch {
      /* Windows 忽略 */
    }
  }
}

export async function ensureConfigFile() {
  try {
    await fsp.access(CONFIG_FILE);
  } catch {
    await writeJsonAtomic(CONFIG_FILE, DEFAULT_CONFIG);
  }
}
