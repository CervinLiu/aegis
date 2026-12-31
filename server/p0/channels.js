// IM 入站通道（v0.9.6）：Telegram Bot long polling；消息→独立会话→智能体→回复；支持 /approve /deny /answer
import fs from 'node:fs/promises';
import path from 'node:path';
import { getWorkspaceRoot } from './workspace.js';
import { loadConfig } from '../config.js';
import { withFileLock } from './file-lock.js';

let runtime = null;
const chatRuntimes = new Map(); // chatId -> {running, queue, convId}
const fileMap = () => path.join(getWorkspaceRoot(), 'config', 'telegram-conversations.json');
async function loadMap() { try { const raw = JSON.parse(await fs.readFile(fileMap(), 'utf8')); return raw && typeof raw === 'object' ? raw : {}; } catch { return {}; } }
async function saveMap(map) { return withFileLock(fileMap() + '.lock', async () => { try { await fs.mkdir(path.dirname(fileMap()), { recursive: true }); await fs.writeFile(fileMap(), JSON.stringify(map, null, 2), 'utf8'); } catch { /* ignore */ } }); }
function sleep(ms) { return new Promise((r) => { const t = setTimeout(r, ms); t.unref?.(); }); }

async function sendTelegram(cfg, chatId, text) {
  const base = String(cfg.apiBase || 'https://api.telegram.org').replace(/\/$/, '');
  const url = `${base}/bot${cfg.botToken}/sendMessage`;
  const chunkSize = 4000;
  const s = String(text || '');
  for (let i = 0; i < s.length || i === 0; i += chunkSize) {
    const chunk = s.slice(i, i + chunkSize) || '（空回复）';
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: chatId, text: chunk, disable_web_page_preview: true }) });
    if (!r.ok) throw new Error(`telegram sendMessage HTTP ${r.status}`);
    if (s.length <= chunkSize) break;
  }
}

async function runChatTurn(chatId, message, cfg) {
  const store = await import('../store.js');
  const { runAgentTurn } = await import('../agent.js');
  const { resolveApproval } = await import('./approvals.js');
  const { resolveQuestion } = await import('./askuser.js');
  const map = await loadMap();
  let convId = map[String(chatId)] || '';
  let conv = null;
  if (convId) { try { conv = await store.getConversation(convId); } catch { conv = null; } }
  if (!conv) {
    conv = await store.createConversation({ title: `Telegram Chat ${chatId}` });
    map[String(chatId)] = conv.id;
    await saveMap(map);
  }
  const rt = chatRuntimes.get(String(chatId)) || { running: false, queue: [], convId: conv.id };
  rt.convId = conv.id;
  chatRuntimes.set(String(chatId), rt);
  const emit = (event, data) => {
    if (event === 'approval_required' && data?.id) {
      sendTelegram(cfg, chatId, `需要审批：${data.tool}（${data.risk || ''}）\nID: ${data.id}\n回复 /approve ${data.id} 或 /deny ${data.id}`).catch(() => {});
    } else if (event === 'ask_user' && data?.id) {
      sendTelegram(cfg, chatId, `需要回答：${data.question}\nID: ${data.id}\n回复 /answer ${data.id} 你的回答`).catch(() => {});
    }
  };
  try {
    const msg = await runAgentTurn({ conversation: conv, content: message, attachments: [], emit, role: 'chat' });
    const text = String(msg?.content || '').trim();
    if (text) await sendTelegram(cfg, chatId, text);
  } catch (err) {
    await sendTelegram(cfg, chatId, `执行失败：${String(err?.message || err).slice(0, 1000)}`).catch(() => {});
  }
  // 审批提示里已包含 resolveApproval 调用需要；处理命令在下层
  return { resolveApproval, resolveQuestion, conversationId: conv.id };
}

