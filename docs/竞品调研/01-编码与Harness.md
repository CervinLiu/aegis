# 竞品调研 01：编码与 Harness

> **调研日期**：2026-12-19  
> **覆盖产品**：DeepSeek Harness（DSH）、Claude Code、OpenAI Codex（CLI 与 Cloud）、GitHub Copilot coding agent（含同产品本地形态 Copilot CLI 对照）  
> **调研方式**：多轮 `web_search` / `web_fetch`（20+ 次有效检索与抓取），优先官方文档、CHANGELOG、GitHub README 与 Release Notes；查不到的写“未证实”，不编造。  
> **冲突处理**：官方文档、官方 Release 与官方 API 优先；第三方仅用于交叉核对版本日期。  
> **离线分类**：A = 纯本地、无外部服务；B = 需要模型但无厂商云依赖（用户自带端点或本地模型）；C = 依赖厂商云/账号/在线服务（**不抄**）。  
> **Work Harness 硬约束**：不做插件加载器/插件市场、本地优先、BYO-Key、Windows 桌面。  
> **说明**：以下“最新版本”均指截至 2026-12-19 可公开查到的最新版本；托管型产品的“版本”与本地 CLI 版本分开标注。

## 0. 版本与形态总览

| 产品 | 出品方 | 形态 | 截至 2026-12-19 的最新版本/日期 | 主要入口 |
|---|---|---|---|---|
| DeepSeek Harness（DSH） | DeepSeek AI | 开源 agent harness（MIT；一切皆插件/Cordis；开发者预览） | **v0.3.0-rc.4 预发布，2026-12-17**（官方 tag 页；发布日期由第三方 Release 聚合记录交叉核对，见 S4） | Web UI（默认 `127.0.0.1:3080`）、桌面端、CLI/headless、Python SDK |
| Claude Code | Anthropic | 终端编码智能体 + IDE/桌面/Web/移动端 + Agent SDK | **v2.1.353，2026-12-18**（GitHub Release） | CLI、VS Code、JetBrains、Desktop、Web、iOS/Android、Agent SDK |
| OpenAI Codex | OpenAI | 编码智能体套件：CLI + IDE 扩展 + 桌面 Codex App + Codex Cloud | **0.179.0，2026-12-17**（GitHub Release） | TUI、IDE、ChatGPT 桌面 Codex App、Web/移动端 Cloud、app-server/SDK |
| GitHub Copilot coding agent | GitHub/Microsoft | GitHub 托管异步编码代理；官方现称 “Copilot in the cloud” 体验的一部分，旧称 “coding agent/cloud agent” | **coding agent 无公开版本号**；官方 2026-10-28 合并云体验，2026-12-15 更新云会话能力；同产品本地形态 **Copilot CLI 1.0.129，2026-12-18** | github.com、GitHub Mobile、Copilot app、VS Code、Copilot CLI |

---

## 1. DeepSeek Harness（DSH）

### 1.1 概况

DeepSeek Harness（`dsh`）是 DeepSeek AI 开源的 agent harness，基于 Cordis 的“一切皆插件”架构：模型适配器、工具注册表、会话日志、agent loop、沙箱、审批、UI 均可替换。官方明确其为 **developer preview**，会做兼容性破坏变更。它支持浏览器 Web UI、桌面端、CLI/headless 和 Python SDK；`npx @deepseek-ai/dsh web` 默认在 `127.0.0.1:3080` 启动 Web UI。[S1][S2][S5][S12]

截至 2026-12-19，官方 Releases 页最新为 **v0.3.0-rc.4（预发布）**；0.3.0 系列已包含 alpha/rc 多个版本，官方升级说明涉及 Node 最低版本、Session/Agent 接口、工具注册表、PTC 与文件编辑工具调整。[S2][S3][S4]

### 1.2 功能矩阵

| 维度 | 当前功能与边界 |
|---|---|
| 上下文与记忆 | 会话是**仅追加的 SessionEvent 日志**，LLM 消息历史由日志派生，可回放；支持手动/自动上下文压缩，并可在侧栏预览压缩摘要；支持导入 DeepSeek 官网历史对话，导入后成为工作区会话。[S9][S11][S2] **原生跨会话长期记忆未证实**：官方文档只提供通过 MCP 外接 Memorix、MCP Reference Memory、Engram 的参考配置，且明确“交付组合不包含任何记忆服务器，不传 patch 则默认关闭”。[S10] |
| 计划与任务 | `/plan` 计划模式：可选、按 agent 记录、**软性指引**，注册 `exit_plan_mode` 工具和 `/plan` 命令；是否允许写入仍由沙箱/审批决定，计划模式本身不冻结工具。[S6] 另有待办清单、未完成事项提醒（默认关闭、可选开启）和实验性时间线（任务树、阻塞事项、进展报告、会话讨论记录）。[S2] |
| 会话生命周期 | 支持会话分支/fork、侧栏对话 `/side`、把会话拖到右侧栏续聊、已读/未读、归档全部会话、会话状态面板（环境/变更请求/子智能体/后台任务）；实验性会话续跑插件支持重启后恢复被中断会话；会话存储默认 JSONL，可配实验性 SQLite 后端。[S2][S9] |
| 执行安全/权限/沙箱 | 沙箱模式 + 审批策略 + `permissionMode`；支持 workspace-write 内暂存/提交；工具请求更高权限需审批，请求更低权限时沿用当前权限；CUA 按应用授权并可记住，系统键鼠需额外授权。官方 release 还记录 Windows CUA 在失败/取消时释放已按下的键鼠、后台输入与拖拽、以及工具结构化错误码。[S2][S13] |
| 工具与扩展 | MCP 客户端、官方连接器（Linear、Notion、腾讯文档、飞书、企业微信、腾讯会议、钉钉等）、按需加载 MCP 工具、从 Codex/Claude Code 导入 MCP 服务器；本地 skill 目录（项目 `.dsh/skills`、用户 `<DSH_HOME>/skills`、随包 Office 等）与模型侧 `skill` 工具；斜杠命令（如 `/plan`、`/compact`、`/side`、`/office`）；插件体系/Cordis；CUA 可作为 `cua-mcp` 以 MCP 服务器形式提供给外部客户端。官方 session 文档提到 `dsh-hook-protocol` 的 hook 桥接记录，但**未证实存在 Claude Code 式用户级 `hooks.json` 配置**。[S2][S8][S9][S13][S14] |
| 代码工作流 | 提供 read/glob/grep、Bash、`apply_patch` 文件编辑、Node PTC（用代码编排多步工具调用）、Git worktree（自定义分支、从远端分支创建、首条消息后创建）、本地变更暂存/还原、diff 评审；代码审阅页集中处理 GitHub PR / GitLab MR，可在页内与智能体协作审阅。**未见独立代码地图（未证实）**，由搜索/读取/PTC/代码审阅替代。[S2] |
| 多代理与并行 | 子智能体是独立会话，可选模型、图片附件，支持父子消息来源/通知；`list_agents` 返回子智能体并发占用、上限与成员；智能体团队（agent team）有任务领取、任务板与开销说明；实验性时间线展示任务树；主/子对话可分别切换模型。[S2] |
| 自动化 | Web profile 自带 Host Schedule 服务与“自动化任务”页：提醒含名称、指令、开始时间（UTC 或 IANA 时区）与 RFC 5545 RRULE；可投递到当前会话、首次新建并复用、或每次新建；支持手动创建、立即执行、暂停/恢复/删除；停机后只补发最近一次错过的触发，崩溃后可能重复投递，同一提醒每次投递至少间隔 1 分钟。[S7][S14] 另有后台任务、会话续跑插件、待办提醒。[S2] |
| 办公文档与交付物 | `/office` 统一提供 Word、PowerPoint、Excel 指引；内置 Office 技能；桌面端 Office 文档原生预览、缩放、全屏演示（实验性 Desktop 插件）；PDF 可使用内置 Python 的 pypdf；Office 工具命名为 `document_*`；PDF 渲染可指定后端，Linux 平台使用原生二进制替代 WASM。[S2] |
| 电脑/浏览器操作 | 自动电脑操作（CUA）从 0.3.0-rc.3 起在 Windows/macOS **默认开启**：按应用授权、投屏预览、虚拟指针、尽量后台键鼠、支持拖拽；桌面端可用浮窗预览最近操作窗口；可通过 `cua-mcp` 作为 MCP 服务器；官方 CUA 支持 macOS 14+、Windows 11 x64，不支持 WSL，部分系统应用不支持，锁屏/UAC 会阻断。**未证实有独立浏览器扩展**；浏览器窗口可由 CUA 操作，网页工具为 `web_fetch`/`web_search`（需网络）。[S2][S13] |
| 体验与本地化 | Web UI、桌面端、CLI/headless、Python SDK；Web 远程连接设置（二维码、登录链接、设备配对）；中文优先；语音输入使用 DeepSeek 云端转写，朗读插件使用 DeepSeek TTS（实验性）；实验性 IM 插件支持 QQ、Telegram、飞书、Lark；插件市场支持 Git 仓库作为来源；移动端 Web 有中文输入法适配修复记录。[S1][S2][S12] |

