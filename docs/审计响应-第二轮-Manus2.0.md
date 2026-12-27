# Manus 2.0 全量审计响应（v0.9.2）

日期：2026-12-20
审计输入：
- `Work_Harness_v0.md`（能力与竞品差距报告）
- `Work_Harness_v0 (1).md`（能力补齐与增强路线图）

总判定沿用审计口径：**Work Harness 仍为候选版本（v0.9.2），不宣称“全部完成”或生产级**。本轮把审计的 P0 中可以在当前环境用代码+测试闭环验证的部分落地，并推进 MCP/记忆治理/调度治理；Windows 真机、真实 API、Office 样本矩阵、插件运行时、统一审批/子代理任务状态等仍明确列为未完成或外部待验证。

## 一、审计提到的环境/测试问题（v0.9.0 审计时）
- 审计在 Linux 上直接使用便携包 `app/node_modules`（Windows 原生依赖）导致 `@napi-rs/canvas` 绑定缺失、媒体缺少 ffmpeg，测试 runner 卡住。
- 现状：`tests/run-tests.js` 平台预检（不匹配立即退出并给出指引）；`scripts/test-linux.sh` 自动在独立目录 `npm ci` 安装 Linux 依赖；`scripts/test-linux.sh` 使用 `WH_TEST_DIR` 可配。v0.9.2 测试套件在 Linux 测试副本运行（测试结果见文末）。

## 二、P0 逐项响应

### 1. Durable workflow / 统一任务状态机（部分落地）
已实现 `app/server/p0/durable-task.js` + 调度内核集成：
- 任务记录：`<WH workspace>/tasks/<taskId>.json`，含 `id/version/kind/title/scheduleId/runId/parentTaskId/childTaskIds/status/createdAt/updatedAt/steps[]/completedSteps/attempts/cancelReason/lastError/checkpoint/history/payload/meta`。
- 每个步骤记录：`id/type/status/attempts/startedAt/endedAt/durationMs/error/idempotencyKey/irreversible/outputRef/outputPreview/dataPreview/files/childTaskIds`；步骤大输出存到 `tasks/artifacts/<taskId>--<stepId>.json`，任务文件只存引用与摘要。
- 执行前先把步骤状态 `running` 与 checkpoint 落盘；步骤结束更新状态并保存产物引用；运行在 `finally` 原子落盘任务/运行/计划。
- 启动 `init()` 自动扫描未完成任务（queued/running/interrupted/paused），生成 `trigger:"resume"` 运行并传入 `resumeOf`：已成功步骤直接复用产物、不重复执行；若中断时正在执行的步骤标记为 `irreversible:true` 且状态为 `running`，禁止自动重放，转 `needs_review` 等人工确认（防止重复副作用）。
- 验证：`tests/41-durable-workflow.test.js`（2 项）：
  - 20 步工作流：第 6 步模拟进程退出 → 运行 `interrupted`、任务落盘；重新 `init` 自动恢复；已完成/不可逆步骤 s1–s5 各只执行 1 次；s6 重放一次；第 11 步模拟网络中断重试成功；第 12 步模拟超时重试成功；最终 20 步成功，checkpoint 历史包含 interrupted/resume/step_start/step_end。
  - 中断中的不可逆步骤：重启后不自动重放，`needs_review`，后续依赖步骤不执行。
- **未完成/边界（如实说明）**：
  - 目前 durable 状态机覆盖**调度器工作流运行**（含步骤/重试/超时/并发/取消/任务产物/恢复）；Agent 会话轮仍使用原有 checkpoint/resume，审批等待、子代理失败尚未统一写入同一任务状态机。
  - 没有真正的进程 kill 集成测试（用 `SimulatedCrash` 注入）；真实进程退出恢复需要在 Windows/Linux 上再做一次 `kill` 级验证。
  - Agent 工具步骤的幂等键/不可逆标记未接入任务表；后台任务（background_run）未纳入 durable task。

