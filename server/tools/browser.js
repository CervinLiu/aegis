// 浏览器自动化工具：用本机 Edge/Chrome 打开网页、读取页面、点击、填表、截图
import fs from 'node:fs/promises';
import path from 'node:path';
import { launchBrowser, findBrowserExecutable } from '../edge.js';
import { DATA_DIR, HttpError, fileInfo, formatBytes, resolveDataPath, toRelPath } from '../util.js';
import { assertPublicUrl } from '../net-guard.js';
import { auditLog } from '../p0/audit-log.js';
import { isTakeoverActive, takeoverInfo } from '../p0/takeover.js';

const PROFILE_DIR = path.join(DATA_DIR, 'browser-profile');
const SCREENSHOTS_ROOT = path.join(DATA_DIR, 'workspace', 'screenshots');
const INTERACTIVE_SELECTOR =
  'a[href], button, input:not([type="hidden"]):not([type="submit"]):not([type="button"]), textarea, select, [role="button"], [role="link"], [role="checkbox"], [role="radio"], [role="tab"], [contenteditable="true"], summary, [onclick], [onmousedown]';

/** @type {{context:any,page:any,headless:boolean,createdAt:number,lastUsed:number}|null} */
let session = null;
let launching = null;
// 会话生命周期串行锁（C22）：启动/切换 headless/关闭不会互相踩踏
let lifecycleChain = Promise.resolve();
// 页面操作串行队列（C22）：并发工具共享同一个 page，必须串行执行多步操作
let pageChain = Promise.resolve();

function withLifecycle(fn) {
  const run = lifecycleChain.then(fn, fn);
  lifecycleChain = run.then(() => undefined, () => undefined);
  return run;
}

/** 串行执行浏览器页面操作（供工具与 web_fetch 渲染兜底共用） */
export function runPageExclusive(fn) {
  const run = pageChain.then(fn, fn);
  pageChain = run.then(() => undefined, () => undefined);
  return run;
}

function browserMissingError() {
  return new HttpError(
    422,
    '未找到可用的 Edge/Chrome 浏览器。请在电脑上安装 Microsoft Edge 或 Google Chrome 后重试（本程序直接使用系统已安装的浏览器，不需要额外下载）。',
  );
}

async function createSession(headless) {
  if (!findBrowserExecutable()) throw browserMissingError();
  const context = await launchBrowser({ headless, persistent: true, userDataDir: PROFILE_DIR });
  // P1-1：浏览器重定向/子资源也必须做 SSRF 校验（阻塞私网/回环/元数据地址）
  try {
    await context.route('**/*', async (route) => {
      const rurl = route.request().url();
      if (/^https?:/i.test(rurl)) {
        try { await assertPublicUrl(rurl); } catch { await route.abort('blockedbyclient'); return; }
      }
      await route.continue();
    });
  } catch { /* older browser context without route */ }
  context.setDefaultTimeout(15000);
  context.setDefaultNavigationTimeout(45000);
  let page = context.pages()[0];
  if (!page) page = await context.newPage();
  // 固定视口，方便右侧内嵌浏览器画面按比例投屏与坐标映射
  try {
    await page.setViewportSize({ width: 1280, height: 800 });
  } catch {
    /* ignore */
  }
  const s = { context, page, headless, createdAt: Date.now(), lastUsed: Date.now() };

  // 用户在面板里点击链接/按钮打开新标签页时，自动切换到新页面（否则画面停在旧页，看起来"点了没反应"）
  const adoptPage = async (newPage) => {
    try {
      await newPage.waitForLoadState('domcontentloaded', { timeout: 5000 });
    } catch {
      /* ignore */
    }
    try {
      await newPage.setViewportSize({ width: 1280, height: 800 });
    } catch {
      /* ignore */
    }
    // 不自动抢走智能体正在操作的页面；新标签可通过 browser_tabs(action=switch) 切换
  };
  const watchPage = (p) => {
    try {
      p.on('close', () => {
        if (session === s && s.page === p) {
          const remaining = s.context.pages().filter((item) => !item.isClosed());
          if (remaining.length) s.page = remaining[remaining.length - 1];
        }
      });
    } catch {
      /* ignore */
    }
  };
  context.pages().forEach(watchPage);
  context.on('page', (newPage) => {
    watchPage(newPage);
    adoptPage(newPage);
  });

  context.on('close', () => {
    if (session === s) session = null;
  });
  session = s;
  return s;
}