> **本节主要来源**：S1–S14。

### 1.3 关键特色（5 条）

1. **事件溯源的完整可追踪性**：会话是仅追加日志，模型看到的内容、工具调用、子智能体调度、压缩摘要都可回放/审计；轨迹页能看到当时生效的提示词与工具增删。[S9][S2]
2. **多表面、多入口的本地工作台**：同一套 DSH 可跑 Web UI、桌面端、CLI/headless、Python SDK；远程 Web 连接、二维码/设备配对、IM 机器人和连接器扩展了使用场景。[S1][S2][S12]
3. **桌面能力直接内置**：CUA 默认开启、Office/PDF 工作流、Git worktree/代码审阅、本地变更管理，使 DSH 不只是“写代码的终端”。[S2][S13]
4. **计划、任务、自动化与多代理形成闭环**：`/plan`、待办提醒、Schedule RRULE、会话续跑、子智能体/团队与时间线共同覆盖长任务生命周期。[S2][S6][S7]
5. **开源 MIT 与 BYO 模型端点**：模型适配器、工具、会话、沙箱、UI 都可替换；提供 Python SDK、headless 与自定义模型 API，适合做本地/私有化底座。[S1][S5][S12]

### 1.4 已知痛点/坑（4 条）

1. **开发者预览、兼容性破坏与升级适配成本**：官方明确会破坏兼容性；0.3.0 的变更牵涉 Node 最低版本、Session/Agent 接口、插件配置、工具注册表、文件编辑模式与 PTC 机制，旧插件/自定义配置需要迁移。[S1][S2]
2. **能力高度依赖插件与配置层**：插件市场、连接器、记忆 MCP、IM、语音等均为可选组件；官方 README 与架构文档强调 profile、bundle、patch 的组合，部署与排障需要理解配置层。[S5][S10][S2]
3. **CUA 的权限与平台限制**：macOS 14+、Windows 11 x64，不支持 WSL；部分系统应用不支持；锁屏/UAC 会阻断；系统级键鼠需单独授权。官方建议 CUA 使用 DeepSeek-V4.1-Flash-1214 及以后模型，旧模型不推荐，这意味着更换 BYO 模型时 CUA 效果可能下降。[S13]
4. **长期记忆并非开箱即用**：官方没有原生跨会话长期记忆；外接记忆 MCP 为默认关闭的参考配置，需要用户自行安装/配置服务器。[S10]

### 1.5 离线功能清单与分级

| 功能 | 分类 | 说明/边界 |
|---|---|---|
| 本地文件读写、glob/grep、Bash、git/diff、worktree、本地变更暂存/还原 | A | 工具执行本身不依赖外部服务；由模型决定如何调用。 |
| 沙箱/审批/权限策略执行 | A | 策略与审批在本地判定；无模型也可拒绝/要求确认。 |
| 仅追加会话日志、轨迹、回放、压缩摘要查看、会话分支/归档 | A | 日志与摘要在本地；生成压缩摘要需要模型。 |
| 本地 skill 目录发现（`.dsh/skills`、`<DSH_HOME>/skills`、随包 Office skill） | A | 目录扫描与 skill 目录本身本地；执行 skill 内容需模型。 |
| 本地 MCP stdio 服务器接入（本地记忆、数据库、文件等） | A | 远程 MCP/OAuth 连接器属于 C。 |
| 计划模式、待办清单、任务分解、当前会话续跑 | B | 需要模型；可走自带模型端点。 |
| 代码编辑/apply_patch、PTC、代码审阅、测试修复 | B | 需要模型；工具本地执行。 |
| 子智能体/智能体团队、上下文压缩、会话续跑插件 | B | 需要模型；并发与日志本地。 |
| Schedule/自动化任务、后台任务 | B | 调度器本地，执行任务需要模型；远端/云功能不在此列。 |
| Office/PDF 文档工作流（`/office`、`document_*`、pypdf） | B | 文档处理可在本地；需要模型决定编辑内容。 |
| CUA 桌面操作 | B | 键鼠与截屏本地；需要模型识别与决策；平台限制见上。 |
| BYO/本地模型端点、Python SDK/headless | B | 需要模型；不依赖 DeepSeek 云账号。 |
| 外接本地记忆 MCP（Memorix / MCP Reference Memory / Engram） | B | 需自行安装；默认关闭；不要与厂商云记忆混淆。 |
| DeepSeek 账号登录、DeepSeek 会话导入、DeepSeek 服务端搜索、云端语音转写/朗读 | C | 依赖 DeepSeek 账号/云；不抄。 |
| 官方连接器（飞书/腾讯文档/Notion/Linear 等）、远程 MCP、IM 机器人、插件市场在线安装 | C | 在线服务/账号授权；不抄。 |
| `web_fetch`/`web_search` 与远程 Web 连接 | C | 需要互联网；远程 Web 为自托管，但不在离线清单内。 |

---

## 2. Claude Code

### 2.1 概况

Claude Code 是 Anthropic 的编码智能体，核心是终端 CLI，同时提供 VS Code/JetBrains 扩展、桌面 App、Web、iOS/Android、Chrome 扩展与 Agent SDK；各表面共用同一套引擎，CLAUDE.md、settings、MCP 等可跨表面复用。多数表面需要 Claude 订阅或 Anthropic Console 账号；终端 CLI、VS Code、JetBrains 也支持第三方模型提供商。[S15]

最新版本为 **v2.1.353（2026-12-18）**；官方 changelog 顶部日期为 2026-12-18，包含 MCP 服务器提供的 skills GA、并行 `claude -p` 输出改进、权限/沙箱/后台任务修复等。[S16][S17]

### 2.2 功能矩阵

