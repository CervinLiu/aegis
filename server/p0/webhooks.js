// 签名 webhook（P2）：外部事件通过 HMAC-SHA256 签名进入调度事件总线；支持时间戳防重放与签名去重
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getWorkspaceRoot } from './workspace.js';

const NAME_RE = /^[A-Za-z0-9_.-]{1,48}$/;

function filePath() { return path.join(getWorkspaceRoot(), 'config', 'webhooks.json'); }

function readAll() {
  try {
    const raw = JSON.parse(fs.readFileSync(filePath(), 'utf8'));
    if (raw && typeof raw === 'object' && raw.hooks && typeof raw.hooks === 'object') return raw.hooks;
  } catch { /* ignore */ }
  return {};
}

function writeAll(hooks) {
  const file = filePath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now().toString(36)}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ version: 1, hooks }, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

function maskSecret(secret) {
  const s = String(secret || '');
  if (!s) return '';
  if (s.length <= 8) return '****';
  return `${s.slice(0, 3)}****${s.slice(-3)}`;
}

export function listWebhooks() {
  const hooks = readAll();
  return Object.entries(hooks).map(([name, h]) => ({
    name,
    event: h.event,
    enabled: h.enabled !== false,
    dedupeField: h.dedupeField || '',
    description: h.description || '',
    hasSecret: Boolean(h.secret),
    secretMasked: maskSecret(h.secret),
    createdAt: h.createdAt || 0,
    updatedAt: h.updatedAt || 0,
  }));
}

export function upsertWebhook(name, { event, secret, enabled = true, dedupeField = '', description = '' } = {}) {
  const n = String(name || '').trim();
  if (!NAME_RE.test(n)) throw new Error('webhook 名称只能包含字母/数字/下划线/点/短横线（1-48）');
  const ev = String(event || '').trim();
  if (!ev) throw new Error('webhook 需要 event 名称');
  const hooks = readAll();
  const prev = hooks[n] || {};
  let sec = secret !== undefined && secret !== null && String(secret).trim() ? String(secret).trim() : prev.secret;
  if (!sec) sec = crypto.randomBytes(24).toString('hex');
  if (sec.length < 16) throw new Error('webhook secret 至少 16 个字符（建议自动生成或使用高熵随机值）');
  hooks[n] = {
    event: ev,
    secret: sec,
    enabled: enabled !== false,
    dedupeField: String(dedupeField || ''),
    description: String(description || prev.description || '').slice(0, 200),
    createdAt: prev.createdAt || Date.now(),
    updatedAt: Date.now(),
  };
  writeAll(hooks);
  const rec = hooks[n];
  return { name: n, event: rec.event, enabled: rec.enabled, dedupeField: rec.dedupeField, secret: sec, secretMasked: maskSecret(sec), hasSecret: true, secretReturned: true };
}

export function removeWebhook(name) {
  const n = String(name || '');
  const hooks = readAll();
  if (!hooks[n]) return { ok: false, message: 'webhook 不存在' };
  delete hooks[n];
  writeAll(hooks);
  return { ok: true, name: n };
}

export function getWebhook(name) {
  return readAll()[String(name || '')] || null;
}

/** 计算签名：HMAC-SHA256(secret, `${timestamp}.${rawBody}`) */
export function signWebhook(secret, rawBody, timestamp = Date.now()) {
  const ts = String(timestamp);
  const body = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody || ''), 'utf8');
  const mac = crypto.createHmac('sha256', String(secret)).update(`${ts}.`).update(body).digest('hex');
  return { timestamp: ts, signature: `sha256=${mac}` };
}

function timingSafeEqualHex(a, b) {
  const ba = Buffer.from(String(a || '').toLowerCase());
  const bb = Buffer.from(String(b || '').toLowerCase());
  if (ba.length !== bb.length) return false;
  try { return crypto.timingSafeEqual(ba, bb); } catch { return false; }
}

/**
 * 校验 webhook 签名：支持 X-WH-Signature（sha256=<hex> 或 <hex>）+ X-WH-Timestamp；
 * 无时间戳时兼容对纯 body 的 HMAC。默认 ±300 秒防重放。
 */
export function verifyWebhookSignature(secret, rawBody, { signature = '', timestamp = '', toleranceMs = 300000 } = {}) {
  if (!secret) return { ok: false, reason: 'webhook 未配置 secret' };
  if (!signature) return { ok: false, reason: '缺少签名头 X-WH-Signature' };
  const sig = String(signature).trim().replace(/^sha256=/i, '').toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(sig)) return { ok: false, reason: '签名格式无效（需要 sha256=<hex>）' };
  const body = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody || ''), 'utf8');
  let expected;
  if (timestamp !== '' && timestamp !== undefined && timestamp !== null) {
    const ts = Number(timestamp);
    if (!Number.isFinite(ts)) return { ok: false, reason: 'X-WH-Timestamp 无效' };
    const now = Date.now();
    if (Math.abs(now - ts) > toleranceMs) return { ok: false, reason: '时间戳超出允许窗口（重放保护）' };
    expected = crypto.createHmac('sha256', String(secret)).update(`${String(timestamp)}.`).update(body).digest('hex');
  } else {
    expected = crypto.createHmac('sha256', String(secret)).update(body).digest('hex');
  }
  if (!timingSafeEqualHex(expected, sig)) return { ok: false, reason: '签名不匹配' };
  return { ok: true, timestamp: timestamp === '' ? '' : String(timestamp), signature: sig };
}

/** 生成示例 curl 命令（用于文档/CLI 帮助；不暴露 secret） */
export function webhookHelp(name, event) {
  return `curl -X POST http://127.0.0.1:${process.env.PORT || 31888}/api/hooks/${name} -H "Content-Type: application/json" -H "X-WH-Timestamp: $(date +%s000)" -H "X-WH-Signature: sha256=<HMAC-SHA256(secret, timestamp + '.' + body)>" -d '{"event":"${event}"}'`;
}