async function ensureSession({ headless = true } = {}) {
  return withLifecycle(async () => {
    if (session) {
      if (session.headless !== headless) {
        await closeSessionInternal();
      } else {
        if (!session.page || session.page.isClosed()) {
          session.page = await session.context.newPage();
        }
        session.lastUsed = Date.now();
        return session;
      }
    }
    if (!launching) {
      launching = createSession(headless).finally(() => {
        launching = null;
      });
    }
    return launching;
  });
}

async function closeSessionInternal() {
  const s = session;
  session = null;
  launching = null;
  if (s?.context) {
    try {
      await s.context.close();
    } catch {
      /* ignore */
    }
  }
}

async function closeSession() {
  return withLifecycle(closeSessionInternal);
}

async function currentPage() {
  const s = await ensureSession({ headless: session?.headless ?? true });
  if (!s.page || s.page.isClosed()) s.page = await s.context.newPage();
  return s.page;
}

function clampInt(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function escapeQuotes(text) {
  return String(text).replace(/["\\]/g, '\\$&');
}

// ─────────────────────────────── 页面快照 ───────────────────────────────

async function takeSnapshot(page, { maxText = 6000 } = {}) {
  const data = await page.evaluate(
    ({ selector, maxText }) => {
      const visible = (el) => {
        try {
          const style = window.getComputedStyle(el);
          if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
          const rect = el.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0;
        } catch {
          return false;
        }
      };
      // 每次快照全量重打编号，清理上次残留（避免 DOM 重排后旧编号指向别的元素）
      document.querySelectorAll('[data-da-index]').forEach((node) => node.removeAttribute('data-da-index'));
      const all = Array.from(document.querySelectorAll(selector)).filter(visible);
      const items = all.slice(0, 150).map((el, index) => {
        el.setAttribute('data-da-index', String(index));
        const tag = el.tagName.toLowerCase();
        const type = (el.getAttribute('type') || '').toLowerCase();
        const rawText =
          el.innerText ||
          el.value ||
          el.getAttribute('aria-label') ||
          el.getAttribute('placeholder') ||
          el.getAttribute('title') ||
          '';
        const text = String(rawText).replace(/\s+/g, ' ').trim().slice(0, 90);
        const href = tag === 'a' ? String(el.getAttribute('href') || '').slice(0, 220) : '';
        const name = el.getAttribute('name') || '';
        const value =
          tag === 'input' || tag === 'textarea' || tag === 'select' ? String(el.value ?? '').slice(0, 60) : undefined;
        const checked = 'checked' in el ? Boolean(el.checked) : undefined;
        return { index, tag, type, text, href, name, value, checked };
      });
      const bodyText = document.body ? document.body.innerText : '';
      return {
        title: document.title,
        url: location.href,
        items,
        totalInteractive: all.length,
        bodyText: bodyText.replace(/\n{3,}/g, '\n\n').trim().slice(0, maxText),
      };
    },
    { selector: INTERACTIVE_SELECTOR, maxText },
  );

  const lines = [`页面标题：${data.title || '（无标题）'}`, `URL：${data.url}`, ''];
  if (data.items.length) {
    lines.push(`【可交互元素】共 ${data.totalInteractive} 个${data.totalInteractive > data.items.length ? `（仅列出前 ${data.items.length} 个）` : ''}`);
    for (const item of data.items) {
      const desc = [`[${item.index}]`, `<${item.tag}${item.type ? ` type=${item.type}` : ''}>`];
      if (item.text) desc.push(`"${item.text}"`);
      if (item.name) desc.push(`name=${item.name}`);
      if (item.href) desc.push(`href=${item.href}`);
      if (item.value) desc.push(`当前值="${item.value}"`);
      if (item.checked !== undefined) desc.push(item.checked ? '已勾选' : '未勾选');
      lines.push(desc.join(' '));
    }
  } else {
    lines.push('【可交互元素】没有找到可交互元素（页面可能是纯文本/图片）');
  }
  lines.push('');
  lines.push('【页面正文摘要】');
  lines.push(data.bodyText || '（页面正文为空）');
  return lines.join('\n');
}

async function pageBrief(page) {
  try {
    const info = await page.evaluate(() => ({ title: document.title, url: location.href }));
    return `当前页面：${info.title || '（无标题）'}（${info.url}）`;
  } catch {
    return '当前页面：无法读取（可能已关闭）';
  }
}

async function softenWait(page, ms = 800) {
  try {
    await page.waitForLoadState('domcontentloaded', { timeout: 5000 });
  } catch {
    /* ignore */
  }
  await page.waitForTimeout(ms).catch(() => {});
}

/** 通过编号/选择器/文字定位元素 */
async function resolveLocator(page, args) {
  if (args.index !== undefined && args.index !== null && args.index !== '') {
    const index = Number(args.index);
    if (!Number.isFinite(index)) throw new HttpError(400, 'index 必须是数字');
    return { locator: page.locator(`[data-da-index="${index}"]`).first(), desc: `页面元素 [${index}]` };
  }
  if (args.selector) {
    return { locator: page.locator(String(args.selector)).first(), desc: `选择器 ${args.selector}` };
  }
  if (args.text) {
    const text = String(args.text).trim();
    const found = await page.evaluate(
      ({ text, selector }) => {
        const visible = (el) => {
          try {
            const rect = el.getBoundingClientRect();
            const style = window.getComputedStyle(el);
            return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden';
          } catch {
            return false;
          }
        };
        const els = Array.from(document.querySelectorAll(selector)).filter(visible);
        const match = els.find((el) => {
          const t = (el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('placeholder') || '')
            .replace(/\s+/g, ' ')
            .trim();
          return t.includes(text);
        });
        if (!match) return null;
        const all = Array.from(document.querySelectorAll(selector)).filter(visible);
        const index = all.indexOf(match);
        match.setAttribute('data-da-index', String(index));
        return index;
      },
      { text, selector: INTERACTIVE_SELECTOR },
    );
    if (found === null) throw new HttpError(404, `页面上找不到包含"${text}"的可交互元素，请先 browser_snapshot 查看编号`);
    return { locator: page.locator(`[data-da-index="${found}"]`).first(), desc: `文字"${text}"（编号 ${found}）` };
  }
  throw new HttpError(400, '请提供 index（快照编号）、selector 或 text 之一来定位元素');
}

// ─────────────────────────────── 工具定义 ───────────────────────────────

const browserOpen = {
  name: 'browser_open',
  description:
    '用真实浏览器打开一个网页。浏览器在后台无头运行，画面会实时显示在界面右侧的「浏览器」面板中，用户可以随时用鼠标/键盘接管操作（登录、验证码等）。打开后会自动返回页面快照，包含可交互元素编号，供后续点击/填写。',
  parameters: {
    type: 'object',
    properties: {
      url: { type: 'string', description: '要打开的 http/https 网址' },
    },
    required: ['url'],
  },
  async execute(args = {}) {
    const url = String(args.url || '').trim();
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      throw new HttpError(400, `网址格式不正确：${url}`);
    }
    if (!['http:', 'https:'].includes(parsed.protocol)) throw new HttpError(400, '只支持 http/https 网址');
    await assertPublicUrl(url);
    // 统一无头运行：自动化浏览器始终投屏到右侧面板，不弹用户桌面窗口
    const s = await ensureSession({ headless: true });
    const page = s.page && !s.page.isClosed() ? s.page : await s.context.newPage();
    s.page = page;
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    } catch (err) {
      throw new HttpError(502, `打开网页失败：${err.message}`);
    }
    await softenWait(page, 1200);
    const snapshot = await takeSnapshot(page, { maxText: 5000 });
    return { ok: true, result: `已在后台浏览器打开网页（画面实时显示在界面右侧「浏览器」面板，用户可随时接管鼠标/键盘）\n\n${snapshot}` };
  },
};

const browserSnapshot = {
  name: 'browser_snapshot',
  description: '读取当前浏览器页面的快照：标题、URL、可交互元素（带编号）、正文摘要。操作页面前建议先调用。',
  parameters: {
    type: 'object',
    properties: {
      max_text: { type: 'number', description: '正文最多截取多少字符，默认 6000' },
    },
  },
  async execute(args = {}) {
    const page = await currentPage();
    const snapshot = await takeSnapshot(page, { maxText: clampInt(args.max_text, 500, 30000, 6000) });
    return { ok: true, result: snapshot };
  },
};

const browserClick = {
  name: 'browser_click',
  description: '点击页面元素。优先使用 browser_snapshot 返回的编号 index；也可用 CSS selector 或可见文字 text 定位。',
  parameters: {
    type: 'object',
    properties: {
      index: { type: 'number', description: '快照中的元素编号' },
      selector: { type: 'string', description: 'CSS 选择器（可选）' },
      text: { type: 'string', description: '元素上可见的文字（可选）' },
    },
  },
  async execute(args = {}) {
    const page = await currentPage();
    const { locator, desc } = await resolveLocator(page, args);
    try {
      await locator.click({ timeout: 15000 });
    } catch (err) {
      throw new HttpError(500, `点击失败（${desc}）：${err.message.split('\n')[0]}`);
    }
    await softenWait(page);
    return { ok: true, result: `已点击 ${desc}。${await pageBrief(page)}（如需查看新页面内容请调用 browser_snapshot）` };
  },
};

const browserFill = {
  name: 'browser_fill',
  description: '在输入框/文本域/可编辑区域中填写内容（会覆盖原有内容）。用编号 index、selector 或文字 text 定位。',
  parameters: {
    type: 'object',
    properties: {
      index: { type: 'number', description: '快照中的元素编号' },
      selector: { type: 'string', description: 'CSS 选择器（可选）' },
      text: { type: 'string', description: '输入框的占位文字/标签文字（可选）' },
      value: { type: 'string', description: '要填写的内容' },
    },
    required: ['value'],
  },
  async execute(args = {}) {
    const page = await currentPage();
    const { locator, desc } = await resolveLocator(page, args);
    try {
      const tagName = await locator.evaluate((el) => el.tagName.toLowerCase());
      if (tagName === 'select') {
        await locator.selectOption(String(args.value ?? ''));
      } else {
        await locator.fill(String(args.value ?? ''), { timeout: 15000 });
      }
    } catch (err) {
      throw new HttpError(500, `填写失败（${desc}）：${err.message.split('\n')[0]}`);
    }
    await page.waitForTimeout(200).catch(() => {});
    return { ok: true, result: `已填写 ${desc}：${String(args.value ?? '').slice(0, 100)}` };
  },
};

const browserSelect = {
  name: 'browser_select',
  description: '选择下拉框（select）的选项，按 value 或可见文字匹配。',
  parameters: {
    type: 'object',
    properties: {
      index: { type: 'number', description: '快照中的元素编号' },
      selector: { type: 'string', description: 'CSS 选择器（可选）' },
      value: { type: 'string', description: '选项的 value 或可见文字' },
    },
    required: ['value'],
  },
  async execute(args = {}) {
    const page = await currentPage();
    const { locator, desc } = await resolveLocator(page, args);
    try {
      await locator.selectOption({ label: String(args.value ?? '') }).catch(async () => {
        await locator.selectOption(String(args.value ?? ''));
      });
    } catch (err) {
      throw new HttpError(500, `选择失败（${desc}）：${err.message.split('\n')[0]}`);
    }
    return { ok: true, result: `已选择 ${desc}：${args.value}` };
  },
};

const browserPress = {
  name: 'browser_press',
  description: '在页面上按键，如 Enter、Escape、PageDown、Control+A，用于提交搜索/翻页/关闭弹窗。',
  parameters: {
    type: 'object',
    properties: { key: { type: 'string', description: '按键名称，如 Enter / Escape / PageDown / Control+Enter' } },
    required: ['key'],
  },
  async execute(args = {}) {
    const page = await currentPage();
    const key = String(args.key || '').trim();
    if (!key) throw new HttpError(400, '请提供按键');
    try {
      await page.keyboard.press(key);
    } catch (err) {
      throw new HttpError(500, `按键失败：${err.message}`);
    }
    await softenWait(page, 600);
    return { ok: true, result: `已按下 ${key}。${await pageBrief(page)}` };
  },
};

const browserExtract = {
  name: 'browser_extract',
  description: '提取页面上某个元素的内容（文字或属性）。不传 selector 时提取整个页面正文。适合从列表/表格/公告中收集数据。',
  parameters: {
    type: 'object',
    properties: {
      selector: { type: 'string', description: 'CSS 选择器（可选）；不传则提取整页正文' },
      attribute: { type: 'string', description: '要读取的属性名（如 href/src），不传则返回文字' },
      max_chars: { type: 'number', description: '最多返回多少字符，默认 10000' },
    },
  },
  async execute(args = {}) {
    const page = await currentPage();
    const maxChars = clampInt(args.max_chars, 500, 50000, 10000);
    let content;
    try {
      if (args.selector) {
        const locator = page.locator(String(args.selector));
        const count = await locator.count();
        if (!count) throw new HttpError(404, `没有找到匹配元素：${args.selector}`);
        const limit = Math.min(count, 60);
        const parts = [];
        for (let i = 0; i < limit; i += 1) {
          const item = locator.nth(i);
          if (args.attribute) {
            parts.push(String((await item.getAttribute(String(args.attribute))) ?? ''));
          } else {
            parts.push((await item.innerText().catch(() => '')).trim());
          }
        }
        content = parts.filter(Boolean).join('\n---\n');
      } else {
        content = await page.evaluate(() => document.body?.innerText || '');
      }
    } catch (err) {
      if (err instanceof HttpError) throw err;
      throw new HttpError(500, `提取失败：${err.message}`);
    }
    const clipped = content.length > maxChars ? `${content.slice(0, maxChars)}\n…（已截断，共 ${content.length} 字）` : content;
    return { ok: true, result: `提取内容：\n${clipped || '（空）'}` };
  },
};

const browserEvaluate = {
  name: 'browser_evaluate',
  description:
    '在页面上下文中执行一段 JavaScript 表达式并返回结果。用于页面复杂或需要读取特定数据时。表达式示例：document.querySelectorAll("h3").length。请只做读取和必要操作，不要执行危险代码。',
  parameters: {
    type: 'object',
    properties: {
      script: { type: 'string', description: '要执行的 JavaScript 表达式（字符串）' },
      max_chars: { type: 'number', description: '结果最多返回多少字符，默认 8000' },
    },
    required: ['script'],
  },
  async execute(args = {}) {
    const page = await currentPage();
    const script = String(args.script || '').trim();
    if (!script) throw new HttpError(400, '请提供 script');
    if (script.length > 20000) throw new HttpError(400, '脚本过长');
    const maxChars = clampInt(args.max_chars, 500, 30000, 8000);
    let result;
    try {
      result = await page.evaluate(script);
    } catch (err) {
      throw new HttpError(500, `执行脚本失败：${err.message.split('\n')[0]}`);
    }
    let text;
    try {
      text = typeof result === 'string' ? result : JSON.stringify(result, null, 2);
    } catch {
      text = String(result);
    }
    if (text && text.length > maxChars) text = `${text.slice(0, maxChars)}\n…（已截断）`;
    return { ok: true, result: `脚本执行结果：\n${text}` };
  },
};

const browserScreenshot = {
  name: 'browser_screenshot',
  description: '给当前页面截图，保存到 workspace/screenshots/ 并返回文件，用户可在对话中预览图片。',
  parameters: {
    type: 'object',
    properties: { full_page: { type: 'boolean', description: '是否截取整页（默认只截可视区域）' } },
  },
  async execute(args = {}) {
    const page = await currentPage();
    await fs.mkdir(SCREENSHOTS_ROOT, { recursive: true });
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const name = `截图-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}.png`;
    const abs = path.join(SCREENSHOTS_ROOT, name);
    try {
      await page.screenshot({ path: abs, fullPage: Boolean(args.full_page) });
    } catch (err) {
      throw new HttpError(500, `截图失败：${err.message}`);
    }
    const info = fileInfo(abs);
    return {
      ok: true,
      result: `已截图：${info.path}（${formatBytes(info.size)}），可在对话中预览。`,
      files: [{ path: info.path, name: info.name, size: info.size }],
    };
  },
};

const browserClose = {
  name: 'browser_close',
  description: '关闭浏览器（任务完成后可调用，释放内存；不调用也会在闲置后自动关闭）。',
  parameters: { type: 'object', properties: {} },
  async execute() {
    await closeSession();
    return { ok: true, result: '浏览器已关闭' };
  },
};

const browserStatusTool = {
  name: 'browser_status',
  description: '查看浏览器当前状态（是否打开、当前网址、画面是否显示在右侧面板）。',
  parameters: { type: 'object', properties: {} },
  async execute() {
    if (!session) return { ok: true, result: '浏览器未打开' };
    return {
      ok: true,
      result: `浏览器已打开（画面投屏到界面右侧浏览器面板）；${await pageBrief(session.page)}；已运行 ${Math.round((Date.now() - session.createdAt) / 1000)} 秒`,
    };
  },
};

export function getBrowserSessionInfo() {
  if (!session) return { open: false };
  return { open: true, headless: session.headless, startedAt: session.createdAt };
}

export async function closeBrowserSession() {
  await closeSession();
}

/* ─────────────── 供内嵌浏览器面板使用（右侧实时画面 + 用户接管） ─────────────── */

/** 获取当前浏览器会话（可能为 null） */
export function getBrowserSession() {
  return session;
}

/** 确保浏览器已启动（无头），并返回会话 */
export async function ensureBrowserSession() {
  const s = await ensureSession({ headless: true });
  s.lastUsed = Date.now();
  return s;
}

/** 当前浏览器状态（含标题、URL、视口尺寸） */
export async function getBrowserStatus() {
  const s = session;
  if (!s) return { open: false };
  const page = s.page && !s.page.isClosed() ? s.page : null;
  if (!page) return { open: false };
  let title = '';
  try {
    title = await page.title();
  } catch {
    /* ignore */
  }
  const vp = page.viewportSize() || { width: 1280, height: 800 };
  return { open: true, headless: s.headless, url: page.url(), title, width: vp.width, height: vp.height };
}

/** 打开内嵌浏览器（给界面「打开浏览器」按钮用） */
export async function openEmbeddedBrowser(url = 'about:blank') {
  const s = await ensureBrowserSession();
  let page = s.page && !s.page.isClosed() ? s.page : await s.context.newPage();
  s.page = page;
  if (url && url !== 'about:blank') {
    await assertPublicUrl(url);
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    } catch (err) {
      throw new HttpError(502, `打开网页失败：${err.message}`);
    }
    await softenWait(page, 500);
  }
  s.lastUsed = Date.now();
  return getBrowserStatus();
}

