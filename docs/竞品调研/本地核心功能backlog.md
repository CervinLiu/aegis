# 本地核心功能 backlog

> **汇总日期**：2026-12-19  
> **范围**：**只列离线 A/B 类、且尚未被 B2/B3 计划覆盖**的本地功能；共 20 项（L-01…L-20），按统一评分排序。  
> **输入**：4 份竞品原稿、[执行进度.md](../执行进度.md)、[执行说明计划.md](../../执行说明计划.md)  
> **硬约束**：不做插件加载器/插件市场、本地优先、BYO-Key、Windows 桌面、中文 GUI；uploads/ 原件只读、输出只写 workspace/；不碰云电脑、Cue、PTC（v1.0 后）、剪映自动化。  
> **配套**：[竞品功能总清单.md](竞品功能总清单.md)、[功能差距矩阵.md](功能差距矩阵.md)、[方法论与来源.md](方法论与来源.md)。

## 0. 边界、评分与排序

### 0.1 为什么只有 20 项

4 份原稿的 4 个 Top 10 里，大部分机制已经落在 Work Harness 的 B2/B3 计划内。本清单**不重复计算**这些项：

- **B2 已覆盖**：B2-01 沙箱权限分级、B2-02 工具并行、B2-03 自适应轮数、B2-04 结构化压缩、B2-05 checkpoint/续跑、B2-06 子代理治理、B2-07 工具懒加载、B2-08 MCP 客户端、B2-09 重试容错、B2-10 记忆内核、B2-11 计划/Todo、B2-12 项目规则、B2-13 分叉/回滚/diff、B2-14 本地 Skills/斜杠/hooks、B2-15 本地端点预设、B2-16 轨迹审计。
- **B3 已覆盖**：B3-01 代码工程、B3-02 文档能力、B3-03 信息获取、B3-04 媒体、B3-05 浏览器/CU、B3-06 记忆/检索/定时/统计/自检、B3-07 交互与文档；以及 13 项“宣称完成但未完成”（插队、CLI、插件系统改 MCP+Skills、长期记忆、密钥、权限面板、思考强度、窗口置顶、PPT 预览、.doc、xlsx 表头/冻结、真实测试）。
- **B1 已覆盖**：A1-A18、B1-B31、C1-C42 的修复（含审批默认拒绝、路径沙箱、急停全覆盖、SSRF/XSS、docx/pptx 保真、并发锁、定时/后台任务持久化等）。

因此，本清单只保留“**在 B2/B3 里找不到对应实现点**”的项。它们大多来自原稿中“B2/B3 只覆盖了粗粒度、没覆盖具体机制”的边界，例如：B2-01 没写 shell 子命令解析/工作区信任；B2-10 没写记忆治理/自动候选；B2-11 没写目标模式；B2-13 没写 worktree；B3-01 没写 repo map；B3-02 没写模板套版；B3-03 没写会话导出/搜索；B2-15 没写能力探测/离线模式；B2-14 没写“纠正→教训/技能”。

### 0.2 评分公式

沿用 [执行说明计划.md](../../执行说明计划.md) §8.2：

> **优先级得分 = 任务价值 × 缺失度 × 定位契合度 ÷（实现成本 × 风险）**

本清单把三项分子、两项分母都按 **高=3、中=2、低=1** 折算；分值只用于 Phase 4 排序，不替代 Gate A–E 门禁。

| 因子 | 高（3） | 中（2） | 低（1） |
|---|---|---|---|
| **任务价值** | 直接影响 50 任务验收的代码/文档/信息/安全主线 | 明显改善效率/可恢复性 | 锦上添花 |
| **缺失度** | 无对应机制/不在 B2/B3 | 有相邻机制/部分基础，或只计划了更粗的版本 | 已有/计划覆盖大部分，只差细节 |
| **定位契合** | 强化“本地优先、BYO-Key、Windows 桌面、中文办公、无插件市场” | 中性/可衔接 | 与定位有摩擦 |
| **实现成本** | 低（<3 人日、纯 JS/局部改动） | 中（3–8 人日、跨模块/Windows 适配） | 高（>8 人日、复杂 UI/平台适配） |
| **风险** | 低（无安全/数据/兼容风险） | 中（需测试/回退） | 高（安全/数据/平台/维护风险） |

**同分排序**：① 安全/数据类优先；② 对 50 任务价值更高；③ 成本更低；④ 与 B2/B3 衔接更紧。

### 0.3 排序总表（20 项）

| 排名 | 编号 | 功能 | 来源产品 | 离线 | 价值 | 缺失 | 契合 | 成本 | 风险 | 得分 | 批次 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | L-01 | 本地仓库地图 Repo Map | Aider、Continue、Roo Code | A/B | 高 | 高 | 高 | 中 | 低 | **13.5** | Top 10 |
| 2 | L-02 | 工作区信任与受限模式 | Kiro、Devin Desktop、Cline、Copilot CLI、WorkBuddy、Claude Code | A | 高 | 高 | 高 | 低 | 中 | **13.5** | Top 10 |
| 3 | L-04 | 只读角色子代理（Explore/Review/Research/Plan） | Amp、Cline、Goose、Letta、Gemini CLI、Claude Code | B | 高 | 中 | 高 | 中 | 低 | **9.0** | Top 10 |
| 4 | L-07 | 规格驱动任务契约（requirements/design/tasks + 依赖波次） | Kiro、Devin Playbooks | B | 高 | 高 | 中 | 中 | 低 | **9.0** | Top 10 |
| 5 | L-08 | 会话导出/导入、搜索与批量管理（含临时对话/归档） | Goose、DSH、Codex、Kiro、Claude Code、OpenClaw | A | 中 | 中 | 中 | 低 | 低 | **8.0** | Top 10 |
| 6 | L-16 | @ 引用文件/目录/URL 与上下文预算可视化 | Cursor、Trae、Continue、Cline、Claude Code、Amp | A/B | 中 | 中 | 中 | 低 | 低 | **8.0** | Top 10 |
| 7 | L-03 | 目标模式 + 可验证完成条件 + 自检/心跳/预算 | WorkBuddy、WorkBuddy Code、OpenClaw、Kiro Crew、Devin、Codex | B | 高 | 高 | 高 | 中 | 中 | **6.75** | Top 10 |
| 8 | L-05 | Git worktree 隔离 + 并行任务 | DSH、Claude Code、Cursor、Devin Local、Kiro Crew、Trae、Cline、Roo Code、OpenHands、Letta | A | 高 | 高 | 高 | 中 | 中 | **6.75** | Top 10 |
| 9 | L-09 | 本地模型按角色路由 | Continue、Cline、Goose、Letta、Aider | B | 中 | 中 | 高 | 中 | 低 | **6.0** | Top 10 |
| 10 | L-15 | 项目工作底稿/本地知识库 | Cursor Projects、Windsurf Spaces、Devin Knowledge、OpenClaw Knowledge/Memory Wiki | A/B | 中 | 中 | 高 | 中 | 低 | **6.0** | Top 10 |
| 11 | L-06 | 本地模型能力探测 + 离线模式 | Copilot CLI、Codex、Cline、Goose、DSH | B | 高 | 中 | 高 | 中 | 中 | **4.5** | 第二批 |
| 12 | L-11 | 审批对象化/持久授权与撤销 | OpenClaw、WorkBuddy、Codex、Claude Code、Copilot CLI、Grok Bot | A | 高 | 中 | 高 | 中 | 中 | **4.5** | 第二批 |
| 13 | L-10 | Office 模板化套版（PPT/Word） | WorkBuddy、Grok Bot、Manus | B | 高 | 高 | 高 | 高 | 中 | **4.5** | 第二批 |
| 14 | L-18 | 任务看板/依赖链 | Cline Kanban、Trae Agent Window、WorkBuddy、Kiro、Devin Bots | A/B | 中 | 中 | 中 | 中 | 低 | **4.0** | 第二批 |
| 15 | L-13 | 浏览器代理专用 profile + 站点策略 | OpenClaw、Devin Desktop、Kiro Crew | A | 中 | 高 | 高 | 中 | 高 | **3.0** | 第二批 |
| 16 | L-19 | 敏感凭据隔离输入 | Grok Bot、WorkBuddy、DSH | A | 中 | 中 | 高 | 中 | 高 | **3.0** | 第二批 |
| 17 | L-12 | 记忆治理与自动候选 | Kiro、Replit、Cursor、Claude Code、Codex、OpenClaw、Letta | A/B | 中 | 中 | 高 | 中 | 高 | **3.0** | 第二批 |
| 18 | L-14 | 纠正→教训/技能沉淀 | Kiro Crew、Devin Knowledge/Playbooks、Kiro Memory | B | 中 | 中 | 高 | 高 | 中 | **3.0** | 后置 |
| 19 | L-20 | 多代理团队任务板 | Claude Code、DSH、Cline、OpenHands、WorkBuddy、Kiro Crew、Trae、Devin、Manus Cue | B | 中 | 高 | 中 | 高 | 中 | **2.0** | 后置 |
| 20 | L-17 | 本地语义代码索引 | Roo Code、Continue、Kiro Crew、Letta、Cursor | B | 中 | 中 | 中 | 高 | 中 | **1.33** | 后置 |

