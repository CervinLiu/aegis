# P0 Closure — 发布前证据（v1.0.0-rc.31）

- 版本：1.0.0-rc.31
- Tag：v1.0.0-rc.31（tag 指向本证据文件所在提交；代码提交为 35c7ad1）
- 代码 Commit：`35c7ad1`（clean clone 验证提交；tag 与本文件为证据提交，差异仅文档/证据）
- 测试人：DSH Go（自动化 + 人工核对）
- 环境：Linux arm64 / Node v24.22.3 / npm 11.19.1；CI 目标 Ubuntu Node 22
- 日期：2026-12-31

> 本文件只写本次 rc.6 的真实证据。

## 本轮完成（rc.30 → rc.31）

- embedding 配置字段中英文 i18n（tests/155）；STATE-WRITE-INVENTORY 清单由脚本生成（tests/154）。
- webhook 测试等待 scheduler 初始化（tests/45），消除竞态失败。

## rc.29 → rc.30 完成

- 备份恢复维护模式（写 API 503、读/restore 放行、root/local 开关）（tests/153）。
- 状态写入点清单脚本 `audit:state-writes` + 测试（tests/154）；CLI 恢复设置维护标记。

## rc.28 → rc.29 完成

- 会话保存（messages/llm sidecar、meta.jsonl、meta snapshot）接入状态事务 WAL（tests/102/149 回归）。
- connectors/backup 页面静态中英文切换（tests/152）；label/axe 保留（tests/151）。

## rc.27 → rc.28 完成

- 更新包剥离单一根目录 + 跨进程 update 锁（tests/142）；跨主机租约 30s 心跳 TTL（tests/150）。
- connectors/backup 页面 label + axe（tests/151）；auth-token 首次创建 wx 修复多实例 token 竞态（tests/134/137/138）。
- 多实例测试动态空闲端口。

## rc.26 → rc.27 完成

- 多资源状态事务 WAL：跨进程锁+快照日志；失败回滚；启动恢复；会话删除接入（tests/149）。
- 多实例 health 等待超时在慢环境加固（tests/134/137）。

## rc.25 → rc.26 完成

- 备份/恢复 UI 页面 `/backup.html`（tests/147）；OAuth callback redirect=1 跳转测试（tests/148）。
- 更新篡改拒绝、远程 admin 恢复 API 拒绝测试（tests/142/143）；文件锁 owner 原子 rename 修复偶发 JSON 竞态（tests/90）。

## rc.24 → rc.25 完成

- Embedding provider 配置 UI；设置 password/about tabs axe 通过；滚动区可聚焦/对比度。
- 状态锁审计矩阵 + 模块锁检查测试（tests/146）；embedding UI 测试（tests/145）。

## rc.23 → rc.24 完成

- 更新包实际 apply/rollback（tests/142）；备份 API 创建/列表/恢复（tests/143）。
- OAuth 浏览器连接器页面 `/connectors.html` + 回调跳转（tests/144）；sphere/cylinder 3D（tests/109）。

## rc.21 → rc.23 完成

- 无固定 leader：autoresume/scheduler/channels 三个角色独立租约、3s 故障接管（tests/134/137）。
- 备份/恢复/更新验证 CLI（tests/141）；可选 OpenAI-compatible embedding provider（tests/140）。

## rc.20 → rc.21 完成

- 375/320 窄屏 axe + groups/ask 无横向溢出（tests/139）；convList navigation 语义。
- preview/download 文件 API 会话作用域测试（tests/115）。

## rc.19 → rc.20 完成

- 群消息追加跨进程锁；双实例并发 20 条不丢不坏（tests/138）。

## rc.18 → rc.19 完成

- 多实例 leader 故障接管：worker 每 3s 尝试晋升，leader 死亡后接管并启动 scheduler/auto-resume/channels（tests/137）。

## rc.17 → rc.18 完成

- 英文 groups/ask axe 0（tests/118）；修复 pageLang 被翻译循环覆盖。
- OAuth state/文件 URL/路径遍历/坏备份 fuzz（tests/136）。
- word2vec 与 PPMI 混合评分（tests/109）。