/** 地址栏导航 */
export async function navigateBrowserPage(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new HttpError(400, `网址格式不正确：${url}`);
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new HttpError(400, '只支持 http/https 网址');
  parsed = await assertPublicUrl(parsed.href);
  const s = await ensureBrowserSession();
  const page = s.page && !s.page.isClosed() ? s.page : await s.context.newPage();
  s.page = page;
  try {
    await page.goto(parsed.href, { waitUntil: 'domcontentloaded', timeout: 45000 });
  } catch (err) {
    throw new HttpError(502, `打开网页失败：${err.message}`);
  }
  await softenWait(page, 500);
  s.lastUsed = Date.now();
  return getBrowserStatus();
}

export async function browserGoBack() {
  const s = session;
  if (!s?.page || s.page.isClosed()) throw new HttpError(400, '浏览器尚未打开');
  await s.page.goBack({ waitUntil: 'domcontentloaded', timeout: 20000 }).catch(() => {});
  return getBrowserStatus();
}

export async function browserReload() {
  const s = session;
  if (!s?.page || s.page.isClosed()) throw new HttpError(400, '浏览器尚未打开');
  await s.page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
  return getBrowserStatus();
}

// 闲置 20 分钟自动关闭，避免浏览器长期占用内存
const idleTimer = setInterval(() => {
  if (session && Date.now() - session.lastUsed > 20 * 60 * 1000) {
    closeSession().catch(() => {});
  }
}, 5 * 60 * 1000);
idleTimer.unref?.();


