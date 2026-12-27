// 调度内核：简单异步事件总线（内置事件 + 扩展注册的监听器）
export class EventBus {
  constructor() {
    this.handlers = new Map(); // event -> Map(id -> {fn, once, source})
    this.seq = 0;
  }

  on(event, handler, { once = false, source = 'internal' } = {}) {
    if (typeof handler !== 'function') throw new Error('事件处理函数必须是 function');
    const name = String(event || '').trim();
    if (!name) throw new Error('事件名不能为空');
    const id = `ev_${++this.seq}`;
    if (!this.handlers.has(name)) this.handlers.set(name, new Map());
    this.handlers.get(name).set(id, { fn: handler, once: Boolean(once), source });
    return id;
  }

  off(event, id) {
    const map = this.handlers.get(String(event || ''));
    if (!map) return false;
    return map.delete(id);
  }

  list() {
    const out = [];
    for (const [event, map] of this.handlers) {
      for (const [id, h] of map) out.push({ id, event, once: h.once, source: h.source });
    }
    return out;
  }

  async emit(event, payload = {}, ctx = {}) {
    const name = String(event || '').trim();
    const map = this.handlers.get(name);
    const result = { event: name, matched: 0, errors: [] };
    if (!map || !map.size) return result;
    for (const [id, h] of [...map.entries()]) {
      result.matched += 1;
      if (h.once) map.delete(id);
      try {
        await h.fn(payload, { ...ctx, event: name });
      } catch (err) {
        result.errors.push({ id, error: String((err && err.message) || err).slice(0, 300) });
      }
    }
    return result;
  }
}
