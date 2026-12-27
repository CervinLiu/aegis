# IDE 与云 Agent 竞品功能调研

> 调研对象：Cursor、Windsurf（Cascade）、Kiro（AWS）、Trae（字节）、Devin（Cognition）、Replit Agent  
> 调研日期：2026-12-19（所有网页访问日期均为当日）  
> 背景：为 Work Harness（本地 Windows AI 工作智能体，个人项目，强调离线本地能力）做竞品功能调研。Work Harness 的硬约束：不做插件加载器/插件市场、本地优先、BYO-Key、Windows 桌面。  
> 方法：优先官方文档、CHANGELOG、Release Notes、官方博客；对无法由官方资料确认的内容标“未证实”，不把第三方推测当官方结论。共完成 30+ 次检索/抓取，含 20+ 次成功正文抓取。  

**离线分类约定**：A = 纯本地（无外部服务）；B = 需要模型，但可走本地模型或用户自带端点，无厂商云依赖；C = 依赖厂商云、账号或在线服务（本调研只登记、不纳入借鉴）。同一功能如本地层和模型层可拆开，表中会说明。

---

## 0. 结论速览

### 0.1 2026 年这组产品发生了什么

1. **竞争焦点从“IDE 里的补全”变成“Agent 控制台”**：Cursor 3 的 Agents Window、Devin Desktop 的 Agent Command Center、TRAE 的 Agent Window、Kiro Crew、Devin Bots、Replit Agent 4，都在管理“多个本地/云 Agent 的长任务”。
2. **品牌与产品线大合并**：Cursor 在 2026-08 被 SpaceX 收购，2026-11 底桌面端更名 **Grok Build**；Windsurf 于 2026-06-02 更名 **Devin Desktop**，本地 Agent 由 Cascade 迁移到 **Devin Local**；TRAE 的 TraeCode 与 TraeWork 合并为“全新的 TRAE”。
3. **“本地”和“云”分化清晰**：真正提供本地执行层的是 Cursor 桌面端、Devin Local、TRAE 桌面端、Kiro Crew 和 Kiro IDE/CLI；Devin Cloud 与 Replit Agent 则是纯云产品。但“本地执行”不等于“离线可用”，模型与账号仍大多依赖厂商云。
4. **最可迁移到 Work Harness 的不是“云 Agent”，而是本地 Harness 的七个积木**：可编辑计划、规格/任务契约、能力级权限、OS 沙箱、可维护记忆、隔离 worktree、浏览器反馈回路；Kiro Crew 还给出“本地常驻 Gateway + 定时/心跳 + 检查点”的完整形态。
5. **没有一家把“完全离线”作为主打**：Cursor 和 TRAE 有 BYO-Key/自定义端点；Kiro Crew 可通过 OpenCode/Pi/goose 接本地/托管模型；Windsurf 和 Devin 只有联邦版 air-gapped 模型端点，普通 SaaS 未证实；Devin Cloud 和 Replit 全部为 C 类。

### 0.2 六个产品一览（截至 2026-12-19）

| 产品（当前名称） | 出品方 | 形态 | 当前/最近版本与日期 | 本地/离线定位 |
|---|---|---|---|---|
| Cursor（现 Grok Build） | Cursor / 2026-08 并入 SpaceX | Agent 优先 IDE/桌面 + 云 Agent + CLI/TUI + Web/移动 + 协作入口 | Grok Build Desktop 3.34（2026-12-10/11）；CLI/TUI 2.0.13（2026-12-13）；Cursor 3 发布于 2026-04，Projects Beta 2026-09-10 | 本地编辑+BYO-Key 部分可用；云 Agent 为主力，不能离线全功能 |
| Windsurf（现 Devin Desktop） | Cognition | VS Code 系 IDE + Agent Command Center + 本地/云 Agent + CLI/Bots | Devin Desktop v3.17.21（2026-12-15） | 本地开发与沙箱可用；普通个人版未列出通用 BYOK 端点，联邦版可 air-gapped |
| Kiro | AWS / Amazon | 规格驱动 IDE + CLI + Web + 移动 + VS Code 扩展 + Kiro Crew | Kiro IDE 1.7.54、CLI 3.13.0（截至 2026-12-19 的官方 changelog 最新条目）；Kiro Crew 0.16.0（2026-12-10） | IDE/CLI 依赖 Kiro 云模型；Kiro Crew 本体开源可本地运行，可接外部本地/托管模型 |
| Trae | 字节跳动 | AI IDE（VS Code 系）+ SOLO + Agent Window + Web + 移动 | TRAE v3.6.13（2026-10-31，IDE 更新日志最新）；移动端联动/企业版更新到 2026-12-07/09 | 桌面端+自备 API Key 可作为 B 类路径；云任务/SOLO Web 仍为 C 类 |
| Devin | Cognition | 云端自主 SWE + API + CLI + Desktop 家族 + Bots/Outposts | Devin 2.2（2026-02-23）；Bots（2026-11-16）；Outcomes/Budgets（2026-12-13）；官方未见后续版本号 | 纯云为主；普通 SaaS 无本地/离线；联邦 air-gapped 可接 OpenAI-compatible 端点，但非通用功能 |
| Replit Agent | Replit | 纯云端 IDE + Agent 4 + Design Canvas + 移动端 | Agent 4（2026-03-13）；更新日志最新到 2026-12-11，12-04 为审计日志更新 | 无 A/B 核心；全部 C 类 |

> 口径说明：Cursor 的桌面端与 CLI 版本号不同；Grok Build 2.0.13 是 CLI/TUI 线，桌面为 3.34 线。Kiro 的 IDE/CLI/Crew 是三条并行的发布线，版本不同步是正常现象。

---

## 1. Cursor（2026-11 起桌面端更名 Grok Build）

### 1.1 出品方/形态与版本

- **出品方**：Cursor（Anysphere）；2026-08-14 官方宣布已被 SpaceX 收购。2026-11-29/30 官方宣布 Cursor 桌面应用并入 **Grok Build** 品牌，原 Cursor 桌面端成为 Grok Build 桌面应用；官方强调 IDE、已有 Agent 会话、第三方模型保持不变。
- **形态**：桌面 IDE（VS Code 分支，可切回经典 IDE）+ 新的 Agents Window（多仓库、多环境）+ Cloud Agents + CLI/TUI + Web + iOS/移动端，另可通过 Slack、Teams、GitHub、Linear、Jira 启动或协作。
- **最近版本**：Grok Build Desktop **3.34**（2026-12-10/11，官方 release notes）；上一版 3.33（2026-12-09，增加多语言、聊天内容搜索、跨窗口同步）。CLI/TUI 为 **2.0.13**（2026-12-13）。产品节点：Cursor 3（2026-04）、Projects Beta（2026-09-10）、SpaceX 收购（2026-08）、更名 Grok Build（2026-11 底）。
- **范围**：独立的通用代理 Grok Bot 不在本节范围；本节只覆盖 Cursor/Grok Build 桌面端与其 Agent 体系。

