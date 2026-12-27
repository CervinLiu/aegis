// 连接器/通知渠道（v0.9.6）：Webhook / Slack / 飞书 / 企业微信 / 钉钉 / Telegram / SMTP 邮件
// 配置存 DATA_DIR/connectors.json（0600）；API 不返回明文 secret/token/password；发送有超时与结果摘要
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import net from 'node:net';
import tls from 'node:tls';
import { DATA_DIR } from '../util.js';
import { safeFetch } from '../net-guard.js';

const TYPES = ['webhook', 'slack', 'feishu', 'wecom', 'dingtalk', 'telegram', 'smtp'];
const SECRET_KEYS = ['secret', 'password', 'botToken', 'token', 'webhookUrl', 'url', 'username'];
const file = () => path.join(DATA_DIR, 'connectors.json');

function mask(s) {
  const v = String(s || '');
  if (!v) return '';
  if (v.length <= 8) return '****';
  return v.slice(0, 4) + '****' + v.slice(-4);
}
function sanitizeForView(name, c) {
  const cfg = c.config && typeof c.config === 'object' ? c.config : {};
  const masked = {};
  for (const [k, v] of Object.entries(cfg)) {
    if (SECRET_KEYS.includes(k)) masked[k] = mask(v);
    else if (k === 'to' || k === 'channels') masked[k] = v;
    else if (k === 'headers' && v && typeof v === 'object') masked[k] = Object.fromEntries(Object.entries(v).map(([hk, hv]) => [hk, /authorization|token|secret|key/i.test(hk) ? mask(hv) : hv]));
    else masked[k] = v;
  }
  return { name, type: c.type, enabled: c.enabled !== false, description: c.description || '', config: masked, createdAt: c.createdAt || 0, updatedAt: c.updatedAt || 0 };
}
async function load() {
  try { const raw = JSON.parse(await fs.readFile(file(), 'utf8')); return raw && typeof raw === 'object' ? raw : {}; } catch { return {}; }
}
async function save(all) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = `${file()}.${process.pid}.${Date.now().toString(36)}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(all, null, 2), 'utf8');
  try { await fs.chmod(tmp, 0o600); } catch { /* ignore */ }
  await fs.rename(tmp, file());
}

export async function listConnectors() {
  return Object.entries(await load()).map(([name, c]) => sanitizeForView(name, c));
}
export async function getConnector(name) {
  const all = await load();
  const c = all[String(name || '')];
  return c || null;
}
export async function upsertConnector(name, { type = '', config = {}, enabled = true, description = '' } = {}) {
  const n = String(name || '').trim();
  if (!/^[A-Za-z0-9_.-]{1,48}$/.test(n)) throw new Error('连接器名称只能包含字母/数字/下划线/点/短横线（1-48）');
  const t = String(type || '').trim();
  if (!TYPES.includes(t)) throw new Error(`不支持的连接器类型：${t}（支持 ${TYPES.join('/')}）`);
  if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('config 必须是对象');
  const all = await load();
  const prev = all[n];
  const nextCfg = { ...(prev?.config || {}), ...config };
  // 传空字符串/掩码值时不覆盖旧密钥
  for (const k of SECRET_KEYS) if (nextCfg[k] === '' || /^\S{4}\*{4}\S{4}$/.test(String(nextCfg[k] || ''))) delete nextCfg[k];
  if (prev) for (const k of SECRET_KEYS) if (prev.config?.[k] !== undefined && nextCfg[k] === undefined) nextCfg[k] = prev.config[k];
  all[n] = { type: t, config: nextCfg, enabled: enabled !== false, description: String(description || prev?.description || '').slice(0, 200), createdAt: prev?.createdAt || Date.now(), updatedAt: Date.now() };
  await save(all);
  return sanitizeForView(n, all[n]);
}
export async function removeConnector(name) {
  const all = await load();
  const n = String(name || '');
  if (!all[n]) return { ok: false, message: '连接器不存在' };
  delete all[n];
  await save(all);
  return { ok: true, name: n };
}

async function httpJson(url, body, headers = {}, timeoutMs = 15000) {
  const { resp } = await safeFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), timeoutMs });
  const text = await resp.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* ignore */ }
  return { status: resp.status, ok: resp.ok, data, text: text.slice(0, 1000) };
}

function feishuSign(secret, timestamp) {
  const stringToSign = `${timestamp}\n${secret}`;
  return crypto.createHmac('sha256', stringToSign).update('').digest('base64');
}
function dingSign(secret, timestamp) {
  const stringToSign = `${timestamp}\n${secret}`;
  const sign = crypto.createHmac('sha256', secret).update(stringToSign).digest('base64');
  return encodeURIComponent(sign);
}

/** 极简 SMTP 客户端（支持 plain/tls/STARTTLS 与可选 AUTH LOGIN；不支持附件/HTML 复杂编码） */
async function sendSmtp(cfg, { subject = '', text = '' } = {}) {
  const host = String(cfg.host || '');
  const port = Number(cfg.port) || (cfg.secure ? 465 : 587);
  const from = String(cfg.from || cfg.username || '');
  const to = Array.isArray(cfg.to) ? cfg.to.map(String) : String(cfg.to || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!host || !from || !to.length) throw new Error('smtp 需要 host、from、to');
  return new Promise((resolve, reject) => {
    let socket; let buffer = ''; let finished = false; const lines = []; let waiting = null; let upgraded = false;
    const done = (err, result) => { if (finished) return; finished = true; try { socket?.destroy(); } catch { /* ignore */ } if (err) reject(err); else resolve(result); };
    const connect = (secure) => {
      socket = secure ? tls.connect({ host, port, servername: host, rejectUnauthorized: cfg.tlsVerify !== false }) : net.connect({ host, port });
      socket.setTimeout(20000, () => done(new Error('SMTP 超时')));
      socket.on('error', (e) => done(new Error('SMTP 错误：' + e.message)));
      socket.on('data', (chunk) => {
        buffer += chunk.toString('utf8');
        let idx;
        while ((idx = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, idx).replace(/\r$/, '');
          buffer = buffer.slice(idx + 1);
          lines.push(line);
          if (/^\d{3} /.test(line) || /^\d{3}$/.test(line)) {
            const code = Number(line.slice(0, 3));
            if (waiting) { const w = waiting; waiting = null; w(code, line); }
          }
        }
      });
      socket.on('connect', () => { if (!secure) handshake(); });
      if (secure) socket.on('secureConnect', () => handshake());
    };
    const expect = (codes) => new Promise((res, rej) => {
      const timer = setTimeout(() => rej(new Error('SMTP 等待响应超时')), 15000);
      timer.unref?.();
      waiting = (code, line) => {
        clearTimeout(timer);
        if (!codes.includes(code)) rej(new Error(`SMTP 响应 ${line}`)); else res({ code, line });
      };
    });
    const send = (s) => { try { socket.write(s + '\r\n'); } catch (e) { done(e); } };
    let step = 0;
    async function handshake() {
      try {
        const banner = await expect([220]);
        void banner;
        send('EHLO aegis'); const ehlo = await expect([250]);
        const ehloLines = lines.slice(-8).join('\n');
        const hasAuth = /AUTH\b/i.test(ehloLines);
        if (cfg.starttls && !upgraded) {
          if (/STARTTLS/i.test(ehloLines)) {
            upgraded = true;
            send('STARTTLS'); await expect([220]);
            socket.removeAllListeners('data');
            socket = tls.connect({ socket, servername: host, rejectUnauthorized: cfg.tlsVerify !== false });
            buffer = '';
            socket.on('data', (c) => { buffer += c.toString('utf8'); let i; while ((i = buffer.indexOf('\n')) >= 0) { const l = buffer.slice(0, i).replace(/\r$/, ''); buffer = buffer.slice(i + 1); lines.push(l); if (/^\d{3} /.test(l)) { if (waiting) { const w = waiting; waiting = null; w(Number(l.slice(0, 3)), l); } } } });
            socket.setTimeout(20000, () => done(new Error('SMTP 超时')));
            send('EHLO aegis'); await expect([250]);
          }
        }
        if (cfg.username && cfg.password) {
          if (!hasAuth && !cfg.starttls) throw new Error('SMTP 服务器未声明 AUTH 且未启用 STARTTLS');
          send('AUTH LOGIN'); await expect([334]);
          send(Buffer.from(String(cfg.username)).toString('base64')); await expect([334]);
          send(Buffer.from(String(cfg.password)).toString('base64')); await expect([235]);
        }
        send(`MAIL FROM:<${from}>`); await expect([250]);
        for (const rcpt of to) { send(`RCPT TO:<${rcpt}>`); await expect([250, 251]); }
        send('DATA'); await expect([354]);
        const cleanText = String(text || '').replace(/\r?\n/g, '\r\n');
        const body = `From: ${from}\r\nTo: ${to.join(', ')}\r\nSubject: ${String(subject || 'aegis 通知').replace(/[\r\n]/g, ' ')}\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: 8bit\r\n\r\n${cleanText}\r\n.\r\n`;
        send(body); await expect([250]);
        try { send('QUIT'); } catch { /* ignore */ }
        done(null, { ok: true, status: 250, to, responsePreview: 'queued' });
      } catch (e) { done(e); }
    }
    connect(Boolean(cfg.secure));
  });
}

/** 发送消息到指定连接器 */
export async function sendConnector(name, { text = '', subject = '', payload = null, timeoutMs = 15000 } = {}) {
  const all = await load();
  const c = all[String(name || '')];
  if (!c) throw new Error('连接器不存在：' + name);
  if (c.enabled === false) throw new Error('连接器已停用：' + name);
  const cfg = c.config || {};
  const message = String(text || '');
  if (!message.trim() && c.type !== 'webhook') throw new Error('消息内容不能为空');
  const started = Date.now();
  let result;
  if (c.type === 'webhook') {
    const body = payload && typeof payload === 'object' ? payload : { text: message, subject: subject || undefined, source: 'aegis', at: Date.now() };
    const headers = { ...(cfg.headers && typeof cfg.headers === 'object' ? cfg.headers : {}) };
    if (cfg.secret) {
      const ts = Date.now();
      const raw = JSON.stringify(body);
      const sig = crypto.createHmac('sha256', String(cfg.secret)).update(`${ts}.${raw}`).digest('hex');
      headers['X-WH-Timestamp'] = String(ts);
      headers['X-WH-Signature'] = `sha256=${sig}`;
    }
    if (!cfg.url) throw new Error('webhook 需要 config.url');
    const r = await httpJson(String(cfg.url), body, headers, timeoutMs);
    result = { ok: r.ok, status: r.status, responsePreview: r.text };
  } else if (c.type === 'slack') {
    if (!cfg.webhookUrl) throw new Error('slack 需要 config.webhookUrl');
    const r = await httpJson(String(cfg.webhookUrl), { text: message }, {}, timeoutMs);
    result = { ok: r.ok, status: r.status, responsePreview: r.text };
  } else if (c.type === 'feishu') {
    const url = String(cfg.webhookUrl || '');
    if (!url) throw new Error('feishu 需要 config.webhookUrl');
    const body = { msg_type: 'text', content: { text: subject ? `${subject}\n${message}` : message } };
    if (cfg.secret) { const ts = String(Math.floor(Date.now() / 1000)); body.timestamp = ts; body.sign = feishuSign(String(cfg.secret), ts); }
    const r = await httpJson(url, body, {}, timeoutMs);
    const code = r.data?.code ?? r.data?.StatusCode ?? 0;
    result = { ok: r.ok && (code === 0 || code === undefined), status: r.status, responsePreview: r.text };
  } else if (c.type === 'wecom') {
    const url = String(cfg.webhookUrl || '');
    if (!url) throw new Error('wecom 需要 config.webhookUrl');
    const r = await httpJson(url, { msgtype: 'text', text: { content: subject ? `${subject}\n${message}` : message } }, {}, timeoutMs);
    const code = r.data?.errcode ?? 0;
    result = { ok: r.ok && code === 0, status: r.status, responsePreview: r.text };
  } else if (c.type === 'dingtalk') {
    let url = String(cfg.webhookUrl || '');
    if (!url) throw new Error('dingtalk 需要 config.webhookUrl');
    const body = { msgtype: 'text', text: { content: subject ? `${subject}\n${message}` : message } };
    if (cfg.secret) { const ts = String(Date.now()); body.timestamp = ts; body.sign = dingSign(String(cfg.secret), ts); url += `${url.includes('?') ? '&' : '?'}timestamp=${ts}&sign=${body.sign}`; }
    const r = await httpJson(url, body, {}, timeoutMs);
    const code = r.data?.errcode ?? 0;
    result = { ok: r.ok && code === 0, status: r.status, responsePreview: r.text };
  } else if (c.type === 'telegram') {
    if (!cfg.botToken || !cfg.chatId) throw new Error('telegram 需要 config.botToken 与 chatId');
    const base = String(cfg.apiBase || 'https://api.telegram.org').replace(/\/$/, '');
    const r = await httpJson(`${base}/bot${cfg.botToken}/sendMessage`, { chat_id: cfg.chatId, text: subject ? `${subject}\n${message}` : message, disable_web_page_preview: true }, {}, timeoutMs);
    result = { ok: r.ok && r.data?.ok !== false, status: r.status, responsePreview: r.text };
  } else if (c.type === 'smtp') {
    const r = await sendSmtp(cfg, { subject: subject || 'aegis 通知', text: message });
    result = { ok: true, status: r.status || 250, responsePreview: r.responsePreview || 'queued' };
  } else {
    throw new Error('未知连接器类型：' + c.type);
  }
  result.type = c.type;
  result.durationMs = Date.now() - started;
  result.connector = c.type;
  return result;
}

export function connectorTypes() { return [...TYPES]; }
