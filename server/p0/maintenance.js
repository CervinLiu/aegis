// 维护模式：备份恢复期间阻止新的 API 写请求；GET 仍可（health/status）；文件跨进程可见
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from '../util.js';
import { withFileLockSync } from './file-lock.js';
const file = () => path.join(DATA_DIR, 'maintenance.json');
export function isMaintenance() { try { const j = JSON.parse(fs.readFileSync(file(), 'utf8')); return j && j.on === true; } catch { return false; } }
export function setMaintenance(reason = '', actor = 'system') { fs.mkdirSync(DATA_DIR, { recursive: true }); withFileLockSync(file() + '.lock', () => fs.writeFileSync(file(), JSON.stringify({ on: true, reason: String(reason || '').slice(0, 200), actor, since: Date.now() }, null, 2), 'utf8')); return { ok: true, on: true }; }
export function clearMaintenance() { try { withFileLockSync(file() + '.lock', () => fs.writeFileSync(file(), JSON.stringify({ on: false, clearedAt: Date.now() }, null, 2), 'utf8')); } catch { /* ignore */ } return { ok: true, on: false }; }