## rc.16 → rc.17 完成

- a11y：skip link、groups/ask main landmark、settings/task aria-expanded/controls（tests/135）。
- OAuth state 重放拒绝测试（tests/125）。
- anchor 写入异步锁；人工 a11y 清单。

## rc.15 → rc.16 完成

- groups/ask 动态文案完整 i18n（tests/133）。
- 双实例 server 同 data 启动、均 health、leader 锁（tests/134）。

## rc.14 → rc.15 完成

- OAuth provider 特化：Notion Basic+JSON、Feishu JSON + 嵌套 data、refresh 适配（tests/132）。
- 非外部自审清单 `docs/NON-EXTERNAL-AUDIT.md`；仍列明动态 i18n、人工 WCAG、多实例一致性、隐藏路径等未完成。

## rc.13 → rc.14，12 项本地增强

- 上下文分享快照（kind=context，消息/事件/goal/摘要，默认脱敏，公开页可吊销）（tests/127）。
- Skip-gram+负采样 word2vec 本地 embedding（mode=word2vec）（tests/109）。
- OAuth provider 预设（GitHub/Google/Notion/Feishu；真实凭证外部）（tests/128）。
- AgentGroup 多轮群聊/mention/冲突裁决（rc.12/13 + tests/121/126）。
- 状态锁：durable task/产物、takeover、MCP state、agents、code-hosts 等。
- a11y：axe 多页面/设置/任务抽屉、焦点陷阱/还原、aria-live、键盘路径、页面双语。
- 路由/权限清单审计（tests/124）；新路径回归。
- 多实例：AEGIS_MULTI_INSTANCE=1 + leader 选举；只 leader 跑 scheduler/auto-resume/channels（tests/129）。
- 本地更新验证链：manifest SHA256 + Ed25519 验签（tests/130）。
- 本地 3D 程序化 cube/pyramid GLB（tests/109）。
- 备份/恢复 zip+manifest（tests/131）。
- groups/ask 响应式/双语切换/焦点样式（tests/118）。

## rc.12 → rc.13 完成

- 通用 OAuth2 连接器：state/PKCE/callback/token/refresh/授权 GET；token 0600+锁；本地 mock OAuth 测试（tests/125）。
- AgentGroup 冲突自动裁决：规则优先/多数决/平局升级；持久化 adjudications + 群消息（tests/126）。
- durable task/产物写入锁；takeover 快照锁（tests/41/75/76/91 回归）。
- 模态焦点陷阱/焦点恢复/aria-live 播报（tests/123）。

## rc.11 → rc.12 完成

- 本地学习型 PPMI 共现 embedding：`mode=semantic/embedding` 使用共现词表向量；测试“规范/模板”共现命中（tests/109）。
- `context_search` 历史事件上限 200000；20005 条事件测试仍找到最早 seq=1（tests/109）。
- AgentGroup 多成员多轮群聊：`POST /api/groups/:id/chat`，有限轮次/成员/消息，保留 @mention、transcript/review（tests/121）。
- MCP state 落盘 `data/mcp-state.json` + 同步文件锁，重载/清除测试（tests/122）。
- axe 扩展设置模态/任务抽屉；修复 `.atw-empty` 对比度（tests/118）。
- 键盘 a11y：Tab 焦点、设置模态 Enter/Esc、任务抽屉键盘开关、输入框焦点（tests/123）。
- 路由/权限清单审计：全局 apiAuth 后全部 /api 路由，唯一例外为 HMAC 签名 webhook；L4 全部 requireRootOrLocal（tests/124）。
- takeover 快照状态锁。

## rc.10 → rc.11 完成

- 独立 root 应急身份角色：全部能力 + root.emergency；adminOnly 路径仍只认 admin；L4 只允许本机会话或 root；远程 admin 令牌 L4 403（tests/120）。

## rc.9 → rc.10 完成

