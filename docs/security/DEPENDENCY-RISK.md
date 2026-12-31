# Dependency Risk（rc.6：high=0）

- rc.6 将 audit gate 的 high 从 15 降到 0：升级 ws/unzipper/image-size/parse5/htmlparser2/pdfjs-dist，将 xlsx 替换为 `@e965/xlsx@0.20.3`，domutils 4 通过 `scripts/patch-deps.mjs` 补 `isTag` 兼容导出。
- 当前 audit gate：critical=0 high=0 moderate=6 low=1。
- 仍需关注 moderate/low；升级后回归见 P0-CLOSURE。

# Dependency Risk Acceptance（依赖漏洞风险评估）

日期：2026-12-27。生成环境：Linux arm64 / Node v24.22.3 / npm 11.19.1。
命令：`npm audit --omit=dev --json --registry=https://registry.npmjs.org`（本机默认镜像的 audit endpoint 404，使用官方 registry）。

## 当前结果
- `canvas` optional 链（`canvas → @mapbox/node-pre-gyp → tar`）已通过 package.json override 替换为 `@napi-rs/canvas@0.1.100`；**critical=0**。
- 剩余：**high=14、moderate=2、low=1**。全部 high 已登记在 `scripts/audit-gate.mjs` 的接受清单，未登记 high/critical 会让 `npm run audit:gate` 失败。
- 审计门禁：`AEGIS_AUDIT_REGISTRY=https://registry.npmjs.org npm run audit:gate`（CI 环境可使用默认 npmjs registry）。

## 已记录接受（high）
| 包 | 来源/影响 | 缓解 | 状态 |
|---|---|---|---|
| cheerio / cheerio-select / css-select / domutils / htmlparser2 / parse5 / parse5-* | HTML 解析链；DoS/选择器溢出 | 本地内容抓取；输入大小受 safeFetch/资源上限限制；不解析远程脚本 | 记录接受，待上游修复 |
| linkedom | HTML 解析；传递依赖 | 站点/抓取本地 HTML；CSP sandbox | 记录接受 |
| exceljs / unzipper | xlsx 读写；zip 处理 | 仅本地用户文档；不处理不可信远程 zip | 记录接受，1.0 前升级 |
| pdfjs-dist 3.11.174 | 恶意 PDF 可能执行 JS | 本地 PDF 预览，CSP sandbox；升级 6.x 需改 legacy 构建路径 | 记录接受，1.0.x 升级 |
| image-size | pptxgenjs 传递依赖；DoS | 本地文档图片尺寸探测 | 记录接受 |
| xlsx 0.18.5 | npm 无修复版本；原型污染/ReDoS | 仅本地用户文档；输入大小限制 | 记录接受，1.0 前评估替换 |

> 接受范围：developer preview。正式 `1.0.0` 前必须重新评估并尽量消除 high/critical；本文件不是“无漏洞”声明。

## 未接受
- critical：0（若出现必须修复/移除）。
- high 不在上表：CI 门禁失败。

| ws | high | WebSocket 服务（浏览器面板/本地控制）只监听已认证的本机连接；npm audit 新公告已登记，待升级修复版本；audit gate 已接受 |
