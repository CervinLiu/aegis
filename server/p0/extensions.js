// 本地扩展：Skills（按需加载的本地技能文档）、斜杠命令（自定义提示模板）、Hooks（本地脚本钩子）
import fsp from 'node:fs/promises';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { getWorkspaceRoot } from './workspace.js';
import { ROOT } from '../util.js';
import { getTrustStatus } from './trust.js';

const MAX_SKILL_CHARS = 20000;
const MAX_HOOK_OUTPUT = 4000;

function skillsDir() {
  return path.join(getWorkspaceRoot(), 'skills');
}
function builtinSkillsDir() {
  return path.join(ROOT, 'skills');
}
function commandsDir() {
  return path.join(getWorkspaceRoot(), 'commands');
}
function hooksFile() {
  return path.join(getWorkspaceRoot(), 'config', 'hooks.json');
}

function parseFrontmatter(text) {
  const raw = String(text || '');
  const m = raw.match(/^---\s*\n([\s\S]*?)\n---\s*\n?/);
  if (!m) return { meta: {}, body: raw.trim() };
  const meta = {};
  for (const line of m[1].split('\n')) {
    const idx = line.indexOf(':');
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim();
    let value = line.slice(idx + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    meta[key] = value;
  }
  return { meta, body: raw.slice(m[0].length).trim() };
}

export async function listSkills() {
  const out = [];
  const seen = new Set();
  const scan = async (root) => {
    let dirs = [];
    try { dirs = await fsp.readdir(root, { withFileTypes: true }); } catch { return; }
    for (const d of dirs) {
      if (!d.isDirectory()) continue;
      try {
        const text = await fsp.readFile(path.join(root, d.name, 'SKILL.md'), 'utf8');
        const { meta, body } = parseFrontmatter(text);
        const name = String(meta.name || d.name);
        if (seen.has(name)) continue;
        seen.add(name);
        out.push({
          name,
          description: String(meta.description || body.split('\n').find((l) => l.trim()) || '').slice(0, 200),
          dir: path.join(root, d.name),
          builtin: root === builtinSkillsDir(),
        });
      } catch {
        /* 忽略非法技能目录 */
      }
    }
  };
  // 内置技能包始终可用（随应用发布、受信任）；工作区技能需要工作区信任，且可覆盖同名内置
  await scan(builtinSkillsDir());
  let trusted = false;
  try { trusted = Boolean((await getTrustStatus()).trusted); } catch { trusted = false; }
  if (trusted) await scan(skillsDir());
  return out;
}

export async function getSkill(name) {
  const clean = String(name || '').trim();
  if (!/^[a-zA-Z0-9_\-\u4e00-\u9fa5]{1,60}$/.test(clean)) return null;
  const skills = await listSkills();
  const found = skills.find((s) => s.name === clean || path.basename(s.dir) === clean);
  if (!found) return null;
  try {
    const text = await fsp.readFile(path.join(found.dir, 'SKILL.md'), 'utf8');
    const { body } = parseFrontmatter(text);
    return { name: found.name, description: found.description, content: body.slice(0, MAX_SKILL_CHARS) };
  } catch {
    return null;
  }
}

export async function listCommands() {
  try { if (!(await getTrustStatus()).trusted) return []; } catch { /* ignore */ }
  const root = commandsDir();
  let files = [];
  try {
    files = await fsp.readdir(root);
  } catch {
    return [];
  }
  const out = [];
  for (const file of files) {
    if (!/\.md$/i.test(file)) continue;
    const name = file.replace(/\.md$/i, '');
    try {
      const text = await fsp.readFile(path.join(root, file), 'utf8');
      const { meta, body } = parseFrontmatter(text);
      out.push({ name: meta.name || name, description: String(meta.description || body.split('\n').find((l) => l.trim()) || '').slice(0, 160) });
    } catch {
      /* ignore */
    }
  }
  return out;
}

/** 解析用户输入的 /command args（不存在则返回 null） */
export async function resolveCommand(input) {
  try { if (!(await getTrustStatus()).trusted) return null; } catch { /* ignore */ }
  const text = String(input || '').trim();
  const m = text.match(/^\/([a-zA-Z0-9_\-\u4e00-\u9fa5]+)(?:\s+([\s\S]*))?$/);
  if (!m) return null;
  const name = m[1];
  const args = String(m[2] || '').trim();
  const file = path.join(commandsDir(), `${name}.md`);
  let raw = '';
  try {
    raw = await fsp.readFile(file, 'utf8');
  } catch {
    return null;
  }
  const { body } = parseFrontmatter(raw);
  const content = body.replace(/\$ARGUMENTS/g, args).replace(/\$1/g, args.split(/\s+/)[0] || '');
  return { name, args, content: content.trim() };
}

export async function readHooksConfig() {
  try {
    if (!(await getTrustStatus()).trusted) return {};
    const raw = JSON.parse(await fsp.readFile(hooksFile(), 'utf8'));
    const hooks = raw && typeof raw === 'object' ? (raw.hooks || raw) : {};
    return hooks && typeof hooks === 'object' ? hooks : {};
  } catch {
    return {};
  }
}

function runOneHook(hook, payload, defaultTimeout = 5000) {
  return new Promise((resolve) => {
    let command = '';
    let args = [];
    let timeoutMs = defaultTimeout;
    if (typeof hook === 'string') {
      command = hook;
      args = [];
    } else if (hook && typeof hook === 'object') {
      if (hook.enabled === false) {
        resolve({ ok: true, skipped: true });
        return;
      }
      if (typeof hook.command === 'string') command = hook.command;
      if (Array.isArray(hook.args)) args = hook.args.map(String);
      if (Number(hook.timeoutMs) > 0) timeoutMs = Math.min(60000, Number(hook.timeoutMs));
    }
    if (!command) {
      resolve({ ok: false, message: 'hook 配置缺少 command' });
      return;
    }
    let child;
    try {
      child = spawn(command, args, {
        cwd: getWorkspaceRoot(),
        windowsHide: true,
        shell: typeof hook === 'string' ? true : undefined,
        env: { ...process.env, WH_HOOK_EVENT: String(payload?.event || ''), WH_HOOK_CONVERSATION: String(payload?.conversationId || '') },
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch (err) {
      resolve({ ok: false, message: err.message });
      return;
    }
    let stdout = '';
    let stderr = '';
    let done = false;
    const finish = (r) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(r);
    };
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        /* ignore */
      }
      finish({ ok: false, message: `hook 超时（${timeoutMs}ms）` });
    }, timeoutMs);
    child.stdout.on('data', (c) => {
      if (stdout.length < MAX_HOOK_OUTPUT) stdout += c.toString();
    });
    child.stderr.on('data', (c) => {
      if (stderr.length < MAX_HOOK_OUTPUT) stderr += c.toString();
    });
    child.on('error', (err) => finish({ ok: false, message: err.message }));
    child.on('close', (code) => {
      finish({ ok: code === 0, code, stdout: stdout.trim().slice(0, MAX_HOOK_OUTPUT), stderr: stderr.trim().slice(0, MAX_HOOK_OUTPUT) });
    });
    try {
      child.stdin.end(JSON.stringify(payload || {}));
    } catch {
      /* ignore */
    }
  });
}

