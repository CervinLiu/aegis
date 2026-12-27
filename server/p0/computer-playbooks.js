// Computer Use 简易自动化（playbook）：可保存/定时运行的步骤序列（点击/输入/按键/窗口等待/截图/OCR 断言/变量/条件）
import fs from 'node:fs/promises';
import path from 'node:path';
import { getWorkspaceRoot } from './workspace.js';

const ACTIONS = ['click', 'double_click', 'right_click', 'drag', 'scroll', 'type', 'key', 'wait', 'wait_window', 'focus', 'focus_window', 'screenshot', 'ocr', 'ocr_assert', 'wait_ocr', 'set', 'assert', 'log'];
function dir() { return path.join(getWorkspaceRoot(), 'playbooks'); }
function safeName(name) { const n = String(name || '').trim(); if (!/^[A-Za-z0-9_\u4e00-\u9fa5.-]{1,64}$/.test(n)) throw new Error('playbook 名称只能包含字母/数字/中文/下划线/点/短横线（1-64）'); return n; }
function fileFor(name) { return path.join(dir(), `${safeName(name)}.json`); }

export async function savePlaybook({ name, steps, description = '', vars = {} } = {}) {
  const n = safeName(name);
  if (!Array.isArray(steps) || !steps.length) throw new Error('steps 不能为空');
  if (steps.length > 200) throw new Error('steps 过多（最多 200）');
  for (let i = 0; i < steps.length; i += 1) {
    const s = steps[i];
    if (!s || typeof s !== 'object') throw new Error(`第 ${i + 1} 步格式错误`);
    checkStep(s, i);
  }
  await fs.mkdir(dir(), { recursive: true });
  const rec = { name: n, description: String(description || '').slice(0, 500), vars: vars && typeof vars === 'object' ? vars : {}, steps, updatedAt: Date.now(), createdAt: Date.now() };
  await fs.writeFile(fileFor(n), JSON.stringify(rec, null, 2), 'utf8');
  return { ok: true, name: n, steps: steps.length, path: `workspace/playbooks/${n}.json` };
}
export async function listPlaybooks() {
  let names = [];
  try { names = (await fs.readdir(dir())).filter((f) => f.endsWith('.json')).sort(); } catch { return []; }
  const out = [];
  for (const f of names) {
    try { const rec = JSON.parse(await fs.readFile(path.join(dir(), f), 'utf8')); out.push({ name: rec.name || f.replace(/\.json$/, ''), description: rec.description || '', steps: (rec.steps || []).length, updatedAt: rec.updatedAt || 0 }); } catch { /* ignore */ }
  }
  return out;
}
export async function loadPlaybook(name) {
  const n = safeName(name);
  try { return JSON.parse(await fs.readFile(fileFor(n), 'utf8')); } catch { throw new Error('playbook 不存在：' + n); }
}
export async function deletePlaybook(name) {
  const n = safeName(name);
  try { await fs.unlink(fileFor(n)); return { ok: true, name: n }; } catch { throw new Error('playbook 不存在：' + n); }
}

function subst(v, vars) {
  if (typeof v === 'string') return v.replace(/\$\{([\w.-]+)\}/g, (_, k) => (vars && Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : `\${${k}}`));
  if (Array.isArray(v)) return v.map((x) => subst(x, vars));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, subst(x, vars)]));
  return v;
}
function checkStep(s, i) {
  const act = String(s.action || s.type || '');
  if (!ACTIONS.includes(act)) throw new Error(`第 ${i + 1} 步未知动作：${act}`);
  if (['click', 'double_click', 'right_click'].includes(act) && (s.x === undefined || s.y === undefined)) throw new Error(`第 ${i + 1} 步 ${act} 需要 x/y`);
  if (act === 'drag' && (s.x === undefined || s.y === undefined || s.x2 === undefined || s.y2 === undefined)) throw new Error(`第 ${i + 1} 步 drag 需要 x/y/x2/y2`);
  if (act === 'scroll' && (s.x === undefined || s.y === undefined || s.delta === undefined)) throw new Error(`第 ${i + 1} 步 scroll 需要 x/y/delta`);
  if (act === 'type' && typeof s.text !== 'string') throw new Error(`第 ${i + 1} 步 type 需要 text`);
  if (act === 'key' && !s.key) throw new Error(`第 ${i + 1} 步 key 需要 key`);
  if (act === 'wait_window' && !s.keyword) throw new Error(`第 ${i + 1} 步 wait_window 需要 keyword`);
  if (['ocr', 'ocr_assert', 'wait_ocr'].includes(act) && s.hwnd === undefined) throw new Error(`第 ${i + 1} 步 ${act} 需要 hwnd`);
  if (act === 'wait_ocr' && !s.contains) throw new Error(`第 ${i + 1} 步 wait_ocr 需要 contains`);
  if (act === 'focus' && s.hwnd === undefined) throw new Error(`第 ${i + 1} 步 focus 需要 hwnd`);
  if (act === 'set' && !s.key) throw new Error(`第 ${i + 1} 步 set 需要 key`);
  if (act === 'assert' && s.contains === undefined && s.equals === undefined) throw new Error(`第 ${i + 1} 步 assert 需要 contains 或 equals`);
  return act;
}

