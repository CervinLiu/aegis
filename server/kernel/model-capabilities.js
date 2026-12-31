// 1.0 模型能力注册：显式能力优先，不再用模型名正则猜测；未知能力不拒绝 3D（走 opaque/fallback）
export const MODALITIES = ['text', 'image', 'audio', 'video', '3d'];
const DEFAULT = { modalities: ['text'], native3d: false, tools: true, structuredOutput: true, maxTokens: 4096, notes: [] };
export function getModelCapabilities(cfg = {}) {
  const e = cfg?.llm?.capabilities || cfg?.capabilities || {};
  const modalities = Array.isArray(e.modalities) ? e.modalities.filter((m) => MODALITIES.includes(m)) : DEFAULT.modalities;
  return {
    model: String(cfg?.llm?.model || ''),
    modalities: modalities.length ? modalities : ['text'],
    native3d: typeof e.native3d === 'boolean' ? e.native3d : modalities.includes('3d'),
    tools: e.tools !== false,
    structuredOutput: e.structuredOutput !== false,
    maxTokens: Number(e.maxTokens) || DEFAULT.maxTokens,
    notes: Array.isArray(e.notes) ? e.notes.map(String).slice(0, 10) : [],
  };
}
export function capabilityRegistry() {
  return [
    { modality: 'text', direction: 'in/out', required: true, fallback: 'none' },
    { modality: 'image', direction: 'in/out', required: false, fallback: 'opaque-or-code-render' },
    { modality: 'audio', direction: 'in/out', required: false, fallback: 'opaque' },
    { modality: 'video', direction: 'in/out', required: false, fallback: 'opaque-or-code-render' },
    { modality: '3d', direction: 'out', required: false, fallback: 'opaque-or-code-render' },
  ];
}
export function routeFor(cfg, modality = 'text') {
  const caps = getModelCapabilities(cfg);
  if (modality === 'text') return { supported: caps.modalities.includes('text'), model: caps.model || 'opaque', fallback: 'none' };
  if (modality === '3d') {
    if (caps.native3d) return { supported: true, model: caps.model || 'opaque', fallback: 'none' };
    return { supported: false, model: caps.model || 'opaque', fallback: 'code-render' };
  }
  const supported = caps.modalities.includes(modality);
  return { supported, model: caps.model || 'opaque', fallback: supported ? 'none' : 'opaque' };
}
