// Edge / Chromium 浏览器运行环境：用于 PDF 生成与网页自动化
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const EDGE_CANDIDATES = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Google\\Chrome\\Application\\chrome.exe') : '',
  process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Microsoft\\Edge\\Application\\msedge.exe') : '',
].filter(Boolean);

export function findBrowserExecutable() {
  const env = process.env.DOC_AGENT_BROWSER_PATH || process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
  if (env && fs.existsSync(env)) return env;
  const candidates = [...EDGE_CANDIDATES];
  if (process.platform === 'linux') {
    candidates.push('/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/microsoft-edge', '/snap/bin/chromium');
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/Applications/Chromium.app/Contents/MacOS/Chromium');
  }
  // 兼容本机 Playwright Chromium 安装（不要求用户再装系统浏览器）
  try {
    const cache = path.join(process.env.HOME || '/root', '.cache', 'ms-playwright');
    for (const d of fs.readdirSync(cache).filter((x) => x.startsWith('chromium-')).sort().reverse()) {
      for (const sub of ['chrome-linux-arm64', 'chrome-linux', 'chrome-linux64']) candidates.push(path.join(cache, d, sub, 'chrome'));
    }
  } catch { /* ignore */ }
  for (const candidate of candidates) {
    try { if (fs.existsSync(candidate)) return candidate; } catch { /* ignore */ }
  }
  return null;
}

export function browserAvailable() {
  return Boolean(findBrowserExecutable());
}

/** 启动一个浏览器实例（自动寻找已安装的 Edge/Chrome） */
export async function launchBrowser({ headless = true, persistent = false, userDataDir } = {}) {
  const executablePath = findBrowserExecutable();
  if (!executablePath) {
    throw new Error('未找到 Edge / Chrome 浏览器。PDF 生成与网页自动化需要本机安装 Microsoft Edge 或 Google Chrome。');
  }
  const options = {
    headless,
    executablePath,
    args: ['--disable-blink-features=AutomationControlled', '--no-first-run', '--no-default-browser-check'],
  };
  if (persistent) {
    fs.mkdirSync(userDataDir, { recursive: true });
    return chromium.launchPersistentContext(userDataDir, {
      ...options,
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 1.5,
      locale: 'zh-CN',
      acceptDownloads: true,
    });
  }
  const browser = await chromium.launch(options);
  return browser;
}

let pdfBrowser = null;
let pdfBrowserPromise = null;

async function getPdfBrowser() {
  if (pdfBrowser && pdfBrowser.isConnected()) return pdfBrowser;
  if (pdfBrowser) {
    // 已崩溃/断开的旧实例：清掉引用后重建，避免永久返回僵死实例
    pdfBrowser = null;
    pdfBrowserPromise = null;
  }
  if (!pdfBrowserPromise) {
    pdfBrowserPromise = launchBrowser({ headless: true })
      .then((browser) => {
        if (!browser || !browser.isConnected()) {
          pdfBrowser = null;
          pdfBrowserPromise = null;
          throw new Error('PDF 浏览器启动后未保持连接');
        }
        pdfBrowser = browser;
        return browser;
      })
      .catch((err) => {
        pdfBrowser = null;
        pdfBrowserPromise = null;
        throw err;
      });
  }
  const browser = await pdfBrowserPromise;
  if (!browser || !browser.isConnected()) {
    pdfBrowser = null;
    pdfBrowserPromise = null;
    return getPdfBrowser();
  }
  return browser;
}

/** 把 HTML 渲染为 PDF 文件 */
export async function renderHtmlToPdf(html, outPath) {
  const browser = await getPdfBrowser();
  const page = await browser.newPage();
  try {
    await page.setContent(html, { waitUntil: 'networkidle', timeout: 45000 });
    await page.emulateMedia({ media: 'print' });
    await page.pdf({
      path: outPath,
      format: 'A4',
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: '<div></div>',
      footerTemplate:
        '<div style="width:100%;font-size:9px;color:#9ca3af;text-align:center;font-family:sans-serif;">第 <span class="pageNumber"></span> 页 / 共 <span class="totalPages"></span> 页</div>',
      margin: { top: '18mm', right: '16mm', bottom: '20mm', left: '16mm' },
    });
  } finally {
    await page.close().catch(() => {});
  }
}

export async function closePdfBrowser() {
  const browser = pdfBrowser;
  pdfBrowser = null;
  pdfBrowserPromise = null;
  if (browser) {
    await browser.close().catch(() => {});
  }
}
