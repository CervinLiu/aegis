// Office XML 文本节点安全查找替换：
// 只改 <w:t> / <a:t> 文本节点，不改标签/属性；支持跨 run 匹配；替换值做 XML 转义。
// 不重排/不重写整个 XML，除命中的文本节点外其余字节保持不变。

export function decodeXmlText(s) {
  return String(s || '')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => {
      try {
        return String.fromCodePoint(parseInt(h, 16));
      } catch {
        return _;
      }
    })
    .replace(/&#(\d+);/g, (_, d) => {
      try {
        return String.fromCodePoint(parseInt(d, 10));
      } catch {
        return _;
      }
    })
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

export function encodeXmlText(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function countMatches(haystack, needle) {
  if (!needle) return 0;
  let count = 0;
  let idx = 0;
  while ((idx = haystack.indexOf(needle, idx)) !== -1) {
    count += 1;
    idx += Math.max(1, needle.length);
  }
  return count;
}

/**
 * 处理单个段落（w:p 或 a:p）的 XML 字符串。
 * @returns {{ count: number, xml: string }}
 */
function processParagraph(xml, find, replace, { countOnly = false } = {}) {
  const tagRe = /<((?:w|a)):t\b([^>]*?)(?:\/\s*>|>([\s\S]*?)<\/\1:t>)/g;
  const nodes = [];
  let m;
  while ((m = tagRe.exec(xml)) !== null) {
    const full = m[0];
    const selfClosing = /\/\s*>$/.test(full) && m[3] === undefined;
    nodes.push({
      start: m.index,
      end: m.index + full.length,
      tag: `${m[1]}:t`,
      attrs: m[2] || '',
      rawInner: m[3] === undefined ? '' : m[3],
      selfClosing,
      text: decodeXmlText(m[3] === undefined ? '' : m[3]),
    });
  }
  if (!nodes.length) return { count: 0, xml };

  const joined = nodes.map((n) => n.text).join('');
  let count = 0;
  const occurrences = [];
  if (find) {
    let idx = 0;
    while ((idx = joined.indexOf(find, idx)) !== -1) {
      occurrences.push(idx);
      idx += Math.max(1, find.length);
    }
    count = occurrences.length;
  }
  if (!count || countOnly) return { count, xml };

  // 把拼接串位置映射回具体文本节点
  const nodeStarts = [];
  let acc = 0;
  for (const n of nodes) {
    nodeStarts.push(acc);
    acc += n.text.length;
  }
  const locate = (pos) => {
    for (let i = 0; i < nodes.length; i += 1) {
      const start = nodeStarts[i];
      const end = start + nodes[i].text.length;
      if (pos >= start && pos < end) return { node: i, offset: pos - start };
    }
    // 落在末尾/空节点：归到最后一个含文本的节点末尾，或最后一个节点
    for (let i = nodes.length - 1; i >= 0; i -= 1) {
      if (nodes[i].text.length > 0) return { node: i, offset: nodes[i].text.length };
    }
    return { node: nodes.length - 1, offset: 0 };
  };

  // 从后往前替换，保证前面命中的位置映射不失效
  for (let k = occurrences.length - 1; k >= 0; k -= 1) {
    const startPos = occurrences[k];
    const endPos = startPos + find.length;
    if (endPos > joined.length) continue;
    const s = locate(startPos);
    const e = locate(endPos - 1);
    let endOff = e.offset + 1;
    if (s.node === e.node) {
      const t = nodes[s.node].text;
      nodes[s.node].text = t.slice(0, s.offset) + replace + t.slice(endOff);
    } else {
      const st = nodes[s.node].text;
      nodes[s.node].text = st.slice(0, s.offset) + replace;
      for (let i = s.node + 1; i < e.node; i += 1) nodes[i].text = '';
      const et = nodes[e.node].text;
      nodes[e.node].text = et.slice(endOff);
    }
  }

  // 从后往前重建命中的文本节点
  let out = xml;
  for (let i = nodes.length - 1; i >= 0; i -= 1) {
    const n = nodes[i];
    if (n.text === decodeXmlText(n.rawInner)) continue; // 未修改
    let attrs = n.attrs;
    if (n.tag === 'w:t' && /^\s|\s$/.test(n.text) && !/xml:space\s*=/.test(attrs)) {
      attrs += ' xml:space="preserve"';
    }
    const rebuilt = `<${n.tag}${attrs}>${encodeXmlText(n.text)}</${n.tag}>`;
    out = out.slice(0, n.start) + rebuilt + out.slice(n.end);
  }
  return { count, xml: out };
}

/**
 * 在 Office XML 文本节点中查找替换（docx: 段落 w:p 内 w:t；pptx: 段落 a:p 内 a:t）
 * @returns {{ count: number, xml: string }}
 */
export function replaceOfficeXmlText(xml, kind, find, replace, { countOnly = false } = {}) {
  if (!find) return { count: 0, xml };
  const pTag = kind === 'docx' ? 'w:p' : 'a:p';
  const re = new RegExp(`<${pTag}\\b[^>]*?(?:\\/>|>[\\s\\S]*?<\\/${pTag}>)`, 'g');
  let total = 0;
  const out = String(xml).replace(re, (paragraph) => {
    if (/^<w:p\b[^>]*\/\s*>$/.test(paragraph) || /^<a:p\b[^>]*\/\s*>$/.test(paragraph)) return paragraph;
    const r = processParagraph(paragraph, find, replace, { countOnly });
    total += r.count;
    return r.xml;
  });
  return { count: total, xml: out };
}

export function countOfficeXmlText(xml, kind, find) {
  return replaceOfficeXmlText(xml, kind, find, '', { countOnly: true }).count;
}

/** 需要处理的 docx 文本部件 */
export const DOCX_TEXT_PART_RE = /^word\/(document|header\d*|footer\d*|footnotes|endnotes|comments)\.xml$/;
/** 需要处理的 pptx 文本部件 */
export const PPTX_TEXT_PART_RE = /^ppt\/(slides|notesSlides)\/[^/]+\.xml$/;

export { countMatches };
