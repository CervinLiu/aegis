# 竞品调研 02：通用 Agent 与网关

> 覆盖：**Manus 2.0（含 Cue、Automations、Cascade）**、**腾讯 WorkBuddy**、**xAI Grok Bot**、**OpenClaw**。
> 调研日期：2026-12-19。方法：公开网络检索 + 官方文档/更新日志/Release Notes 抓取；未登录产品、未做账号实测。
> 说明：本组中 Manus、WorkBuddy、Grok Bot 大量能力依赖厂商账号与云端执行，**“能拿到本地文件”不等于“离线可用”**。离线分类按功能链路判定，而非按文件位置判定。
> 来源编号：M=Manus，W=WorkBuddy，G=Grok Bot，O=OpenClaw；对应文末 Sources。日期写“官方页面日期/更新日期”；抓取日期均为 2026-12-19。

## 0. 离线分类与阅读口径

| 分类 | 定义 |
|---|---|
| **A** | 纯本地、无外部服务即可运行（模型可不参与，或仅作为可选项） |
| **B** | 需要模型推理，但无厂商云依赖：可用本地模型或用户自带端点（BYO-Key） |
| **C** | 依赖厂商云、厂商账号、厂商在线执行环境或必须联网的第三方服务（本组不抄） |

本报告对 B 的判定偏严：**只要核心链路仍需厂商账号/云执行，即使文件在本机，也归 C**。因此 WorkBuddy 只有“条件性 B”，Manus 和 Grok Bot 的核心功能全部是 C。只有 OpenClaw 同时提供大量 A 与 B。

### 0.1 一页速览

| 产品 | 出品方/形态 | 最新版本（日期） | 离线可用性 | 对 Work Harness 的一句话 |
|---|---|---|---|---|
| **Manus 2.0** | Butterfly Effect（蝴蝶效应）；Web + 桌面 + 移动 + 独立 Cue + 云电脑 | Manus 2.0（2026-09-28 发布；帮助页更新 2026-12-13）；Cue 需邀请码 | **A/B 项 0，核心全 C** | 产品形态与交付闭环最值得看，云依赖最强、最不可离线等价复制 |
| **腾讯 WorkBuddy** | 腾讯云 CodeBuddy 团队；Windows/macOS 桌面 Agent，本地+云双模式，SaaS | 客户端 **5.13.2**（更新日志 2026-12-17，下载页 2026-12-18）；WorkBuddy Code 5.0（2026-12-15） | **A 项 0；B 仅条件性；C 为主** | Windows 办公场景最直接的对标；插件市场、积分、账号模式不可照搬 |
| **Grok Bot** | xAI（官方现用品牌 **SpaceXSI**）；云电脑 + 桌面/移动端 | **1.11.1**（2026-12-11）；Beta，累计 73 个版本 | **A/B 项 0，核心全 C** | “云同事”体验、审批/Vault/团队 Bot 值得参考；本地不适用 |
| **OpenClaw** | OpenClaw Foundation（独立 501(c)(3)），MIT 开源；自托管 Gateway | **v2026.12.15**（截至 2026-12-19；发布镜像标 2026-12-18） | **A/B 最丰富，且支持纯本地模型** | 本地优先、BYO-Key、Windows 的架构与安全设计参考；默认不安全、插件生态与硬约束冲突 |

### 0.2 对 Work Harness 的三个直接结论

1. **产品层最像目标的是 WorkBuddy**：Windows 桌面、本地文件、Office 交付、定时任务、Worktree、电脑操作、目标模式都有；但它的竞争力很大一部分来自腾讯账号、积分、插件/连接器市场和云助理，这些与 Work Harness 的“本地优先 + 不做插件加载器/市场 + BYO-Key”冲突。
2. **架构层最值得拆的是 OpenClaw**：自托管 Gateway、Markdown 记忆、事件钩子、子代理治理、审批策略、浏览器接管、Worktree/Diff、Deep Research，且明确支持本地模型；但它默认沙箱与审批关闭、原生插件不在沙箱内，不能直接照搬默认配置。
3. **Manus 与 Grok Bot 提供的是“云侧产品形态”**：Cascade 的按需能力加载、Studio 的本地文件夹工作区、Cue 的独立 Agent 身份、Grok Bot 的审批/Vault/Team Bot 都值得借鉴机制，但其在线执行与身份基础设施无法离线复刻。

---

## 1. Manus 2.0（Cascade + Studio + Cloud Computer + Automations + Cue）

### 1.1 出品方、形态与版本

- **出品方/公司**：Manus（蝴蝶效应，Cue 开发者名为 BUTTERFLY EFFECT PTE. LTD.）[M1][M9][M13]。
- **形态**：Web、桌面端、移动端；Manus Studio 为可处理本地文件的桌面工作区；Cloud Computer 为持续运行的专属云环境；Cue 是独立的个人 Agent 团队 App（移动端/桌面端）[M1][M9][M10]。
- **版本**：**Manus 2.0**，官方帮助中心称其为“目前版本”，页面更新于 2026-12-13；2.0 于 2026-09-28 发布[M1][M13][M14]。Cue 仍为邀请码制，Google Play / App Store 页面在 2026-12-07 至 2026-12-11 还有更新[M1][M9][M10]。
- **业务状态**：2026-09-28 面向海外用户发布 2.0；据上海证券报报道，公司同时组建团队开发面向国内市场的产品[M13]。因此“Manus 2.0 是否已在中国大陆正式可用”需另行核实。
- **版本组成**：Cascade（内部 Agent harness）、Manus Studio（含 Video Editor、Game Dev 两个 add-on）、Cloud Computer、Remote Control / Computer Use、Automations、Cue[M1]。

### 1.2 功能维度表

| 维度 | 现状与证据 | 判断 |
|---|---|---|
| **上下文与记忆** | Cascade 从一开始保持项目轻量，仅在需要时引入专业能力，使简报、页面、视频、自动化保持为同一个互联项目的一部分；官方称在一次测试配置中 token 减少 23.2%、完成时间缩短 28.2%、成本降低 32%（官方强调是单一测试配置，不是平均值）[M1]。用户知识库有容量限制：Free 50 条、Pro 100 条[M4]。Cue 以 “Memory and Dream” 记住饮食偏好、旅行习惯、学习进度与计划；下次回来可继续，无需重新解释[M9]。Cue 每个 Agent 有独立身份与记忆，但 Dream 的写入/合并/遗忘机制官方未披露[M1][M9]。 | 主应用是“项目级上下文 + 知识库 + 临时任务沙箱”；Cue 是“角色级长期记忆”。Memory/Dream 机制不透明，不可当作可审计记忆系统。 |
| **计划与任务** | 以 task 为执行单位，任务内由 Agent 自主规划；没有查到独立“Plan 模式”或用户可编辑计划看板（未证实）[M1]。Automations 支持定时、信号触发、Advanced Automations（Beta）[M1]。Cue 可通过描述“做什么、何时做”创建计划自动化，并让多个 Agent 按角色接力[M1]。Free 支持 1 个并发任务，Pro 支持 20 个并发任务[M6]。 | 计划是 Agent 内部行为，非显式产品对象；并发与自动化额度由套餐限制。 |
| **会话生命周期** | 每个普通任务在隔离的临时工作区中运行，任务结束即安全清除；官方明确“直接删除任务工作区内文件不受支持”，整个沙盒随任务结束处理[M5]。Studio 是“连接且已授权”的桌面会话，可直接处理本地文件/文件夹/工具[M1]。团队计划中，每位成员有独立工作区，其他成员不可访问；团队所有者可访问所有成员会话数据[M7][M8]。Cue 有独立 Agent 与团队协作，Agent 之间可移交任务[M1]。 | **任务会话是短生命周期、可丢弃沙盒**；Studio 本地会话与 Cue 是长期关系型会话。两类生命周期并存。 |
| **执行安全/权限/沙箱** | 每任务独立沙盒，带专用 CPU、内存、虚拟磁盘；任务结束清空，磁盘满通常由单任务数据量过大引起[M5]。用户可在浏览器/VS Code 中接管 Manus 的云电脑，必要时人工协助登录或过 CAPTCHA[M11]。Computer Use 发生在可见、独立的本地工作区，只浏览用户批准的文件、浏览器与应用[M1]。连接器提供权限与成本控制；移除连接器会清除登录信息与保存的凭据[M2]。官方明确提醒：社区 Skill 可含可执行代码，使用前应检查[M3]。 | 沙盒隔离与人工接管有明确产品化；**未查到逐命令审批、细粒度文件写保护、持久授权范围**等机制（未证实）。安全模型偏“云端隔离 + 用户可见 + 连接器授权”，不是本地权限矩阵。 |
| **工具与扩展** | **Skills**：基于文件系统的 SKILL.md，采用渐进式披露；可带 Python 脚本、参考文档、模板；可打包为 `.skill`/`.zip` 或 GitHub 仓库分享[M3]。**Connectors**：Gmail、GitHub、Linear、monday.com、Supabase/Postgres，以及 **MCP servers** 和自定义 API Connector；统一权限与成本控制[M2]。**Cloud browser / VS Code**：可人工接管[M11]。Slack 等消息渠道可作为入口/交付[M12]。 | 扩展面强，但本质是“厂商托管的 Skill/Connector 执行”。没有公开的 hooks、官方子代理协议、通用工具加载器文档。 |
| **代码工作流** | Game Dev 提供编辑面板，可看游戏、管理素材、改代码、手动改动作/美术/场景；改一个角色不必重置其余部分[M1]。Studio 可构建网站、游戏，可人工控制 VS Code[M11]。**未查到** git 分支/Worktree/代码地图/测试反馈面板；代码能力更像“托管的网站/游戏编辑器 + 云 VS Code”，不是 Codex/Claude Code 类工程 Agent（未证实）。 | 代码是 Studio add-on 内的垂直能力，缺少成熟 git/diff/worktree 证据。 |
| **多代理与并行** | Cue 支持创建多个 Agent，每个有独立邮箱、电话、钱包、电脑；可组队，并随工作进展移交任务；用户通过手机查看进度并做最终决定[M1]。主应用未查到经典 subagent 编排；并发任务按套餐（Free 1 / Pro 20）[M6]。 | 多代理主要在 **Cue**；主应用是并发任务。Cue 的“团队”偏向消费级个人代理团队。 |
| **自动化** | Automations：定时任务、信号触发、Advanced Automations（Beta）；需选择触发器并授权服务，例：监控 X 产品账号，有新更新时起草摘要与示例提示词[M1]。Cue 可创建计划自动化；Cloud Computer 是自动化任务的“永久居所”，按项目购买[M1]。Free 2 个定时自动化，Pro 20 个[M6]。 | 自动化是重要卖点，但**事件触发需厂商云与第三方授权**；先进触发能力仍 Beta。 |
| **办公文档与交付物** | Studio 项目可包含文档、表格、PDF、幻灯片、网站、代码、游戏、视频[M13]；Video Editor 可从粗剪接管时间轴、改字幕/配乐/停顿/替换图、预览导出；Game Dev 从可玩模板到多人游戏（需 Cloud Computer）[M1]。Slack 交付：PDF 直发，幻灯片转 PDF 后附件发送，Markdown 转 PDF，其他文件原格式[M12]。**未查到**原生可编辑 `.pptx`/`.xlsx` 的明确说明；交付更偏 PDF/网页/视频/游戏。 | 办公交付覆盖面广，但“原生 Office 可编辑格式”证据弱；视频/游戏是差异化。 |
| **电脑/浏览器操作** | Cloud Computer、Remote Control、Computer Use、Cloud Browser 四项齐全：手机语音控制电脑、桌面实时串流、本地独立可见工作区、只访问已批准文件/浏览器/应用[M1]；云浏览器可人工接管处理 CAPTCHA 并可选保存登录信息[M11]；Cue 每个 Agent 有自己的电脑[M1]。 | 本组中与 WorkBuddy 并列最完整的“云/本地双形态”电脑操作；但强依赖网络与厂商基础设施。 |
| **体验与本地化** | Web/桌面/移动；Cue 独立 App、需邀请码；帮助中心覆盖中/英/日/韩/德/法等十余种语言（页面可见）[M1]；产品 UI 的多语言未逐一证实。Manus 2.0 面向海外发布[M13]。 | 国际化程度高；但 Cue 早期访问、海外发布节奏、国内可用性构成体验门槛。 |

