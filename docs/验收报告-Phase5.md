# 验收报告 · Phase 5（回归、打包、交付文档）

日期：2026-12-19
状态：**Gate E 通过（真实模型 50 任务跑分因缺 API Key + Windows 真机未执行，已如实列明）**

## 1. 最终回归
```bash
cd /root/workspace/work-harness && bash scripts/test-linux.sh
```
- **105 tests / 105 pass / 0 fail**（Linux 测试副本；隔离数据目录；v0.9.2 轮次后复跑）
- 测试文件：00-baseline(2)、10-security-auth(3)、11-security-sandbox(3)、12-approvals-config(4)、13-emergency-ssrf(3)、14-office-edit(5)、15-xlsx-pptx-media(4)、16-concurrency(2)、20-kernel-basic(10)、21-kernel-agent(7)、30-code-eng(4)、31-docs(4)、32-info(3)、33-cli-priority(2)、34-research-features(5)、35-audit-fixes(6)、36-lowrisk(5)、37-new-capabilities(5)、38-scheduler(12)、39-expansions(2)、40-audit-p0(5)、41-durable-workflow(2)、42-model-contract(2)、43-mcp-compat(2)、44-governance(3)。
- 覆盖：鉴权/路径沙箱/审批/急停/SSRF/XSS/文档保真/并发、内核并行/懒加载/重试/续跑/规则/hooks/压缩/本地模型、代码工程、文档/PDF、信息检索、CLI/插队、信任/Repo Map/worktree/规格/知识库/导出导入/@引用/目标/心跳/只读子代理/角色路由。

## 2. 交付包
- 源码仓库：`/root/workspace/work-harness`（git 提交 `0c9dc44`，基线 tag `v0.8.0`，各阶段提交可回滚）。
- 便携包：`/root/workspace/Work-Harness-FromAlpha-v0.9.1.zip`（182 MB）
  - 手机下载目录副本：`/sdcard/Download/DSH-Go/Work-Harness-FromAlpha-v0.9.1.zip`
  - SHA256：见同目录 `Work-Harness-FromAlpha-v0.9.1.zip.sha256`（以最终 zip 的校验和文件为准）
  - 解压校验通过（unzip -tq: No errors detected）；已排除 `.git` 与 `app/data`；包含 `app/node_modules`（Windows 原依赖 + 208 个新增纯 JS 包）。
- 新增纯 JS 依赖（已同步进便携包）：exceljs、@modelcontextprotocol/sdk、typescript、postcss、@mozilla/readability、linkedom 及其传递依赖。
- 未重建/未重签 EXE 与安装器（沿用 v0.8.0 壳；版本资源仍显示 0.8.0）。

## 3. 文档
- `README-先看这里.md`、`使用说明.md`、`使用说明.txt`：v0.9.0 更新摘要、CLI/扩展/信任/权限/已知限制已与实现对齐；删除 debug.log。
- `app/public/i18n.js`：增加 v0.9.0 中英文变更日志；修正“插件系统”旧文案为 MCP + 本地技能/斜杠命令/hooks。
- `docs/执行进度.md`：四大块逐项销号（含未完成项如实标注）。
- `docs/验收报告-Phase0~5.md`、`docs/验收报告-v0.9.0.md`、`docs/WINDOWS_验证清单.md`。
- `docs/竞品调研/`：23 产品功能清单、差距矩阵、20 项本地 backlog、方法论与 275 条来源。

## 4. 第一轮审计后修订（2026-12-19）
- 版本元数据升级到 0.9.0（package.json/server/index.js/About）；移除伪插件系统及路由/面板；测试平台预检、mock 清理与超时看门狗；`scripts/test-linux.sh` 自举 Linux 依赖。
- 修复符号链接沙箱逃逸与 L3 审批配置绕过；新增 hooks 信任门禁、急停全覆盖、browser_evaluate 审批运行层测试（tests/35）。
- 详见 `docs/审计响应-第一轮.md`；当前测试 **67/67**。

## 4.5 v0.9.1 增补（2026-12-20）
- 低危 C22/C23/C27/C31/C32/C33 清零；补齐 docx 图片/xlsx 图表/PDF 中文水印/Anthropic thinking/多轮上下文；新增调度内核/框架/注册体系与能力扩展；测试 91 项。详见 `docs/验收报告-v0.9.1.md` 与 `docs/调度框架.md`。

## 5. 未完成 / 待外部条件（如实说明）
- **Windows 真机验证**：EXE/WebView2、PowerShell/UIA/PrintWindow、WinRT OCR、Office COM、Edge 浏览器/PDF、Windows 原生 ffmpeg/sharp 未在本机（Android Linux）实跑；请按 `docs/WINDOWS_验证清单.md` 核对。`.doc` 读取成功路径依赖 Office COM。
- **真实模型 50 任务基准**：需要用户 API Key + Windows 真机；本轮交付了自动化功能测试与 50 任务清单（见 `docs/50任务验收清单.md`），未做真实模型对比跑分。
- **真实第三方 API/MCP**：搜索/媒体/LLM 用本地 mock 验证协议；MCP 仅 mock stdio，HTTP 传输未联网实测。
- **功能缺口（v0.9.1 后）**：在线编辑含图/页眉等复杂 docx 仍为只读保护（可用结构化块编辑无损编辑）；xlsx 图表无法回显读取；真实模型 50 任务基准与第三方 API 连通性未跑。
- **低危 Block1 遗留**：无（C22/C23/C27/C31/C32/C33 已于 v0.9.1 修复并有测试）。

## 6. 使用提示
- 首次启动后：网页版首页会自动下发会话 Cookie；CLI 读 `app/data/auth-token` 或用 `--token`。
- 若工作区含本地配置（AGENTS.md/hooks/MCP 等），先在右上角「记忆与扩展」点「信任当前工作区」，否则处于受限模式。
- 运行测试（Linux 开发环境）：`bash scripts/test-linux.sh`；Windows 源码测试：在 `app` 下 `npm test`（需先 `npm install`）。
