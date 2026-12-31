// 独立 verifier（P0）：对任务声明的前置/后置断言逐条取证，输出 passed / failed / needs_review；
// 模型的“完成”声明不能替代断言与证据。
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR, resolveDataPath, toRelPath, runWithProjectRoot } from '../util.js';
import { runProcess } from './process.js';

export const VERIFIER_TYPES = [
  'file_exists', 'file_not_exists', 'file_contains', 'file_hash', 'file_size',
  'docx_openable', 'xlsx_openable', 'pptx_openable', 'pdf_openable', 'image_probe', 'media_probe',
  'git_diff_nonempty', 'manual',
];

function truncate(s, max = 2000) {
  const t = String(s ?? '');
  return t.length > max ? t.slice(0, max) + `…（共 ${t.length} 字符）` : t;
}

function sha256File(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function normCheck(raw, index) {
  if (!raw || typeof raw !== 'object') return { index, type: 'manual', label: `第 ${index + 1} 条`, status: 'needs_review', detail: '断言格式无效（应为对象）', evidence: { raw } };
  const type = String(raw.type || '').trim().toLowerCase();
  return { index, raw, type };
}

async function resolveCheckPath(p) {
  const rel = String(p || '').trim();
  if (!rel) throw new Error('缺少 path');
  return resolveDataPath(rel, { mustExist: false });
}

async function verifyFile(check) {
  const abs = await resolveCheckPath(check.path);
  const rel = toRelPath(abs);
  const exists = fs.existsSync(abs);
  const base = { path: rel };
  if (check.type === 'file_exists') {
    if (!exists) return { status: 'failed', detail: `文件不存在：${rel}`, evidence: { path: rel, exists: false } };
    const st = await fsp.stat(abs);
    return { status: 'passed', detail: `文件存在：${rel}（${st.size} 字节）`, evidence: { path: rel, exists: true, size: st.size, mtime: st.mtimeMs } };
  }
  if (check.type === 'file_not_exists') {
    if (exists) return { status: 'failed', detail: `文件仍存在：${rel}`, evidence: { path: rel, exists: true } };
    return { status: 'passed', detail: `文件已不存在：${rel}`, evidence: { path: rel, exists: false } };
  }
  if (!exists) return { status: 'failed', detail: `文件不存在：${rel}`, evidence: { path: rel, exists: false } };
  if (check.type === 'file_size') {
    const st = await fsp.stat(abs);
    const min = check.min !== undefined ? Number(check.min) : check.minBytes !== undefined ? Number(check.minBytes) : null;
    const max = check.max !== undefined ? Number(check.max) : check.maxBytes !== undefined ? Number(check.maxBytes) : null;
    const okMin = min === null || !Number.isFinite(min) || st.size >= min;
    const okMax = max === null || !Number.isFinite(max) || st.size <= max;
    return { status: okMin && okMax ? 'passed' : 'failed', detail: `大小 ${st.size} 字节${min !== null ? `（要求 ≥${min}）` : ''}${max !== null ? `（要求 ≤${max}）` : ''}`, evidence: { ...base, size: st.size, min, max } };
  }
  if (check.type === 'file_hash' || check.hash !== undefined || check.sha256 !== undefined) {
    const expected = String(check.sha256 || check.hash || '').trim().toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(expected)) return { status: 'failed', detail: '缺少合法的 sha256（64 位十六进制）', evidence: { ...base } };
    const buf = await fsp.readFile(abs);
    const actual = sha256File(buf);
    return { status: actual === expected ? 'passed' : 'failed', detail: actual === expected ? `哈希匹配：${actual.slice(0, 16)}…` : `哈希不匹配：期望 ${expected.slice(0, 16)}…，实际 ${actual.slice(0, 16)}…`, evidence: { ...base, expected, actual, size: buf.length } };
  }
  if (check.type === 'file_contains') {
    const needle = String(check.text ?? check.contains ?? '');
    if (!needle) return { status: 'failed', detail: 'file_contains 缺少 text', evidence: { ...base } };
    const buf = await fsp.readFile(abs);
    const text = buf.toString('utf8');
    const found = text.includes(needle);
    const idx = found ? text.indexOf(needle) : -1;
    return { status: found ? 'passed' : 'failed', detail: found ? `包含文本“${truncate(needle, 60)}”` : `未找到文本“${truncate(needle, 60)}”`, evidence: { ...base, found, snippet: idx >= 0 ? text.slice(Math.max(0, idx - 40), idx + needle.length + 80) : text.slice(0, 200) } };
  }
  if (check.type === 'file_not_exists') return { status: 'failed', detail: '文件存在', evidence: base };
  return null;
}

