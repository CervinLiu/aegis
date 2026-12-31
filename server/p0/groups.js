// P1-04：AgentGroup 最小可验收版——平等成员、群线程、任务板、群审；不做无限自由聊天
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { getWorkspaceRoot } from './workspace.js';
import { withFileLock } from './file-lock.js';
import { auditLog } from './audit-log.js';

const MAX_MESSAGES = 200;
const MAX_MEMBERS = 12;
const root = () => path.join(getWorkspaceRoot(), 'teams', 'groups');
const indexFile = () => path.join(root(), 'groups.json');
const msgFile = (id) => path.join(root(), `${id}.messages.jsonl`);
const lock = () => indexFile() + '.lock';
async function loadIndex() { try { const r = JSON.parse(await fs.readFile(indexFile(), 'utf8')); return Array.isArray(r?.groups) ? r.groups : []; } catch { return []; } }
async function saveIndex(groups) { await fs.mkdir(root(), { recursive: true }); const tmp = `${indexFile()}.${process.pid}.${Date.now().toString(36)}.tmp`; await fs.writeFile(tmp, JSON.stringify({ version: 1, groups }, null, 2), 'utf8'); await fs.rename(tmp, indexFile()); }
function publicGroup(g) { return { ...g, members: (g.members || []).map((m) => ({ ...m })) }; }
export async function listGroups() { return (await loadIndex()).map(publicGroup); }
export async function getGroup(id) { await fs.access(root()).catch(() => {}); const g = (await loadIndex()).find((x) => x.id === String(id)); if (!g) throw new Error('群组不存在：' + String(id)); return publicGroup(g); }
export async function createGroup({ name = '', owner = '', members = [], maxMessages = MAX_MESSAGES, creator = '' } = {}) {
  const n = String(name || '').trim(); if (!n) throw new Error('群组名称不能为空');
  const list = Array.isArray(members) ? members.slice(0, MAX_MEMBERS) : [];
  if (!list.length) throw new Error('群组至少需要 1 个成员');
  return withFileLock(lock(), async () => {
    const groups = await loadIndex();
    const id = 'grp_' + crypto.randomBytes(4).toString('hex');
    const store = await import('../store.js');
    const cleanMembers = [];
    for (const m of list) {
      const mname = String(m?.name || m || '').trim().slice(0, 60); if (!mname) continue;
      const conv = await store.createConversation({ title: `${n}/${mname}`, kind: 'chat' });
      cleanMembers.push({ name: mname, role: String(m?.role || 'member').slice(0, 40), maxTurns: Math.max(1, Math.min(100, Number(m?.maxTurns) || 12)), conversationId: conv.id, status: 'idle' });
    }
    if (!cleanMembers.length) throw new Error('群组成员名不能为空');
    const g = { id, name: n.slice(0, 80), owner: String(owner || creator || 'local').slice(0, 60), members: cleanMembers, maxMessages: Math.max(1, Math.min(1000, Number(maxMessages) || MAX_MESSAGES)), tasks: [], createdAt: Date.now(), updatedAt: Date.now() };
    groups.push(g); await saveIndex(groups); auditLog('group.create', { groupId: id, name: g.name, members: cleanMembers.map((m) => m.name) }, { source: 'group' });
    return publicGroup(g);
  });
}
export async function addGroupMember(groupId, { name = '', role = 'member', maxTurns = 12 } = {}) {
  const mname = String(name || '').trim().slice(0, 60); if (!mname) throw new Error('成员名不能为空');
  return withFileLock(lock(), async () => {
    const groups = await loadIndex(); const g = groups.find((x) => x.id === String(groupId)); if (!g) throw new Error('群组不存在');
    if (g.members.length >= MAX_MEMBERS) throw new Error('群成员已满'); if (g.members.some((m) => m.name === mname)) throw new Error('成员已存在');
    const store = await import('../store.js'); const conv = await store.createConversation({ title: `${g.name}/${mname}` });
    g.members.push({ name: mname, role: String(role || 'member').slice(0, 40), maxTurns: Math.max(1, Math.min(100, Number(maxTurns) || 12)), conversationId: conv.id, status: 'idle' }); g.updatedAt = Date.now(); await saveIndex(groups); return publicGroup(g);
  });
}
export async function postGroupMessage(groupId, { sender = '', content = '', mentions = [], threadId = '', artifactRefs = [] } = {}) {
  const g = await getGroup(groupId); const text = String(content || '').trim(); if (!text) throw new Error('消息不能为空');
  const who = String(sender || '').trim(); if (who && who !== 'user' && who !== 'system' && !g.members.some((m) => m.name === who)) throw new Error('发送者不是群成员');
  return withFileLock(msgFile(g.id) + '.lock', async () => {
    const lines = await fs.readFile(msgFile(g.id), 'utf8').catch(() => '');
    const count = lines.split('\n').filter(Boolean).length;
    if (count >= g.maxMessages) throw new Error('群消息达到上限，停止发言（无无限互聊）');
    const rec = { id: 'gm_' + crypto.randomBytes(4).toString('hex'), groupId: g.id, sender: who || 'user', content: text.slice(0, 4000), mentions: Array.isArray(mentions) ? mentions.map(String).slice(0, 12) : [], threadId: String(threadId || '').slice(0, 80), artifactRefs: Array.isArray(artifactRefs) ? artifactRefs.slice(0, 20) : [], ts: Date.now() };
    await fs.mkdir(root(), { recursive: true }); await fs.appendFile(msgFile(g.id), JSON.stringify(rec) + '\n', 'utf8');
    return rec;
  });
}
export async function listGroupMessages(groupId, { limit = 200 } = {}) {
  await getGroup(groupId); const raw = await fs.readFile(msgFile(String(groupId)), 'utf8').catch(() => '');
  const rows = raw.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  return rows.slice(-Math.max(1, Math.min(500, Number(limit) || 200)));
}
export async function createGroupTask(groupId, { title = '', assignee = '', dependsOn = [], createdBy = '' } = {}) {
  const t = String(title || '').trim(); if (!t) throw new Error('任务标题不能为空');
  return withFileLock(lock(), async () => {
    const groups = await loadIndex(); const g = groups.find((x) => x.id === String(groupId)); if (!g) throw new Error('群组不存在');
    if (assignee && !g.members.some((m) => m.name === assignee)) throw new Error('任务负责人不是群成员');
    const task = { id: 'gt_' + crypto.randomBytes(4).toString('hex'), groupId: g.id, title: t.slice(0, 200), assignee: String(assignee || ''), status: 'pending', dependsOn: Array.isArray(dependsOn) ? dependsOn.map(String) : [], result: '', artifacts: [], createdBy: String(createdBy || 'user'), createdAt: Date.now(), updatedAt: Date.now() };
    g.tasks.push(task); g.updatedAt = Date.now(); await saveIndex(groups); return task;
  });
}
export async function updateGroupTask(groupId, taskId, patch = {}) {
  return withFileLock(lock(), async () => {
    const groups = await loadIndex(); const g = groups.find((x) => x.id === String(groupId)); if (!g) throw new Error('群组不存在');
    const t = g.tasks.find((x) => x.id === String(taskId)); if (!t) throw new Error('群任务不存在');
    if (patch.status && !['pending', 'in_progress', 'completed', 'failed'].includes(patch.status)) throw new Error('任务状态非法');
    if (patch.status === 'completed') { const missing = (t.dependsOn || []).filter((d) => g.tasks.find((x) => x.id === d)?.status !== 'completed'); if (missing.length) throw new Error('依赖任务未完成：' + missing.join(',')); }
    for (const k of ['status', 'assignee', 'result']) if (patch[k] !== undefined) t[k] = String(patch[k]).slice(0, k === 'result' ? 4000 : 80);
    if (patch.artifacts !== undefined) t.artifacts = Array.isArray(patch.artifacts) ? patch.artifacts.slice(0, 20) : t.artifacts;
    t.updatedAt = Date.now(); g.updatedAt = Date.now(); await saveIndex(groups); return t;
  });
}
/** 群审：成员/任务完成情况/缺失/冲突（重复 artifact 或未解决依赖），不启动无限互聊 */
export async function reviewGroup(groupId) {
  const g = await getGroup(groupId); const msgs = await listGroupMessages(g.id, { limit: 500 });
  const completed = g.tasks.filter((t) => t.status === 'completed'); const missing = g.tasks.filter((t) => t.status !== 'completed');
  const artifactOwners = new Map(); const conflicts = [];
  for (const t of g.tasks) for (const a of t.artifacts || []) { const key = String(a); if (artifactOwners.has(key) && artifactOwners.get(key) !== t.assignee) conflicts.push({ artifact: key, owners: [artifactOwners.get(key), t.assignee] }); artifactOwners.set(key, t.assignee); }
  const report = { groupId: g.id, name: g.name, generatedAt: Date.now(), members: g.members.map((m) => ({ name: m.name, role: m.role, conversationId: m.conversationId })), tasks: { total: g.tasks.length, completed: completed.length, missing: missing.map((t) => ({ id: t.id, title: t.title, assignee: t.assignee, status: t.status })) }, conflicts, messages: msgs.length, verdict: missing.length || conflicts.length ? 'needs_followup' : 'passed' };
  auditLog('group.review', { groupId: g.id, verdict: report.verdict, completed: completed.length, missing: missing.length, conflicts: conflicts.length }, { source: 'group' });
  return report;
}