### 1.3 关键特色（6 条）

1. **Cascade：项目级“轻量开始、按需加载专业能力”**。不是把所有工具一次性塞进上下文，而是按项目需要引入 Video/Game 等 add-on；官方给出单测试配置降 token/时间/成本的数据[M1]。
2. **Manus Studio：从本地文件夹开始，而不是从 prompt 开始**。直接处理本地素材、半成品网站、笔记；人类可直接改，也可让 Manus 接着做[M1]。
3. **Video Editor + Game Dev 的“可接管”交付**。AI 先做一版，用户能在时间轴/编辑面板里手工微调，再把项目交回 AI 继续[M1]。
4. **Cloud Computer + Remote Control + Computer Use**。为自动化/游戏服务器/持续项目提供云电脑；手机语音能远程控制桌面并实时看操作[M1]。
5. **Automations + Cue 的“持续代理”形态**。Automations 从定时扩展到事件触发；Cue 给每个 Agent 独立邮箱/电话/钱包/电脑，并可组队交接[M1]。
6. **Skills + Connectors + MCP**。渐进披露式 Skill、MCP 连接器、自定义 API、Slack 入口，覆盖长尾工作流[M2][M3][M12]。

### 1.4 已知痛点/坑（4 条）

1. **云依赖最彻底，离线价值最低**。从任务执行、Studio 的本地文件操作，到 Cue、Cloud Computer、Remote Control，都需要 Manus 账号/云端控制面；本组的 A/B 核心功能为 0。想离线等价复制，等于重写整个执行/身份/模型层。
2. **额度与临时沙盒的成本约束明显**。Free 1 并发/2 定时自动化、Pro 20/20；知识库 Free 50/Pro 100 条；任务沙盒结束即清除、不能手动删除文件；大任务可能直接“磁盘空间不足”；Cloud Computer 需额外购买[M1][M4][M5][M6]。
3. **Cue 仍是邀请制早期产品，机制不透明**。Memory/Dream 的具体算法、可见性、编辑/删除方式未公开；Cue 不支持继续编辑旧 Manus Agents 创建的网站；Advanced Automations 仍 Beta[M1][M9]。每个 Agent 自有钱包/电话，授权与资金治理未在帮助页说明。
4. **团队数据与 Skill 供应链风险**。团队所有者可访问所有成员的会话数据[M8]；社区 Skill 可能包含可执行代码，官方要求用户自行检查[M3]；主应用未查到逐命令审批/写保护机制。对强调本地审计的 Work Harness，这些不是“可照搬”的默认值。

### 1.5 不依赖联网的核心功能清单（A/B/C）

**结论：A/B 项为 0；核心能力全部为 C。** Manus Studio 虽然读写本地文件，但决策与执行由 Manus 云端 Agent 发起，仍需联网与授权[M1]。

| 能力 | 离线分类 | 说明 |
|---|---|---|
| 任务执行与任务沙盒 | C | 云端创建隔离工作区，任务结束清空[M5] |
| Manus Studio 本地文件/文件夹处理 | C | 需连接并授权的桌面会话，由 Manus 云侧 Agent 发起[M1] |
| Cloud Computer | C | 厂商付费云环境；自动化/游戏服务器[M1] |
| Remote Control / Computer Use | C | 手机语音控制、桌面串流、可见工作区[M1] |
| Automations（定时/事件/Advanced Beta） | C | 触发器、执行、服务授权都在厂商云[M1] |
| Cue（独立 Agent 团队、Memory/Dream） | C | 邀请制独立 App；身份与记忆依赖 Manus 账号[M1][M9] |
| Skills / Connectors / MCP | C | 厂商托管执行；连接器凭据在云侧[M2][M3] |
| Cloud Browser / VS Code 接管 | C | 云电脑内操作[M11] |
| 文档/幻灯片/PDF/网站/视频/游戏交付 | C | 生成与导出在云侧；下载后的文件可本地保存，但生成过程非离线[M13] |

---

## 2. 腾讯 WorkBuddy

### 2.1 出品方、形态与版本

- **出品方**：腾讯云 CodeBuddy 团队；2026-03-09 正式公测，官方定位为桌面级 AI Agent 工作台，和 CodeBuddy 共享底座，分别面向办公与开发[W4]。
- **形态**：本地客户端（Windows/macOS）+ SaaS；本地助理与云助理/云电脑双模式；支持移动端连接电脑、企业微信/微信渠道；企业版/Teams；国产 OS（银河麒麟、统信 UOS）[W4][W1][W2]。
- **版本**：
  - **WorkBuddy 客户端 5.13.2**：更新日志标注 **2026-12-17**；官方历史版本下载页标注 **2026-12-18**[W1][W3]。
  - 5.13.1：更新日志 2026-12-10，下载页 2026-12-16；5.13.0：更新日志 2026-12-09，下载页 2026-12-08。**两处官方页面日期不一致，本报告以更新日志为准并保留差异**[W1][W3]。
  - **WorkBuddy Code 5.0**：2026-12-15 由 CodeBuddy 更名并发布；WorkBuddy 官方企业版文档另列 **WorkBuddy Code IDE 5.0.0**（2026-12-09）[W2][W7]。
- **灰度**：5.13.0 在更新日志标题标有 **[灰度中]**；5.13.2 标题未标。企业版 5.13.0 文档列出的目标模式、会话分支、通用用户记忆，个人版公开更新日志未逐条列出，存在“企业版文档已写、个人版灰度未全量”的可用性差异[W1][W2]。

### 2.2 功能维度表

