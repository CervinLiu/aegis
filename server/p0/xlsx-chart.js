// xlsx 图表（原生 OOXML 注入）：ExcelJS 不写图表，这里向 xlsx 包内注入 chart/drawing/rels/ContentTypes
import fs from 'node:fs/promises';
import JSZip from 'jszip';

const CHART_NS = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
const A_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const XDR_NS = 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing';
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const CT_CHART = 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml';
const CT_DRAWING = 'application/vnd.openxmlformats-officedocument.drawing+xml';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

function colToNum(letters) {
  let n = 0;
  for (const ch of String(letters).toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}
function parseAnchor(ref) {
  const m = String(ref || 'E2').trim().match(/^([A-Za-z]+)(\d+)$/);
  if (!m) return { col: 4, row: 1 };
  return { col: Math.max(0, colToNum(m[1]) - 1), row: Math.max(0, Number(m[2]) - 1) };
}

/** 解析范围：A1:B5 / Sheet1!A1:B5 / '销售 1'!A1:B5 → {sheet, ref, absRef} */
function parseRange(raw, defaultSheet) {
  let s = String(raw || '').trim();
  let sheet = defaultSheet;
  const bang = s.lastIndexOf('!');
  if (bang >= 0) {
    sheet = s.slice(0, bang).replace(/^'|'$/g, '').replace(/''/g, "'");
    s = s.slice(bang + 1);
  }
  s = s.replace(/\$/g, '');
  const m = s.match(/^([A-Za-z]+)(\d+)(?::([A-Za-z]+)(\d+))?$/);
  if (!m) return { sheet, ref: null, absRef: null };
  const c1 = m[1].toUpperCase();
  const r1 = Number(m[2]);
  const c2 = m[3] ? m[3].toUpperCase() : c1;
  const r2 = m[4] ? Number(m[4]) : r1;
  const ref = `${c1}${r1}:${c2}${r2}`;
  const absRef = `'${String(sheet || '').replace(/'/g, "''")}'!$${c1}$${r1}:$${c2}$${r2}`;
  return { sheet, ref, absRef, c1: colToNum(c1), r1, c2: colToNum(c2), r2 };
}

function rangeValues(range, rows) {
  if (!range || !range.ref || !Array.isArray(rows)) return [];
  const vals = [];
  const maxR = Math.min(range.r2, rows.length);
  for (let r = range.r1; r <= maxR; r += 1) {
    const row = rows[r - 1] || [];
    const maxC = Math.min(range.c2, row.length);
    for (let c = range.c1; c <= maxC; c += 1) vals.push(row[c - 1]);
  }
  return vals;
}

function cachedXml(values, type) {
  if (!Array.isArray(values) || !values.length) return '';
  if (type === 'str') {
    const pts = values.map((v, i) => `<c:pt idx="${i}"><c:v>${esc(v == null ? '' : v)}</c:v></c:pt>`).join('');
    return `<c:strCache><c:ptCount val="${values.length}"/>${pts}</c:strCache>`;
  }
  const nums = values.map((v) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  });
  const pts = nums.map((v, i) => `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`).join('');
  return `<c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="${nums.length}"/>${pts}</c:numCache>`;
}

function txXml(name, rows) {
  const s = String(name ?? '');
  // 如果 name 是单元格引用（如 B1 或 '表'!B1），优先用引用；否则用字面量
  const range = parseRange(s, '');
  if (range.ref && /^[A-Za-z]+\d+(?::[A-Za-z]+\d+)?$/.test(s.replace(/\$/g, '')) && !s.includes('!')) {
    return `<c:tx><c:strRef><c:f>${esc(`'`)}${esc(range.sheet || '')}</c:f></c:strRef></c:tx>`;
  }
  return `<c:tx><c:v>${esc(s.slice(0, 200))}</c:v></c:tx>`;
}