- 真实本地 HTTP Webhook ExternalConnector：apiKey token、POST JSON、SSRF 校验、审计（tests/119）。
- L4 本地发布签名：rotate-release-key、sign-release（Ed25519，独立密钥，可验签）（tests/111）。
- AgentGroup 并行派发 `parallel:true`（tests/117）。
- axe WCAG 扩展到首页 zh/en、ask、groups，全部 0 违规（tests/118）。
- L4 共 11 动作。

## rc.8 → rc.9 完成

- 文件 API 强制会话作用域：`workspace/sessions/<id>`/`uploads/sessions/<id>` 必须匹配 conversationId，缺参/错会话 403；前端文件库/下载/预览/保存/删除带当前会话；files 列表无作用域时隐藏作用域文件（tests/115/95）。
- AgentGroup 成员群消息工具 `group_info/group_messages/group_send_message`；自动派发时成员可 group_send_message；非成员拒绝（tests/117）。
- context_search 使用 readAllTrajectory 覆盖全部 flow 分段（上限 20000），工具结果事件 8000 字（tests/109）。
- goal.criteria 支持 file_exists/file_contains/file_hash/file_size/docx/xlsx/pdf/image_probe 前缀转可执行 checks，其余 manual（tests/110）。
- 依赖 audit 0/0/0/0：@mozilla/readability 0.6.0、uuid 11.1.1、css-what 8.1.0；axe-core 加入测试。
- axe-core WCAG（首页 zh）：wcag2a/2aa/21a/21aa 违规 0；文件 input label、语言按钮可访问名、对比度修复（tests/118）。
- L4 更多动作：clear-pairings、deny-pending-approvals、reset-permissions（现共 9 个）（tests/111）。
- agents registry 写锁。

## rc.7 → rc.8 完成

- startup 自动续跑 checkpoint（skipUserTurn，不重复用户消息；失败保留）（tests/116）。
- AgentGroup 自动派发：成员独立会话运行 AgentLoop，回写任务/群消息/群审（tests/117）。
- Only Ask 自动注入父会话标题/摘要/最近事件（tests/110）。
- context_search 本地 hashed-bigram 向量余弦 `mode=vector`（tests/109）。
- data.workspace 数据层模块；模块层策略接入审批（data L0/external L3）（tests/107）。
- 3D `model_3d_generate` 本地 GLB code-render fallback；能力路由 fallback=code-render（tests/109）。
- uploads 按会话/项目作用域存储；files/raw/download/preview/save/delete 支持 conversationId 作用域（tests/115）。
- L4 rotate-l4-keys、freeze-outbound（tests/111）。
- goal.criteria 自动转 verifier manual checks（tests/110）。
- 元数据 append-only `.meta.jsonl` + 关键字段快照（tests/102）。
- 更完整 a11y：图片 alt、正 tabindex、表单标签（tests/95）。
- code-hosts 锁；单实例 runtime 租约。

## rc.6 → rc.7 完成

- 单实例运行时租约：scheduler/agents/Telegram 进程内单例由 `runtime` 租约约束，同一 data 目录第二实例拒绝（tests/112）。
- Only Ask / AgentGroup 专属页面 `/ask.html`、`/groups.html` + 主界面入口（tests/113）。
- context_search 增加 `mode=semantic` 本地 bigram 相似（tests/109）。
- 浏览器 E2E：审批卡点击、下载附件校验（tests/95）。
- mock 模型原生 3D 工具调用端到端（tests/114）。
- 只读/3D 工具风险等级登记。

## rc.5 → rc.6 完成

