// Phase 3 B3-03 信息获取：搜索服务商 API、Readability 正文+链接、PDF URL 抓取、本地内容 FTS
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { useIsolatedEnv } from './helpers.js';

const iso = useIsolatedEnv('wh-info-');
process.on('exit', () => iso.cleanup());
process.env.WH_ALLOW_PRIVATE_FETCH = '1';

async function startServer(handler) {
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => handler(req, res, raw));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  server.unref();
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

test('web_search 使用配置的搜索 API（博查/Serper）并支持时间/站点过滤', async (t) => {
  const seen = [];
  const mock = await startServer((req, res, raw) => {
    seen.push({ url: req.url, headers: req.headers, body: raw ? JSON.parse(raw) : null });
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/bocha') {
      res.end(JSON.stringify({ code: 200, data: { webPages: { value: [{ name: '博查结果一', url: 'https://example.com/a', summary: '摘要A' }, { name: '博查结果二', url: 'https://example.com/b', snippet: '摘要B' }] } } }));
    } else if (req.url === '/serper') {
      res.end(JSON.stringify({ organic: [{ title: 'Serper 结果', link: 'https://example.org/s', snippet: 'Snippet' }] }));
    } else {
      res.statusCode = 404;
      res.end('{}');
    }
  });
  t.after(() => mock.server.close());
  const { saveConfig } = await import('../server/config.js');
  await saveConfig({
    search: {
      provider: 'bocha',
      providers: { bocha: { apiKey: 'bocha-key', baseUrl: `${mock.base}/bocha` }, serper: { apiKey: 'serper-key', baseUrl: `${mock.base}/serper` } },
    },
  });
  const { executeTool } = await import('../server/tools/index.js');
  let r = await executeTool('web_search', { query: '测试查询', max_results: 2, time_range: 'week', site: 'example.com' });
  assert.equal(r.ok, true, r.result);
  assert.match(r.result, /来源：博查/);
  assert.match(r.result, /博查结果一/);
  assert.match(r.result, /博查结果二/);
  assert.match(r.result, /https:\/\/example\.com\/a/);
  assert.equal(seen[0].headers.authorization, 'Bearer bocha-key');
  assert.match(seen[0].body.query, /site:example\.com/);
  assert.equal(seen[0].body.freshness, 'oneWeek');

  await saveConfig({ search: { provider: 'serper' } });
  r = await executeTool('web_search', { query: 'serper 测试', max_results: 1 });
  assert.equal(r.ok, true, r.result);
  assert.match(r.result, /来源：Serper/);
  assert.equal(seen[1].headers['x-api-key'], 'serper-key');
  assert.equal(seen[1].body.tbs, undefined);
});

test('web_fetch：Readability 提取正文并保留 Markdown 链接；PDF 链接提取文字', async (t) => {
  const pdfPath = path.join(iso.base, 'article.pdf');
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const page = pdf.addPage([400, 200]);
  page.drawText('PDF Body Text 2026', { x: 30, y: 100, size: 18, font });
  fs.writeFileSync(pdfPath, await pdf.save());

  const mock = await startServer((req, res) => {
    if (req.url === '/article') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(`<!doctype html><html><head><title>测试文章</title></head><body>
        <nav>导航栏不应该出现</nav>
        <article>
          <h1>文章大标题</h1>
          <p>这是第一段正文，包含一个<a href="/doc/1">参考资料链接</a>，以及更多用于通过 Readability 阈值的正文内容。为了保证提取质量，这里再补充一些详细描述文字，说明研究背景和结论。</p>
          <p>这是第二段正文，包含重点数据 42% 和更多说明；再补充一些文字让文章主体长度足够。</p>
          <ul><li>要点一</li><li>要点二</li></ul>
        </article>
        <footer>页脚不应该出现</footer>
      </body></html>`);
    } else if (req.url === '/paper.pdf') {
      res.setHeader('Content-Type', 'application/pdf');
      res.end(fs.readFileSync(pdfPath));
    } else {
      res.statusCode = 404;
      res.end('not found');
    }
  });
  t.after(() => mock.server.close());
  const { executeTool } = await import('../server/tools/index.js');
  let r = await executeTool('web_fetch', { url: `${mock.base}/article` });
  assert.equal(r.ok, true, r.result);
  assert.match(r.result, /文章大标题/);
  assert.match(r.result, /这是第一段正文/);
  assert.match(r.result, /\[参考资料链接\]\(http:\/\/127\.0\.0\.1:\d+\/doc\/1\)/, '应保留绝对链接的 Markdown');
  assert.match(r.result, /要点一/);
  assert.ok(!r.result.includes('导航栏不应该出现'), 'Readability 应剔除导航');
  assert.ok(!r.result.includes('页脚不应该出现'), 'Readability 应剔除页脚');

  r = await executeTool('web_fetch', { url: `${mock.base}/paper.pdf` });
  assert.equal(r.ok, true, r.result);
  assert.match(r.result, /PDF Body Text 2026/);
});

test('本地检索：文件内容增量索引进 FTS，local_search 返回路径与片段', async () => {
  const { executeTool } = await import('../server/tools/index.js');
  await executeTool('write_text_file', { path: 'workspace/notes/project.md', content: '# 会议记录\n\n客户预算总额是 8848 元，项目代号蓝鲸计划。\n' });
  await executeTool('write_text_file', { path: 'workspace/other.txt', content: '无关内容' });
  let r = await executeTool('local_search', { query: '蓝鲸计划', limit: 5 });
  assert.equal(r.ok, true, r.result);
  assert.match(r.result, /workspace\/notes\/project\.md/);
  assert.match(r.result, /8848/);
  assert.ok(!r.result.includes('other.txt'));

  // 修改文件内容后再次索引应更新
  await executeTool('write_text_file', { path: 'workspace/notes/project.md', content: '# 会议记录\n\n项目代号改为海豚计划。\n' });
  r = await executeTool('local_search', { query: '海豚计划', limit: 5 });
  assert.match(r.result, /project\.md/);
  const old = await executeTool('local_search', { query: '蓝鲸计划', limit: 5 });
  assert.ok(!old.result.includes('project.md'), '旧内容应被更新掉');
});