> 关于 L-06/L-10/L-11 排在 Top 10 之后：不是价值不高，而是公式里成本/风险的分母更大。建议在 Phase 4 后半或 Phase 5 作为“第二批”排入；**L-06 是 BYO 底座的一部分，若 Phase 4 有余量应优先于其他 backlog 项**。

---

## 1. 完整清单（20 项）

> 每项包含：编号、功能名、来源产品、做什么、为什么值得（对应哪类验收任务）、离线分级、价值/成本/风险、验收标准、建议实现位置。评分见 §0.3。

### L-01 本地仓库地图（Repo Map）

- **来源产品**：Aider（repo map）、Continue（`view_repo_map`/代码库工具）、Roo Code（Tree-sitter + 嵌入 + 本地 Qdrant）。
- **做什么**：用 Tree-sitter/纯 JS 解析提取文件/类/函数/方法签名与引用关系，按 token 预算生成结构化仓库地图；支持增量缓存、忽略 `.gitignore`/`node_modules`/二进制；先做“结构地图”，语义嵌入排序作为可选。与现有 read/glob/grep/搜索互补，不把整仓塞进上下文。
- **为什么值得**：代码类 50 任务（20 文件修 bug、TS 错误修复、重命名 30 处、大仓理解）需要先看全仓结构，减少盲搜/漏读/token 浪费；Aider/Continue/Roo 都证明 repo map 是低成本高杠杆。
- **离线分级**：A（结构化地图）；若启用本地嵌入语义排序为 B。
- **价值/成本/风险**：高 / 中 / 低。
- **验收标准（可测试）**：
  1. `repo_map` 返回文件→符号→签名/引用，受可配置 token 预算限制；覆盖 TS/JS/TSX/JSX/Python 及混合仓库。
  2. 1000 文件 fixture：首次生成可接受；无变更走缓存；改/删文件只增量更新；`node_modules/.git/uploads` 与二进制被忽略。
  3. Windows 路径/中文/GBK 文件名正常；不泄露绝对路径/密钥；不访问网络。
  4. 若启用语义排序：只使用用户配置的本地嵌入端点；失败时回退到结构地图并**显式提示**，不静默用云端。
- **建议实现位置**：`server/p0/repomap.js`（新）；`server/tools/code.js` 注册 `repo_map` 工具；`server/agent.js` 上下文注入/按需调用；`server/config.js` 配置；`tests/repomap.test.js`；`public/app.js` 可选显示/刷新。

### L-02 工作区信任与受限模式

- **来源产品**：Kiro（Workspace Trust）、Devin Desktop（Restricted Mode）、Cline（未信任目录先询问）、Copilot CLI（trusted workspace）、WorkBuddy（首次打开含开发配置的工作区增加信任确认）、Claude Code（工作区信任）。
- **做什么**：工作区默认“未信任”；首次打开含本地规则/skills/hooks/MCP/开发脚本的目录要求确认。未信任时**不加载**本地规则/skills/hooks/MCP server，不自动执行本地脚本，shell 逐次询问；显示“受限模式”；可显式信任/撤销；信任记录绑定真实路径与关键文件哈希；与 B2-12/B2-14/B2-08/B2-01 联动。
- **为什么值得**：防“打开恶意仓库/下载目录即被 prompt injection/自动执行”；是 B2-12/B2-14/B2-08 的安全前置。对应安全用例：A3/A4/A5/A8 及 B1-03/B2-14 的信任边界。
- **离线分级**：A。
- **价值/成本/风险**：高 / 低 / 中。
- **验收标准（可测试）**：
  1. 未信任工作区：`AGENTS.md`/`CLAUDE.md`/`.dsh/skills`/hooks/MCP 配置不加载；本地脚本/自动执行禁用；UI 显示受限状态；相关 API 必须带 token，不能用 `?path=`/Origin 绕过。
  2. 首次打开弹确认；“信任”持久化；“撤销信任”立即回到受限；父目录信任不自动继承子目录；符号链接/`..` 路径规范化。
  3. 测试：恶意 `AGENTS.md`/hook fixture 在未信任时不进入系统提示/不执行；信任后加载；撤销后不加载；跨会话/API 绕过被拒。
- **建议实现位置**：`server/workspace.js`（信任状态/存储）、`server/config.js`、`server/index.js`（API+鉴权）、`server/p0/approvals.js`（门禁）、`server/agent.js` 与 `server/tools/*`（加载/执行前检查）、`public/app.js`（提示/状态/撤销）。

### L-03 目标模式 + 可验证完成条件 + 自检/心跳/预算

- **来源产品**：WorkBuddy（目标模式，企业版 5.13.0 文档）、WorkBuddy Code 5.0（Goal）、OpenClaw（`/goal`）、Kiro Crew（Goals/Milestones/Heartbeat/goal check-ins）、Devin（Outcomes & Budgets）、Codex（goals/自动 goal turns）。
- **做什么**：会话级目标 = 自然语言目标 + 一组可验证条件（命令退出码、测试通过、文件存在/包含、正则等）+ 预算（轮数/token/时长/并发）+ 心跳/检查点。每轮结束本地自检；未满足则继续，满足则停止并给证据；失败保留进度；用户可中断；目标持久化并在重启后续跑；与 B2-03 自适应轮数、B2-05 续跑、B2-11 计划/todo 联动。
- **为什么值得**：长任务最容易“看起来做完”。目标+可验证条件直接提升 50 任务中长任务/多步骤修复/文档生成的收敛率；Kiro Crew、Devin Outcomes、WorkBuddy Code 都在往这个方向走。
- **离线分级**：B。
- **价值/成本/风险**：高 / 中 / 中。
- **验收标准（可测试）**：
  1. 目标含条件；每轮自检；满足即停；预算到上限即停；用户中断即停；无无限循环；无“只靠模型自述完成”。
  2. 验证命令走审批/权限（B1-03/B2-01），不自动执行危险命令；条件结果落库/落会话；失败条件作为下一轮上下文。
  3. 重启后目标/条件/进度可恢复；报告包含“达成/未达成 + 证据 + 花费（轮数/token/时长）”。
  4. 测试：mock 验证器通过/失败；3 轮循环；预算超限；中断；审批；重启；无限循环护栏。
- **建议实现位置**：`server/agent.js`（回合结束/自检钩子）、`server/p0/goal.js`（新）、`server/p0/approvals.js`（验证命令审批）、`server/p0/tasks.js`、`server/index.js`、`public/app.js`。

### L-04 只读角色子代理（Explore / Review / Research / Plan）

