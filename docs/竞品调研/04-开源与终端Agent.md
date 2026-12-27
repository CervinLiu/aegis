# 竞品调研 04：开源与终端 Agent

> **调研日期**：2026-12-19  
> **覆盖产品**：Gemini CLI、Aider、Cline、Roo Code、OpenHands、Continue、Amp（Sourcegraph）、Goose（Block）、Letta（MemGPT）  
> **调研方式**：30+ 次 `web_search` / `web_fetch`，优先官方文档、GitHub README、Release Notes 与官方 API；查不到的写“未证实”，不编造。  
> **冲突处理**：官方文档、官方 Release 与官方仓库元数据优先；第三方资料只用于交叉核对，并在文中标注。  
> **离线分类**：A = 纯本地、无外部服务；B = 需要模型但无厂商云依赖（用户自带端点或本地模型）；C = 依赖厂商云/账号/在线服务（**不抄**）。  
> **Work Harness 硬约束**：不做插件加载器/插件市场、本地优先、BYO-Key、Windows 桌面。  
> **说明**：以下“最新版本”均指截至 2026-12-19 可公开查到的最新版本；滚动发布、停止维护、项目终止单独标注。Amp 为专有产品，GitHub 上游与 npm 包名和当前公司名不一致，已单独说明。

## 0. 版本与形态总览

| 产品 | 出品方 | 形态 | 截至 2026-12-19 的最新版本/日期 | 主要入口 |
|---|---|---|---|---|
| Gemini CLI | Google | 开源终端编码智能体 | **v0.74.1，2026-12-17**（GitHub Release）[G1] | CLI、IDE 集成、headless |
| Aider | Aider-AI（Paul Gauthier） | 开源终端 AI 结对编程工具 | **PyPI 0.86.2，2026-02-12**；GitHub Release 仍为 v0.86.0（2025-08-09）；最后提交 2026-05-22，已停滞 [A1][A2][A3] | CLI、IDE 注释/watch |
| Cline | Cline（**2026-12 公告加入 Replit**） | 开源多端编码智能体 | **v4.1.30，2026-12-16**；Cline Desktop **v0.0.52，2026-12-15** [C1][C2][C3] | VS Code/JetBrains、CLI、Desktop、Kanban、SDK |
| Roo Code | RooCodeInc | 开源 VS Code 扩展 + CLI/TUI | **最终版 v3.54.0，2026-05-15**；全部产品于 2026-05-15 停运并归档 [R1][R2][R10] | VS Code、CLI/TUI |
| OpenHands | All Hands AI | 开源 Agent 平台（Agent Canvas + SDK + CLI + Cloud） | **v1.57.0，2026-12-18**（Agent Server 1.73.1、automation 2.1.0）[O1] | Agent Canvas、Desktop、SDK、CLI、Cloud/Enterprise |
| Continue | Continue Dev, Inc. | 开源编码智能体（VS Code/JetBrains/CLI） | **最终版 2.0.0**；GitHub Release `v2.0.0-vscode` 为 **2026-06-19**；仓库 README 声明不再维护/只读 [N1][N2] | VS Code、JetBrains、CLI/TUI |
| Amp | Amp Inc.（2025-12 从 Sourcegraph 分拆独立） | 专有编码智能体 + 云 Orbs | **滚动发布**；npm 最新 `0.0.1797669077-g4c303e`（2026-12-19 抓取，版本时间戳约 2026-12-19）；官方文档更新至 2026-12-17 [M1][M6][M11] | Web、桌面/移动 App、CLI/TUI |
| Goose | Block 发起；**2026-04 捐赠给 AAIF/Linux Foundation** | 开源本机 Agent | **v1.64.0，2026-12-17** [GS1][GS2] | Desktop、CLI、ACP |
| Letta | Letta（原 MemGPT，UC Berkeley 起源） | 开源有状态 Agent 平台/Letta Code harness | **Letta Code 0.34.108，2026-12-18**；Letta Server 0.16.8（2026-05-14，较旧的服务端线）[L1][L2] | CLI、Desktop、Web（Cloud）、App Server、Channels |

### 0.1 2026 年关键状态变化（影响“最新功能”口径）

1. **开源编码 Agent 出现明显的“退出/收尾”**：Roo Code 于 **2026-05-15 停运**，Extension/Cloud/Router 全部关闭，仓库归档，官方推荐 Cline 作为开源替代；[R2] Continue 完成 **2.0.0 最终版**后仓库只读、明确不再活跃维护，官方现在更推荐 CLI 而非 JetBrains 插件。[N1] Aider 自 2026-05 起无新提交，PyPI 停在 **0.86.2（2026-02-12）**。[A1][A3]
2. **Cline 的托管服务谢幕，本地/开源形态继续**：2026-12-16 官方公告“Cline is joining Replit”；Cline 账号、积分、ClinePass、Cloud tasks 逐步停止，**源码与 VS Code/JetBrains/CLI/Desktop 继续以 BYOK 或本地模型运行**。[C3] 这与 Roo 的“完全停运”不同：Cline 是**托管业务退出、开源 harness 保留**。
3. **Goose 改变治理归属而非产品线**：Block 将 Goose 捐赠给 Agentic AI Foundation（AAIF，Linux Foundation），仓库从 `block/goose` 迁至 `aaif-goose/goose`，文档迁至 `goose-docs.ai`，功能路线不变。[GS2]
4. **Amp 从 Sourcegraph 分拆，转向云 Orbs + BYOK 双轨**：2025-12-02 Sourcegraph 与 Amp 成为两家独立公司；[M10] 2026-09-12 起 Amp 免费使用（月费取消），BYOK/自有模型订阅不收 Amp 费用，**自托管 runner 免费、Amp 托管 Orbs 按量付费**；[M9] 核心编排与线程仍是云服务。
5. **Letta 从“MemGPT 服务端”转向“Letta Code 有状态 harness”**：当前官方入口是 Letta Code；本地 runtime 可在无 Letta 账号下保存消息、记忆与 provider 连接，但 **0.32.16 起 Letta Code 默认启动 Cloud backend**，要求纯本地时必须显式 `--backend local`。[L4][L8] 旧的 Letta Server 0.16.8 仍存在，但不应与 Letta Code 的功能混为一谈。
6. **共同趋势**：Plan/Act 或只读 Plan Mode、checkpoint/rewind、子代理与并行、Git worktree/隔离、按需 skills/规则、本地模型端点和定时调度，正在从差异化功能变成“标配”；真正稀缺的是**本地安全边界、Windows 原生体验和可审计的自动化**。

---

## 1. Gemini CLI

### 1.1 概况

Google 的开源终端编码智能体，安装为 `@google/gemini-cli`，同时提供 IDE 集成和 headless 模式。[G2] 当前稳定版 **v0.74.1（2026-12-17）**。[G1] 官方认证路径是 Google 账号、Gemini API Key 或 Vertex AI；没有官方“本地模型/自带本地端点”认证说明。[G5] 因此它虽然代码开源，**核心智能链路仍属于 C 类（Google 云）**。

### 1.2 功能矩阵

| 维度 | 当前功能与边界 |
|---|---|
| 上下文与记忆 | `GEMINI.md` 分层项目上下文、内存管理教程/导入处理器、会话恢复与上下文压缩；[G2] **跨会话自动记忆未证实**。 |
| 计划与任务 | **Plan Mode 默认启用**：只读环境，仅允许只读 MCP 工具、MCP 资源读取，以及向 `~/.gemini/tmp/<project>/<session-id>/plans/` 或自定义计划目录写 `.md`；另有 todo 任务规划。[G2][G3] |
| 会话生命周期 | 会话历史/恢复/重放（rewind）、自动 checkpoint 快照、headless；[G2] **独立后台会话/队列未证实**。 |
| 执行安全/权限/沙箱 | 策略引擎按规则优先级匹配 `allow` / `deny` / `ask_user`，支持通配符；[G4] 另有沙箱隔离、可信文件夹、`.geminiignore`，Plan Mode 强制只读。[G2][G3] |
| 工具与扩展 | MCP、Extensions、Agent Skills、Hooks、自定义斜杠命令、子代理、远程子代理；[G2][G6] 子代理文档仍带 `🔬` 实验标记。[G6] |
| 代码工作流 | 本地文件读写/编辑、Shell、checkpoint/rewind、IDE 集成；git 通过 Shell；**未见专用 repo map、代码地图或 Git worktree 工具（未证实）**。 |
| 多代理与并行 | 主代理可向拥有独立上下文/工具集的子代理委派；2026-04 Google 正式发布子代理介绍；[G7] 另有远程子代理；**无团队任务板/统一并行代理 UI（未证实）**。 |
| 自动化 | headless 模式、Hooks、自定义命令可接 CI/脚本；[G2] **无内置定时任务/后台队列（未证实）**。 |
| 办公文档与交付物 | 无专用 Office 文档工具；可编辑代码与 Markdown；**docx/xlsx/pptx 预览、模板与校验未证实**。 |
| 电脑/浏览器操作 | `google_web_search` / `web_fetch`；**无桌面 GUI 或浏览器自动化（未证实）**。 |
| 体验与本地化 | 终端 TUI、IDE 集成、headless；Windows 路径/环境变量有文档支持；[G5] 官方英文资料为主，**中文界面未证实**。 |

> 本节主要来源：G1–G7。

### 1.3 关键特色（5 条）

1. **默认只读的 Plan Mode**：不是靠提示词约束，而是直接限制工具与写入路径（仅允许计划目录 `.md`），并允许只读 MCP。[G3]
2. **细粒度策略引擎**：allow/deny/ask_user 三态、规则优先级和通配符，可覆盖内置/MCP/扩展工具，适合把“哪些命令必须问”做成策略。[G4]
3. **Plan Mode + Policy + 沙箱的组合**：计划、授权与隔离三层分开，安全边界清晰。[G2][G3][G4]
4. **Agent Skills / Hooks / MCP / 子代理的完整扩展面**：既能做任务型技能，也能做事件钩子和上下文隔离的子代理。[G2][G6]
5. **会话可回放、可 rewind**：自动 checkpoint 与会话重放让长任务的失败恢复更容易。[G2]

### 1.4 已知痛点/坑（4 条）

1. **无官方本地/离线模型路径**：认证只列 Google 账号、Gemini API Key、Vertex AI；脱离 Google 云无法完成核心推理。对中国大陆网络与 Google 账号体系的依赖也是现实门槛。[G5]
2. **核心能力偏云，不能作为 Work Harness 的本地底座**：值得借鉴的是 Plan Mode、policy engine、checkpoint 等机制，而不是依赖其模型栈。[G1][G5]
3. **扩展面复杂、状态标记不完全一致**：子代理 2026-04 已发布，但 2026-12 官方文档仍带实验标记；Plan Mode 也带 `🔬` 标记。[G6][G7][G2] 版本/文档节奏快，企业落地需跟进 nightly/stable 差异。
4. **缺少若干工程化基础设施**：没有独立 repo map/代码地图、worktree、定时调度或团队任务板的官方证据；对大型重构、长期后台任务与多代理治理需要额外组合。[G2]

### 1.5 离线功能清单与分级

| 功能 | 分类 | 说明/边界 |
|---|---|---|
| 策略引擎、可信文件夹、沙箱、工具白名单/拒绝对话 | A | 本地判定，不依赖模型；无模型也可拒绝或要求确认。 |
| Plan Mode 的工具限制与计划文件机制 | A | 只读/写入边界在本地执行；生成计划本身需 C 类模型。 |
| Checkpoint/rewind、会话历史、GEMINI.md/技能/Hooks/本地 MCP stdio | A | 本地保存/加载；实际推理与生成内容另计。 |
| 本地文件读写、Shell、headless CLI | A | 工具执行本地；调用模型需联网。 |
| 计划、编辑、代码分析、子代理、上下文压缩/摘要 | C | 依赖 Gemini 模型（Google 账号/API Key/Vertex）。 |
| `google_web_search` / `web_fetch`、远程子代理、扩展远程安装 | C | 在线服务/远程执行；不抄。 |
| 官方模型路由/配额 | C | 与 Google 云账号和计费绑定。 |

**B 类：** 本轮未找到官方“自带模型端点/本地模型”路径，故不列 B。**结论：** Gemini CLI 的本地可借鉴部分是“只读计划、策略、回滚、扩展加载”机制；核心智能链路不适合离线场景。