| 项目 | 状态 | 证据 |
|---|---|---|
| 会话级独立工作目录 | 已实现 | 未绑定项目会话映射 `workspace/sessions/<conversationId>/`；项目会话映射项目 rootDir；文件工具/verifier 一致；跨会话/项目不可读；symlink 拦截（tests/101） |
| 其余状态文件锁 | 已扩展 | 分享/站点/权限 gate/审批权限/access tokens/信任/记忆候选/调度器原子写/Telegram 映射；进程内单例状态（scheduler/agents/Telegram 运行时）仍为单实例设计 |
| L4 其他动作 | 已实现 | rotate-root-token、revoke-all-access、disable-remote；动作绑定 challenge、二次确认、审计、回滚（tests/111） |
| 浏览器 E2E | 已扩展 | 首页/TaskDrawer、发送消息、上传附件、基本可访问性（tests/95）；审批卡全流程/下载校验未覆盖 |
| 依赖 high | 15→0 | ws/unzipper/image-size/parse5/htmlparser2/pdfjs 升级；@e965/xlsx 0.20.3；domutils 4 + isTag 兼容补丁；audit high=0 |
| 事件级上下文 | 已实现 | context_search：flow 事件（user/tool/approval/reasoning/verification）+ archive；seq/segment/citation（tests/109/110）；词面检索，不是向量语义 |
| Only Ask | 已实现最小版 | kind=ask + parentSessionId + readOnly；只读工具白名单；父会话上下文检索（tests/110）；专属 UI 未做 |
| AgentGroup | 已实现最小版 | 3 成员独立会话、群消息上限、群任务板、群审冲突/缺失（tests/106）；专属 UI 未做 |
| 四层模块 | 已实现 | control/execution/data/external、capabilities/auth/risk、数据层写能力拒绝、审批映射（tests/107） |
| 模型能力/3D | 已实现最小版 | 显式 capability 注册（不使用模型名正则）；GLB/GLTF/OBJ/STL/opaque 落盘、SHA-256/MIME、three.js 预览、下载（tests/109）；真实模型原生 3D 生成未验 |
| 一体化规划锚点 | 已实现 | Goal 背景/sourceRefs/planId/planSnapshot/constraints 持久化并注入 system（tests/110） |

## 全量测试

```text
命令：npm test（rc.31 clean clone commit 35c7ad1）
结果：tests 259 / pass 259 / fail 0 / skipped 0
耗时：986065.716059 ms（clean clone）；主工作树 926720.980978 ms
```

```text
命令：npm run test:security
结果：25/25 通过；耗时 101.81 秒
```

```text
audit gate：critical=0 high=0 moderate=6 low=1 — RESULT PASS
```

## 干净克隆 / health

clean clone 259/259；release-check --start 清理旧端口后 PASS；rc.31 health：`{"ok":true,"version":"1.0.0-rc.6","name":"aegis","browserAvailable":true,"office":false}`；release-check 前需清理占用 31888 的旧测试服务。

## 仍未完成 / 未外部验证（如实）

- 本轮之后仍可能有非外部改进：OAuth providers 只内置端点/scope 预设，真实 OAuth 应用凭证仍需外部；a11y 是自动化测试不是人工 WCAG/屏幕阅读器认证；多实例是 leader + 文件锁，不是分布式数据库/无主合并；学习型 embedding 是本地 PPMI/Skip-gram，不是大模型 embedding；真实外部 3D 模型未验证。

- 进程内单例由 runtime 租约强制单实例；不支持多实例状态合并（明确设计约束）。
- Only Ask/AgentGroup 页面为最小版；AgentGroup 自动派发按顺序执行，不做自由群聊。
- context_search 向量为本地 hashed-bigram（非学习型 embedding/外部向量库）。
- 浏览器 E2E 覆盖发送/上传/下载/审批卡/基础 a11y；不是完整 WCAG 全量审计。
- 3D 已有 mock 模型原生调用与本地 GLB code-render fallback；真实外部 3D 模型未验证。
- 外部依赖：真实 OAuth/SSH/Cloud、Windows 真机、50 任务真实基线、签名安装器/自动更新、GitHub remote/Actions。

## 最终判定

- `[x]` rc.30 之后新增项已收口（embedding i18n、状态写入清单生成）
- `[x]` 全量 259、clean clone 259、audit critical/high/moderate/low 全 0、release-check PASS、bundle 校验
- `[x]` 可打 `v1.0.0-rc.6`；**仍不是 1.0.0 正式版**