/**
 * 运行某类 hooks。事件：session_start / before_tool / after_tool / session_end
 * 返回 { blocked, reason, outputs:[...] }
 */
export async function runHooks(event, payload = {}) {
  const hooks = await readHooksConfig();
  const list = Array.isArray(hooks[event]) ? hooks[event] : [];
  if (!list.length) return { blocked: false, reason: '', outputs: [] };
  const outputs = [];
  let blocked = false;
  let reason = '';
  for (const hook of list) {
    const r = await runOneHook(hook, { ...payload, event }, event === 'before_tool' ? 5000 : 8000);
    if (!r.skipped) outputs.push({ event, ...r });
    if (event === 'before_tool' && r.ok === false) {
      blocked = true;
      reason = r.message || r.stderr || r.stdout || '被 before_tool hook 阻止';
      break;
    }
  }
  return { blocked, reason, outputs };
}

export async function extensionsOverview() {
  const trust = await getTrustStatus().catch(() => ({ trusted: true, restricted: false }));
  return {
    trust,
    skills: await listSkills(),
    commands: await listCommands(),
    hooks: await readHooksConfig(),
    dirs: { builtinSkills: builtinSkillsDir(), skills: skillsDir(), commands: commandsDir(), hooks: hooksFile() },
  };
}

export function hooksFilePath() {
  return hooksFile();
}

// 供未使用 fs 的静态检查保留
void fs;
