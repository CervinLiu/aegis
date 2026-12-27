// 调度内核：cron 表达式解析与下一次触发时间计算（本地时区；支持 5 字段与 @daily 等别名）

const ALIASES = {
  '@yearly': '0 0 1 1 *',
  '@annually': '0 0 1 1 *',
  '@monthly': '0 0 1 * *',
  '@weekly': '0 0 * * 0',
  '@daily': '0 0 * * *',
  '@midnight': '0 0 * * *',
  '@hourly': '0 * * * *',
};

const MONTH_NAMES = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const DOW_NAMES = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
const FIELDS = [
  { name: 'minute', min: 0, max: 59 },
  { name: 'hour', min: 0, max: 23 },
  { name: 'day', min: 1, max: 31 },
  { name: 'month', min: 1, max: 12, names: MONTH_NAMES },
  { name: 'weekday', min: 0, max: 6, names: DOW_NAMES, allowSeven: true },
];

function parseValue(token, field) {
  const key = String(token || '').trim().toLowerCase();
  if (field.names && Object.prototype.hasOwnProperty.call(field.names, key)) return field.names[key];
  if (!/^\d+$/.test(key)) throw new Error(`无效的 cron 字段值：${token}`);
  let n = Number(key);
  if (field.allowSeven && n === 7) n = 0;
  if (n < field.min || n > field.max) throw new Error(`cron ${field.name} 超出范围：${token}（允许 ${field.min}-${field.max}）`);
  return n;
}

function parseField(expr, field) {
  const raw = String(expr || '').trim();
  if (!raw) throw new Error(`cron ${field.name} 字段为空`);
  const out = new Set();
  for (const part of raw.split(',')) {
    const p = part.trim();
    if (!p) throw new Error(`cron ${field.name} 字段有空的列表项`);
    const [rangePart, stepPart] = p.split('/');
    const step = stepPart === undefined ? 1 : Number(stepPart);
    if (!Number.isInteger(step) || step <= 0) throw new Error(`cron 步长无效：${p}`);
    let start;
    let end;
    if (rangePart === '*') {
      start = field.min;
      end = field.max;
    } else if (rangePart.includes('-')) {
      const [a, b] = rangePart.split('-');
      start = parseValue(a, field);
      end = parseValue(b, field);
      if (end < start) throw new Error(`cron 范围无效：${p}`);
    } else {
      start = parseValue(rangePart, field);
      end = stepPart === undefined ? start : field.max;
    }
    for (let v = start; v <= end; v += step) out.add(v);
  }
  if (!out.size) throw new Error(`cron ${field.name} 字段没有匹配值`);
  return out;
}

/** 解析 5 字段 cron（分 时 日 月 周） */
export function parseCron(expr) {
  let text = String(expr || '').trim();
  if (!text) throw new Error('cron 表达式不能为空');
  if (text.startsWith('@')) {
    const alias = ALIASES[text.toLowerCase()];
    if (!alias) throw new Error(`不支持的 cron 别名：${text}`);
    text = alias;
  }
  const parts = text.split(/\s+/);
  if (parts.length !== 5) throw new Error(`cron 表达式需要 5 个字段（分 时 日 月 周），实际 ${parts.length} 个：${expr}`);
  const sets = parts.map((p, i) => parseField(p, FIELDS[i]));
  const wildcard = parts.map((p) => p.trim() === '*');
  return {
    expr: text,
    minute: sets[0],
    hour: sets[1],
    day: sets[2],
    month: sets[3],
    weekday: sets[4],
    dayWild: wildcard[2],
    weekdayWild: wildcard[4],
  };
}

function dayMatches(p, d) {
  const dom = p.day.has(d.getDate());
  const dow = p.weekday.has(d.getDay());
  if (p.dayWild && p.weekdayWild) return true;
  if (p.dayWild) return dow;
  if (p.weekdayWild) return dom;
  // Vixie cron：同时指定日与周时满足任一即可
  return dom || dow;
}

export function cronMatches(parsed, date) {
  const p = typeof parsed === 'string' ? parseCron(parsed) : parsed;
  return p.month.has(date.getMonth() + 1) && dayMatches(p, date) && p.hour.has(date.getHours()) && p.minute.has(date.getMinutes());
}

/**
 * 计算 fromMs 之后（严格大于）的下一次触发时间戳（本地时区）。
 * 通过按字段跳跃而不是逐分钟扫描，保证性能。
 */
export function nextCronTime(exprOrParsed, fromMs = Date.now()) {
  const p = typeof exprOrParsed === 'string' ? parseCron(exprOrParsed) : exprOrParsed;
  const start = new Date(Number(fromMs) || Date.now());
  start.setSeconds(0, 0);
  let t = new Date(start.getTime() + 60000);
  const startYear = start.getFullYear();
  for (let guard = 0; guard < 20000; guard += 1) {
    if (t.getFullYear() - startYear > 8) throw new Error(`cron 表达式在 8 年内无匹配时间：${p.expr}`);
    if (!p.month.has(t.getMonth() + 1)) {
      t = new Date(t.getFullYear(), t.getMonth() + 1, 1, 0, 0, 0, 0);
      continue;
    }
    if (!dayMatches(p, t)) {
      t = new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1, 0, 0, 0, 0);
      continue;
    }
    if (!p.hour.has(t.getHours())) {
      t = new Date(t.getFullYear(), t.getMonth(), t.getDate(), t.getHours() + 1, 0, 0, 0);
      continue;
    }
    if (!p.minute.has(t.getMinutes())) {
      t = new Date(t.getFullYear(), t.getMonth(), t.getDate(), t.getHours(), t.getMinutes() + 1, 0, 0);
      continue;
    }
    return t.getTime();
  }
  throw new Error(`无法计算下一次 cron 触发时间：${p.expr}`);
}