---

## 2. Aider

### 2.1 概况

Aider 是终端里的 AI 结对编程工具，以 repo map、git 自动提交、lint/test 修复和“让 LLM 直接改工作区文件”著称；支持云端模型、OpenAI 兼容端点和本地模型。[A4] 其 GitHub Releases 最新条目仍是 **v0.86.0（2025-08-09）**，但 PyPI 已发布 **0.86.2（2026-02-12）**，仓库最后提交为 **2026-05-22**，之后无提交；因此本报告以 PyPI 版本为准，同时标注 Releases 页的差异。[A1][A2][A3]

### 2.2 功能矩阵

| 维度 | 当前功能与边界 |
|---|---|
| 上下文与记忆 | 全仓 **repo map**（基于语法/符号关系）；显式 `/add` 文件、只读文件、图片、网页内容；[A4][A5] **无跨会话长期记忆（未证实）**。 |
| 计划与任务 | `ask` 模式只读问答；`architect` 模式由 architect 模型提议、editor 模型转成编辑指令；还有 code/help 模式。[A8] **无强制只读 Plan Mode、todo 或任务系统**。 |
| 会话生命周期 | 交互式会话；git 自动提交，“/undo”“/diff”“/clear”管理变更；无 checkpoint/rewind、会话分支或 worktree。[A4][A7] |
| 执行安全/权限/沙箱 | **无沙箱/权限策略引擎**；通过显式添加文件与 git 回滚控制范围；agent 不直接做通用工具循环，`/run`、测试/lint 命令需显式配置。[A4][A6] |
| 工具与扩展 | 斜杠命令丰富（`/add`、`/drop`、`/read-only`、`/run`、`/test`、`/lint`、`/web`、`/architect`、`/ask`、`/code`、`/map`、`/undo`、`/diff`、`/git`、`/voice`、`/model` 等）；**无原生 MCP、skills、hooks、子代理或插件系统**（官方资料未见；第三方 2026-10 核查仍无官方 MCP 服务器）。[A4][A9] |
| 代码工作流 | repo map、100+ 语言、git 自动提交、diff/undo、lint/test 自动运行并修复、watch/AI 注释、图片与网页上下文；**无 worktree**。[A4][A5][A6][A7] |
| 多代理与并行 | architect/editor 双模型协作，本质是两阶段流水线，非多代理；**无并行代理/子代理**。[A8] |
| 自动化 | `--message`、`--yes` 等非交互方式与 `--watch-files`；[A4] **无定时器/后台队列**。 |
| 办公文档与交付物 | 无专用 Office 工具；只编辑代码/补丁文件。 |
| 电脑/浏览器操作 | 可把网页、图片加入对话，提供复制粘贴到 web chat 的工作流；[A4] **无浏览器/桌面自动化**。 |
| 体验与本地化 | 终端 CLI、IDE 注释/watch、语音输入；官方英文为主；PyPI 要求 Python `>=3.10,<3.13`。[A1][A4] **Windows 可用但 Python 版本受限**；中文界面未证实。 |

> 本节主要来源：A1–A11。

### 2.3 关键特色（5 条）

1. **repo map 是“少 token 看全仓”的经典实现**：适合快速给模型结构化的项目轮廓，也是本组里最值得单独借鉴的代码地图实现。[A5]
2. **git-native 的安全网**：每次编辑自动提交，用户可用熟悉的 git diff/undo；失败成本低。[A7]
3. **修改后自动 lint/test 并修复**：把验证反馈放进编辑循环，是提升一次通过率的关键。[A6]
4. **双模型 architect/editor**：让推理强的模型负责方案、编辑强的模型负责落地，降低单模型同时做两件事的失败率。[A8]
5. **本地模型/OpenAI 兼容端点门槛低**：README 明确支持本地模型，且通过 LiteLLM 覆盖大量 provider，适合 BYO-Key 的离线/半离线场景。[A4]

### 2.4 已知痛点/坑（4 条）

1. **项目停滞**：自 2026-05-22 无提交，发布停在 0.86.2；GitHub Releases 仍显示 2025 年的 0.86.0，版本页面与 PyPI 不一致。[A1][A2][A3] 新模型/安全修复不能指望及时跟进。
2. **缺少现代 agent 基础设施**：没有原生 MCP、skills/hooks、子代理、沙箱、只读 Plan Mode、worktree；更像“强编辑循环”而非通用长任务 agent。[A4][A9]
3. **安全公告未见修复**：PyPI 元数据关联 OSV 的 `GHSA-7w7m-v5vp-w699`（architect 模式代码注入）与 `GHSA-hchg-qm84-cj9p`（SSRF），均标 `0.86.3.dev`、`fixed_in` 为空；当前发布的 0.86.2 是否实际受影响未见官方说明（**未证实**）。[A1][A10][A11]
4. **环境/模型适配限制**：Python 需 `<3.13`；repo map 会占用 token，大仓库需要调参；模型元数据更新依赖项目维护。[A1][A5]

### 2.5 离线功能清单与分级

| 功能 | 分类 | 说明/边界 |
|---|---|---|
| repo map、代码解析/符号地图 | A | 基于本地语法分析与 LLM 输入拼装；无外部服务。 |
| 读取/编辑工作区、只读上下文、文件级对话 | A | 本地文件操作。 |
| git 自动提交、diff、undo、`/git`、lint/test 执行 | A | 本地 git/进程；测试命令本身是用户配置。 |
| `ask` 模式只读、`architect` 双模型编排 | B | 需模型；可走本地端点。 |
| 代码编辑、自动测试修复、watch/AI 注释 | B | 需模型；工具执行本地。 |
| 本地模型/OpenAI 兼容/自建 LiteLLM 端点 | B | 官方 README 支持本地模型；不依赖厂商云。 |
| 网页内容抓取 | C | 联网；不抄。 |
| 云端模型 API | C | 依赖模型厂商；仅作为可选 provider。 |

**结论：** Aider 是“本地代码地图 + git 自动提交 + lint/test 闭环”的最佳参考；但项目已停滞、生态与安全边界不足，不宜整体照搬。C 类网页抓取/遥测不纳入本地核心。

---

## 3. Cline

### 3.1 概况

Cline 是开源编码智能体，同一 harness 覆盖 VS Code/JetBrains 扩展、CLI、Desktop、Kanban（研究预览）与 `@cline/sdk`；核心默认“每个动作需批准”，也提供自动批准/YOLO。[C4][C17] 最新 IDE 扩展 **v4.1.30（2026-12-16）**，Desktop **v0.0.52（2026-12-15）**。[C1][C2]

**重要状态**：2026-12-16 官方公告 Cline 加入 Replit。Cline 账号、积分、ClinePass 及 Cloud tasks 进入退出流程；但代码开源（Apache 2.0），VS Code/JetBrains/CLI/Desktop **继续支持自带模型/本地模型**。[C3] 官方文档仍列 ClinePass/usage-billing，属于明显的文档滞后，本报告以 shutdown 页为准。[C3][C4][C13]

### 3.2 功能矩阵

| 维度 | 当前功能与边界 |
|---|---|
| 上下文与记忆 | 规则（含 `paths` 条件规则）、Skills、AGENTS.md、任务历史/自动压缩；[C5][C7] “Memory Bank”官方定位是**基于规则和 Markdown 文件的项目文档方法**，不是内置跨会话记忆；[C11] 原生长期记忆未证实。 |
| 计划与任务 | Plan/Act 模式、Deep Planning、任务（task = 一次自包含会话）、checkpoint；[C4][C5][C7][C16] 文档明确 `.clineignore`、Focus Chain、Explain Changes 已弃用/将弃用。[C5] |
| 会话生命周期 | 任务可中断后恢复、完整历史与 token 成本记录；[C7] checkpoint 为**独立 shadow Git 仓库**，可分别恢复文件/任务/两者，默认开启；[C16] 并行会话、会话导入/导出；SDK 支撑长任务跨 UI 重启与跨表面迁移。[C6][C15] |
| 执行安全/权限/沙箱 | 默认逐步批准；Plan 只读；自动批准/YOLO；工作区信任（Desktop 会先询问未信任目录）；Hooks/Plugins 可执行代码；CLI 的 `cline "prompt"` 默认 YOLO 且 hooks 在该模式禁用；`.clineignore` 只是上下文过滤、不是访问控制。[C3][C5][C4] **无 OS 级沙箱（未证实）**。 |
| 工具与扩展 | MCP、Rules、Skills、Hooks、Plugins、自定义命令/工作流、子代理（最多 5 个并行 in-process）、Agent Teams、SDK/API；[C5][C9][C10][C14] Desktop 内置 Marketplace 可发现 skills/MCP/plugins。[C6] |
| 代码工作流 | 文件/终端/浏览器、diff、checkpoint、测试反馈；任务/代码历史；[C4][C16] Kanban 为每个任务创建临时 git worktree、符号链接 `node_modules`、支持 auto-commit、依赖链自动启动、diff 内联批注与 Commit/Open PR。[C8] **独立 repo map/代码地图未证实**。 |
| 多代理与并行 | 子代理最多 5 个并行的原生 `use_subagents` 工具（2026-02 起替代旧 CLI 子代理）；[C14][C10] Agent Teams 有协调者/专家、共享任务板与结果合并（SDK）；[C9] Kanban 多卡并行、各自 worktree。[C8] |
| 自动化 | Desktop Schedule 支持一次性/周期任务（UI 或自然语言创建）；[C6] Kanban 依赖链可自动启动下一卡；[C8] CLI 支持交互/完全 headless/JSON；[C4][C5] Cline Cloud tasks 已弃用，不能作为本地自动化依赖。[C3] |
| 办公文档与交付物 | 无专用 Office 工具；Desktop 可用于研究、文档、报告等非代码任务并保留独立会话；[C6] **docx/xlsx/pptx 原生生成/校验未证实**。 |
| 电脑/浏览器操作 | 内置浏览器工具（官方称“use a browser”），Desktop 支持 web search；[C4][C6] **无 OS 桌面 GUI 控制（未证实）**；Desktop 有 SSH 远程工作区和本地模型。[C6] |
| 体验与本地化 | VS Code/JetBrains/Cursor/Windsurf/Zed/Neovim（ACP）、CLI、Desktop（Windows 为 beta）、Kanban；[C4][C6] 官方英文；中文界面未见官方说明（社区有非官方汉化 fork，未列入官方来源）。 |

> 本节主要来源：C1–C17。

### 3.3 关键特色（6 条）

1. **统一 harness、多表面复用**：IDE、CLI、Desktop、Kanban、SDK、API 共享 Agent 核心；[C4] 适合作为“本地优先但不绑定编辑器”的架构参考。
2. **Plan/Act + checkpoints + 任务恢复**：每个动作默认批准；shadow Git checkpoint 支持只回滚文件、只回滚任务或两者一起，帮助用户从“每一步审批”转向“可回滚的自治”。[C4][C16]
3. **本地模型开箱即用**：VS Code/Desktop/CLI 内置 Ollama/LM Studio/Atomic Chat 配置向导、硬件检测、模型下载与内存提示；[C3][C6][C12] 是 BYO/local 的成熟范例。
4. **Kanban 的 worktree 隔离做得很完整**：每卡临时 worktree、依赖链、符号链接大目录、auto-commit、diff 内联评论、Commit/PR、resume ID。[C8]
5. **子代理 + Agent Teams + 并行工作流**：原生命中 5 个并行子代理、SDK 多代理团队，覆盖从“上下文隔离”到“任务板协作”。[C10][C14][C9]
6. **Desktop 的日程与远程开发**：一次性/周期任务、SSH worker、从 Claude Code/Codex 导入会话，说明非代码任务和长时运行是明确方向。[C6]

### 3.4 已知痛点/坑（4 条）