| 维度 | 现状与证据 | 判断 |
|---|---|---|
| **上下文与记忆** | Workspace 级 Working Memory（4.6.2 改为按 workspace 独立存储）；初始化工作空间自动创建 `MEMORY.md`（4.7.0）；“记忆与进化”入口（5.4.5）；云助理可记住项目相关内容（5.9.1）；助理场景支持通用用户记忆，多个助理共享同一用户偏好（5.13.0 企业版文档）[W1][W2]。长会话历史上限提升到 2000 条（5.13.2）；上下文压缩是多个版本持续优化项[W1]。 | 记忆层次清晰：workspace 工作记忆、MEMORY.md、长期/云端项目记忆、跨助理用户记忆。优点是可查看/编辑本地记忆；风险是云端记忆与本地状态可能分叉。 |
| **计划与任务** | Ask（只问答）/Craft（直接执行）/Plan（先出方案再执行）三种模式[W4]；目标模式可为会话设定完成条件（5.13.0 企业版文档）[W2]；任务队列、后台任务、专家团子任务、项目计划看板、Teams 任务协作[W1][W6]；WorkBuddy Code 5.0 增加 Goal 模式、Fork、Steer、Browser Use、CDP、ACP v2[W7]。 | 计划/任务对象丰富；但 **Goal 在 WorkBuddy 客户端属于企业版文档口径**，个人版是否全量未证实。WorkBuddy Code 的 Goal/Fork 是另一条产品线。 |
| **会话生命周期** | 任务/会话/工作空间/项目群组；临时对话（继承主上下文与工作文件，关闭即消失，5.13.0）；会话分支（保留原对话另起新线，5.13.0 企业版）；“仅问答”模式；锁屏继续运行/远程；云端任务、冷归档查询；长会话 2000 条[W1][W2]。 | 本组中会话控制最完整：临时对话、分支、追问、云端/本地切换、锁屏/远程都有；代价是状态与账号/云端同步耦合。 |
| **执行安全/权限/沙箱** | 本地沙箱 + 云端沙箱；沙箱安全开关、文件读写拦截（5.0.2）；安全中心系统级工具开关、沙箱总开关审计、目录写保护、工具循环检测黑名单（5.1.0）；文件修改自动备份、备份单文件上限（5.3.3/5.8.1）；高风险命令审批、IM 文字审批（4.9.1）、命令确认卡片；5.13.0 右侧浏览器遵循安全中心网络/文件规则、批量删除支持“本次会话始终允许”；运行时安全检测覆盖提示词注入/恶意脚本/敏感信息外传（企业版）；自定义模型域名风险提示（5.8.0）；首次打开含开发配置的工作区增加信任确认（5.7.0）[W1][W2]。 | 安全设计比 Manus 更“本地权限矩阵”化；但仍有历史沙箱逃逸修复、插件/连接器授权问题，安全是持续补丁而非一劳永逸。 |
| **工具与扩展** | MCP（自定义 `mcp.json`、OAuth、MCP Resources、MCP 应用）；Skills（兼容 OpenClaw Skills、SkillHub、安全检测）；插件市场（5.12.0 将连接器/技能/专家统一为插件）；Connectors；Experts/专家团；扩展插件 Hook（5.3.5）；斜杠命令（/clear、/summarize、/compact、/goal、/btw 等）；子代理；Browser Use、Computer Use、Bash、本地终端[W1][W2][W4][W7]。 | 扩展生态最丰富，也最复杂；**插件市场 + 插件加载器与 Work Harness 硬约束直接冲突**。可借鉴的是 MCP/Skills 的接口与治理，不是市场。 |
| **代码工作流** | 5.4.0：Worktree 任务、代码开发模式 Git 分支展示与安全切换、独立本地终端、后台命令面板；5.7.0 可从 WorkBuddy 打开 WorkBuddy Code；WorkBuddy Code IDE 5.0.0：Checkpoint 回退、Markdown 预览/大纲、Computer Use、Security Agent、MCP Resources；WorkBuddy Code 5.0：Goal/Fork/Steer/Context 压缩/Browser Use/CDP/ACP v2/统一沙箱/文件备份/回收站[W1][W2][W5][W7]。 | **Worktree + Git 分支 + 终端 + 检查点**证据完整；没有查到代码地图；diff 查看有“显示文件变更过程详情”类能力，但非独立 diff 审阅器（未证实）。Code 线比主客户端更接近工程 Agent。 |
| **多代理与并行** | 单对话可拆分子任务并发；专家团（Lead + 子成员）可多成员并行，有独立队列、子代理视图；WorkBuddy Managed Agents 博客明确子 Agent 支持同步/后台/Team 三种模式、TeamCreate/SendMessage、计划模式（只读规划→执行）[W1][W4][W6]。Teams 支持人类成员与任务流转。 | 多代理产品化程度高；尤其是 **专家团 + 人类 Teams + 工作队列** 三层。风险是子代理审批无人可见、积分重复核算等（更新日志多项修复）[W1]。 |
| **自动化** | “自动化”已统一更名为“定时任务”（5.5.4）；定时任务全面升级为立即运行/编辑/重命名/删除/启动暂停（5.11.0）；支持单次、每月多日期、模板、汇总页、运行记录、产物通知、企业微信推送、锁屏运行（5.5.4/5.7.5/5.11.0）；失败后可在当前会话继续、避免重复会话（5.5.6）；云端任务、工作队列；Teams 项目外部数据源定时导入与 Webhook（5.0.0）[W1]。 | 定时/后台/重试/历史/通知较成熟；但“云端任务 + 账号 + 积分”不可离线复制；Webhook/外部导入属于 C。 |
| **办公文档与交付物** | PPT/Excel/Word/PDF；腾讯文档读写、导入、面板；模板化 PPT（上传文档/PPT 模板自动套版）、按模板或往期文档套版（5.13.0）；本地 Office 预览（Word/表格最高 100MB，演示文稿最高 500MB，5.5.3）；独立文件浏览器、双屏放映演讲者视图、MHTML；图片/视频生成、品牌设计、3D 模型（5.4.0/5.5.5）；Markdown/HTML 预览、Mermaid[W1][W2]。 | **本组最强的办公交付管线**，与 Work Harness 的 Windows 办公场景最贴近；但要避开腾讯文档/云资料库依赖，优先本地 Office/LibreOffice 等价链路。 |
| **电脑/浏览器操作** | 内置浏览器；Browser Use 兼容 Chrome/Edge/QQ 浏览器扩展（5.6.0/5.8.0）；电脑操控（Computer Use）5.11.0 起，支持 macOS/Windows，识别页面/客户端界面，点击/输入/滚动；侧边画中画小窗实时显示；登录/授权/支付/提交/删除建议用户在场；5.6.0 已优化电脑操作/Bash 展示[W1][W8]。 | 本地电脑操作与浏览器操作都在；**画中画 + 人工在场**是产品化亮点。WorkBuddy 主客户端的电脑操控偏“后台操作本地应用”，与 Manus 的云电脑不同。 |
| **体验与本地化** | Windows/macOS；银河麒麟/统信 UOS 信创客户端；鸿蒙 PC 兼容修复；中文优先；英文/葡萄牙语/印尼语及西/越/泰/阿语等海外版修复；微信/企业微信/飞书/钉钉/QQ 渠道；移动端连接、远程、锁屏；系统托盘/自启动；语音输入；积分/订阅[W1][W2][W4]。 | 中国办公生态本地化最强；但账号、积分、连接器、云同步是其体验的一部分，无法“只取本地面”。 |

### 2.3 关键特色（6 条）

1. **Windows 办公交付闭环**：本地文件夹/Office 预览、腾讯文档、PPT/Excel/Word/PDF、模板套版、图片/视频/3D、HTML 产物，几乎覆盖中国白领的交付物谱系[W1][W2]。
2. **本地 + 云双执行**：本地工作空间可直读文件，云端助理/云电脑可离机运行；锁屏、远程、移动端连接都在[W1][W2]。
3. **专家团 + Teams**：多 Agent 子任务、队列、专家团子成员、人类团队协作、任务流转[W1][W6]。
4. **丰富的会话控制**：临时对话、会话分支、Ask/Craft/Plan、Goal、Fork/Steer（Code 线）、长会话 2000 条[W1][W2][W7]。
5. **本地代码工程能力**：Worktree、Git 分支安全切换、本地终端、后台命令、Checkpoint[W1][W2][W5]。
6. **电脑操控 + 浏览器 + 画中画**：面向无 API 的老旧客户端和网页，强调“可看、可停、敏感操作人在场”[W1][W8]。

### 2.4 已知痛点/坑（4 条）

1. **插件/连接器/技能叠加带来的复杂度与不稳定性**。5.12.x 连续修复插件调用失败、连接器授权卡住、命令确认不显示、沙箱未释放、工具不存在、插件安装/卸载不彻底等问题；插件市场是官方主推方向，但这与 Work Harness 的“不做插件加载器/市场”直接冲突[W1]。
2. **积分/云依赖与上下文异常带来的成本风险**。5.13.2 专门修复：长会话历史上下文被异常裁剪导致积分异常升高；专家团/子任务切换导致已完成任务积分重复累计；多图预览 AI 反复看图导致积分异常高消耗[W1]。这说明“长上下文 + 多 Agent + 云端计费”组合会放大成本与可观测性问题。
3. **功能可用性口径不一致**。目标模式、会话分支、跨助理通用用户记忆写进企业版 5.13.0 文档，但个人版公开更新日志未逐条列出；5.13.0 仍标 [灰度中]；更新日志与下载页的发布日期有 1–6 天差异；WorkBuddy Code 5.0 与 WorkBuddy Code IDE 5.0.0 是两套版本口径[W1][W2][W3][W7]。做竞品对比时必须按“个人版/企业版/灰度”分别标注。
4. **Windows/本地稳定性历史包袱重**。更新日志多次出现 Windows 黑窗弹出、沙箱初始化失败、内存增长、网络盘/共享目录会话失败、映射盘路径、触屏/高 DPI 等问题；虽然持续修复，但说明本地 Windows 环境适配成本高[W1]。本地优先产品若复制其功能面，需要自行承担同等级适配成本。

### 2.5 不依赖联网的核心功能清单（A/B/C）

**A 项：0（未证实）。** 客户端启动、登录、账号/积分、插件/连接器目录、云端同步与多数在线服务都依赖腾讯账号/网络；本地模式能否在登录后完全断网启动、运行、保存，本次未实测。以下把“本地执行 + 自备模型端点”列为**条件性 B**，并明确限制。

| 能力 | 离线分类 | 说明 |
|---|---|---|
| 本地工作空间文件读写、Bash、终端、后台命令 | **B（条件）** | 需要腾讯账号登录；模型可配置自定义 OpenAI 兼容端点/本地模型；纯离线未证实[W1][W4] |
| 本地 Knowledge/Worktree/Git 分支与检查点 | **B（条件）** | Worktree 创建在本地 `~/WorkBuddy/Worktrees`；仍需客户端与登录[W5] |
| 工作空间 MEMORY.md / Working Memory | **B（条件）** | 记忆文件在本地；召回依赖模型；云端记忆可能另行同步[W1] |
| 本地沙箱、审批、文件备份、工具循环检测 | **B（条件）** | 规则引擎在本机；但完整运行依赖客户端登录；不是独立离线安全产品[W1] |
| 本地 Office 预览/Markdown/HTML 预览 | **B（条件）** | 预览能力本地化；部分 Office 转换/预览依赖本机 Office 或沙箱；客户端需登录[W1] |
| 自定义模型端点（含本地模型） | **B（条件）** | 仅支持 OpenAI 兼容 API（4.7.0）；可配置端点、参数；修复本地模型无响应/长响应[W1][W4] |
| 云端模型/积分 | C | 套餐与积分计费；云端助理[W1][W4] |
| 云电脑/云端任务/冷归档 | C | 厂商云执行与存储[W1] |
| 连接器/腾讯文档/企业微信/微信/飞书/钉钉/QQ | C | 第三方授权与在线服务[W1] |
| 插件市场/SkillHub/在线技能与专家 | C | 在线目录、下载、授权、更新[W1] |
| Web 搜索/云端记忆/跨端同步/移动远程 | C | 依赖腾讯云与网络[W1] |