- **来源产品**：Amp（Task 子代理内置 Search/Research/Review/Plan）、Cline（最多 5 个并行子代理）、Goose（最多 5 个并发）、Letta（Task 子代理 + Claude Code/Codex workers）、Gemini CLI（独立上下文子代理）、Claude Code（Explore 子代理）。
- **做什么**：内置固定角色，不开放“自定义子代理插件加载器”：Explore（只读探查）、Review（只读评审变更/代码）、Research（本地文档/代码检索，可选联网仅走 B3-03 已批通道）、Plan（只读调研并产出计划，写计划文件除外）。独立上下文、只读工具集、返回摘要 + 证据（文件/行/命令）、父代理保留决策权；子代理审批上送父会话；与 B2-06 的深度/并发/取消/超时治理联动。
- **为什么值得**：大范围阅读/评审/计划/研究最费主上下文；只读角色能显著提升长任务成功率并降低“边读边改”的风险。Amp/Cline/Goose 的实践说明固定角色比“无限 spawn”可控。
- **离线分级**：B。
- **价值/成本/风险**：高 / 中 / 低。
- **验收标准（可测试）**：
  1. 角色工具集在 `executeTool` 层强制：Review 不能写/删/执行写命令；Explore 不能执行写命令；Plan 只可写计划文件；越权被拒并记录；**不能只靠提示词**。
  2. 每个子代理独立上下文；返回结构 `{summary, findings, evidence, files}`；超过 token 上限截断并提示；取消/超时生效；并发不超过 B2-06 上限。
  3. 无插件加载器、无自定义角色上传、无递归/深度超限；审批事件转发到父会话/用户。
  4. 测试：角色越权、摘要长度、取消、并发、审批、递归、本地模型 mock。
- **建议实现位置**：`server/tools/subagent.js`（现有入口）、`server/agent.js`（spawn/汇总/审批）、`server/subagent-roles.js`（新，静态角色表）、`server/p0/approvals.js`、`public/app.js`（角色选择/状态显示）。

### L-05 Git worktree 隔离 + 并行任务

- **来源产品**：DSH（worktree）、Claude Code（worktree 隔离）、Cursor（`/worktree`、Agents Window）、Devin Local（本地/远程 SSH/WSL worktree）、Kiro Crew（每 Bot 独立 working tree/branch）、Trae（worktree）、Cline Kanban（每卡临时 worktree + 依赖链 + auto-commit）、Roo Code（每 worktree 独立 VS Code 窗口 + `.worktreeinclude`）、OpenHands（子对话 worktree）、Letta（worktrees）。
- **做什么**：每个并行/长任务一个 worktree（独立分支/目录）；会话绑定 worktree；主工作区在用户接受前不被改；支持 list/switch/diff/merge/accept/discard/cleanup；worktree 生命周期与任务/会话绑定；Windows 长路径/文件锁/CRLF/符号链接处理；非 Git 工作区明确降级（用 B2-13 快照或明确拒绝）；worktree 不是安全边界。
- **为什么值得**：并行任务最怕互相踩文件；worktree 是“隔离 + 可审阅 + 可回滚”的低成本方案。代码类 50 任务与多文件重构直接受益。
- **离线分级**：A。
- **价值/成本/风险**：高 / 中 / 中。
- **验收标准（可测试）**：
  1. `git worktree` 创建/绑定/列出/切换/合并/丢弃/清理；创建后主工作区无改动，直到用户 accept；关闭会话可清理或保留（按策略）。
  2. 两个并行任务修改同一文件不互相覆盖；每个任务 diff 独立；合并不丢改动；冲突给出明确提示。
  3. Windows 长路径/文件锁/CRLF 有处理或明确报错；Git 未安装/非 Git 仓库返回明确说明，不假装 worktree。
  4. 测试：并行会话、清理、diff、非 Git 回退、Windows 路径 mock/真机清单。
- **建议实现位置**：`server/p0/worktree.js`（新）、`server/tools/code.js`（依赖 B3-01 git 工具）、`server/index.js`、`server/p0/tasks.js`、`public/app.js`。

### L-06 本地模型能力探测 + 离线模式

- **来源产品**：Codex（`--oss`/自定义 provider）、Copilot CLI（BYOK + `COPILOT_OFFLINE=true`）、Cline（本地模型向导/硬件检测）、Goose（`local-models`）、DSH（自定义模型 API）、Letta（Ollama/LM Studio/llama.cpp）。
- **做什么**：对本地/OpenAI 兼容端点做能力探测：是否支持工具调用、流式、上下文长度、视觉、嵌入；设置页展示能力与降级；`offlineMode` 显式阻断版本检查/遥测/远程 MCP/云搜索并提示；检测 Ollama/LM Studio 并引导（不捆绑运行时）；**绝不静默回退到厂商模型**。
- **为什么值得**：BYO/本地是底座；最怕“配置成功但工具调用/流式/上下文不够”的静默失败。Copilot CLI 的 `COPILOT_OFFLINE` 与 Codex `--oss` 都说明“离线开关 + 不自作主张切云”是必要设计。
- **离线分级**：B。
- **价值/成本/风险**：高 / 中 / 中。
- **验收标准（可测试）**：
  1. 探测 mock 端点的 tools/stream/context/vision/embed；失败给出可读原因；不静默切云；配置保存后可见。
  2. 离线模式：版本检查/遥测/远程 MCP/云搜索被阻断；UI/自检显示当前状态；不阻止本地文件/本地模型调用。
  3. 上下文长度不足时显式警告/降级；工具调用不支持时禁用相关工具并提示；不泄露 Key。
  4. 测试：mock Ollama/OpenAI 兼容 endpoint；断网模拟；不支持能力的降级；自检。
- **建议实现位置**：`server/llm.js`、`server/config.js`、`server/p0/selfcheck.js`、`server/index.js`、`public/app.js`。

### L-07 规格驱动任务契约（requirements / design / tasks + 依赖波次）

- **来源产品**：Kiro（Feature/Bugfix/Quick Spec；requirements.md / design.md / tasks.md；用户故事+验收标准；依赖图与波次；属性测试）、Devin（Playbooks 可视为轻量版）。
- **做什么**：在工作区 `specs/<name>/` 生成 `requirements.md`（用户故事+验收标准）、`design.md`（架构/时序/约束）、`tasks.md`（离散任务+依赖）；支持 Bugfix 变体；任务按依赖分波次，同波次可并行；用户可编辑/批准；小任务 Quick Spec 或直接跳过；与 B2-11 todo、B2-05 续跑、B2-13 快照联动。
- **为什么值得**：大任务的需求/设计/任务成为可审阅、可追踪的工作单元；Kiro 把它做成“计划即工作单元”。对多文件重构、报告/文档项目、50 任务的复杂任务有用。
- **离线分级**：B（Spec 文件本身 A）。
- **价值/成本/风险**：高 / 中 / 低。
- **验收标准（可测试）**：
  1. 生成三份文件并校验必需章节/字段；任务有 ID/依赖；用户可编辑/批准；批准后才执行。
  2. 5 任务 fixture：同波次并行、跨波次串行、阻塞任务报告；重启后续跑；改依赖后重新分波次。
  3. 简单修复可 Quick Spec/跳过；不强迫所有任务走三段式；不引入云端 spec 服务。
  4. 测试：解析/校验、依赖顺序、并行波次、续跑、小任务跳过、非法 spec 拒绝。
- **建议实现位置**：`server/p0/spec.js`（新）、`server/p0/tasks.js`、`server/agent.js`、`server/workspace.js`、`public/app.js`。

### L-08 会话导出/导入、搜索与批量管理（含临时对话/归档）