async function verifyOffice(check) {
  const abs = check._abs || (await resolveCheckPath(check.path));
  const rel = toRelPath(abs);
  const exists = fs.existsSync(abs);
  if (!exists) return { status: 'failed', detail: `文件不存在：${rel}`, evidence: { path: rel, exists: false } };
  const stat = await fsp.stat(abs);
  const evidence = { path: rel, size: stat.size };
  try {
    if (check.type === 'docx_openable') {
      const JSZip = (await import('jszip')).default;
      const zip = await JSZip.loadAsync(await fsp.readFile(abs));
      const doc = zip.file('word/document.xml');
      if (!doc) return { status: 'failed', detail: '不是有效 docx：缺少 word/document.xml', evidence };
      const xml = await doc.async('string');
      if (!/<w:document[\s>]/.test(xml)) return { status: 'failed', detail: 'docx document.xml 无效', evidence };
      const media = Object.keys(zip.files).filter((f) => f.startsWith('word/media/')).length;
      return { status: 'passed', detail: `docx 可打开（${media} 个媒体文件）`, evidence: { ...evidence, media } };
    }
    if (check.type === 'pptx_openable') {
      const JSZip = (await import('jszip')).default;
      const zip = await JSZip.loadAsync(await fsp.readFile(abs));
      if (!zip.file('ppt/presentation.xml')) return { status: 'failed', detail: '不是有效 pptx：缺少 ppt/presentation.xml', evidence };
      const slides = Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f)).length;
      return { status: 'passed', detail: `pptx 可打开（${slides} 页）`, evidence: { ...evidence, slides } };
    }
    if (check.type === 'xlsx_openable') {
      const ExcelJS = (await import('exceljs')).default;
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.readFile(abs);
      const sheets = wb.worksheets.map((w) => w.name);
      const rows = wb.worksheets.map((w) => w.rowCount || 0);
      return { status: sheets.length ? 'passed' : 'failed', detail: sheets.length ? `xlsx 可打开（${sheets.length} 个工作表：${sheets.join('、')}）` : 'xlsx 没有工作表', evidence: { ...evidence, sheets, rowCounts: rows } };
    }
    if (check.type === 'pdf_openable') {
      const { PDFDocument } = await import('pdf-lib');
      const doc = await PDFDocument.load(await fsp.readFile(abs), { ignoreEncryption: true });
      const pages = doc.getPageCount();
      return { status: pages > 0 ? 'passed' : 'failed', detail: pages > 0 ? `PDF 可打开（${pages} 页）` : 'PDF 没有页面', evidence: { ...evidence, pages } };
    }
    if (check.type === 'image_probe') {
      const sharp = (await import('sharp')).default;
      const meta = await sharp(abs).metadata();
      const okW = check.minWidth === undefined || (meta.width || 0) >= Number(check.minWidth);
      const okH = check.minHeight === undefined || (meta.height || 0) >= Number(check.minHeight);
      return { status: okW && okH ? 'passed' : 'failed', detail: `${meta.format} ${meta.width}x${meta.height}`, evidence: { ...evidence, format: meta.format, width: meta.width, height: meta.height } };
    }
    if (check.type === 'media_probe') {
      const media = await import('./media.js');
      const info = await media.probeMedia(abs);
      const okMin = check.minDuration === undefined || (info.duration || 0) >= Number(check.minDuration);
      return { status: okMin ? 'passed' : 'failed', detail: `媒体：${info.format || '?'} 时长 ${Number(info.duration || 0).toFixed(2)}s${info.video ? ` ${info.video.width}x${info.video.height}` : ''}`, evidence: { ...evidence, duration: info.duration, format: info.format, video: info.video, audio: info.audio } };
    }
  } catch (err) {
    return { status: 'failed', detail: `无法打开：${String(err?.message || err).slice(0, 200)}`, evidence };
  }
  return null;
}

