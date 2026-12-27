// 规格驱动任务契约（L-07）：requirements / design / tasks（含依赖），按依赖计算可执行波次
import fsp from 'node:fs/promises';
import path from 'node:path';
import { WORKSPACE_DIR } from '../util.js';

function specRoot(topic) {
  const slug = String(topic || 'task').trim().replace(/[\\/:*?"<>|\s]+/g, '-').slice(0, 60) || 'task';
  return { slug, dir: path.join(WORKSPACE_DIR, 'specs', slug) };
}

function parseTasks(markdown) {
  const tasks = [];
  for (const line of String(markdown || '').split('\n')) {
    const m = line.match(/^\s*-\s*\[( |x|X)\]\s*(T\d+)[:：]?\s*(.*)$/);
    if (!m) continue;
    const done = m[1].toLowerCase() === 'x';
    let text = m[3].trim();
    let depends = [];
    const depMatch = text.match(/（depends:\s*([^）]+)）|\(depends:\s*([^)]+)\)/i);
    if (depMatch) {
      depends = (depMatch[1] || depMatch[2]).split(',').map((x) => x.trim().toUpperCase()).filter(Boolean);
      text = text.replace(depMatch[0], '').trim();
    }
    tasks.push({ id: m[2].toUpperCase(), title: text, done, depends });
  }
  return tasks;
}

function computeWaves(tasks) {
  const remaining = new Map(tasks.map((t) => [t.id, t]));
  const done = new Set(tasks.filter((t) => t.done).map((t) => t.id));
  const waves = [];
  const pending = new Map(tasks.filter((t) => !t.done).map((t) => [t.id, t]));
  let guard = 0;
  while (pending.size && guard < 100) {
    guard += 1;
    const wave = [];
    for (const [id, t] of pending) {
      if (t.depends.every((d) => done.has(d) || !remaining.has(d))) wave.push(id);
    }
    if (!wave.length) {
      // 存在循环/缺失依赖。
      const cyclic = [...pending.keys()];
      return { waves, blocked: cyclic };
    }
    for (const id of wave) {
      done.add(id);
      pending.delete(id);
    }
    waves.push(wave);
  }
  return { waves, blocked: [] };
}

function renderTasks(tasks) {
  return ['# 任务清单', '', ...tasks.map((t) => `- [${t.done ? 'x' : ' '}] ${t.id}: ${t.title}${t.depends.length ? `（depends: ${t.depends.join(', ')}）` : ''}`), ''].join('\n');
}

export async function createSpec({ topic, requirements = '', design = '', tasks = [] } = {}) {
  const title = String(topic || '').trim();
  if (!title) throw new Error('topic 不能为空');
  const { slug, dir } = specRoot(title);
  await fsp.mkdir(dir, { recursive: true });
  const normalizedTasks = (Array.isArray(tasks) ? tasks : []).map((t, i) => {
    if (typeof t === 'string') return { id: `T${i + 1}`, title: t.trim(), done: false, depends: [] };
    const id = String(t.id || `T${i + 1}`).toUpperCase();
    return {
      id,
      title: String(t.title || t.content || '').trim(),
      done: Boolean(t.done),
      depends: (Array.isArray(t.depends) ? t.depends : String(t.depends || '').split(',').filter(Boolean)).map((d) => String(d).trim().toUpperCase()).filter(Boolean),
    };
  });
  const reqMd = `# 需求文档：${title}\n\n${String(requirements || '待补充：目标、用户场景、验收标准。').trim()}\n`;
  const designMd = `# 设计文档：${title}\n\n${String(design || '待补充：架构、模块划分、数据流、风险。').trim()}\n`;
  const tasksMd = renderTasks(normalizedTasks);
  await fsp.writeFile(path.join(dir, 'requirements.md'), reqMd, 'utf8');
  await fsp.writeFile(path.join(dir, 'design.md'), designMd, 'utf8');
  await fsp.writeFile(path.join(dir, 'tasks.md'), tasksMd, 'utf8');
  const waves = computeWaves(normalizedTasks);
  return { ok: true, slug, dir: 'workspace/specs/' + slug, files: ['requirements.md', 'design.md', 'tasks.md'], tasks: normalizedTasks, waves };
}

export async function readSpecTasks({ topic } = {}) {
  const { slug, dir } = specRoot(topic);
  const text = await fsp.readFile(path.join(dir, 'tasks.md'), 'utf8');
  const tasks = parseTasks(text);
  const waves = computeWaves(tasks);
  return { ok: true, slug, dir: 'workspace/specs/' + slug, tasks, waves };
}

export async function updateSpecTask({ topic, id, done = true } = {}) {
  const { slug, dir } = specRoot(topic);
  const file = path.join(dir, 'tasks.md');
  const text = await fsp.readFile(file, 'utf8');
  const tasks = parseTasks(text);
  const target = tasks.find((t) => t.id === String(id || '').toUpperCase());
  if (!target) throw new Error(`找不到任务 ${id}`);
  target.done = Boolean(done);
  await fsp.writeFile(file, renderTasks(tasks), 'utf8');
  return { ok: true, slug, task: target, waves: computeWaves(tasks) };
}

export async function listSpecs() {
  const dir = path.join(WORKSPACE_DIR, 'specs');
  let entries = [];
  try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return []; }
  return entries.filter((e) => e.isDirectory()).map((e) => ({ topic: e.name, dir: 'workspace/specs/' + e.name }));
}
