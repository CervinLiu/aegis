// 把 Markdown 渲染为完整的 HTML 文档（用于生成 PDF / 网页文件，以及 docx 预览的辅助）
import MarkdownIt from 'markdown-it';

const md = new MarkdownIt({ html: false, linkify: true, breaks: true, typographer: false });

const BASE_CSS = `
  * { box-sizing: border-box; }
  body {
    margin: 0; padding: 0;
    font-family: "PingFang SC", "Microsoft YaHei", "Noto Sans SC", "Segoe UI", sans-serif;
    font-size: 15px; line-height: 1.85; color: #1f2328; background: #ffffff;
  }
  .doc { max-width: 820px; margin: 0 auto; padding: 48px 56px 64px; }
  h1, h2, h3, h4, h5, h6 { line-height: 1.4; color: #111827; margin: 1.6em 0 .7em; font-weight: 700; }
  h1 { font-size: 26px; text-align: center; margin-top: 0; }
  h2 { font-size: 21px; padding-bottom: 6px; border-bottom: 1px solid #e5e7eb; }
  h3 { font-size: 18px; }
  h4 { font-size: 16px; }
  p { margin: .6em 0; text-align: justify; }
  ul, ol { margin: .6em 0; padding-left: 1.8em; }
  li { margin: .25em 0; }
  blockquote { margin: 1em 0; padding: .3em 1em; color: #4b5563; border-left: 4px solid #c7d2fe; background: #f8fafc; }
  code { font-family: Consolas, "Courier New", monospace; background: #f3f4f6; padding: 2px 5px; border-radius: 4px; font-size: 90%; }
  pre { background: #f8fafc; border: 1px solid #e5e7eb; border-radius: 8px; padding: 14px 16px; overflow-x: auto; }
  pre code { background: none; padding: 0; }
  table { border-collapse: collapse; width: 100%; margin: 1em 0; font-size: 14px; }
  th, td { border: 1px solid #d1d5db; padding: 8px 10px; text-align: left; vertical-align: top; }
  th { background: #f3f4f6; font-weight: 600; }
  img { max-width: 100%; }
  a { color: #4f46e5; }
  hr { border: none; border-top: 1px solid #e5e7eb; margin: 2em 0; }
`;

const PRINT_CSS = `
  @page { size: A4; margin: 18mm 16mm 18mm 16mm; }
  body { background: #fff; }
  .doc { max-width: none; padding: 0; }
  h1 { font-size: 24px; }
  h2 { font-size: 19px; }
  h3 { font-size: 17px; }
  table { page-break-inside: auto; }
  tr { page-break-inside: avoid; page-break-after: auto; }
  pre { white-space: pre-wrap; word-break: break-word; }
  p, li { orphans: 3; widows: 3; }
`;

export function markdownToHtml(markdown) {
  return md.render(String(markdown ?? ''));
}

/**
 * 生成独立 HTML 文档（用于下载/预览/打印 PDF）
 * @param {string} title 文档标题（写入 <title>）
 * @param {string} markdown Markdown 正文
 * @param {{forPrint?: boolean}} options
 */
export function buildHtmlDocument(title, markdown, { forPrint = false } = {}) {
  const body = markdownToHtml(markdown);
  const safeTitle = String(title || '文档').replace(/[<>&"]/g, '');
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${safeTitle}</title>
<style>${BASE_CSS}${forPrint ? PRINT_CSS : ''}</style>
</head>
<body>
<div class="doc">
${body}
</div>
</body>
</html>`;
}