1. **托管业务退出的迁移成本**：Cline 账号/积分/ClinePass 到 **2027-01-15** 停止，届时登录、账号面板和 Desktop 连接器（如 Gmail）失效；Cloud tasks 已弃用。旧版本不会给出清晰错误。用户必须迁移到 BYOK/本地模型。[C3]
2. **扩展/插件是高风险面**：Hooks 与 Plugins 执行代码；CLI 普通 prompt 默认 YOLO 且 hooks 在 YOLO 模式下禁用；`.clineignore` 不是访问控制；Desktop 在加载规则/skills/hooks/plugins 前才开始询问未信任目录。安全依赖用户理解这些细节。[C5][C3]
3. **文档滞后/功能反复**：ClinePass/usage-billing 仍出现在 Overview 和文档导航中，与 shutdown 页冲突；Focus Chain、Explain Changes、`.clineignore` 已弃用或即将弃用；[C3][C4][C13][C5] 功能面很大，版本/文档一致性需要人工校验。
4. **本地模型与 Desktop 的平台限制**：本地模型最小推荐约 10 GB 内存、最佳约 23 GB；[C3] Windows Desktop 仍为 beta；Kanban 为研究预览；[C6][C17] 大仓库下 checkpoint 会显著占用存储并拖慢操作。[C16]

### 3.5 离线功能清单与分级

| 功能 | 分类 | 说明/边界 |
|---|---|---|
| 任务历史/恢复、checkpoint、diff、本地文件/终端操作 | A | 本地存储与 shadow Git；不依赖云。 |
| 规则/Skills/Hooks 本地加载、本地 MCP stdio、工作区信任/批准流程 | A | 文件系统 + 本地进程；hooks/plugins 执行需信任。 |
| Kanban 临时 worktree、依赖链、auto-commit、路径级 diff/批注 | A | 本地 git/worktree；Git 与 Windows 文件锁是边界。 |
| Plan/Act、子代理/Agent Teams、Deep Planning、任务分解 | B | 需模型；可走本地/自带端点。 |
| 本地模型（Ollama/LM Studio/Atomic Chat）、BYOK provider、本地模型下载/硬件检测 | B | 不需要 Cline 账号；模型推理在本机或用户 provider。 |
| 代码编辑、测试反馈、浏览器工具、网页搜索 | B | 工具本地执行；需要模型决策；网页搜索需网络。 |
| Desktop 定时任务 | A（调度）/B（执行） | 调度器与任务在本地；执行任务需模型。 |
| Cline 账号/积分/ClinePass、Cloud tasks、Desktop 在线连接器、Marketplace 在线安装 | C | 依赖厂商云/账号；Cline 公告明确逐步停止，**不抄**。 |

**结论：** Cline 目前最值得借鉴的是 **本地模型接入 + shadow Git checkpoint + Kanban worktree/依赖链 + 细粒度规则/技能**；应避免照搬 Marketplace/插件执行面与云端账号体系。Cline 的“本地优先”在托管退出后反而是其最有价值的留存部分。

---

## 4. Roo Code

### 4.1 概况

Roo Code 是 Cline 的开源分支，长期以“自定义模式、Orchestrator/Boomerang 子任务、codebase indexing、worktrees”为差异点。[R6][R4][R5] **项目已终止**：官方 Sunset 页写明 2026-05-15 关闭 Roo Code Cloud、Roo Code Router，归档扩展仓库，并退款；[R2] 最终版 **v3.54.0（2026-05-15）** 移除 Cloud/eval、遥测与 MCP marketplace，聚焦独立扩展；[R1][R11] 官方推荐需要模型无关开源扩展的用户迁移至 Cline。[R2] 因此以下功能是“最终版可用的历史功能”，不再有安全/兼容更新。

### 4.2 功能矩阵

| 维度 | 当前功能与边界 |
|---|---|
| 上下文与记忆 | Codebase Indexing：Tree-sitter 解析语义块、嵌入模型、Qdrant 向量库，提供 `codebase_search`；可配 Ollama + 本地 Qdrant 全离线；[R5] 上下文压缩/滑动窗口采用非破坏式保存，rewind 时可恢复对话；[R8] 长期记忆无内置（社区 Memory Bank 不属于官方核心，未证实）。 |
| 计划与任务 | 内置模式 Code/Architect/Ask/Debug/Orchestrator + 自定义模式；[R9] Orchestrator（Boomerang）把子任务交给其他模式、子任务拥有独立上下文，并记录递归子任务历史树；[R6][R3] 无独立只读 Plan Mode。 |
| 会话生命周期 | 任务/子任务历史；checkpoint 默认开启，支持从 checkpoint 恢复任务与文件状态；[R12][R8] 2026-01 起提供 headless CLI 与 TUI；[R7] 无 Cloud。 |
| 执行安全/权限/沙箱 | 审批/自动批准、模式级工具访问、checkpoint 回滚、`.rooignore` 过滤；[R9][R12] 浏览器工具于 3.48 移除；[R3] **无 OS 级沙箱（未证实）**。 |
| 工具与扩展 | MCP（3.54 移除 MCP marketplace，仍支持手动配置）；自定义模式/指令；Boomerang 子任务；[R1][R11] 3.48 移除内置 skills 与文件系统提示覆盖；[R3] **无 hooks/插件系统（未证实）**。 |
| 代码工作流 | Tree-sitter + 嵌入代码索引；Git worktree 管理（每 worktree 独立 VS Code 窗口，支持 `.worktreeinclude`）；[R4] checkpoint、文件/终端编辑、测试反馈、并行工具调用；浏览器自动化已移除。[R3] |
| 多代理与并行 | Orchestrator/Boomerang 子任务串行编排、独立上下文；[R6] 并行工具调用；多个 worktree 可人工在多个窗口中并行；[R4] **无真正并行子代理/团队任务板**。 |
| 自动化 | headless CLI/TUI（3.39 起）；[R7] **无内置定时调度/后台队列（未证实）**；Cloud/Router 已关闭。[R2] |
| 办公文档与交付物 | 无专用 Office 工具；输出代码/任务历史/补丁；无文档预览/校验（未证实）。 |
| 电脑/浏览器操作 | 3.48 移除 Puppeteer `browser_action` 与浏览器面板，官方建议迁移至 Playwright MCP 或其他 MCP 浏览器工具；[R3] 无桌面 GUI 操控。 |
| 体验与本地化 | VS Code + CLI/TUI；Windows/macOS/Linux；更新说明提到 localized copy；[R11] 官方英文为主；中文界面/中文文档的官方覆盖度**未证实**；项目已停止，中文支持不再增长。 |

> 本节主要来源：R1–R12。

### 4.3 关键特色（5 条）

1. **多模式 + 工具访问控制**：Architect/Ask/Code/Debug/Orchestrator 与自定义模式可按任务切换模型和工具权限，是“角色化 Agent”的早期成熟形态。[R9]
2. **Boomerang 子任务**：把复杂项目拆成独立上下文的子任务，适合把规划、实现、调试分给不同模式。[R6]
3. **本地可完全离线运行的语义代码索引**：Tree-sitter + Ollama 嵌入 + 本地 Qdrant，官方明确支持离线方案。[R5]
4. **Git worktree 直接整合进 VS Code**：每 worktree 一个窗口、`.worktreeinclude` 复制未跟踪依赖，为并行任务提供了轻量隔离。[R4]
5. **headless CLI/TUI + 不可破坏的 checkpoint 上下文恢复**：为自动化与回滚提供了基础。[R7][R8][R12]

### 4.4 已知痛点/坑（4 条）

1. **项目已终止**：2026-05-15 全部产品停运，仓库归档；没有后续安全/兼容修复，新模型/API 变化需自维护。[R2]
2. **功能被移除**：3.48 删除浏览器自动化、9 个低使用率 provider、内置 skills 与文件级系统提示覆盖；[R3] 3.54 删除 MCP marketplace、Cloud/eval 与遥测；[R1][R11] 用户迁移成本真实存在。
3. **代码索引依赖外部组件**：需要嵌入 provider + Qdrant；虽然可全本地，但部署/维护成本高，且仅对 Tree-sitter 支持的语言效果最好；[R5] 大仓库/多根工作区需要逐项配置。
4. **worktree 约束明显**：必须是 Git 仓库根目录，不支持 multi-root workspace；[R4] 无真正的并行子代理，只能靠多个 worktree/窗口人工并行；CLI/TUI 为后起功能，最终版未再打磨。

### 4.5 离线功能清单与分级

| 功能 | 分类 | 说明/边界 |
|---|---|---|
| 自定义/内置模式、模式级工具访问、规则/指令 | A | 本地配置/提示；不需要外部服务。 |
| checkpoint、上下文压缩/恢复、任务历史、子任务历史树 | A | 本地存储；不需要外部服务。 |
| Git worktree 管理、代码读写/终端、并行工具调用 | A | 本地 git/进程。 |
| 本地 MCP stdio 服务器、CLI/TUI headless | A | 本地加载/执行。 |
| 语义代码索引（Ollama 嵌入 + 本地 Qdrant） | B | 需模型；但无厂商云依赖；默认示例使用云端 Gemini/Qdrant Cloud，不选。 |
| 代码补全/编辑、Boomerang 编排、测试修复、模式切换 | B | 需模型；可走本地/自带端点。 |
| 浏览器自动化、Puppeteer | 无 | 已在 3.48 移除；改用外部 Playwright MCP，属未内置。 |
| Roo Code Cloud/Router、MCP marketplace、遥测 | C | 已停运/移除；**不抄**。 |

**结论：** Roo 的“模式 + Boomerang + worktree + 可离线语义索引”是可借鉴的组合，但产品生命周期已经结束；Work Harness 应借鉴其权限/模式模型和本地索引方案，不应依赖其维护。

---

## 5. OpenHands

### 5.1 概况

OpenHands（原 OpenDevin，All Hands AI）提供 **Agent Canvas**（浏览器优先的开源控制面）、SDK、Agent Server、Desktop 预览、Cloud/Enterprise。Agent Canvas 连接一个或多个后端：本机 npm、Docker、VM、Modal 或 OpenHands Cloud；[O2] 模型可本地（Ollama/LM Studio/LiteLLM）、直接 provider key、OpenHands LLM API，或 ACP 订阅（Claude Code/Codex/Gemini）。最新主仓 **v1.57.0（2026-12-18）**。[O1]

### 5.2 功能矩阵

| 维度 | 当前功能与边界 |
|---|---|
| 上下文与记忆 | `AGENTS.md`、Skills、Context Condenser（压缩历史）、[O2][O7] Projects 的项目级共享记忆（实验）；[O4] **未证实有独立长期自动记忆产品**。 |
| 计划与任务 | SDK 提供只读规划 Agent 示例，先计划后由执行 Agent 实施；[O8] 内置 `task_tracker` 任务跟踪工具；[O11] 子对话/Projects 负责拆分；**Agent Canvas 无固定只读 Plan Mode（未证实）**。 |
| 会话生命周期 | 一次 conversation = 单一 Agent 会话，拥有消息、工具调用、文件变更与插件；支持从任意消息分支、子对话（本地隔离 worktree 或共享工作区，云端 repo/branch）、嵌套显示；[O3] 本地 npm 关闭终端后后端停止，Docker/VM/Cloud 继续运行。[O2] |
| 执行安全/权限/沙箱 | 明确区分信任边界：本地 npm 直接操作文件系统；Docker/VM/Cloud 为更强隔离；[O2] SDK 有安全分析器，按最高风险触发 `ConfirmRisky` 确认；[O6] 浏览器可运行在 Docker 沙箱内；[O10] Docker 可一对话一容器（官方文档）。[O2] |
| 工具与扩展 | MCP、Skills、Plugins、ACP Agent、自定义工具/SDK、BrowserToolSet、Automations；[O2][O9] `task_tracker` 等内置工具。[O11] |
| 代码工作流 | 文件/终端/浏览器；git worktree/子对话隔离；diff；测试反馈；ACP Agent 可接入 Claude Code/Codex/Gemini；[O2][O3] **专用 repo map/代码地图未证实**。 |
| 多代理与并行 | `launch_child_conversation` 子对话（worktree/共享/云端）+ Projects 协调者/工作者/共享文件/项目记忆（实验）；[O3][O4] 多 conversation/多后端并行；无固定团队 UI（Projects 需开启 experimental）。 |
| 自动化 | Automations：定时或事件触发；动作可以是单次 Agent conversation、插件增强的 prompt，或调用/协调多个 conversation 的脚本；[O5] 预置 Issue→PR、GitHub PR Review、GitHub Repo Monitor、Slack/Teams；automation 服务 2.1.0。[O1] |
| 办公文档与交付物 | 无专用 Office 工具；核心交付是代码、文件、commit/diff、PR、自动化报告；[O3][O5] **docx/xlsx/pptx 生成/校验未证实**。 |
| 电脑/浏览器操作 | 内置 BrowserToolSet（基于 browser-use）：导航、点击、填表、提取；可 Docker 隔离；[O9][O10] 可通过 agent config 禁用；[O11] **无 OS 桌面 GUI 控制（未证实）**。 |
| 体验与本地化 | Agent Canvas 为浏览器客户端，另有 Desktop 预览；本机 npm 首次配置需要 Node.js 24+；[O2] 可选 Docker/VM/Cloud；Windows 安装包与 React 版 Agent Canvas 由 Release 提供；[O1] 官方英文；中文 UI 未证实。 |