---

## 3. xAI Grok Bot

### 3.1 出品方、形态与版本

- **出品方/品牌**：xAI（Grok）。**注意：官方文档、安全页与条款目前使用 “SpaceXSI / SpaceX Super Intelligence” 品牌**；Grok Bot 文档标题为 “SpaceXSI Docs”，条款主体为 SpaceX Super Intelligence LLC[G6][G15]。本报告按委托口径称“xAI Grok Bot”，并保留现名说明。
- **形态**：always-on AI teammate；每个 Bot 在云端有电脑（浏览器/命令行/文件系统）；桌面 App（macOS/Windows/Linux）+ 移动 App（iOS/Android）+ grok.com + X Chat + Slack/Teams（Team Bots）[G1][G2][G5][G9][G10][G11][G12]。
- **版本**：**Grok Bot 1.11.1**（2026-12-11；包含 1.11.0 的内容），累计 **73 个 release**；1.10.2（2026-12-10）、1.10.0（2026-12-09）、1.9.x（2026-12-08）等为近期迭代[G2]。
- **发布节奏**：2026-08-10 Beta 发布，面向 SuperGrok、SuperGrok Plus/Heavy、Cursor Pro/Pro+/Ultra、Cursor Teams 等订阅[G1]；2026-10 上线 grok.com；2026-10-14 “X Subscription” 把 Grok、Grok Bot、Cursor、X Premium 打包[G2][G16]。
- **关键产品事实**：Bot 之间可协作；Bot 用连接器/登录访问用户账号；Bot 有记忆；Bot 可在后台/云端持续工作；Bot 可把编码交给 Cursor Cloud Agents；文档说明 Grok Bot 使用 Cursor 认证与账号隐私设置[G1][G2][G5][G11][G19]。

### 3.2 功能维度表

| 维度 | 现状与证据 | 判断 |
|---|---|---|
| **上下文与记忆** | 每个 Bot 是“有名字、工作、独立对话、持续积累工作上下文”的长期队友；记忆保存稳定偏好、重要事实、规则（如“发送前必须问我”）、工作摘要，使角色可持续而不必重放全部历史[G4]。每个 Bot 的对话与学到的角色与其他 Bot 分开；共享文件、浏览器会话、群消息、直接交接可移动上下文[G4][G11]。每个成员有独立 VM，但同一成员账号下的所有 Bot 共用一台持久云电脑；文件、登录态、浏览器会话、命令行凭据共享[G5][G6][G11]。 | 记忆是“Bot 角色级长期记忆”；上下文可通过共享云电脑与交接流动。**成员隔离 ≠ Bot 隔离**，这是最重要的安全语义。 |
| **计划与任务** | Bot 可主动推进长任务，后台运行；支持 routine（何时跑）与 skill（怎么做）两个构件[G7]；未查到独立 Plan/Goal 模式（未证实）[G2][G7]。1.10.2 增加 check-ins：可设置 Bot 主动发起消息的规则（报告什么、跳过什么、频率、语气），以及自动检查进度更新[G2]。 | 任务模型是“持续队友 + 例行任务 + 主动 check-in”，不是显式计划看板。 |
| **会话生命周期** | Bot 拥有持久对话；后台回合/例行任务在笔记本关闭后继续；同一 Bot 和对话跨设备同步；侧栏可分区、重命名、折叠、拖动 Bot；可隐藏 Bot；Team Bots 可共享到另一团队/全组织（1.10.2）；Grok Bot on grok.com 可在浏览器继续线程[G2][G11]。 | 会话是长期、可恢复、跨设备的；与传统“一次任务一个窗口”不同。共享/团队属性和本地 Bot 的不可共享构成边界。 |
| **执行安全/权限/沙箱** | **隔离**：每个成员一个独立云 VM；Bot 除邮箱外没有自己的账号，工作通过用户授予的连接器/登录[G6]。**审批**：Auto Review 对每个风险动作做模型判断，可放行/询问/阻止；用户可选 Always allow / Allow once / Deny；管理员可设置网络策略、连接器权限、是否允许本地文件/应用/shell[G2][G6][G8][G20]。**敏感输入**：Vault 保存登录/卡/联系信息，Bot 看不到已保存密码；Secure Form 让用户在 Bot 看不到值的情况下填写；一次性验证码可通过连接的 Gmail/Outlook 或 Bot 自己的邮箱读取[G5][G17]。**边界**：审批只控制拟议动作，不撤销已完成操作；Auto Review 是模型判断，需配合网络/连接器等硬策略[G8][G20]。**本地执行**：默认在云电脑；只有用户允许时才在用户桌面跑命令，默认每次询问[G5][G11]。 | 审批/Vault/安全表单是云侧产品化最好的部分；但“模型判断 + 共享电脑”决定了它不是强隔离多租户方案。 |
| **工具与扩展** | 连接器/Apps：Gmail、Google Drive/Calendar/Sheets/Docs、Slack、Notion、Teams 等；支持 **plugins、custom MCP servers、任意 API**；skills（如何做）；routines（何时做）；Vault/Secure Form；Cursor Cloud Agents 接管编码；Google Slides 原地编辑；Pages（含交互地图）；Point and Chat（macOS 屏幕上下文）[G2][G3][G5][G7][G9][G19][G20]。 | 扩展面广，**MCP + API + 连接器 + 云端 Cursor** 组合；没有 OpenClaw 式本地插件/Skills 文件生态。 |
| **代码工作流** | 可将编码工作交给 **Cursor Cloud Agents**，结果附回消息[G19]；云电脑有命令行/文件系统；Bot 可写/改代码、运行命令；未查到原生 git 分支/Worktree/代码地图/测试面板（未证实；通过 Cursor Cloud Agents 与 shell 间接实现）[G5][G19]。 | 代码能力依托 Cursor 云代理与通用 shell；不是本地工程 Agent。 |
| **多代理与并行** | 多个 Bot 可并行工作、协作；可 group message、直接交接；Team Bots 由团队共享，支持团队/企业计划；每个 Bot 有自己的屏幕；同一成员账号下共享电脑与文件[G1][G2][G5][G10][G11]。 | 多代理是“多个长期 Bot 像团队一样协作”，与子代理的临时任务委派不同；共享电脑使数据边界需额外治理。 |
| **自动化** | Routines：定时（每天/每周/时区）或事件触发（Slack 消息、GitHub/Linear/Sentry/PagerDuty 事件、邮件、Webhook）；云端执行，笔记本关闭也继续；可设置“来源不可用时怎么办”；check-ins 可设置主动汇报规则；后台回合持续[G2][G7][G11]。 | 云端 routine 是核心自动化；本地无等价离线路径。 |
| **办公文档与交付物** | 附件支持 Word、Excel、PowerPoint、PDF、文本；Google Drive 搜索/读取；Google Sheets 读写；Google Slides 原地编辑、复制幻灯片、从 PDF/图片/HTML/Google Slides 参考生成新 deck[G2][G9]；Grok Skills 在 Grok 主产品（Web/iOS/Android）提供 .docx/PPT/Excel/PDF 生成（注意：不等于 Grok Bot 的同一链路）[G14]；Pages、地图、图片/视频[G2]。 | 输入 Office 能力明确；Bot 侧强在 Google Workspace 与 Pages；**原生 Office 输出未完全证实**。 |
| **电脑/浏览器操作** | 持久云电脑：浏览器、命令行、文件系统；文件/登录态/浏览器会话跨任务保留；多个 Bot 共享但各有屏幕；敏感步骤可让用户接管（SSO/Passkey、CAPTCHA、银行卡验证等）；本地电脑执行需显式允许；Point and Chat 从 macOS 菜单栏/快捷键指向屏幕内容发起任务[G2][G5][G11]。 | 这是本组最完整的“云电脑 + 人工接管 + 本地执行开关”叙事；Windows/Linux 没有 Point and Chat（仅 macOS）。 |
| **体验与本地化** | 桌面三平台 + 移动双平台 + 网页 + X Chat + Slack/Teams；侧栏分区、隐藏 Bot、设置重构、检查点/check-in；英文文档；可识别中/日/韩订位页面（1.10.2）但 UI 多语言未证实[G2][G5][G11][G12]。 | 体验围绕“像同事一样发消息”；本地化证据不足，主要面向英语/Google Workspace 生态。 |

### 3.3 关键特色（6 条）

1. **真正的 24/7 云电脑**：浏览器 + 命令行 + 文件系统，笔记本关闭仍工作；每个成员独立 VM，但 Bot 共享同一台电脑[G5][G6][G11]。
2. **角色级持久记忆**：记住偏好、规则、事实、工作摘要，Bot 有独立对话与角色上下文[G4]。
3. **审批 + Vault + Secure Form 的敏感操作链**：Auto Review、Always allow/Allow once/Deny、密码不进模型、一次性验证码读取、敏感步骤人工接管[G2][G5][G8][G17][G20]。
4. **Routines（定时 + 事件）与 check-ins**：Slack/GitHub/Linear/Sentry/PagerDuty/邮件/Webhook 触发；可设置来源失败处理；主动汇报规则[G2][G7]。
5. **Bot 团队协作**：多个 Bot 并行、交接、群消息、Team Bots 共享；共享文件/浏览器/凭据[G1][G2][G10][G11]。
6. **Google Workspace / Cursor / MCP 生态**：Sheets/Slides/Drive、Cursor Cloud Agents、custom MCP、plugins、API[G2][G9][G19]。

