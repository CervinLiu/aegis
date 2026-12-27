# 验收报告 · Phase 1（Block 1 P0 安全与数据底线）

日期：2026-12-19
状态：**Gate A 通过（26/26 测试通过）**

## 测试结果
```bash
cd /root/workspace/work-harness && bash scripts/test-linux.sh
```
- tests 26 / pass 26 / fail 0（约 38 秒，Linux 测试副本 wh-test，隔离数据目录）

| 测试文件 | 覆盖 |
|---|---|
| 00-baseline | 服务启动、配置/工作目录隔离、docx/xlsx/pptx 工具冒烟 |
| 10-security-auth | API 无 token 401、错 token 401、Host 伪造 403、Origin/Sec-Fetch-Site 校验、HttpOnly+SameSite=Strict Cookie、WS 握手鉴权 |
| 11-security-sandbox | `/api/files/raw|download|preview` 敏感文件拒绝、路径穿越、uploads 只读另存、HTML/SVG XSS 头、docx 损失性保存 409、工具层沙箱、code-project safeRoot |
| 12-approvals-config | 默认 autoApprove=false、L0/L1/L2/L3 策略、未知工具 L3、permissions.json 生效、审批 conversationId 绑定、配置深拷贝隔离、会话模型覆盖不落明文 Key |
| 13-emergency-ssrf | 急停覆盖 browser/window/screen/computer/background；web_fetch 拒回环/私网/链路本地/元数据（含十进制/十六进制/IPv6 映射）；重定向逐跳校验（代码）；测试开关仅测试用 |
| 14-office-edit | docx 跨 run 替换+XML 转义+计数只统计文本节点+产物可读回；pptx 替换；含页眉 docx 只读+拒绝重建；.pptx 预览死分支；.doc 不可在线保存；GBK 文本替换保编码 |
| 15-xlsx-pptx-media | xlsx 表头加粗/冻结首行/列宽、编辑保留样式与数字类型、替换保留公式；PPT 分页不截断/代码块保留/不误剥下划线；无音轨视频变速、倒放护栏；媒体 AI 超时封装、生图参数适配、生视频即时完成、SRT 规范化 |
| 16-concurrency | 计划校验失败不泄漏 busy 锁、队列原子交接串行执行（mock LLM 验证 maxActive=1）、正在执行的轮次可取消并清空排队 |

## 主要代码改动
- 新增：`server/security.js`（令牌/Host/Origin/Cookie/WS 鉴权）、`server/net-guard.js`（SSRF/私网拦截+重定向守卫）、`server/office-text.js`（Office XML 文本节点替换）、`tests/*`、`scripts/*`。
- 服务入口：全部 `/api/*` 鉴权中间件、页面下发 HttpOnly Cookie、`/ws/browser` verifyClient、`/api/files/raw` 防 XSS 头、`/api/files/save` 路径/docx 保真校验、对话执行 busy 锁 try/finally + 原子队列交接 + `/api/conversations/:id/cancel`。
- 安全：`util.resolveDataPath` 白名单根+符号链接检查+`resolveWorkspacePath`；审批默认拒绝+风险矩阵+权限文件镜像；配置每轮 structuredClone 且显式传 LLM；会话覆盖只存 apiId（旧数据自动迁移进 apis[]，不再落明文 Key）；工具层全局急停；黑名单大小写不敏感+二次确认；默认黑名单；SSRF 接入 web_fetch/browser_open/navigate；媒体输出格式白名单与参数校验。
- 文档：docx/pptx 文本节点级替换、GBK 保持编码、docx 损失性元素检测（只读+禁止重建保存）、`.doc`/`.pptx` 分派修复、xlsx 换 exceljs（样式/公式/合并/类型/冻结/加粗）、PPT 分页不截断与代码块完整保留。
- 媒体：变速自动探测音轨、倒放时长/分辨率护栏、音频编码表、AI 媒体全链路超时、gpt-image 参数适配、生视频即时完成/取消处理、SRT 规范化、视频理解临时文件清理。

## 未在本机验证 / 待 Windows
- `.doc` 经 Office COM 转换成功路径（代码已修，Linux 无 Office；测试只验证走 Office 分支与错误信息）。
- PowerShell/UIA/PrintWindow/WinRT OCR/Office COM/Windows 版 ffmpeg 真机路径。
- B1-09 的 `edge.js` PDF 生成、Office COM 孤儿进程清理等属 P1/P2，见 Block 1 剩余台账。
- 原始 zip 未改；新纯 JS 依赖 `exceljs` 尚未同步进 `app/node_modules`（打包前处理）。

## 遗留（后续阶段）
- Block 1 剩余：A13/A17/A18、B10/B11/B19/B20/B23/B24/B26/B28-B31、C6-C42 等（见 `docs/执行进度.md`）。
- Block 2/3/4 待执行。