- **来源产品**：Goose（导出 Markdown/JSON/YAML、session fork/edit）、DSH（会话搜索/归档/已读未读）、Codex（threads/resume）、Kiro（`/sessions`、`kiro-cli kmux`）、Claude Code（resume history）、OpenClaw（会话搜索/归档）、WorkBuddy（临时对话/会话分支，作为临时对话参考）。
- **做什么**：会话导出 Markdown/JSON（含消息、工具调用、审批、结果、时间线；自动脱敏 Key/密码/Token）；导入为新会话（不重放工具）；跨会话搜索（文本/工具名/文件/命令）；批量归档/删除；临时对话（继承主上下文/工作文件、关闭即消失，可选）；不改工作区文件。
- **为什么值得**：审计/复现/从失败会话继续；50 任务的复现、报告、排障；Goose/DSH 都证明“会话是资产”。低成本、低风险。
- **离线分级**：A。
- **价值/成本/风险**：中 / 低 / 低。
- **验收标准（可测试）**：
  1. 导出→导入 roundtrip 保留消息/工具调用/审批/时间线；敏感字段脱敏；导入生成新 ID，不执行旧工具。
  2. 100 会话 fixture 搜索可过滤（文本/工具/文件/日期），结果带片段；索引与保存同步。
  3. 批量归档/删除只影响会话，不删工作区文件；临时对话符合“关闭即消失/不污染主会话”。
  4. 测试：roundtrip、脱敏、搜索、归档、临时对话、无工作区副作用。
- **建议实现位置**：`server/index.js`、`server/p0/search.js`、`server/agent.js`、`server/util.js`（脱敏）、`public/app.js`。

### L-09 本地模型按角色路由

- **来源产品**：Continue（`config.yaml` 按 chat/autocomplete/edit/apply/embed/rerank 角色）、Cline（本地模型向导）、Goose（本地模型）、Letta（Ollama/LM Studio/llama.cpp）、Aider（不同模型/端点）。
- **做什么**：配置 `chat / summary / edit / apply / embed / vision` 等角色到不同本地/兼容端点；每个角色做能力校验（工具/流式/上下文/视觉/嵌入）；无配置时明确报错或回退到显式配置的 `default`；不静默切云；与 B2-15 端点预设、B2-10 记忆搜索、B3-03 embedding 联动。
- **为什么值得**：本地模型各有所长；聊天用大模型、摘要用便宜模型、嵌入/视觉用专用模型，能控成本/延迟并避免“视觉请求发给纯文本模型”。Continue/Cline 的按角色配置是成熟做法。
- **离线分级**：B。
- **价值/成本/风险**：中 / 中 / 低。
- **验收标准（可测试）**：
  1. 角色映射配置生效；每个角色调用对应端点；缺角色时显式错误/回退到显式 default，不切云。
  2. 每个角色的能力检查；chat/summary/embed/vision 用不同 mock 端点测试；embedding 维度/格式正确。
  3. UI 显示当前映射与能力；Key 脱敏；离线模式不阻止本地角色。
  4. 测试：多 mock 端点、缺角色、能力不匹配、无云回退。
- **建议实现位置**：`server/llm.js`、`server/config.js`、`server/p0/memory.js`（B2-10）、`public/app.js`。

### L-10 Office 模板化套版（PPT / Word）

- **来源产品**：WorkBuddy（上传文档/PPT 模板自动套版；按模板或往期文档套版）、Grok Bot（Google Slides 从 PDF/图片/HTML/参考生成新 deck，C 类）、Manus Studio（项目/模板，C 类）。
- **做什么**：导入本地 `.pptx`/`.docx` 模板；解析母版/版式/主题/占位符；用结构化内容填充标题/正文/表格/图片/图表；保留模板样式/字体/图片；生成后做 OOXML 合法性校验；缺占位符/溢出不静默截断；保留原件；可选按往期文档套版；优先本地库/OOXML，不依赖云 Office。
- **为什么值得**：中文办公交付“像样”的关键；WorkBuddy 最强办公能力之一；Work Harness 的“中文办公保真”niche 需要模板复用，减少排版返工。对应 PPT/Word/报告验收。
- **离线分级**：B。
- **价值/成本/风险**：高 / 高 / 中。
- **验收标准（可测试）**：
  1. 3 个模板（封面/目录/内容）填充正确；样式/字体/图片/母版保留；缺占位符有明确提示；输出 OOXML 校验通过、可用 LibreOffice/Office 打开。
  2. 超长文本/表格溢出显式警告，不静默截断；原件不被修改；保留版本。
  3. 测试：模板 fixture、占位符缺失、图片/表格、字体、LO/XML 校验；Windows COM 可选路径。
- **建议实现位置**：`server/p0/office-templates.js`（新）、`server/pptx.js`、`server/docx-build.js`、`server/p0/doc-edit.js`、`public/app.js`。

### L-11 审批对象化/持久授权与撤销

- **来源产品**：OpenClaw（exec approvals：deny/allowlist/ask/auto/full、standing grants、移动端审批）、WorkBuddy（高风险命令审批、命令确认卡片、批量删除“本次会话始终允许”、目录写保护）、Codex（approvals reviewer/Guardian）、Claude Code（permissions）、Copilot CLI（hooks 阻断）、Grok Bot（Auto Review/Always allow/Allow once/Deny，C 类机制）。
- **做什么**：审批对象 = 工具/命令/路径/网络/MCP/自动化作用域 + 会话绑定 + TTL + 使用次数 + 创建者；支持 Always allow / Allow once / Deny；授权清单 UI、到期/撤销；无人时默认拒绝；高风险工具不可持久化；审批/使用/撤销入审计；与 B2-01 权限矩阵、B1-03 默认拒绝联动。
- **为什么值得**：减少“每步都问”的疲劳，同时保持可控/可审计；长任务与自动化必须有持久授权，但不能变成永久放行。OpenClaw/WorkBuddy/Grok 的“对象化审批”是共识。
- **离线分级**：A。
- **价值/成本/风险**：高 / 中 / 中。
- **验收标准（可测试）**：
  1. grant 有 scope/会话绑定/TTL；跨会话不可用；到期/撤销立即失效；危险工具不可 Always allow（只能一次/每次询问）。
  2. 授权/使用/撤销全审计；UI 可见；API 需 token；不能通过路径/命令变体绕过。
  3. 测试：跨会话批准被拒、TTL 到期、撤销、危险工具拒绝、变体绕过、无人时拒绝。
- **建议实现位置**：`server/p0/approvals.js`、`server/workspace.js`、`server/index.js`、`public/app.js`。

### L-12 记忆治理与自动候选

- **来源产品**：Kiro（Memory：按使用频率排序、上限替换、导入/导出）、Replit（Memories：opt-in、可查看/编辑/关闭、默认私密）、Cursor（Memories 审批）、Claude Code（auto memory）、Codex（本地 memories）、OpenClaw（记忆来源/冲刷/可删）、Letta（reflection/sleep-time、archival memory）。
- **做什么**：记忆条目带来源/置信度/范围（user/project）/时间/标签；自动候选（回合结束/压缩后/用户纠正）进入待审；用户批准/拒绝；上限/频率/LRU 淘汰；导入/导出；删除传播到检索；防 prompt pollution/投毒；不自动把一次性教训升级为全局规则；与 B2-10 记忆内核联动。
- **为什么值得**：长期任务需要偏好/教训，但“自动记忆”最容易污染上下文/固化错误。B2-10 只覆盖 write/search/UI，治理与候选审核是缺口。
- **离线分级**：A/B。
- **价值/成本/风险**：中 / 中 / 高。
- **验收标准（可测试）**：
  1. 候选 inbox；批准/拒绝；来源/范围/置信度；上限与淘汰；导入/导出；删除后搜索不到。
  2. 记忆文本不能覆盖系统提示/审批/权限；不能自动全局提升；恶意文本/指令注入被标注/隔离。
  3. 100 条 fixture：上限淘汰、LRU/使用频率、删除、导入；测试提示注入与错误记忆。
- **建议实现位置**：`server/p0/memory.js`（B2-10）、`server/agent.js`、`server/p0/search.js`、`public/app.js`。

### L-13 浏览器代理专用 profile + 站点策略

