// 可选外部 embedding provider（OpenAI-compatible /embeddings）；未配置时返回 null，由本地 PPMI/Skip-gram 兜底
import { loadConfig } from '../config.js';
export async function providerEmbed(texts) {
  const cfg = loadConfig(); const e = cfg.embedding || {};
  if (!e.baseUrl || !e.model) return null;
  const url = String(e.baseUrl).replace(/\/+$/, '') + '/embeddings';
  const { assertPublicUrl } = await import('../net-guard.js'); await assertPublicUrl(url);
  const headers = { 'Content-Type': 'application/json' }; if (e.apiKey) headers.Authorization = `Bearer ${e.apiKey}`;
  const resp = await fetch(url, { method: 'POST', headers, body: JSON.stringify({ model: e.model, input: texts }), signal: AbortSignal.timeout(20000) });
  const data = await resp.json().catch(() => ({})); if (!resp.ok || !Array.isArray(data.data)) throw new Error('embedding provider 失败 HTTP ' + resp.status);
  return data.data.map((x) => x.embedding).filter(Array.isArray);
}
export function providerConfigured() { const e = loadConfig().embedding || {}; return Boolean(e.baseUrl && e.model); }