const browserWait = {
  name: 'browser_wait',
  description: '等待条件满足后再继续：等待元素出现/可见（selector）、等待页面出现文字（text）、或等待页面加载完成。用于提升自动化可靠性。',
  parameters: {
    type: 'object',
    properties: {
      selector: { type: 'string', description: 'CSS 选择器（可选）' },
      text: { type: 'string', description: '等待页面包含的文字（可选）' },
      state: { type: 'string', description: '元素状态：visible/hidden/attached/detached' },
      timeout: { type: 'number', description: '超时毫秒（默认 15000，最大 60000）' },
    },
  },
  async execute(args = {}) {
    const page = await currentPage();
    const timeout = Math.min(60000, Math.max(1000, Number(args.timeout) || 15000));
    if (args.selector) {
      await page.waitForSelector(String(args.selector), { state: args.state || 'visible', timeout });
    } else if (args.text) {
      await page.waitForFunction((t) => document.body && document.body.innerText.includes(t), String(args.text), { timeout });
    } else {
      await page.waitForLoadState('networkidle', { timeout }).catch(() => page.waitForLoadState('domcontentloaded', { timeout }).catch(() => {}));
    }
    await softenWait(page, 300);
    return { ok: true, result: '等待完成；' + await pageBrief(page) };
  },
};

