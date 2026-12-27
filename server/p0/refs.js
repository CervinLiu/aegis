// @ 引用解析（L-16）：从用户消息中提取 @path / @uploads/...，读取文件内容/目录列表注入上下文
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { resolveDataPath, toRelPath } from '../util.js';

const TEXT_EXTS = new Set(['.md', '.markdown', '.txt', '.json', '.csv', '.tsv', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.py', '.css', '.html', '.htm', '.xml', '.yml', '.yaml', '.log', '.sql', '.sh', '.bat', '.ps1', '.ini', '.mdx']);
const DOC_EXTS = new Set(['.docx', '.doc', '.pdf', '.xlsx', '.xls', '.pptx', '.ppt']);

export function extractAtRefs(text) {
  const refs = [];
  const seen = new Set();
  const re = /(?:^|[\s（(])@([^\s@，。；;、)）"'`]+)/g;
  let m;
  while ((m = re.exec(String(text || '')))) {
    let ref = m[1].replace(/[.,;:!?]+$/, '').replace(/^["']|["']$/g, '');
    if (!ref || seen.has(ref)) continue;
    seen.add(ref);
    refs.push(ref);
  }
  return refs;
}

/** 读取 @ 引用并把内容拼成上下文（受总字符预算限制） */
export async function buildRefsContext(text, { maxFiles = 8, maxCharsPerFile = 4000, maxTotal = 16000 } = {}) {
  const refs = extractAtRefs(text);
  if (!refs.length) return { context: '', refs: [], errors: [] };
  const parts = [];
  const info = [];
  const errors = [];
  let total = 0;
  for (const ref of refs.slice(0, maxFiles)) {
    if (total >= maxTotal) break;
    try {
      const abs = resolveDataPath(ref, { mustExist: true });
      const st = await fsp.stat(abs);
      const rel = toRelPath(abs);
      if (st.isDirectory()) {
        const entries = await fsp.readdir(abs, { withFileTypes: true });
        const lines = entries.slice(0, 80).map((e) => (e.isDirectory() ? `${e.name}/` : e.name));
        const body = `目录 ${rel}（${entries.length} 项）:\n${lines.join('\n')}${entries.length > 80 ? '\n…' : ''}`;
        parts.push(`### @${ref}\n${body.slice(0, maxCharsPerFile)}`);
        total += body.length;
        info.push({ ref, kind: 'dir', entries: entries.length });
        continue;
      }
      const ext = path.extname(abs).toLowerCase();
      let content = '';
      let kind = 'text';
      if (TEXT_EXTS.has(ext)) {
        const buf = await fsp.readFile(abs);
        content = buf.toString('utf8');
        if ((content.match(/\uFFFD/g) || []).length > content.length * 0.01) {
          const iconv = (await import('iconv-lite')).default;
          content = iconv.decode(buf, 'gbk');
        }
        kind = 'text';
      } else if (DOC_EXTS.has(ext)) {
        try {
          const { extractDocumentText } = await import('../doc-preview.js');
          content = await extractDocumentText(abs, { maxChars: maxCharsPerFile });
          kind = 'document';
        } catch (err) {
          errors.push(`${ref}: ${err.message}`);
          continue;
        }
      } else {
        content = `（二进制文件 ${rel}，${st.size} 字节，无文本内容）`;
        kind = 'binary';
      }
      const remain = Math.max(0, maxTotal - total);
      const clipped = content.slice(0, Math.min(maxCharsPerFile, remain));
      parts.push(`### @${ref}（${rel}，${st.size} 字节）\n${clipped}${content.length > clipped.length ? '\n…（内容过长已截断）' : ''}`);
      total += clipped.length;
      info.push({ ref, kind, bytes: st.size, chars: clipped.length });
    } catch (err) {
      errors.push(`${ref}: ${err.message}`);
    }
  }
  if (!parts.length) {
    return { context: errors.length ? `【@ 引用解析失败】\n${errors.join('\n')}` : '', refs: info, errors };
  }
  return {
    context: `【用户通过 @ 引用的本地内容（请优先阅读并据此回答；引用时说明来源文件）】\n\n${parts.join('\n\n')}${errors.length ? `\n\n（部分引用读取失败：${errors.join('；')}）` : ''}`,
    refs: info,
    errors,
  };
}