async function handleMessage(cfg, chatId, text) {
  const key = String(chatId);
  let rt = chatRuntimes.get(key);
  if (!rt) { rt = { running: false, queue: [], convId: '' }; chatRuntimes.set(key, rt); }
  // 命令：批准/拒绝/回答
  const m = /^\/(approve|deny|answer)\s+(\S+)(?:\s+([\s\S]*))?$/.exec(String(text || '').trim());
  if (m) {
    const { resolveApproval } = await import('./approvals.js');
    const { resolveQuestion } = await import('./askuser.js');
    const map = await loadMap();
    const convId = map[key] || rt.convId || '';
    if (m[1] === 'answer') {
      const r = resolveQuestion(m[2], m[3] || '');
      await sendTelegram(cfg, chatId, r.ok ? '已提交回答' : '回答失败：' + r.message);
    } else {
      const r = resolveApproval(m[2], { decision: m[1] === 'approve' ? 'allow' : 'deny' }, { conversationId: convId });
      await sendTelegram(cfg, chatId, r.ok ? (m[1] === 'approve' ? '已批准' : '已拒绝') : '审批失败：' + r.message);
    }
    return;
  }
  rt.queue.push(String(text || ''));
  if (rt.running) return;
  rt.running = true;
  // 后台串行处理队列（不阻塞 polling）
  (async () => {
    try {
      while (rt.queue.length) {
        const next = rt.queue.shift();
        await runChatTurn(chatId, next, cfg);
      }
    } finally { rt.running = false; }
  })().catch(() => { rt.running = false; });
}

export async function startChannels() {
  await stopChannels();
  const cfg = loadConfig();
  const tg = cfg.channels?.telegram || {};
  if (!tg.enabled) return { telegram: { enabled: false } };
  if (!tg.botToken) return { telegram: { enabled: false, error: '缺少 botToken' } };
  const allowed = (Array.isArray(tg.allowedChatIds) ? tg.allowedChatIds : []).map(String);
  if (!allowed.length) return { telegram: { enabled: false, error: '为避免任意聊天触发，请配置 channels.telegram.allowedChatIds' } };
  const controller = new AbortController();
  const base = String(tg.apiBase || 'https://api.telegram.org').replace(/\/$/, '');
  const pollMs = Math.max(200, Math.min(60000, Number(tg.pollMs) || 3000));
  const rt = { controller, offset: 0, cfg: tg };
  runtime = rt;
  (async () => {
    while (!controller.signal.aborted) {
      try {
        const resp = await fetch(`${base}/bot${tg.botToken}/getUpdates?offset=${rt.offset}&timeout=0&allowed_updates=${encodeURIComponent(JSON.stringify(['message']))}`, { signal: controller.signal, headers: { 'Content-Type': 'application/json' } });
        if (!resp.ok) throw new Error('getUpdates HTTP ' + resp.status);
        const data = await resp.json();
        for (const u of Array.isArray(data?.result) ? data.result : []) {
          rt.offset = Math.max(rt.offset, Number(u.update_id || 0) + 1);
          const m = u.message;
          if (!m || typeof m.text !== 'string') continue;
          const chatId = String(m.chat?.id ?? '');
          if (!allowed.includes(chatId)) continue;
          try { await handleMessage(tg, chatId, m.text); } catch { /* ignore */ }
        }
      } catch (err) {
        if (controller.signal.aborted) break;
      }
      await sleep(pollMs);
    }
  })();
  return { telegram: { enabled: true, allowedChatIds: allowed, pollMs } };
}

export async function stopChannels() {
  if (runtime) { try { runtime.controller.abort(); } catch { /* ignore */ } runtime = null; }
  chatRuntimes.clear();
}

export function channelStatus() {
  const cfg = loadConfig();
  return { telegram: { enabled: Boolean(cfg.channels?.telegram?.enabled), configured: Boolean(cfg.channels?.telegram?.botToken), allowedChatIds: Array.isArray(cfg.channels?.telegram?.allowedChatIds) ? cfg.channels.telegram.allowedChatIds.map(String) : [], running: Boolean(runtime), offsets: runtime?.offset || 0 } };
}

/** 测试/内部：直接注入一条入站消息 */
export async function ingestMessage(chatId, text) {
  const cfg = loadConfig();
  const tg = cfg.channels?.telegram || {};
  await handleMessage(tg, chatId, text);
}
