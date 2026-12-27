// 支持的模型服务商预设（OpenAI 兼容 或 Anthropic 原生协议）
export const PROVIDERS = [
  {
    id: 'deepseek',
    name: 'DeepSeek',
    protocol: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    note: '国内直连，文档处理性价比高，推荐日常使用',
  },
  {
    id: 'qwen',
    name: '通义千问（阿里云）',
    protocol: 'openai',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    models: ['qwen-plus', 'qwen-max', 'qwen-turbo'],
    note: '阿里云百炼平台，OpenAI 兼容模式',
  },
  {
    id: 'kimi',
    name: 'Kimi（月之暗面）',
    protocol: 'openai',
    baseUrl: 'https://api.moonshot.cn/v1',
    models: ['kimi-k2-0711-preview', 'moonshot-v1-32k', 'moonshot-v1-8k'],
    note: '长文本能力强',
  },
  {
    id: 'glm',
    name: '智谱 GLM',
    protocol: 'openai',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    models: ['glm-4-plus', 'glm-4-flash', 'glm-4.5'],
    note: '智谱 AI 开放平台',
  },
  {
    id: 'doubao',
    name: '豆包（火山方舟）',
    protocol: 'openai',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    models: ['doubao-seed-1-6-250615', 'doubao-1-5-pro-32k-250115'],
    note: '模型名通常填"推理接入点 ID"（ep- 开头），请以方舟控制台为准',
  },
  {
    id: 'minimax',
    name: 'MiniMax',
    protocol: 'openai',
    baseUrl: 'https://api.minimaxi.com/v1',
    models: ['MiniMax-M1', 'abab6.5s-chat'],
    note: 'MiniMax 开放平台',
  },
  {
    id: 'hunyuan',
    name: '腾讯元宝（混元）',
    protocol: 'openai',
    baseUrl: 'https://api.hunyuan.cloud.tencent.com/v1',
    models: ['hunyuan-turbos-latest', 'hunyuan-lite'],
    note: '腾讯混元大模型（元宝 App 背后的模型服务）',
  },
  {
    id: 'openai',
    name: 'OpenAI GPT',
    protocol: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    models: ['gpt-4o', 'gpt-4o-mini', 'o3-mini'],
    note: '需海外网络与 OpenAI 账号',
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    protocol: 'anthropic',
    baseUrl: 'https://api.anthropic.com',
    models: ['claude-sonnet-4-5', 'claude-3-7-sonnet-latest', 'claude-3-5-haiku-latest'],
    note: 'Anthropic 原生协议（非 OpenAI 兼容），程序已内置适配',
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    protocol: 'openai',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    models: ['gemini-2.5-pro', 'gemini-2.5-flash'],
    note: '使用 Google 的 OpenAI 兼容端点；需海外网络',
  },
  {
    id: 'grok',
    name: 'xAI Grok',
    protocol: 'openai',
    baseUrl: 'https://api.x.ai/v1',
    models: ['grok-4', 'grok-3-mini'],
    note: '需海外网络',
  },
  {
    id: 'ollama',
    name: 'Ollama（本地模型）',
    protocol: 'openai',
    baseUrl: 'http://127.0.0.1:11434/v1',
    models: ['qwen3', 'qwen2.5', 'llama3.2', 'deepseek-r1:7b'],
    note: '本机运行，无需联网；API Key 可留空（模型名以 ollama list 为准）',
  },
  {
    id: 'lmstudio',
    name: 'LM Studio（本地模型）',
    protocol: 'openai',
    baseUrl: 'http://127.0.0.1:1234/v1',
    models: ['local-model'],
    note: 'LM Studio 本地服务，无需联网；API Key 可留空（模型名以 LM Studio 加载的为准）',
  },
  {
    id: 'custom',
    name: '自定义 / 本地（OpenAI 兼容）',
    protocol: 'openai',
    baseUrl: '',
    models: [],
    note: '可填 Ollama（http://127.0.0.1:11434/v1）、one-api 中转等任意 OpenAI 兼容地址',
  },
];

export function listProviders() {
  return PROVIDERS.map((p) => ({ ...p, models: [...p.models] }));
}

export function getProvider(id) {
  return PROVIDERS.find((p) => p.id === id) || null;
}

/** 根据 baseUrl 猜测协议（用于旧配置升级） */
export function guessProtocol(baseUrl) {
  const url = String(baseUrl || '').toLowerCase();
  if (url.includes('anthropic')) return 'anthropic';
  return 'openai';
}