| 维度 | 当前功能与边界 |
|---|---|
| 上下文与记忆 | `CLAUDE.md`/`AGENTS.md` 项目指令在每次会话开始时读取；Claude 会在工作中自动积累跨会话的 auto memory；changelog 提到 `MEMORY.md` 与 `CLAUDE.md` 在压缩后的一致性修复；子代理可配置持久 `memory` 目录（user/project/local 范围）。支持自动/手动上下文压缩。[S15][S16][S22] |
| 计划与任务 | 有 plan mode（只读探索、计划审批后执行）；plan 模式会向模型注入计划指导，但强制边界仍由权限/沙箱决定；agent teams 提供共享任务列表（pending/in-progress/completed、依赖、文件锁）；支持 `/goal`、后台任务与 Monitor 工具。[S15][S18][S16] |
| 会话生命周期 | `--resume`/`--continue`、会话分叉/分支（`/branch`）、checkpoint/rewind（`/rewind` 或 `/undo`，保留最近 100 个 checkpoint 的文件快照）；后台会话；Remote Control（从手机/浏览器接管本地会话）；`claude --teleport` 从云端会话拉回终端；`/desktop` 在桌面 App 继续；Web/云会话与历史。[S15][S16][S21][S18] |
| 执行安全/权限/沙箱 | 权限模式覆盖 manual、acceptEdits、auto、bypassPermissions、plan；支持工作区信任、权限 allow/ask/deny 规则、沙箱网络允许列表、沙箱凭证文件/环境变量隔离、auto mode 分类器、hooks 阻断/反馈、Bash 危险命令提示；macOS/Linux/WSL 会拒绝 `rm` 主目录、整盘或顶层系统目录（脚本内也拦截）。[S16][S18][S15] |
| 工具与扩展 | MCP、Skills（本地/项目/插件/企业，及 **MCP 服务器提供的 skills**）、Hooks（PreToolUse、PostToolUse、Stop、SubagentStop、WorktreeCreate、FileChanged 等）、自定义斜杠命令、子代理、插件与插件市场、Agent SDK、IDE 集成；支持按需加载 skills 与工具。[S15][S16][S20] |
| 代码工作流 | Git 提交/分支/PR、`/diff`、Git worktree 隔离、checkpoint/rewind、`/code-review`（含 `--fix`、`--stack` 等变体）、测试与构建反馈、Claude in Chrome 调试；Explore/子代理探索代码；**未见独立代码地图（未证实）**。[S15][S16][S18][S19][S21] |
| 多代理与并行 | 子代理（独立上下文、可后台运行）；**agent teams 为实验性、默认关闭**，需 `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1`；一个团队有 lead、共享任务列表、邮箱/消息、成员可单独对话；支持多会话与 worktree 并行；Agent SDK 可自建编排。[S18][S15][S22] |
| 自动化 | 云端定时任务（原 routines）可在电脑关闭时运行，并可由 API 调用或 GitHub 事件触发；CLI 有 `/schedule`、`/loop`；后台会话/后台代理；Monitor 工具；Hooks 在特定事件执行命令；自托管 runner 支持。[S15][S16] |
| 办公文档与交付物 | 官方 Agent Skills 体系；登录 claude.ai 的会话可同步 Anthropic 内置 skills（如 pdf、xlsx）；Anthropic 官方 skills 仓库提供 docx、pdf、pptx、xlsx 等文档技能，可在 Claude Code/Claude apps/API 使用；changelog 还提到 Artifact 页面/文档工具与发布（本地可用性见“未证实”）。[S20][S24][S16][S15] |
| 电脑/浏览器操作 | Claude in Chrome（需直接 Anthropic 套餐并 `/login`；API key/长 token 会关闭 Chrome 集成）：驱动 Chrome/Edge 及部分 Chromium 浏览器，共享登录态、读 console、填表单、上传文件、录制 GIF、截图；不支持 WSL；第三方 Bedrock/Vertex/Foundry 不可用。官方 Chrome 文档 See also 指向“Computer use: control native macOS apps”，细节本轮未完整验证。[S19][S23] |
| 体验与本地化 | CLI、VS Code、JetBrains、Desktop、Web、iOS/Android；Remote Control/teleport/`/desktop` 跨设备；语音输入（voice dictation）；CJK/IME 与屏幕阅读器（VoiceOver/NVDA）修复；多语言官方文档；高级云/Chrome/Remote 功能绑定 claude.ai 套餐，第三方提供商支持范围有限。[S15][S16][S19] |

> **本节主要来源**：S15–S24。

### 2.3 关键特色（5 条）

1. **跨表面会话可迁移**：终端、IDE、桌面、Web、移动端共用引擎；Remote Control、`--teleport`、`/desktop` 允许把长任务在不同设备/表面之间接续。[S15]
2. **记忆层次完整**：`CLAUDE.md`/`AGENTS.md` + 自动记忆 + 子代理持久 memory 目录 + 会话压缩，覆盖项目规则、跨会话偏好和子代理专长。[S15][S16][S22]
3. **安全与权限体系成熟**：多权限模式、工作区信任、沙箱网络/凭证隔离、auto mode 分类器、hooks、危险命令拦截，并提供细粒度规则。[S16][S18]
4. **扩展面广**：MCP、Skills（包括 MCP 服务器提供的 skills）、Hooks、自定义命令、插件、Agent SDK 和 agent teams，既能做个人自定义，也能做团队/企业治理。[S15][S16][S20]
5. **浏览器与定时自动化**：Claude in Chrome 把浏览器测试、登录态、console、表单、截图/GIF 纳入编码闭环；云端定时任务可在电脑关闭时运行。[S15][S19]

### 2.4 已知痛点/坑（4 条）

1. **agent teams 仍是实验性**：默认关闭；启用后普通命名子代理也可能变成 teammate；已知限制包括退出/恢复后 in-process teammate 会停止、任务状态可能滞后、关闭慢、每会话仅一个团队、不支持嵌套团队、不能给每个 teammate 在 spawn 时单独设权限模式、split panes 需要 tmux/iTerm2（Windows 需在 WSL 中运行）。[S18]
2. **高级能力强绑定套餐/登录**：Chrome 集成要求直接 Anthropic 套餐与 `/login`，API key/长 token 会关闭；第三方提供商不可用；Cloud sessions、Remote Control、teleport 等也依赖 claude.ai 订阅/账号。[S19][S15]
3. **平台与依赖复杂**：Chrome 不支持 WSL；agent teams 的 split panes 依赖 tmux/iTerm2；Windows 上 Bash 工具推荐 Git for Windows；Linux 沙箱依赖 bubblewrap/AppArmor 等系统能力，官方 changelog 有多条相关修复。[S19][S18][S15][S16]
4. **更新快、配置面大，排障与回归成本高**：changelog 每天大量变更与修复，MCP/沙箱/权限/后台/hook/插件组合多；官方多次修复回归（如沙箱、权限、MCP 重连、后台任务、CJK 显示），自建团队需要跟进版本。[S16]

### 2.5 离线功能清单与分级

| 功能 | 分类 | 说明/边界 |
|---|---|---|
| 本地文件读写/搜索、Bash、git/diff、worktree、checkpoint/rewind | A | 本地执行；checkpoint 文件快照本地保存（保留最近 100 个）。 |
| 权限/沙箱/hooks 策略执行、工作区信任 | A | 本地规则与拦截；不用模型也能拒绝。 |
| `CLAUDE.md`/`AGENTS.md`、本地 memory 文件、子代理 memory 目录 | A | 读取本地文件；自动生成记忆需要模型（B）。 |
| 本地会话日志、resume/continue、分支/rewind、本地会话历史 | A | 本地保存；部分恢复行为取决于本地状态。 |
| 本地 skills/自定义斜杠命令/hooks/MCP stdio 服务器 | A | 文件系统发现与本地服务器；远程 MCP/插件市场为 C。 |
| plan mode、代码编辑、代码审阅、测试修复、子代理、agent teams、后台代理 | B | 需要模型；可走第三方/BYO 端点（支持范围见官方）。 |
| 自动记忆生成、上下文压缩、auto mode 分类器 | B | 需要模型；结果写入本地。 |
| Office 文档技能（本地安装的 docx/pdf/pptx/xlsx 技能） | B | 技能脚本与文件处理本地；需要模型决定内容；安装来源为官方仓库/插件市场。 |
| Agent SDK / headless `claude -p` | B | 本地运行；需要模型。 |
| Claude Code on the web/云会话、Remote Control、teleport、`/desktop` | C | 依赖 claude.ai 账号/云会话；不抄。 |
| 云端定时任务、`/schedule` 云侧运行、Claude in Chrome | C | 依赖 Anthropic 云/直接套餐；不抄。 |
| claude.ai 同步的内置 skills、插件市场在线安装、Artifact 发布/托管 | C | 依赖账号/在线服务；本地安装的官方 skills 另计 B。 |
| 原生 macOS 应用 Computer Use | 未证实/待核 | 官方 Chrome 文档 See also 指向该能力；本轮未确认是否要求 claude.ai 套餐及 Windows 支持。 |