### 2. 独立 verifier（已落地）
`app/server/p0/verifier.js`：
- 断言类型：`file_exists / file_not_exists / file_contains / file_hash / file_size / docx_openable / xlsx_openable / pptx_openable / pdf_openable / image_probe / media_probe / command / git_diff_nonempty / manual`。
- 每条断言输出 `status`（passed/failed/needs_review）、`detail`、`evidence`（路径、大小、sha256、页数/工作表/媒体参数、退出码、stdout 摘要、diff 摘要等）；聚合三态：任一失败 → failed；否则任一 needs_review（含 manual/未知断言/未声明断言）→ needs_review；否则 passed。
- 会话声明方式：`POST /api/conversations/:id/verifier` / `GET/DELETE`、`POST /api/conversations/:id/verify`；工具 `verifier_set / verifier_run / verifier_status`。
- 智能体集成：只要会话声明了后置断言，轮末 `finally` 自动运行 verifier；结果写入 `assistantMessage.verification` 与 `conversation.lastVerification`；`failed/needs_review` 会在回复末尾追加明确说明，目标模式（goal）在验证失败时不会被标记完成。
- 验证：`tests/40-audit-p0.test.js`：文件/哈希/文档/图片/命令/人工断言、坏文件/错误路径/数据目录外 config.json/未知断言/命令超时；智能体声称完成但无产物 → failed + 回复标注；真实写文件+断言 → passed。
- 边界：verifier 的 `command` 断言会执行命令（由用户/任务声明）；未实现远程 URL 证据、页面状态截图自动采集。

### 3. 动作级安全与接管仲裁（已落地主要部分）
- `app/server/p0/policy-gates.js`：把动作拆成 `file_write/file_delete/network/credentials/browser/desktop/mcp/process/general` 9 个独立 gate；策略存于 `permissions.json.gates`（allow/ask/deny）；默认 `file_delete=ask`、`credentials=deny`、`process=ask`、`mcp=ask`、其余 allow（仍受 L0–L3 风险矩阵约束）。
- 集成：
  - `needsApproval()` 先评估 gate：deny 返回 `denied:true`（不弹审批），ask 强制确认；L3 仍始终逐次确认，不可被配置绕过。
  - `executeTool()` 在执行器层对 deny gate 直接阻止（不依赖 UI/审批）。
  - 智能体轮：被 gate 拒绝的工具直接回填“策略门禁拒绝”工具消息，不进入审批等待（tests/40 验证请求数为 2、工具消息含拒绝原因）。
  - `GET/POST /api/permissions` 返回/保存 `gates`。
- `app/server/p0/takeover.js`：浏览器/桌面人工接管状态（带 TTL 与抢占/释放）；`GET/POST /api/takeover`（acquire/release/status）；工具 `takeover_status/takeover_release`。
  - 浏览器面板 WS 人工输入（navigate/back/reload/mouse/wheel/key/text）会占用 `browser` 接管锁（20s 滑动过期）；期间所有 `browser_*` 工具在执行前被拒绝（审计日志记录），释放/过期后恢复。
  - 桌面接管期间 `computer.assertActionAllowed()` 拒绝桌面输入动作。
  - 急停仍是独立的最高优先级守卫（执行器层）。
- 验证：`tests/40-audit-p0.test.js` policy gates 与 takeover 两项；`tests/13`、`tests/35` 急停全覆盖与浏览器审批运行层。
- 边界：桌面人工接管目前需要显式 API/工具 acquire（无法自动感知用户在真实 Windows 桌面的键鼠操作）；浏览器 WS 接管为面板内人工输入；Windows 真机行为待验证。

### 4. 环境自检（已落地）
`app/server/p0/env-audit.js`：
- 检测项：Node 版本/平台、应用版本、原生 canvas、ffmpeg、ffprobe、Edge/Chrome 浏览器、Git、WinRT OCR、Office COM（Windows 逐应用探测）、PowerShell/UIA（Windows，检查 UIAutomationClient 加载）、模型 API 配置（本地端点免 Key）、搜索服务 Key、数据目录可写、MCP SDK 状态。
- 每项输出 `available/degraded/missing`、详情、可操作 action；汇总 `counts`、`missing`、`capabilities`（chat/documents/media/browser/ocr/office/desktop/searchConfigured）。
- 入口：`GET /api/environment/selfcheck`（`?format=text` 纯文本、`?office=0` 跳过 Office 探测）、`GET /api/selfcheck/environment`；启动日志异步输出汇总；CLI `node cli.js doctor [--json]`；设置页「记忆与扩展」新增「环境自检」区块（含重新检测）。
- 验证：`tests/40-audit-p0.test.js` 在 Linux 测试副本验证 canvas/ffmpeg/ffprobe/MCP/storage available、OCR/Office/PowerShell missing、本地模型端点免 Key available、云端无 Key missing/degraded。
- 边界：Linux ARM/x64/Windows x64 三平台诊断报告需分别在对应机器运行；Windows Office 探测耗时取决于本机 Office。