function serXml(spec, index, chart, rowsBySheet) {
  const series = spec.series || [];
  const sheetName = spec.sheet;
  const color = String(series.color || spec.color || '').replace(/[^0-9a-fA-F]/g, '').slice(0, 6);
  const rows = rowsBySheet[sheetName] || [];
  let xml = `<c:ser><c:idx val="${index}"/><c:order val="${index}"/>`;
  xml += `<c:tx><c:v>${esc(String(series.name ?? series.title ?? `系列${index + 1}`).slice(0, 100))}</c:v></c:tx>`;
  if (color) xml += `<c:spPr><a:solidFill><a:srgbClr val="${color.toUpperCase()}"/></a:solidFill></c:spPr>`;

  // 分类
  const cat = chart.categories;
  if (Array.isArray(cat)) {
    const vals = cat.map((v) => String(v ?? ''));
    xml += `<c:cat><c:strLit><c:ptCount val="${vals.length}"/>${vals.map((v, i) => `<c:pt idx="${i}"><c:v>${esc(v)}</c:v></c:pt>`).join('')}</c:strLit></c:cat>`;
  } else if (cat) {
    const cr = parseRange(cat, sheetName);
    if (cr.ref) {
      const vals = rangeValues(cr, rows).map((v) => String(v ?? ''));
      xml += `<c:cat><c:strRef><c:f>${esc(cr.absRef)}</c:f>${cachedXml(vals, 'str')}</c:strRef></c:cat>`;
    }
  }

  // 数值
  const val = series.values ?? series.value ?? series.data;
  if (Array.isArray(val)) {
    const nums = val.map((v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; });
    xml += `<c:val><c:numLit><c:formatCode>General</c:formatCode><c:ptCount val="${nums.length}"/>${nums.map((v, i) => `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`).join('')}</c:numLit></c:val>`;
  } else if (val) {
    const vr = parseRange(val, sheetName);
    if (vr.ref) {
      const nums = rangeValues(vr, rows).map((v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; });
      xml += `<c:val><c:numRef><c:f>${esc(vr.absRef)}</c:f>${cachedXml(nums, 'num')}</c:numRef></c:val>`;
    }
  }
  if (spec.smooth) xml += '<c:smooth val="1"/>';
  xml += '</c:ser>';
  return xml;
}

function titleXml(title) {
  if (!title) return '';
  return `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="zh-CN" sz="1200"/><a:t>${esc(String(title).slice(0, 200))}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>`;
}