async function verifyCommand(check) {
  const command = String(check.command || '').trim();
  if (!command) return { status: 'failed', detail: 'command 断言缺少 command', evidence: {} };
  const timeoutMs = Math.max(1000, Math.min(600000, Number(check.timeoutMs) || 60000));
  let cwd = path.join(DATA_DIR, 'workspace');
  if (check.cwd) {
    try { cwd = resolveDataPath(String(check.cwd), { mustExist: true, allowedRoots: ['workspace', 'uploads', 'cache', 'screenshots'] }); } catch (err) { return { status: 'failed', detail: `cwd 非法：${err.message}`, evidence: { cwd: String(check.cwd) } }; }
  }
  await fsp.mkdir(cwd, { recursive: true }).catch(() => {});
  const r = process.platform === 'win32'
    ? await runProcess('cmd.exe', ['/d', '/s', '/c', command], { cwd, timeoutMs, maxStdout: 64 * 1024, maxStderr: 32 * 1024 })
    : await runProcess('/bin/sh', ['-c', command], { cwd, timeoutMs, maxStdout: 64 * 1024, maxStderr: 32 * 1024 });
  const expectedCode = check.expectExitCode !== undefined ? Number(check.expectExitCode) : 0;
  const output = `${r.stdout}${r.stderr ? '\n[stderr]\n' + r.stderr : ''}`;
  const codeOk = !r.timedOut && r.code === expectedCode;
  const outOk = !check.expectOutput || output.includes(String(check.expectOutput));
  const passed = codeOk && outOk;
  return {
    status: passed ? 'passed' : 'failed',
    detail: r.timedOut ? `命令超时（${timeoutMs}ms）` : `退出码 ${r.code}${check.expectOutput ? `；${outOk ? '包含' : '未包含'}期望输出` : ''}`,
    evidence: { command: truncate(command, 300), cwd: toRelPath(cwd), exitCode: r.code, expectedExitCode: expectedCode, timedOut: r.timedOut, timedOutFlag: r.timedOut, output: truncate(output, 2000) },
  };
}

async function verifyGitDiff(check) {
  try {
    const { runGit, hasRepo } = await import('./git.js');
    if (!(await hasRepo())) return { status: 'failed', detail: 'workspace/code 不是 Git 仓库', evidence: {} };
    const r = await runGit(['diff', '--stat']);
    const diff = String(r.stdout || '');
    if (!diff.trim()) return { status: 'failed', detail: '没有未提交改动', evidence: { diff: '' } };
    const ok = !check.expectText || diff.includes(String(check.expectText));
    return { status: ok ? 'passed' : 'failed', detail: ok ? `存在代码改动（${diff.split('\n').length} 行摘要）` : `diff 未包含期望文本`, evidence: { stat: truncate(diff, 1500) } };
  } catch (err) {
    return { status: 'failed', detail: String(err?.message || err).slice(0, 200), evidence: {} };
  }
}

/** 执行单条断言 */
export async function verifyCheck(rawCheck, index = 0, ctx = {}) {
  const base = normCheck(rawCheck, index);
  if (base.status) return { index, ...base };
  const check = { ...base.raw, type: base.type };
  const startedAt = Date.now();
  let result;
  try {
    if (check.type === 'manual' || check.type === 'human_review') {
      result = { status: 'needs_review', detail: String(check.label || check.description || '需要人工检查'), evidence: {} };
    } else if (check.type === 'command') {
      result = { status: 'failed', detail: 'command 验证器已在 v0.9.21 安全修复中关闭；请改用文件/文档断言或独立的受控执行目标', evidence: { disabled: true } };
    } else if (check.type === 'git_diff_nonempty') {
      result = await verifyGitDiff(check);
    } else if (['file_exists', 'file_not_exists', 'file_contains', 'file_hash', 'file_size'].includes(check.type)) {
      result = await verifyFile(check);
    } else if (['docx_openable', 'xlsx_openable', 'pptx_openable', 'pdf_openable', 'image_probe', 'media_probe'].includes(check.type)) {
      result = await verifyOffice(check);
    }
    if (!result) result = { status: 'needs_review', detail: `未知断言类型：${check.type}`, evidence: {} };
  } catch (err) {
    result = { status: 'failed', detail: String(err?.message || err).slice(0, 300), evidence: {} };
  }
  return {
    index,
    type: check.type,
    path: check.path || undefined,
    label: check.label || check.description || undefined,
    status: result.status,
    detail: result.detail,
    evidence: result.evidence || {},
    durationMs: Date.now() - startedAt,
  };
}