const browserUpload = {
  name: 'browser_upload',
  description: '给页面文件输入框上传本地文件（工作目录/uploads 或 workspace 内的文件）。',
  parameters: {
    type: 'object',
    properties: {
      selector: { type: 'string', description: '文件输入框 CSS 选择器（input[type=file]）' },
      index: { type: 'number', description: '或用页面元素编号' },
      files: { type: 'array', items: { type: 'string' }, description: '文件相对路径数组' },
    },
    required: ['files'],
  },
  async execute(args = {}) {
    const page = await currentPage();
    const { locator, desc } = await resolveLocator(page, args);
    const files = (Array.isArray(args.files) ? args.files : []).map((rel) => {
      const abs = resolveDataPath(String(rel), { mustExist: true });
      const r = toRelPath(abs);
      if (!r.startsWith('uploads/') && !r.startsWith('workspace/')) throw new HttpError(400, '只允许上传工作目录内的文件：' + r);
      return abs;
    });
    if (!files.length) throw new HttpError(400, '缺少 files');
    await locator.setInputFiles(files);
    await page.waitForTimeout(300).catch(() => {});
    return { ok: true, result: `已向 ${desc} 上传 ${files.length} 个文件：${files.map((f) => path.basename(f)).join('、')}` };
  },
};

const browserDownload = {
  name: 'browser_download',
  description: '点击页面元素触发下载，并等待下载完成保存到 workspace/downloads/，返回文件路径。',
  parameters: {
    type: 'object',
    properties: {
      selector: { type: 'string' },
      index: { type: 'number' },
      text: { type: 'string' },
      timeout: { type: 'number', description: '下载等待超时毫秒（默认 60000）' },
    },
  },
  async execute(args = {}) {
    const page = await currentPage();
    const downloadRoot = path.join(DATA_DIR, 'workspace', 'downloads');
    await fs.mkdir(downloadRoot, { recursive: true });
    const timeout = Math.min(300000, Math.max(5000, Number(args.timeout) || 60000));
    const downloadPromise = page.waitForEvent('download', { timeout });
    downloadPromise.catch(() => {});
    const { locator, desc } = await resolveLocator(page, args);
    await locator.click();
    const download = await downloadPromise;
    const suggested = String(download.suggestedFilename() || 'download.bin').replace(/[\\/:*?"<>|]/g, '_');
    const abs = path.join(downloadRoot, `${Date.now().toString(36)}-${suggested}`);
    await download.saveAs(abs);
    const info = fileInfo(abs);
    return { ok: true, result: `已下载（${desc}）：${info.path}（${formatBytes(info.size)}）`, files: [{ path: info.path, name: info.name, size: info.size }] };
  },
};

const browserTabs = {
  name: 'browser_tabs',
  description: '管理浏览器标签页：list 列出、new 新建、switch 切换、close 关闭。用于处理点击后新开标签/窗口的网页。',
  parameters: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: ['list', 'new', 'switch', 'close'] },
      index: { type: 'number', description: 'switch/close 的标签序号（从 0 开始）' },
      url: { type: 'string', description: 'new 时可指定网址' },
    },
  },
  async execute(args = {}) {
    const s = await ensureSession();
    const action = String(args.action || 'list');
    const pages = s.context.pages().filter((p) => !p.isClosed());
    if (action === 'list') {
      const rows = [];
      for (let i = 0; i < pages.length; i += 1) {
        let title = '';
        let url = '';
        try { title = await pages[i].title(); url = pages[i].url(); } catch { /* ignore */ }
        rows.push({ index: i, title, url, active: pages[i] === s.page });
      }
      return { ok: true, result: rows.map((r) => `[${r.index}]${r.active ? ' *' : ''} ${r.title || '（无标题）'} - ${r.url}`).join('\n') || '没有标签页', tabs: rows };
    }
    if (action === 'new') {
      const page = await s.context.newPage();
      await page.setViewportSize({ width: 1280, height: 800 }).catch(() => {});
      if (args.url) {
        await assertPublicUrl(String(args.url));
        await page.goto(String(args.url), { waitUntil: 'domcontentloaded', timeout: 45000 });
      }
      s.page = page;
      return { ok: true, result: '已新建标签页：' + await pageBrief(page) };
    }
    const index = Number(args.index);
    if (!Number.isInteger(index) || index < 0 || index >= pages.length) throw new HttpError(400, '标签序号无效');
    if (action === 'switch') {
      s.page = pages[index];
      await softenWait(s.page, 200);
      return { ok: true, result: '已切换到标签 ' + index + '：' + await pageBrief(s.page) };
    }
    if (action === 'close') {
      if (pages.length <= 1) throw new HttpError(400, '不能关闭最后一个标签页');
      await pages[index].close();
      const rest = s.context.pages().filter((p) => !p.isClosed());
      s.page = rest[rest.length - 1] || null;
      return { ok: true, result: '已关闭标签 ' + index + '，剩余 ' + rest.length + ' 个' };
    }
    throw new HttpError(400, '不支持的 action');
  },
};

