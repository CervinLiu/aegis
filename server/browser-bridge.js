// 内嵌浏览器桥：通过 WebSocket 把无头浏览器的实时画面（CDP screencast）推给界面右侧面板，
// 并把用户的鼠标/键盘/滚轮/导航操作转发给浏览器，实现"界面里的小浏览器 + 随时人工接管"。
import { auditLog } from './p0/audit-log.js';
import { acquireTakeover, snapshotTakeover } from './p0/takeover.js';
import { WebSocketServer } from 'ws';
import { isWsRequestAllowed } from './security.js';
import { isEmergencyStopped } from './p0/computer.js';
import {
  browserGoBack,
  browserReload,
  getBrowserSession,
  getBrowserStatus,
  navigateBrowserPage,
} from './tools/browser.js';

/** @type {import('ws').WebSocketServer|null} */
let wss = null;
/** @type {Set<import('ws').WebSocket>} */
const clients = new Set();

let cdp = null;
let cdpPage = null;
let screencastActive = false;
let lastFrameAt = 0;
let pollTimer = null;
let lastStatusKey = '';

const KEY_CODES = {
  Enter: { code: 'Enter', vk: 13 },
  Escape: { code: 'Escape', vk: 27 },
  Tab: { code: 'Tab', vk: 9 },
  Backspace: { code: 'Backspace', vk: 8 },
  Delete: { code: 'Delete', vk: 46 },
  ArrowLeft: { code: 'ArrowLeft', vk: 37 },
  ArrowUp: { code: 'ArrowUp', vk: 38 },
  ArrowRight: { code: 'ArrowRight', vk: 39 },
  ArrowDown: { code: 'ArrowDown', vk: 40 },
  Home: { code: 'Home', vk: 36 },
  End: { code: 'End', vk: 35 },
  PageUp: { code: 'PageUp', vk: 33 },
  PageDown: { code: 'PageDown', vk: 34 },
  ' ': { code: 'Space', vk: 32 },
};

function send(ws, obj) {
  try {
    if (ws.readyState === 1) ws.send(JSON.stringify(obj));
  } catch {
    /* ignore */
  }
}

function broadcast(obj) {
  const text = JSON.stringify(obj);
  for (const ws of clients) {
    try {
      if (ws.readyState === 1) ws.send(text);
    } catch {
      /* ignore */
    }
  }
}

async function collectStatus() {
  try {
    return await getBrowserStatus();
  } catch {
    return { open: false };
  }
}

async function broadcastStatus(force = false) {
  const status = await collectStatus();
  const key = `${status.open}|${status.url || ''}|${status.title || ''}`;
  if (!force && key === lastStatusKey) return;
  lastStatusKey = key;
  if (status.open) broadcast({ type: 'status', ...status });
  else broadcast({ type: 'status', open: false });
}

async function stopScreencast() {
  const current = cdp;
  screencastActive = false;
  if (current) {
    try {
      await current.send('Page.stopScreencast');
    } catch {
      /* ignore */
    }
  }
}

async function resetCdp() {
  await stopScreencast();
  const current = cdp;
  cdp = null;
  cdpPage = null;
  if (current) {
    try {
      await current.detach();
    } catch {
      /* ignore */
    }
  }
}

async function ensureCdp() {
  const session = getBrowserSession();
  if (!session) return null;
  const page = session.page && !session.page.isClosed() ? session.page : null;
  if (!page) return null;
  if (cdp && cdpPage === page) return cdp;
  await resetCdp();
  cdpPage = page;
  try {
    cdp = await session.context.newCDPSession(page);
    cdp.on('Page.screencastFrame', async (event) => {
      try {
        await cdp.send('Page.screencastFrameAck', { sessionId: event.sessionId });
      } catch {
        /* ignore */
      }
      const now = Date.now();
      if (now - lastFrameAt < 60) return; // 约 15fps 上限，降低带宽占用
      lastFrameAt = now;
      const width = event.metadata?.deviceWidth || page.viewportSize()?.width || 1280;
      const height = event.metadata?.deviceHeight || page.viewportSize()?.height || 800;
      broadcast({ type: 'frame', data: event.data, mime: 'image/jpeg', width, height });
    });
    cdp.on('Page.frameNavigated', () => {
      broadcastStatus().catch(() => {});
    });
    await cdp.send('Page.enable');
  } catch {
    cdp = null;
    cdpPage = null;
    return null;
  }
  return cdp;
}