> 本节主要来源：O1–O11。

### 5.3 关键特色（5 条）

1. **部署与信任边界可选，而非绑死一种沙箱**：本机 npm、Docker、VM、Modal、Cloud 五档；文档直接把“信任边界”作为选型依据。[O2]
2. **子对话/Projects 的多代理模型**：子对话可继承父对话并选择隔离 worktree、共享工作区或云端分支；[O3] Projects 进一步提供协调者/工作者、共享文件与项目记忆（实验）。[O4]
3. **浏览器工具与沙箱结合**：BrowserToolSet 支持真实交互并可在 Docker 中运行，适合 Web 应用/前端验证；[O9][O10] 比单纯 URL 抓取更完整。
4. **Automations 覆盖面广**：定时或事件触发、prompt/插件/脚本三种动作、GitHub/Slack/Teams 预置流程；[O5] 是开源组里最完整的“Agent 自动化”之一。
5. **多模型接入路径**：本地模型、BYOK、OpenHands LLM API、ACP 订阅；[O2] 对 BYO-Key/本地优先友好。

### 5.4 已知痛点/坑（4 条）

1. **安装与运维复杂度高**：Agent Canvas 需要 Node.js 24+；本地 npm 后端关闭终端即停；要真正沙箱化需 Docker/VM/Cloud，并学习后端、workspace、LLM profile 等多层配置。[O2]
2. **默认本地 npm 路径不是安全沙箱**：官方明确提醒本地 npm 后端可直接操作本机文件系统，只有 Docker/VM/Cloud 才有更强隔离；[O2] 这与“本地优先”叠加时需要用户有清楚的信任决策。
3. **Projects 仍为实验特性**：需要在 Settings→Experimental 开启，行为可能变化；[O4] child conversation、项目记忆、协调者模型尚非稳定能力；BrowserToolSet 也依赖模型与浏览器环境。
4. **版本/入口多且平台打磨不均**：主仓 v1.57.0 与 Agent Server 1.73.1、automation 2.1.0、extensions 0.46.0 多版本并存；macOS 桌面构建未签名/未公证，Gatekeeper 可能报“已损坏”，需手动清 quarantine；[O1] 旧 `openhands serve` 与新 `agent-canvas` 并存。[O2]

### 5.5 离线功能清单与分级

| 功能 | 分类 | 说明/边界 |
|---|---|---|
| 本地后端、对话/分支/子对话、worktree、文件/终端、diff | A | 本地运行/存储；worktree 需 Git。 |
| Context Condenser、AGENTS.md/Skills 本地加载、本地 MCP stdio | A | 压缩/加载需要模型时才触发；文件与流程本地。 |
| 安全分析/确认、Docker 沙箱、浏览器 Docker 隔离 | A | 依赖本地 Docker/内核能力；Windows 需 Docker Desktop 或 VM。 |
| Automations（本地定时/事件） | A（调度）/B（执行） | 调度器/脚本本地；prompt 执行需模型；GitHub/Slack/Teams 事件源为 C。 |
| Plan/执行、子对话/Projects、浏览器操作、测试修复 | B | 需模型；可接本地模型或自带端点。 |
| 本地模型（Ollama/LM Studio/LiteLLM）、BYOK provider、ACP 登录 | B | 不依赖 OpenHands 云；ACP 订阅可能仍需厂商账号（该部分为 C）。 |
| OpenHands Cloud/Enterprise、OpenHands LLM API、GitHub/Slack/Teams Webhook | C | 托管/账号/在线集成；**不抄**。 |

**结论：** OpenHands 的“后端信任边界 + 子对话/Projects + 浏览器沙箱 + Automations”是开源组里最完整的本地/自托管多代理参考；但安装面大、实验功能多，适合借鉴结构而非照搬部署复杂度。

---

## 6. Continue

### 6.1 概况

Continue 是 VS Code/JetBrains 扩展 + `cn` CLI 的开源编码智能体，以 `config.yaml` 声明模型/规则/MCP 工具、上下文提供者和 Plan/Agent/Chat 模式为特点。[N3][N6][N7] **最终版 2.0.0** 已完成，GitHub Release 的 VS Code 版本为 **v2.0.0-vscode（2026-06-19）**；[N2] 官方 README 明确提示“不再活跃维护、只读”，最终版移除了匿名遥测与登录认证，并建议用 CLI 替代 JetBrains 插件。[N1]

### 6.2 功能矩阵

| 维度 | 当前功能与边界 |
|---|---|
| 上下文与记忆 | `@` 上下文提供者（文件、代码、diff、终端、repo map 等）、Rules、代码库工具/代码感知；[N8][N3] **无内置跨会话长期记忆（未证实）**；旧 `@Codebase` 已弃用，改用代码库/文档感知。[N11] |
| 计划与任务 | Chat/Plan/Agent 三种角色；Plan 模式只包含只读工具（read/ls/glob/grep/fetch_url/search_web/view_diff/view_repo_map 等）；[N3] **无 todo/计划审批/任务拆解系统**。 |
| 会话生命周期 | IDE/CLI/TUI 会话与对话；CLI 支持 headless 单次任务；[N4][N5] **checkpoint/rewind、会话分叉、worktree 未证实**。 |
| 执行安全/权限/沙箱 | Plan 只读；每个工具策略可设为手动或 `Automatic`；[N3] **无 OS 沙箱/命令策略引擎（未证实）**。 |
| 工具与扩展 | MCP、Rules、Prompts、上下文提供者、工具策略；[N7][N6] 子代理为 beta（PR #9128）；**无 hooks/skills/plugins（官方未见，未证实）**。 |
| 代码工作流 | 文件编辑、终端命令、测试、@diff 上下文、repo map、代码库工具、autocomplete；[N3][N8] **无 worktree/checkpoint**。 |
| 多代理与并行 | 子代理 beta：可为只读 explorer 等定义独立 provider/模型；[N9] 最终 2.0 是否默认启用/稳定未证实；无团队任务板。 |
| 自动化 | headless `cn -p "..."`、`--format json`、`--auto`、stdin 管道，适合 CI/脚本；[N4][N5] **无内置定时器/队列**。 |
| 办公文档与交付物 | 无专用 Office；只处理代码/文本/补丁。 |
| 电脑/浏览器操作 | Plan 模式有 `fetch_url_content`、`search_web`；[N3] 无浏览器自动化或桌面控制。 |
| 体验与本地化 | VS Code、JetBrains、CLI/TUI；[N5] 官方英文；中文 UI 未证实；JetBrains 插件官方不推荐，CLI 是最终推荐路径。[N1] |

> 本节主要来源：N1–N11。

### 6.3 关键特色（5 条）

1. **配置即 Agent**：`config.yaml` 把模型（chat/autocomplete/edit/apply/embed/rerank）、规则、MCP、上下文提供者显式声明，适合高级用户/团队做可复现配置。[N6]
2. **三种角色与只读 Plan 模式**：Chat 无工具、Plan 只读、Agent 全工具，边界直观；[N3] 与 Aider 的 ask/architect 类似，但更偏 IDE。
3. **代码库感知**：repo map、代码库工具、@diff/@git 上下文，覆盖“读全仓—看变更—改代码”的路径。[N8][N3]
4. **CLI 自动化友好**：`cn -p` 单次执行、JSON 输出、stdin 管道、`--auto`，可接 CI/预提交；[N4][N5] 是最终版中仍在演进的方向。
5. **BYO/local 生态完整**：配置层支持 Ollama 等本地模型/OpenAI 兼容端点、embedding 角色，[N6] 适合离线/自托管。

### 6.4 已知痛点/坑（4 条）

1. **项目已停止维护**：最终 2.0.0 后仓库只读；不再有安全修复、模型适配、IDE 兼容更新。[N1][N2]
2. **JetBrains 插件被官方降级**：README 明确建议用 CLI 替代 JetBrains 插件，JetBrains 用户需迁到 CLI 或转向其他工具。[N1]
3. **缺少长任务基础设施**：没有 checkpoint/rewind、worktree、定时任务或成熟子代理；子代理仍是 beta，不适合作为长时自治 Agent 的底座。[N3][N9]
4. **能力/生态在收尾期缩水**：Hub 相关引用、Checks 等被移除，最终版移除了登录与遥测；[N1] 尽管更“干净”，但外部生态与文档同步会持续退化。

### 6.5 离线功能清单与分级

| 功能 | 分类 | 说明/边界 |
|---|---|---|
| Rules、@上下文提供者、repo map、代码库工具/本地代码感知 | A | 本地文件/索引；嵌入模型另计。 |
| Plan 模式只读、工具策略的手动/自动判定 | A | 工具约束本地执行；生成计划/代码需模型。 |
| CLI headless、stdin/JSON 输出、脚本化 | A | 本地运行；实际推理需模型。 |
| 本地 MCP stdio、Prompts、本地配置 | A | 官方支持本地配置；远程 MCP 另计。 |
| 代码编辑、代码问答、autocomplete、Plan/Agent 执行 | B | 需模型；可走本地/自带端点。 |
| 本地模型/Ollama/OpenAI 兼容、嵌入模型 | B | 不依赖厂商云。 |
| 旧 Hub/登录/遥测 | C/已移除 | 最终版已去掉认证与匿名遥测；旧 Hub 在线服务属不受支持路径。 |

**结论：** Continue 的配置化、只读 Plan、repo map、CLI 管道值得借鉴；但产品已停止，不能作为首选基础平台。其“无登录、无遥测、纯 BYO”在本地优先语境下反而有参考价值。

---

## 7. Amp（Sourcegraph）

### 7.1 概况

Amp 是原 Sourcegraph 团队的编码智能体，**2025-12-02** 与 Sourcegraph 分拆为独立公司 Amp Inc.；[M10] 当前形态包括 Web、桌面/移动 App、CLI/TUI、云 **Orbs**（每线程一个隔离云沙箱）和 **Puck**（启动/监控/管理多个 Agent 的个人助手）。[M1][M4][M5] 专有软件，滚动发布；官方文档更新至 2026-12-17，[M6] npm 上 `@sourcegraph/amp` 最新为 `0.0.1797669077-g4c303e`（2026-12-19 抓取；npm 元数据说明包名已更名至 `@ampcode/cli`）。[M11]

2026-09-12 起 Amp 采用 **Free Agent** 模式：不收月费，BYOK/自有模型订阅不收 Amp token 费用；Amp 托管 Orbs 按量付费，自托管 runner 免费。[M9] 但产品核心仍围绕 Amp 账号、云端 Orbs 与线程服务，**未证实有完整离线模式**。

### 7.2 功能矩阵