### 5. 真实模型合同测试（已落地录制回放；live 可选）
`app/server/p0/model-contract.js` + `contract-fixtures.json`：
- recorded 模式 12 个用例：OpenAI 普通回复/流式、reasoning_content + reasoning_effort、tool_calls 分片、cached_tokens、500 重试、429 限流重试、401 错误映射、请求超时、取消信号；Anthropic 普通回复、extended thinking（预算 8192/temperature 1/签名块解析）、不支持 thinking 自动降级重试。
- live 模式：使用当前模型配置真实调用，覆盖基本回复、流式 usage、工具 schema、可选 reasoning（配置了 effort 时）；未配置/缺 Key → `status:"skipped"`，不伪称通过。
- 明确标注：`mode:"recorded"` 的 note 写明“只验证协议解析/重试/错误/超时/取消，不代表真实 API 服务通过”；`mode:"live"` 的 note 写明“live 才调用真实服务，二者不得互相替代”。
- 入口：`POST /api/model/contract {live?:boolean}`、CLI `node cli.js contract [--live] [--json]`。
- 验证：`tests/42-model-contract.test.js` 录制 12/12 通过、live 未配置明确 skipped。
- 边界：本轮没有用户真实 API Key，**live 真实服务合同测试未实际运行**；供应商账单与 usage 差异未验收。

## 三、P1 响应
- **Windows Computer Use / OCR / 浏览器接管**：代码路径与自检项已在，**Windows 11 x64 实机验收仍未做**（当前环境 Android Linux），不能标为已验收。
- **文档保真**：已补 docx 内嵌图片、xlsx 原生图表、PDF 中文/平铺水印（v0.9.1）；含图片/页眉页脚/脚注/批注/域/文本框/内容控件等样本矩阵与 Windows Office 打开保真仍未验收；复杂 docx 在线编辑仍是只读保护，结构化编辑为安全路径。
- **媒体真实链路**：Linux 测试副本 ffmpeg/ffprobe 可用（环境自检 + tests/15/36 已跑）；长视频、真实 ASR/TTS/图像/视频 API 未验收。
- **MCP 完整兼容（v0.9.2 已补主要项）**：
  - 分页：`listTools` 按 `nextCursor` 拉全（最多 50 页）；`list_changed` 通知触发全量重新分页刷新动态工具（避免只取第一页）。
  - annotations：`readOnlyHint` → L1、`destructiveHint` → L3、其余 L2；工具描述带标签；`denyTools` 配置可拒绝注册指定工具。
  - HTTP 认证：`bearerToken/authToken/token` 与 `basicAuth/username+password` 自动加 Authorization（headers 优先）。
  - 取消：工具 execute 透传 `AbortSignal` 到 MCP `callTool`；`tests/43` 验证取消在 3 秒内生效。
  - elicitation（input_required 类多轮输入）：注册 `ElicitRequestSchema` 处理器；默认 `{action:"decline"}` 安全拒绝，配置 `elicitation:"accept"` 且 `elicitationValues` 提供固定字段时才回填；不伪造用户输入。
  - 验证：`tests/43-mcp-compat.test.js`（2 项）模拟分页 2 页、通知后新增 fresh、denyTools、风险分层、取消、elicitation decline、HTTP auth 头。
  - 边界：MCP tasks/experimental `input_required` 任务轮询、远程真实 MCP HTTP 服务、通知限流/分页边界未验收。
- **代码工程闭环**：已有 repo_map（多语言）、Git、worktree、TypeScript/PostCSS 检查、精确编辑、项目搜索替换、code_run；完整“读仓库—改—测—修—再验证—交付 diff”多语言样本与 `/review` 仍未有真实 Windows/多仓库验收记录。

## 四、P2 响应
- **插件运行时**：仍不实现沙箱插件 loader/签名/扫描/回滚；v0.9.1 已删除伪插件入口与文案；本版本继续把扩展定位为 MCP + 本地 Skills/hooks + 受信 `scheduler-extensions` 模块（受工作区信任门禁），不称插件生态。
- **自动化与事件（v0.9.2 增强）**：
  - 已有 cron/interval/once/event/manual/自定义触发器、重试/超时/取消/并发/优先级、持久化/恢复、通知、webhook 风格事件 API。
  - 新增：cron IANA 时区（`trigger.tz`，含 DST 校验，`nextCronTimeInZone`）；事件去重键 `dedupeField`+`dedupeWindowMs`（持久化到 `scheduler-dedupe.json`，重复 webhook/重启后不重复执行）；死信队列 `dead-letters.json`（失败/needs_review 记录、列表、重试 API/CLI）。
  - 边界：事件签名（HMAC）未实现；当前事件通过需要本机令牌的 API/工具触发，不是公开 webhook 签名验证。
