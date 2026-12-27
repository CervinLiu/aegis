// PowerPoint 结构化编辑（v0.9.5）：标题/要点改写、重排、删除幻灯片；保留其余 XML 与格式，默认另存
import fs from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';
import { WORKSPACE_DIR } from '../util.js';
import { decodeXmlText, encodeXmlText } from '../office-text.js';

const NS_WP = 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing';
const NS_A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const NS_P = 'http://schemas.openxmlformats.org/presentationml/2006/main';

function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

async function readPresentation(zip) {
  const presFile = zip.file('ppt/presentation.xml');
  if (!presFile) throw new Error('不是有效的 pptx（缺少 ppt/presentation.xml）');
  const presXml = await presFile.async('string');
  const relsFile = zip.file('ppt/_rels/presentation.xml.rels');
  if (!relsFile) throw new Error('不是有效的 pptx（缺少 presentation.xml.rels）');
  const relsXml = await relsFile.async('string');
  const rels = new Map();
  for (const m of relsXml.matchAll(/<Relationship\b[^>]*>/g)) {
    const tag = m[0];
    const id = /\bId="([^"]+)"/.exec(tag)?.[1];
    const target = /\bTarget="([^"]+)"/.exec(tag)?.[1];
    if (id && target) rels.set(id, target);
  }
  const sldListMatch = presXml.match(/<p:sldIdLst>([\s\S]*?)<\/p:sldIdLst>/);
  const ids = [];
  if (sldListMatch) {
    for (const m of sldListMatch[1].matchAll(/<p:sldId\b[^>]*\br:id="([^"]+)"[^>]*\/?>(?:<\/p:sldId>)?/g)) ids.push({ rId: m[1], raw: m[0] });
  }
  const slides = [];
  for (const { rId } of ids) {
    const target = rels.get(rId);
    if (!target) continue;
    const file = 'ppt/' + target.replace(/^\/+/, '');
    slides.push({ rId, file });
  }
  return { presXml, relsXml, rels, ids, slides, sldListMatch };
}

function shapeText(shapeXml) {
  const parts = [];
  for (const m of shapeXml.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>|<a:t\s*\/>/g)) parts.push(decodeXmlText(m[1] || ''));
  return parts.join('');
}

function shapeInfo(shapeXml, index) {
  const ph = /<p:ph\b[^>]*\btype="([^"]+)"/.exec(shapeXml)?.[1] || (/<p:ph\b/.test(shapeXml) ? 'obj' : '');
  const xfrm = /<a:off\s+x="(-?\d+)"\s+y="(-?\d+)"\s*\/>[\s\S]*?<a:ext\s+cx="(\d+)"\s+cy="(\d+)"/.exec(shapeXml);
  const sizes = [...shapeXml.matchAll(/<a:rPr\b[^>]*\bsz="(\d+)"/g)].map((m) => Number(m[1]));
  const pos = xfrm ? { x: Number(xfrm[1]), y: Number(xfrm[2]), cx: Number(xfrm[3]), cy: Number(xfrm[4]) } : null;
  const text = shapeText(shapeXml);
  const paragraphs = [...shapeXml.matchAll(/<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g)].map((m) => {
    const ts = [];
    for (const t of m[1].matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)) ts.push(decodeXmlText(t[1]));
    return ts.join('');
  });
  return { index, ph, pos, text, maxSize: sizes.length ? Math.max(...sizes) : 0, paragraphs };
}

export function extractSlideInfo(slideXml) {
  const shapes = [];
  let i = 0;
  for (const m of slideXml.matchAll(/<p:sp\b[^>]*>[\s\S]*?<\/p:sp>/g)) {
    shapes.push(shapeInfo(m[0], i));
    i += 1;
  }
  const withText = shapes.filter((s) => s.text.trim());
  const pickTitle = () => withText.find((s) => ['title', 'ctrTitle'].includes(s.ph))
    || [...withText].sort((a, b) => b.maxSize - a.maxSize || (a.pos?.y ?? 0) - (b.pos?.y ?? 0))[0]
    || null;
  const titleShape = pickTitle();
  const bodyCandidates = withText.filter((s) => s !== titleShape);
  const bodyShape = withText.find((s) => s !== titleShape && ['body', 'obj', 'subTitle'].includes(s.ph))
    || bodyCandidates.find((s) => s.maxSize < (titleShape?.maxSize || Infinity))
    || bodyCandidates[0]
    || null;
  return {
    shapes,
    title: titleShape?.text || '',
    titleShape,
    body: bodyShape?.paragraphs || [],
    bodyShape,
    text: withText.map((s) => s.text),
  };
}

