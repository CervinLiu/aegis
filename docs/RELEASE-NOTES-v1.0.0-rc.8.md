# aegis v1.0.0-rc.8 — 非外部边界第二轮收口

> Release Candidate / developer preview。

## 完成
- **kill -9 自动恢复**：启动扫描 running/interrupted checkpoint，自动 `runAgentTurn(skipUserTurn)` 续跑；不重复用户消息；成功后清 checkpoint；失败保留（tests/116）。
- **AgentGroup 自动派发**：`POST /api/groups/:id/dispatch` 在成员独立会话运行 AgentLoop，回写任务/群消息/群审（tests/117）。
- **Only Ask 自动父上下文**：自动注入父会话标题、摘要、最近事件（带 seq），不依赖模型主动检索（tests/110）。
- **本地向量检索**：`context_search` 增加 hashed bigram 向量余弦 `mode=vector`（tests/109）。
- **四层模块策略接入审批**：`data.workspace` 数据层模块；`data` 强制 L0、`external` 强制 L3（tests/107/82）。
- **3D code-render fallback**：`model_3d_generate` 本地生成合法 GLB 立方体；无原生 3D 能力路由 fallback=code-render（tests/109）。
- **uploads 会话隔离**：上传落到 `uploads/<session|project scope>/`；`/api/files`、raw、download、preview、save、delete 支持 `conversationId` 作用域；跨会话读取被拒（tests/115）。
- **L4 更多动作**：`rotate-l4-keys`、`freeze-outbound`（tests/111）。
- **goal.criteria 自动接 verifier**：无 verifier 时转 manual checks（tests/110）。
- **元数据 append-only**：`<id>.meta.jsonl` 每次追加；关键字段变化才写小快照 JSON（tests/102）。
- **a11y 扩展**：图片 alt、正 tabindex、表单标签检查（tests/95）。
- code-hosts 状态锁；单实例 runtime 租约。

## 外部依赖 still blocked
真实 OAuth/SSH/Cloud、Windows 真机、50 任务真实基线、签名安装器/自动更新、GitHub Actions、真实外部 3D 模型供应商。

## 验证
主工作树 221/221（628.5 秒）；clean clone commit a4ba6d5 221/221（459.4 秒）；安全子集 25/25；audit high=0；release-check PASS；health `{"ok":true,"version":"1.0.0-rc.8","name":"aegis","browserAvailable":true,"office":false}`。