- **来源产品**：OpenClaw（独立 agent-only profile、Browser handoff、`user` profile 通过 CDP）、Devin Desktop（Browser tab、站点管控）、Kiro Crew（浏览器默认可访问私有网络——**反例**）。
- **做什么**：独立 agent profile（不与用户主 profile 共享 cookie/登录态）；私网/回环默认拒绝；站点 allow/deny 列表；私有网络需显式开启（默认关）；人工接管登录/2FA/CAPTCHA；与 B3-05、B1-06 SSRF 联动；不依赖浏览器扩展商店/云端浏览器。
- **为什么值得**：浏览器是最高危执行面；防用用户登录态访问内网、防页面注入；Kiro Crew 的“默认私网可访问”正好说明默认值多重要。
- **离线分级**：A。
- **价值/成本/风险**：中 / 中 / 高。
- **验收标准（可测试）**：
  1. agent profile 与用户 profile cookie/存储隔离；用户 cookie 不可读；站点 allow/deny 生效；loopback/私网默认拒绝，显式开启才放行。
  2. 人工接管/敏感步骤不自动输入；测试拦截记录；不安装扩展商店插件。
  3. 测试：cookie 隔离、私网拒绝、白名单、手动接管、禁用路径。
- **建议实现位置**：`server/tools/browser.js`、`server/browser-bridge.js`、`server/config.js`、`public/app.js`。

### L-14 纠正→教训/技能沉淀

- **来源产品**：Kiro Crew（纠正保存为 lesson；反复模式可变成可复用 skill；lesson_origin_gate）、Devin（Knowledge/Playbooks）、Kiro Memory（review 评论塑造下一次变更）。
- **做什么**：用户纠正/失败复盘/成功路径 → 候选 lesson；用户显式审核；可编辑/版本/回滚；可升级为本地 Skills 或规则；默认不自动全局生效；防投毒/错误规范固化；与 B2-14（Skills）/B2-10（记忆）联动。
- **为什么值得**：把“这次纠正”变成“下次不犯”，提升长期任务一致性；但必须可治理，否则会越学越偏。
- **离线分级**：B。
- **价值/成本/风险**：中 / 高 / 中。
- **验收标准（可测试）**：
  1. 从纠正生成候选；审核；生效影响后续提示/技能；版本/回滚；不自动全局提升。
  2. 恶意 lesson 不能覆盖系统提示/审批；范围（项目/用户）正确；可删除。
  3. 测试：候选→批准→生效、回滚、范围、注入、删除。
- **建议实现位置**：`server/p0/lessons.js`（新）、`server/agent.js`、`server/p0/memory.js`、`public/app.js`。

### L-15 项目工作底稿/本地知识库

- **来源产品**：Cursor Projects（共享上下文文件）、Windsurf Spaces（会话/PR/文件/上下文编组）、Devin Knowledge（组织/代码库知识）、OpenClaw Knowledge/Memory Wiki（带来源的本地 Markdown vault）。
- **做什么**：每项目一组本地 Markdown/JSON：研究结论、计划、约束、测试方法、偏好、来源；Agent 读取并在完成时增量写回；人类可编辑；可选 Git；来源/引用；与 B2-10 记忆、B2-12 规则、B3-03 检索联动；不云端同步；避免敏感信息。
- **为什么值得**：项目级“工作底稿”比一次性对话更稳；研究/文档/重构类 50 任务跨会话续接；Cursor Projects/OpenClaw Knowledge 都证明这是“项目上下文”的落点。
- **离线分级**：A/B。
- **价值/成本/风险**：中 / 中 / 低。
- **验收标准（可测试）**：
  1. 项目内 create/read/append/编辑；带来源链接；人类修改后 Agent 能读；可选 Git；不写项目外。
  2. 与搜索/记忆/规则不冲突；敏感文件过滤；冲突/覆盖有提示。
  3. 测试：读写、追加、来源、搜索、污染/敏感文件、无云。
- **建议实现位置**：`server/p0/knowledge.js`（新）、`server/workspace.js`、`server/p0/search.js`、`public/app.js`。

### L-16 @ 引用文件/目录/URL 与上下文预算可视化

- **来源产品**：Cursor（上下文引用）、Trae（`#` 引用文件/文件夹/文档/规则/历史对话）、Continue（`@` 上下文提供者）、Cline（`@`）、Claude Code（`@`）、Amp（`Read Thread`）。
- **做什么**：支持 `@file`/`@dir`/`@url`/`@session` 引用，解析为内容或摘要并估算 token；每轮上下文预算条；超限警告/显式截断；不把整仓/整文件塞入；与 B2-04 压缩、B2-07 工具懒加载、B3-03 检索联动。
- **为什么值得**：精确喂上下文、减少 token 浪费与“该读的没读”；大仓/长文档/研究任务直接受益；实现成本低。
- **离线分级**：A/B（URL 为 C 可选）。
- **价值/成本/风险**：中 / 低 / 低。
- **验收标准（可测试）**：
  1. `@file`/`@dir` 解析（glob/忽略规则）；URL 仅在 B3-03 已批通道；token 估算；预算条显示；超限前后提示。
  2. 大文件截断有显式标记/摘要；不静默丢；路径穿越/敏感文件被拒。
  3. 测试：路径解析、目录、忽略、token 估算、超限、敏感文件。
- **建议实现位置**：`server/agent.js`、`server/util.js`、`server/p0/repomap.js`（可选）、`public/app.js`。

### L-17 本地语义代码索引

- **来源产品**：Roo Code（Tree-sitter + Ollama 嵌入 + 本地 Qdrant，可全离线）、Continue（代码库工具）、Kiro Crew（本地嵌入）、Letta（archival memory）、Cursor（语义索引/会话搜索）。
- **做什么**：本地嵌入 + 代码块/文件级索引；增量更新；代码搜索（文件/行/片段）；与 repo map 互补；默认 opt-in；尽量不强制外部向量库（可 SQLite/本地文件）；本地嵌入不可用时降级到关键词/repo map，不静默用云端。
- **为什么值得**：大仓语义检索是 repo map 的互补；但成本高，放在后置。Roo 证明可全离线，但依赖 Qdrant/嵌入 provider。
- **离线分级**：B。
- **价值/成本/风险**：中 / 高 / 中。
- **验收标准（可测试）**：
  1. 建索引/增量；搜索返回文件/行/片段；默认 opt-in；只调用配置的本地嵌入端点；失败降级并提示。
  2. 不依赖外部向量库（或明确可选）；大仓有增量/上限；删除文件后索引同步。
  3. 测试：mock 嵌入、增量、删除、降级、无云。
- **建议实现位置**：`server/p0/codeindex.js`（新）、`server/p0/search.js`、`server/tools/code.js`。

### L-18 任务看板/依赖链

- **来源产品**：Cline Kanban（每卡临时 worktree、依赖链、auto-commit、diff 内联批注）、Trae Agent Window（跨项目/定时任务/产物）、WorkBuddy（项目计划看板）、Kiro（Specs 依赖波次）、Devin Bots（持续目标/并行）。
- **做什么**：任务卡状态（Drafts/Active/Ready/Done）；依赖自动启动/阻塞报告；每卡绑定 worktree；diff/审阅；重启持久化；与 B2-11 todo、B3-06 调度、L-05 worktree 联动。
- **为什么值得**：多任务可见/可编排；但 UI/UX 成本高，第二批。
- **离线分级**：A/B。
- **价值/成本/风险**：中 / 中 / 低。
- **验收标准（可测试）**：
  1. 任务卡状态/依赖/自动启动/阻塞；每卡 worktree/diff；重启恢复。
  2. 测试：依赖链、重启、状态转换、worktree 清理。
- **建议实现位置**：`server/p0/tasks.js`、`server/index.js`、`public/app.js`、`server/p0/worktree.js`。

### L-19 敏感凭据隔离输入

