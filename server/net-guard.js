// 出网安全：阻止访问本机/内网/链路本地/元数据地址（SSRF 防护）
// 覆盖 IPv4/IPv6、localhost 别名与 DNS 解析后的真实地址；重定向需逐跳重新校验。
import dns from 'node:dns/promises';
import net from 'node:net';
import { HttpError } from './util.js';
import { Agent, fetch as undiciFetch } from 'undici';

function ipv4ToBytes(ip) {
  const parts = String(ip).split('.').map((x) => Number(x));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return parts;
}

const V4_BLOCKS = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
  ['255.255.255.255', 32],
];

function v4InBlock(bytes, base, prefix) {
  const b = ipv4ToBytes(base);
  if (!b) return false;
  const toInt = (arr) => ((arr[0] << 24) | (arr[1] << 16) | (arr[2] << 8) | arr[3]) >>> 0;
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return (toInt(bytes) & mask) === (toInt(b) & mask);
}

function isPrivateIPv4(ip) {
  const bytes = ipv4ToBytes(ip);
  if (!bytes) return true;
  return V4_BLOCKS.some(([base, prefix]) => v4InBlock(bytes, base, prefix));
}

function ipv6Groups(ip) {
  let addr = String(ip).toLowerCase().replace(/^\[|\]$/g, '');
  addr = addr.split('%')[0];
  // 内嵌 IPv4 末尾（如 ::ffff:127.0.0.1）
  const lastColon = addr.lastIndexOf(':');
  const tail = addr.slice(lastColon + 1);
  if (tail.includes('.')) {
    const v4 = ipv4ToBytes(tail);
    if (!v4) return null;
    const hi = ((v4[0] << 8) | v4[1]).toString(16);
    const lo = ((v4[2] << 8) | v4[3]).toString(16);
    addr = `${addr.slice(0, lastColon + 1)}${hi}:${lo}`;
  }
  const halves = addr.split('::');
  if (halves.length > 2) return null;
  const parse = (s) => (s ? s.split(':').filter((x) => x !== '') : []);
  const left = parse(halves[0]);
  const right = parse(halves[1] || '');
  if (left.some((x) => !/^[0-9a-f]{1,4}$/.test(x)) || right.some((x) => !/^[0-9a-f]{1,4}$/.test(x))) return null;
  const missing = 8 - left.length - right.length;
  if (halves.length === 1 && missing !== 0) return null;
  if (halves.length === 2 && missing < 0) return null;
  return [...left, ...new Array(Math.max(0, missing)).fill('0'), ...right].map((x) => parseInt(x, 16));
}

const V6_BLOCKS = [
  ['::', 128], // 未指定
  ['::1', 128], // 回环
  ['fc00::', 7], // ULA
  ['fe80::', 10], // 链路本地
  ['fec0::', 10], // 旧站点本地
  ['ff00::', 8], // 组播
  ['64:ff9b::', 96], // NAT64
  ['100::', 64], // 丢弃前缀
  ['2001:db8::', 32], // 文档
];

function v6InBlock(groups, base, prefix) {
  const b = ipv6Groups(base);
  if (!b) return false;
  let bits = prefix;
  for (let i = 0; i < 8 && bits > 0; i += 1) {
    const take = Math.min(16, bits);
    const mask = take === 16 ? 0xffff : (0xffff << (16 - take)) & 0xffff;
    if ((groups[i] & mask) !== (b[i] & mask)) return false;
    bits -= take;
  }
  return true;
}

function isPrivateIPv6(ip) {
  const g = ipv6Groups(ip);
  if (!g) return true;
  if (V6_BLOCKS.some(([base, prefix]) => v6InBlock(g, base, prefix))) return true;
  // IPv4 映射 / 兼容地址：::ffff:a.b.c.d 或 ::a.b.c.d
  const isMapped = g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff;
  const isCompat = g.slice(0, 6).every((x) => x === 0);
  if (isMapped || isCompat) {
    const v4 = `${(g[6] >> 8) & 255}.${g[6] & 255}.${(g[7] >> 8) & 255}.${g[7] & 255}`;
    return isPrivateIPv4(v4);
  }
  return false;
}

export function isPrivateAddress(ip) {
  const s = String(ip || '').trim().replace(/^\[|\]$/g, '');
  if (net.isIPv4(s)) return isPrivateIPv4(s);
  if (net.isIPv6(s)) return isPrivateIPv6(s);
  return true;
}