---

## 3. OpenAI Codex（CLI 与 Cloud）

### 3.1 概况

OpenAI Codex 是套件而不是单一 CLI：包括 Codex CLI（Rust、开源）、IDE 扩展、ChatGPT 桌面 Codex App、Codex Cloud，以及 app-server/SDK。Codex CLI 可在本地仓库读文件、改代码、运行命令，支持交互和 `codex exec` 自动化；Codex Cloud 在隔离云工作空间中运行任务，可从 Web/桌面/移动端启动和继续。[S26][S30][S35]

最新版本为 **0.179.0（2026-12-17，GitHub Release）**。Codex 包含在 ChatGPT 套餐中（含 Free/Go），但 **Codex Cloud 仅对付费/合资格套餐开放（Plus、Pro、Business、Enterprise、Healthcare、Education；不含 Free/Go）**。[S25][S35]

### 3.2 功能矩阵

| 维度 | 当前功能与边界 |
|---|---|
| 上下文与记忆 | `AGENTS.md` 分层指令（全局 `~/.codex` + 仓库，越靠近工作目录优先级越高）；上下文压缩；本地 Codex 客户端维护独立本地记忆存储（默认 `~/.codex/memories_v2/`，`/memories` 控制单会话能否使用与生成），后台更新、跳过过短会话、遮蔽敏感字段，速率限制低时可能跳过；EEA/UK/瑞士默认关闭 memory；ChatGPT Web 使用账号记忆，与本地 Codex 记忆分离；0.179 默认启用 external agent memory import。[S31][S25][S34] |
| 计划与任务 | `/plan`、目标（goals，0.179 有自动 goal turns）；长任务循环强调 Plan → Edit → Run tools → Observe → Repair → Update docs；Codex App 的 Agent Command Center 管理多任务/会话；Automations 结果进入 review queue。[S36][S37][S25][S32][S33] |
| 会话生命周期 | threads 会话；`codex resume`、`codex --cloud`、`codex resume --cloud`；Cloud threads 可在 TUI agents overview 中固定、恢复、重连；子线程/继承（0.179 提到 child forks）；`/archive`；本地 thread 历史/存储；Codex App 可并行管理多个线程。[S25][S26][S32] |
| 执行安全/权限/沙箱 | OS 强制沙箱，常见模式 read-only、workspace-write、danger-full-access；审批策略与沙箱配合（如 on-request；旧的 `untrusted` 审批策略已不支持）；有 `approvals_reviewer`/Guardian 类自动审查机制；重试无沙箱命令需单独批准；符号链接别名下保持只读沙箱；网络代理与工作区策略；Windows 沙箱。[S27][S25][S33] |
| 工具与扩展 | MCP（stdio/HTTP、登录、重连与工具目录缓存）；Skills（App 内创建/管理、内置技能库，CLI/IDE 复用）；Plugins（官方称 90+ 新插件；可声明 hooks）；自定义 prompts/rules；hooks；app 集成；GitHub/Slack 集成；工具搜索/按需 deferral；Codex app-server/SDK。[S25][S28][S32][S33][S36][S37] |
| 代码工作流 | `/diff` 显示整个工作树已暂存/未暂存/未跟踪变更；本地任务与 cloud 任务；定时任务可在独立 worktree 运行；Codex App 支持 PR review、查看多文件/终端；TUI diff 与 code citations；云端环境可运行测试/命令；GitHub 集成。**未见独立代码地图（未证实）**。[S25][S29][S32][S33][S34] |
| 多代理与并行 | 子代理默认启用（但仅在你明确要求时 spawn），支持自定义 agents、并行收集结果；App/CLI 可见子代理活动（IDE 可见性当时标注即将推出）；Config 默认最多 6 个并发 agent 线程、嵌套深度 1；Agent Command Center、多个 Cloud tasks、App 多 agent 并行。[S28][S37][S32][S25] |
| 自动化 | Codex App Automations：指令 + 可选技能 + 时间表在后台运行，结果进入 review queue；ChatGPT/桌面可创建定时任务，任务可处理本地项目并在项目目录或独立 worktree 中运行；如套餐支持，可由支持的 App 事件触发；**Codex CLI 没有定时任务管理界面**，需在 ChatGPT Web/桌面 App 管理。[S29][S32][S33] |
| 办公文档与交付物 | Codex App 的技能可用于信息收集与整合、分析、写作、文档/报告起草（官方发布说明与“Codex 不止写代码”公告）；有技能库与插件生态。**未证实内置 Word/Excel/PPT 专用编辑/预览/校验**；一般文档需通过技能/脚本/插件实现。[S32][S33] |
| 电脑/浏览器操作 | Codex App 的 Computer Use：看屏幕、用自己的光标点击/输入，可后台操作，多个 agent 可在 Mac 上并行且不干扰用户；App 内置浏览器，可在页面上直接标注/评论，开发者模式可开启完整 CDP 访问（使用前需批准）；官方称先 macOS、后 Windows（Windows 桌面应用支持在 2026 年 5 月加入）；Claude/Codex 类第三方客户端也可通过 DeepSeek 文档配置 `@computer` 使用 DeepSeek-V4.1-Flash 的电脑操作。[S33][S34][S13] |
| 体验与本地化 | TUI（Vim 风格移动/选择、侧栏、Markdown 图片预览、Command Center）；Codex App（macOS/Windows）；IDE 扩展；Web/移动端 Cloud；SSH 远程 devbox（alpha）；语音会话；`--oss` 本地开源模型（Ollama/LM Studio）与自定义 provider；官方中文文档；开源 Rust CLI。[S25][S26][S32][S33][S36] |

> **本节主要来源**：S25–S37。

### 3.3 关键特色（5 条）

1. **本地/云端统一工作流**：CLI、IDE、桌面 App、Cloud、移动端共用 Codex 体验；`codex --cloud`/`resume --cloud` 可在终端接续云任务。[S25][S35]
2. **沙箱 + 审批 + 自动审查**：OS 级沙箱与审批策略配合，支持 Guardian/approvals reviewer、网络代理、受管策略；对“重试无沙箱命令”要求再次批准，安全边界较细。[S27][S25][S33]
3. **长任务与多代理编排**：子代理/自定义 agents、Agent Command Center、目标与 plan、Automations review queue，明确面向小时/天级长任务。[S28][S32][S33][S37]
4. **电脑与浏览器原生协作**：App 的 Computer Use 可操作桌面应用，内置浏览器支持页面标注与 CDP；对前端/应用测试有直接价值。[S33][S34]
5. **本地记忆与 BYO/本地模型**：本地 Codex 记忆独立于 ChatGPT Web 记忆；`--oss` 支持 Ollama/LM Studio，自定义 provider 可接其他兼容端点。[S31][S36]

### 3.4 已知痛点/坑（4 条）

1. **Cloud 的门槛与账号绑定**：Codex Cloud 不对 Free/Go 开放，需要合资格付费套餐/组织；云端环境、团队任务、ChatGPT 定时任务均与 ChatGPT 账号/工作区绑定。[S35][S30]
2. **记忆分裂与区域默认关闭**：ChatGPT Web 的账号记忆与本地 Codex 的 `~/.codex` 本地记忆是两套存储；本地记忆在 EEA/UK/瑞士默认关闭，后台生成在速率限制低时可能跳过；需要用户理解“哪段记忆在哪里”。[S31]
3. **自动化管理入口不一致**：Codex CLI 没有定时任务管理 UI，必须到 ChatGPT Web/桌面 App 管理；Codex App 的部分功能以 ChatGPT 账号登录为前提。[S29][S32][S33]
4. **平台/功能碎片化与审批复杂度**：Computer Use 先 macOS 后 Windows（2026-05 才加 Windows 桌面应用），其他平台未证实；沙箱/审批/Guardian/托管策略组合复杂，0.179 仍在修复沙箱、审批与 MCP 相关问题。[S34][S25][S27]