async function startScreencast() {
  if (screencastActive) return;
  const current = await ensureCdp();
  if (!current) return;
  try {
    await current.send('Page.startScreencast', {
      format: 'jpeg',
      quality: 82,
      maxWidth: 1920,
      maxHeight: 1200,
      everyNthFrame: 1,
    });
    screencastActive = true;
  } catch {
    screencastActive = false;
  }
}

async function tick() {
  if (!clients.size) {
    if (screencastActive) await stopScreencast();
    return;
  }
  const status = await collectStatus();
  const session = getBrowserSession();
  const page = session?.page;
  if (!status.open) {
    if (screencastActive || cdp) await resetCdp();
    await broadcastStatus();
    return;
  }
  if (cdp && cdpPage !== page) await resetCdp();
  await broadcastStatus();
  await startScreencast();
}

function modifiersOf(msg) {
  return (msg.ctrl ? 2 : 0) | (msg.alt ? 1 : 0) | (msg.meta ? 4 : 0) | (msg.shift ? 8 : 0);
}

async function dispatchMouse(current, msg, viewport) {
  const x = Math.max(0, Math.min(1, Number(msg.x) || 0)) * viewport.width;
  const y = Math.max(0, Math.min(1, Number(msg.y) || 0)) * viewport.height;
  const type = msg.event === 'down' ? 'mousePressed' : msg.event === 'up' ? 'mouseReleased' : 'mouseMoved';
  const button = msg.button === 'right' ? 'right' : msg.button === 'middle' ? 'middle' : 'left';
  const buttonMask = button === 'right' ? 2 : button === 'middle' ? 4 : 1;
  const params = {
    type,
    x,
    y,
    modifiers: modifiersOf(msg),
    clickCount: type === 'mouseMoved' ? 0 : Number(msg.clickCount) || 1,
  };
  if (type === 'mouseMoved') {
    params.button = 'none';
    params.buttons = Number(msg.buttons) || 0;
  } else {
    params.button = button;
    params.buttons = type === 'mousePressed' ? buttonMask : 0;
  }
  await current.send('Input.dispatchMouseEvent', params);
}

async function dispatchWheel(current, msg, viewport) {
  const x = Math.max(0, Math.min(1, Number(msg.x) || 0.5)) * viewport.width;
  const y = Math.max(0, Math.min(1, Number(msg.y) || 0.5)) * viewport.height;
  await current.send('Input.dispatchMouseEvent', {
    type: 'mouseWheel',
    x,
    y,
    deltaX: Number(msg.deltaX) || 0,
    deltaY: Number(msg.deltaY) || 0,
    modifiers: modifiersOf(msg),
  });
}

async function dispatchKey(current, msg) {
  const key = String(msg.key || '');
  if (!key) return;
  const modifiers = modifiersOf(msg);
  let info = KEY_CODES[key];
  if (!info && /^[a-zA-Z]$/.test(key)) info = { code: `Key${key.toUpperCase()}`, vk: key.toUpperCase().charCodeAt(0) };
  if (!info && /^[0-9]$/.test(key)) info = { code: `Digit${key}`, vk: key.charCodeAt(0) };
  if (!info) info = { code: key, vk: 0 };
  const base = {
    key,
    code: info.code,
    windowsVirtualKeyCode: info.vk,
    nativeVirtualKeyCode: info.vk,
    modifiers,
  };
  // 可打印字符需要带 text 才会真正输入
  if (key.length === 1 && !(modifiers & (2 | 1 | 4))) {
    base.text = key;
    base.unmodifiedText = key;
  }
  await current.send('Input.dispatchKeyEvent', { type: 'keyDown', ...base });
  await current.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
}