### 3.4 已知痛点/坑（4 条）

1. **纯云、无本地模型/离线路径，且隐私模式受限**。Bot 运行在云电脑；需要云存储；官方 FAQ 明确 “Legacy Privacy Mode is not supported”；训练 opt-out 跟随 Cursor 账号/隐私设置；工作依赖 SpaceXSI 账号/订阅[G1][G11]。本组 A/B 核心功能为 0。
2. **“按成员隔离、按账号共享”的云电脑让 Bot 间边界变弱**。所有 Bot 共享文件、登录态、浏览器会话、命令行凭据；文件对每个 Bot 可见；不要把另一个 Bot 不应访问的凭据放上去[G5][G11]。本地 Bot 不能共享；共享 Bot 永远跑在云端[G18]。
3. **审批是模型判断，且审批不撤销已完成操作**。Auto Review 可能误判，官方要求用网络策略/连接器权限配合；审批只覆盖拟议动作；Bot 可自动发消息/执行；1.11.1 甚至支持购买自动审批（auto-approve），风险更高[G2][G8][G20]。
4. **Beta/订阅门槛 + 平台功能碎片化**。Grok Bot 仍是 Beta；可用性受 SuperGrok/Cursor 计划约束；Team Bots 需 Team/Enterprise 且至少另一成员；Team Bots 共享、Point and Chat 仅 macOS、本地执行仅按桌面允许；UI 多语言未证实[G1][G2][G10][G11]。

### 3.5 不依赖联网的核心功能清单（A/B/C）

**结论：A/B 项为 0；核心能力全部为 C。** 即便开启“Execution on this computer”，Agent 仍在云端运行、仍需账号与云电脑；本地只提供可选的命令执行边界，不是本地 Agent[G5][G11]。

| 能力 | 离线分类 | 说明 |
|---|---|---|
| 云电脑（浏览器/CLI/文件系统） | C | 持久云环境；笔记本关闭仍运行[G5] |
| Bot 记忆与角色上下文 | C | 存在厂商云；跨设备同步[G4][G11] |
| Routines（定时/事件） | C | 云端执行；事件来自 Slack/GitHub 等[G7] |
| 审批、Auto Review、Vault、Secure Form | C | 云侧安全服务；需账号[G8][G17][G20] |
| Apps/连接器/MCP/plugins | C | 第三方授权与云执行[G3][G19] |
| Team Bots / Shared Bots | C | 云端共享；本地 Bot 不可共享[G10][G18] |
| Cursor Cloud Agents | C | 云端编码代理[G19] |
| Google Workspace/Google Slides/Pages | C | 在线服务/云端产物[G2][G9] |
| 本地电脑执行 | C | 需显式允许；Agent 仍在云侧[G5][G11] |

---

## 4. OpenClaw

### 4.1 出品方、形态与版本

- **出品方/治理**：OpenClaw Foundation，独立 501(c)(3)，MIT 许可；无付费版、无托管服务；默认只做版本检查（可关闭）[O1][O11]。
- **形态**：自托管单 Gateway 进程；CLI/TUI、Web Control UI、macOS App、iOS/Android 节点；连接 WhatsApp、Telegram、Discord、Slack、Teams、iMessage、Matrix、Signal、Google Chat、Zalo 等聊天渠道；支持 macOS/Linux/WSL2 与 Windows PowerShell[O1]。
- **版本**：**v2026.12.15** 为官方发布索引当前最新（抓取于 2026-12-19）；官方 release 页未显示日期，第三方发布镜像标 2026-12-18[O2][O3][O4][O22]。
- **近期大版本**：v2026.11.10 引入 Deep Research、Knowledge 记忆插件、Browser handoff[O5]；v2026.12.15 引入运行中 steer 编码代理、本地模型下载、子代理最高 100 并发等[O3]。
- **名称历史**：Clawd（2025-11）→ Moltbot（2026-01-27）→ OpenClaw（官方博客 2026-01-29；Lore 写 2026-01-30，存在 1 天口径差异）[O12][O13]。

### 4.2 功能维度表

| 维度 | 现状与证据 | 判断 |
|---|---|---|
| **上下文与记忆** | 默认以工作区纯 Markdown 记忆：`USER.md`（稳定偏好）、`MEMORY.md`（长期事实/决策）、`memory/YYYY-MM-DD.md`（每日笔记）；模型只记得写盘内容，没有隐藏状态；用 SQLite 索引/FTS，语义检索可配嵌入提供方；提供 `memory_search`/`memory_get`；压缩前会触发“记忆冲刷”；支持从 Codex/Claude Code/Hermes 导入 Markdown 记忆；可在记忆里写“动作敏感边界”（批准、到期、交接、权限）[O6]。另有可选 `Knowledge` 记忆插件：把对话/会议/笔记变成带来源的本地 Markdown vault，可在 Control UI 浏览、在项目 Timeline 追踪、用 Git 检查点保留修订；`memory-wiki` 插件把知识编译成带证据/矛盾/时效的 wiki[O5][O15]。**Dreaming 已在 2026.12.15 后移除**[O6]。 | **本组最可审计的本地记忆架构**：明文、可编辑、可 diff、可 git、可删；检索/嵌入可选 B。代价是需用户维护与调参，不是开箱即用的自动记忆。 |
| **计划与任务** | 支持 `/goal` 目标（Home 面板显示目标/子代理/任务进度）、Standing Orders（永久运行指令，注入每个会话）、Automations；Tasks ledger 与 TaskFlow 已在 2026.11 文档中移除；旧 heartbeat 迁移为普通可编辑任务[O8]。未见独立手动 Plan 模式；以目标/子代理/自动化组织（未证实）[O3][O8]。 | 目标与常驻指令强，任务台账弱化；复杂任务通过子代理/自动化拆分。 |
| **会话生命周期** | Session 是基本单位；Gateway 是会话/路由/渠道连接的唯一事实源；默认 DM 共享主会话、每个群聊独立会话；支持 `/fork` 分叉当前会话、归档、compaction、上下文面板、会话搜索、跨渠道会话继续、团队共享会话（创建者/所有者/参与者）；子代理是独立 session，默认自动归档[O1][O3][O5][O9]。 | 生命周期完整且可多用户共享；但“一个 Gateway 一个信任域”，团队安全边界有限[O11]。 |
| **执行安全/权限/沙箱** | **默认不安全**：官方明确 sandbox 与 exec approvals 默认关闭；Gateway/node 宿主执行默认 `full`，沙盒宿主默认 `deny`；`tools.exec.mode` 支持 deny/allowlist/ask/auto/full；支持命令白名单、参数正则、安全 stdin 工具、`askFallback=deny`、MCP 工具授权、自动化 standing grants、移动端审批、渠道 `/approve`；安全审计 `security audit --deep`[O7][O11]。**架构**：受信 Gateway / 不可信执行（sandbox、node、cloud worker）；策略由代码执行，不靠 prompt；支持 Docker/Podman/OpenShell；原生插件进程内运行、不在沙箱内；一个 Gateway 是一个信任域[O11]。**浏览器**：独立 agent-only profile；Browser handoff 可暂停 agent 输入，人工接管登录/2FA/CAPTCHA，5 分钟无输入自动归还；`user` profile 通过 Chrome DevTools MCP 连接真实登录态[O5][O10]。 | 安全机制设计强，但**默认值不适合打开不可信网页/邮件**；需要主动硬化。原生插件不隔离、共享 Gateway 不隔离租户。 |
| **工具与扩展** | 工具覆盖 exec/process/terminal/code_execution、会话/子代理/目标、浏览器、Canvas、Deep Research、Diff、文件等；Skills 是 `SKILL.md` 指令包（AgentSkills 规范）；Plugins 可加工具、模型提供方、渠道、hook、技能包，来源包括 ClawHub/npm/git/本地目录/归档；MCP 既是 client 也是 server；A2A 1.0、ACP、OpenAI 兼容 API；支持插件 hooks、slash commands、`/learn` 等[O11][O18][O19][O21]。 | 本组扩展面最广，**插件/技能/MCP/hooks/子代理/ACP/Swarm** 都有；但“插件加载器 + ClawHub 市场”与 Work Harness 硬约束冲突。 |
| **代码工作流** | 支持把 Codex、Claude Code、GitHub Copilot、Antigravity 等 coding harness 作为插件/运行时，保留 OpenClaw 的渠道/会话/策略/状态；Managed worktrees 为任务创建独立 git 分支/checkout；`diffs` 插件把前后文本/patch 渲染成只读 Diff 工件（Canvas URL 或 PNG/PDF）；`apply_patch` 失败时提示相近行/最多十个候选；支持 live steer（运行中纠偏，2026.12.15）；ACP/Code Mode；安全审计与 PR 发布 broker[O3][O11][O16][O17]。 | 代码工作流成熟：**Worktree + Diff + 外部 harness + 运行中纠偏**；没有独立代码地图。 |
| **多代理与并行** | 多代理路由（按工作区/发送者隔离 session）；子代理默认独立 session、默认继承工具受限、可选 sandbox；支持嵌套深度 1/2、并发从默认 5 提到最高 100/父会话（2026.12.15）；子代理默认不获得 session/message 工具；支持 agent-to-agent send、Swarm、ACP 外部代理[O3][O9][O11]。 | 多代理治理成熟：隔离、深度、并发、工具拒绝、审批；但复杂度和 token 成本高。 |
| **自动化** | Automations 支持定时（interval/cron）、一次性、入站 webhook；Hooks 订阅 `/new`、`/reset`、`/stop`、压缩、Gateway 启动、消息流等生命周期；Standing Orders 注入所有会话；旧 heartbeat 迁移为可编辑任务；任务有独立调度/上下文/交付策略/历史，可持久化并在 Gateway 重启后恢复；Deep Research 任务可跨 Gateway 重启恢复，报告保留 7 天；自动化审批需要已连接审批端，否则拒绝[O5][O7][O8]。 | **本地可运行的持久自动化**是本组最强；但依赖 Gateway 常驻；外部事件/审批端仍是 C。 |
| **办公文档与交付物** | 未见原生 Word/Excel/PPT 套件；原生强项是 **Diff 工件（Canvas URL/PNG/PDF）**、PDF 附件预览/渲染、Canvas 交互式 HTML widgets、媒体处理；Office 类交付主要借 coding agents/CLI/技能/外部工具完成[O5][O11][O17]。 | 不是办公 Agent；是“研究/代码/自动化 + 通用文件/浏览器”的底座。若 Work Harness 要办公，OpenClaw 只能借架构，不能借交付物界面。 |
| **电脑/浏览器操作** | 独立 agent-only 浏览器 profile（Chrome/Brave/Edge/Chromium）；标签/点击/输入/拖拽/快照/截图/PDF/下载；Browser handoff；远程/托管浏览器；真实登录态通过 `user` profile/Chrome DevTools MCP 挂接；支持 macOS 节点与 Computer Use（Codex 插件路径）；移动节点；支持云端 worker 桌面 VNC 流（按文档）[O1][O5][O10][O11]。 | 浏览器能力强且安全路径清晰（隔离 profile + 人工接管）；跨平台“原生电脑操控”证据弱于浏览器，更多通过节点/Codex/桌面应用实现。 |
| **体验与本地化** | CLI/TUI/Control UI/macOS App/iOS/Android 节点；Windows PowerShell、macOS/Linux/WSL2；中/英文档与多语言设置；本地模型下载（Settings → Models，Ollama/llmman）；自动重试限流、上下文交接展示、健康/Doctor、备份/恢复；默认无 telemetry（版本检查可关）；MIT、无付费层[O1][O3][O11]。 | 自托管体验完整、可审计、可 BYO；但配置/运维门槛高，发布节奏快（单版本 2,925 PR），版本回归风险高[O3]。 |