### 3.5 离线功能清单与分级

| 功能 | 分类 | 说明/边界 |
|---|---|---|
| 本地文件/终端/git/diff/worktree、本地 thread 历史、`AGENTS.md`/config.toml | A | 本地执行；无模型也可读配置与做策略控制。 |
| 本地沙箱/审批策略执行 | A | 本地规则与 OS 沙箱。 |
| 本地 MCP stdio、Skills、hooks、自定义 agents（本地编排） | A | 本地文件/进程；远程 MCP/插件市场为 C。 |
| 本地 Codex 记忆存储（`~/.codex`，`/memories`） | B | 记忆生成/检索需要模型；本地存储、后台更新；EEA 默认关闭。 |
| 计划/goals、代码编辑、测试/构建、代码审阅、子代理/自定义 agents、上下文压缩 | B | 需要模型；可走 BYO/本地 provider。 |
| `--oss` 本地开源模型（Ollama/LM Studio）与自定义 provider | B | 模型本地/用户端点；需自行验证是否完全无 OpenAI 网络行为。 |
| Codex CLI / headless `codex exec`、app-server/SDK | B | 本地运行；需要模型。 |
| Codex App 的 Computer Use、内置浏览器 | C/未证实 | 官方当前以 ChatGPT 账号的桌面 App 发布；本轮未证实纯 BYO 端点可完整离线使用。 |
| Codex App Automations、ChatGPT/Web 定时任务、事件触发 | C | 需要 ChatGPT 账号/工作区；CLI 无管理 UI。 |
| Codex Cloud、Cloud 环境、Cloud 会话、团队任务、GitHub/Slack 集成、ChatGPT 记忆、Chronicle | C | 依赖 OpenAI 云/账号/GitHub；不抄。 |
| 官方插件库/插件市场、App 内技能库、GitHub PR review | C | 在线分发/账号集成；本地技能文件另计 A/B。 |

---

## 4. GitHub Copilot coding agent（附 Copilot CLI 本地对照）

### 4.1 概况

GitHub Copilot coding agent 是 GitHub 托管的异步编码代理：在 GitHub Actions 或云端沙箱中后台工作，产出分支/PR；2026-10-28 官方将 Web/移动端聊天与委派工作合并进 **“Copilot in the cloud”** 政策与体验，旧称仍可见“coding agent/cloud agent”。它可在 github.com、GitHub Mobile、Copilot app、VS Code、JetBrains、Copilot CLI 等表面发起/继续；没有公开的版本号，按 GitHub changelog 滚动更新。2026-12-15 官方为云会话增加了文件浏览器、终端、端口转发与 Tailscale 连接，并上线云会话 Computer Use。[S38][S39][S43][S44][S45]

同产品的 **Copilot CLI** 是本地终端代理（2026-02-25 GA；最新 1.0.129，2026-12-18），支持 BYOK/本地模型与离线模式；它**不是** coding agent 的云端会话，而是本组中 GitHub Copilot 唯一的本地执行形态。[S41][S42][S46][S47]

### 4.2 功能矩阵

| 维度 | 当前功能与边界 |
|---|---|
| 上下文与记忆 | 会话可自动附带仓库/文件/Issue/PR/分支/Space 上下文；Copilot Memory 跨会话建立对仓库与偏好的长期理解；自定义指令、Spaces、跨表面 session history 同步；Actions 会话日志保留 28 天，云沙箱会话保留至账号生命周期（官方对比）。[S38] |
| 计划与任务 | 代理可研究仓库、规划变更、在后台实现；产出分支/PR，可要求 PR；CLI 支持 plan mode 与 `--plan --mode autopilot`；暂无公开的 Todo 清单式任务板（未证实）。[S38][S47] |
| 会话生命周期 | 异步任务，可在 Web/移动/桌面/CLI 间继续（云沙箱会话）；Actions 会话仅在 GitHub 网站；云会话有 active/stopped/deleted 状态，停止时保存快照；Actions 会话最长 59 分钟；一次只处理一个分支、每个任务最多一个 PR；有 session logs、remote control（监控/接管 CLI 本地会话）。[S38][S39][S43] |
| 执行安全/权限/沙箱 | 云会话运行在云沙箱或 GitHub Actions，隔离于用户机器；有防火墙/域名允许列表、内容排除、组织策略；对无写权限仓库为只读；云沙箱可配置 MCP/第三方连接器与依赖；CLI 本地沙箱由 MXC 提供，**实验性且默认关闭**，限制文件系统/网络/凭证；内置文件工具在 CLI 进程内执行、依赖自身按策略检查，远程 MCP 不进入沙箱。[S38][S39][S40] |
| 工具与扩展 | MCP（仓库/个人/远程）、GitHub Connectors、自定义 agents、Agent Skills、Hooks、自定义指令、Spaces、GitHub MCP server、语义代码搜索；CLI 支持项目 skills（`.copilot/skills/`）、本地 MCP 配置（`.copilot/mcp-config.json`）、扩展（含 CommonJS）；支持 Copilot Fusion 多模型路由/编排（含本地模型选择的公开预览）。[S38][S40][S42][S43][S48] |
| 代码工作流 | 以 PR 为中心：创建分支/提交/PR、运行测试与 linter；代码审阅、Agent Merge（监控并处理失败检查/冲突/评审意见/安全问题）、code scanning alert 修复、语义代码搜索（默认分支限定）、code referencing；Actions 环境单仓库，云沙箱会话可跨仓库；**未见独立代码地图（未证实）**。[S38][S39][S43] |
| 多代理与并行 | 可同时/并行运行多个异步任务与云会话；自定义 agents；Copilot CLI 内置子代理（explore、task、code-review）；Copilot Fusion 做模型路由与多模型编排（不等同于多智能体任务并行）。[S38][S40][S48][S41] |
| 自动化 | Automations（一次性定义，按时间表或仓库事件运行，适合 issue 分流、发布说明等；适用于合资格的私有/内部仓库）；GitHub Agentic Workflows（Markdown 自然语言编排为 GitHub Actions）；Agent Merge 自动跟进 PR；后台异步任务。[S38] |
| 办公文档与交付物 | 未证实内置 Word/Excel/PPT 文档编辑或校验；coding agent 主要交付代码变更与 PR，可通过云会话 Computer Use 操作桌面应用，但无官方 Office 文档流水线。[S38][S44] |
| 电脑/浏览器操作 | 云会话 Computer Use 可操作桌面应用与云沙箱预装浏览器，支持截图/视频供审阅，覆盖 Copilot app、VS Code、github.com、GitHub Mobile；CLI 也有内置 Computer Use（开启 MCP 沙箱时默认禁用，可配置 bypass）；本地 CLI 的操作受本地权限/沙箱约束。[S44][S39][S42] |
| 体验与本地化 | github.com、GitHub Mobile、Copilot app、VS Code、JetBrains、Copilot CLI；企业 SSO/策略/云沙箱治理；官方文档多语言；coding agent 与云会话依赖 GitHub 账号/套餐；CLI 支持本地 BYOK、`COPILOT_OFFLINE=true`、无需 GitHub 登录即可使用自己的模型端点。[S38][S40][S41][S43] |

> **本节主要来源**：S38–S48。

### 4.3 关键特色（5 条）