function setParagraphText(pXml, text) {
  const encoded = encodeXmlText(String(text ?? ''));
  const tRe = /<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>|<a:t\s*\/>/g;
  const matches = [];
  let m;
  while ((m = tRe.exec(pXml)) !== null) matches.push({ start: m.index, end: tRe.lastIndex, full: m[0] });
  if (!matches.length) {
    // 空段落：在 </a:p> 前插入 run
    const run = `<a:r><a:rPr lang="zh-CN" dirty="0"/><a:t xml:space="preserve">${encoded}</a:t></a:r>`;
    return pXml.replace(/<\/a:p>\s*$/, `${run}</a:p>`);
  }
  let out = pXml;
  for (let i = matches.length - 1; i >= 0; i -= 1) {
    const mm = matches[i];
    if (i === 0) {
      out = out.slice(0, mm.start) + `<a:t xml:space="preserve">${encoded}</a:t>` + out.slice(mm.end);
    } else {
      out = out.slice(0, mm.start) + '<a:t></a:t>' + out.slice(mm.end);
    }
  }
  return out;
}

function paragraphWithBullet(pXml, bullet) {
  if (!bullet) return pXml;
  if (/<a:buChar\b/.test(pXml)) return pXml;
  if (/<a:buNone\b[^>]*\/>/.test(pXml)) {
    return pXml.replace(/<a:buNone\b[^>]*\/>/, '<a:buChar char="•"/>');
  }
  if (/<a:pPr\b[^>]*>/.test(pXml)) {
    return pXml.replace(/(<a:pPr\b[^>]*>)/, '$1<a:buChar char="•"/>');
  }
  return pXml.replace(/^<a:p\b[^>]*>/, (tag) => `${tag}<a:pPr marL="285750" indent="-285750"><a:buChar char="•"/></a:pPr>`);
}

function replaceShapeParagraphs(shapeXml, texts, { bullet = false, emptyText = '' } = {}) {
  const tbMatch = shapeXml.match(/<p:txBody\b[^>]*>[\s\S]*?<\/p:txBody>/);
  if (!tbMatch) throw new Error('形状缺少文本框（txBody）');
  const txBody = tbMatch[0];
  const pMatches = [...txBody.matchAll(/<a:p\b[^>]*>[\s\S]*?<\/a:p>/g)];
  const template = pMatches[0]?.[0] || '<a:p><a:r><a:rPr lang="zh-CN" dirty="0"/><a:t xml:space="preserve"></a:t></a:r></a:p>';
  const values = Array.isArray(texts) && texts.length ? texts.map(String) : [emptyText];
  const paras = values.map((v, idx) => {
    let p = setParagraphText(template, v);
    if (bullet && idx < values.length) p = paragraphWithBullet(p, true);
    return p;
  });
  let newTx;
  if (pMatches.length) {
    const first = pMatches[0];
    const last = pMatches[pMatches.length - 1];
    const prefix = txBody.slice(0, first.index);
    const suffix = txBody.slice(last.index + last[0].length);
    newTx = prefix + paras.join('') + suffix;
  } else {
    newTx = txBody.replace(/<\/p:txBody>/, `${paras.join('')}</p:txBody>`);
  }
  return shapeXml.replace(txBody, newTx);
}

function replaceShape(shapeXml, index, newShape) {
  // 按第 index 个 <p:sp> 替换
  let i = 0;
  return shapeXml.replace(/<p:sp\b[^>]*>[\s\S]*?<\/p:sp>/g, (m) => {
    if (i === index) { i += 1; return newShape; }
    i += 1;
    return m;
  });
}

function findShapeIndex(slideXml, target) {
  let i = 0;
  for (const m of slideXml.matchAll(/<p:sp\b[^>]*>[\s\S]*?<\/p:sp>/g)) {
    if (i === target) return { index: i, xml: m[0] };
    i += 1;
  }
  return null;
}

