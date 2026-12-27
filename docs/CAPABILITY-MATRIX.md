# aegis 能力矩阵（今晚最大范围）

> 评分按“行为 + 测试 + 文档 + 对抗条件”，不是按代码行数。当前分数为保守估计，最终以实际测试/证据为准。

| 模块 | 旧分 | 新分 | 证据（测试/命令） | 剩余差距 |
|---|---:|---:|---|---|
| 模型网关 | 2 | 2 | 现有 LLM 测试 | provider 全量能力/thinking 适配未全验 |
| 智能体循环 | 2 | 2 | 适配层 tests/84 | step 落盘、取消传播仍在 Phase 2 |
| 上下文记忆 | 2 | 2 | 记忆测试 | token 预算/检索边界仍为 B |
| 工具运行时 | 2 | 2 | tests/84 ToolRuntime | 完整 registry/schema 仍为适配层 |
| 编码工作流 | 2 | 2 | 现有编码测试 | 不追 Codex repo 级能力 |
| 长时任务 | 2 | 2 | durable runtime 测试 | resume/重试/幂等增量 Phase 2 |
| 多智能体 | 2 | 2 | agents 测试 | 预算/权限/原子认领 Phase 2 |
| 连接器协议 | 2 | 2 | 仅现有 connectors | ConnectorHub mock Phase 1 |
| 产物共享 | 2 | 2 | 现有分享/产物测试 | 不追分享生态 |
| 交互分发 | 1 | 2 | Session API + TaskDrawer/ApprovalCard/ArtifactShelf tests/83 | 全量 UI 自动化审计待补 |
| 安全治理 | 1 | 2 | P0-CLOSURE/tests/77-80、L4 协议 | L4 lockdown Phase 1；真实外部验收缺 |
| 可扩展性 | 2 | 2.5 | 模块契约 + 启停 audit tests/82 | health/permissions 完整端到端待补 |

今晚目标：Phase 1 + Phase 2 完成后回收更新；不承诺 31.5。