async function handleClientMessage(ws, raw) {
  let msg;
  try {
    msg = JSON.parse(raw.toString());
  } catch {
    return;
  }
  if (!msg || typeof msg !== 'object') return;
  const msgType = String(msg.type || '');
  // 审计日志（C31）：WS 人工接管操作（鼠标移动高频，仅记录按下/抬起；text/script 自动脱敏）
  const logWs = (extra = {}) => {
    if (msgType === 'mouse' && msg.event === 'move') return;
    auditLog('browser_ws', {
      type: msgType,
      event: msg.event,
      x: msg.x, y: msg.y, button: msg.button, key: msg.key, text: msg.text,
      url: msg.url ? String(msg.url).slice(0, 300) : undefined,
      deltaX: msg.deltaX, deltaY: msg.deltaY,
      ...extra,
    }, { source: 'browser-ws' });
  };
  try {
    if (isEmergencyStopped() && ['navigate', 'back', 'reload', 'mouse', 'wheel', 'key', 'text'].includes(msg.type)) {
      logWs({ blocked: true, reason: 'emergency_stop' });
      send(ws, { type: 'error', message: '已触发急停，浏览器操作被阻止' });
      return;
    }
    // 人工接管：浏览器面板的人工输入会占用接管锁，期间智能体浏览器工具被阻止（P0）
    if (['navigate', 'back', 'reload', 'mouse', 'wheel', 'key', 'text'].includes(msg.type)) {
      acquireTakeover('browser', { ttlMs: 20000, reason: '浏览器面板人工操作', by: 'browser_ws', source: 'browser-ws' });
      snapshotTakeover();
    }
    if (msg.type === 'navigate') {
      logWs();
      await navigateBrowserPage(String(msg.url || '').trim());
      await broadcastStatus(true);
      return;
    }
    if (msg.type === 'back') {
      logWs();
      await browserGoBack();
      await broadcastStatus(true);
      return;
    }
    if (msg.type === 'reload') {
      logWs();
      await browserReload();
      await broadcastStatus(true);
      return;
    }
    const current = await ensureCdp();
    const session = getBrowserSession();
    if (!current || !session?.page) {
      logWs({ ok: false, error: 'not_open' });
      send(ws, { type: 'error', message: '浏览器尚未打开' });
      return;
    }
    if (!['mouse', 'wheel', 'key', 'text'].includes(msg.type)) {
      // 状态查询等非操作消息不刷审计日志
    } else logWs();
    const viewport = session.page.viewportSize() || { width: 1280, height: 800 };
    if (msg.type === 'mouse') await dispatchMouse(current, msg, viewport);
    else if (msg.type === 'wheel') await dispatchWheel(current, msg, viewport);
    else if (msg.type === 'key') await dispatchKey(current, msg);
    else if (msg.type === 'text') {
      await current.send('Input.insertText', { text: String(msg.text || '').slice(0, 2000) });
    }
  } catch (err) {
    logWs({ ok: false, error: String(err?.message || err).slice(0, 200) });
    send(ws, { type: 'error', message: err?.message || '浏览器操作失败' });
  }
}

/** 把 WebSocket 服务挂到现有 HTTP 服务上（路径 /ws/browser） */
export function attachBrowserWebSocket(server) {
  if (wss) return wss;
  wss = new WebSocketServer({
    server,
    path: '/ws/browser',
    verifyClient: (info, done) => {
      if (isWsRequestAllowed(info.req)) done(true);
      else done(false, 401, 'Unauthorized');
    },
  });
  wss.on('connection', async (ws) => {
    clients.add(ws);
    try {
      ws.send(JSON.stringify({ type: 'status', ...(await collectStatus()) }));
    } catch {
      /* ignore */
    }
    if (clients.size === 1) await startScreencast();
    ws.on('message', (raw) => handleClientMessage(ws, raw));
    ws.on('close', async () => {
      clients.delete(ws);
      if (!clients.size) await resetCdp();
    });
    ws.on('error', () => {
      clients.delete(ws);
    });
  });
  pollTimer = setInterval(() => {
    tick().catch(() => {});
  }, 1000);
  pollTimer.unref?.();
  return wss;
}

/** 关闭 WebSocket 与投屏（进程退出时调用） */
export async function closeBrowserBridge() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  for (const ws of clients) {
    try {
      ws.close();
    } catch {
      /* ignore */
    }
  }
  clients.clear();
  await resetCdp();
  if (wss) {
    try {
      wss.close();
    } catch {
      /* ignore */
    }
    wss = null;
  }
}

/** 供测试/调试：当前是否有面板在观看 */
export function getBrowserViewerCount() {
  return clients.size;
}