export function describeCron(expr) {
  const p = parseCron(expr);
  return `cron[${p.expr}]`;
}

// ── 时区支持（P2）：按 IANA 时区计算下一次 cron 触发（支持 DST 跳变回退校验） ──
const TZ_FORMATTERS = new Map();
function tzParts(utcMs, tz) {
  let fmt = TZ_FORMATTERS.get(tz);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
    TZ_FORMATTERS.set(tz, fmt);
  }
  const map = {};
  for (const p of fmt.formatToParts(new Date(utcMs))) {
    if (p.type !== 'literal') map[p.type] = Number(p.value);
  }
  return { y: map.year, mo: map.month, d: map.day, h: map.hour, mi: map.minute, s: map.second };
}
function tzOffsetMs(utcMs, tz) {
  const p = tzParts(utcMs, tz);
  return Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s) - Math.floor(utcMs / 1000) * 1000;
}
export function validateTimeZone(tz) {
  const t = String(tz || '').trim();
  if (!t) throw new Error('时区不能为空');
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: t }).format(new Date());
  } catch {
    throw new Error(`无效的时区：${t}（请使用 IANA 名称，如 Asia/Shanghai、America/New_York）`);
  }
  return t;
}
function wallMatches(p, y, mo, d, h, mi) {
  const dow = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
  const dom = p.day.has(d);
  const dw = p.weekday.has(dow);
  const dayOk = p.dayWild && p.weekdayWild ? true : p.dayWild ? dw : p.weekdayWild ? dom : dom || dw;
  return p.month.has(mo) && dayOk && p.hour.has(h) && p.minute.has(mi);
}
function nextWallMatch(p, startPseudoUtc) {
  let t = new Date(startPseudoUtc);
  const startYear = t.getUTCFullYear();
  for (let guard = 0; guard < 20000; guard += 1) {
    if (t.getUTCFullYear() - startYear > 8) throw new Error(`cron 表达式在 8 年内无匹配时间：${p.expr}`);
    const y = t.getUTCFullYear(), mo = t.getUTCMonth() + 1, d = t.getUTCDate(), h = t.getUTCHours(), mi = t.getUTCMinutes();
    if (!p.month.has(mo)) { t = new Date(Date.UTC(y, mo, 1, 0, 0, 0)); continue; }
    const dow = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
    const dom = p.day.has(d), dw = p.weekday.has(dow);
    const dayOk = p.dayWild && p.weekdayWild ? true : p.dayWild ? dw : p.weekdayWild ? dom : dom || dw;
    if (!dayOk) { t = new Date(Date.UTC(y, mo - 1, d + 1, 0, 0, 0)); continue; }
    if (!p.hour.has(h)) { t = new Date(Date.UTC(y, mo - 1, d, h + 1, 0, 0)); continue; }
    if (!p.minute.has(mi)) { t = new Date(Date.UTC(y, mo - 1, d, h, mi + 1, 0)); continue; }
    return t.getTime();
  }
  throw new Error(`无法计算下一次 cron 触发时间：${p.expr}`);
}
/** 计算指定 IANA 时区下 fromMs 之后（严格大于）的下一次 cron 触发 */
export function nextCronTimeInZone(exprOrParsed, fromMs = Date.now(), tz = 'UTC') {
  const zone = validateTimeZone(tz);
  const p = typeof exprOrParsed === 'string' ? parseCron(exprOrParsed) : exprOrParsed;
  const from = Number(fromMs) || Date.now();
  const fp = tzParts(from, zone);
  let pseudo = Date.UTC(fp.y, fp.mo - 1, fp.d, fp.h, fp.mi, 0, 0);
  for (let tries = 0; tries < 480; tries += 1) {
    pseudo = nextWallMatch(p, pseudo + 60000);
    const parts = new Date(pseudo);
    const y = parts.getUTCFullYear(), mo = parts.getUTCMonth() + 1, d = parts.getUTCDate(), h = parts.getUTCHours(), mi = parts.getUTCMinutes();
    let utc = pseudo - tzOffsetMs(pseudo, zone);
    for (let i = 0; i < 3; i += 1) {
      const off = tzOffsetMs(utc, zone);
      const cand = pseudo - off;
      if (cand === utc) break;
      utc = cand;
    }
    const back = tzParts(utc, zone);
    if (back.y === y && back.mo === mo && back.d === d && back.h === h && back.mi === mi && utc > from && wallMatches(p, y, mo, d, h, mi)) return utc;
    // DST 间隙导致 wall time 不存在：继续下一个 wall 匹配
  }
  throw new Error(`无法在时区 ${zone} 计算下一次 cron 触发：${p.expr}`);
}