- **来源产品**：Grok Bot（Vault/Secure Form：密码不进模型、用户在 Bot 看不到值的情况下填写；C 类服务，但机制可本地化）、WorkBuddy（敏感操作建议用户在场）、DSH（CUA 按应用授权）。
- **做什么**：本机安全输入框（密码/验证码/支付信息）；值不进会话 JSON/模型上下文/轨迹/日志；只传给本地工具或让用户手动在浏览器/桌面输入；审计只记“已使用安全输入”；敏感操作（登录/支付/验证码）**永远不自动化**；与 B3-05 人工接管、L-13 浏览器 profile 联动。
- **为什么值得**：浏览器/CUA 登录场景不能把凭据送进模型；这是本地优先产品的隐私底线。Grok Vault 的“Bot 看不到密码”是正确方向，但我们要做本地版、不做云 Vault。
- **离线分级**：A。
- **价值/成本/风险**：中 / 中 / 高。
- **验收标准（可测试）**：
  1. 安全输入值不出现在会话 JSON/日志/模型请求/轨迹/截图中；只交给本地工具或让用户直接输入；取消/超时清理。
  2. 审计只记元数据；截图/OCR 脱敏；测试用假密码验证不泄漏。
  3. 登录/支付/验证码仍由用户手动完成；不提供自动填写/自动提交。
- **建议实现位置**：`server/p0/computer.js`、`server/browser-bridge.js`、`server/config.js`、`public/app.js`。

### L-20 多代理团队任务板

- **来源产品**：Claude Code（agent teams，实验性）、DSH（智能体团队/任务板）、Cline（Agent Teams）、OpenHands（Projects）、WorkBuddy（专家团/Teams）、Kiro Crew（Bots/workers）、Trae（父子会话/并行）、Devin（Bots）、Manus Cue（C）。
- **做什么**：共享任务列表/依赖/认领锁；成员消息；结果合并；并发/深度限制；审批上送；不嵌套/不无限；与 B2-06 治理、L-05 worktree、L-18 看板联动。
- **为什么值得**：复杂项目协作的终极形态；但 Claude 团队仍实验性、成本高、Platform 限制多；后置。
- **离线分级**：B。
- **价值/成本/风险**：中 / 高 / 中。
- **验收标准（可测试）**：
  1. 共享任务列表、认领、依赖、消息、结果合并；并发/深度限制；审批上送。
  2. 测试：2 成员、认领冲突、取消、审批、嵌套限制。
- **建议实现位置**：`server/tools/subagent.js`、`server/agent.js`、`server/index.js`、`public/app.js`。

---

## 2. Phase 4 建议实现 Top 10

> 排序来自 §0.3（价值×缺失度×契合 ÷ 成本×风险）。**全部为离线 A/B，不引入厂商云依赖；不引入插件加载器/插件市场；不破坏 Windows 桌面/中文 GUI/本地优先/BYO-Key 硬约束。**  
> 每项给出实现要点与测试要点；验收标准见 §1 对应条目。

### 1) L-01 本地仓库地图（Repo Map）｜A/B｜得分 13.5

- **来源**：Aider、Continue、Roo Code。
- **实现要点**：
  1. 用 Tree-sitter（或纯 JS 解析）提取 TS/JS/TSX/JSX/Python 的文件/符号/引用，按引用/导入/改动热度排序，生成 token 预算内的地图。
  2. 缓存放 `data/repomap/`，按文件 mtime/hash 增量；忽略 `.git`、`node_modules`、`uploads`、二进制与 `.gitignore` 项。
  3. 注册 `repo_map` 工具（B2-07 工具组），默认不整仓注入；在上下文构建时按需调用；Windows 路径规范化/长路径/无符号链接循环。
  4. 语义排序作为可选：只接 B2-15 本地嵌入端点；失败回退结构地图并提示。
- **测试要点**：
  - 3 语言混合 fixture；1000 文件 token 上限与缓存命中；改/删文件增量；忽略规则；Windows 路径单测；无网络/无云。
- **硬约束检查**：无插件市场/加载器；纯本地解析 + 可选本地嵌入；不依赖云端索引。

### 2) L-02 工作区信任与受限模式｜A｜得分 13.5

- **来源**：Kiro、Devin Desktop、Cline、Copilot CLI、WorkBuddy、Claude Code。
- **实现要点**：
  1. 信任状态存 `data/workspace-trust.json`（或 SQLite）：真实路径 + 关键文件哈希 + 信任时间/用户确认；默认未信任。
  2. 集中 `assertWorkspaceTrusted(action)`：在加载规则/skills/hooks/MCP 前、在本地脚本/自动执行前调用；与 B2-01 审批、B2-12/B2-14/B2-08 联动。
  3. 受限模式：不加载本地扩展点、shell 逐次询问、禁自动执行；UI 显示受限+一键信任/撤销；API 需 token。
  4. 路径规范化：`realpath`、`..`、符号链接、父/子目录不继承；Windows 盘符/UNC 处理。
- **测试要点**：
  - 恶意 `AGENTS.md`/hook 在未信任时不加载/不执行；信任后加载；撤销后立即不加载；跨会话/API 绕过被拒；父目录信任不继承。
- **硬约束检查**：本地文件/本机 API；无云。

### 3) L-04 只读角色子代理（Explore / Review / Research / Plan）｜B｜得分 9.0

- **来源**：Amp、Cline、Goose、Letta、Gemini CLI、Claude Code。
- **实现要点**：
  1. 静态角色表（`server/subagent-roles.js`）：角色→工具白名单→提示→最大轮数/返回 schema；不开放自定义角色上传。
  2. 工具白名单在 `executeTool` 层强制；Review/Explore 禁写/禁危险命令；Plan 只可写计划文件；越权记审计。
  3. 独立上下文、摘要返回 `{summary, findings, evidence, files}`；超限截断并提示；审批上送父会话；与 B2-06 的深度/并发/取消/超时联动。
  4. 先上 Explore/Review/Plan；Research 默认本地检索（联网走 B3-03 已批通道，可选）。
- **测试要点**：
  - 角色越权、摘要长度、取消/超时、并发上限、审批上送、递归/深度、本地模型 mock；确认无插件加载器。
- **硬约束检查**：内置固定角色 = 不违反“不做插件加载器”；只读工具集。

### 4) L-07 规格驱动任务契约（requirements / design / tasks + 依赖波次）｜B｜得分 9.0

- **来源**：Kiro、Devin Playbooks。
- **实现要点**：
  1. `specs/<name>/` 下三份 Markdown（或 bugfix 变体）；模板 + 校验（必需章节、任务 ID/依赖、验收标准）。
  2. 任务解析为 DAG，按波次执行：同波次可并行（受 B2-06/并发上限），跨波次串行；阻塞任务报告。
  3. 与 B2-11 todo、B2-05 续跑、B2-13 快照联动；用户编辑/批准后才执行；小任务 Quick Spec/跳过。
  4. 不引入云端 spec 服务；不强制所有任务走三段式。
- **测试要点**：
  - 5 任务 fixture 的依赖/波次/阻塞；重启续跑；改依赖重算；非法 spec 拒绝；小任务跳过；不执行未批准 spec。
- **硬约束检查**：纯本地文件 + 本地模型；无云。

### 5) L-08 会话导出/导入、搜索与批量管理（含临时对话/归档）｜A｜得分 8.0

- **来源**：Goose、DSH、Codex、Kiro、Claude Code、OpenClaw。
- **实现要点**：
  1. 导出 schema v1（消息/工具调用/审批/结果/时间线/用量），JSON + Markdown 两种；导入校验后创建新会话，不重放工具。
  2. 脱敏：API Key/密码/Token/Authorization/敏感路径；默认脱敏，用户显式选择才导出原文（仍需警告）。
  3. 会话搜索：复用 FTS5（B3-03）或索引 JSON；按文本/工具/文件/日期过滤；保存时增量索引。
  4. 批量归档/删除（软删/审计）；临时对话（继承主上下文/文件、关闭即消失）；不删工作区文件。