1. **Git 原生的异步 PR 代理**：从 issue/PR/仓库上下文出发，在云端完成修改、测试、PR；与代码审阅、Agent Merge、code scanning 修复、Automations 结合成 GitHub 工作流。[S38]
2. **跨表面会话连续性**：云沙箱会话可在 Copilot app、VS Code、Web、移动端继续；Actions 会话则局限于网站；云会话支持文件浏览器、终端、端口转发、Tailscale 接入，便于人工检查环境。[S38][S43][S44]
3. **企业治理与网络边界**：云沙箱/Actions 隔离、防火墙、内容排除、MCP 策略、组织级开关；对无写权限仓库只读。[S38][S39][S40]
4. **Computer Use 进入云端**：在云端运行/测试/调试应用，直接操作桌面应用和预装浏览器，并分享截图/视频；覆盖多个 Copilot 表面。[S44]
5. **本地 CLI 的 BYOK 与离线模式**：Copilot CLI 可用 OpenAI-compatible/Anthropic/Azure/Ollama/vLLM/Foundry Local；设置 `COPILOT_OFFLINE=true` 可阻止访问 GitHub 服务器，且在使用自有模型时不要求 GitHub 认证。[S41]

### 4.4 已知痛点/坑（4 条）

1. **硬性限制**：Actions 会话最长 59 分钟且不可延长；只能在一个分支上工作、每个任务最多一个 PR；Actions 环境只能改一次任务指定的单个仓库；只支持 GitHub 托管仓库，不支持其他托管平台。[S38]
2. **本地沙箱不是默认安全边界**：Copilot CLI 本地沙箱为实验性、默认关闭；未开启时 shell 命令以用户权限直接运行；MXC 是轻量 OS 级隔离，内置文件工具在 CLI 进程内执行、只做“尽力而为”的策略检查；远程 MCP 永不进入沙箱；Windows 上代理与拒绝路径不可用，Linux 需 bubblewrap/slirp4netns/iptables 等依赖。[S39]
3. **套餐、计费与组织开关依赖**：云沙箱按 compute/memory/storage 用量计费；组织需启用 Cloud Sandbox 访问；GitHub Actions 与云沙箱共享月度额度；Enterprise 策略/SSO 会改变可用性；Actions 与云会话的聊天数据保留期不同。[S38][S39]
4. **两代体验并存造成心智负担**：2026-10-28 起“Copilot in the cloud”与旧“cloud agent + Copilot Chat”并存，默认环境、策略、会话选择、自定义能力均不同；coding agent 本身是云端托管，CLI 的 BYOK/离线并不会让 coding agent 离线运行（官方文档未提供 coding agent 的离线/BYOK 开关）。[S45][S38][S41]

### 4.5 离线功能清单与分级

| 功能 | 分类 | 说明/边界 |
|---|---|---|
| **coding agent 本体**：异步任务、代码修改、测试、PR、代码审阅、Agent Merge、Automations、Agentic Workflows、Copilot Memory、Spaces、Connectors、云端 Computer Use、Copilot Fusion | C | 依赖 GitHub/云端服务、账号与仓库权限；**本报告不建议照搬为 Work Harness 的本地核心**。 |
| **Copilot CLI（本地对照）**：本地文件/搜索/编辑、Bash、git/diff、worktree、plan mode、checkpoint/rewind、`/tasks` 与排队、子代理、项目 skills、本地 MCP 配置、hooks、本地沙箱策略 | A | CLI 本地执行；本地沙箱为实验性；部分能力需在 trusted workspace 中加载。 |
| **Copilot CLI**：BYOK/本地模型、离线模式 | B | 可接 OpenAI-compatible/Anthropic/Azure/Ollama/vLLM/Foundry Local；`COPILOT_OFFLINE=true` 禁止访问 GitHub；使用自有模型时 GitHub 认证可选；模型需支持工具调用与流式，建议 128k 上下文。 |
| **Copilot CLI**：内置 Computer Use、子代理继承 provider、自定义 agents | B | 本机执行，需要模型；本地沙箱/审批策略会限制。 |
| **Copilot CLI/云会话**：`--cloud` 云沙箱、Remote Control、`/delegate` 到 coding agent、GitHub Code Search、GitHub MCP、Copilot Memory、Copilot Fusion | C | 依赖 GitHub 云/账号；CLI 的 `--cloud` 为实验性。 |

> **注意**：以上“A/B”是 Copilot CLI 的本地形态，不代表 GitHub Copilot coding agent 具备离线能力。如果 Work Harness 对标的是 coding agent，只能借鉴其 PR 工作流与云端治理思路；可本地落地的参考对象是 Copilot CLI，以及它“不静默回退到厂商模型”的 BYOK 设计。

---

## 5. 适合 Work Harness 借鉴的本地核心功能 Top 10

> 排序依据：对任务成功率的预期价值、实现成本、与 Work Harness 硬约束的兼容性；不是产品热度排名。价值/成本均为相对判断。

1. **分层项目规则 + 可审计本地记忆**（Claude Code、Codex、Copilot；DSH 侧只有会话压缩与外接记忆 MCP）  
   - **说明**：`AGENTS.md/CLAUDE.md` 按“全局 → 项目 → 子目录”分层；把纠正、偏好、仓库约定沉淀为本地可读可删的记忆；支持显式 remember/recall 与自动生成；正文可预览、可编辑、可删除，注入前做 token 预算与敏感字段遮蔽。  
   - **离线**：B（规则读取 A；自动记忆生成 B）｜**价值**：高｜**成本**：中  
   - **与硬约束的冲突/处理**：不能依赖厂商云记忆；本地存储、BYO 模型；不做云同步。记忆是提示词污染的高风险面，必须有来源标识、置信度与可撤销机制。

2. **检查点/回滚（文件快照 + 对话回滚）**（Claude Code `/rewind`、Copilot CLI `/rewind`、Codex diff、DSH 本地变更还原）  
   - **说明**：每次用户发问/每轮工具修改前记录文件快照；保留最近 N 个 checkpoint；支持回滚文件、回滚对话、从某轮摘要继续；只追踪 agent 编辑，不能静默覆盖用户手改。  
   - **离线**：A｜**价值**：高｜**成本**：低  
   - **与硬约束的冲突/处理**：只存本地；Windows 文件锁/大文件需处理；快照应置于工作区外或受控目录，避免污染仓库。无插件市场需求。

3. **默认拒绝的权限/审批矩阵 + 分层沙箱 + 可选自动审查**（Codex sandbox/approvals；Claude Code 权限模式/沙箱；Copilot CLI 本地沙箱；DSH CUA 按应用授权）  
   - **说明**：把操作分为读、写、执行、网络、外部服务、桌面控制；默认 ask/deny，路径与命令做规范化解析；提供白名单/黑名单、工作区边界、网络允许列表、子进程树终止、审批可记忆但可撤销；CUA 按应用授权、系统键鼠单独授权、急停；可选模型分类器加速低风险操作，但高风险始终人工。  
   - **离线**：A（策略执行）/ B（自动分类器）｜**价值**：高｜**成本**：高  
   - **与硬约束的冲突/处理**：Windows 无 bubblewrap/Landlock 可直接照搬，需自研进程/路径/网络策略，或利用 AppContainer/Job Object 等系统能力；不要只靠“模型自律”。不能照搬厂商云端安全分类器；BYO 模型时分类器能力不稳定，默认拒绝不能依赖它。

4. **事件溯源会话日志 + 压缩摘要 + 恢复/分叉**（DSH SessionEvent；Claude Code resume/checkpoint；Codex threads/compaction）  
   - **说明**：会话事实只追加记录，消息历史由日志派生；工具调用、审批、子代理、压缩均可回放；提供可读的压缩摘要和“从某轮分叉”能力；支持重启恢复与崩溃后安全续跑。  
   - **离线**：A（日志）/ B（摘要生成）｜**价值**：高｜**成本**：中  
   - **与硬约束的冲突/处理**：本地 JSONL/SQLite；日志中没有必要保存的密钥应脱敏；回放需保证幂等；不引入插件式事件总线。

5. **Plan 模式 + Todo/任务清单 + 计划评审**（DSH `/plan`；Codex `/plan`；Claude Code plan mode；Copilot CLI plan mode）  
   - **说明**：只读探索 → 产出计划 → 用户评审 → 执行；计划文件可见、可修改；Todo 清单持久化并与工具调用同步；未完成项提醒。  
   - **离线**：B｜**价值**：高｜**成本**：低  
   - **与硬约束的冲突/处理**：DSH 官方明确 plan mode 是**软性指引**，不冻结工具；Work Harness 的 plan 模式必须与权限/沙箱独立配合，不能把“已批准计划”当成写操作全自动批准。不要引入云端 Ultraplan。

