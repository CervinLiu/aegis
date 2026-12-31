// GitHub / GitLab 代码托管接入（v0.9.6）：token 存 DATA_DIR/code-hosts.json(0600)，支持 env 覆盖；PR/MR/评论/检查
import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR } from '../util.js';
import { runGit, hasRepo } from './git.js';
import { withFileLock } from './file-lock.js';

const file = () => path.join(DATA_DIR, 'code-hosts.json');
async function load() { try { const raw = JSON.parse(await fs.readFile(file(), 'utf8')); return raw && typeof raw === 'object' ? raw : {}; } catch { return {}; } }
async function save(all) { await fs.mkdir(DATA_DIR, { recursive: true }); const tmp = `${file()}.${process.pid}.${Date.now().toString(36)}.tmp`; await fs.writeFile(tmp, JSON.stringify(all, null, 2), 'utf8'); try { await fs.chmod(tmp, 0o600); } catch { /* ignore */ } await fs.rename(tmp, file()); }
function mask(s) { const v = String(s || ''); if (!v) return ''; return v.length <= 8 ? '****' : v.slice(0, 3) + '****' + v.slice(-3); }

export async function listCodeHosts() {
  const all = await load();
  const out = [];
  for (const [name, c] of Object.entries(all)) out.push({ name, type: c.type, apiBase: c.apiBase || '', repo: c.repo || '', tokenMasked: mask(c.token), hasToken: Boolean(c.token) });
  return out;
}
export async function setCodeHost(name, args = {}) {
  return withFileLock(file() + '.lock', () => setCodeHostUnlocked(name, args));
}
async function setCodeHostUnlocked(name, { type = 'github', token = '', apiBase = '', repo = '' } = {}) {
  const n = String(name || '').trim();
  if (!/^[A-Za-z0-9_.-]{1,40}$/.test(n)) throw new Error('名称非法');
  const t = String(type || 'github').toLowerCase();
  if (!['github', 'gitlab'].includes(t)) throw new Error('type 仅支持 github/gitlab');
  const all = await load();
  const prev = all[n] || {};
  const next = { type: t, token: token && !/^\S{3}\*{4}\S{3}$/.test(String(token)) ? String(token) : (prev.token || ''), apiBase: apiBase !== undefined ? String(apiBase) : (prev.apiBase || ''), repo: repo !== undefined ? String(repo) : (prev.repo || ''), updatedAt: Date.now() };
  all[n] = next;
  await save(all);
  return { name: n, type: next.type, apiBase: next.apiBase, repo: next.repo, tokenMasked: mask(next.token), hasToken: Boolean(next.token) };
}
export async function removeCodeHost(name) { return withFileLock(file() + '.lock', async () => { const all = await load(); if (!all[name]) return false; delete all[name]; await save(all); return true; }); }

async function hostConfig(type) {
  const all = await load();
  const entry = Object.values(all).find((c) => c.type === type);
  const envToken = type === 'github' ? process.env.GITHUB_TOKEN : process.env.GITLAB_TOKEN;
  const envBase = type === 'github' ? process.env.GITHUB_API_BASE : process.env.GITLAB_API_BASE;
  const envRepo = type === 'github' ? process.env.GITHUB_REPO : process.env.GITLAB_PROJECT;
  return {
    token: entry?.token || envToken || '',
    apiBase: String(entry?.apiBase || envBase || (type === 'github' ? 'https://api.github.com' : 'https://gitlab.com/api/v4')).replace(/\/$/, ''),
    repo: entry?.repo || envRepo || '',
  };
}

/** 从 origin URL 推断 GitHub/GitLab owner/repo */
export async function detectRepo(type) {
  if (!(await hasRepo())) return '';
  const r = await runGit(['remote', 'get-url', 'origin']);
  if (!r.ok) return '';
  const url = r.stdout;
  if (type === 'github') {
    let m = /github\.com[:/]([^/\s]+)\/([^/\s#?]+?)(?:\.git)?\/?$/.exec(url);
    if (m) return `${m[1]}/${m[2]}`;
    m = /github\.com[:/]([^/\s]+)\/([^/\s]+)\/([^/\s#?]+?)(?:\.git)?\/?$/.exec(url);
    if (m) return `${m[1]}/${m[2]}`;
  } else {
    const m = /gitlab\.com[:/](.+?)(?:\.git)?\/?$/.exec(url);
    if (m) return m[1];
  }
  return '';
}

function requireRepo(repo, cfg, arg) {
  const r = String(arg || repo || cfg.repo || '').trim();
  if (!r) throw new Error('缺少 repository/project（可用参数 repo，或在 config 的 code-hosts 中配置，或设置 git remote origin）');
  return r;
}
async function api(type, { method = 'GET', path: p, body = null, repo = '' } = {}) {
  const cfg = await hostConfig(type);
  if (!cfg.token) throw new Error(`${type} 未配置 token（设置 API /api/code-hosts 或环境变量 ${type === 'github' ? 'GITHUB_TOKEN' : 'GITLAB_TOKEN'}）`);
  const url = `${cfg.apiBase}${p}`;
  const headers = { Accept: 'application/json', 'Content-Type': 'application/json' };
  if (type === 'github') { headers.Authorization = `Bearer ${cfg.token}`; headers['X-GitHub-Api-Version'] = '2022-11-28'; } else headers['PRIVATE-TOKEN'] = cfg.token;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(`${type} API 超时`)), 30000);
  timer.unref?.();
  try {
    const resp = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: controller.signal });
    const text = await resp.text();
    let data = null; try { data = JSON.parse(text); } catch { /* ignore */ }
    if (!resp.ok) throw new Error(`${type} API HTTP ${resp.status}：${String(data?.message || data?.error?.message || data?.error || text).slice(0, 500)}`);
    return { status: resp.status, data };
  } finally { clearTimeout(timer); }
}