### 4.3 关键特色（6 条）

1. **真正自托管、无中介**：一个 Gateway 连所有聊天渠道；任意模型；无托管服务；MIT/基金会治理；默认无 telemetry[O1][O11]。
2. **明文、可审计、可 Git 的记忆**：USER/MEMORY/每日笔记 + SQLite/FTS + 压缩前冲刷 + Knowledge/Memory Wiki；可导入 Codex/Claude 记忆[O6][O5][O15]。
3. **策略即代码的安全模型**：虽然默认关闭，但 deny/allowlist/ask/auto/full、命令绑定、参数正则、审批 fallback deny、审计、MCP/自动化授权、官方明确的“不可信执行 + 受信 Gateway”边界[O7][O11]。
4. **扩展与互操作**：Skills、plugins、MCP client/server、A2A、ACP、AgentSkills、OpenAI 兼容 API、hooks、slash、subagents、Swarm[O11][O18][O19]。
5. **代码工程**：Worktree、Diff、外部 coding harness（Codex/Claude/Antigravity/Copilot）、运行中 steer、PR/测试反馈[O3][O11][O16][O17]。
6. **持久自动化 + Deep Research**：定时/事件/一次性任务、重启恢复、报告 7 天；Deep Research 支持本地文档 + 引用/反方证据/未解问题[O5][O14]。

### 4.4 已知痛点/坑（4 条）

1. **默认配置对不可信输入不安全**。官方明说 sandboxing 与 exec approvals 默认关闭；默认宿主执行是 full；原生插件进程内运行不在沙箱；一个 Gateway 一个信任域；prompt injection 仍是行业难题[O7][O11][O12]。开箱即用适合单操作者，不适合直接读取不可信邮件/网页/PR。
2. **运维与配置复杂度高**。Node 版本要求、Gateway 后台服务、Windows 服务与 companion 差异、渠道配对、权限/插件/模型配置、安全审计；自动化依赖 Gateway 常驻；发布节奏快，配置/迁移与回归成本高[O1][O3][O7][O8]。
3. **供应链/扩展信任成本**。ClawHub 的扫描可能处于 pending/过期状态仍允许安装并给警告；安装不等于所有扫描完成；原生插件和社区 Skill 都可能执行代码[O11]。对 Work Harness 的“不做插件加载器/市场”而言，这不是可复用能力。
4. **产品对象变动快**。Tasks ledger/TaskFlow 被移除、heartbeat 迁移、Dreaming 在 2026.12.15 后移除；版本说明体量巨大（单版本 2,925 PR）[O3][O6][O8]。文档调研需锁定版本；工程上要避免把易变对象写进硬编码协议。

### 4.5 不依赖联网的核心功能清单（A/B/C）

OpenClaw 是本组唯一大量提供 A/B 的产品。A 表示机制可完全离线；实际 Agent 任务通常还需要 B（模型）。

| 能力 | 离线分类 | 说明 |
|---|---|---|
| 自托管 Gateway、Control UI、会话/队列/事件存储 | **A** | 本机 HTTP/WS；无托管服务；默认仅版本检查，可关[O1][O11] |
| Markdown 记忆文件 + SQLite/FTS + Git 检查点 | **A** | `USER.md`/`MEMORY.md`/daily + 索引；语义检索需嵌入模型，属 B[O6] |
| Knowledge/Memory Wiki 本地知识库 | **A/B** | 本地 Markdown vault、来源、Git 检查点、编译 wiki；编译/检索需模型时 B[O5][O15] |
| 自动任务调度器 + 运行历史 + 重启恢复 | **A** | 定时/一次性/webhook 调度在本机；任务执行需模型 B[O8] |
| exec 审批、allowlist、沙箱、安全审计、密钥引用 | **A** | 策略/审计本地执行；`auto` 复核需模型 B[O7][O11] |
| Managed Git worktree、Diff 工件、文件编辑 | **A** | 本地 Git/文件；编码 Agent 需模型 B[O16][O17] |
| Skills、hooks、slash 命令、插件 SDK 机制 | **A** | 本地文件/进程；执行需模型 B；第三方插件/ClawHub 安装属 C[O11][O18][O19] |
| 本地浏览器 profile、浏览器接管、用户 profile 挂接 | **A/B** | 浏览器控制链路本地；访问外部网页需网络，属 C 的在线部分[O10] |
| 本地/自备模型推理（Ollama/llmman/任意 BYO）、子代理、Deep Research | **B** | 模型走用户端点；自带检索/本地文档即可 B；Web/Google 托管研究属 C[O3][O14] |
| 记忆自动冲刷、自动复核、语义检索、Knowledge 编译 | **B** | 需模型或嵌入；无厂商云依赖[O6][O7] |
| 聊天渠道（WhatsApp/Telegram/Discord/Slack/Teams/...） | C | 第三方账号与网络；网关代码本地但功能在线[O1] |
| ClawHub/npm/git 插件与技能安装、Google 托管 Deep Research、远程浏览器/CDP、OpenClaw ID 远程访问、A2A 对端 | C | 在线注册/服务/中继[O1][O11] |
| 本地模型下载（Settings Pull） | **B/C** | 推理本地；首次拉取需模型仓库网络；不是厂商云依赖[O3] |
| OpenAI 兼容 Gateway API / MCP server | **A/B** | 本地服务；供本地客户端或其他 Agent 调用[O11] |

**A/B 结论**：OpenClaw 的“Gateway + 记忆 + 审批/沙箱 + 调度 + Worktree/Diff + 本地浏览器 + 自备/本地模型 + 子代理/Deep Research”可以组成一条完全不依赖厂商云的链；但消息渠道、ClawHub、Web 搜索、托管研究、远程访问都是 C。

---

## 5. 适合 Work Harness 借鉴的本地核心功能 Top 10

> 选取原则：可脱离厂商账号/厂商云运行；能直接提升任务成功率、可恢复性或安全性；与 Work Harness 的硬约束（不做插件加载器/插件市场、本地优先、BYO-Key、Windows 桌面）兼容。价值/成本为基于文档的判断，需用 50 任务基准确认。
> 表中“来源产品”只列主要启发来源；具体证据见各产品节。