function chartXml(spec, rowsBySheet) {
  const type = String(spec.type || 'column').toLowerCase();
  const series = Array.isArray(spec.series) ? spec.series : [];
  if (!series.length) throw new Error('图表至少需要一个 series（如 [{name:"销量", values:"B2:B5"}]）');
  const sers = series.map((s, i) => serXml({ ...spec, series: s }, i, spec, rowsBySheet)).join('');
  const chartTitle = titleXml(spec.title);
  let plot = '';
  let axes = '';
  const ax1 = 111111111;
  const ax2 = 222222222;
  if (type === 'pie' || type === 'doughnut') {
    if (type === 'pie') plot = `<c:pieChart><c:varyColors val="1"/>${sers}<c:firstSliceAng val="0"/></c:pieChart>`;
    else plot = `<c:doughnutChart><c:varyColors val="1"/>${sers}<c:holeSize val="50"/></c:doughnutChart>`;
  } else {
    const grouping = spec.stacked ? 'stacked' : type === 'bar' || type === 'column' ? 'clustered' : 'standard';
    if (type === 'bar' || type === 'column') {
      plot = `<c:barChart><c:barDir val="${type === 'bar' ? 'bar' : 'col'}"/><c:grouping val="${grouping}"/><c:varyColors val="0"/>${sers}<c:axId val="${ax1}"/><c:axId val="${ax2}"/></c:barChart>`;
    } else if (type === 'line') {
      plot = `<c:lineChart><c:grouping val="${spec.stacked ? 'stacked' : 'standard'}"/><c:varyColors val="0"/>${sers}<c:marker val="1"/><c:axId val="${ax1}"/><c:axId val="${ax2}"/></c:lineChart>`;
    } else if (type === 'area') {
      plot = `<c:areaChart><c:grouping val="${spec.stacked ? 'stacked' : 'standard'}"/><c:varyColors val="0"/>${sers}<c:axId val="${ax1}"/><c:axId val="${ax2}"/></c:areaChart>`;
    } else {
      throw new Error(`不支持的图表类型：${spec.type}（支持 column/bar/line/area/pie/doughnut）`);
    }
    axes = `<c:catAx><c:axId val="${ax1}"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="${type === 'bar' ? 'l' : 'b'}"/><c:tickLblPos val="nextTo"/><c:crossAx val="${ax2}"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx><c:valAx><c:axId val="${ax2}"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="${type === 'bar' ? 'b' : 'l'}"/><c:numFmt formatCode="General" sourceLinked="1"/><c:tickLblPos val="nextTo"/><c:crossAx val="${ax1}"/><c:crosses val="autoZero"/><c:crossBetween val="between"/></c:valAx>`;
  }
  const legend = spec.legend === false ? '' : '<c:legend><c:legendPos val="r"/><c:overlay val="0"/></c:legend>';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><c:chartSpace xmlns:c="${CHART_NS}" xmlns:a="${A_NS}" xmlns:r="${R_NS}"><c:date1904 val="0"/><c:lang val="zh-CN"/><c:roundedCorners val="0"/><c:chart>${chartTitle}<c:autoTitleDeleted val="0"/><c:plotArea><c:layout/>${plot}${axes}</c:plotArea>${legend}<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart><c:printSettings><c:headerFooter/><c:pageMargins b="0.75" l="0.7" r="0.7" t="0.75" header="0.3" footer="0.3"/><c:pageSetup/></c:printSettings></c:chartSpace>`;
}

function drawingXml(charts) {
  const anchors = charts.map((c, i) => anchorXml(c.chart, i, `rId${i + 1}`)).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="${XDR_NS}" xmlns:a="${A_NS}" xmlns:c="${CHART_NS}" xmlns:r="${R_NS}">${anchors}</xdr:wsDr>`;
}

function drawingRelsXml(items) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${REL_NS}">${items.map((it) => `<Relationship Id="${it.id}" Type="${it.type}" Target="${esc(it.target)}"/>`).join('')}</Relationships>`;
}

function relsXml(items) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${REL_NS}">${items.map((it) => `<Relationship Id="${it.id}" Type="${it.type}" Target="${esc(it.target)}"/>`).join('')}</Relationships>`;
}

function dPathOr(p) { return p; }

function anchorXml(chartSpec, idSeed, rid) {
  const { col, row } = parseAnchor(chartSpec.anchor);
  const widthCm = Math.max(4, Math.min(40, Number(chartSpec.width) || 12));
  const heightCm = Math.max(3, Math.min(30, Number(chartSpec.height) || 8));
  const cx = Math.round(widthCm * 360000);
  const cy = Math.round(heightCm * 360000);
  return `<xdr:oneCellAnchor><xdr:from><xdr:col>${col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:ext cx="${cx}" cy="${cy}"/><xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${idSeed + 2}" name="Chart ${idSeed + 1}"/><xdr:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></xdr:cNvGraphicFramePr></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="${CHART_NS}"><c:chart r:id="${rid}"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:oneCellAnchor>`;
}

function nextMax(zip, prefix, re) {
  let max = 0;
  Object.keys(zip.files).forEach((f) => {
    const m = f.match(re);
    if (m && f.startsWith(prefix)) max = Math.max(max, Number(m[1]) || 0);
  });
  return max;
}

/**
 * 向已有 xlsx 注入图表
 * @param {string} absPath
 * @param {Array} charts [{sheet,type,title,categories,series,anchor,width,height,stacked,legend}]
 * @param {{sheetsData?: Array<{name:string,rows:any[][]}>}} options
 */