/** 运行 playbook；dryRun 只校验与生成计划，不执行任何系统操作 */
export async function runPlaybook({ name = '', steps = null, vars = {}, dryRun = false, timeoutMs = 120000, context = {} } = {}) {
  let rec;
  if (name) rec = await loadPlaybook(name);
  else if (Array.isArray(steps) && steps.length) rec = { name: '(inline)', description: '', vars: {}, steps };
  else throw new Error('需要 name 或 steps');
  const allVars = { ...(rec.vars || {}), ...(vars && typeof vars === 'object' ? vars : {}) };
  const plan = [];
  for (let i = 0; i < rec.steps.length; i += 1) {
    const raw = rec.steps[i];
    const act = checkStep(raw, i);
    const resolved = subst(raw, allVars);
    plan.push({ index: i + 1, action: act, desc: act });
  }
  if (dryRun) return { ok: true, result: `playbook「${rec.name || '(inline)'}」校验通过：${plan.length} 步（dryRun 未执行任何操作）\n${plan.map((p) => `${p.index}. ${p.action}`).join('\n')}`, data: { name: rec.name || '(inline)', plan, vars: allVars, dryRun: true } };
  const { executeTool } = await import('../tools/index.js');
  const started = Date.now();
  const logs = [];
  const values = { ...allVars };
  let failed = false;
  for (let i = 0; i < rec.steps.length; i += 1) {
    if (Date.now() - started > timeoutMs) { failed = true; logs.push(`第 ${i + 1} 步前超时（${timeoutMs}ms）`); break; }
    const raw = rec.steps[i];
    const s = subst(raw, values);
    const act = checkStep(s, i);
    const stepLog = { index: i + 1, action: act, ok: true, output: '' };
    try {
      if (act === 'click' || act === 'double_click' || act === 'right_click') {
        const tool = act === 'click' ? 'computer_click_at' : act === 'double_click' ? 'computer_double_click' : 'computer_right_click';
        const r = await executeTool(tool, { x: Number(s.x), y: Number(s.y) }, context);
        if (!r.ok) throw new Error(r.result);
        stepLog.output = r.result;
      } else if (act === 'drag') {
        const r = await executeTool('computer_drag', { x: Number(s.x), y: Number(s.y), x2: Number(s.x2), y2: Number(s.y2), durationMs: s.durationMs }, context);
        if (!r.ok) throw new Error(r.result);
        stepLog.output = r.result;
      } else if (act === 'scroll') {
        const r = await executeTool('computer_scroll', { x: Number(s.x), y: Number(s.y), delta: Number(s.delta) }, context);
        if (!r.ok) throw new Error(r.result);
        stepLog.output = r.result;
      } else if (act === 'type') {
        const r = await executeTool('computer_type', { text: String(s.text) }, context);
        if (!r.ok) throw new Error(r.result);
        stepLog.output = r.result;
      } else if (act === 'key') {
        const r = await executeTool('computer_key', { key: String(s.key) }, context);
        if (!r.ok) throw new Error(r.result);
        stepLog.output = r.result;
      } else if (act === 'wait') {
        const ms = Math.max(0, Math.min(600000, Number(s.ms) || 0));
        await new Promise((r) => setTimeout(r, ms));
        stepLog.output = `等待 ${ms}ms`;
      } else if (act === 'wait_window') {
        const r = await executeTool('computer_wait_window', { keyword: String(s.keyword), timeout: Number(s.timeout) || 60000 }, context);
        if (!r.ok) throw new Error(r.result);
        if (s.saveHwnd && r.window?.hwnd !== undefined) values[String(s.saveHwnd)] = r.window.hwnd;
        stepLog.output = r.result;
      } else if (act === 'focus') {
        const hwnd = Number(values[String(s.hwnd)] ?? s.hwnd);
        if (!Number.isFinite(hwnd)) throw new Error('focus 的 hwnd 无效');
        const r = await executeTool('window_focus', { hwnd }, context);
        if (!r.ok) throw new Error(r.result);
        stepLog.output = r.result;
      } else if (act === 'focus_window') {
        const r = await executeTool('window_find', { keyword: String(s.keyword || '') }, context);
        if (!r.ok) throw new Error(r.result);
        const win = Array.isArray(r.windows) ? r.windows[0] : null;
        if (!win) throw new Error('未找到窗口：' + (s.keyword || ''));
        const f = await executeTool('window_focus', { hwnd: win.hwnd }, context);
        if (!f.ok) throw new Error(f.result);
        if (s.saveHwnd) values[String(s.saveHwnd)] = win.hwnd;
        stepLog.output = f.result;
      } else if (act === 'screenshot') {
        const r = await executeTool('computer_screenshot', {}, context);
        if (!r.ok) throw new Error(r.result);
        stepLog.output = r.result;
      } else if (act === 'ocr') {
        const r = await executeTool('screen_ocr', { hwnd: Number(values[String(s.hwnd)] ?? s.hwnd) }, context);
        if (!r.ok) throw new Error(r.result);
        stepLog.output = r.result.slice(0, 2000);
        if (s.saveText) values[String(s.saveText)] = r.result;
      } else if (act === 'ocr_assert') {
        const r = await executeTool('screen_ocr', { hwnd: Number(values[String(s.hwnd)] ?? s.hwnd) }, context);
        if (!r.ok) throw new Error(r.result);
        stepLog.output = r.result.slice(0, 2000);
        if (s.contains !== undefined && !r.result.includes(String(s.contains))) throw new Error(`OCR 未找到文本：${s.contains}`);
      } else if (act === 'wait_ocr') {
        const deadline = Date.now() + Math.max(100, Math.min(600000, Number(s.timeoutMs) || 30000));
        let found = false; let last = '';
        while (Date.now() < deadline) {
          const r = await executeTool('screen_ocr', { hwnd: Number(values[String(s.hwnd)] ?? s.hwnd) }, context);
          if (r.ok) { last = r.result; if (r.result.includes(String(s.contains))) { found = true; break; } }
          await new Promise((r2) => setTimeout(r2, Math.max(100, Math.min(5000, Number(s.intervalMs) || 500))));
        }
        if (!found) throw new Error(`等待 OCR 文本超时：${s.contains}`);
        stepLog.output = 'OCR 文本已出现：' + s.contains;
      } else if (act === 'set') {
        values[String(s.key)] = s.value;
        stepLog.output = `${s.key}=${String(s.value).slice(0, 200)}`;
      } else if (act === 'assert') {
        const actual = String(values[String(s.key)] ?? s.value ?? '');
        if (s.contains !== undefined && !actual.includes(String(s.contains))) throw new Error(`断言失败：${s.key} 不含 ${s.contains}（实际：${actual.slice(0, 120)}）`);
        if (s.equals !== undefined && actual !== String(s.equals)) throw new Error(`断言失败：${s.key} != ${s.equals}（实际：${actual.slice(0, 120)}）`);
        stepLog.output = '断言通过';
      } else if (act === 'log') {
        stepLog.output = String(s.message || '');
      }
    } catch (err) {
      stepLog.ok = false;
      stepLog.output = String(err?.message || err).slice(0, 1000);
      failed = true;
    }
    logs.push(stepLog);
    if (failed && s.continueOnError !== true && s.stopOnError !== false) break;
  }
  const okCount = logs.filter((l) => l.ok).length;
  const summary = `playbook「${rec.name || '(inline)'}」${failed ? '失败' : '完成'}：${okCount}/${logs.length} 步成功，耗时 ${Date.now() - started}ms\n${logs.map((l) => `${l.index}. [${l.ok ? 'ok' : 'fail'}] ${l.action}：${String(l.output).slice(0, 160)}`).join('\n')}`;
  return { ok: !failed, result: summary, data: { name: rec.name || '(inline)', logs, vars: values, durationMs: Date.now() - started, failedStep: logs.find((l) => !l.ok)?.index || 0 } };
}
