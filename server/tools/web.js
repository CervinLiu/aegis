// 网页工具：抓取网页正文、搜索网页
import * as cheerio from 'cheerio';
import iconv from 'iconv-lite';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readability } from '@mozilla/readability';
import { parseHTML } from 'linkedom';
import { loadConfig } from '../config.js';
import { DATA_DIR, HttpError } from '../util.js';
import { assertPublicUrl, fetchWithRedirectGuard } from '../net-guard.js';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36 Edg/134.0.0.0';
const HEADERS = {
  'User-Agent': UA,
  'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
};

function assertHttpUrl(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new HttpError(400, `网址格式不正确：${url}`);
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new HttpError(400, '只支持 http/https 网址');
  return parsed;
}

function decodeBody(buffer, contentType) {
  const ct = String(contentType || '');
  let charset = ct.match(/charset=([\w-]+)/i)?.[1];
  const head = buffer.slice(0, 4096).toString('latin1');
  if (!charset) charset = head.match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1];
  if (!charset) charset = head.match(/<meta[^>]+content=["'][^"']*charset=([\w-]+)/i)?.[1];
  charset = (charset || 'utf-8').toLowerCase();
  if (charset === 'gb2312' || charset === 'gbk' || charset === 'gb18030') {
    try {
      return iconv.decode(buffer, 'gb18030');
    } catch {
      return buffer.toString('utf8');
    }
  }
  return buffer.toString('utf8');
}

const SKIP_TAGS = new Set(['script', 'style', 'noscript', 'svg', 'canvas', 'iframe', 'template', 'button']);
const BLOCK_TAGS = new Set([
  'p', 'div', 'section', 'article', 'header', 'footer', 'nav', 'main', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'li', 'tr', 'blockquote', 'pre', 'table', 'ul', 'ol', 'br', 'hr', 'td', 'th', 'dt', 'dd',
]);

/** 把 HTML 转成保留段落结构的纯文本 */
function htmlToText($, root) {
  const parts = [];
  const walk = (node) => {
    if (node.type === 'text') {
      const data = node.data || '';
      parts.push(data.replace(/\s+/g, ' '));
      return;
    }
    if (node.type !== 'tag') return;
    const tag = (node.name || '').toLowerCase();
    if (SKIP_TAGS.has(tag)) return;
    const isBlock = BLOCK_TAGS.has(tag);
    if (isBlock) parts.push('\n');
    if (tag === 'li') parts.push('- ');
    if (tag === 'br') parts.push('\n');
    if (tag === 'hr') parts.push('\n---\n');
    $(node)
      .contents()
      .each((_, child) => walk(child));
    if (isBlock) parts.push('\n');
  };
  walk(root);
  return parts
    .join('')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 把 HTML 转成保留链接的 Markdown（标题/段落/列表/外链/代码/图片 alt），供研究与引用使用 */
export function htmlToMarkdown($, root, baseUrl) {
  const SKIP = new Set(['script', 'style', 'noscript', 'svg', 'canvas', 'template', 'iframe', 'button', 'form', 'nav', 'header', 'footer', 'aside']);
  const absHref = (href) => {
    try {
      return new URL(href, baseUrl).href;
    } catch {
      return href || '';
    }
  };
  const inline = (node) => {
    if (node.type === 'text') return String(node.data || '').replace(/\s+/g, ' ');
    if (node.type !== 'tag') return '';
    const tag = (node.name || '').toLowerCase();
    if (SKIP.has(tag)) return '';
    const kids = () => $(node).contents().toArray().map(inline).join('');
    if (tag === 'br') return '\n';
    if (tag === 'strong' || tag === 'b') return `**${kids().trim()}**`;
    if (tag === 'em' || tag === 'i') return `*${kids().trim()}*`;
    if (tag === 'code') return `\`${$(node).text().trim()}\``;
    if (tag === 'a') {
      const href = absHref($(node).attr('href') || '');
      const text = kids().trim() || href;
      return href && /^https?:/i.test(href) ? `[${text}](${href})` : text;
    }
    if (tag === 'img') {
      const alt = $(node).attr('alt') || '';
      const src = absHref($(node).attr('src') || '');
      return alt ? `[图片：${alt}]` : '';
    }
    return kids();
  };
  const lines = [];
  const emit = (text) => {
    const t = String(text || '').replace(/[ \t]+/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    if (t) lines.push(t);
  };
  const block = (node, depth = 0) => {
    if (node.type === 'text') {
      const t = String(node.data || '').replace(/\s+/g, ' ');
      if (t.trim()) emit(t);
      return;
    }
    if (node.type !== 'tag') return;
    const tag = (node.name || '').toLowerCase();
    if (SKIP.has(tag)) return;
    if (/^h[1-6]$/.test(tag)) {
      const level = Number(tag[1]);
      emit(`${'#'.repeat(level)} ${$(node).contents().toArray().map(inline).join('').trim()}`);
      return;
    }
    if (tag === 'p' || tag === 'div' || tag === 'section' || tag === 'article' || tag === 'main' || tag === 'blockquote') {
      emit($(node).contents().toArray().map(inline).join(''));
      for (const child of $(node).children().toArray()) {
        const ctag = (child.name || '').toLowerCase();
        if (['ul', 'ol', 'table', 'pre', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'].includes(ctag)) block(child, depth);
      }
      return;
    }
    if (tag === 'ul' || tag === 'ol') {
      let i = 1;
      for (const li of $(node).children('li').toArray()) {
        const prefix = tag === 'ol' ? `${i}. ` : '- ';
        const text = $(li).contents().toArray().map(inline).join('').replace(/\s+/g, ' ').trim();
        if (text) emit(`${'  '.repeat(depth)}${prefix}${text}`);
        i += 1;
      }
      return;
    }
    if (tag === 'pre') {
      const code = $(node).text().replace(/\r\n/g, '\n').trim();
      if (code) emit('```\n' + code + '\n```');
      return;
    }
    if (tag === 'table') {
      const rows = [];
      $(node).find('tr').each((_, tr) => {
        const cells = $(tr).children('th,td').toArray().map((c) => $(c).text().replace(/\s+/g, ' ').trim());
        if (cells.length) rows.push('| ' + cells.join(' | ') + ' |');
      });
      if (rows.length) emit(rows.join('\n'));
      return;
    }
    for (const child of $(node).contents().toArray()) block(child, depth);
  };
  block(root, 0);
  return lines.join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
}

function extractArticle(html, url) {
  try {
    const { document } = parseHTML(html);
    const reader = new Readability(document, { charThreshold: 80, keepClasses: false });
    const article = reader.parse();
    if (article && article.content && String(article.textContent || '').trim().length > 80) {
      return { title: String(article.title || '').trim(), contentHtml: article.content, textLength: String(article.textContent || '').trim().length };
    }
  } catch {
    /* Readability 失败时回退 cheerio 提取 */
  }
  return null;
}

const webFetch = {
  name: 'web_fetch',
  description:
    '抓取一个网页的正文内容（只读，不打开浏览器）。会优先用 Readability 提取正文并保留链接（Markdown），正文过短时尝试内置浏览器渲染，PDF 链接自动提取文字。需要登录/点击/翻页时改用 browser_* 工具。',
  parameters: {
    type: 'object',
    properties: {
      url: { type: 'string', description: '要抓取的 http/https 网址' },
      format: { type: 'string', enum: ['text', 'links'], description: '返回正文（text，默认，Markdown 保留链接）还是页面链接列表（links）' },
      max_chars: { type: 'number', description: '正文最多返回多少字符，默认 20000' },
    },
    required: ['url'],
  },
  async execute(args = {}) {
    const url = String(args.url || '').trim();
    assertHttpUrl(url);
    const format = args.format === 'links' ? 'links' : 'text';
    const maxChars = Math.min(Math.max(Number(args.max_chars) || 20000, 500), 60000);
    let resp;
    let finalUrl = url;
    try {
      await assertPublicUrl(url);
      const fetched = await fetchWithRedirectGuard(url, { headers: HEADERS, timeoutMs: 25000 });
      resp = fetched.resp;
      finalUrl = fetched.finalUrl;
    } catch (err) {
      if (err instanceof HttpError) throw err;
      throw new HttpError(502, `抓取失败：${err.message}。可尝试浏览器工具打开。`);
    }
    if (!resp.ok) throw new HttpError(502, `抓取失败：服务器返回 ${resp.status}`);
    const contentType = String(resp.headers.get('content-type') || '').toLowerCase();
    const buffer = Buffer.from(await resp.arrayBuffer());

    // PDF 链接：直接解析文字
    if (contentType.includes('pdf') || /\.pdf($|\?)/i.test(finalUrl)) {
      const dir = path.join(DATA_DIR, 'cache', 'tmp');
      await fsp.mkdir(dir, { recursive: true });
      const tmp = path.join(dir, `webfetch-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}.pdf`);
      await fsp.writeFile(tmp, buffer);
      try {
        const { pdfExtractText } = await import('../doc-preview.js');
        const text = await pdfExtractText(tmp, { maxPages: 30 });
        const clipped = text.length > maxChars ? text.slice(0, maxChars) + `\n\n…（PDF 文字过长，已截断，共 ${text.length} 字）` : text;
        return { ok: true, result: `PDF：${finalUrl}\n\n正文：\n${clipped || '（PDF 没有可提取的文字）'}` };
      } finally {
        await fsp.unlink(tmp).catch(() => {});
      }
    }

    const html = decodeBody(buffer, contentType || 'text/html');
    let $ = cheerio.load(html);
    let title = ($('title').first().text() || '').trim().replace(/\s+/g, ' ').slice(0, 200);

    if (format === 'links') {
      const links = [];
      const seen = new Set();
      $('a[href]').each((_, el) => {
        const text = $(el).text().replace(/\s+/g, ' ').trim();
        let href = $(el).attr('href') || '';
        if (!text || text.length < 2 || href.startsWith('javascript:') || href.startsWith('#')) return;
        try {
          href = new URL(href, finalUrl || url).href;
        } catch {
          return;
        }
        if (!/^https?:/i.test(href) || seen.has(href)) return;
        seen.add(href);
        links.push({ text: text.slice(0, 100), href });
        if (links.length >= 80) return false;
      });
      return {
        ok: true,
        result: `网页：${title}\nURL：${finalUrl || url}\n\n链接列表（${links.length} 个）：\n${links
          .map((l, i) => `${i + 1}. ${l.text} → ${l.href}`)
          .join('\n')}`,
      };
    }

    // 1) Readability 提取正文
    const article = extractArticle(html, finalUrl);
    let contentHtml = '';
    if (article) {
      if (article.title) title = article.title.slice(0, 200);
      contentHtml = article.contentHtml;
    } else {
      // 回退：优先提取正文容器
      for (const selector of ['article', 'main', '#article-content', '#content', '.article-content', '.content', '.post-content', '.markdown-body']) {
        const el = $(selector).first();
        if (el.length && el.text().trim().length > 200) {
          contentHtml = el.html() || '';
          break;
        }
      }
      if (!contentHtml) contentHtml = $('body').html() || '';
    }
    $ = cheerio.load(`<html><body>${contentHtml}</body></html>`);
    let text = htmlToMarkdown($, $('body').get(0), finalUrl || url);
    let via = 'Readability';

    // 2) 正文过短 → 内置浏览器渲染兜底
    if (text.length < 200) {
      try {
        const browser = await import('./browser.js');
        const wasOpen = browser.getBrowserSessionInfo?.().open === true;
        try {
          const rendered = await browser.runPageExclusive(async () => {
            const s = await browser.ensureBrowserSession();
            const page = s.page && !s.page.isClosed() ? s.page : await s.context.newPage();
            s.page = page;
            await page.goto(finalUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
            await page.waitForTimeout(1200).catch(() => {});
            return page.evaluate(() => {
              const el = document.querySelector('article, main, #content, .content, .markdown-body') || document.body;
              return { text: (el && el.innerText) || '', title: document.title || '' };
            });
          });
          if (rendered.text && rendered.text.trim().length > text.length) {
            text = rendered.text.trim();
            via = '浏览器渲染';
            if (rendered.title) title = rendered.title.slice(0, 200);
          }
        } finally {
          // 只为 web_fetch 兜底启动的浏览器要关闭，避免子进程让测试/CLI 事件循环悬挂；用户已开着的会话不碰
          if (!wasOpen) await browser.closeBrowserSession().catch(() => {});
        }
      } catch {
        /* 没有浏览器或失败时保留 Readability/静态提取结果 */
      }
    }

    const clipped = text.length > maxChars ? `${text.slice(0, maxChars)}\n\n…（正文过长，已截断，共 ${text.length} 字）` : text;
    return {
      ok: true,
      result: `网页：${title || '（无标题）'}\nURL：${finalUrl || url}\n提取方式：${via}\n\n正文：\n${clipped || '（页面没有可提取的正文）'}`,
    };
  },
};

function decodeBingLink(href) {
  try {
    if (!href.includes('bing.com/ck/a')) return href;
    const parsed = new URL(href.startsWith('http') ? href : `https://www.bing.com${href}`);
    const u = parsed.searchParams.get('u');
    if (u && u.startsWith('a1')) {
      const base64 = u.slice(2).replace(/-/g, '+').replace(/_/g, '/');
      const decoded = Buffer.from(base64, 'base64').toString('utf8');
      if (/^https?:\/\//.test(decoded)) return decoded;
    }
    return href;
  } catch {
    return href;
  }
}

async function searchBing(query, maxResults, extraQuery = '') {
  const url = `https://cn.bing.com/search?q=${encodeURIComponent(query)}&setlang=zh-Hans&count=${Math.min(maxResults + 3, 20)}${extraQuery || ''}`;
  const resp = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(20000) });
  if (!resp.ok) throw new Error(`Bing 返回 ${resp.status}`);
  const html = decodeBody(Buffer.from(await resp.arrayBuffer()), resp.headers.get('content-type'));
  const $ = cheerio.load(html);
  const results = [];
  $('li.b_algo').each((_, el) => {
    if (results.length >= maxResults) return false;
    const $el = $(el);
    const a = $el.find('h2 a').first();
    const title = a.text().replace(/\s+/g, ' ').trim();
    let href = a.attr('href') || '';
    href = decodeBingLink(href);
    const snippet = $el.find('.b_caption p').first().text().replace(/\s+/g, ' ').trim() || $el.find('p').first().text().replace(/\s+/g, ' ').trim();
    if (title && /^https?:/i.test(href)) results.push({ title, url: href, snippet });
    return undefined;
  });
  if (!results.length) throw new Error('Bing 结果为空（可能被反爬拦截）');
  return { engine: 'Bing', results };
}

async function searchBaidu(query, maxResults) {
  const url = `https://www.baidu.com/s?wd=${encodeURIComponent(query)}&rn=${Math.min(maxResults, 20)}`;
  const resp = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(20000) });
  if (!resp.ok) throw new Error(`百度返回 ${resp.status}`);
  const html = decodeBody(Buffer.from(await resp.arrayBuffer()), resp.headers.get('content-type'));
  const $ = cheerio.load(html);
  if (/百度安全验证|网络不给力/.test(html)) throw new Error('百度触发安全验证');
  const results = [];
  $('div.result, div.c-container').each((_, el) => {
    if (results.length >= maxResults) return false;
    const $el = $(el);
    const a = $el.find('h3 a').first();
    const title = a.clone().find('.content-right_8Zs40, span').remove().end().text().replace(/\s+/g, ' ').trim() || a.text().replace(/\s+/g, ' ').trim();
    const href = a.attr('href') || '';
    const snippet = $el.find('.c-abstract, [class*="content-right"], [class*="abstract"]').first().text().replace(/\s+/g, ' ').trim();
    if (title && href) results.push({ title, url: href, snippet });
    return undefined;
  });
  if (!results.length) throw new Error('百度结果为空或被拦截');
  return { engine: '百度', results };
}

const TIME_PARAM = {
  day: { bing: 'qft=interval%3d%227%22', baidu: 'gpc=stf%3d{now-86400}%2c{now}%7cstftype%3d2', bocha: 'oneDay', tavily: 'day', serper: 'qdr:d', brave: 'pd' },
  week: { bing: 'qft=interval%3d%228%22', baidu: 'gpc=stf%3d{now-604800}%2c{now}%7cstftype%3d2', bocha: 'oneWeek', tavily: 'week', serper: 'qdr:w', brave: 'pw' },
  month: { bing: 'qft=interval%3d%229%22', baidu: 'gpc=stf%3d{now-2592000}%2c{now}%7cstftype%3d2', bocha: 'oneMonth', tavily: 'month', serper: 'qdr:m', brave: 'pm' },
  year: { bing: 'qft=interval%3d%2212%22', baidu: 'gpc=stf%3d{now-31536000}%2c{now}%7cstftype%3d2', bocha: 'oneYear', tavily: 'year', serper: 'qdr:y', brave: 'py' },
};

function searchCfg() {
  const cfg = loadConfig();
  return { provider: (cfg.search && cfg.search.provider) || 'auto', providers: (cfg.search && cfg.search.providers) || {} };
}

function withSite(query, site) {
  return site ? `${query} site:${site}` : query;
}

async function fetchJsonSafe(url, options, timeoutMs = 15000) {
  let resp;
  try {
    resp = await fetch(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') throw new Error('请求超时');
    throw new Error('网络错误：' + err.message);
  }
  const text = await resp.text();
  if (!resp.ok) throw new Error(`HTTP ${resp.status}：${text.replace(/\s+/g, ' ').slice(0, 160)}`);
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('返回内容不是 JSON');
  }
}

async function searchBocha(query, maxResults, cfg, { time_range = '', site = '' } = {}) {
  const key = cfg.apiKey || '';
  if (!key) throw new Error('未配置博查 API Key');
  const url = cfg.baseUrl || 'https://api.bochaai.com/v1/web-search';
  const body = { query: withSite(query, site), count: maxResults, summary: true };
  const freshness = TIME_PARAM[time_range]?.bocha;
  if (freshness) body.freshness = freshness;
  const json = await fetchJsonSafe(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify(body),
  });
  const list = json?.data?.webPages?.value || json?.webPages?.value || json?.data?.value || [];
  const results = list.map((r) => ({
    title: String(r.name || r.title || '').replace(/<[^>]+>/g, '').trim(),
    url: String(r.url || r.link || ''),
    snippet: String(r.summary || r.snippet || r.description || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim(),
  })).filter((r) => r.title && /^https?:/i.test(r.url));
  if (!results.length) throw new Error('博查结果为空');
  return { engine: '博查', results: results.slice(0, maxResults) };
}

async function searchTavily(query, maxResults, cfg, { time_range = '', site = '' } = {}) {
  if (!cfg.apiKey) throw new Error('未配置 Tavily API Key');
  const url = cfg.baseUrl || 'https://api.tavily.com/search';
  const body = { api_key: cfg.apiKey, query: withSite(query, site), max_results: Math.min(maxResults, 20), search_depth: 'basic', include_answer: false };
  const days = { day: 1, week: 7, month: 30, year: 365 }[time_range];
  if (days) body.days = days;
  const json = await fetchJsonSafe(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const results = (json.results || []).map((r) => ({ title: String(r.title || '').trim(), url: String(r.url || ''), snippet: String(r.content || '').replace(/\s+/g, ' ').trim() }));
  if (!results.length) throw new Error('Tavily 结果为空');
  return { engine: 'Tavily', results: results.slice(0, maxResults) };
}

async function searchSerper(query, maxResults, cfg, { time_range = '', site = '' } = {}) {
  if (!cfg.apiKey) throw new Error('未配置 Serper API Key');
  const url = cfg.baseUrl || 'https://google.serper.dev/search';
  const body = { q: withSite(query, site), num: Math.min(maxResults, 20), hl: 'zh-cn', gl: 'cn' };
  const tbs = TIME_PARAM[time_range]?.serper;
  if (tbs) body.tbs = tbs;
  const json = await fetchJsonSafe(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-KEY': cfg.apiKey },
    body: JSON.stringify(body),
  });
  const results = (json.organic || []).map((r) => ({ title: String(r.title || '').trim(), url: String(r.link || ''), snippet: String(r.snippet || '').replace(/\s+/g, ' ').trim() }));
  if (!results.length) throw new Error('Serper 结果为空');
  return { engine: 'Serper', results: results.slice(0, maxResults) };
}

async function searchBrave(query, maxResults, cfg, { time_range = '', site = '' } = {}) {
  if (!cfg.apiKey) throw new Error('未配置 Brave Search API Key');
  const base = cfg.baseUrl || 'https://api.search.brave.com/res/v1/web/search';
  const u = new URL(base);
  u.searchParams.set('q', withSite(query, site));
  u.searchParams.set('count', String(Math.min(maxResults, 20)));
  const freshness = TIME_PARAM[time_range]?.brave;
  if (freshness) u.searchParams.set('freshness', freshness);
  const json = await fetchJsonSafe(u.href, { headers: { Accept: 'application/json', 'X-Subscription-Token': cfg.apiKey } });
  const results = (json.web?.results || []).map((r) => ({ title: String(r.title || '').trim(), url: String(r.url || ''), snippet: String(r.description || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim() }));
  if (!results.length) throw new Error('Brave 结果为空');
  return { engine: 'Brave', results: results.slice(0, maxResults) };
}

const PROVIDER_FUNCS = { bocha: searchBocha, tavily: searchTavily, serper: searchSerper, brave: searchBrave };

async function searchBingWith(query, maxResults, { time_range = '', site = '' } = {}) {
  const q = withSite(query, site);
  const t = TIME_PARAM[time_range]?.bing ? `&${TIME_PARAM[time_range].bing}` : '';
  return searchBing(q, maxResults, t);
}
async function searchBaiduWith(query, maxResults, { time_range = '', site = '' } = {}) {
  return searchBaidu(withSite(query, site), maxResults);
}

const webSearch = {
  name: 'web_search',
  description: '搜索网页。优先使用配置的搜索 API（博查/Tavily/Serper/Brave，BYO Key），未配置或失败时回退 Bing/百度网页抓取。返回标题、网址和摘要；可用 time_range 限定时间、site 限定站点。拿到网址后用 web_fetch 深入阅读。',
  parameters: {
    type: 'object',
    properties: {
      query: { type: 'string', description: '搜索关键词' },
      max_results: { type: 'number', description: '返回条数，默认 8，最多 15' },
      time_range: { type: 'string', enum: ['day', 'week', 'month', 'year'], description: '可选：限定最近一天/周/月/年' },
      site: { type: 'string', description: '可选：限定站点，如 gov.cn 或 example.com' },
    },
    required: ['query'],
  },
  async execute(args = {}) {
    const query = String(args.query || '').trim();
    if (!query) throw new HttpError(400, '搜索关键词不能为空');
    const maxResults = Math.min(Math.max(Number(args.max_results) || 8, 1), 15);
    const opts = { time_range: args.time_range || '', site: String(args.site || '').trim() };
    const { provider, providers } = searchCfg();
    const candidates = [];
    if (provider !== 'scrape') {
      const order = provider === 'auto' ? ['bocha', 'tavily', 'serper', 'brave'] : [provider];
      for (const name of order) {
        const fn = PROVIDER_FUNCS[name];
        const c = providers[name] || {};
        if (fn && c.apiKey) candidates.push({ name, fn });
      }
    }
    candidates.push({ name: 'bing', fn: searchBingWith });
    candidates.push({ name: 'baidu', fn: searchBaiduWith });
    const errors = [];
    for (const { name, fn } of candidates) {
      try {
        const { engine, results } = await fn(query, maxResults, providers[name] || {}, name === 'bing' || name === 'baidu' ? opts : opts);
        const extra = [opts.time_range ? `时间=${opts.time_range}` : '', opts.site ? `站点=${opts.site}` : ''].filter(Boolean).join('，');
        return {
          ok: true,
          result: `搜索关键词："${query}"（来源：${engine}${extra ? `，${extra}` : ''}，${results.length} 条）\n\n${results
            .map((r, i) => `${i + 1}. ${r.title}\n   ${r.url}${r.snippet ? `\n   ${r.snippet.slice(0, 220)}` : ''}`)
            .join('\n\n')}`,
        };
      } catch (err) {
        errors.push(`${name}: ${err.message}`);
      }
    }
    throw new HttpError(502, `搜索失败：${errors.join('；')}`);
  },
};

export default [webFetch, webSearch];