来源：官方更名说明 [Cursor is now Grok Build](https://grok.com/news/cursor-is-now-grok-build)、[Cursor 3](https://cursor.com/blog/cursor-3)、[Grok release notes](https://grok.com/product/changelog)、[Projects](https://cursor.com/blog/projects)。

### 1.2 功能矩阵

| 维度 | 核心功能 |
|---|---|
| 上下文与记忆 | **Rules**：项目规则 `.cursor/rules/*.mdc`、User Rules、Team Rules、`AGENTS.md`，可作为 Agent 的持久系统指令。**Memories**：按项目存储、可在设置管理；历史官方说明为后台生成并加入用户审批；支持代码库语义索引、会话内容搜索。**Projects**：Project 维护一组共享上下文文件，在云端与本地 Agent 之间同步，随研究结论、产物、代码库理解、用户偏好持续增长。 |
| 计划与任务 | **Plan Mode**：`Shift+Tab` 切换；Agent 先澄清问题、调研代码库，生成可审阅、可编辑的计划，批准后才开始改代码；计划默认存用户目录，`Save to workspace` 后进入 `.cursor/plans/`，可作为团队文档和后续上下文。**Projects 协调器**：不写代码，只做规划、拆解、委派和跟踪，保持可响应。 |
| 会话生命周期 | 统一侧栏汇聚本地、云端及从移动端、Web、桌面、Slack、GitHub、Linear 启动的 Agent；云/本地会话可互相移交，把会话移到云端后可在离线时继续工作。支持会话内容搜索、跨窗口聊天同步、语音对话。 |
| 执行安全/权限/沙箱 | 运行模式包括 allowlist、Auto-review、Run Everything；Auto-review 对白名单调用直接执行，可在沙箱中的 shell 在沙箱执行，其余交给分类器子代理决定“允许/换方法/请用户批准”。云端 Agent 在 Cursor 云的隔离 VM 中运行，具备 secrets、网络访问模式、企业级控制；企业默认关闭第三方插件导入。Self-Hosted Machines 只把工具执行放到自有机器，Agent loop、推理、规划仍在 Cursor 云。 |
| 工具与扩展 | **MCP**（含 MCP Apps、结构化输出）、**Skills**、**Subagents**、**Hooks**（工具前后、`subagentStart`、提示与思考、回合完成等）、斜杠命令 `/worktree`、`/best-of-n`；**插件市场**提供 MCP、Skills、Subagents 的一键安装与团队私有市场；**Agent SDK** 用 `instructions.md`、`tools/`、`skills/`、`mcp-connections/`、`channels/` 定义 Agent，并支持本地/云端部署与 eval；CLI/headless 可用。 |
| 代码工作流 | VS Code 分支 IDE，文件/LSP/终端/扩展可用；Plan → 审阅 diff → stage/commit/管理 PR；本地、worktree、云、远程 SSH 多环境；多根工作区；`/worktree` 与 `/best-of-n`；Bugbot 代码审查；内置浏览器测试；云 Agent 有克隆仓库、依赖、secrets、启动命令的完整环境；Projects 可做跨数百 PR 的迁移；Self-Hosted Machines 可把工具执行放到自有基础设施。**代码地图**以语义索引、会话搜索、Projects 共享上下文为主，未证实存在独立的可视化 Codemap。 |
| 多代理与并行 | Cursor 3 的 Agents Window 将本地、worktree、云、远程 SSH 的 Agent 并行放入同一侧栏；Projects 协调器可向“数千个子 Agent”委派，并支持子 Agent 再派生子 Agent（有嵌套上限）；`/best-of-n` 用多个模型并行、比较结果；云 Agent 支持多人同时引导。 |
| 自动化 | **Automations**：由 schedule、Slack、Linear、GitHub、PagerDuty、webhook 触发，启动云沙箱运行，使用配置好的 MCP 与模型，并带跨运行记忆工具；**Projects 订阅**：监听 Slack、按计划运行、跟踪 PR 并在 PR 打开/合并时修 CI；**Agent SDK**：GitHub/GitLab/Bitbucket 的 PR/评论/CI、Slack、任意 webhook、cron 唤醒。 |
| 办公文档与交付物 | 无原生 Word/Excel/PPT 编辑器证据；输出以代码、Markdown、交互式 Canvas、Web 应用为主。官方 changelog 称云 Agent 可构建带 Postgres、SSO 的应用并生成可分享链接；内部用例包括幻灯片/视频/交互演示。 |
| 电脑/浏览器操作 | 内置浏览器可打开本地网站、浏览、测试页面；Design Mode 可在浏览器中标注并选中 UI 元素，把精确反馈交给 Agent；云 Agent 会返回成果演示与截图。未见完整的 OS 桌面键鼠操作能力。 |
| 体验与本地化 | Windows/macOS/Linux 桌面；Web、iOS/移动端；Slack/Teams、GitHub、Linear、Jira；语音；官方中文站点/文档可见，桌面 3.33 新增多语言（葡、瑞典等）；WSL 在新 Agents Window 的支持未证实，社区有缺失反馈。 |

来源：任务计划与规则 [Plan Mode](https://cursor.com/docs/agent/plan-mode)、[Rules](https://cursor.com/docs/rules)、[Hooks](https://cursor.com/docs/hooks)、[Automations](https://cursor.com/changelog/03-05-26)、[Self-Hosted Machines](https://cursor.com/blog/self-hosted-machines)；功能总览 [Cursor Changelog](https://cursor.com/changelog)。

### 1.3 关键特色（5 条）

1. **Agent 控制台而非“编辑器加侧栏”**：Agents Window 原生多仓库、多环境，把本地/worktree/云/SSH 会话和从各入口发起的 Agent 聚在一起。
2. **Projects 的长时程工作模型**：协调器“只委派不执行”，维护共享上下文文件、订阅 Slack/PR/CI，在多月工作中保持连续上下文。
3. **Plan-first 与可归档的计划**：Plan Mode 先澄清再规划，计划可编辑、可存工作区，适合让 Work Harness 这类本地 Agent 在长任务前减少返工。
4. **扩展面最全**：MCP Apps、Skills、Subagents、Hooks、插件市场、Agent SDK、CLI 全都有；适合做能力上限参考，但插件市场不符合 Work Harness 硬约束。
5. **自动化与多人协作**：Automations 将事件/定时触发、云沙箱、记忆工具结合；Cloud Agents 支持团队按人身份、署名与计费引导。

### 1.4 已知痛点/坑（4 条，含调研判断）

1. **品牌、所有权、模型供应变动频繁**：2026-08 并入 SpaceX、2026-11 底改名 Grok Build；OpenAI 对 Cursor 的模型访问是“临时延长到 2026-11-12 之后”的状态，供应商依赖风险高。
2. **最强功能都在 Cursor 云侧**：Cloud Agents、Projects、Automations、多人协作、应用部署都需要云；Self-Hosted Machines 也只是“执行本地化”，Agent loop/推理/规划仍在云，不能据此判断可离线。
3. **BYO-Key 的边界有限**：官方 OpenAI 帮助文档只承诺“用自己的 OpenAI API Key 继续使用本地 Chat 与 Agent”，并给出 Bedrock/Azure 等 AI gateway 方；Cursor 托管模型、云功能仍需 Cursor 账号与计费，完整离线运行未证实。
4. **复杂度与落地成本高**：环境配置、插件市场、Hooks、Projects、Subagents、多入口协作叠加；云 Agent 效果高度依赖环境设置，官方文档把环境配置列为“最重要的一步”。

### 1.5 离线能力清单

| 能力 | 分类 | 说明 |
|---|---|---|
| 本地编辑、LSP、终端、搜索、diff、git/worktree | A | IDE 本地能力，不调用模型即可使用；PR/远端托管操作仍要网络。 |
| Rules、AGENTS.md、`.cursor/plans/`、本地 Hooks 配置、Skills/Subagents 定义文件 | A | 文件与策略层可本地保存和审阅；执行 AI 逻辑时仍需模型。 |
| 本地 MCP stdio 服务器与本地工具 | A | MCP 服务器若只连接本机资源，可无厂商云；外部服务是否可用取决于该 MCP 服务器。 |
| 本地 Chat/Agent 使用用户自己的 OpenAI API Key / AI gateway | B | 官方 OpenAI 帮助中心明确支持本地 Chat 与 Agent；模型可由用户付费。账号、更新、遥测、云功能是否仍须在线未证实，不能宣称“完全离线”。 |
| Cursor/Grok 托管模型、Composer 等编码模型 | C | 依赖 Cursor 云与账号/计费。 |
| Cloud Agents、Projects、Automations、多人协作、插件市场、Bugbot、应用托管、语音、移动/Web Agent | C | 不纳入 Work Harness 借鉴。 |

### 1.6 未证实/注意

- 仅用 BYO-Key 是否可以完全断网运行本地 Chat/Agent：未证实。
- 新 Agents Window 对 WSL 的支持：官方能力页未列出，社区反馈称尚未支持，未证实（Windows 平台需特别注意）。
- 原生 Office 文档生成、独立可视化代码地图：未证实。
- “Grok Bot” 是独立通用 Agent，不属于 Cursor/Grok Build 桌面端本身，未混入本表。

---

## 2. Windsurf（Cascade）→ Devin Desktop（Devin Local）

### 2.1 出品方/形态与版本

- **出品方**：Cognition。2026-06-02 起官方将 Windsurf 更名为 **Devin Desktop**；官方 FAQ 称“同一个 IDE、同一个编辑器、功能不变”，经典 Windsurf 的编辑器、扩展、键位、工作流、LSP 仍可用；**Agent Command Center** 成为默认主视图。
- **当前本地 Agent**：**Devin Local** 是 Devin Desktop 的主本地 Agent，与 Devin CLI 共享同一 Agent harness；旧的 **Cascade** 为 legacy，管理员可以关闭。Devin Local 继承 Windsurf 设置，但官方 FAQ 明确：Devin Local 以 rules 和 skills 取代了 Cascade 的 memories 和 workflows。
- **形态**：VS Code 系 IDE + Agent Command Center（本地/云 Agent 看板）+ Devin Local/Cloud + Devin CLI + Devin Review + Bots；支持 ACP，可接入其他 ACP Agent；JetBrains 旧插件进入维护模式，官方推荐走 ACP。
- **最近版本**：**v3.17.21**（2026-12-15，官方稳定版 changelog）。最近跨版本节点：v3.17.19（12-14，Desktop 加入 Bots/Outcomes）、v3.16.11（12-02，浏览器站点管控、附加目录审批）、v3.15.14（11-25，内置 Browser tab）、v3.13.4（11-17，Local 会话后台化）。

参考：[Devin Desktop FAQ](https://docs.devin.ai/desktop/devin-desktop-faq)、[Changelog](https://docs.devin.ai/desktop/changelog)。

### 2.2 功能矩阵

| 维度 | 核心功能 |
|---|---|
| 上下文与记忆 | **Devin Local**：`AGENTS.md`/`AGENTS.local.md`、`.devin/rules/*.md`（always_on/glob/model_decision/manual 触发）、`~/.devin/rules`、`.devin/skills`；渐进式披露 Skill。旧 `.windsurfrules`、`.windsurf/rules` 自动兼容，并可导入 `.cursor/rules`。Cascade 时代的 Memories 与 Workflows 不作为 Devin Local 的新扩展原语，官方明确由 rules/skills 取代；经典 IDE 体验中的工作流仍保留。**Spaces** 用于把会话、PR、文件、上下文分组共享。另有 Codemaps 代码地图。 |
| 计划与任务 | **五模式**：Code、Smart、Ask、Plan、Bypass Permissions。Plan 模式只读探索并写出计划供批准；计划文件在 `.devin/plans`。Bots 通过目标、里程碑与 Outcomes 把长任务组织成持续推进的工作。 |
| 会话生命周期 | Devin Local 会话在后台进程运行：可关闭/重开桌面端或 CLI 而不中断，也可同时在多个客户端打开同一会话；支持子会话（child session）、标签页、归档、会话分享（需组织允许且使用 Devin 账号）。Bots 有独立 thread，与普通 Sessions 列表分开。 |
| 执行安全/权限/沙箱 | **OS 级沙箱**：文件系统隔离（可写路径来自权限范围，`Read(...)` deny 规则对沙箱命令隐藏路径）；网络域名 allow/deny 过滤。**权限**：allow/ask/deny，覆盖文件读、文件写、命令执行、HTTP fetch、应用内浏览器标签（`BrowserTab(*)`）与 MCP 工具；可按项目/用户/组织配置；支持会话级授权与 MCP 逐工具审批。企业可强制沙箱、权限与网络规则。旧 Cascade 可由管理员禁用。Workspace 进入 **Restricted Mode** 时，Devin Local 与所有 ACP Agent 不可用，Hooks 不加载。 |
| 工具与扩展 | MCP（stdio、Streamable HTTP、SSE、OAuth；支持 2026-07-28 协议）、Skills、Plugins（打包 skills/rules/hooks/MCP/subagents 的安装包，可从 git/local 安装）、Hooks（`PreToolUse`/`PostToolUse` 等，可拦截 shell 命令）、Subagents（Preview 开关，支持自定义 markdown 定义）、ACP、斜杠命令 `/plan`、`/ask`、`/code`、`/smart`、`/fast`、`/goal`、`/bypass`，及 VS Code 扩展。 |
| 代码工作流 | VS Code 系编辑器（changelog 显示已合并到 VS Code 1.141.x 线）；git/worktree；本地会话可在远程 SSH/WSL 主机上直接开 worktree；Quick Review 子 Agent 审阅变更；remote SSH、WSL、Dev Containers；Codemaps 代码地图；终端/diff/回退；内置浏览器预览；企业审批与站点管控。PR/Devin Cloud 能力见 Devin 体系。 |
| 多代理与并行 | Agent Command Center 统一管理本地和云端 Agent，按看板查看；Subagents 前台/后台；Desktop 侧 Bots 以持续目标形式出现（其并行 worker 细节未逐项证实）；Spaces 聚合上下文；ACP 可运行任意兼容 Agent；Devin Cloud 会话可在 Desktop 管理。 |
| 自动化 | Desktop 侧：Bots/Outcomes（2026-12 起进入 Desktop，含预算；持久目标）。Cloud 侧：Devin Automations 支持 schedule、Slack、GitHub、Linear、webhook 等触发；旧 Scheduled Sessions 作为 legacy，新工作用 Automations。 |
| 办公文档与交付物 | 无原生 Word/Excel/PPT 编辑器；可编辑 Markdown/代码；Files tab 可预览 PDF、CSV/TSV（表格）、多类媒体；Bots 有 Dashboard/Outcome 进展，不是 Office 套件。 |
| 电脑/浏览器操作 | **内置 Browser tab**（3.15+，企业 3.16+）：打开网页、本地 dev server、Devin Cloud 暴露的端口；持久 cookies/站点数据；支持元素/区域选择并发送到聊天；可读取 Console/DevTools；Agent 可列出标签、导航、读无障碍树、截图、点击、滚动、输入、按键、执行 JS、应答对话框、关闭自己开的标签。企业可限制 Browser/Preview 站点，默认只允许 Devin Previews 与 localhost。未提供完整 OS 桌面操作。 |
| 体验与本地化 | Windows/macOS/Linux（含 ARM64）；远程 SSH、WSL、Dev Containers；ACP；VS Code 扩展生态；官方文档/FAQ 有简体中文，应用 UI 的完整本地化未证实；JetBrains 旧插件维护模式。 |

参考：[Devin Local](https://docs.devin.ai/desktop/devin-local/overview)、[Customizations](https://docs.devin.ai/desktop/devin-local/customizations)、[Permissions](https://docs.devin.ai/desktop/devin-local/permissions)、[Modes](https://docs.devin.ai/desktop/devin-local/modes)、[Browser](https://docs.devin.ai/desktop/browser)。

### 2.3 关键特色（5 条）

1. **Agent Command Center**：把本地与云端 Agent、Bots、Review 放到看板式主视图，是“管理一批 Agent”而不是“一次对话”的产品形态。
2. **Devin Local 是成熟本地 Harness**：五模式、子 Agent、worktree、OS 级沙箱、细粒度权限、restricted mode、MCP/Skills/Hooks/Plugins，配置格式可与 Devin CLI 共用。
3. **内置浏览器是闭环关键**：不只是预览，元素/区域选择、Console、Agent 看图与操作，构成“前端任务 → 浏览器反馈 → 修改”的完整回路。
4. **Bots/Outcomes 把“任务”升级为“目标 + 预算”**：和传统的聊天式 Agent 不同，强调持续目标、预算与审批。
5. **ACP + 旧生态兼容**：既能跑 Devin Local，也能接其他 ACP Agent；又可保留 VS Code 扩展、工作流和 LSP。

### 2.4 已知痛点/坑（4 条，含调研判断）

1. **更名 + 本地 Agent 替换带来的迁移成本**：Cascade 的 Memories/Workflows 与新 Devin Local 的 rules/skills 不是同一套；旧配置可被读，但“用哪套扩展原语”容易混乱。旧 Cascade 仍存在，企业可禁用。
2. **本地 Agent 文件来自服务器，Restricted Mode 下不可用**：Devin Local 是“随客户端从服务器拉取的捆绑 Agent”；本地 Harness 不是完全自带、离线自足的产品；受限工作区中 Agent 与 Hooks 全部停用。
3. **官方文档未列出普通个人版通用 BYOK 端点**：当前官方主推 Devin 模型与 ChatGPT 计划共享；“Use your ChatGPT Plan”只对符合条件的 ChatGPT Go/Plus/Pro/Business 生效，不能等同于本地 BYO-Key 端点。旧 Cascade 在 2025 年曾支持自带 Anthropic Key，当前是否仍可用未证实。
4. **产品矩阵和计费口径复杂**：Devin Cloud、Devin Desktop、Devin CLI、Devin Review、Bots、Outcomes 共存；legacy Windsurf 套餐与 Devin ACU 体系并存，理解成本高。

### 2.5 离线能力清单

| 能力 | 分类 | 说明 |
|---|---|---|
| 本地编辑、git/worktree、终端、Codemaps、本地浏览器预览 | A | 本地开发层不调用模型即可用；PR/远端服务除外。 |
| Rules/AGENTS.md、Skills、本地 Plugins、Hooks、本地 MCP stdio、权限配置 | A | 文件/策略层本地可用；执行 Agent 时仍需模型。 |
| 本地 Devin Local 会话、其后台运行与多客户端连接 | A（本地执行）；模型调用为 C | 会话执行与文件修改可在本地；但模型调用依赖 Cognition/第三方账号，且 Agent 二进制从服务器获取，因此 AI 会话本身不是 B 类。 |
| 联邦版 Air-Gapped Devin + OpenAI-compatible models.json | B（仅联邦部署） | 官方文档说明 CLI、`devin models validate` 和 Desktop 的 Models 设置都读同一 models.json；不是普通个人 SaaS 的通用能力，获取资格未证实。 |
| 历史版本 Cascade 自带 Anthropic Key | B（历史，当前未证实） | 2025-05 官方 changelog 有 BYOK Anthropic；2026 年当前 Devin Local 文档未列出通用 BYOK。 |
| Devin 托管模型、Devin Cloud、Bots/Outcomes、Devin Local 的模型调用、共享会话、浏览器访问远程服务、企业云功能 | C | 不纳入 Work Harness 借鉴；Cloud 需 Cognition 账号与额度。 |

### 2.6 未证实/注意

- 当前版本下 Cascade Memories/Workflows 是否仍对所有用户可用、哪些能力被 Devin Local 取代：官方 FAQ 已给出方向，但逐项兼容未证实。
- 普通个人版的通用 BYOK 端点、Arena Mode 在稳定版是否仍保留：未证实（Arena 仅见 Next 频道历史条目，未纳入本表）。
- 应用 UI 是否支持中文：仅确认官方文档/FAQ 有中文；UI 语言未逐项验证。

---

## 3. Kiro（AWS）

### 3.1 出品方/形态与版本

- **出品方**：Amazon Web Services（AWS）。
- **形态**：规格驱动（spec-driven）Agentic IDE（Code OSS 系）+ CLI + Web + iOS/Android 移动端 + VS Code 扩展 + **Kiro Crew**（开源个人 AI Agent，运行在本地或远程硬件，提供桌面应用、Web 控制台、CLI 及多种消息通道）。
- **最近版本**（截至 2026-12-19 官方页面）：Kiro IDE **1.7.54**、Kiro CLI **3.13.0**、Kiro Crew **0.16.0**（GitHub 官方 changelog 标注 2026-12-10）。IDE/CLI 单条更新的具体发布日期官方页面未显示，仅能确认是抓取日的 changelog 最新条目；**发布日期未证实**。
- **形态细节**：Kiro CLI 3.0+ 使用与 IDE、Web 统一的 V3 Agent harness；`.kiro` 配置可在 IDE、VS Code 扩展、CLI、Web 之间共享。Kiro Crew 首次启动会安装 `kiro-cli` 并引导登录。

参考：[Kiro Changelog](https://kiro.dev/changelog/)、[Kiro CLI 3.13.0](https://kiro.dev/changelog/cli/3-13/)、[Kiro Crew](https://kiro.dev/docs/crew/)、[Kiro 安装说明](https://kiro.dev/docs/getting-started/installation/)。

### 3.2 功能矩阵

| 维度 | 核心功能 |
|---|---|
| 上下文与记忆 | **Steering**：项目规则/上下文文件，按 always、条件、自动、手动等触发。**Specs**：`requirements.md`、`design.md`、`tasks.md`（Bugfix 用 `bugfix.md`），把需求、设计、任务作为结构化上下文。**Memory**：2026-10 在 IDE/CLI 上线，可查看/搜索/删除/导出；按使用频率排序，达到上限时替换最少使用的记忆；支持从 Claude Code/Codex 导入；同步为 opt-in，经 Kiro 账号跨 IDE、CLI、Web、iOS/Android、Crew 同步。Kiro Crew 有自己的记忆，并可选择使用 Kiro Memory（Preview）。 |
| 计划与任务 | **Specs**：Feature/Bugfix/Quick Spec；Requirements-First 或 Design-First；用户故事+验收标准、架构/时序图、离散任务。任务支持依赖图与“波次”：同一 wave 的无依赖任务并发执行。IDE 还支持正确性属性测试（property-based testing）。Kiro Crew Bots 维护 Goals、Milestones、每日/周/月 goal check-ins。 |
| 会话生命周期 | IDE/CLI/Web/移动端的会话与 Cloud Sessions；CLI 支持 `/sessions`、恢复、`kiro-cli kmux` 多会话标签/分屏、会话互相读取与发消息；Kiro Crew 的 Task Runner 分解 spec、执行、测试、失败重试、检查点；Bots 有独立 thread，可独立于常规 Sessions 列表持久存在。 |
| 执行安全/权限/沙箱 | **能力级权限**：`fs_read`、`fs_write`、`shell`、`web_fetch`、`web_search`、`mcp`、`subagent`、`skill`、`power`、`context`、`diagnostics`、`sandbox_network`；效果为 deny/ask/allow/evaluate，deny 最高优先，支持 glob、exclude、shell 子命令拆分解析、不可解析命令阻断并要求改写。**硬编码 Kiro 范围**：写自身配置、`.kiroignore`、权限文件等永久拒绝；写 `.git/**`、`.vscode/**`、agents/hooks/workflows 目录必须询问。**Workspace Trust**：未信任仓库不加载本地 agents/steering/MCP/skills，并且每次 shell 询问；headless 可 `--workspace-trust=untrusted`。**本地命令沙箱**（macOS/Windows 持续收紧）+ 域名过滤。**Approve for me** 用 trust classifier 自动判定常规操作；Web 在隔离云沙箱中执行。Bots 权限模式 Normal/Reads/Trust，新 Bot 默认 Trust；官方明确 bot 的 memory 隔离和 worktree 不是安全边界。 |
| 工具与扩展 | **MCP**（注册表治理、OAuth、MCP App 视图、MCP 提供的 Skills）、**Skills**、**Powers**、**Hooks**（UserPromptSubmit 可在进入模型前阻断、Pre/PostToolUse、SubagentStop、SessionTitle 等）、**Subagents**（可并行）、自定义 Agents、斜杠命令（`/compact`、`/sandbox`、`/memories`、`/sessions`、`/theme`）、ACP、VS Code 扩展、headless/CI。 |
| 代码工作流 | Spec 任务执行、并行 wave、属性测试、代码库索引、Git、远程 SSH、Dev Container、Markdown Review（按段落评论并一次性发回 Kiro）、测试/修复循环。Kiro Crew Bots 在 Git 仓库中拥有独立 working tree 与 branch（0.12+），从默认分支或当前 HEAD 创建，复用并清理。Kiro IDE 的 worktree 支持未证实。 |
| 多代理与并行 | IDE/CLI 的 Subagents 可并行（CLI 3.10.3 起同一回复中的连续 subagent 并发）；Kiro Crew 的 Bot 是“conductor”，worker sessions 并行执行同一 Bot 的任务，共享 Bot 的 memory/workspace；多个 Bot 之间不共享 memory，彼此独立；团队可共享一个 Crew（共享 memory、skills、schedules）；Web/云会话可并行。 |
| 自动化 | Kiro Crew：自然语言创建 schedule、可定时/周期执行；Bot Heartbeat 每 30 分钟到 4 小时主动醒来推进目标；每日/周/月 goal check-ins；Crew Task Runner 可在无人值守下跑多步任务并重试/检查点。CLI headless 可接 CI；Kiro Crew Gateway 保持运行即可在聊天关闭时执行。 |
| 办公文档与交付物 | 无原生 Word/Excel/PPT 编辑器证据；Spec/Design/Tasks 为 Markdown，支持 Markdown Review、文档附件；Kiro Crew/Bots 有 Dashboard 与目标进展；不是 Office 套件。 |
| 电脑/浏览器操作 | 与 Kiro 协作的 Agent 可在 Chromium 浏览器中浏览网页；Kiro Crew 0.16 说明“Agent 的浏览器默认可以访问私有网络”，可在 Settings → Security → Browser 关闭（loopback 与云元数据仍阻断）；可做网页浏览与数据提取。未见完整 OS 桌面键鼠控制（未证实）。 |
| 体验与本地化 | IDE 支持 macOS/Intel、Windows 10/11 x64/ARM64、Linux；CLI 支持 macOS、Windows 11 PowerShell、Linux；VS Code 扩展；Web；iOS/Android；桌面/远程 Gateway；`.kiro` 配置跨端共享。官方站点/文档多语言（如日/法），中文 UI 未证实。Kiro IDE 1.7.54 退役 Tab Autocomplete，专注 Agent 交互。 |

参考：[Specs](https://kiro.dev/docs/specs/)、[Permissions](https://kiro.dev/docs/permissions/)、[Memory](https://kiro.dev/blog/memory/)、[Bots](https://kiro.dev/docs/crew/bots/how-bots-work/)、[Crew 本地/托管模型](https://github.com/kirodotdev/KiroCrew/blob/e9178c0de9e6e9ba30ac75d2bbf1c4f34788bb59/docs/guides/local-and-hosted-models.md)、[Crew CHANGELOG](https://github.com/kirodotdev/kirocrew/blob/fd795c5da926eb3d524ae840353e6faf12630c7e/CHANGELOG.md)。

### 3.3 关键特色（6 条）

1. **规格驱动开发落地最深**：需求、设计、任务三文件 + 依赖图波次并行 + 属性测试，形成“计划即工作单元”的结构化流程。
2. **Kiro Crew 是本组最像“本地常驻 Agent 平台”的形态**：开源、本地/远程 Gateway、内置本地嵌入语义记忆、定时/心跳/检查点、Bot 与并行 worker、多消息通道。
3. **权限工程最精细**：能力级 YAML、deny-overrides、shell 子命令解析、workspace trust、**Kiro 硬编码不可覆盖的敏感路径**、Approve for me 信任分类器。
4. **记忆治理完整**：Kiro Memory 按使用频率排序并自动淘汰、支持导入/导出与从 Claude Code/Codex 迁移，同步为 opt-in。
5. **Bot 的工作隔离具体**：独立 Git working tree/branch、独立 memory、worker 共享 bot 上下文、可导出 `.kirobot` 模板但 memory/transcript/grants/MCP 不离开机器。
6. **多端配置统一**：`.kiro` 下 specs/steering/hooks/skills/permissions 跨 IDE/CLI/VS Code/Web 读取，降低“换端就重配置”的成本。

### 3.4 已知痛点/坑（4 条，含调研判断）

1. **规格流程对小事偏重**：requirements → design → tasks 的三段式在复杂项目上有效，但简单修复上可能增加等待与文档维护成本；Kiro 用 Quick Spec 缓解，但仍需判断何时使用。
2. **IDE/CLI 没有通用 BYOK**：模型由 Kiro/AWS 提供，按套餐、区域、额度与 credit multiplier 控制；Kiro Crew 接本地/托管模型要经 OpenCode/Pi/goose 等外部 harness，非 IDE/CLI 默认路径。
3. **多端快速迭代导致能力差异**：Specs 在 IDE/CLI/Web/Mobile 的支持矩阵不同，CLI 3.13.0 刚调整 Approve for me 的阻断阈值；IDE 1.7.54 又退役 Tab Autocomplete，用户需要持续跟版本。
4. **记忆同步和默认信任的边界**：跨端 memory 需账号 opt-in；Kiro Crew 新 Bot 默认 Trust、浏览器默认可访问私有网络、Bot 的 memory/worktree 不是安全边界——这些都要求组织策略兜底。

### 3.5 离线能力清单

| 能力 | 分类 | 说明 |
|---|---|---|
| `.kiro` 的 specs、steering、hooks、skills、permissions YAML、工作区文件、Git、本地 MCP、本地命令沙箱 | A | 本地文件与策略层可离线；Agent 推理仍需模型。 |
| Kiro Crew Gateway 本地运行、本地嵌入、schedules、Task Runner 检查点、memory、subagent worker | A（组件） | 官方称 Crew 开源、运行在自有/远程硬件，semantic memory 默认本地嵌入（首次下载模型）；模型调用另计 B/C。 |
| Kiro Crew 通过 OpenCode/Pi/goose 接 LM Studio、Ollama、OpenRouter 等本地/托管模型 | B | 官方 GitHub 指南明确 Crew 自己不保存这些 provider 的 key，由 OpenCode/Pi/goose 配置并暴露模型列表；`memory.embedding_provider` 可选用 Ollama。非默认路径，需额外组件。 |
| Kiro IDE/CLI 的 Kiro 托管模型、账号、额度与记忆同步 | C | 依赖 AWS/Kiro 账号与云。 |
| Kiro Web/Cloud Sessions、移动端云会话、Shared Crew、Kiro-hosted 模型、团队协作 | C | 不纳入 Work Harness 借鉴。 |

### 3.6 未证实/注意

- Kiro IDE 1.7.54 / CLI 3.13.0 的具体发布日期：官方 changelog 页面未显示单条日期，未证实（访问日 2026-12-19 为最新条目）。
- Kiro IDE/CLI 的 BYO-Key/自定义端点：未在官方文档找到支持，未证实；不要把 Kiro Crew 的外部 harness 路径混同为 IDE/CLI 的通用能力。
- 完整 OS 桌面操作、IDE 内 git worktree、中文界面：未证实。
- Kiro Crew 首次启动要求安装 kiro-cli 并登录，这是否影响“完全离线”运行未证实。

---

## 4. Trae（字节跳动）

### 4.1 出品方/形态与版本

- **出品方**：字节跳动。
- **形态**：VS Code 系 AI IDE + **SOLO** 独立 Agent 产品（SOLO Desktop 可打开本地文件夹；SOLO Web 在云端执行）+ **Agent Window**（以 Agent 为中心的全局工作台，跨项目调度，支持云端任务与定时任务，汇聚代码、文档、PPT、图片、视频等产物）+ 移动端/Web + 企业版。2026 年官方文档宣布 TraeCode 与 TraeWork 合并为“全新的 TRAE”，Agent 模式与 IDE 模式互补。
- **最近版本**：**TRAE v3.6.13**（2026-10-31，官方 IDE changelog 最后一条版本更新；此后企业版/移动端另有 2026-12-07、12-09 更新）。产品节点：新 SOLO Beta 2026-03-31（邀请码，分地区）；Agent Window、云端/定时任务、多项目工作区、桌面悬浮球在 v3.6.0（2026-10-08）；移动端联动、Max 模式在 v3.5.84–92；TraeCode/TraeWork 合并见官方文档顶部提示。
- **范围要点**：TRAE 同时存在国际版、中国版与企业版，更新日志与模型清单不完全一致；本节按官方英文 IDE changelog 与中国区文档交叉整理，不逐项保证版本对齐。

参考：[TRAE Changelog](https://docs.trae.ai/ide/changelog)、[Introducing The New SOLO](https://www.trae.ai/blog/new_solo_beta_0331)、[TRAE 企业版更新日志](https://docs.volcengine.com/docs/trae-cn/release-notes)。

### 4.2 功能矩阵

| 维度 | 核心功能 |
|---|---|
| 上下文与记忆 | Rules：`.trae/rules` 支持嵌套 3 层、子目录规则、4 种生效方式（始终、指定文件、智能、手动）；Memories：全局/项目记忆，可让 AI 主动创建/更新/删除，用户可管理；Skills：`SKILL.md`，可从 `.agents/skills` 加载，支持 UI 创建与逐技能开关；Commands：`.trae/commands` 最多 3 层；代码库索引、Context Compaction、忽略文件、`#` 引用文件/文件夹/文档/规则/历史对话、隐私模式。 |
| 计划与任务 | Agent/SOLO 模式；SOLO 有 Plan 模式；任务拆分与任务列表（完成状态汇总折叠）；Subagents（`.trae/agents`，Beta 开关）；自定义 Agents；任务 handoff；Agent Window 里跨项目调度，云端任务与定时任务；Goal 上下文（v3.6.7 修复 paused/blocked Goal 检索，具体语义未证实）。 |
| 会话生命周期 | 对话历史、侧边聊天、消息回滚、排队消息/排队切换模型、父/子会话、任务卡与完成通知、后台命令任务坞、任务交接（handoff）、云端任务、移动端与桌面端同步查看。可切换 Agent Window 与 IDE Window 并自动同步数据。 |
| 执行安全/权限/沙箱 | 沙箱（v3.5.38 修复 Windows 终端沙箱问题；文档有“Sandbox”页，具体隔离机制未展开）；权限审批；命令执行模式支持手动、denylist、allowlist、自动运行，并自动检测高风险命令；自定义 Agent 工具权限；Hooks 可配置 `on_failure` 为阻断或跳过；企业策略；隐私模式；自动执行 Delete Tool 已逐步弃用，删除文件可进回收站。 |
| 工具与扩展 | MCP（OAuth 全流程、资源、交互式 MCP 插件 UI、安装链接、日志）、Skills、自定义 Agents、Subagents、Commands、Hooks、Rules、Memories、浏览器控制（Browser Use）、插件市场（2026-09-20 上线）、VS Code 扩展、CUE 代码补全、语音讨论。工具可按 Agent 配置开关，插件页可逐技能开关。 |
| 代码工作流 | IDE 文件/终端/diff；worktree；多路径项目（multi-root）；Remote SSH；WSL；源代码管理与 Git commit message 规则；Agent 代码审查；测试与终端执行；浏览器预览/DevTools；代码库索引；上下文压缩；Agent Window 远程 SSH 任务；文档产物 PDF 导出。 |
| 多代理与并行 | SOLO 模式主 Agent 可调用自定义 Agents/Subagents；SOLO 多任务并行、任务列表、代码变更预览；Agent Window 跨项目同时调度本地/SSH/云端 Agent；父/子会话；企业版智能体编排能力见企业文档（未逐项核验）。 |
| 自动化 | Agent Window 支持云端任务和**定时任务**；后台命令任务坞管理长运行命令；任务完成/中断通知；桌面悬浮球随时发起任务与查看进度；移动端下发任务到桌面端；Hooks 在生命周期自动执行；企业版支持云端任务权限与用量查询。 |
| 办公文档与交付物 | SOLO **MTC（More Than Coding）模式**：创建文档、分析数据集、生成报告、制作演示、竞品调研；支持 `.docx`、`.csv`、`.pptx` 等文件理解与产出；预览/评论/修改交付物。Agent Window 汇聚代码、文档、PPT、图片、视频，HTML artifact 可分享，支持 PDF 导出。 |
| 电脑/浏览器操作 | AI 操作浏览器：Browser Use、浏览器预览画中画、元素选择、截图、Console/DevTools、移动端视口/设备工具栏；Figma 设计稿转代码；可使用本地/远端浏览器；未见完整 OS 桌面控制能力（未证实）。 |
| 体验与本地化 | Windows/macOS/Linux；桌面端、Web、移动端；中文/英文/日文界面（日文 UI 于 v1.2.0 增加）；Agent Window/IDE 双模式；桌面悬浮球；插件市场；企业版管控；多模型选择（内置模型、自定义模型、Max/Auto 模式）。 |

参考：同一组官方来源（TRAE Changelog 包含 Agent Window、Hooks、Rules、Skills、移动端联动、插件市场、MCP、模型等条目；SOLO 博客包含 MTC 与文件类型；企业版更新日志包含移动端联动）。

### 4.3 关键特色（6 条）

1. **Agent Window**：把“跨项目、本地/SSH/云端、定时任务、代码+文档+PPT+视频产物”放到一个 Agent 工作台，是 Agent 控制台路线的字节版本。
2. **SOLO MTC（More Than Coding）**：明确覆盖非纯开发人群，支持文档、数据分析、报告、演示、竞品调研，且同一工作区保存历史与上下文。
3. **BYO-Key 路径明确**：2025-03 起支持用自己 API Key 添加自定义模型；2026-04 支持自定义模型的自定义请求 URL。对 Work Harness 这类 BYO-Key 产品有直接参考。
4. **多任务/子代理/自定义 Agent 完整**：主/子代理、并行任务、自定义 Agent 可被调用，任务卡与代码变更预览齐全；Hooks、Rules、Memories、Skills、Commands 都文件化。
5. **浏览器反馈与 CUE**：AI 操作浏览器、画中画、截图与 Console；CUE 做编辑预测/多行修改；配合 Figma 转代码。
6. **办公交付物最全**：本组中少数把 PPT、文档、PDF、数据报告当一等公民的产品，且桌面端可处理本地文件。

### 4.4 已知痛点/坑（4 条，含调研判断）

1. **版本/地区/企业版碎片化**：国际版、中国版、企业版有不同更新日志、模型与隐私说明；2026 年又把 TraeCode/TraeWork 合并为“全新 TRAE”，老用户迁移与功能对齐是现实成本。
2. **云功能与新入口强依赖账号**：SOLO Web、Agent Window 云端/定时任务、移动端同步、云端环境需要账号；即便本地 IDE 用自备 Key，也无法据此推断整个产品可离线，完整离线未证实。
3. **功能和模式过多**：Agent/SOLO、Agent Window/IDE、Chat/Builder 历史合并、Plan/Goal、Max/Auto、多种命令执行模式，学习成本与配置复杂度高。
4. **插件市场与远端集成带来审查负担**：插件市场、MCP 安装链接、自定义 Agents、企业智能体编排都增加能力，也增加供应链/权限/兼容性检查成本；与 Work Harness 的“不做插件市场”约束冲突。

### 4.5 离线能力清单

| 能力 | 分类 | 说明 |
|---|---|---|
| 本地 IDE、代码/终端/diff、worktree/multi-root、Rules/Skills/Commands/Hooks、本地 MCP、本地浏览器、CUE、代码库索引 | A | 本地文件、策略与编辑层；模型生成另算。 |
| 自定义模型使用用户 API Key、自定义请求 URL | B | 官方 changelog 明确；可接用户模型端点。是否要求登录、能否完全断网未证实。 |
| 使用本地启动的模型端点（自定义请求 URL 指向 localhost） | B（需自备服务） | 可以通过自定义 URL 接本机服务，但官方未做“离线模式”承诺；需实测。 |
| 内置模型/额度、SOLO Web、云端任务/云端环境、移动端同步、插件市场在线服务、企业云端管控 | C | 不纳入 Work Harness 借鉴。 |

### 4.6 未证实/注意

- BYO-Key 路径能否在无 TRAE 账号/无网络下完整使用本地 Agent：未证实。
- Windows 沙箱的具体隔离技术、Goal 的完整语义、各版本/地区功能是否一致：未证实。
- SOLO MTC 的办公能力是否全部在本地完成：SOLO Desktop 可打开本地文件，但 SOLO Web 是云端；混合路径未逐项验证。

---

## 5. Devin（Cognition）

### 5.1 出品方/形态与版本

- **出品方**：Cognition。
- **形态**：云端自主软件工程师（Web、Slack、Linear、Jira、API）+ Devin CLI + Devin Desktop（原 Windsurf，另见第 2 节）+ Devin Review + **Devin Bots**（持久 Agent，带自身记忆与工具，可领导多个 Devin 并行）+ **Outposts**（把 Devin Cloud 会话的指令执行放到用户自己的机器/VM/集群，推理仍在 Cognition 云）。
- **最近版本**：**Devin 2.2**（2026-02-23，官方带版本号的更新；新增 Linux 桌面 computer use、自验证、自动修复）；**Devin Bots**（2026-11-16 官方博客）；**Outcomes & Budgets**（2026-12-13 官方博客）。官方未见后续“Devin 3.0”版本号；第三方所称 v3 未证实。Devin CLI/Devin Desktop 另有高频更新，详见第 2 节与官方 2026 release notes。
- **范围**：本节聚焦 Devin Cloud/Bots/Outposts/API；Devin Desktop 的本地 Agent（Devin Local）归入第 2 节，避免重复。

参考：[Devin 2.2](https://cognition.com/blog/introducing-devin-2-2)、[Devin Bots](https://devin.ai/blog/introducing-devin-bots)、[Outcomes](https://devin.ai/blog/outcomes-and-budgets)、[2026 release notes](https://docs.devin.ai/release-notes/2026)。

### 5.2 功能矩阵

| 维度 | 核心功能 |
|---|---|
| 上下文与记忆 | **Knowledge**：组织/代码库知识，可让 Devin 维护、去重、合并冲突条目；**Playbooks**：把成功会话转成可复用流程、规范与建议；**会话分析**：分析过往会话找原因和教训；**Bots**：持久 Agent 自带记忆与工具，跨会话保留上下文；**Managed Devins**：带 prompt、playbook、标签、ACU 限额的子会话。DeepWiki 代码知识产品未在本节来源中逐项核验（未证实）。 |
| 计划与任务 | Bots 可承接大项目或持续目标：investigate、拆分、委派多个 Devin、评估结果、决定下一步；Outcomes/Budgets 用可衡量目标 + 预算约束；大型任务可拆为并行 workflow；Playbooks 提供可复用步骤。 |
| 会话生命周期 | 云会话、事件时间线、发消息/终止/归档、按标签/Playbook/来源/用户/时间搜索；每会话可设 ACU 上限；Bots 拥有独立 conversation，并持续到目标；Outposts 队列按会话原子领取，每个会话有独立状态；Automations 触发新会话。 |
| 执行安全/权限/沙箱 | 在云端的隔离开发环境/桌面中执行，拥有终端、浏览器、编辑器；Devin 2.2 使用自有 Linux 桌面做桌面应用测试；CLI 的 `--sandbox` 提供 OS 级隔离、可写范围与可选网络过滤（官方标注网络过滤目前不稳定）；Outposts 只把执行放到用户基础设施，推理/Agent loop 仍在云；普通 SaaS 无“本地模式”证据。 |
| 工具与扩展 | Devin MCP（可被外部兼容 MCP 的 Agent 用来管理 sessions/playbooks/Knowledge/schedules）；MCP 客户端；Playbooks；Knowledge；API；Automations；Devin CLI Hooks；Slack/Linear/Jira/GitHub/GitLab/Bitbucket 等集成；Skills 可通过 Plugins 集中管理（2026-12 release notes 所述）。 |
| 代码工作流 | 完整开发环境：克隆仓库、依赖、测试、命令、浏览器；PR/代码审查/测试/自动修复；Devin 2.2 做端到端桌面应用测试并返回屏幕录制；会话分析；Managed Devins；Knowledge/Playbooks 支撑代码库理解。可视化 Codemap/独立工作树能力未证实。 |
| 多代理与并行 | **Managed Devins** 子会话；**Bots 领导多个 Devin 并行**；大型任务拆并行 workflow；API 可批量创建会话并一次等待多个并行会话完成；Outposts 并行队列。 |
| 自动化 | **Automations**：schedule、Slack、GitHub、Linear、webhook 触发，支持条件、速率限制；旧 Scheduled Sessions 保留但新工作应使用 Automations；Bots/Outcomes 自主推进长期目标；Outcomes 设预算。 |
| 办公文档与交付物 | 无原生 Word/Excel/PPT 编辑器；主要产出为代码、PR、测试、Knowledge/Playbooks、会话分析与屏幕录制。Office 文档生成能力未证实。 |
| 电脑/浏览器操作 | 2.2 起可用完整 Linux 桌面启动并测试桌面应用；一直可用浏览器测试 Web 应用；测试结果以屏幕录制回传；这是本组最完整的“电脑操作”能力之一。 |
| 体验与本地化 | Web、Slack、Linear、Jira、API、CLI、Desktop；文档站点多语言（含中文、日文等）；普通 SaaS 为纯云，界面语言本地化未逐项证实。 |

### 5.3 关键特色（6 条）

1. **自主 SWE 的完整闭环**：云端 VM 中的代码、终端、浏览器、Linux 桌面，从任务到 PR 到测试/修复。
2. **Computer use + 自验证 + 自动修复**：2.2 把“生成后自己测、自己改”产品化，桌面应用测试可回传屏幕录制。
3. **Knowledge/Playbooks 的组织学习**：把成功会话沉淀为流程，把代码库经验沉淀为知识，是“经验资产化”的典型。
4. **Bots + Outcomes/Budgets**：从“给任务”升级为“给目标 + 预算 + 评价标准”，并让一个 Bot 领导多个 Devin。
5. **Outposts 的私有基础设施模式**：命令执行和文件编辑落在自有机器/云，适合内网/自定义硬件；但推理仍在云，不属于离线。
6. **API/MCP 的可编程性**：Devin MCP 把会话、Playbook、Knowledge、schedule 管理开放给外部 Agent，自动化空间大。

### 5.4 已知痛点/坑（4 条，含调研判断）

1. **纯云锁定**：Devin Cloud 的核心 loop、规划、推理都在 Cognition 云；Outposts 只搬执行，不解决离线/厂商依赖；普通 SaaS 没有本地部署证据。
2. **成本与预算复杂度**：以 ACU 计费，会话/子会话/并行/Bots/Outcomes 都会消耗；Bots/Outcomes 的预算控制正是为了应对失控，但也说明成本管理是主要痛点。
3. **自主性与审查负担**：自动修复、自动测试、自动部署带来效率，也要求更强的人工审查、权限与安全策略；CLI 沙箱的网络过滤不稳定，企业需评估。
4. **产品线重叠与概念复杂**：Devin Cloud、Devin Desktop、Devin CLI、Devin Review、Bots、Outcomes、Outposts 并存，且 Devin Desktop 即原 Windsurf；新用户容易混淆。

### 5.5 离线能力清单

| 能力 | 分类 | 说明 |
|---|---|---|
| 普通个人版/团队版的本地离线能力 | 无 | 官方未提供通用本地/离线部署。CLI 可在本机运行命令，但 Agent 推理/规划仍需 Devin 云。 |
| 联邦版 Air-Gapped Devin，使用自行编写的 `models.json` 指向 OpenAI-compatible 端点 | B（仅联邦版） | 官方文档明确模型端点由用户配置、推理发送到所配端点；CLI、`devin models validate`、Desktop Models 设置共用。普通 SaaS 不可用，资格未证实；不应当作 Work Harness 的可依赖路径。 |
| Devin Cloud、Bots、Outcomes、Managed Devins、Outposts（推理仍在云）、Automations、云 AMI/VM、网页/桌面 computer use | C | 不纳入 Work Harness 借鉴。 |

### 5.6 未证实/注意

- “Devin 3.0”版本号：第三方有说法，官方渠道未证实；官方最后带版本号的发布为 2.2，之后以功能发布（Bots、Outcomes）推进。
- 普通 SaaS 的 BYOK/本地模型端点：未证实；仅联邦 air-gapped 文档给出用户端点。
- 原生 Office 文档、独立 Codemap、本地 Devin Cloud 部署：未证实。
- Bots 的 memory 如何在不同 Bot 间共享、Outcomes 预算的币种/额度细则：未逐项核验。

---

## 6. Replit Agent

### 6.1 出品方/形态与版本

- **出品方**：Replit, Inc.
- **形态**：云端 IDE + Agent；Agent 4 把定位从“应用生成”扩展为“应用、设计、幻灯片、动画、数据看板等 Artifact”；Design Canvas 为无限画布；支持移动 App（Agent、tasks、Preview、语音）。
- **最近版本**：**Agent 4** 于 2026-03-13 官方 changelog 发布；**Monitoring Agent** 2026-10-21 官方博客；**Overview + Agent Browser** 2026-11-27 更新；**latest changelog 索引到 2026-12-11**，2026-12-04 为审计日志更新。第三方所谓“Agent 5”未在官方渠道证实，按未证实处理。
- **形态判断**：Replit 是浏览器/云端工作区，未发现本地桌面端或本地 Agent 的证据；所有核心执行依赖 Replit 云。

参考：[Agent 4](https://docs.replit.com/updates/2026/03/13/changelog)、[Agent 3→4](https://replit.com/blog/whats-changed-agent3-to-agent4)、[Monitoring Agent](https://replit.com/blog/replit-monitoring-agent)、[2026-11-27](https://docs.replit.com/updates/2026/11/27/changelog)、[2026-12-11](https://docs.replit.com/updates/2026/12/11/changelog)。

### 6.2 功能矩阵

| 维度 | 核心功能 |
|---|---|
| 上下文与记忆 | **Memories**：用户记忆、项目记忆、自定义记忆；opt-in，默认私密、默认不共享给协作者；可在 Settings → Customization → Memory 查看/更新 Memory file；不保存敏感个人信息；用户明确指令与 Custom Instructions 优先。另有 Custom Instructions、Skills。 |
| 计划与任务 | Agent 4 支持 **Plan mode**；随后演进为 **plan-while-building**：可在主构建运行时另开 chat 规划，计划生成的任务在隔离副本中执行，各自通过共享看板推进；不触碰主项目直到明确批准。看板分 Drafts/Active/Ready/Done。 |
| 会话生命周期 | **Checkpoints**：Agent 在功能完成、关键里程碑、稳定状态、错误修复前自动创建；保存项目文件、依赖/配置、AI 对话上下文、Agent memory、数据库内容；支持 rollback 与 rollforward，rollback 可选是否恢复开发数据库；每个 checkpoint 生成 Git commit 并带描述/范围/费用。Agent 对话、历史与任务状态可继续。 |
| 执行安全/权限/沙箱 | 云端隔离的 Replit 工作区/开发环境；Agent 4 的并行任务运行在当前项目的独立副本中，完成/批准后才合并；协作时由 Agent 辅助合并；企业侧有审计日志（2026-12 起覆盖聊天/项目文件上传）；零信任、纵深防御。未发现公开的本地 OS 权限模型；权限与隔离由平台托管。 |
| 工具与扩展 | Connectors（BigQuery、Linear、Slack、Notion、Google 系、Stripe 等）、MCP、Skills（如 Growth Skills，需相应套餐）、Agent Browser；平台内置 Skills，未见本地插件加载器。 |
| 代码工作流 | 全栈 Web/移动应用生成；项目文件/终端/依赖/数据库/认证/部署；测试与预览；Design Canvas 把 mockup 转为应用；并行任务、Agent 辅助合并；Checkpoints/Git；Monitoring Agent 从日志/指标定位问题、验证修复并可按配置自动发布；Agent Browser 可浏览网站、提取数据。 |
| 多代理与并行 | Agent 4 可同时处理多个任务，每个任务在隔离副本中执行；同一项目多人各自开 chat thread、共享看板；多 Artifact 并行构建；Monitoring Agent 是独立的生产值班 Agent；Agent Browser 是 Agent 的浏览器工具。 |
| 自动化 | Agent 本身可生成完整的自动化应用：cron 定时任务、webhook 事件、API 轮询、跨 connector 读写；Monitoring Agent 在开启 alerting/autofix 后后台排查，开启 auto-publish 后可自动部署已验证修复。未发现“给 Agent 本身设任意 cron”的通用产品化入口，未证实。 |
| 办公文档与交付物 | 可构建 Web/移动应用、设计稿、**幻灯片、动画、数据看板**等 Artifact；Design Canvas 支持所有 Artifact 类型；无原生 Word/Excel/PPT 编辑器证据。 |
| 电脑/浏览器操作 | Agent Browser 可导航并操作网站、提取网页数据；App Preview 与 Design Canvas 可实时预览；无桌面操作系统操作能力。 |
| 体验与本地化 | 浏览器即用，无需本地安装；移动 App 可 Agent/tasks/Preview/语音；官方文档有英/法/葡/日/韩五种语言；产品 UI 中文支持未证实；团队/企业功能完善。 |

### 6.3 关键特色（6 条）

1. **Agent 4 的“创意交付”范围**：不只应用，还能做设计、幻灯片、动画、数据看板，并可在同一项目里多 Artifact 并行构建。
2. **Design Canvas**：无限画布、Artifact 预览与设计稿并排，直接操作（改色、改字、多视口），从 mockup 转实现；这是视觉交付上的差异化。
3. **Plan-while-building + 隔离任务 + 共享看板**：把规划和构建并行化，任务互不覆盖，冲突由 Agent 辅助解决。
4. **Checkpoints 全状态快照**：代码、依赖、环境、AI 对话上下文、Agent memory、数据库一起进快照，可回滚/前进；比单一 Git 更完整。
5. **Memories 的“可控”设计**：opt-in、可查看/编辑/关闭、默认私密、可选择是否共享；明确“Memory 不是可执行指令”。
6. **Monitoring Agent**：从“构建应用”延伸到“运行、监控、修复、按配置自动发布”的自主值班工程师。

### 6.4 已知痛点/坑（4 条，含调研判断）

1. **纯云端，离线不可用**：没有本地开发环境、本地模型或离线模式证据；对强调离线的 Work Harness 只能借鉴其设计，不能借鉴其运行时。
2. **额度/模式/自动发布带来成本与风险**：Agent 4 并行任务、Monitoring Agent 后台运行、Auto-fix/Auto-publish 都会消耗平台额度或直接影响生产；需要人工设置审批与停止条件。
3. **升级摩擦**：官方说明 Agent 4 的 Design Canvas、共享协作、并行任务等仅在新项目中可用，旧项目不能立即享受（多应用能力也暂不兼容旧项目）；设计稿 mockup 无后端，必须转成 App 才能发布。
4. **支持与责任边界**：Core 技术支持改为 AI 排查，人工工程师直达仅 Pro/Enterprise（2026-11-27）；生产数据库回滚需单独处理；安全责任由用户与平台共担。

### 6.5 离线能力清单

| 能力 | 分类 | 说明 |
|---|---|---|
| 本地运行的编辑器/运行时/Agent | 无 | 未发现本地模式；浏览器界面本身也需连接 Replit 云。 |
| BYO-Key/用户模型端点 | 无 | 未发现官方支持；模型由 Replit 托管和路由。 |
| Agent 4、Design Canvas、Memories、Checkpoints、Connectors/MCP、Agent Browser、Monitoring Agent、部署、移动 App | C | 全部依赖 Replit 账号与云服务；不纳入 Work Harness 借鉴。 |

### 6.6 未证实/注意

- “Agent 5”：第三方有说法，官方未证实；本节以 Agent 4 与 2026-12 更新为准。
- 本地部署、BYO-Key、原生 Office、产品 UI 中文：未证实。
- Checkpoints 是否对插件/外部连接状态完整恢复、Monitoring Agent 的自动发布在 Team 套餐的具体门槛：未逐项核验。
- 2026-12-11 更新条目的正文未完整抓取，仅确认更新日志索引存在；可能包含本节未覆盖的小改动。

---

## 7. 适合 Work Harness 借鉴的本地核心功能 Top 10

> 排序按“建议优先级”：先补执行安全与计划，再补记忆/验证，最后补并行与入口。价值/成本为调研判断，不是厂商承诺。只选 A/B 可落地机制，不把云功能包装成“本地能力”。

### 1. 能力级权限 + 工作区信任（可再叠加 OS 沙箱）

- **来源产品**：Kiro（capability permissions、Kiro scope、workspace trust）、Devin Local（allow/ask/deny、Restricted Mode）、Trae（命令模式与审批）、Cursor（Auto-review 分类器与云沙箱）。
- **说明**：把“读/写/执行/联网/MCP/子代理”拆成能力，采用 deny > ask > allow > evaluate；对 shell 做子命令解析，无法解析就拒绝并要求改写；对自身配置、`.git`、`.vscode`、hooks 目录设置不可被普通 allow 覆盖的固定询问；未信任仓库不加载本地 hooks/skills/MCP。
- **离线分类**：A（执行策略在本地）。
- **预期价值**：高。
- **实现成本**：高（尤其 Windows 的进程/文件/网络隔离）。
- **冲突点**：无“插件加载器”冲突，但必须做成内建能力，不能交给插件；Windows 上真正的 OS 沙箱成本高，建议先做“权限引擎 + 工作区信任”，再逐步接沙箱；与高权限运行模式分层，不要默认继承。

### 2. Plan Mode + 可编辑计划文件

- **来源产品**：Cursor（Plan Mode、`.cursor/plans/`）、Devin Local（Plan 模式）、Trae（SOLO Plan 模式）。
- **说明**：复杂任务先只读调研与澄清，产出 Markdown 计划；用户可编辑、批准后再执行；计划可保存到工作区作为文档与后续上下文。可与项目规则/记忆联动。
- **离线分类**：B（需模型生成；计划文件本身 A）。
- **预期价值**：高。
- **实现成本**：低。
- **冲突点**：无直接冲突；注意计划文件默认本地保存，不做云同步；不要为不同 UI 引入插件式“计划视图”。

### 3. 规格驱动的任务契约：requirements / design / tasks + 依赖图

- **来源产品**：Kiro（验收标准、Feature/Bugfix Specs、属性测试、任务依赖波次）、Devin（Playbooks 可视作轻量版）。
- **说明**：把大任务落成三份文件：需求与验收标准、架构/设计、可逐步执行的任务；任务带依赖关系，独立任务并发。与 Plan Mode 的区别是更正式、可追踪、可验证。
- **离线分类**：B。
- **预期价值**：高。
- **实现成本**：中。
- **冲突点**：纯 Markdown 文件即可，不需要插件；建议设为可选工作流，避免小任务被文档流程拖慢。

### 4. 验证-修复闭环：测试、属性测试、自审、失败回传、再试

- **来源产品**：Devin 2.2（自验证、自动修复、computer use）、Kiro（属性测试、任务执行）、Cursor（Cloud Agent 环境、Bugbot）、Trae（测试/代码审查）。
- **说明**：Agent 不仅要写，还要在受控环境跑测试/检查，失败时拿到结构化结果并自动修复；产出可审阅的验证记录。Kiro 的“正确性属性测试”适合把隐性规则变成可检查断言。
- **离线分类**：B（若测试需联网/装依赖则降为 C）。
- **预期价值**：高。
- **实现成本**：中。
- **冲突点**：测试依赖可能联网，必须提供离线/缓存模式；Windows 进程与超时控制要可靠；不要通过插件加载测试器，内置受控执行即可。

### 5. 本地记忆：可审阅、按使用频率淘汰、可导入/导出

- **来源产品**：Kiro（Memory、自动淘汰、从 Claude Code/Codex 导入、导出）、Replit（用户/项目/自定义记忆，opt-in、可编辑 Memory file）、Cursor（Memories 审批）。
- **说明**：对偏好、项目约定、教训做结构化存储；默认关闭/需启用；每条可查看、编辑、删除；按使用频率排序，上限时淘汰最少使用者；支持从其他 Agent 格式导入与导出；同步只能是显式 opt-in。
- **离线分类**：B（生成用模型；存储与检索可本地）。
- **预期价值**：高。
- **实现成本**：中。
- **冲突点**：Kiro 的账号同步是 C 类，不应照搬；Work Harness 用本地文件/SQLite，同步改为手动导出导入；不做供应商记忆托管。

### 6. “纠偏 → 教训/技能”的自学习闭环

- **来源产品**：Kiro Crew（纠正保存为 lesson，反复模式可变成可复用 skill）、Devin（Knowledge/Playbooks）、Kiro Memory（review 评论塑造下一次变更）。
- **说明**：用户纠正、失败复盘、成功路径可沉淀为本地 lesson/技能；必须显式审核、可编辑、可版本化、可回滚；避免自动把一次偶发教训升级为全局规则（Kiro 0.16 对“无人值守回合”也做了 lesson_origin_gate 限制，说明这一风险真实存在）。
- **离线分类**：B。
- **预期价值**：中（潜在高，但需要治理）。
- **实现成本**：高。
- **冲突点**：不能接插件市场；skills 应作为 Work Harness 原生文件，非市场分发；需要防记忆投毒/错误规范固化，建议默认“候选 → 用户确认 → 生效”。

### 7. worktree 隔离 + 并行 worker + 合并/清理

- **来源产品**：Cursor（`/worktree`、Agents Window、best-of-n）、Devin Local（worktree）、Trae（worktree、并行任务）、Kiro Crew Bots（每 Bot 独立 Git working tree/branch）。
- **说明**：每个并行任务在独立 worktree/branch 工作，互不覆盖；完成后再审阅、合并、清理；冲突可辅助解决。对本地 Windows 尤其重要，可防止“并行 Agent 互相踩文件”。
- **离线分类**：A。
- **预期价值**：高。
- **实现成本**：中。
- **冲突点**：依赖 Git 与 Windows 文件锁/路径；如已有 worktree/并行机制则复用，避免重复造轮子；worktree 不是安全边界，仍需权限与沙箱。

### 8. 项目级共享上下文文件夹

- **来源产品**：Cursor Projects（共享文件集跨本地/云 Agent 同步）、Windsurf Spaces（会话/PR/文件/上下文编组）、Devin Knowledge（项目/组织知识）。
- **说明**：每项目维护一组本地 Markdown/JSON：研究结论、计划、约束、测试方法、偏好；Agent 读取并在完成时增量写回；人类可编辑。与第 5 条“记忆”不同，这里更像“项目工作底稿”。
- **离线分类**：A（存储）；读取/整理需模型 B。
- **预期价值**：中。
- **实现成本**：中。
- **冲突点**：源产品依赖云端同步与账号，应改为本地文件夹+可选 Git；不要让共享上下文字段绕过权限/敏感文件过滤。

### 9. 本地浏览器 Agent：元素选择 + Console + 截图 + 自动化

- **来源产品**：Devin Desktop（Browser tab、元素/区域选择、Console、Agent 控制）、Cursor（Design Mode、浏览器测试）、Trae（Browser Use、画中画）、Replit（Agent Browser）。
- **说明**：Agent 能导航、截图、读取 DOM/无障碍树、点击/输入、收集 Console，并把元素/区域作为上下文发回；对前端与 Web 自动化任务成功率提升明显。
- **离线分类**：B（浏览器本地，但 Agent 需模型）。
- **预期价值**：高。
- **实现成本**：高。
- **冲突点**：浏览器是高风险执行面，需站点白名单/私网默认拒绝（Kiro Crew 的默认开放私网是反例）；不要做插件式浏览器扩展加载器；Windows 上需处理 Chromium 打包与更新。

### 10. 本地常驻 Gateway：定时/心跳 + 检查点 + 恢复

- **来源产品**：Kiro Crew（本地/远程 Gateway、schedule、Heartbeat、Task Runner 检查点）、Replit（全状态 checkpoint/rollback）、Devin（Automations 触发）。
- **说明**：一个本地常驻进程管理定时任务、心跳巡检、任务队列与检查点；任务失败可恢复/重试；结果落到通知或面板。先用“本地计划任务 + 进程内调度”起步，不引入云控制面。
- **离线分类**：A。
- **预期价值**：高。
- **实现成本**：高。
- **冲突点**：不要在用户未同意时注册 Windows 服务/自启；不做插件宿主；多通道（Slack/微信等）应是后续可选，默认只本地；检查点要注意磁盘占用与敏感数据。

### 7.1 不建议照搬（C 类）的清单

- **插件市场/插件加载器**：Cursor 应用市场、Trae 插件市场、Windsurf 的 Agent Plugins、Kiro 的扩展/Powers 分发——直接违反 Work Harness 硬约束。
- **云端 Agent/虚拟机/云 Projects**：Cursor Cloud Agents/Projects、Devin Cloud、Replit Agent 4、Kiro Web/Cloud Sessions——与“本地优先”冲突。
- **厂商账号同步记忆**：Kiro memory sync、Devin Cloud Setup、Replit Memories——改成本地存储与显式导入导出。
- **多人协作/IM 入口**：Cursor Slack/Teams 多人引导、Replit 实时协作、Kiro Crew 多渠道与 Shared Crew——可以后置为可选集成，不应成为本地核心依赖。
- **厂商计费/额度/模型订阅**：Cursor、Kiro、TRAE、Devin、Replit 的额度与模型路由体系——Work Harness 坚持 BYO-Key。
- **托管部署/生产监控/自动发布**：Cursor 应用部署、Replit Monitoring Agent、Devin 自动修复上线——网络、权限与责任边界都不适合本地优先产品直接照搬。

---

## 8. 跨产品观察（供后续路线图参考）

1. **“Plan/Spec 前置”已成为头部产品的共识**：Cursor、Kiro、TRAE、Devin Local、Replit 都设置了明确的计划或规格入口；区别只在“计划文件”还是“三份规格文件”。
2. **权限从“allow/deny 列表”升级为“能力模型 + 强制不变量 + 分类器”**：Kiro 最完整，Cursor Auto-review 与 Devin Local 也把审批变成“规则优先、模型兜底”。
3. **记忆的竞争点从“能记住”转向“可治理”**：Kiro 的频率排序/自动淘汰/导入导出、Replit 的 opt-in/可编辑/不共享默认、Cursor 的审批，都说明“可审阅、可删除、可控同步”是记忆产品化的必要条件。
4. **本地 Agent 的护城河是“隔离 + 反馈”而非模型本身**：worktree、沙箱、浏览器、测试回路决定长任务成功率；模型可以 BYO-Key，这些基础设施不能。
5. **Kiro Crew 是本组最值得逐项拆解的“本地优先”样本**，但它的多通道/共享团队与 Kiro 账号体系要剥离后再看；Work Harness 可先抄“单机 Gateway + 本地嵌入 + 定时/心跳 + 检查点”，再考虑多入口。
6. **Replit/Trae 的办公交付体验适合产品对照**：但两者把文档/PPT/设计画布作为云端产品体验，Work Harness 已有本地办公工具（Office/Univer 等）时，无需照搬云执行。

---

## Sources

> 以下均为调研过程中实际检索/抓取或官方搜索结果指向的页面；访问日期均为 **2026-12-19**。同一来源可能在正文中多次使用。

### Cursor / Grok Build

- [Cursor 3 发布：认识全新的 Cursor](https://cursor.com/blog/cursor-3)（访问日期：2026-12-19）
- [Introducing Projects](https://cursor.com/blog/projects)（访问日期：2026-12-19）
- [Cursor Changelog](https://cursor.com/changelog)（访问日期：2026-12-19）
- [Plan Mode | Cursor Docs](https://cursor.com/docs/agent/plan-mode)（访问日期：2026-12-19）
- [Rules | Cursor Docs](https://cursor.com/docs/rules)（访问日期：2026-12-19）
- [Hooks | Cursor Docs](https://cursor.com/docs/hooks)（访问日期：2026-12-19）
- [Automations · Cursor Changelog](https://cursor.com/changelog/03-05-26)（访问日期：2026-12-19）
- [Run Cloud Agents on Self-Hosted Machines](https://cursor.com/blog/self-hosted-machines)（访问日期：2026-12-19）
- [Cursor is now a part of SpaceX](https://cursor.com/blog/joining-spacex)（访问日期：2026-12-19）
- [Cursor is now Grok Build](https://grok.com/news/cursor-is-now-grok-build)（访问日期：2026-12-19）
- [Grok Release notes（Grok Build Desktop 3.34 / Grok Build 2.0.13）](https://grok.com/product/changelog)（访问日期：2026-12-19）
- [Using OpenAI models in Cursor（OpenAI Help Center）](https://help.openai.com/en/articles/20001506-using-openai-models-in-cursor)（访问日期：2026-12-19）

### Windsurf / Devin Desktop

- [Devin Desktop FAQ](https://docs.devin.ai/desktop/devin-desktop-faq)（访问日期：2026-12-19）
- [Devin Desktop Changelog](https://docs.devin.ai/desktop/changelog)（访问日期：2026-12-19）
- [Devin Local](https://docs.devin.ai/desktop/devin-local/overview)（访问日期：2026-12-19）
- [Devin Local Customizations](https://docs.devin.ai/desktop/devin-local/customizations)（访问日期：2026-12-19）
- [Devin Local Permissions](https://docs.devin.ai/desktop/devin-local/permissions)（访问日期：2026-12-19）
- [Devin Local Modes](https://docs.devin.ai/desktop/devin-local/modes)（访问日期：2026-12-19）
- [Devin Desktop In-App Browser](https://docs.devin.ai/desktop/browser)（访问日期：2026-12-19）
- [Windsurf is now Devin Desktop](https://devin.ai/blog/windsurf-is-now-devin-desktop)（访问日期：2026-12-19）
- [Use Your ChatGPT Plan in Devin](https://docs.devin.ai/admin/billing/chatgpt)（访问日期：2026-12-19）

### Kiro

- [Kiro Changelog](https://kiro.dev/changelog/)（访问日期：2026-12-19）
- [Kiro CLI 3.13.0 Changelog](https://kiro.dev/changelog/cli/3-13/)（访问日期：2026-12-19）
- [Kiro Specs](https://kiro.dev/docs/specs/)（访问日期：2026-12-19）
- [Kiro Permissions](https://kiro.dev/docs/permissions/)（访问日期：2026-12-19）
- [Your memories now carry across Kiro and into Kiro Crew](https://kiro.dev/blog/memory/)（访问日期：2026-12-19）
- [Kiro Crew Quick start](https://kiro.dev/docs/crew/)（访问日期：2026-12-19）
- [How bots work](https://kiro.dev/docs/crew/bots/how-bots-work/)（访问日期：2026-12-19）
- [Using local and hosted models through OpenCode, Pi, or goose（KiroCrew GitHub）](https://github.com/kirodotdev/KiroCrew/blob/e9178c0de9e6e9ba30ac75d2bbf1c4f34788bb59/docs/guides/local-and-hosted-models.md)（访问日期：2026-12-19）
- [KiroCrew CHANGELOG（0.16.0，2026-12-10）](https://github.com/kirodotdev/kirocrew/blob/fd795c5da926eb3d524ae840353e6faf12630c7e/CHANGELOG.md)（访问日期：2026-12-19）
- [Kiro Models](https://kiro.dev/docs/models/)（访问日期：2026-12-19）
- [Shared Kiro Crew](https://kiro.dev/blog/crew-for-teams/)（访问日期：2026-12-19）
- [Kiro Installation](https://kiro.dev/docs/getting-started/installation/)（访问日期：2026-12-19）

### TRAE

- [TRAE Changelog](https://docs.trae.ai/ide/changelog)（访问日期：2026-12-19）
- [Introducing The New SOLO TRAE](https://www.trae.ai/blog/new_solo_beta_0331)（访问日期：2026-12-19）
- [TRAE 企业版更新日志](https://docs.volcengine.com/docs/trae-cn/release-notes)（访问日期：2026-12-19）

### Devin

- [Introducing Devin 2.2](https://cognition.com/blog/introducing-devin-2-2)（访问日期：2026-12-19）
- [Introducing Devin Bots](https://devin.ai/blog/introducing-devin-bots)（访问日期：2026-12-19）
- [Outcomes and Budgets](https://devin.ai/blog/outcomes-and-budgets)（访问日期：2026-12-19）
- [Devin Advanced Capabilities](https://docs.devin.ai/work-with-devin/advanced-capabilities)（访问日期：2026-12-19）
- [Devin Outposts](https://docs.devin.ai/cloud/outposts/overview)（访问日期：2026-12-19）
- [Scheduled Sessions / Automations](https://docs.devin.ai/product-guides/scheduled-sessions)（访问日期：2026-12-19）
- [Devin CLI Sandbox](https://docs.devin.ai/cli/sandbox)（访问日期：2026-12-19）
- [Air-Gapped Devin Models File](https://docs.devin.ai/federal/air-gapped/models-file)（访问日期：2026-12-19）
- [Devin 2026 Release Notes](https://docs.devin.ai/release-notes/2026)（访问日期：2026-12-19）

### Replit Agent

- [Introducing Replit Agent 4（2026-03-13）](https://docs.replit.com/updates/2026/03/13/changelog)（访问日期：2026-12-19）
- [What’s changed from Replit Agent 3 to Agent 4](https://replit.com/blog/whats-changed-agent3-to-agent4)（访问日期：2026-12-19）
- [Replit Memories](https://docs.replit.com/chat/memories)（访问日期：2026-12-19）
- [Checkpoints and Rollbacks](https://docs.replit.com/core-concepts/agent/checkpoints-and-rollbacks)（访问日期：2026-12-19）
- [Replit Monitoring Agent](https://replit.com/blog/replit-monitoring-agent)（访问日期：2026-12-19）
- [Replit 更新：2026-11-27（Agent Browser / Overview）](https://docs.replit.com/updates/2026/11/27/changelog)（访问日期：2026-12-19）
- [Replit 更新：2026-12-04](https://docs.replit.com/updates/2026/12/04/changelog)（访问日期：2026-12-19）
- [Replit 更新：2026-12-11](https://docs.replit.com/updates/2026/12/11/changelog)（访问日期：2026-12-19）
- [Replit Integrations](https://docs.replit.com/features/integrations/overview)（访问日期：2026-12-19）
- [Replit Automation examples](https://docs.replit.com/features/agent/automation-examples)（访问日期：2026-12-19）
- [Replit Mobile App update（2026-07-24）](https://docs.replit.com/updates/2026/07/24/changelog)（访问日期：2026-12-19）
- [Replit Agent 4](https://replit.com/agent4)（访问日期：2026-12-19）
- [Defense in Depth: How Replit Secures Every Layer](https://replit.com/blog/defense-in-depth-how-replit-secures-every-layer-of-the-vibe-coding-stack)（访问日期：2026-12-19）

---

**文档结束**