- **测试要点**：
  - 导出→导入 roundtrip；脱敏；100 会话搜索/过滤；归档/删除不删工作区；临时对话不污染主会话；无云。
- **硬约束检查**：本地存储/搜索；无云同步。

### 6) L-16 @ 引用文件/目录/URL 与上下文预算可视化｜A/B｜得分 8.0

- **来源**：Cursor、Trae、Continue、Cline、Claude Code、Amp。
- **实现要点**：
  1. 解析 `@file`/`@dir`/`@url`/`@session`（URL 仅 B3-03 已批通道）；目录走 glob + 忽略规则；大文件按预算截断/摘要。
  2. token 估算（按模型/粗略字符/中英文混合）；UI 预算条显示“系统/规则/记忆/引用/历史”占比；超限前警告、超限后显式截断。
  3. 敏感文件/路径穿越拒绝；与 B2-04 压缩、B2-07 懒加载、B3-03 检索联动。
- **测试要点**：
  - 文件/目录/忽略规则解析；token 估算；预算条；超限警告/截断；敏感文件拒绝；路径穿越拒绝。
- **硬约束检查**：本地解析；URL 走既有 B3-03 例外；无云依赖。

### 7) L-03 目标模式 + 可验证完成条件 + 自检/心跳/预算｜B｜得分 6.75

- **来源**：WorkBuddy、WorkBuddy Code、OpenClaw、Kiro Crew、Devin、Codex。
- **实现要点**：
  1. Goal 对象：目标文本 + 条件列表（命令退出码/文件存在或包含/正则/测试通过）+ 预算（轮数/token/时长）+ 心跳 + 状态。
  2. 每轮结束自检；未满足把失败证据注入下一轮；满足即停；预算/用户中断即停；无无限循环；验证命令走审批/权限。
  3. 持久化到会话/任务；重启续跑；与 B2-03 自适应轮数、B2-05 续跑、B2-11 计划/todo 联动；报告含证据/花费。
  4. 不做云端 verifier；不做“无条件自动继续”。
- **测试要点**：
  - mock 验证器通过/失败；3 轮循环；预算超限；中断；审批；重启续跑；无限循环护栏；不绕过权限。
- **硬约束检查**：本地条件/命令；本地模型；无云。

### 8) L-05 Git worktree 隔离 + 并行任务｜A｜得分 6.75

- **来源**：DSH、Claude Code、Cursor、Devin Local、Kiro Crew、Trae、Cline、Roo Code、OpenHands、Letta。
- **实现要点**：
  1. 基于 B3-01 git 工具创建 worktree（分支/目录）；元数据（id/path/branch/base/session/status）落任务存储；会话绑定 worktree。
  2. 文件/终端工具在 worktree 内解析；主工作区不动；diff 用 B2-13；accept=合并/应用，discard=删除，cleanup=prune。
  3. Windows 长路径/文件锁/CRLF/符号链接处理；非 Git 仓库回退快照或明确拒绝；worktree 不是安全边界（仍需 B2-01）。
- **测试要点**：
  - 两任务改同一文件不冲突；清理；diff；非 Git 回退；Windows mock/真机清单；合并冲突提示。
- **硬约束检查**：仅本地 Git；无云端 worktree。

### 9) L-09 本地模型按角色路由｜B｜得分 6.0

- **来源**：Continue、Cline、Goose、Letta、Aider。
- **实现要点**：
  1. 配置 `models.chat / summary / edit / apply / embed / vision`（继承 `llm` 默认）；每角色端点/模型/Key/参数。
  2. 统一 `callModel(role, ...)`；能力校验（工具/流式/上下文/视觉/嵌入）；缺角色显式错误/回退显式 `default`；不静默切云。
  3. embedding 接 B2-10 记忆搜索/B3-03；summary 接 B2-04 压缩；vision 接媒体/图片理解；UI 显示映射/能力。
- **测试要点**：
  - 不同 mock 端点按角色命中；缺角色/能力不匹配；embedding 形状；vision 输入；无云回退。
- **硬约束检查**：只接用户配置端点/本地模型；BYO-Key。

### 10) L-15 项目工作底稿/本地知识库｜A/B｜得分 6.0

- **来源**：Cursor Projects、Windsurf Spaces、Devin Knowledge、OpenClaw Knowledge/Memory Wiki。
- **实现要点**：
  1. 项目内 `knowledge/`（或可配置）Markdown/JSON：结论、计划、约束、测试方法、偏好、来源；人类可编辑；Agent 增量写回。
  2. 来源/引用/时间；敏感文件过滤；可选 Git 检查点；与 B2-10 记忆、B2-12 规则、B3-03 检索联动；不云同步。
  3. 读取时做预算/摘要；避免与规则/记忆重复；冲突提示。
- **测试要点**：
  - 读写/追加/人编辑回读；来源/搜索；敏感/路径穿越拒绝；无云；与规则/记忆不重复注入。
- **硬约束检查**：本地文件/Git；无云。

---

## 3. 不抄清单（C 类云依赖）及理由

> 这些能力**不进入 Phase 4 的本地核心**；部分机制可以作为产品设计参考（审批对象、人工接管、模板套版），但不把运行时/账号/云依赖带进来。  
> **已批例外**：B3-03 的在线搜索服务商 API（博查/Tavily/Serper/Brave，BYO Key）与 B3-04 的 AI 媒体 API 是 Block 3 既定范围，**不属于本清单**；但不得借此引入云运行时/云账号/云记忆。