function ghRepo(cfg, arg, repo) { return requireRepo(repo, cfg, arg); }
function glProject(cfg, arg, repo) { return requireRepo(repo, cfg, arg); }

export async function githubCreatePr({ title = '', head = '', base = 'main', body = '', draft = false, repo = '' } = {}) {
  if (!title || !head || !base) throw new Error('github_pr_create 需要 title/head/base');
  const cfg = await hostConfig('github');
  const rp = ghRepo(cfg, await detectRepo('github'), repo);
  const { data } = await api('github', { method: 'POST', path: `/repos/${rp}/pulls`, body: { title, head, base, body, draft: Boolean(draft) } });
  return { ok: true, repo: rp, number: data.number, url: data.html_url, data };
}
export async function githubListPrs({ state = 'open', repo = '' } = {}) {
  const cfg = await hostConfig('github');
  const rp = ghRepo(cfg, await detectRepo('github'), repo);
  const { data } = await api('github', { path: `/repos/${rp}/pulls?state=${encodeURIComponent(state)}&per_page=30` });
  return { ok: true, repo: rp, prs: (Array.isArray(data) ? data : []).map((p) => ({ number: p.number, title: p.title, state: p.state, head: p.head?.ref, base: p.base?.ref, url: p.html_url })) };
}
export async function githubViewPr({ number, repo = '' } = {}) {
  if (!number) throw new Error('需要 PR number');
  const cfg = await hostConfig('github');
  const rp = ghRepo(cfg, await detectRepo('github'), repo);
  const { data } = await api('github', { path: `/repos/${rp}/pulls/${Number(number)}` });
  return { ok: true, repo: rp, number: data.number, title: data.title, state: data.state, merged: data.merged, head: data.head?.ref, base: data.base?.ref, url: data.html_url, body: String(data.body || '').slice(0, 4000), data };
}
export async function githubCommentPr({ number, body = '', repo = '' } = {}) {
  if (!number || !body) throw new Error('需要 number 与 body');
  const cfg = await hostConfig('github');
  const rp = ghRepo(cfg, await detectRepo('github'), repo);
  const { data } = await api('github', { method: 'POST', path: `/repos/${rp}/issues/${Number(number)}/comments`, body: { body } });
  return { ok: true, repo: rp, number: Number(number), commentId: data.id, url: data.html_url };
}
export async function githubChecks({ ref = '', repo = '' } = {}) {
  if (!ref) throw new Error('需要 ref（分支/sha）');
  const cfg = await hostConfig('github');
  const rp = ghRepo(cfg, await detectRepo('github'), repo);
  const { data } = await api('github', { path: `/repos/${rp}/commits/${encodeURIComponent(ref)}/check-runs?per_page=50` });
  const runs = Array.isArray(data?.check_runs) ? data.check_runs : [];
  return { ok: true, repo: rp, ref, checks: runs.map((c) => ({ name: c.name, status: c.status, conclusion: c.conclusion, url: c.html_url })), total: data?.total_count || runs.length };
}
export async function gitlabCreateMr({ title = '', sourceBranch = '', targetBranch = 'main', description = '', repo = '', draft = false } = {}) {
  if (!title || !sourceBranch) throw new Error('gitlab_mr_create 需要 title/source_branch');
  const cfg = await hostConfig('gitlab');
  const proj = glProject(cfg, await detectRepo('gitlab'), repo);
  const { data } = await api('gitlab', { method: 'POST', path: `/projects/${encodeURIComponent(proj)}/merge_requests`, body: { title: draft ? `Draft: ${title}` : title, source_branch: sourceBranch, target_branch: targetBranch, description } });
  return { ok: true, project: proj, iid: data.iid, url: data.web_url, data };
}
export async function gitlabListMrs({ repo = '', state = 'opened' } = {}) {
  const cfg = await hostConfig('gitlab');
  const proj = glProject(cfg, await detectRepo('gitlab'), repo);
  const { data } = await api('gitlab', { path: `/projects/${encodeURIComponent(proj)}/merge_requests?state=${encodeURIComponent(state)}&per_page=30` });
  return { ok: true, project: proj, mrs: (Array.isArray(data) ? data : []).map((m) => ({ iid: m.iid, title: m.title, state: m.state, source_branch: m.source_branch, target_branch: m.target_branch, url: m.web_url })) };
}