const browserTools = [
  browserOpen,
  browserSnapshot,
  browserClick,
  browserFill,
  browserSelect,
  browserPress,
  browserExtract,
  browserEvaluate,
  browserScreenshot,
  browserStatusTool,
  browserWait,
  browserUpload,
  browserDownload,
  browserTabs,
  browserClose,
];

// 所有浏览器工具统一串行执行（同一 page 不可并发多步操作）；并写入审计日志（文本/脚本字段脱敏）
export default browserTools.map((tool) => ({
  ...tool,
  async execute(args = {}, context = {}) {
    const startedAt = Date.now();
    // 人工接管互斥（P0）：人工正在操作浏览器面板时，智能体不得并发输入/导航
    if (isTakeoverActive('browser')) {
      const info = takeoverInfo('browser');
      auditLog('browser_tool_blocked_takeover', { tool: tool.name, reason: info?.reason || '人工接管' }, { source: 'browser' });
      return { ok: false, result: `人工接管浏览器中（剩余约 ${Math.ceil((info?.remainingMs || 0) / 1000)}s，原因：${info?.reason || '人工操作'}），智能体暂停浏览器操作；请等待接管结束或调用 takeover_release(kind="browser") 释放。` };
    }
    try {
      const outcome = await runPageExclusive(() => tool.execute(args, context));
      auditLog('browser_tool', {
        tool: tool.name,
        args: { url: args.url, selector: args.selector, index: args.index, action: args.action, text: args.text, script: args.script, key: args.key },
        ok: outcome?.ok !== false,
        durationMs: Date.now() - startedAt,
      }, { source: 'browser' });
      return outcome;
    } catch (err) {
      auditLog('browser_tool', { tool: tool.name, args: { url: args.url, selector: args.selector, action: args.action }, ok: false, error: String(err?.message || err).slice(0, 200), durationMs: Date.now() - startedAt }, { source: 'browser' });
      throw err;
    }
  },
}));