/** 群任务自动派发：按 assignee 在成员独立会话里运行 AgentLoop，结果回写任务/群消息；有上限，不无限互聊 */
export async function dispatchGroupTasks(groupId, { maxTasks = 3, autoApprove = false, parallel = false } = {}) {
  const store = await import('../store.js');
  const { runAgentTurn } = await import('../agent.js');
  const g = await getGroup(groupId);
  const pending = g.tasks.filter((t) => t.status === 'pending').slice(0, Math.max(1, Math.min(8, Number(maxTasks) || 3)));
  async function runOne(task) {
    const member = g.members.find((m) => m.name === task.assignee) || g.members.find((m) => m.name === 'alice') || g.members[0];
    if (!member) return { taskId: task.id, ok: false, error: 'no_member' };
    try {
      const conv = await store.getConversation(member.conversationId);
      const msg = await runAgentTurn({ conversation: conv, content: `【群任务 ${task.id}】${task.title}\n请先查看群线程，可用 group_messages/group_send_message 与其他成员就接口约定发消息；完成后在本次回复中给出结果与产物路径。`, attachments: [], emit: () => {}, systemContext: `【AgentGroup】群组ID: ${g.id}；你是成员 ${member.name}（角色 ${member.role}）；群线程：/api/groups/${g.id}/messages。只能通过群工具与其他成员协作，不直接读写他们的私有会话。` });
      const text = String(msg?.content || '').slice(0, 4000);
      const artifacts = Array.isArray(msg?.files) ? msg.files.map((f) => (typeof f === 'string' ? f : f?.path)).filter(Boolean) : [];
      await updateGroupTask(g.id, task.id, { status: 'completed', assignee: member.name, result: text, artifacts });
      await postGroupMessage(g.id, { sender: member.name, content: text || '（空回复）', artifactRefs: artifacts, threadId: task.id });
      return { taskId: task.id, ok: true, assignee: member.name, artifacts };
    } catch (err) {
      try { await updateGroupTask(g.id, task.id, { status: 'failed', result: String(err?.message || err).slice(0, 1000) }); } catch { /* ignore */ }
      return { taskId: task.id, ok: false, error: String(err?.message || err).slice(0, 300) };
    }
  }
  const out = parallel ? await Promise.all(pending.map(runOne)) : [];
  if (!parallel) for (const task of pending) out.push(await runOne(task));
  return { ok: out.every((r) => r.ok), dispatched: out.length, parallel: Boolean(parallel), results: out };
}

