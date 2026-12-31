# aegis v1.0.0-rc.7 — 非外部边界收口

> Release Candidate / developer preview。

## 完成
- **单实例运行时租约**：`acquireSingleton('runtime')`；scheduler/agents/Telegram 为进程内单例，同一 data 目录第二实例被拒绝；stale pid 接管；测试 tests/112。
- **Only Ask / AgentGroup 专属页面**：`/ask.html`、`/groups.html`，主界面侧栏入口；群组页面可创建群组/查看线程/任务/群审；Only Ask 可创建只读问答会话；Playwright 测试 tests/113。
- **语义事件检索**：`context_search` 增加 `mode=semantic` 本地 bigram 相似；与 lexical 共用事件/归档/citation；tests/109。
- **浏览器 E2E 审批与下载**：审批卡点击允许后继续；附件下载事件校验；tests/95。
- **mock 模型原生 3D 端到端**：模型第一轮调用 `model_3d_save` → 落盘/注册/three.js 预览；tests/114。
- 只读工具风险登记：context_search/session_search/session_trace/artifact_3d_list L0；model_3d_save L1。

## 验证
主工作树 216/216（620.98 秒）；clean clone commit 0400648 216/216（551.42 秒）；安全子集 25/25；audit high=0；release-check PASS；health `{"ok":true,"version":"1.0.0-rc.7","name":"aegis","browserAvailable":true,"office":false}`。