export function normalizeChecks(checks) {
  if (!Array.isArray(checks)) throw new Error('checks 必须是数组');
  if (checks.length > 30) throw new Error('断言数量过多（最多 30 条）');
  return checks.map((c, i) => {
    if (!c || typeof c !== 'object') throw new Error(`第 ${i + 1} 条断言必须是对象`);
    const type = String(c.type || '').trim().toLowerCase();
    if (!type) throw new Error(`第 ${i + 1} 条断言缺少 type`);
    return { ...c, type };
  });
}

/**
 * 运行独立验证
 * @param {Array} checks
 * @param {{conversationId?: string, cwd?: string, source?: string}} ctx
 */
export async function runVerifier(checks, ctx = {}) {
  const startedAt = Date.now();
  const list = Array.isArray(checks) ? checks.slice(0, 30) : [];
  let projectRoot = String(ctx.projectRoot || '');
  if (!projectRoot && ctx.conversationId) {
    try { const store = await import('../store.js'); const conv = await store.getConversation(ctx.conversationId); projectRoot = String(conv.projectRoot || `sessions/${conv.id}`); } catch { /* ignore */ }
  }
  const results = [];
  for (let i = 0; i < list.length; i += 1) {
    const run = () => verifyCheck(list[i], i, ctx);
    results.push(await (projectRoot ? runWithProjectRoot(projectRoot, run) : run()));
  }
  let status = 'passed';
  if (!results.length) status = 'needs_review';
  else if (results.some((r) => r.status === 'failed')) status = 'failed';
  else if (results.some((r) => r.status === 'needs_review')) status = 'needs_review';
  return {
    status,
    passed: results.filter((r) => r.status === 'passed').length,
    failed: results.filter((r) => r.status === 'failed').length,
    needsReview: results.filter((r) => r.status === 'needs_review').length,
    total: results.length,
    checks: results,
    startedAt,
    durationMs: Date.now() - startedAt,
    note: results.length ? '' : '未声明任何后置断言，无法独立确认完成',
  };
}

/** 把 Goal.criteria 字符串转成 verifier checks：支持 file_exists:/file_contains:/file_hash:/file_size:/docx_openable:/xlsx_openable:/pdf_openable:/image_probe:，其余转 manual */
export function criteriaToChecks(criteria = []) {
  const out = [];
  for (const raw of (Array.isArray(criteria) ? criteria : []).slice(0, 30)) {
    const text = String(raw || '').trim();
    if (!text) continue;
    const m = /^(file_exists|file_contains|file_hash|file_size|docx_openable|xlsx_openable|pdf_openable|image_probe):(.+)$/.exec(text);
    if (!m) { out.push({ type: 'manual', label: text.slice(0, 200) }); continue; }
    const type = m[1]; const rest = m[2].trim();
    if (type === 'file_contains') { const i = rest.indexOf('|'); if (i > 0) out.push({ type, path: rest.slice(0, i).trim(), text: rest.slice(i + 1).trim() }); else out.push({ type: 'manual', label: text }); }
    else if (type === 'file_hash') { const i = rest.indexOf('|'); if (i > 0) out.push({ type, path: rest.slice(0, i).trim(), sha256: rest.slice(i + 1).trim() }); else out.push({ type: 'manual', label: text }); }
    else if (type === 'file_size') { const parts = rest.split('|'); if (parts.length >= 2) out.push({ type, path: parts[0].trim(), min: Number(parts[1]) || 0, max: Number(parts[2]) || undefined }); else out.push({ type: 'manual', label: text }); }
    else if (type === 'image_probe') { const parts = rest.split('|'); out.push({ type, path: parts[0].trim(), minWidth: Number(parts[1]) || 0, minHeight: Number(parts[2]) || 0 }); }
    else out.push({ type, path: rest });
  }
  return out;
}
