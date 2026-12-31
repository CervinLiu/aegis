// 统一审计日志（C31）：覆盖窗口/OCR/浏览器/WS 人工操作；对文本、脚本、密码类字段脱敏（仅存长度 + SHA256 前缀）
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getWorkspaceRoot } from './workspace.js';

const SENSITIVE_KEYS = new Set(['text', 'script', 'value', 'password', 'passwd', 'secret', 'token', 'apiKey', 'content', 'html']);
const MAX_LOG_BYTES = 5 * 1024 * 1024;

function filePath() {
  return path.join(getWorkspaceRoot(), 'logs', 'computer-actions.jsonl');
}

export function redactAuditData(data, depth = 0) {
  if (data == null || depth > 4) return data ?? null;
  if (typeof data === 'string') return data.length > 200 ? `${data.slice(0, 200)}…（len=${data.length}）` : data;
  if (Array.isArray(data)) return data.slice(0, 30).map((x) => redactAuditData(x, depth + 1));
  if (typeof data !== 'object') return data;
  const out = {};
  for (const [k, v] of Object.entries(data)) {
    if (v === undefined) continue;
    if (SENSITIVE_KEYS.has(k) || /(secret|password|token|apikey)/i.test(k)) {
      if (v == null) { out[k] = null; continue; }
      const s = String(v);
      out[k] = {
        redacted: true,
        length: s.length,
        sha256_12: crypto.createHash('sha256').update(s).digest('hex').slice(0, 12),
      };
      continue;
    }
    if (typeof v === 'string' && v.length > 500) {
      out[k] = `${v.slice(0, 500)}…（len=${v.length}）`;
      continue;
    }
    out[k] = redactAuditData(v, depth + 1);
  }
  return out;
}

/** 追加一条审计日志；失败不影响主流程 */
export function auditLog(action, data = {}, { source = 'server' } = {}) {
  try {
    const dir = path.dirname(filePath());
    fs.mkdirSync(dir, { recursive: true });
    // 简单轮转：超过 5MB 重命名为 .1 后重新开始
    try {
      const st = fs.statSync(filePath());
      if (st.size > MAX_LOG_BYTES) fs.renameSync(filePath(), filePath() + '.1');
    } catch { /* 不存在或重命名失败忽略 */ }
    const entry = { ts: new Date().toISOString(), action, source, ...redactAuditData(data) };
    // data.action 不能覆盖审计动作名（如 L4 result 的 action 字段）
    if (data && Object.prototype.hasOwnProperty.call(data, 'action')) entry.action = action;
    fs.appendFileSync(filePath(), JSON.stringify(entry) + '\n', 'utf8');
  } catch {
    /* 日志失败不影响操作 */
  }
  return true;
}

export function auditLogPath() {
  return filePath();
}