| 类别 | 代表产品/功能 | 为什么不抄 |
|---|---|---|
| **云电脑/云沙箱/云 Agent 运行时** | Manus Cloud Computer/Studio 云执行；Cursor Cloud Agents/Projects/Automations；Devin Cloud/Outposts（推理仍在云）；Replit Agent；Copilot coding agent；Codex Cloud；Kiro Web/Cloud Sessions；Grok Bot 云电脑；WorkBuddy 云助理/云电脑；Amp Orbs | 核心 loop/推理/执行在云，无法离线等价；账号/付费/数据边界绑定；与本地优先/BYO-Key 冲突 |
| **云端定时/事件触发** | Claude 云端定时任务/routines；Manus Automations；Grok Routines；Cursor Automations；Codex/Copilot Automations；OpenHands GitHub/Slack/Teams 事件；WorkBuddy Webhook/外部数据源；Replit 自动化应用 | 触发器/执行/授权在云；本地调度器（B3-06）已覆盖本地定时；事件源需第三方账号/网络 |
| **云端记忆/跨端同步** | Copilot Memory；Cue Memory/Dream；Kiro memory sync；Replit Memories 云端；DSH DeepSeek 会话导入；Grok Bot 记忆；Claude 云会话相关记忆 | 依赖账号/云；本地记忆用 B2-10 + L-12；同步只能是显式导出/导入 |
| **插件市场/在线安装/技能商店** | DSH 插件市场；Cursor 插件市场；Trae 插件市场；Windsurf/Cline Marketplace；Kiro Powers/扩展分发；WorkBuddy 插件市场/SkillHub；OpenClaw ClawHub/npm/git 安装；Continue Hub；Roo MCP marketplace；Manus Skills 分享 | 在线分发/动态安装/可执行供应链；且**直接违反“不做插件加载器/插件市场”硬约束**；只做本地静态 Skills + MCP 客户端 |
| **连接器/IM/第三方 SaaS** | WorkBuddy 微信/企业微信/飞书/钉钉/QQ/腾讯文档；Manus Connectors/Slack；Grok Slack/Teams/Google Workspace；DSH 飞书/腾讯文档/Notion/Linear/腾讯会议/钉钉/IM；Copilot GitHub/Slack；OpenClaw Whatsapp/Telegram/Discord/Slack/Teams/iMessage/Matrix/Signal；Claude Remote Control | OAuth/账号/在线服务；本地核心不需要；可作为后续可选集成，但不应成为依赖 |
| **云文档/云 Office** | WorkBuddy 腾讯文档；Grok Google Docs/Sheets/Slides；Manus Slack PDF 交付；Cursor 应用部署；Replit 云项目 | 依赖云文档/账号/转换；本地 Office 用 B3-02/L-10；不做云文档 |
| **云搜索/托管研究** | OpenClaw Google 托管 Deep Research；Manus/Grok 云搜索；DSH DeepSeek 服务端搜索；Claude/Codex/Copilot 的云 web 搜索 | 搜索/研究服务在云；B3-03 的 BYO 搜索 API 已批为例外；不把“研究”做成云服务 |
| **云端 Computer Use/远程桌面** | Copilot 云会话 Computer Use；Manus Remote Control/Cloud Computer；Grok 云电脑；Claude in Chrome（需 Anthropic 套餐）；Codex App Computer Use（C/未证实）；Devin Linux 云桌面；Amp Orbs 浏览器；Cursor 云 Agent | 云端执行/账号；本地 CUA 用 B3-05（先修安全/急停/DPI/IME）；不做云电脑 |
| **多人协作/团队/共享** | Cursor Slack/Teams 多人引导；Replit 实时协作；Kiro Shared Crew/团队；WorkBuddy Teams；Manus 团队数据可见性；Grok Team Bots；Cue 团队 | 多用户/账号/云；Work Harness 是个人本地桌面；本地单用户协作已足够（会话共享可后续可选） |
| **厂商账号/订阅/计费/额度/模型路由** | Cursor/Kiro/TRAE/Devin/Replit 的套餐/额度/模型路由；Codex Cloud 付费；Copilot compute；WorkBuddy 积分；Amp；Letta Cloud；Grok 订阅 | 与 BYO-Key 冲突；本地产品不做账号/计费；模型路由只做用户显式配置（L-09） |
| **托管部署/生产监控/自动发布** | Replit Monitoring Agent；Cursor 应用部署；Devin 自动修复/上线；Codex Cloud；Copilot Agent Merge；Grok/Manus 云任务 | 涉及网络/权限/责任边界，不适合本地优先产品直接照搬；应保持“本地产物 + 用户人工发布/部署” |
| **遥测/登录/自动更新/云同步** | WorkBuddy 登录/积分；Cursor BYO 登录；Trae 登录；Claude 云账号；Grok 账号；Amp 账号；DSH 版本检查/DeepSeek 服务；Cline 旧账号/遥测（已移除）；Continue 旧登录/遥测（已移除） | 隐私/离线优先；做显式“离线模式/关闭遥测/手动更新”（L-06），不把云身份作为启动前提 |
| **云安全服务** | Grok Auto Review/Vault/Secure Form（云）；Manus 云沙盒；Cursor 云隔离 VM；Copilot 云沙箱；Codex Cloud 沙箱 | 安全服务在云；本地做 B1-03/B2-01 + L-11/L-13/L-19；不复制云安全 |
| **云端浏览器/远程浏览器/CDP 托管** | Claude in Chrome（套餐绑定）；OpenClaw 远程浏览器/托管浏览器；Manus 云浏览器；Grok 云浏览器；Amp Orbs 浏览器；Cursor 云 Agent 浏览器 | 账号/远程执行；本地浏览器用 B3-05/L-13；不装扩展商店插件、不做云端浏览器 |
| **云 CUE/云协作/游戏视频云交付** | Manus Cue（独立 Agent 团队、Cloud Computer）；Manus Studio Video/Game Dev；Replit Design Canvas；Grok Pages/Slides | 云执行/账号/文件存储；机制可参考（本地媒体/文档已有 B3-02/B3-04） |

### 3.1 硬约束排除（非 C 类也不抄）

| 项 | 说明 |
|---|---|
| 插件加载器/动态代码加载 | 即使某些产品把本地插件做成 A 类（Claude/Codex/DSH 本地插件、OpenClaw 原生插件），也**不做**；只做本地静态 Skills + MCP 客户端 + 内置工具。 |
| 插件市场/在线安装/技能商店 | 不做；Skills 只从本地目录/内置加载；MCP 只允许用户显式配置的 Server（B2-08 白名单）。 |
| PTC | v1.0 后再说；v1.0 不做。 |
| 剪映自动化 | 不做（交接文档明确）。 |
| 云电脑/Cue | 不做（交接文档明确）。 |
| 自动登录/支付/验证码 | 不做；敏感操作永远用户手动；L-19 只做隔离输入，不做自动化。 |

### 3.2 归入 B2/B3 而不算新增的项（再次说明）

- **B2**：规则文件（B2-12）、记忆内核（B2-10）、压缩（B2-04）、checkpoint/续跑（B2-05）、Plan/Todo（B2-11）、分叉/回滚/diff（B2-13）、权限/审批（B2-01/B1-03）、子代理治理（B2-06）、工具懒加载（B2-07）、MCP（B2-08）、Skills/斜杠/hooks（B2-14）、本地端点预设（B2-15）、轨迹审计（B2-16）、工作区信任/命令解析/持久授权等作为 B2-01 的验收细化。
- **B3**：代码工程（B3-01）、文档（B3-02）、信息获取（B3-03）、媒体（B3-04）、浏览器/CU（B3-05）、记忆/检索/定时/统计/自检（B3-06）、交互与文档（B3-07）、13 项宣称补齐（CLI/插队/窗口置顶/思考强度/PPT 预览/.doc/xlsx 等）。
- **因此**：上表 20 项不含 B2-01～B2-16、B3-01～B3-07 的主干；如果后续 B2/B3 实现时把某个 L 项纳入（例如 B2-01 加工作区信任、B3-06 加会话导出），则从 backlog 移出，避免重复。

---

## 4. 建议实施顺序与容量

| 批次 | 项 | 说明 |
|---|---|---|
| **Phase 4 第一波（Top 10）** | L-01、L-02、L-04、L-07、L-08、L-16、L-03、L-05、L-09、L-15 | 按得分；其中 L-02（安全）可最先做；L-05 依赖 B3-01 git 工具，若 B3-01 未完成则顺延到 B2/B3 后 |
| **Phase 4 第二波（第二批）** | L-06、L-11、L-10、L-18、L-13、L-19、L-12 | 本地模型能力/离线模式、审批对象、Office 模板、看板、浏览器 profile、凭据隔离、记忆治理；按 Phase 4 余量排入 |
| **后置** | L-14、L-20、L-17 | 学习闭环/团队任务板/语义索引成本高；等 B2/B3 稳定、Top 10 落地后再评估 |
| **不排** | C 类清单 | 只记录机制；如后续用户明确要求云集成，单独评估，不混入本地核心 |

**依赖关系**：
- L-02 依赖 B2-12/B2-14/B2-08 的加载点（先有扩展点，再谈信任门禁）。
- L-03 依赖 B2-03/B2-05/B2-11（自适应轮数/续跑/计划）。
- L-04 依赖 B2-06（治理）。
- L-05 依赖 B3-01（git 工具）与 B2-13（diff/快照）。
- L-07 依赖 B2-11（todo/计划）与 B2-05（续跑）。
- L-08 依赖 B3-03 的 FTS（可选）；否则自建索引。
- L-09 依赖 B2-15（端点预设）。
- L-15 依赖 B2-10（记忆）/B2-12（规则）/B3-03（检索）。
- L-06 依赖 B2-15。
- L-11 依赖 B1-03/B2-01。
- L-13 依赖 B3-05/B1-06。
- L-19 依赖 B3-05。
- L-12 依赖 B2-10。
- L-14 依赖 B2-14/B2-10。
- L-18 依赖 B2-11/B3-06/L-05。
- L-20 依赖 B2-06/L-05/L-18。

---

**文档结束**。配套：[竞品功能总清单.md](竞品功能总清单.md)、[功能差距矩阵.md](功能差距矩阵.md)、[方法论与来源.md](方法论与来源.md)。