| # | 功能（来源产品） | 借鉴要点 | 离线 | 预期价值 | 实现成本 | 与硬约束的冲突点 |
|---|---|---|---|---|---|---|
| 1 | **分级审批 + 沙箱 + 持久授权**（OpenClaw / WorkBuddy / Grok Bot） | 把“允许一次 / 始终允许 / 拒绝”做成可审计的审批对象；按命令、目录、网络、工具、MCP 服务、自动化任务分别授权；无人审批时拒绝；审批不撤销已完成动作；高风险动作独立于模型判断 | **A/B** | 高 | 高 | Windows 缺少开箱即用的强沙箱；不能依赖厂商云安全服务；审批 UI 必须本地；注意 Work Harness 当前 `autoApprove` 默认过松，必须先改为默认拒绝 |
| 2 | **结构化上下文压缩 + 溢出恢复**（OpenClaw / WorkBuddy / Manus Cascade） | 压缩前保留约束、结论、未完成项；记忆冲刷；把“历史裁剪”变成显式、可查看的操作；长会话超限时有降级路径而不是静默丢上下文或异常计费 | **B** | 高 | 中 | 无直接冲突；需避免像 WorkBuddy 5.13.2 那样“裁剪导致积分/行为异常”；本地无计费，但需防止裁剪后重复工作 |
| 3 | **分层持久记忆内核**（OpenClaw / WorkBuddy / Cue） | 用户偏好、项目规则、每日工作日志、长期事实分层；明文文件可查看/可编辑/可删除；项目级与全局级隔离；来源与信任标记；重要结论从日志提升到长期记忆 | **A/B** | 高 | 中 | 不引入厂商云记忆；用本地文件+本地索引；不要用“不可审计的 Dream/隐式记忆” |
| 4 | **目标模式 + 完成条件自检**（WorkBuddy / WorkBuddy Code / OpenClaw） | 为会话设定可验证目标；每轮结束检查条件；未满足则继续；失败时保留进度；与测试/文件/命令结果绑定 | **B** | 高 | 中 | 不依赖厂商云端 verifier；需本地验证命令与预算；防止无限循环/刷分；用户可中断 |
| 5 | **会话分叉 / 临时对话 / 检查点 / Diff 审阅**（WorkBuddy / WorkBuddy Code / OpenClaw） | 主任务进行中可开临时对话继承上下文；会话分支保留原线；文件改动可回退到检查点；diff 可视化并支持人工审阅；运行中可 steer | **A/B** | 高 | 中 | 无直接冲突；但 Git/长路径/Windows 文件锁要适配；不要引入云端分支同步 |
| 6 | **工具懒加载 + 数据化本地 Skills/斜杠**（Manus / OpenClaw / WorkBuddy） | 工具按任务阶段加载；Skill 只是 `SKILL.md` 指令/脚本，不做动态插件加载器；本地 Skills + 内置工具 + MCP 客户端白名单；工具目录的可见性、来源、权限、卸载可审计 | **A/B** | 高 | 中 | **与“不做插件加载器/插件市场”直接冲突**：只可做“本地 Skills 数据 + MCP + 内置工具”，不得引入 ClawHub/SkillHub/插件市场或运行时下载可执行插件 |
| 7 | **持久后台队列 + 定时/重试/运行史**（WorkBuddy / OpenClaw / Manus） | 任务队列落盘，重启恢复；定时/一次性/失败重试；每次运行有状态、日志、产物；并发上限；应用关闭/Windows 休眠后补跑策略明确；外部事件触发可选 | **A/B** | 高 | 中 | 不依赖厂商云定时器/Webhook；Windows 可用 Task Scheduler 或应用内调度；必须明确“没运行时不执行”的边界；审批在无人时默认拒绝 |
| 8 | **子代理治理**（OpenClaw / WorkBuddy / Cue） | 子代理独立会话、独立预算/超时；工具最小权限；默认不给 session/message 工具；限制并发/深度；子代理审批上报父级/用户；结果汇总与取消传播 | **B** | 中 | 中 | 不依赖云；但需限制本地资源；当前 Work Harness 子代理可递归、父 abort 不传播、L3 审批无人可见，必须先修治理再谈多代理 |
| 9 | **浏览器接管 + 可见电脑操作**（OpenClaw / WorkBuddy / Manus） | 独立 Agent 浏览器 profile；登录/验证码/2FA 时人工接管并自动归还；本地应用操作时画中画/可见窗口；敏感操作（支付/登录/删除）交还用户；黑名单/急停覆盖所有输入路径 | **A/B** | 高 | 高 | 不依赖浏览器扩展商店/云端浏览器；Windows UIA/DPI/IME/权限复杂；需把审批与急停做到所有路径；不能引入插件加载器 |
| 10 | **模板化办公交付物管线**（WorkBuddy / Manus / Grok Bot） | 本地 Office/LibreOffice 预览与编辑；PPT 模板套版、按往期文档套版；Word/Excel/PDF/表格/图表；产物卡片与预览；保留原件与版本；不支持/异常格式要显式降级；不依赖腾讯文档/云资料库 | **A/B** | 高 | 高 | 不依赖云端 Office；Windows COM 进程/文件锁/字体/高 DPI 适配成本高；需本地模板库；不要为了“在线协作”引入厂商云文档 |

### 5.1 与现有执行计划的对应关系

[执行进度.md](../执行进度.md) 已列出 Block 2 的对应项：安全分级（B2-01）、上下文压缩（B2-04）、子代理治理（B2-06）、工具懒加载（B2-07）、MCP 客户端（B2-08）、记忆内核（B2-10）、计划模式/任务分解（B2-11）、项目规则文件（B2-12）、会话分叉/回滚/diff（B2-13）、本地 Skills/斜杠/hooks（B2-14）、本地模型端点预设（B2-15）。本 Top 10 中：

- **直接对应 B2**：1、2、3、4、5、6、8。
- **对应 B3**：7（定时/后台/记忆/检索）、9（浏览器/Computer Use）、10（文档能力）。
- **基础配套（不计入 Top 10，但建议同步做）**：
  - **本地模型端点预设与连通校验/BYO**（B2-15）：OpenClaw 2026.12.15 的“Settings 拉取本地模型”与 WorkBuddy 的 OpenAI 兼容自定义端点提供两种 UX；Work Harness 应把本地模型发现、端点校验、失败回退做成第一等能力，而不是藏在设置里。
  - **MCP 客户端白名单**（B2-08）：MCP 是协议，不是插件市场；作为“不做插件加载器”的替代路径，应只允许用户显式配置的 MCP Server，并按工具级授权。
  - **项目规则文件**（B2-12）：OpenClaw `AGENTS.md`/`USER.md`、WorkBuddy `MEMORY.md` 的本地明文规则，是很低成本的“项目级对齐”能力。
  - **Deep Research（B3-03 候选）**：OpenClaw 2026.11.10 的 portable 引擎支持本地文档 + 引用 + 反方引文 + 未解问题；因 Web 搜索本身是 C，未入 Top 10，但本地文档模式可作为研究能力的优先落地路径。

### 5.2 建议落地顺序

1. **第一波（先修底线，再做增强）**：1（审批/沙箱默认拒绝）、2（上下文压缩不丢约束）、3（记忆文件/可删除）、4（目标+验证）。
2. **第二波（提升复杂任务成功率）**：6（工具懒加载 + 本地 Skills）、7（持久队列/定时）、5（分叉/检查点/Diff）、8（子代理治理）。
3. **第三波（高成本/高风险差异化）**：9（浏览器接管/电脑操作可见化）、10（Office 模板管线）。

> 注意：Work Harness 当前审计已指出 A1–A18 等安全缺口（未鉴权 API、路径穿越、SSRF、审批绕过、`autoApprove` 默认 true 等）。在实现 #1 之前，不建议先做 #9/#10 的规模化自动化；否则“本地能力”会放大漏洞。

---

## 6. 未证实 / 矛盾 / 后续核实点

1. **Manus 2.0 官方发布文章可访问性**：Manus 帮助中心确认 2.0 是当前版本，更新于 2026-12-13；2026-09-28 发布与“面向海外、国内筹备”来自上海证券报及 Manus Blog 索引，未拿到官方发布全文[M1][M13][M14]。
2. **Manus 的 Plan 模式、per-command 审批、子代理协议、原生 `.pptx/.xlsx` 输出**：公开资料未见，全为“未证实”。Cue 的 Memory/Dream 算法、可见性、编辑/删除方式同样未披露[M1][M9]。
3. **Cascade 的 23.2%/28.2%/32%**：官方自己标注为“一次测试配置”，不是整体平均；不能当 SLA 或普遍效果[M1]。
4. **WorkBuddy 版本日期**：更新日志与下载页对 5.13.0/5.13.1/5.13.2 存在 1–6 天差异；本报告采用更新日志日期，并记录下载页日期[W1][W3]。
5. **WorkBuddy 功能可用性**：目标模式、会话分支、跨助理用户记忆写进企业版 5.13.0 文档，个人版更新日志未列出；5.13.0 标 [灰度中]。本报告不把它们当成“个人版全量可用”[W1][W2]。
6. **WorkBuddy 纯离线能力**：自定义模型端点/本地模型已证实；但客户端登录、账号/积分、插件/连接器目录、云端同步是否可在完全断网下运行，未实测。因此只记为“条件性 B”，不记为 A。
7. **Grok Bot 出品方名称**：官方文档/条款现用 SpaceXSI；Grok Bot 仍是 Grok 产品线的一部分。本报告按委托口径称 xAI，并在正文保留现名[G6][G15]。
8. **Grok Bot 的 Team Bots 发布日期**：x.ai 新闻索引显示 2026-10-12；抓取到的 Team Bots 页面头部显示 2026-09-28，存在冲突，故正文不写死日期[G13]。
9. **Grok Bot 的原生 Office 输出**：Bot 支持 Word/Excel/PowerPoint 输入、Google Sheets/Slides 编辑；Grok 主产品的 Skills 可生成 .docx/PPT/Excel/PDF，但**不能直接等同于 Grok Bot**。本报告只对 Bot 已明确的 Google Workspace/Pages 做肯定描述[G2][G9][G14]。
10. **Grok Bot 的本地模型/自选模型**：未见 BYO 或本地模型配置文档；本报告按“全云”处理[G1][G11]。
11. **OpenClaw 最新版本日期**：官方发布索引给出版本号，不显示日期；GitHub release 正文也未显示日期；第三方镜像标 2026-12-18。本报告只写“截至 2026-12-19 最新 v2026.12.15”，并保留镜像日期[O2][O3][O4][O22]。
12. **OpenClaw 命名日期**：官方博客写 2026-01-29，Lore 写 2026-01-30；1 天差异，不影响功能判断[O12][O13]。
13. **OpenClaw 的 Office 套件**：未找到原生 Word/Excel/PPT 套件；其 Office 类交付依赖 coding agents/CLI/技能/外部工具。不能把“能生成文件”当成“原生 Office 编辑能力”。
14. **OpenClaw 默认安全**：官方明确 sandbox/approvals 默认关闭，且原生插件不沙箱；本报告把这一点列为痛点而不是“已解决”。任何将其引入 Work Harness 的方案，都必须以默认拒绝的本地策略重做。
15. **“痛点”来源限制**：本报告未做统一用户评论抽样/实测；“痛点”主要来自官方限制、更新日志中的高频修复、官方安全声明与少数媒体转述，不等于所有用户的真实体验。