function allowPrivateNetwork() {
  return process.env.WH_ALLOW_PRIVATE_FETCH === '1';
}

const BLOCKED_HOSTNAMES = new Set(['localhost', 'metadata', 'metadata.google.internal', 'instance-data', 'kubernetes.default']);

/** 校验 http/https URL 且目标不是本机/内网（含 DNS 解析结果） */
export async function assertPublicUrl(url) {
  let parsed;
  try {
    parsed = new URL(String(url));
  } catch {
    throw new HttpError(400, `网址格式不正确：${url}`);
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new HttpError(400, '只支持 http/https 网址');
  if (allowPrivateNetwork()) return parsed;
  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase().replace(/\.$/, '');
  if (!host) throw new HttpError(400, '网址缺少主机名');
  if (BLOCKED_HOSTNAMES.has(host) || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new HttpError(403, '禁止访问本机/内网地址');
  }
  if (net.isIP(host)) {
    if (isPrivateAddress(host)) throw new HttpError(403, '禁止访问本机/内网地址');
    return parsed;
  }
  let records;
  try {
    records = await dns.lookup(host, { all: true, verbatim: true });
  } catch (err) {
    throw new HttpError(502, `域名解析失败：${host}（${err.code || err.message}）`);
  }
  if (!records || !records.length) throw new HttpError(502, `域名解析失败：${host}`);
  for (const rec of records) {
    if (isPrivateAddress(rec.address)) throw new HttpError(403, '禁止访问本机/内网地址');
  }
  return parsed;
}


/** SSRF 安全的 DNS lookup：连接时解析并把结果绑定到连接，拒绝任何私网地址（防 DNS rebinding） */
function guardedLookup(hostname, options, callback) {
  const opts = typeof options === 'object' && options ? options : {};
  dns.lookup(hostname, { all: true, verbatim: true }).then((records) => {
    if (!records || !records.length) return callback(Object.assign(new Error(`域名解析失败：${hostname}`), { code: 'ENOTFOUND' }));
    if (allowPrivateNetwork()) {
      return opts.all ? callback(null, records) : callback(null, records[0].address, records[0].family);
    }
    const safe = records.filter((r) => !isPrivateAddress(r.address));
    if (!safe.length) return callback(Object.assign(new Error('禁止访问本机/内网地址'), { code: 'ESSRF' }));
    return opts.all ? callback(null, safe) : callback(null, safe[0].address, safe[0].family);
  }).catch((err) => callback(err));
}

/**
 * 统一安全出网：每次请求/重定向都重新校验；DNS 结果通过自定义 lookup 绑定到实际连接。
 * 返回 undici Response（与 fetch Response 兼容的常用字段/方法）。
 */
export async function safeFetch(url, { method = 'GET', headers = {}, body, timeoutMs = 25000, maxRedirects = 5, signal } = {}) {
  let current = await assertPublicUrl(url);
  const agent = new Agent({
    connect: allowPrivateNetwork() ? undefined : { lookup: guardedLookup },
    headersTimeout: timeoutMs + 5000,
    bodyTimeout: timeoutMs + 5000,
  });
  try {
    for (let i = 0; i <= maxRedirects; i += 1) {
      const signals = [AbortSignal.timeout(timeoutMs)];
      if (signal) signals.push(signal);
      const resp = await undiciFetch(current.href, {
        method,
        headers,
        body,
        redirect: 'manual',
        dispatcher: agent,
        signal: typeof AbortSignal.any === 'function' ? AbortSignal.any(signals) : signals[0],
      });
      if ([301, 302, 303, 307, 308].includes(resp.status)) {
        const loc = resp.headers.get('location');
        if (!loc) return { resp, finalUrl: current.href };
        if (i === maxRedirects) throw new HttpError(502, '重定向次数过多');
        let next;
        try { next = new URL(loc, current); } catch { throw new HttpError(502, '服务器返回了无效的重定向地址'); }
        current = await assertPublicUrl(next.href);
        continue;
      }
      return { resp, finalUrl: current.href };
    }
    throw new HttpError(502, '重定向次数过多');
  } finally {
    try { await agent.close(); } catch { /* ignore */ }
  }
}

/** 手动跟随重定向，每一跳都重新做 SSRF 校验；返回 { resp, finalUrl } */
export async function fetchWithRedirectGuard(url, { headers = {}, timeoutMs = 25000, maxRedirects = 5, method = 'GET', body } = {}) {
  return safeFetch(url, { method, headers, body, timeoutMs, maxRedirects });
}
