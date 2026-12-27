#!/usr/bin/env node
// aegis ACP agent server（v0.9.7+）：通过 stdio NDJSON 提供 Agent Client Protocol v1（initialize / session/new / session/prompt / session/cancel）
// 供 Zed / DSH-Go / 其他 ACP 客户端把 aegis 当代理后端。工具审批映射为 session/request_permission；ask_user 自动按默认继续。
import readline from 'node:readline';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// stdout 只能输出 JSON-RPC；把日志改到 stderr
const rawLog = console.log.bind(console);
console.log = (...args) => { try { process.stderr.write(args.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ') + '\n'); } catch { /* ignore */ } };
console.info = console.log;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
let VERSION = '0.9.7';
try { VERSION = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8')).version || VERSION; } catch { /* ignore */ }

const { loadConfig } = await import('./server/config.js');
const store = await import('./server/store.js');
const { runAgentTurn } = await import('./server/agent.js');
const { resolveApproval } = await import('./server/p0/approvals.js');
const { resolveQuestion } = await import('./server/p0/askuser.js');

let nextId = 1;
let nextClientReq = 1;
const pendingClient = new Map();
const sessions = new Map();

function writeMsg(obj) {
  try { process.stdout.write(JSON.stringify(obj) + '\n'); } catch { /* ignore */ }
}
function notify(method, params) { writeMsg({ jsonrpc: '2.0', method, params }); }
function requestClient(method, params) {
  const id = 'wh_acl_' + (nextClientReq++);
  return new Promise((resolve, reject) => { pendingClient.set(id, { resolve, reject }); writeMsg({ jsonrpc: '2.0', id, method, params }); });
}
function reply(id, result) { if (id !== undefined && id !== null) writeMsg({ jsonrpc: '2.0', id, result: result ?? {} }); }
function replyError(id, code, message) { if (id !== undefined && id !== null) writeMsg({ jsonrpc: '2.0', id, error: { code, message: String(message || 'error') } }); }
function sessionUpdate(sessionId, update) { notify('session/update', { sessionId, update }); }

async function newSession(params = {}) {
  const cwd = String(params.cwd || '');
  const title = 'ACP ' + (cwd ? path.basename(cwd) : new Date().toISOString().slice(0, 19));
  const conv = await store.createConversation({ title });
  const sessionId = 'sess_' + crypto.randomBytes(8).toString('hex');
  sessions.set(sessionId, { sessionId, conversationId: conv.id, cwd, chain: Promise.resolve(), controller: null, cancelled: false });
  return { sessionId, modes: { currentModeId: 'default', availableModes: [{ id: 'default', name: 'Default', description: 'aegis agent' }] } };
}

async function runPrompt(session, params = {}) {
  const parts = Array.isArray(params.prompt) ? params.prompt : [];
  const textParts = parts.filter((p) => p && p.type === 'text' && typeof p.text === 'string').map((p) => p.text);
  const text = textParts.join('\n').trim();
  if (!text) throw new Error('session/prompt 需要 text prompt');
  const conv = await store.getConversation(session.conversationId);
  session.cancelled = false;
  session.controller = new AbortController();
  const controller = session.controller;
  const cwdNote = session.cwd ? `\n\n【ACP 客户端 cwd】${session.cwd}（aegis 工具的可写根是自身 workspace；若需操作该目录，请把 workspace 指向该项目或通过文件上传/下载）` : '';
  const emit = (event, data = {}) => {
    try {
      if (event === 'delta' && data.text) sessionUpdate(session.sessionId, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: String(data.text) } });
      else if (event === 'tool_start') sessionUpdate(session.sessionId, { sessionUpdate: 'tool_call', toolCallId: data.id || ('call_' + crypto.randomBytes(4).toString('hex')), title: hasToolName(data.name), kind: toolKind(data.name), status: 'pending', rawInput: data.args || {} });
      else if (event === 'tool_end') sessionUpdate(session.sessionId, { sessionUpdate: 'tool_call_update', toolCallId: data.id || '', status: data.ok ? 'completed' : 'failed', content: [{ type: 'content', content: { type: 'text', text: String(data.result || '').slice(0, 4000) } }], rawOutput: { ok: Boolean(data.ok) } });
      else if (event === 'approval_required' && data.id) {
        const toolCallId = 'perm_' + data.id;
        const reqId = data.id;
        requestClient('session/request_permission', {
          sessionId: session.sessionId,
          toolCall: { toolCallId, title: `审批：${data.tool}（${data.risk || ''}）`, kind: toolKind(data.tool), status: 'pending', rawInput: data.args || {} },
          options: [
            { optionId: 'allow', name: '允许本次', kind: 'allow_once' },
            { optionId: 'deny', name: '拒绝', kind: 'reject_once' },
          ],
        }).then((res) => {
          const optionId = res?.outcome?.optionId || (res?.outcome?.outcome === 'selected' ? res.outcome.optionId : '');
          // 兼容不同客户端返回格式
          const allow = optionId === 'allow' || res?.outcome?.outcome === 'selected' && res?.outcome?.optionId === 'allow';
          resolveApproval(reqId, { decision: allow ? 'allow' : 'deny' }, { conversationId: conv.id });
        }).catch(() => { try { resolveApproval(reqId, { decision: 'deny' }, { conversationId: conv.id }); } catch { /* ignore */ } });
      } else if (event === 'ask_user' && data.id) {
        // ACP 没有自由文本 ask_user：给默认占位回答，避免会话卡住；提示写进消息流
        sessionUpdate(session.sessionId, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: `\n[需要确认] ${data.question}\n（ACP 客户端不支持交互提问，已按默认假设继续）\n` } });
        try { resolveQuestion(data.id, '（ACP 客户端不支持交互提问，请基于现有信息做合理假设并继续，必要时在结果中说明）'); } catch { /* ignore */ }
      }
    } catch { /* ignore emit errors */ }
  };
  try {
    const msg = await runAgentTurn({ conversation: conv, content: text + cwdNote, attachments: [], emit, signal: controller.signal });
    if (session.cancelled || controller.signal.aborted) return { stopReason: 'cancelled' };
    return { stopReason: 'end_turn' };
  } catch (err) {
    if (session.cancelled || controller.signal.aborted) return { stopReason: 'cancelled' };
    throw err;
  }
}
function hasToolName(n) { return String(n || 'tool'); }
function toolKind(n) {
  const s = String(n || '');
  if (/read|list|search|get_|view|inspect/.test(s)) return 'read';
  if (/write|edit|create|insert|update|set_|save|append|delete/.test(s)) return 'edit';
  if (/terminal|shell|run_code|terminal_/.test(s)) return 'execute';
  if (/web|http|fetch|search_web/.test(s)) return 'fetch';
  return 'other';
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', async (line) => {
  const s = line.trim();
  if (!s) return;
  let msg;
  try { msg = JSON.parse(s); } catch { return; }
  // 客户端响应（对 session/request_permission 的回复）
  if (msg.method === undefined && msg.id !== undefined && (msg.result !== undefined || msg.error !== undefined)) {
    const p = pendingClient.get(String(msg.id));
    if (p) { pendingClient.delete(String(msg.id)); if (msg.error) p.reject(new Error(msg.error.message || 'client error')); else p.resolve(msg.result); }
    return;
  }
  const { id, method, params } = msg;
  if (!method) return;
  // 通知（无需响应）
  if (method === 'session/cancel') {
    const sess = sessions.get(String(params?.sessionId || ''));
    if (sess) { sess.cancelled = true; try { sess.controller?.abort(); } catch { /* ignore */ } }
    return;
  }
  try {
    if (method === 'initialize') {
      const pv = Number(params?.protocolVersion) || 1;
      reply(id, { protocolVersion: Math.min(1, pv), agentCapabilities: { loadSession: false, promptCapabilities: { image: false, audio: false } }, authMethods: [], agentInfo: { name: 'aegis', version: VERSION } });
      return;
    }
    if (method === 'authenticate') { reply(id, {}); return; }
    if (method === 'session/new') { reply(id, await newSession(params)); return; }
    if (method === 'session/set_mode' || method === 'session/set_config_option') { reply(id, {}); return; }
    if (method === 'session/prompt') {
      const sess = sessions.get(String(params?.sessionId || ''));
      if (!sess) { replyError(id, -32002, 'session not found'); return; }
      const run = sess.chain.then(() => runPrompt(sess, params));
      sess.chain = run.catch(() => {});
      const result = await run;
      reply(id, result);
      return;
    }
    if (method === 'session/load') { replyError(id, -32000, 'loadSession not supported'); return; }
    if (method === 'session/list') { reply(id, { sessions: [] }); return; }
    replyError(id, -32601, 'Method not found: ' + method);
  } catch (err) {
    replyError(id, -32000, String(err?.message || err));
  }
});
rl.on('close', () => { process.exit(0); });
process.on('uncaughtException', (e) => { try { process.stderr.write('[acp] uncaught: ' + (e?.stack || e) + '\n'); } catch { /* ignore */ } });
process.on('unhandledRejection', (e) => { try { process.stderr.write('[acp] unhandled: ' + (e?.stack || e) + '\n'); } catch { /* ignore */ } });