/** 多成员多轮群聊：按轮次顺序让成员查看群线程并发言（有限轮次/成员/消息，不无限互聊） */
export async function runGroupChat(groupId, { prompt = '', rounds = 2, members: only = [] } = {}) {
  const store = await import('../store.js');
  const { runAgentTurn } = await import('../agent.js');
  const g = await getGroup(groupId);
  if (prompt) await postGroupMessage(g.id, { sender: 'user', content: String(prompt).slice(0, 4000) });
  const roundsN = Math.max(1, Math.min(5, Number(rounds) || 2));
  const list = (g.members || []).filter((m) => !only.length || only.includes(m.name)).slice(0, 6);
  const transcript = [];
  for (let round = 1; round <= roundsN; round += 1) {
    for (const m of list) {
      try {
        const conv = await store.getConversation(m.conversationId);
        const msg = await runAgentTurn({
          conversation: conv,
          content: `【群聊 第${round}/${roundsN}轮】${prompt || '继续讨论'}\n请先用 group_messages 查看线程，再用 group_send_message 发言；如已达成结论，请在最终回复中给出结论与待办。不要重复已说内容。`,
          attachments: [], emit: () => {},
          systemContext: `【AgentGroup 群聊】群组ID: ${g.id}；你是成员 ${m.name}（角色 ${m.role}）；第 ${round}/${roundsN} 轮。只能通过群工具与其他成员协作；群线程 /api/groups/${g.id}/messages。`,
        });
        const text = String(msg?.content || '').slice(0, 4000);
        if (text) { try { await postGroupMessage(g.id, { sender: m.name, content: text, threadId: `round-${round}` }); } catch { /* 达消息上限则只保留私聊结果 */ } }
        transcript.push({ round, member: m.name, text, ok: true });
      } catch (err) {
        transcript.push({ round, member: m.name, ok: false, error: String(err?.message || err).slice(0, 300) });
      }
    }
  }
  let review = null; try { review = await reviewGroup(g.id); } catch { /* ignore */ }
  const messages = await listGroupMessages(g.id, { limit: 200 }).catch(() => []);
  return { ok: transcript.every((t) => t.ok), groupId: g.id, rounds: roundsN, transcript, review, messages };
}

