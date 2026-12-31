// 项目/工作区上下文（v0.9.6）：共享指令、项目范围记忆、连接器与成员（团队协作基础）
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR } from '../util.js';
import { getWorkspaceRoot } from './workspace.js';
import { withFileLock } from './file-lock.js';

const file = () => path.join(DATA_DIR, 'projects.json');
const lockFile = () => file() + '.lock';
let chain = Promise.resolve();
async function load() { try { const raw = JSON.parse(await fs.readFile(file(), 'utf8')); return Array.isArray(raw?.projects) ? raw.projects : []; } catch { return []; } }
async function save(list) {
  chain = chain.then(async () => {
    try { await fs.mkdir(DATA_DIR, { recursive: true }); const tmp = `${file()}.${process.pid}.${Date.now().toString(36)}.tmp`; await fs.writeFile(tmp, JSON.stringify({ version: 1, projects: list }, null, 2), 'utf8'); try { await fs.chmod(tmp, 0o600); } catch { /* ignore */ } await fs.rename(tmp, file()); } catch { /* ignore */ }
  }).catch(() => {});
  await chain;
}
function clean(p) { return { id: p.id, name: p.name, description: p.description || '', instructions: p.instructions || '', knowledgeScope: p.knowledgeScope || 'global', connectors: p.connectors || [], members: p.members || [], rootDir: p.rootDir || ('projects/' + p.id), createdBy: p.createdBy || '', createdAt: p.createdAt || 0, updatedAt: p.updatedAt || 0 }; }
function validRootDir(v) { const r = String(v || '').trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, ''); if (!r || r === '.' || r.includes('..') || path.isAbsolute(r)) throw new Error('项目 rootDir 必须是 workspace 下的相对路径（如 projects/xxx）'); return r; }
export async function listProjects() { return (await load()).map(clean); }
export async function getProject(id) { const p = (await load()).find((x) => x.id === String(id)); return p ? clean(p) : null; }
export async function createProject({ name = '', description = '', instructions = '', knowledgeScope = 'global', connectors = [], members = [], rootDir = '', createdBy = '' } = {}) {
  const n = String(name || '').trim();
  if (!n) throw new Error('项目名称不能为空');
  return withFileLock(lockFile(), async () => {
    const list = await load();
    if (list.some((p) => p.name === n)) throw new Error('已存在同名项目：' + n);
    const id = 'proj_' + crypto.randomBytes(4).toString('hex');
    const rec = { id, rootDir: rootDir ? validRootDir(rootDir) : ('projects/' + id), name: n.slice(0, 80), description: String(description || '').slice(0, 1000), instructions: String(instructions || '').slice(0, 12000), knowledgeScope: String(knowledgeScope || 'global').slice(0, 80), connectors: Array.isArray(connectors) ? connectors.map(String).slice(0, 20) : [], members: Array.isArray(members) ? members.map(String).slice(0, 50) : [], createdBy: String(createdBy || ''), createdAt: Date.now(), updatedAt: Date.now() };
    list.push(rec); await save(list); return clean(rec);
  });
}
export async function updateProject(id, patch = {}) {
  return withFileLock(lockFile(), async () => {
    const list = await load(); const p = list.find((x) => x.id === String(id));
    if (!p) throw new Error('项目不存在：' + String(id));
    for (const k of ['name', 'description', 'instructions', 'knowledgeScope']) if (patch[k] !== undefined) p[k] = String(patch[k]).slice(0, k === 'instructions' ? 12000 : 1000);
    for (const k of ['connectors', 'members']) if (patch[k] !== undefined) p[k] = Array.isArray(patch[k]) ? patch[k].map(String).slice(0, 50) : p[k];
    if (patch.rootDir !== undefined) p.rootDir = validRootDir(patch.rootDir);
    p.updatedAt = Date.now(); await save(list); return clean(p);
  });
}
export async function removeProject(id) {
  return withFileLock(lockFile(), async () => {
    const list = await load(); const i = list.findIndex((x) => x.id === String(id));
    if (i < 0) return false; list.splice(i, 1); await save(list); return true;
  });
}
export async function setConversationProject(conversationId, projectId) {
  // 注意：HTTP 路由中间件与 agent turn 已经持有会话锁；此处不能再嵌套 withConversationLock（会自锁）。
  // 调用方：/api/conversations/:id/project（已有锁）、project_use 工具（在 agent turn/项目测试内）。
  const store = await import('../store.js');
  const conv = await store.getConversation(String(conversationId));
  if (projectId) { const p = await getProject(projectId); if (!p) throw new Error('项目不存在：' + projectId); conv.projectId = p.id; conv.projectName = p.name; conv.projectRoot = p.rootDir || ('projects/' + p.id); } else { delete conv.projectId; delete conv.projectName; delete conv.projectRoot; }
  conv.updatedAt = Date.now(); await store.saveConversation(conv); return { conversationId: conv.id, projectId: conv.projectId || '', projectName: conv.projectName || '', projectRoot: conv.projectRoot || '' };
}

/** 项目级权限（v0.9.10+）：本机/管理员全权；令牌/角色按项目成员名或令牌 projectIds 授权 */
export function canAccessProject(auth, project) {
  if (!auth) return false;
  if (auth.kind === 'local' || auth.role === 'admin') return true;
  if (!project) return false;
  const name = String(auth.name || '');
  const members = Array.isArray(project.members) ? project.members.map(String) : [];
  const ids = Array.isArray(auth.projectIds) ? auth.projectIds.map(String) : [];
  return ids.includes(project.id) || (name && members.includes(name));
}