export async function addChartsToWorkbook(absPath, charts, { sheetsData = null } = {}) {
  const list = Array.isArray(charts) ? charts : [];
  if (!list.length) return { ok: true, charts: 0 };
  const zip = await JSZip.loadAsync(await fs.readFile(absPath));
  const read = (p) => zip.file(p)?.async('string');
  const workbookXml = (await read('xl/workbook.xml')) || '';
  const wbRelsXml = (await read('xl/_rels/workbook.xml.rels')) || '';
  const rels = [];
  for (const m of wbRelsXml.matchAll(/<Relationship\b[^>]*\bId="([^"]+)"[^>]*\bTarget="([^"]+)"[^>]*\/>/g)) rels.push({ id: m[1], target: m[2] });
  // 某些写入器属性顺序不同，再反向匹配一次
  for (const m of wbRelsXml.matchAll(/<Relationship\b[^>]*\bTarget="([^"]+)"[^>]*\bId="([^"]+)"[^>]*\/>/g)) rels.push({ id: m[2], target: m[1] });
  const relMap = new Map(rels.map((r) => [r.id, r.target]));
  const sheetMap = new Map();
  for (const m of workbookXml.matchAll(/<sheet\b[^>]*\/>/g)) {
    const tag = m[0];
    const name = tag.match(/\bname="([^"]*)"/)?.[1];
    const rid = tag.match(/\br:id="([^"]+)"/)?.[1];
    if (!name || !rid) continue;
    const target = relMap.get(rid);
    if (!target) continue;
    const sheetPath = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
    sheetMap.set(name.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'"), sheetPath.replace(/\\/g, '/'));
  }
  if (!sheetMap.size) throw new Error('无法解析 xlsx 工作表映射');
  let rowsBySheet = {};
  if (Array.isArray(sheetsData)) {
    for (const s of sheetsData) if (s && s.name) rowsBySheet[s.name] = s.rows || [];
  } else {
    const { readWorkbookSheets } = await import('../sheet.js');
    const { sheets } = await readWorkbookSheets(absPath);
    rowsBySheet = Object.fromEntries(sheets.map((s) => [s.name, s.rows || []]));
  }
  const firstSheet = [...sheetMap.keys()][0];
  let chartNo = nextMax(zip, 'xl/charts/', /chart(\d+)\.xml$/);
  const added = [];
  // 按工作表分组
  const groups = new Map();
  for (const specInput of list) {
    const spec = { ...specInput };
    spec.sheet = spec.sheet || firstSheet;
    if (!sheetMap.has(spec.sheet)) spec.sheet = firstSheet;
    const sheetPath = sheetMap.get(spec.sheet);
    if (!groups.has(sheetPath)) groups.set(sheetPath, { sheet: spec.sheet, charts: [] });
    chartNo += 1;
    const cPath = `xl/charts/chart${chartNo}.xml`;
    zip.file(cPath, chartXml(spec, rowsBySheet));
    groups.get(sheetPath).charts.push({ chart: spec, chartPath: cPath, chartNo });
    added.push({ sheet: spec.sheet, type: spec.type || 'column', title: spec.title || '', chart: cPath });
  }
  if (!added.length) return { ok: true, charts: 0, skipped: 0 };
  let drawingNo = nextMax(zip, 'xl/drawings/', /drawing(\d+)\.xml$/);
  let ct = (await read('[Content_Types].xml')) || '';
  const addOverride = (part, type) => {
    if (!ct.includes(`PartName="${part}"`)) ct = ct.replace('</Types>', `<Override PartName="${part}" ContentType="${type}"/></Types>`);
  };
  for (const [sheetPath, group] of groups) {
    const sheetRelsPath = sheetPath.replace(/worksheets\/([^/]+)$/, 'worksheets/_rels/$1.rels');
    let sheetRels = (await read(sheetRelsPath)) || `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${REL_NS}"></Relationships>`;
    // 找工作表已有的 drawing 关系（例如 xlsx_add_chart 第二次追加）
    let existingDrawingPath = null;
    let existingDrawingRid = '';
    for (const m of sheetRels.matchAll(/<Relationship\b[^>]*\bId="([^"]+)"[^>]*\bType="[^"]*\/drawing"[^>]*\bTarget="([^"]+)"[^>]*\/>/g)) {
      existingDrawingRid = m[1];
      const t = m[2].replace(/^\.\.\//, '');
      existingDrawingPath = t.startsWith('xl/') ? t : `xl/${t}`;
    }
    for (const m of sheetRels.matchAll(/<Relationship\b[^>]*\bTarget="([^"]+)"[^>]*\bType="[^"]*\/drawing"[^>]*\bId="([^"]+)"[^>]*\/>/g)) {
      if (existingDrawingPath) break;
      const t = m[1].replace(/^\.\.\//, '');
      existingDrawingPath = t.startsWith('xl/') ? t : `xl/${t}`;
      existingDrawingRid = m[2];
    }
    let drawingPath;
    let drawingRid;
    if (existingDrawingPath && zip.file(existingDrawingPath)) {
      // 追加到已有 drawing：保留原 anchors 与关系
      drawingPath = existingDrawingPath;
      drawingRid = existingDrawingRid;
      const dRelsPath = drawingPath.replace(/drawings\/([^/]+)$/, 'drawings/_rels/$1.rels');
      let dRels = (await read(dRelsPath)) || `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${REL_NS}"></Relationships>`;
      let maxDRid = 0;
      for (const m of dRels.matchAll(/\bId="rId(\d+)"/g)) maxDRid = Math.max(maxDRid, Number(m[1]) || 0);
      const startRid = maxDRid + 1;
      const newAnchors = [];
      group.charts.forEach((c, i) => {
        const rid = `rId${startRid + i}`;
        dRels = dRels.replace('</Relationships>', `<Relationship Id="${rid}" Type="${R_NS}/chart" Target="../charts/${c.chartPath.split('/').pop()}"/></Relationships>`);
        newAnchors.push(anchorXml(c.chart, i + 1000, rid));
      });
      let dXml = await read(drawingPath);
      dXml = dXml.replace('</xdr:wsDr>', `${newAnchors.join('')}</xdr:wsDr>`);
      zip.file(drawingPath, dXml);
      zip.file(dRelsPath, dRels);
    } else {
      drawingNo += 1;
      drawingPath = `xl/drawings/drawing${drawingNo}.xml`;
      const dRelsPath = `xl/drawings/_rels/drawing${drawingNo}.xml.rels`;
      zip.file(dPathOr(drawingPath), drawingXml(group.charts));
      zip.file(dRelsPath, drawingRelsXml(group.charts.map((c, i) => ({ id: `rId${i + 1}`, type: `${R_NS}/chart`, target: `../charts/${c.chartPath.split('/').pop()}` }))));
      let maxRid = 0;
      for (const m of sheetRels.matchAll(/\bId="rId(\d+)"/g)) maxRid = Math.max(maxRid, Number(m[1]) || 0);
      drawingRid = `rId${maxRid + 1}`;
      sheetRels = sheetRels.replace('</Relationships>', `<Relationship Id="${drawingRid}" Type="${R_NS}/drawing" Target="../drawings/drawing${drawingNo}.xml"/></Relationships>`);
      zip.file(sheetRelsPath, sheetRels);
      let sheetXml = await read(sheetPath);
      if (sheetXml) {
        if (!/xmlns:r=/.test(sheetXml.slice(0, 1000))) sheetXml = sheetXml.replace(/<worksheet\b/, `<worksheet xmlns:r="${R_NS}"`);
        sheetXml = sheetXml.replace('</worksheet>', `<drawing r:id="${drawingRid}"/></worksheet>`);
        zip.file(sheetPath, sheetXml);
      }
      addOverride(`/${drawingPath}`, CT_DRAWING);
    }
    for (const c of group.charts) addOverride(`/${c.chartPath}`, CT_CHART);
  }
  zip.file('[Content_Types].xml', ct);
  const buf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  // P2-6：先备份 + 临时文件原子替换，避免中途失败损坏原文件
  try { await fs.copyFile(absPath, absPath + '.bak'); } catch { /* ignore */ }
  const tmp = `${absPath}.${process.pid}.${Date.now().toString(36)}.tmp`;
  await fs.writeFile(tmp, buf);
  await fs.rename(tmp, absPath);
  return { ok: true, charts: added.length, added, skipped: list.length - added.length };
}