- **记忆治理（v0.9.2）**：`facts.jsonl` 记录新增 `tags/source/confidence/scope/expiresAt/provenance/updatedAt`；读取默认过滤过期记忆、按 scope 过滤（global 对所有项目可见，项目专用对其它项目隔离）；导出/导入 API（按 id 去重）；`memory_delete` 工具与已有删除 API；`memory_search/list` 展示来源/置信度/范围/过期；provenance 可记录会话/文件/事件 id（检索结果返回元数据，但未做自动引用回溯 UI）。
- **版本与发布**：版本统一到 0.9.2（package.json/lock / health / meta / About / changelog）；release-manifest 更新；Windows 安装器/签名/升级/卸载/支持矩阵仍缺（外部条件）。
- **统计与成本口径（v0.9.2）**：usage 快照新增 `usageSource: 'provider' | 'estimated'` 与 `billingNote`（本地统计来自供应商 usage 或本地估算，不等同于供应商账单）；`/api/stats/global` 增加 usageNote；未接入供应商账单 API（如实保留）。

## 五、测试与仍需外部验收
- v0.9.2 新增测试：`tests/40-audit-p0.test.js`（5 项：环境自检/verifier 单元/verifier 智能体集成/policy gates/接管互斥）、`41-durable-workflow.test.js`（2 项）、`42-model-contract.test.js`（2 项）、`43-mcp-compat.test.js`（2 项）、`44-governance.test.js`（3 项）；合计新增 14 项，全量 105 项；先以 40–44 同批 14/14 通过，再分批覆盖其余 91 项全部通过（详见 `docs/验收报告-v0.9.2.md`；单次连续全量因本机引擎重启中断于第 37 项，已跑部分无失败）。
- 仍不能在本环境验收（与审计一致）：Windows 原生能力/安装器/签名、真实 API 合同 live 运行、Office 样本矩阵与真实打开、真实 MCP HTTP 服务、完整 Agent 统一任务状态机（审批等待/子代理纳入 durable）、插件安全运行时、端到端 50 任务基准。


## 六、v0.9.3 / v0.9.4 追加闭环（2026-12-20）
- **事件签名（原 P2 未实现项）**：v0.9.3 已实现 HMAC-SHA256 签名 webhook（`POST /api/hooks/:name`，`X-WH-Signature: sha256=HMAC-SHA256(secret, timestamp + "." + rawBody)`、±300s 时间戳窗口、同签名重放 409、`dedupeField` 去重、触发调度事件）；管理 API 与 CLI，secret 仅创建/更新返回一次、列表脱敏。验签通过后仍保留 Host 校验，面向本机/反向代理集成，公网 ingress 未验收。
- **代码工程闭环**：v0.9.3 新增 `code_test`（自动探测与失败分类）、`code_deps`、`code_review`（未提交 diff + 未跟踪文件风险扫描）、`code_apply_patch`（越界拒绝）；补上审计所述“读—改—测—修—再验证—交付 diff”的本地执行底座，仍需多语言真实项目样本验收。
- **知识库**：v0.9.3 补 `knowledge_list` / `knowledge_delete`，形成 CRUD。
- **插件/扩展治理（替代性进展）**：v0.9.4 新增只读静态审计（sha256 清单、权限推断、风险规则、不执行代码、manifest 落盘），但仍**没有**安全沙箱/加载器/签名安装/卸载回滚；因此插件安全运行时的审计项仍保持“未完成”。
- **支持/诊断**：v0.9.4 新增诊断包（工具/API/CLI，脱敏），可作为验收与排障证据；Windows 支持矩阵仍未做。
- **Excel  breadth**：v0.9.4 新增 structured xlsx editing（单元格/公式/样式/追加行/列宽/冻结/筛选/合并/工作表/删行，默认另存保留原件）。
- 测试总数：110（v0.9.3 增 2 项，v0.9.4 增 3 项）。


## 七、v0.9.5 追加（2026-12-20）
- **文档编辑广度**：新增强化 PPT 结构化编辑（标题/要点/重排/删除）与已有 docx 图片插入（媒体关系/drawing XML）；配 python-pptx/python-docx 可打开验证。
- **调度自动化**：步骤级 `when` 条件（不含任意 JS 求值）与 `parallel` 并发分支内置任务，补齐条件分支/并行；分支失败与 `allowPartialFailures` 可配。parallel 分支不进入 durable 步骤表。
- **记忆治理**：新增重复/近似重复检测与 merge（旧记录 superseded 保留可审计、默认不注入/不检索）。
- **设置页**：诊断包/扩展审计/模型合同/记忆导出导入/重复合并入口；浏览器交互未自动化验证。
- 测试总数 114。
