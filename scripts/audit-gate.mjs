#!/usr/bin/env node
// Dependencies audit gate：critical 必须为 0；high 必须在已知接受清单中，否则失败。
import { spawnSync } from 'node:child_process';

const ACCEPTED = {
  cheerio: 'DOM/HTML 解析仅用于本地抓取内容；输入受 safeFetch/大小限制；升级到 1.x 链路仍受影响，记录接受待上游修复',
  'cheerio-select': 'cheerio 传递依赖；同上',
  'css-select': 'cheerio 传递依赖；同上',
  domutils: 'cheerio 传递依赖；解析深度/宽度受输入大小限制',
  exceljs: 'xlsx 读写用于本地用户文档；unzipper/uuid 传递风险，未接受远程不可信压缩包',
  htmlparser2: 'cheerio/linkedom 传递依赖；本地解析',
  linkedom: '本地 HTML 解析（站点/抓取）；不加载远程脚本',
  parse5: 'cheerio 传递依赖；解析输入大小受限',
  'parse5-htmlparser2-tree-adapter': 'cheerio 传递依赖',
  'parse5-parser-stream': 'cheerio 传递依赖',
  'pdfjs-dist': '本地 PDF 预览；CSP sandbox；升级 6.x 需要改 legacy 构建路径，列入 1.0.x 升级',
  unzipper: 'exceljs 传递依赖；不处理不可信 zip（本地文档）',
  'image-size': 'pptxgenjs 传递依赖；图片尺寸探测输入来自本地文档',
  xlsx: '无 npm 可用修复；仅本地用户文档；已记录风险接受，1.0 前评估替换/升级',
  ws: 'WebSocket 服务（浏览器面板/本地控制）只监听已认证的本机连接；高风险公告已登记，升级待审计修复版本',
};
const registry = process.env.AEGIS_AUDIT_REGISTRY || '';
const args = ['audit', '--omit=dev', '--json', ...(registry ? ['--registry', registry] : [])];
const r = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', args, { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024, timeout: 120000 });
let data = null;
try { data = JSON.parse(r.stdout || ''); } catch { /* handled below */ }
if (!data || !data.metadata) {
  console.error('audit gate: 无法获取 npm audit JSON（registry 不可用或输出非法）');
  if (r.stderr) console.error(String(r.stderr).slice(0, 1000));
  process.exit(2);
}
const vulns = data.vulnerabilities || {};
const summary = data.metadata.vulnerabilities || {};
const unaccepted = [];
for (const [name, v] of Object.entries(vulns)) {
  if (v.severity === 'critical') unaccepted.push(`${name}: critical`);
  if (v.severity === 'high' && !ACCEPTED[name]) unaccepted.push(`${name}: high (not accepted)`);
}
console.log(`audit gate: critical=${summary.critical || 0} high=${summary.high || 0} moderate=${summary.moderate || 0} low=${summary.low || 0}`);
for (const [name, reason] of Object.entries(ACCEPTED)) if (vulns[name]) console.log(`accepted: ${name} (${vulns[name].severity}) — ${reason}`);
if (unaccepted.length) { console.error('FAIL: ' + unaccepted.join('; ')); process.exit(1); }
if ((summary.critical || 0) > 0) { console.error('FAIL: critical vulnerabilities present'); process.exit(1); }
console.log('RESULT: PASS');