| 维度 | 当前功能与边界 |
|---|---|
| 上下文与记忆 | 分层 `AGENTS.md`（cwd/父目录/子树、个人、系统）；[M8] 线程上下文压缩与 system model 路由；[M3][M12] `Read Thread` 可读取/汇总其他线程；[M3] **跨线程自动长期记忆未证实**。 |
| 计划与任务 | Task 子代理内置 Search/Research/Review/**Plan** 等只读角色，主代理自动选用或用户点名；[M2][M3] Puck 可启动、监控、发消息、创建项目；[M5] **独立只读 Plan Mode 未证实**。 |
| 会话生命周期 | thread 在多设备间共享/继续，支持分享；[M1][M4] Orbs 在 Agent 完成后休眠，收到新消息唤醒并保留文件/服务/会话；[M4] `amp sync` 把 Orb 变更同步回本地；[M4] **checkpoint/rewind 未证实**。 |
| 执行安全/权限/沙箱 | **默认不询问即执行工具/命令**；[M2] 可用 TypeScript 插件 `tool.call` 做 allow/reject/modify/synthesize，示例用 AI 判断危险 git 命令；[M6] Orbs 为隔离云沙箱；[M4] 管理员可控制允许模型/提供方（Enterprise）；[M1][M9][M14] **无内置逐动作审批 UI**。 |
| 工具与扩展 | MCP（本地/远程；建议用 skill 的 `mcp.json` 按需加载）；[M7] TypeScript/JavaScript 插件（工具、命令、事件、skills、UI、自定义 Agent/子代理）；[M6] Skills、`tool_search`；[M6] 内置工具、Subagents、Painter（图像生成/编辑）。[M2][M3] |
| 代码工作流 | 文件编辑、Shell、测试、git（通过工具/shell）；Orbs 提供独立机器与终端；[M4] 多仓库项目、diff 审阅、`amp sync`、Ship/Push branch 事件；[M4][M6] **专用 repo map/代码地图未证实**；代码搜索由子代理/finder 插件提供。[M3] |
| 多代理与并行 | Task/Read Thread 子代理，独立上下文/隔离；[M3] Puck 可并行启动/管理多个 Agent 和项目；[M5] 多个 Orbs 并行；[M4] 插件可创建子代理/后台线程。[M6] |
| 自动化 | `amp -x` execute mode；[M13] `amp -ox` 直接创建后台 Orb，线程继续运行、CLI 立即返回；[M13] Orbs 在合上电脑后继续；[M4] Puck 可启动/跟踪 Agent；[M5] **内置 cron/调度队列未证实**。 |
| 办公文档与交付物 | Painter 生成/编辑图片（含透明 PNG、参考图）与 UI 原型；[M2] **无 Office 文档/表格/幻灯片专用工具**。 |
| 电脑/浏览器操作 | Orbs 可启动浏览器、运行应用并端到端测试；[M4] 终端共享 tmux；[M4] **无本地桌面 GUI 控制；网页操作发生在 Orb 内，不是用户本机浏览器（未证实本机浏览器自动化）**。 |
| 体验与本地化 | Web、macOS/Windows/Linux 桌面 App、iOS/Android、CLI/TUI；通知/听写/分享；[M1][M4] 官方英文；中文 UI 未证实。 |

> 本节主要来源：M1–M14。

### 7.3 关键特色（6 条）

1. **Orbs 把“长时任务”变成可放手的云机器**：每线程独立环境、保留依赖/服务/终端、休眠唤醒、可多任务并行；[M4] 是异步 Agent 体验的标杆。
2. **真正的多端接续**：Web、桌面、移动端、CLI 共享同一线程；[M1][M4] 而不是“同一账号但各自会话”。
3. **Task 子代理角色清晰**：Search/Research/Review/Plan 只读技能 + 独立上下文，主代理只接收摘要。[M2][M3]
4. **Puck 把多 Agent 管理产品化**：自然语言启动/监控/发消息/建项目；[M5] 是“Agent 的 Agent”方向。
5. **插件 API 极强**：工具调用拦截、事件、skills、自定义 Agent/子代理、UI、AI 分类；[M6] 可做非常细的治理，但代码执行门槛高。
6. **BYOK/自托管 runner**：不收月费、BYOK 无 Amp token 费、自托管 runner 免费，[M9] 为本地/私有化留出商业空间。

### 7.4 已知痛点/坑（4 条）

1. **默认无审批，安全依赖自定义策略**：默认直接执行工具；[M2] 要“先问再跑”必须写 TypeScript policy 插件或依赖隔离环境；[M6] 且 `tool.call` 事件不覆盖 Task、code_exec、tool_search、skill、painter 等服务端工具，策略存在盲区；对普通用户和 Windows 桌面场景风险高，且 policy 插件本身是代码执行。
2. **云/账号是主轴，离线能力有限**：线程、Orbs、Puck、模型路由均围绕 Amp 云；[M1][M4][M5] 本地模型推理未证实；Free Agent 仍依赖账号与控制面，不能当作纯离线方案。[M9]
3. **高频破坏性变化**：官方产品原则明确“不做向后兼容、不做遗留功能”；[M1] 文档滚动更新，插件 API、模型/模式与价格策略变化快，长期维护自有扩展成本高。
4. **扩展与治理相冲突**：插件能改写工具结果、拦截调用、注入 UI、创建 Agent，能力大但执行任意代码；[M6] 对“不做插件加载器”的 Work Harness 而言，只能借鉴事件/策略的**概念**，不能照搬其插件运行时与代码生态。

### 7.5 离线功能清单与分级

| 功能 | 分类 | 说明/边界 |
|---|---|---|
| 本地 CLI 的文件/Shell/测试工具、AGENTS.md 读取、本地 MCP | A | 工具执行本地；仍受 Amp 登录/线程服务约束（是否可匿名运行未证实）。 |
| 本地 TypeScript 插件/Policy 插件、自定义 Agent/Subagent 定义 | A | 插件在本地执行；但会调用模型/远端服务。 |
| 本地 MCP 服务器、本地 skills 注册、`amp -x` 本地 execute mode | A/B | 本地执行框架；需要模型。 |
| BYOK/自有 ChatGPT 订阅、自定义模型端点、自托管 runner | B | 2026-09 起免费，不收 Amp token 费；仍需 Amp 账号/控制面，**未证实完全离线**。 |
| 子代理、Puck 多 Agent 管理、云端 Orbs、Orb 内浏览器/终端 | B/C | 需模型；Orbs/Puck/线程同步依赖 Amp 云（C）。 |
| Amp 默认模型/credits、Web 线程、团队共享、企业模型管控 | C | 依赖厂商云/账号；**不抄**。 |

**结论：** Amp 的 Orbs 异步执行、Puck 多 Agent 调度、子代理角色与 BYOK 模式值得研究；但“默认无审批 + 插件策略 + 云账号”与 Work Harness 的本地安全/无插件加载器约束正面冲突，适合借鉴**产品形态**而非照搬机制。

---

## 8. Goose（Block）

### 8.1 概况

Goose 是 Block 发起的开源本机 Agent，扩展基于 MCP；2026-04 捐赠给 Agentic AI Foundation（AAIF，Linux Foundation），仓库迁至 `aaif-goose/goose`，文档迁移至 `goose-docs.ai`。[GS2] 最新 **v1.64.0（2026-12-17）**；[GS1] 提供 Desktop 与 CLI、ACP server。设计上强调“本机运行 + 可扩展 MCP + recipes”，并已加入本地推理模型管理（`goose local-models`，视构建而定）。[GS5]

### 8.2 功能矩阵

| 维度 | 当前功能与边界 |
|---|---|
| 上下文与记忆 | `.goosehints` 持久指令；内置 **Memory** 扩展与 Knowledge Graph 扩展（本地存储）；[GS7][GS9] `/compact`、上下文窗口报告/查看器、[GS11] 会话搜索；[GS1][GS5] **自动跨会话长期记忆依赖扩展，默认不是强制开启（未证实）**。 |
| 计划与任务 | 本轮未找到独立只读 Plan Mode；以 recipes、subagents、自然语言委派为主；[GS3][GS5] 支持 session fork/edit 后再执行。 |
| 会话生命周期 | 会话存 SQLite；`goose session --resume`、`--fork`、`--edit`、导出 Markdown/JSON/YAML；[GS5] API/CLI 可 resume；无会话级 checkpoint/rewind（未证实）。 |
| 执行安全/权限/沙箱 | 三档权限：Completely Autonomous（**默认**）、Manual Approval、Smart Approval；manual/smart 支持粒度工具权限；[GS4] **当前权限文档未提供 OS 级沙箱**；manual/smart 模式下子代理被禁用；[GS3] MCP 扩展/插件可执行本机代码。 |
| 工具与扩展 | MCP extensions（内置 Memory/Computer Controller/Developer 等 + 外部）；[GS6][GS7] Skills、Hooks、Prompts/Recipes、Subagents、ACP、code-mode；[GS1][GS3][GS5] git-backed 插件可安装/自动更新。 |
| 代码工作流 | Developer 扩展提供 shell/文件编辑/测试；git 通过 shell；[GS7] `Top Goose` 示例应用用 worktree 实现多会话并发，但**核心/CLI 无内建 worktree 开关（未证实）**；[GS10] 无 repo map（未证实）。 |
| 多代理与并行 | 子代理为独立实例，最多 **5 个并发**、可并行/串行；父会话看到子代理工具调用；[GS3] 与 external subagents（如把 Codex 作为 MCP 子代理）集成；[GS3] 默认自动模式下才可自动创建。 |
| 自动化 | `goose schedule` 以 cron 运行 recipe，支持 add/list/remove/sessions/run-now；[GS5] `goose run` headless 输出 text/json/stream-json；[GS5] ACP/server 的调度默认关闭，需 `--enable-scheduler`；[GS5] 无队列/并发上限的完整调度语义（未证实）。 |
| 办公文档与交付物 | Computer Controller 可处理 PDF/Word/Excel，示例生成 CSV 并在 Numbers 打开；[GS6] Google Drive 等可通过 MCP 扩展；[GS5] **原生 Office 排版/模板/校验未证实**。 |
| 电脑/浏览器操作 | Computer Controller 经 Peekaboo CLI 做 **macOS** 屏幕/元素点击/输入/滚动/拖拽/菜单与浏览器自动化；[GS6][GS8] Windows/Linux 的桌面 GUI 自动化未证实；文档处理能力见上。 |
| 体验与本地化 | Desktop + CLI + ACP；Windows/macOS/Linux；CLI 主题/编辑器模式；[GS5] 官方英文；中文 UI 未证实。 |

> 本节主要来源：GS1–GS11。

### 8.3 关键特色（6 条）

1. **MCP 原生的扩展模型**：扩展就是 MCP server，内置 Memory/Computer Controller/Developer，生态复用度高。[GS7]
2. **子代理 + recipes + 外部 Agent**：最多 5 个并行子代理、按 recipe 配置工具/指令、可把 Codex 等当 MCP 子代理；[GS3] 适合“可组合的工作流”。
3. **会话 fork/edit/export**：可编辑历史后 fork 成新会话，或导出为 Markdown/JSON/YAML，方便审计与复用。[GS5]
4. **本地推理与本地记忆**：CLI 可搜索/下载 GGUF/MLX 模型；Memory/Knowledge Graph 存本地；[GS5][GS7][GS9] 对离线/隐私场景友好。
5. **本地调度**：`goose schedule` 用 cron 定时跑 recipe，[GS5] 不依赖云端；适合个人自动化。
6. **桌面自动化 + 文档处理**：macOS Peekaboo 能看屏幕、点元素、输入和操作 App；[GS8] Computer Controller 同时处理 PDF/Word/Excel/CSV。[GS6]

### 8.4 已知痛点/坑（4 条）

1. **默认全自动 + 无 OS 沙箱**：Autonomous Mode 默认应用，可修改/删除文件、使用扩展而不询问；[GS4] 当前权限文档只有三档审批、未见沙箱；在桌面自动化场景风险显著。
2. **权限模式与能力互相制约**：manual/smart approval 下子代理被禁用；[GS3] 用户若想保留审批又使用并行子代理，需要切到 autonomous，安全与能力难兼得。
3. **桌面 GUI 自动化仅 macOS**：Computer Controller 的 Peekaboo 路径是 macOS CLI；[GS8] Windows 用户无法获得同等的桌面操作；文档处理能力是否完全跨平台未逐项证实。
4. **扩展/插件供应链与迁移成本**：MCP server、git-backed plugins、hooks 均可执行本机代码；[GS1][GS5][GS7] 项目又在 2026 年迁移组织/文档域，升级和链接迁移成本需计入。

### 8.5 离线功能清单与分级

| 功能 | 分类 | 说明/边界 |
|---|---|---|
| `.goosehints`、Memory/Knowledge Graph 扩展、本地会话存储/搜索、session fork/edit/export | A | 本地文件/SQLite；扩展需安装。 |
| 本地 MCP 扩展、Skills/Hooks、recipes、subagents | A | 扩展/子代理执行本地；调用模型时转 B。 |
| `goose schedule`、headless `goose run` | A（调度）/B（执行） | 调度在本地；recipe 执行需模型。 |
| Computer Controller（macOS UI 自动化 + PDF/Word/Excel 处理） | B | 本机操作；需模型决策；macOS UI 自动化平台受限。 |
| 本地模型下载/推理（GGUF/MLX）、BYO provider | B | 模型需本地硬件；不依赖厂商云。 |
| 云端模型 provider、远程 MCP、远程扩展/GitHub recipe 拉取 | C | 需网络/账号；不抄。 |

**结论：** Goose 的“MCP 扩展 + 本地调度 + 会话 fork/edit + 本地模型 + 桌面自动化”是开源组里最贴近“本地工作智能体”的形态；但默认全自动与缺沙箱，是 Work Harness 必须反着做的安全边界。

---

## 9. Letta（MemGPT）

### 9.1 概况

Letta（原 MemGPT）以“有状态/会学习记忆的 Agent”为核心，当前主入口是 **Letta Code**：开源 CLI/Desktop harness，强调 memory blocks、MemFS/Context Repositories、Skills、Mods、Subagents、Schedules 与 Browser Use skill。[L3][L8][L9] 当前版本 **Letta Code 0.34.108（2026-12-18）**；[L1] 另有一条较旧的 Letta Server **0.16.8（2026-05-14）** 服务端线。[L2]

本地 runtime 可在无 Letta 账号下运行，所有消息/记忆/provider 连接留在本机；[L4] 但 **0.32.16 起 Letta Code 默认启动 Cloud backend**，纯本地需显式 `letta --backend local`；Web app（chat.letta.com）只支持 Cloud agent，本地 agent 的 Web UI 需自建 App Server 前端。[L8][L11]

### 9.2 功能矩阵

| 维度 | 当前功能与边界 |
|---|---|
| 上下文与记忆 | Memory blocks + MemFS（默认将记忆块同步为本地文件，2026 起发展出 Git-backed **Context Repositories**）；[L8][L9] archival memory（向量检索、标签、无限存储、agent 不可直接改）；[L10] 自动记忆/反思（sleep-time/reflection）、`/memory`、`/context`、上下文压缩与 memory budget；[L8] **本组最强记忆体系**。 |
| 计划与任务 | Plan Mode（只读；可加载 Skill）、`/ralph`/`/yolo-ralph` 自治循环、workflows、Task 子代理、监控/后台任务；[L8] 无传统待办清单（未证实）。 |
| 会话生命周期 | 一个 agent 可有多个 conversation，共享记忆/历史；`/resume`/`--resume`/`--conversation`；[L8] 本地 runtime 持久化状态；worktrees；默认 Cloud、可切 local；[L8] teleport 在已连接设备/环境间转移会话（changelog，未逐项验证）。 |
| 执行安全/权限/沙箱 | 工具 permission allow 规则（支持 `&&`/`||` 处理）、审批、Plan 只读、workspace sandbox、worktree 隔离、跨 Agent memory guard、hooks；[L8] MemFS budget enforcement；[L8] **安全能力较完整，但权限项多、配置复杂**。 |
| 工具与扩展 | Skills（可从 GitHub/Hermes/ClawHub 安装到 agent MemFS）、Mods（npm 包，改 harness）、MCP（`letta mcp`）、Hooks、自定义命令、Subagents（含 Claude Code/Codex workers）、Browser Use skill、Workflows、channels；[L1][L7][L8] 具备插件/扩展加载能力。 |
| 代码工作流 | Shell/文件编辑、git worktrees、LSP diagnostics（TS/Python）、测试、后台 Bash、代码 diff；[L8] **专用 repo map/代码地图未证实**。 |
| 多代理与并行 | Task 子代理默认后台、独立对话/可选模型；[L8] Claude Code/Codex 可作为 subagent workers；[L8] workflows、Agent 间消息（SendAgentMessage）、多 conversation 共享记忆、reflection subagent。[L8] |
| 自动化 | `letta cron` 注册一次性/周期 prompt；本地会话/`--backend local` 生成 local schedule，Cloud/托管 computer 生成 cloud schedule；[L7] 后台 Bash 自动后台化 + 完成通知、Monitors、Wake；[L8] channels 支持 Slack/Telegram/Discord 本地服务器。[L4] |
| 办公文档与交付物 | 无专用 Office 工具；Skills/文件工具/SDK 可生成文档与报告；[L7][L8] **docx/xlsx/pptx 原生校验未证实**。 |
| 电脑/浏览器操作 | 0.31.8 加入统一 `letta mcp`、agent tool search 与 **built-in browser-use skill**；[L8] 支持连接的多台 computer（Cloud/本地）执行；[L8] **无 OS 桌面 GUI 操控（未证实）**。 |
| 体验与本地化 | CLI/TUI、Desktop（Cloud 或本地后端）、Web（仅 Cloud）、App Server/Channels；[L4][L5][L11] Windows 有多次 PATH/PowerShell 修复；[L8] 官方英文；中文 UI 未证实。 |

> 本节主要来源：L1–L11。

### 9.3 关键特色（6 条）

1. **把记忆当作文件系统来管理**：MemFS 将 memory blocks 同步到本地文件，Context Repositories 用 Git 版本化；支持 progressive disclosure、agent 自己写脚本/子代理管理记忆。[L8][L9]
2. **长期记忆与身份连续**：memory blocks + archival memory + reflection/sleep-time + 多 conversation 共享记忆，是“会学习的 Agent”最完整的开源实现。[L8][L10]
3. **真正本地、无账号的 runtime**：`letta --backend local` 下消息/记忆/工具本机执行，可接 Ollama/LM Studio/llama.cpp，不依赖 Letta 云；[L4][L6] 是本地优先的最强候选之一。
4. **本地调度 + 后台长任务**：`letta cron` 本地 schedule、后台 Bash、Monitors、Wake、channels，[L7][L8] 自动化覆盖全面。
5. **多形态扩展**：Skills、Mods、MCP、Hooks、自定义命令、Claude Code/Codex subagent workers、browser-use、App Server/SDK。[L7][L8]
6. **可审计的记忆与权限**：MemFS Git 版本化、hooks、permission allow 规则、memory guard、workspace sandbox，[L8] 记忆变更与代理权限可追踪。

### 9.4 已知痛点/坑（4 条）

1. **默认 Cloud，本地需要主动切换**：0.32.16 起默认 Cloud backend；[L8] 且 Web app 只支持 Cloud agent，本地 agent 只能 CLI 或自建 App Server 前端；[L11] 推广“本地优先”时需要改默认、做本地 UI。
2. **记忆体系的成本/治理复杂**：memory blocks、MemFS、archival、reflection、context repos 多层叠加；[L8][L9][L10] `budget enforcement` 虽存在，但用户需要调记忆大小、同步、冲突与清理，过度记忆会推高 token 与延迟。
3. **版本节奏快、产品线易混淆**：Letta Code 0.34.x 迭代频繁（0.34.108，2026-12-18），同时还有 Letta Server 0.16.8（2026-05-14）和 Cloud；[L1][L2] 文档明确承认可能滞后于 Letta Code releases。[L8]
4. **本地状态需自管且缺少通用工程能力**：本地 runtime 状态默认在 `~/.letta/lc-local-backend`，无自动备份；[L4] 无专用 Office 套件、repo map/代码地图未证实；[L7][L8] 多数能力需要搭配 Skills/MCP/Mods 才能覆盖工作流。

### 9.5 离线功能清单与分级

| 功能 | 分类 | 说明/边界 |
|---|---|---|
| `--backend local`、无 Letta 账号、本地消息/记忆/状态、App Server | A | 本地运行；状态需自行备份。 |
| Memory blocks、MemFS/Context Repositories、archival memory、`/memory`/`/context` | A | 本地文件/存储；reflection/自动记忆需模型（B）。 |
| Skills/Mods/Hooks、自定义命令、本地 MCP、本地 schedules | A | 本地加载/执行；安装来源可能需要网络。 |
| Worktrees、workspace sandbox、permission allow 规则、Plan 只读 | A | 本地策略/隔离。 |
| 子代理/Claude Code/Codex workers、workflows、browser-use、测试修复、reflection/自动记忆 | B | 需模型；可走本地/自带端点。 |
| 本地模型（Ollama/LM Studio/llama.cpp）、BYO provider | B | 不依赖 Letta 云；需本地推理硬件。 |
| Letta Cloud、chat.letta.com、cloud schedules、cloud computers、云 web search | C | 依赖 Letta 云/账号；**不抄**。 |

**结论：** Letta 是本地记忆/有状态 Agent 的最强参考；其 `--backend local` + MemFS/Context Repositories + 本地调度值得借鉴，但默认 Cloud 与 memory 复杂度必须处理，不能把云默认路径带进 Work Harness。

---

## 10. 跨产品汇总：适合 Work Harness 借鉴的本地核心功能 Top 10

入选标准：能在本地/自带模型端点运行、对任务成功率有直接帮助、与“无插件加载器/插件市场、本地优先、BYO-Key、Windows 桌面”不正面冲突。A 类为机制可脱离模型独立运行；B 类为需要模型但可用用户自带/本地端点。

### 1. 本地仓库地图（Repo Map）

- **来源产品**：Aider（repo map）、Continue（`view_repo_map`）、Roo Code（Tree-sitter + 嵌入索引）。
- **说明**：用 Tree-sitter 提取文件/类/函数/方法签名与引用关系，按 token 预算生成结构化地图；与向量检索互补，先给“结构”，再按需读文件。[A5][N8][R5]
- **离线**：A｜**价值**：高｜**成本**：中
- **冲突/处理**：无硬冲突。需覆盖 Windows 路径/编码、多语言 parser 依赖；不要强制 Qdrant/外部嵌入；大仓要有增量缓存与 token 上限。

### 2. 修改后 lint/test 验证与自动修复闭环

- **来源产品**：Aider（自动 lint/test 并修复）、Cline/Roo/OpenHands/Letta（命令与测试反馈）。
- **说明**：每次编辑后运行用户配置的 lint/test，把失败输出回灌模型，限制修复轮数并保留“验证证据”；最终报告包含命令、退出码、失败摘要。[A6][C4][L8]
- **离线**：B｜**价值**：高｜**成本**：低
- **冲突/处理**：命令执行必须走审批/沙箱与命令白名单；Windows 下处理 cmd/PowerShell 差异、UTF-8/GBK 输出与超时；不要无条件执行仓库脚本。

### 3. 文件与会话 Checkpoint + Rewind

- **来源产品**：Cline（shadow Git，可分别恢复文件/任务/两者）、Gemini CLI（自动 checkpoint/rewind）、Roo Code（checkpoint 恢复上下文）、OpenHands（消息分支）、Letta（Context Repositories）。
- **说明**：每次工具调用后保存文件快照；支持只回滚文件、只回滚对话、两者一起回滚；快照不污染用户 Git，且能跨会话持久化。[C16][G2][R8][O3][L9]
- **离线**：A｜**价值**：高｜**成本**：中
- **冲突/处理**：最好不依赖用户 Git（用独立快照库）；Windows 文件锁、长路径、大仓库磁盘占用；设置保留上限与清理策略。

### 4. 只读 Plan Mode + 计划文件

- **来源产品**：Gemini CLI（默认启用、仅计划目录 `.md` 可写）、Cline Plan/Act、Continue Plan、Letta Plan Mode、OpenHands SDK 规划 Agent 示例。
- **说明**：在工具层强制只读（仅允许读/搜索/只读 MCP，以及写计划文件），用户批准计划后才切到 Act；计划文件可版本化、可审阅。[G3][C4][N3][L8][O8]
- **离线**：B｜**价值**：高｜**成本**：低
- **冲突/处理**：无硬冲突。必须用工具层/权限层强制执行，不能只靠提示词；Windows 计划目录与路径规范化；计划审批要与权限、checkpoint 联动。

### 5. Git worktree 隔离 + 任务依赖链/看板

- **来源产品**：Cline Kanban（每卡临时 worktree、依赖链、auto-commit、diff 内联批注）、Roo Code（VS Code 内 worktree）、OpenHands（子对话 worktree/共享/云端）、Cline Agent Teams。
- **说明**：每个并行任务一个 worktree/分支，互不覆盖；任务完成后的输出可作为下一任务的输入；diff 按任务展示，可提交/开 PR/清理。[C8][R4][O3]
- **离线**：A｜**价值**：高（代码场景）｜**成本**：中
- **冲突/处理**：仅 Git 仓库；Windows 符号链接、长路径、文件锁、node_modules 复制要处理；非代码任务不能依赖；worktree 不是安全沙箱。

### 6. 分层上下文栈：项目规则 + 按需技能 + 长期记忆

- **来源产品**：Gemini CLI（GEMINI.md/Skills）、Cline（Rules/Skills/Memory Bank 方法）、Letta（MemFS/Context Repositories）、Goose（.goosehints/Memory 扩展）、OpenHands（AGENTS.md/Skills）。
- **说明**：始终加载的项目/个人规则（按路径条件生效）、按任务召回的技能（SKILL.md + 资源）、可读可写的长期记忆文件；记忆具备版本、范围与上限，必要时用模型自动整理。[G2][C5][L8][L9][GS7][GS9][O2]
- **离线**：A（存储/加载）/ B（自动记忆与技能生成）｜**价值**：高｜**成本**：中
- **冲突/处理**：只做本地目录/文件，不做远程 Hub、插件市场或“技能商店”；技能目录可含脚本，需明确信任与权限；记忆要可查看/删除/限制体积，避免把用户隐私发送云端。

### 7. 角色化只读子代理（Plan / Review / Research / Explore）

- **来源产品**：Amp（Task 子代理 + Search/Research/Review/Plan 技能）、Cline（最多 5 个并行子代理）、Goose（最多 5 个）、Letta（后台 Task/Claude Code/Codex workers）、Gemini CLI（独立上下文子代理）。
- **说明**：主代理把大范围读取、调研、评审、计划交给独立上下文子代理；子代理默认只读、工具受限、返回摘要，主代理保留决策权。[M2][M3][C10][C14][GS3][L8]
- **离线**：B｜**价值**：高｜**成本**：中
- **冲突/处理**：只做内置固定角色，不开放“自定义子代理插件加载器”；并发上限/取消/超时/成本可见；子代理继承权限前先验证，不能因为“子代理”就放宽审批。

### 8. 权限策略 + 本地沙箱

- **来源产品**：Gemini CLI（policy engine 的 allow/deny/ask、沙箱、可信目录）、OpenHands（本地/Docker/VM/Cloud 信任边界、安全分析、ConfirmRisky）、Cline（默认批准、Plan 只读、hooks）、Goose（三档权限，但默认全自动是反例）。
- **说明**：默认 ask，按工具/路径/命令/网络做 allow/ask/deny；隔离执行环境与文件系统；高风险管理动作强制确认；支持“受限模式/无网络”与恢复。[G4][O2][O6][C5][GS4]
- **离线**：A｜**价值**：高｜**成本**：高
- **冲突/处理**：Windows 没有 macOS seatbelt 式现成能力，需评估 Windows Sandbox/AppContainer/Job Object、WSL/Docker 或受限令牌；Docker 会增加安装门槛；绝不照搬 Amp“默认不询问 + 用插件写策略”，也不要学 Goose 默认全自动；Work Harness 应把策略做进核心而非插件。

### 9. 本地调度器 + 后台任务队列

- **来源产品**：Letta（`letta cron` 本地/云端 schedule、后台 Bash、Monitors、Wake）、OpenHands（Automations 定时/事件）、Cline Desktop（Schedule）、Goose（`goose schedule` cron）。
- **说明**：持久化任务表，支持一次性/周期（cron）、运行历史、暂停/恢复/删除、失败重试、并发上限、后台命令自动转后台、完成通知；错过触发按策略补跑。结果进入待审区。[L7][L8][O5][C6][GS5]
- **离线**：A（调度）/ B（执行）｜**价值**：中｜**成本**：中
- **冲突/处理**：Windows 开机自启/托盘/休眠唤醒；本地任务需要 SQLite 等持久化，不能内存态；OpenHands 的 GitHub/Slack/Teams 事件源属 C，不抄；不要依赖云端定时任务。

### 10. 本地模型运行时 + Provider 抽象

- **来源产品**：Cline（Ollama/LM Studio/Atomic Chat 向导）、OpenHands（Ollama/LM Studio/LiteLLM）、Goose（`local-models` 下载/推理 GGUF/MLX）、Letta（Ollama/LM Studio/llama.cpp）、Continue（role-based models/OpenAI 兼容）、Aider（任意 LLM/本地模型）。
- **说明**：统一接入本地推理服务器与 OpenAI 兼容端点，按 chat/edit/embed/rerank/summarize/vision 等角色分配模型；检测工具调用/上下文长度/流式能力；显式提示降级，**静默不切厂商云**。[C12][C6][O2][GS5][L4][N6][A4]
- **离线**：B｜**价值**：高｜**成本**：中
- **冲突/处理**：模型体积/磁盘/内存与 Windows GPU 驱动；不要捆绑超大运行时，优先检测/引导 Ollama/LM Studio；模型下载可离线安装包；明示“无模型时各功能的降级”，保持 BYO-Key 与本地优先。

### 10.1 未进入 Top 10 但值得记住的机制

- **会话 fork/edit/export（Goose）**：用户可编辑历史后 fork 新会话，或导出为 Markdown/JSON/YAML；对复现、审计和“从中断处换策略”很有用。[GS5]
- **Git 自动提交（Aider）**：可与 shadow checkpoint 互补，但只适用于 Git 仓库；让用户用熟悉的 `git diff` 审核。[A7]
- **Kanban diff 内联批注（Cline）**：审查意见直接回到 Agent，不是重新写任务描述；是低成本的“人类反馈”接口。[C8]
- **Recipes（Goose）**：YAML 定义指令、扩展、参数和子 recipe，适合把重复工作流本地化；[GS3][GS5] 与 shell 脚本相比更受控，但仍是 prompt 执行面。
- **Context Repositories（Letta）**：把长期记忆做成 Git 仓库，天然可审计/回滚；[L9] 可作为“本地记忆备份”方案。
- **浏览器/桌面操作**：OpenHands BrowserToolSet、Letta browser-use、Goose Computer Controller 都是真能力，但 Windows 适配、隔离和权限成本高；[O9][L8][GS8] 应排在权限/沙箱之后。
- **Puck（Amp）**：多 Agent 的“自然语言调度台”；[M5] 概念有价值，但依赖云端线程与模型，不作为 Work Harness 的本地核心。

---

## 11. 未证实点与口径说明

| 产品 | 未证实/需注意 |
|---|---|
| 跨产品 | 本轮官方资料以英文为主，**未找到任何一家官方“简体中文 UI”的明确说明**；Cline/Gemini CLI 等存在社区汉化 fork，非官方来源。Roo 更新说明提到 localized copy，但完整程度未验证。 |
| Gemini CLI | 自动记忆/后台技能提取；独立 repo map/代码地图；worktree；内置定时调度/队列；子代理“实验”标记与 2026-04 已发布的先后口径；官方本地模型支持。 |
| Aider | 当前 0.86.2 是否受 0.86.3.dev 两项 OSV 漏洞影响；官方 MCP 是否“永远不做”（当前无）；GitHub Releases 与 PyPI 版本不一致的原因；0.86.2 之后的实际兼容性。 |
| Cline | 加入 Replit 的交易是否已完成、后续开源治理形式；ClinePass/usage-billing 文档与 shutdown 页冲突（以 shutdown 页为准）；是否有 OS 沙箱；Windows Desktop 何时 GA。 |
| Roo Code | Roo Code Cloud/Router 停运后的外部替代；中文文档/界面的官方覆盖度；worktree/CLI 停运后的社区维护情况；项目归档后的安全更新。 |
| OpenHands | Agent Canvas 是否内置“只读 Plan Mode”（当前只确认 SDK 规划 Agent 示例）；Projects 何时 GA；桌面 App 的正式/公证状态；浏览器工具在 Agent Canvas 默认是否开启。 |
| Continue | 最终 2.0.0 的 CLI/JetBrains 具体发布日期；子代理是否进入最终 2.0 默认功能；Hub/在线服务的最终状态；README 声明只读但 GitHub API `archived=false`（以 README 的状态声明为准）。[N1][N10] |
| Amp | 最新版本号的发布日期（npm 包以时间戳命名，本报告按抓取时间/内嵌时间戳标注）；本地模型推理；内置 cron/队列；自托管 runner 是否可在无 Amp 账号下运行。 |
| Goose | 核心/CLI 是否提供内建 worktree（当前只见 GDK 示例应用）；“无 OS 沙箱”是否为永久设计（当前权限文档未列沙箱）；Windows/Linux 桌面 UI 自动化；PDF/Word/Excel 处理是否全平台一致。 |
| Letta | browser-use skill 当前稳定性；teleport 的正式文档与跨设备约束；本地 web search 是内置还是需 mod；Letta Server 0.16.8 与 Letta Code 0.34.x 的长期关系。 |

**额外口径**：

1. **Amp 版本**：`0.0.1797669077-g4c303e` 的版本串里含 Unix 时间戳（约 2026-12-19）；这是时间戳推断，不是官方 release note 日期。官方文档页最后修改时间 2026-12-17 仅用于说明资料新鲜度。
2. **“最新版本”**：Aider 采用 PyPI（实际可安装包），Cline 采用 GitHub Release，Roo/Continue 采用最终版本，Amp 采用 npm 包；不同项目的“版本”不可直接比较成熟度。
3. **“离线”**：本报告按“不依赖厂商云/账号”判定；Aider 的网页抓取、Amp 的 Orbs、Gemini CLI 的 Google 模型、Cline 的托管账号等均不算本地核心。B 类需模型但可用 BYO/本地端点，不保证模型本身在本地。
4. **OpenHands/Continue/Letta 的多版本**：OpenHands 主仓、Agent Server、automation、extensions 版本独立；Letta Code 与 Letta Server 版本独立；Continue 各 IDE/CLI 版本可能不同。正文已尽量注明所属产品线。

---

## Sources

> 以下 URL 均在 **2026-12-19** 访问。以官方文档/Release/仓库为主；A9、A10、A11 为第三方/漏洞库交叉核对，已在正文标注。

### Gemini CLI

- [G1] Gemini CLI v0.74.1 Release — https://github.com/google-gemini/gemini-cli/releases/tag/v0.74.1 （访问 2026-12-19）
- [G2] Gemini CLI Documentation（索引） — https://geminicli.com/docs.md （访问 2026-12-19）
- [G3] Gemini CLI Plan Mode — https://geminicli.com/docs/cli/plan-mode （访问 2026-12-19）
- [G4] Gemini CLI Policy Engine — https://geminicli.com/docs/reference/policy-engine （访问 2026-12-19）
- [G5] Gemini CLI Authentication Setup — https://geminicli.com/docs/get-started/authentication （访问 2026-12-19）
- [G6] Gemini CLI Subagents — https://geminicli.com/docs/core/subagents （访问 2026-12-19）
- [G7] Google Developers Blog: Subagents have arrived in Gemini CLI — https://developers.googleblog.com/subagents-have-arrived-in-gemini-cli/ （访问 2026-12-19）

### Aider

- [A1] PyPI: aider-chat 0.86.2 — https://pypi.org/project/aider-chat/0.86.2/ （访问 2026-12-19）
- [A2] Aider v0.86.0 GitHub Release — https://github.com/Aider-AI/aider/releases/tag/v0.86.0 （访问 2026-12-19）
- [A3] Aider 最后提交（2026-05-22） — https://github.com/Aider-AI/aider/commit/5dc9490bb35f9729ef2c95d00a19ccd30c26339c （访问 2026-12-19）
- [A4] Aider GitHub README — https://github.com/Aider-AI/aider （访问 2026-12-19）
- [A5] Aider: Repository map — https://aider.chat/docs/repomap.html （访问 2026-12-19）
- [A6] Aider: Linting and testing — https://aider.chat/docs/usage/lint-test.html （访问 2026-12-19）
- [A7] Aider: Git integration — https://aider.chat/docs/git.html （访问 2026-12-19）
- [A8] Aider: Chat modes — https://aider.chat/docs/usage/modes.html （访问 2026-12-19）
- [A9] Aider MCP server（第三方 2026-10 核查） — https://www.oodle.ai/guides/mcp/aider （访问 2026-12-19）
- [A10] OSV: GHSA-7w7m-v5vp-w699 — https://osv.dev/vulnerability/GHSA-7w7m-v5vp-w699 （访问 2026-12-19）
- [A11] OSV: GHSA-hchg-qm84-cj9p — https://osv.dev/vulnerability/GHSA-hchg-qm84-cj9p （访问 2026-12-19）

### Cline

- [C1] Cline v4.1.30 GitHub Release — https://github.com/cline/cline/releases/tag/v4.1.30 （访问 2026-12-19）
- [C2] Cline Desktop v0.0.52 GitHub Release — https://github.com/cline/cline/releases/tag/desktop-v0.0.52 （访问 2026-12-19）
- [C3] Cline is joining Replit — https://docs.cline.bot/joining-replit （访问 2026-12-19）
- [C4] Cline Overview — https://docs.cline.bot/cline-overview （访问 2026-12-19）
- [C5] Cline docs skill（配置/规则/skills/hooks/plugins/subagents） — https://docs.cline.bot/skill.md （访问 2026-12-19）
- [C6] Cline Desktop — https://docs.cline.bot/usage/cline-desktop （访问 2026-12-19）
- [C7] Cline Task management — https://docs.cline.bot/core-workflows/task-management （访问 2026-12-19）
- [C8] Cline Kanban Core Workflow — https://docs.cline.bot/kanban/core-workflow （访问 2026-12-19）
- [C9] Cline SDK Multi-Agent Teams — https://docs.cline.bot/sdk/guides/multi-agent-teams （访问 2026-12-19）
- [C10] Cline Subagents — https://docs.cline.bot/features/subagents （访问 2026-12-19）
- [C11] Cline Memory Bank — https://docs.cline.bot/best-practices/memory-bank （访问 2026-12-19）
- [C12] Cline Local models — https://docs.cline.bot/running-models-locally/overview （访问 2026-12-19）
- [C13] ClinePass（旧文档，仍可访问） — https://docs.cline.bot/getting-started/clinepass （访问 2026-12-19）
- [C14] Cline PR #9208: native use_subagents — https://github.com/cline/cline/pull/9208 （访问 2026-12-19）
- [C15] Cline SDK 发布说明（2026-05） — https://cline.bot/blog/introducing-cline-sdk-the-upgraded-agent-runtime （访问 2026-12-19）
- [C16] Cline Checkpoints — https://docs.cline.bot/core-workflows/checkpoints （访问 2026-12-19）
- [C17] Cline Kanban Overview（research preview） — https://docs.cline.bot/usage/kanban （访问 2026-12-19）

### Roo Code

- [R1] Roo Code v3.54.0 GitHub Release — https://github.com/RooCodeInc/Roo-Code/releases/tag/v3.54.0 （访问 2026-12-19）
- [R2] Sunsetting Roo Code（官方文档） — https://raw.githubusercontent.com/RooCodeInc/Roo-Code-Docs/main/docs/sunset.md （访问 2026-12-19）
- [R3] Roo Code 3.48.0 Release Notes — https://docs.roocode.com/update-notes/v3.48.0 （访问 2026-12-19）
- [R4] Roo Code Worktrees — https://docs.roocode.com/features/worktrees （访问 2026-12-19）
- [R5] Roo Code Codebase Indexing — https://docs.roocode.com/features/codebase-indexing （访问 2026-12-19）
- [R6] Roo Code Boomerang Tasks — https://roocodeinc.github.io/Roo-Code/features/boomerang-tasks/ （访问 2026-12-19）
- [R7] Roo Code 3.39 Release Notes（CLI/TUI） — https://roocodeinc.github.io/Roo-Code/update-notes/v3.39 （访问 2026-12-19）
- [R8] Roo Code 3.36.0 Release Notes（上下文压缩/恢复） — https://docs.roocode.com/update-notes/v3.36.0 （访问 2026-12-19）
- [R9] Roo Code Using Modes — https://docs.roocode.com/basic-usage/using-modes （访问 2026-12-19）
- [R10] Roo Code GitHub Releases（版本总览） — https://github.com/RooCodeInc/Roo-Code/releases （访问 2026-12-19）
- [R11] Roo Code CHANGELOG（main） — https://github.com/roocodeinc/roo-code/blob/main/CHANGELOG.md （访问 2026-12-19）
- [R12] Roo Code 3.7.7 Release Notes（checkpoints 默认开启） — https://docs.roocode.com/update-notes/v3.7.7 （访问 2026-12-19）

### OpenHands

- [O1] OpenHands v1.57.0 GitHub Release — https://github.com/OpenHands/OpenHands/releases/tag/v1.57.0 （访问 2026-12-19）
- [O2] Agent Canvas Overview — https://docs.openhands.dev/openhands/usage/agent-canvas/overview （访问 2026-12-19）
- [O3] Agent Canvas Conversations — https://docs.openhands.dev/openhands/usage/agent-canvas/conversations （访问 2026-12-19）
- [O4] Agent Canvas Projects — https://docs.openhands.dev/openhands/usage/agent-canvas/projects （访问 2026-12-19）
- [O5] OpenHands Automations Overview — https://docs.openhands.dev/openhands/usage/automations/overview （访问 2026-12-19）
- [O6] OpenHands Security & Action Confirmation — https://docs.openhands.dev/sdk/guides/security （访问 2026-12-19）
- [O7] OpenHands Context Condenser — https://docs.openhands.dev/sdk/guides/context-condenser （访问 2026-12-19）
- [O8] OpenHands Creating Custom Agent（规划 Agent 示例） — https://docs.openhands.dev/sdk/guides/agent-custom （访问 2026-12-19）
- [O9] OpenHands Browser Use — https://docs.openhands.dev/sdk/guides/agent-browser-use （访问 2026-12-19）
- [O10] OpenHands Browser in Docker Sandbox — https://docs.openhands.dev/sdk/guides/agent-server/docker-sandbox （访问 2026-12-19）
- [O11] OpenHands Custom Agent No Browser（task_tracker） — https://docs.openhands.dev/cookbook/custom-agent-no-browser （访问 2026-12-19）

### Continue

- [N1] Continue GitHub 仓库/README — https://github.com/continuedev/continue （访问 2026-12-19）
- [N2] Continue v2.0.0-vscode GitHub Release — https://github.com/continuedev/continue/releases/tag/v2.0.0-vscode （访问 2026-12-19）
- [N3] Continue: How Agent Mode Works — https://docs.continue.dev/ide-extensions/agent/how-it-works （访问 2026-12-19）
- [N4] Continue CLI: Headless Mode — https://docs.continue.dev/cli/headless-mode （访问 2026-12-19）
- [N5] Continue CLI: Quickstart — https://docs.continue.dev/cli/quickstart （访问 2026-12-19）
- [N6] Continue config.yaml Reference — https://docs.continue.dev/reference （访问 2026-12-19）
- [N7] Continue: Configuring Models, Rules, and Tools — https://docs.continue.dev/guides/configuring-models-rules-tools （访问 2026-12-19）
- [N8] Continue: Context Providers — https://docs.continue.dev/customize/deep-dives/custom-providers （访问 2026-12-19）
- [N9] Continue PR #9128: subagents — https://github.com/continuedev/continue/pull/9128 （访问 2026-12-19）
- [N10] GitHub API: continuedev/continue 仓库元数据 — https://api.github.com/repos/continuedev/continue （访问 2026-12-19）
- [N11] Continue: @Codebase (Deprecated) — https://docs.continue.dev/reference/deprecated-codebase （访问 2026-12-19）

### Amp

- [M1] Amp Docs: Introduction — https://ampcode.com/docs （访问 2026-12-19）
- [M2] Amp Docs: Tools — https://ampcode.com/docs/tools （访问 2026-12-19）
- [M3] Amp Docs: Models & Subagents — https://ampcode.com/docs/models-and-subagents （访问 2026-12-19）
- [M4] Amp Docs: Orbs — https://ampcode.com/docs/orbs （访问 2026-12-19）
- [M5] Amp Docs: Puck — https://ampcode.com/docs/puck （访问 2026-12-19）
- [M6] Amp Docs: Plugins — https://ampcode.com/docs/customize/plugins （访问 2026-12-19）
- [M7] Amp Docs: MCP — https://ampcode.com/docs/customize/mcp （访问 2026-12-19）
- [M8] Amp Docs: AGENTS.md — https://ampcode.com/docs/customize/agents-md （访问 2026-12-19）
- [M9] Amp: Free Agent（2026-09-12） — https://ampcode.com/news/free-agent （访问 2026-12-19）
- [M10] Sourcegraph Blog: Why Sourcegraph and Amp Are Becoming Independent Companies（2025-12-02） — https://sourcegraph.com/blog/why-sourcegraph-and-amp-are-becoming-independent-companies （访问 2026-12-19）
- [M11] npm: @sourcegraph/amp latest（已更名 @ampcode/cli） — https://registry.npmjs.org/@sourcegraph/amp/latest （访问 2026-12-19）
- [M12] Amp Guide: Context Management — https://ampcode.com/guides/context-management （访问 2026-12-19）
- [M13] Amp Docs: Spawning Orbs — https://ampcode.com/docs/cli/spawning-orbs （访问 2026-12-19）
- [M14] Amp Docs: Allowed Models（Enterprise） — https://ampcode.com/docs/enterprise/allowed-models （访问 2026-12-19）

### Goose

- [GS1] Goose v1.64.0 GitHub Release — https://github.com/aaif-goose/goose/releases/tag/v1.64.0 （访问 2026-12-19）
- [GS2] goose has a new home — the Agentic AI Foundation（2026-04-07） — https://github.com/aaif-goose/goose/blob/main/documentation/blog/2026-04-07-goose-moves-to-aaif/index.md （访问 2026-12-19）
- [GS3] Goose Docs: Subagents — https://goose-docs.ai/docs/guides/context-engineering/subagents/ （访问 2026-12-19）
- [GS4] Goose Docs: Permission Modes — https://goose-docs.ai/docs/guides/managing-tools/goose-permissions/ （访问 2026-12-19）
- [GS5] Goose Docs: CLI Commands — https://goose-docs.ai/docs/guides/goose-cli-commands/ （访问 2026-12-19）
- [GS6] Goose Docs: Computer Controller Extension — https://goose-docs.ai/docs/mcp/computer-controller-mcp/ （访问 2026-12-19）
- [GS7] Goose Docs: Using Extensions — https://goose-docs.ai/docs/getting-started/using-extensions （访问 2026-12-19）
- [GS8] Goose Blog: Beyond the Terminal: goose Controls Your Desktop with Peekaboo（2026-04-29） — https://goose-docs.ai/blog/2026/04/29/computer-controller-peekaboo/ （访问 2026-12-19）
- [GS9] Goose Blog: What's in my .goosehints file（memory） — https://goose-docs.ai/blog/2025/06/05/whats-in-my-goosehints-file/ （访问 2026-12-19）
- [GS10] Goose Docs: Top Goose（worktree 示例） — https://goose-docs.ai/docs/gdk/demos/top-goose/ （访问 2026-12-19）
- [GS11] Goose v1.58.0 Release（context window report/viewer） — https://github.com/aaif-goose/goose/releases/tag/v1.58.0 （访问 2026-12-19）

### Letta

- [L1] Letta Code v0.34.108 GitHub Release — https://github.com/letta-ai/letta-code/releases/tag/v0.34.108 （访问 2026-12-19）
- [L2] Letta Server 0.16.8 GitHub Release — https://github.com/letta-ai/letta/releases/tag/0.16.8 （访问 2026-12-19）
- [L3] Letta Documentation — https://docs.letta.com/ （访问 2026-12-19）
- [L4] Letta Self-hosting — https://docs.letta.com/self-hosting/index.md （访问 2026-12-19）
- [L5] Letta Quickstart — https://docs.letta.com/quickstart/index.md （访问 2026-12-19）
- [L6] Letta Models — https://docs.letta.com/configuration/models/index.md （访问 2026-12-19）
- [L7] Letta CLI reference — https://docs.letta.com/platform/cli/reference/index.md （访问 2026-12-19）
- [L8] Letta Code Changelog — https://docs.letta.com/reference/changelog/index.md （访问 2026-12-19）
- [L9] Letta Blog: Introducing Context Repositories（2026-02-12） — https://www.letta.com/blog/context-repositories （访问 2026-12-19）
- [L10] Letta: Archival memory — https://docs.letta.com/v1-sdk/memory/archival-memory/ （访问 2026-12-19）
- [L11] Letta FAQ — https://docs.letta.com/reference/faq/index.md （访问 2026-12-19）