---

## Sources

> 访问日期均为 **2026-12-19**；括号内为官方页面日期/更新日期或抓取时可见日期。

### Manus

- [M1] Manus Help Center — Manus 2.0 有哪些新变化？（帮助页更新 2026-12-13）— https://help.manus.im/zh-CN/articles/17190150-manus-2-0-%e6%9c%89%e5%93%aa%e4%ba%9b%e6%96%b0%e5%8f%98%e5%8c%96
- [M2] Manus Help Center — How can I use Manus Connectors?（2026-03-15）— https://help.manus.im/en/articles/12231777-how-can-i-use-manus-connectors
- [M3] Manus Help Center — How to Share and Use Skills in Manus?（2026-09-30）— https://help.manus.im/en/articles/14753565-how-to-share-and-use-skills-in-manus
- [M4] Manus Help Center — What can I do when I reach the knowledge base limit?（2025-12-08）— https://help.manus.im/en/articles/11813718-what-can-i-do-when-i-reach-the-knowledge-base-limit
- [M5] Manus Help Center — 如何从磁盘空间中删除文档？（临时任务沙盒说明）— https://help.manus.im/zh-CN/articles/11712020-%e5%a6%82%e4%bd%95%e4%bb%8e%e7%a3%81%e7%9b%98%e7%a9%ba%e9%97%b4%e4%b8%ad%e5%88%a0%e9%99%a4%e6%96%87%e6%a1%a3
- [M6] Manus Help Center — What is the current membership pricing for Manus?（2026-11-09）— https://help.manus.im/en/articles/11711111-what-is-the-current-membership-pricing-for-manus
- [M7] Manus Help Center — Is the environment configured separately for Team members? — https://help.manus.im/en/articles/11711793-is-the-environment-configured-separately-for-team-members
- [M8] Manus Help Center — Wer kann meine Aufgaben sehen?（任务可见性/团队所有者）— https://help.manus.im/de/articles/11711929-wer-kann-meine-aufgaben-sehen
- [M9] Apple App Store — Cue: Your Personal AI Agent（更新 2026-12-07）— https://apps.apple.com/ph/app/cue-your-personal-ai-agent/id6808613358
- [M10] Google Play — Cue: 你的个人 AI Agent（更新 2026-12-11）— https://play.google.com/store/apps/details?id=ai.manus.agents&hl=zh
- [M11] Manus Help Center — Come posso prendere il controllo del browser o di VS Code di Manus?（人工接管）— https://help.manus.im/it/articles/11711218-come-posso-prendere-il-controllo-del-browser-o-di-vs-code-di-manus
- [M12] Manus Help Center — 在 Slack 上与 Manus Agent 聊天：频道、私信和文件传输（交付格式）— https://help.manus.im/zh-CN/articles/14431752
- [M13] 上海证券报·中国证券网 — 恢复独立运营后 Manus 推出新产品（2026-09-29）— https://www.cnstock.com/commonDetail/796672
- [M14] Manus Blog — Less structure, more intelligence.（2026-09-28 “Introducing Manus 2.0”）— https://www.manus.im/blog

### WorkBuddy

- [W1] WorkBuddy 更新日志（当前最新 5.13.2，2026-12-17；含 4.6.0–5.13.2 全部条目）— https://www.workbuddy.cn/docs/workbuddy/Changelog
- [W2] WorkBuddy Enterprise — 5.13.0 版本（2026-12-09；更新 2026-12-18）— https://cloud.tencent.cn/document/product/1831/142274
- [W3] WorkBuddy — 历史版本下载（5.13.2 标 2026-12-18）— https://www.codebuddy.cn/docs/workbuddy/Download-History
- [W4] WorkBuddy — llms.txt（产品定位/三模式/能力概览）— https://www.workbuddy.cn/llms.txt
- [W5] WorkBuddy — Git 集成和并行开发（Worktree Task）— https://www.codebuddy.cn/docs/workbuddy/From-Beginner-to-Expert-Guide/Function-Description/Worktree-Task
- [W6] WorkBuddy — WorkBuddy Managed Agents：Harness 驱动的企业智能体（2026-04-09）— https://www.workbuddy.cn/blog/33
- [W7] 新华网 — 腾讯 WorkBuddy Code 5.0 发布 推出五大开发场景升级（2026-12-16）— http://www.news.cn/sci-tech/20261216/453eee61df0f4a9684d7c9e485f9cc07/c.html
- [W8] 搜狐/IT之家 — WorkBuddy上线电脑操控能力（2026-11-20，媒体报道）— http://biznews.sohu.com/a/1104258010_122135404

### Grok Bot

- [G1] xAI — Introducing Grok Bot（2026-08-10，Beta 发布/订阅范围）— https://x.ai/news/introducing-grok-bot
- [G2] Grok — Grok Bot changelog（当前最新 1.11.1，2026-12-11；73 个版本；含 1.10.x/1.11.x 细节）— https://grok.com/product/bot/changelog
- [G3] Grok Docs — Grok Bot overview — https://docs.grok.com/grok-bot/overview
- [G4] Grok Docs — Create and manage Bots（记忆与角色）— https://docs.grok.com/grok-bot/bots
- [G5] Grok Docs — Use the computer and apps（云电脑/本地执行/共享）— https://docs.grok.com/grok-bot/computer-and-apps
- [G6] Grok Docs — Security overview（隔离/信任边界）— https://docs.grok.com/grok-bot/security
- [G7] Grok Docs — Skills and routines（定时/事件触发）— https://docs.grok.com/grok-bot/skills-routines-and-automations
- [G8] Grok Docs — Approvals, security, and privacy（审批/边界）— https://docs.grok.com/grok-bot/approvals-security-and-privacy
- [G9] Grok Docs — Files and results（Office 输入/Sheets 编辑）— https://docs.grok.com/grok-bot/files-and-results
- [G10] Grok Docs — Team Bots — https://docs.grok.com/grok-bot/team-bots
- [G11] Grok Docs — FAQ（云电脑/共享/隐私/本地执行）— https://docs.grok.com/grok-bot/faq
- [G12] Grok Docs — Get started（平台）— https://docs.grok.com/grok-bot/get-started
- [G13] xAI — Team Bots: shared AI teammates that learn as they work — https://x.ai/news/team-bots
- [G14] xAI — Skills in web, iOS, and Android（Grok 主产品 Office 生成；非 Bot 链路）— https://x.ai/news/grok-skills
- [G15] SpaceXSI — X-Subscription Consumer Terms of Service（2026-10-27；SpaceX Super Intelligence LLC）— https://spacexsi.com/legal/x-subscription-terms-of-service
- [G16] xAI — News（2026-10-14 X Subscription；2026-10-12 等条目）— https://x.ai/news
- [G17] Grok Docs — Vault and secure sign-in — https://docs.grok.com/grok-bot/vault
- [G18] Grok Docs — Shared Bots — https://docs.grok.com/grok-bot/shared-bots
- [G19] Grok Docs — How Grok Bot Works（Cursor Cloud Agents/plugins/MCP）— https://docs.x.ai/grok-bot/how-grok-bot-works
- [G20] Grok Docs — Approvals and auto-review — https://docs.grok.com/grok-bot/security/approvals-and-auto-review

### OpenClaw

- [O1] OpenClaw Docs — Overview（自托管/渠道/平台）— https://docs.openclaw.ai/
- [O2] OpenClaw Docs — Release notes 索引（当前最新 v2026.12.15）— https://docs.openclaw.ai/releases
- [O3] OpenClaw Docs — v2026.12.15（steer/本地模型/子代理 100 等）— https://docs.openclaw.ai/releases/2026.12.15
- [O4] GitHub — openclaw/openclaw v2026.12.15 — https://github.com/openclaw/openclaw/releases/tag/v2026.12.15
- [O5] OpenClaw Docs — v2026.11.10（Deep Research/Knowledge/Browser handoff）— https://docs.openclaw.ai/releases/2026.11.10
- [O6] OpenClaw Docs — Memory overview — https://docs.openclaw.ai/concepts/memory
- [O7] OpenClaw Docs — Exec approvals — https://docs.openclaw.ai/tools/exec-approvals
- [O8] OpenClaw Docs — Automation — https://docs.openclaw.ai/automation
- [O9] OpenClaw Docs — Sub-agents — https://docs.openclaw.ai/tools/subagents
- [O10] OpenClaw Docs — Browser — https://docs.openclaw.ai/tools/browser
- [O11] OpenClaw Docs — Why OpenClaw — https://docs.openclaw.ai/start/why-openclaw
- [O12] OpenClaw Blog — Introducing OpenClaw — https://openclaw.ai/blog/introducing-openclaw
- [O13] OpenClaw Docs — Lore（命名日期）— https://docs.openclaw.ai/start/lore
- [O14] OpenClaw Docs — Deep Research — https://docs.openclaw.ai/tools/deep-research
- [O15] OpenClaw Docs — Memory Wiki — https://docs.openclaw.ai/zh-CN/plugins/memory-wiki
- [O16] OpenClaw Docs — Managed worktrees — https://docs.openclaw.ai/concepts/managed-worktrees
- [O17] OpenClaw Docs — Diffs — https://docs.openclaw.ai/tools/diffs
- [O18] OpenClaw Docs — Skills — https://docs.openclaw.ai/tools/skills
- [O19] OpenClaw Docs — Slash commands — https://docs.openclaw.ai/tools/slash-commands
- [O20] OpenClaw Docs — Provenance — https://docs.openclaw.ai/start/why-openclaw/provenance
- [O21] OpenClaw Docs — Tools overview — https://docs.openclaw.ai/tools
- [O22] openclaw-hub — v2026.12.15（第三方发布镜像，标 2026-12-18）— https://openclaw-hub.com/releases/v2026.12.15/
