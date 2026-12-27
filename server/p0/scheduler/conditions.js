// 调度条件表达式（v0.9.5）：安全求值，不执行任意 JS；支持模板/路径、比较、contains、&&/||/! 与对象 all/any/not

function splitTop(str, sep) {
  const out = [];
  let cur = '';
  let quote = '';
  for (let i = 0; i < str.length; i += 1) {
    const ch = str[i];
    if (quote) {
      cur += ch;
      if (ch === quote && str[i - 1] !== '\\') quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
    if (str.startsWith(sep, i)) { out.push(cur); cur = ''; i += sep.length - 1; continue; }
    cur += ch;
  }
  out.push(cur);
  return out;
}

function getPath(obj, pathStr) {
  const raw = String(pathStr || '').trim();
  if (!raw) return undefined;
  const parts = raw.replace(/\[(\d+)\]/g, '.$1').split('.').map((s) => s.trim()).filter(Boolean);
  let cur = obj;
  for (const p of parts) {
    if (cur === null || cur === undefined) return undefined;
    if (p === 'length') { cur = cur.length; continue; }
    cur = cur[p];
  }
  return cur;
}

function resolveOperand(raw, ctx) {
  let s = String(raw ?? '').trim();
  if (!s) return undefined;
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) return s.slice(1, -1);
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (s === 'null') return null;
  if (/^-?\d+(?:\.\d+)?$/.test(s)) return Number(s);
  const tpl = /^\$\{([\s\S]+)\}$/.exec(s);
  if (tpl) return getPath(ctx, tpl[1]);
  if (/^[A-Za-z_$][\w$]*(?:\.[\w$\[\]-]+)+$/.test(s) || /^(payload|outputs|steps|run|schedule|now|results)$/.test(s)) return getPath(ctx, s);
  return s;
}

function looseEq(a, b) {
  if (a === b) return true;
  if (a === null || a === undefined || b === null || b === undefined) return false;
  if (typeof a === 'number' || typeof b === 'number') return Number(a) === Number(b);
  if (typeof a === 'boolean' || typeof b === 'boolean') return Boolean(a) === Boolean(b);
  return String(a) === String(b);
}

function truthy(v) {
  if (v === undefined || v === null || v === false || v === '' || v === 0) return false;
  if (Array.isArray(v)) return v.length > 0;
  return true;
}

function evalAtom(atom, ctx) {
  let s = String(atom ?? '').trim();
  if (!s) return true;
  if (s.startsWith('!')) return !truthy(evalAtom(s.slice(1), ctx));
  const m = /^(.*?)\s*(===|!==|==|!=|>=|<=|>|<|contains|startsWith|endsWith)\s*([\s\S]+)$/.exec(s);
  if (m) {
    const a = resolveOperand(m[1], ctx);
    const b = resolveOperand(m[3], ctx);
    const op = m[2];
    if (op === '===') return a === b;
    if (op === '!==') return a !== b;
    if (op === '==' || op === '!=') return op === '==' ? looseEq(a, b) : !looseEq(a, b);
    if (op === 'contains') {
      if (Array.isArray(a)) return a.some((x) => looseEq(x, b));
      return String(a ?? '').includes(String(b ?? ''));
    }
    if (op === 'startsWith') return String(a ?? '').startsWith(String(b ?? ''));
    if (op === 'endsWith') return String(a ?? '').endsWith(String(b ?? ''));
    const na = Number(a), nb = Number(b);
    if (!Number.isFinite(na) || !Number.isFinite(nb)) return false;
    if (op === '>') return na > nb;
    if (op === '<') return na < nb;
    if (op === '>=') return na >= nb;
    return na <= nb;
  }
  return truthy(resolveOperand(s, ctx));
}

function evalString(expr, ctx) {
  for (const part of splitTop(expr, '||')) {
    const ands = splitTop(part, '&&');
    if (ands.every((a) => evalAtom(a, ctx))) return true;
  }
  return false;
}

/** 求值 step.when：boolean / string / object all/any/not/{path,op,value} */
export function evaluateWhen(cond, ctx = {}) {
  if (cond === undefined || cond === null) return true;
  if (typeof cond === 'boolean') return cond;
  if (typeof cond === 'number') return truthy(cond);
  if (typeof cond === 'string') {
    const s = cond.trim();
    if (!s) return true;
    return evalString(s, ctx);
  }
  if (Array.isArray(cond)) return cond.every((c) => evaluateWhen(c, ctx));
  if (typeof cond === 'object') {
    if (Array.isArray(cond.all)) return cond.all.every((c) => evaluateWhen(c, ctx));
    if (Array.isArray(cond.any)) return cond.any.some((c) => evaluateWhen(c, ctx));
    if (Object.prototype.hasOwnProperty.call(cond, 'not')) return !evaluateWhen(cond.not, ctx);
    if (cond.path !== undefined) {
      const a = resolveOperand(cond.path, ctx);
      const b = cond.value !== undefined ? resolveOperand(JSON.stringify(cond.value), ctx) : undefined;
      const op = String(cond.op || (cond.equals !== undefined ? '==' : 'truthy'));
      if (op === 'truthy') return truthy(a);
      if (op === 'falsy') return !truthy(a);
      if (op === 'contains') return Array.isArray(a) ? a.some((x) => looseEq(x, b)) : String(a ?? '').includes(String(b ?? ''));
      if (op === '==') return looseEq(a, cond.value);
      if (op === '!=') return !looseEq(a, cond.value);
      if (op === '>') return Number(a) > Number(cond.value);
      if (op === '<') return Number(a) < Number(cond.value);
      if (op === '>=') return Number(a) >= Number(cond.value);
      if (op === '<=') return Number(a) <= Number(cond.value);
      throw new Error(`未知条件操作符：${op}`);
    }
    return true;
  }
  return Boolean(cond);
}