/** 冲突自动汇总/裁决：抽取 member 的 key=value 声明，按规则或多数决；无法决定则升级人工 */
export async function adjudicateGroup(groupId, { rules = {} } = {}) {
  const msgs = await listGroupMessages(groupId, { limit: 500 });
  const g = await getGroup(groupId);
  const claims = new Map(); // key -> [{by, value, source}]
  const add = (by, text, source) => {
    for (const line of String(text || '').split(/[\n;；]/)) {
      const m = /^\s*([A-Za-z0-9_\u4e00-\u9fa5-]{1,24})\s*[:=：]\s*([^\n;；,，]{1,80})\s*$/.exec(String(line || '').trim());
      if (!m) continue; const key = m[1]; if (!claims.has(key)) claims.set(key, []); claims.get(key).push({ by: String(by || 'unknown'), value: m[2].trim(), source });
    }
  };
  for (const m of msgs) if (m.sender !== 'user' && m.sender !== 'system') add(m.sender, m.content, 'message');
  for (const t of g.tasks) if (t.result) add(t.assignee, t.result, 'task:' + t.id);
  const conflicts = [];
  for (const [key, list] of claims) {
    const values = [...new Set(list.map((c) => c.value))]; if (values.length < 2) continue;
    const ruleVal = rules && rules[key] !== undefined ? String(rules[key]) : '';
    let chosen = ''; let reason = ''; let status = 'escalated';
    if (ruleVal && values.includes(ruleVal)) { chosen = ruleVal; reason = 'rule:' + ruleVal; status = 'resolved'; }
    else {
      const counts = new Map(); for (const c of list) counts.set(c.value, (counts.get(c.value) || 0) + 1);
      const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
      if (sorted.length && (sorted.length === 1 || sorted[0][1] > sorted[1][1])) { chosen = sorted[0][0]; reason = 'majority'; status = 'resolved'; }
      else reason = 'tie/no-rule';
    }
    conflicts.push({ key, values, claims: list, status, chosen, reason });
    try { await postGroupMessage(g.id, { sender: 'system', content: `【自动裁决】${key}：${status === 'resolved' ? '采用 ' + chosen + '（' + reason + '）' : '冲突未决，升级人工（' + reason + '）'}` }); } catch { /* 消息上限 */ }
  }
  if (conflicts.length) {
    await withFileLock(lock(), async () => { const groups = await loadIndex(); const gg = groups.find((x) => x.id === String(groupId)); if (gg) { gg.adjudications = [...(gg.adjudications || []), { at: Date.now(), rules, conflicts }].slice(-50); gg.updatedAt = Date.now(); await saveIndex(groups); } });
    auditLog('group.adjudicate', { groupId, conflicts: conflicts.length, resolved: conflicts.filter((c) => c.status === 'resolved').length }, { source: 'group' });
  }
  return { ok: true, groupId, conflicts, resolved: conflicts.filter((c) => c.status === 'resolved').length, escalated: conflicts.filter((c) => c.status !== 'resolved').length };
}