async function writeEdited(absPath, zip, tag = 'pptx-edited') {
  const dir = path.join(WORKSPACE_DIR, 'edited');
  await fs.mkdir(dir, { recursive: true });
  const base = path.basename(absPath, path.extname(absPath));
  const out = path.join(dir, `${base}-${tag}-${Date.now().toString(36)}.pptx`);
  await fs.writeFile(out, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
  return { abs: out, rel: 'workspace/edited/' + path.basename(out) };
}

/** 读取幻灯片摘要（标题/要点猜测/形状数/备注） */
export async function inspectPptx(absPath) {
  const zip = await JSZip.loadAsync(await fs.readFile(absPath));
  const pres = await readPresentation(zip);
  const slides = [];
  for (let i = 0; i < pres.slides.length; i += 1) {
    const s = pres.slides[i];
    const file = zip.file(s.file);
    const xml = file ? await file.async('string') : '';
    const info = extractSlideInfo(xml);
    let notes = '';
    if (s.file.includes('/')) {
      const relFile = zip.file(s.file.replace(/([^/]+)$/, '_rels/$1.rels'));
      if (relFile) {
        const rx = await relFile.async('string');
        const target = /Target="([^"]*notesSlides\/[^"]+)"/.exec(rx)?.[1];
        if (target) {
          const notePath = 'ppt/' + target.replace(/^\.\.\//, '').replace(/^\/+/, '');
          const nf = zip.file(notePath);
          if (nf) notes = shapeTextsFromText(await nf.async('string'));
        }
      }
    }
    slides.push({ index: i + 1, file: s.file, title: info.title, body: info.body, shapeCount: info.shapes.length, notes });
  }
  return { slides };
}

function shapeTextsFromText(xml) {
  const parts = [];
  for (const m of xml.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)) parts.push(decodeXmlText(m[1]));
  return parts.join(' ').trim();
}

/** 结构化编辑：operations = [{op:'set_title', slide, text} | {op:'set_bullets', slide, bullets[], bullet?} | {op:'reorder_slides', order:[...]} | {op:'delete_slide', slide}] */
export async function editPptxFile(absPath, { operations = [] } = {}) {
  if (!Array.isArray(operations) || !operations.length) throw new Error('operations 不能为空');
  if (operations.length > 100) throw new Error('operations 过多（最多 100）');
  const zip = await JSZip.loadAsync(await fs.readFile(absPath));
  let pres = await readPresentation(zip);
  const details = [];
  const slideXml = async (slideNo) => {
    const s = pres.slides[Number(slideNo) - 1];
    if (!s) throw new Error(`幻灯片 ${slideNo} 超出范围（共 ${pres.slides.length} 页）`);
    const f = zip.file(s.file);
    if (!f) throw new Error(`找不到幻灯片文件：${s.file}`);
    return { file: s.file, xml: await f.async('string') };
  };
  const applyToShape = async (slideNo, kind, value, opts = {}) => {
    const cur = await slideXml(slideNo);
    const info = extractSlideInfo(cur.xml);
    const target = kind === 'title' ? info.titleShape : info.bodyShape;
    if (!target) throw new Error(`第 ${slideNo} 页未找到可用的${kind === 'title' ? '标题' : '正文'}文本框`);
    const found = findShapeIndex(cur.xml, target.index);
    if (!found) throw new Error('内部错误：形状定位失败');
    const newShape = replaceShapeParagraphs(found.xml, kind === 'title' ? [value] : value, opts);
    const newXml = replaceShape(cur.xml, found.index, newShape);
    zip.file(cur.file, newXml);
    return newXml;
  };
  for (let i = 0; i < operations.length; i += 1) {
    const op = operations[i] || {};
    const kind = String(op.op || '').trim();
    try {
      if (kind === 'set_title') {
        if (op.text === undefined || op.text === null) throw new Error('set_title 需要 text');
        await applyToShape(op.slide, 'title', String(op.text));
        details.push(`set_title 第${op.slide}页：${String(op.text).slice(0, 40)}`);
      } else if (kind === 'set_bullets') {
        const bullets = Array.isArray(op.bullets) ? op.bullets.map(String) : String(op.bullets ?? '').split(/\r?\n/).filter(Boolean);
        if (!bullets.length) throw new Error('set_bullets 需要 bullets 数组（或非空多行文本）');
        await applyToShape(op.slide, 'body', bullets, { bullet: op.bullet !== false });
        details.push(`set_bullets 第${op.slide}页：${bullets.length} 条`);
      } else if (kind === 'reorder_slides') {
        const order = Array.isArray(op.order) ? op.order.map(Number) : [];
        const n = pres.slides.length;
        const sorted = [...order].sort((a, b) => a - b).join(',');
        const expected = Array.from({ length: n }, (_, j) => j + 1).join(',');
        if (sorted !== expected) throw new Error(`order 必须是 1..${n} 的排列`);
        const sldLst = pres.presXml.match(/<p:sldIdLst>([\s\S]*?)<\/p:sldIdLst>/);
        if (sldLst) {
          const entries = [...sldLst[1].matchAll(/<p:sldId\b[^>]*\/?>(?:<\/p:sldId>)?/g)].map((m) => m[0]);
          const reordered = order.map((pos) => entries[pos - 1]).join('');
          const newPres = pres.presXml.replace(sldLst[1], reordered);
          zip.file('ppt/presentation.xml', newPres);
          pres = await readPresentation(zip);
        }
        details.push(`reorder_slides：${order.join(',')}`);
      } else if (kind === 'delete_slide') {
        const no = Number(op.slide);
        if (!Number.isFinite(no) || no < 1 || no > pres.slides.length) throw new Error(`幻灯片 ${op.slide} 超出范围`);
        if (pres.slides.length <= 1) throw new Error('不能删除最后一页幻灯片');
        const target = pres.slides[no - 1];
        // 删除 sldId
        const sldLst = pres.presXml.match(/<p:sldIdLst>([\s\S]*?)<\/p:sldIdLst>/);
        if (!sldLst) throw new Error('presentation.xml 缺少 sldIdLst');
        const entries = [...sldLst[1].matchAll(/<p:sldId\b[^>]*\/?>(?:<\/p:sldId>)?/g)].map((m) => m[0]);
        entries.splice(no - 1, 1);
        const newPres = pres.presXml.replace(sldLst[1], entries.join(''));
        zip.file('ppt/presentation.xml', newPres);
        // 删除 presentation rel
        const newRels = pres.relsXml.replace(new RegExp(`<Relationship\\b[^>]*\\bId="${target.rId}"[^>]*/>`, 'g'), '');
        zip.file('ppt/_rels/presentation.xml.rels', newRels);
        // 删除 slide 及其 rels、notes
        const slideRelsPath = target.file.replace(/([^/]+)$/, '_rels/$1.rels');
        const slideRelsFile = zip.file(slideRelsPath);
        let notesPath = '';
        if (slideRelsFile) {
          const relXml = await slideRelsFile.async('string');
          const notesTarget = /Target="([^"]*notesSlides\/[^"]+)"/.exec(relXml)?.[1];
          if (notesTarget) notesPath = 'ppt/' + notesTarget.replace(/^\.\.\//, '').replace(/^\/+/, '');
        }
        zip.remove(target.file);
        zip.remove(slideRelsPath);
        if (notesPath) {
          const notesRels = notesPath.replace(/([^/]+)$/, '_rels/$1.rels');
          zip.remove(notesPath);
          zip.remove(notesRels);
        }
        // Content_Types 清理
        const ct = zip.file('[Content_Types].xml');
        if (ct) {
          let ctxml = await ct.async('string');
          ctxml = ctxml.replace(new RegExp(`<Override\\b[^>]*PartName="/${target.file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*/>`, 'g'), '');
          if (notesPath) ctxml = ctxml.replace(new RegExp(`<Override\\b[^>]*PartName="/${notesPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*/>`, 'g'), '');
          zip.file('[Content_Types].xml', ctxml);
        }
        // 更新 docProps/app.xml 的 Slides 数（尽力而为）
        const app = zip.file('docProps/app.xml');
        if (app) {
          const ax = await app.async('string');
          zip.file('docProps/app.xml', ax.replace(/<Slides>\d+<\/Slides>/, `<Slides>${pres.slides.length - 1}</Slides>`));
        }
        pres = await readPresentation(zip);
        details.push(`delete_slide 第${no}页`);
      } else {
        throw new Error(`未知操作：${kind}`);
      }
    } catch (err) {
      throw new Error(`第 ${i + 1} 个操作失败（${kind}）：${err.message}`);
    }
  }
  if (!pres.slides.length) throw new Error('编辑后没有任何幻灯片');
  const out = await writeEdited(absPath, zip);
  return { ok: true, abs: out.abs, rel: out.rel, path: out.rel, applied: operations.length, slides: pres.slides.length, details };
}
