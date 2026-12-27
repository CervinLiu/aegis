// 调度内核：任务类型 / 触发器类型注册表（内置 + 受信扩展模块可注册）
const NAME_RE = /^[a-zA-Z][a-zA-Z0-9_.-]{0,48}$/;
const RISKS = new Set(['L0', 'L1', 'L2', 'L3']);

export class JobRegistry {
  constructor() {
    this.jobTypes = new Map();
    this.triggerTypes = new Map();
  }

  registerJobType(def = {}) {
    const name = String(def.name || '').trim();
    if (!NAME_RE.test(name)) throw new Error(`任务类型名称非法：${name || '(空)'}`);
    if (typeof def.handler !== 'function') throw new Error(`任务类型 ${name} 必须提供 handler 函数`);
    if (this.jobTypes.has(name) && !def.override) throw new Error(`任务类型已注册：${name}`);
    const entry = {
      name,
      title: String(def.title || name),
      description: String(def.description || '').slice(0, 500),
      risk: RISKS.has(String(def.risk || '').toUpperCase()) ? String(def.risk).toUpperCase() : 'L1',
      handler: def.handler,
      builtIn: Boolean(def.builtIn),
      source: String(def.source || 'internal'),
      params: def.params && typeof def.params === 'object' ? def.params : null,
    };
    this.jobTypes.set(name, entry);
    return entry;
  }

  registerTriggerType(name, def = {}) {
    const n = String(name || '').trim();
    if (!NAME_RE.test(n)) throw new Error(`触发器类型名称非法：${n || '(空)'}`);
    if (typeof def.nextAt !== 'function') throw new Error(`触发器类型 ${n} 必须提供 nextAt(trigger, fromMs)`);
    if (this.triggerTypes.has(n) && !def.override) throw new Error(`触发器类型已注册：${n}`);
    const entry = {
      name: n,
      description: String(def.description || ''),
      nextAt: def.nextAt,
      matches: typeof def.matches === 'function' ? def.matches : null,
      source: String(def.source || 'internal'),
    };
    this.triggerTypes.set(n, entry);
    return entry;
  }

  getJobType(name) {
    return this.jobTypes.get(String(name || '')) || null;
  }

  listJobTypes() {
    return [...this.jobTypes.values()].map((j) => ({
      name: j.name,
      title: j.title,
      description: j.description,
      risk: j.risk,
      builtIn: j.builtIn,
      source: j.source,
      params: j.params,
    }));
  }

  listTriggerTypes() {
    return [...this.triggerTypes.values()].map((t) => ({ name: t.name, description: t.description, source: t.source }));
  }
}