6. **本地 Skills/斜杠命令/hooks + MCP 客户端（不做插件加载器/市场）**（Claude Code、Codex、Copilot CLI、DSH 的本地 skill 目录与 MCP）  
   - **说明**：固定目录发现本地 `SKILL.md`（项目/用户/内置），斜杠命令注册为本地声明，hooks 用 JSON/TOML 声明在工具前后执行 shell 并返回阻断/补充上下文，MCP 仅做 stdio/HTTP 客户端与工具注册；工具的 schema 可按需懒加载。  
   - **离线**：A（加载/执行）/ B（模型使用）｜**价值**：中｜**成本**：中  
   - **与硬约束的冲突/处理**：**直接冲突**：Claude Code/Codex/DSH 的插件体系、插件市场、动态安装包不能照搬。Work Harness 应只做“内置的本地静态扩展点”：无插件市场、无 npm/动态代码加载、无远程安装；hooks/skills 需限制为声明式配置，MCP 作为协议客户端而非插件加载器。否则会违反“不做插件加载器”的硬约束。

7. **内置子代理/团队 + 共享任务板 + 并发/深度治理**（Claude Code subagents/agent teams、DSH subagents/teams、Codex subagents、Copilot CLI subagents）  
   - **说明**：子代理独立上下文、可指定模型；共享任务列表含依赖与认领锁；父子消息/结果回报；限制并发数、嵌套深度与总 token；子代理的审批上送主会话，不能自行放行；前台/后台与取消传播。  
   - **离线**：B｜**价值**：高｜**成本**：中  
   - **与硬约束的冲突/处理**：不能借插件系统实现；应在内核实现并受权限矩阵约束；本地小模型并发成本高，需预算与降级策略；不要做成无限递归。

8. **持久化本地调度器 + 后台任务队列 + 活动中心**（DSH Schedule RRULE、Claude Code 定时/`/loop`/后台、Codex Automations、Copilot Automations）  
   - **说明**：本地任务表（一次性/周期 RRULE）、队列、运行历史、暂停/恢复/删除、错过触发的补发策略、幂等键、并发上限、崩溃后可恢复；结果进入待审队列；与计划和审批打通。  
   - **离线**：A（调度/队列）/ B（执行需模型）｜**价值**：高｜**成本**：中  
   - **与硬约束的冲突/处理**：不能照搬厂商云端定时任务；本地优先意味着必须处理 Windows 开机自启、休眠、网络恢复与重复投递。内部审计（非竞品来源）已指出 Work Harness 现有定时/后台任务为内存态、重启丢失、并发无上限（见 [执行进度.md](../执行进度.md) C17），本项应优先用 SQLite 持久化并做幂等/补偿。

9. **Git worktree 隔离 + 并行会话**（DSH worktrees；Claude Code worktree 隔离；Codex 定时任务独立 worktree）  
   - **说明**：每个并行任务一个 worktree/分支，避免互相覆盖；任务与 worktree 绑定；合并/丢弃/清理有明确生命周期；diff 与代码审阅按 worktree 展示。  
   - **离线**：A（worktree 操作）/ B（执行）｜**价值**：中｜**成本**：中  
   - **与硬约束的冲突/处理**：仅适用于 Git 仓库；Windows 需处理长路径、CRLF、文件锁与 Git 未安装；不能假设所有工作区都是 Git；本地优先下不做云端 worktree。

10. **本地 Office 文档流水线 + 预览/校验**（DSH `/office`、桌面 Office 预览、pypdf；Claude Code 官方 docx/pdf/pptx/xlsx skills）  
    - **说明**：Word/Excel/PPT/PDF 的读取、生成、替换、转换在本地完成；每步有结构校验（XML/OOXML、公式、图表、图片、页码/页眉页脚）；提供结果预览与差异；不依赖 Office 365/Google Docs 云转换。  
    - **离线**：A（文档处理/校验）/ B（内容生成需模型）｜**价值**：高｜**成本**：高  
    - **与硬约束的冲突/处理**：本地优先/隐私要求排除云 Office 转换；Windows 可选用本机 Office COM，但需处理 COM 进程清理与文件锁，且不能让组件市场成为依赖；建议同时提供纯本地库路径（如 OOXML 库）作为兜底；不做插件市场里的文档插件。

### 5.1 未入 Top 10 但值得作为底座/后续

- **本地模型端点预设 + 能力探测 + 离线模式**：Codex 的 `--oss`/自定义 provider、Copilot CLI 的 BYOK/`COPILOT_OFFLINE=true`、DSH 的自定义模型 API 都说明这不是可选项而是底座。Work Harness 已有 BYO-Key 路线，建议补：工具调用/流式/上下文长度探测、显式降级提示、**绝不静默回退到厂商模型**、可选“离线模式”开关（禁止版本检查/遥测/远程 MCP）。
- **CUA/浏览器自动化**：DSH 默认 CUA、Codex App Computer Use/内置浏览器、Claude in Chrome、Copilot 云 Computer Use 都是强能力，但对 Work Harness 属于高成本/高风险；且现有审计已暴露 CUA/浏览器权限绕过与坐标/输入问题（[执行进度.md](../执行进度.md) A4、A7、A8、C8–C14），应先补安全与急停，再谈扩展平台。

### 5.2 与 Work Harness 现有路线图的对应（仅建议）

- 第一波（低成本高杠杆）：项目规则 + 本地记忆（对应 B2-12/B2-10）、plan/todo（B2-11）、checkpoint/rewind（B2-13）、会话日志/压缩（B2-04/05）、持久化调度队列（替换审计 C17 的内存态 scheduler/tasks）。
- 第二波（安全与扩展）：默认拒绝审批 + 路径/命令/网络策略（B2-01）、本地 skills/斜杠命令/hooks + MCP 客户端（B2-14/B2-08/B2-07）、子代理治理（B2-06）；始终不引入插件加载器/市场。
- 第三波：worktree 隔离、Office 流水线（B3-02）与预览/校验；CUA/浏览器先修安全再扩展（B3-05）。  
  以上对应项见 [执行进度.md](../执行进度.md)；本报告不对其现状做额外断言。

---

## 6. 未证实点与口径说明

| 产品 | 未证实/需注意 |
|---|---|
| DSH | 原生跨会话长期记忆；用户级 `hooks.json`；独立浏览器扩展；独立代码地图；最新版本日期的官方页面文本（本轮以第三方 Release 聚合记录 2026-12-17 交叉核对，S4）。 |
| Claude Code | 独立代码地图；Windows 原生 Computer Use；Artifact 工具/发布的完全本地可用性；官方文档 See also 指向的 native macOS Computer Use 的套餐/平台细节。 |
| Codex | 内置 Word/Excel/PPT 专用编辑/校验；Linux 上的 Computer Use；完全无厂商网络行为的离线模式；独立代码地图；本地记忆在纯 API-key/本地 provider 会话中的完整可用性；纯 BYO 端点下 Codex App Computer Use/Automations 是否可脱离 ChatGPT 登录。 |
| Copilot coding agent | coding agent 的公开版本号；内置 Office 文档能力；独立代码地图；coding agent 的 BYOK/离线模式（官方目前只在 Copilot CLI 文档说明 BYOK/离线）；Copilot Fusion 的本地模型选择细节与地域/平台限制。 |
| 产品命名 | GitHub Copilot 官方文档仍同时出现 “coding agent”“cloud agent”“Copilot in the cloud”；2026-10-28 起两代体验并存。本报告把 GitHub 托管异步代理统称为 coding agent，并明确区分 Copilot CLI 的本地形态。 |

---

## Sources

> 以下 URL 均在 **2026-12-19** 访问。官方来源优先；S4 为第三方 Release 日期交叉核对，仅用于日期。

### DeepSeek Harness（DSH）

- [S1] DeepSeek Harness GitHub 仓库（README） — https://github.com/deepseek-ai/deepseek-harness （访问 2026-12-19）
- [S2] DeepSeek Harness Releases — https://github.com/deepseek-ai/deepseek-harness/releases （访问 2026-12-19）
- [S3] DeepSeek Harness v0.3.0-rc.4 tag — https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.3.0-rc.4 （访问 2026-12-19）
- [S4] DeepSeek Harness v0.3.0-rc.4 发布日期交叉核对（第三方 Release 聚合） — https://www.onlylabs.fyi/signals/12569db5-c5d9-44f4-8b13-57bf30716d7e （访问 2026-12-19）
- [S5] DeepSeek Harness 架构 — https://deepseek-harness.github.io/deepseek-harness/reference/index.md （访问 2026-12-19）
- [S6] DSH 计划模式文档 — https://deepseek-harness.github.io/deepseek-harness/reference/subsystems/plan.md （访问 2026-12-19）
- [S7] DSH Schedule 提醒文档 — https://deepseek-harness.github.io/deepseek-harness/guide/schedule.md （访问 2026-12-19）
- [S8] DSH Skills 文档 — https://deepseek-harness.github.io/deepseek-harness/reference/subsystems/skills.md （访问 2026-12-19）
- [S9] DSH Session 文档 — https://deepseek-harness.github.io/deepseek-harness/reference/subsystems/session.md （访问 2026-12-19）
- [S10] DSH 连接第三方记忆 MCP 服务 — https://deepseek-harness.github.io/deepseek-harness/guide/mcp-memory.md （访问 2026-12-19）
- [S11] DSH 导入 DeepSeek 对话 — https://deepseek-harness.github.io/deepseek-harness/guide/deepseek-chat-import.md （访问 2026-12-19）
- [S12] DSH Python SDK 入门 — https://deepseek-harness.github.io/deepseek-harness/guide/python-sdk.md （访问 2026-12-19）
- [S13] DeepSeek API 文档：自动电脑操作（含 DSH 与 Codex 配置） — https://api-docs.deepseek.com/zh-cn/guides/computer_use.md （访问 2026-12-19）
- [S14] DSH 工具 Schema 目录 — https://deepseek-harness.github.io/deepseek-harness/reference/tool-catalog.md （访问 2026-12-19）

### Claude Code

- [S15] Claude Code 官方概览 — https://code.claude.com/docs/en/overview （访问 2026-12-19）
- [S16] Claude Code Changelog — https://code.claude.com/docs/en/changelog （访问 2026-12-19）
- [S17] Claude Code v2.1.353 GitHub Release — https://github.com/anthropics/claude-code/releases/tag/v2.1.353 （访问 2026-12-19）
- [S18] Claude Code Agent Teams — https://code.claude.com/docs/en/agent-teams （访问 2026-12-19）
- [S19] Claude Code with Chrome — https://code.claude.com/docs/en/chrome （访问 2026-12-19）
- [S20] Claude Code Skills — https://code.claude.com/docs/en/skills （访问 2026-12-19）
- [S21] Claude Code Checkpointing — https://code.claude.com/docs/en/checkpointing （访问 2026-12-19）
- [S22] Claude Code Subagents — https://code.claude.com/docs/en/sub-agents （访问 2026-12-19）
- [S23] Claude Code What's new 2026-W27（Claude in Chrome GA） — https://code.claude.com/docs/en/whats-new/2026-w27 （访问 2026-12-19）
- [S24] Anthropic Agent Skills 官方仓库 — https://github.com/anthropics/skills （访问 2026-12-19）

### OpenAI Codex

- [S25] Codex Release 0.179.0 — https://github.com/openai/codex/releases/tag/rust-v0.179.0 （访问 2026-12-19）
- [S26] Codex CLI 文档 — https://learn.chatgpt.com/docs/codex/cli （访问 2026-12-19）
- [S27] Codex Sandbox 文档 — https://learn.chatgpt.com/docs/sandboxing?surface=cli （访问 2026-12-19）
- [S28] Codex Subagents 文档 — https://developers.openai.com/codex/subagents （访问 2026-12-19）
- [S29] Codex 排程任务/Automations 文档 — https://learn.chatgpt.com/docs/automations?surface=cli （访问 2026-12-19）
- [S30] Codex 云端环境文档 — https://learn.chatgpt.com/docs/environments/cloud-environments （访问 2026-12-19）
- [S31] Codex 本地记忆文档 — https://learn.chatgpt.com/docs/customization/memories?surface=app （访问 2026-12-19）
- [S32] Introducing the Codex App（OpenAI 官方） — https://openai.com/index/introducing-the-codex-app/ （访问 2026-12-19）
- [S33] Codex for almost everything（OpenAI 官方） — https://openai.com/index/codex-for-almost-everything/ （访问 2026-12-19）
- [S34] ChatGPT & Codex Changelog（Codex CLI） — https://learn.chatgpt.com/docs/changelog?type=codex-cli （访问 2026-12-19）
- [S35] Using Codex with your ChatGPT plan（OpenAI Help Center） — https://help.openai.com/en/articles/11369540-using-codex-with-your-chatgpt-plan （访问 2026-12-19）
- [S36] Codex Developer Commands（含 `--oss`/本机 provider 标志） — https://learn.chatgpt.com/docs/developer-commands?surface=cli （访问 2026-12-19）
- [S37] Codex Manual — https://developers.openai.com/codex/codex-manual.md （访问 2026-12-19）

### GitHub Copilot

- [S38] GitHub Copilot on GitHub.com and GitHub Mobile（含 coding agent/cloud agent、Memory、Automations、限制） — https://docs.github.com/en/copilot/concepts/agents/coding-agent/about-coding-agent （访问 2026-12-19）
- [S39] About cloud and local sandboxes for GitHub Copilot — https://docs.github.com/en/copilot/concepts/about-cloud-and-local-sandboxes （访问 2026-12-19）
- [S40] Customize Copilot（自定义指令、防火墙、MCP、Spaces、自定义 agent/skills/hooks） — https://docs.github.com/en/copilot/how-tos/copilot-on-github/customize-copilot （访问 2026-12-19）
- [S41] Copilot CLI now supports BYOK and local models（GitHub Changelog，2026-04-10） — https://github.blog/changelog/2026-04-10-copilot-cli-now-supports-byok-and-local-models/ （访问 2026-12-19）
- [S42] Copilot CLI v1.0.129 Release — https://github.com/github/copilot-cli/releases/tag/v1.0.129 （访问 2026-12-19）
- [S43] New ways to build and test with Copilot in the cloud（2026-12-15） — https://github.blog/changelog/2026-12-15-new-ways-to-build-and-test-with-copilot-in-the-cloud/ （访问 2026-12-19）
- [S44] GitHub Copilot now supports computer use in cloud sessions（2026-12-15） — https://github.blog/changelog/2026-12-15-github-copilot-computer-use-available-on-linux-and-in-the-cloud-select-an-option/ （访问 2026-12-19）
- [S45] What's changing with Copilot in the cloud（2026-10-28 更新说明） — https://docs.github.com/en/copilot/get-started/whats-changing-with-copilot-in-the-cloud （访问 2026-12-19）
- [S46] GitHub Copilot CLI is now generally available（2026-02-25） — https://github.blog/changelog/2026-02-25-github-copilot-cli-is-now-generally-available/ （访问 2026-12-19）
- [S47] GitHub Copilot weekly releases — August 10（CLI `/tasks`、排队、`--plan --mode autopilot`、`/rewind`） — https://github.blog/changelog/2026-08-13-github-copilot-weekly-releases-august-10/ （访问 2026-12-19）
- [S48] About GitHub Copilot Fusion — https://docs.github.com/en/copilot/concepts/models/copilot-fusion （访问 2026-12-19）
