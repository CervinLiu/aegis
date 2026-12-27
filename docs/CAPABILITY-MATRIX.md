# aegis 能力矩阵（今晚最大范围）

> 评分按“行为 + 测试 + 文档 + 对抗条件”，不是按代码行数。保守估计；不承诺 31.5。

| 模块 | 旧分 | 新分 | 证据（测试/命令） | 剩余差距 |
|---|---:|---:|---|---|
| 模型网关 | 2 | 2 | 现有 LLM 测试 | provider 全量能力未全验 |
| 智能体循环 | 2 | 2.5 | tests/89 step checkpoint + cancel；tests/16 取消 | kill -9 自动恢复未端到端验；非彻底重写 |
| 上下文记忆 | 2 | 2.5 | tests/84 token 预算/裁剪 | 无 tokenizer；compact 仍为简化摘要；检索边界待补 |
| 工具运行时 | 2 | 2 | tests/84 ToolRuntime 适配层 | 完整 registry/schema 未重写 |
| 编码工作流 | 2 | 2 | 现有编码测试 | 不追 Codex repo 级能力 |
| 长时任务 | 2 | 2.5 | tests/91 retry/idempotency；tests/90 跨进程锁；tests/76 durable runtime | kill -9 resume 端到端未验；重试为派生任务 |
| 多智能体 | 2 | 2.5 | tests/92 原子认领；tests/93 每代理 maxTurns 预算/权限元数据 | 分工/跨代理协调仍有限 |
| 连接器协议 | 2 | 2.5 | tests/88 ConnectorHub + echo mock 全生命周期 | 真实 OAuth 连接器 = C |
| 产物共享 | 2 | 2 | 现有分享/产物测试 | 不追分享生态 |
| 交互分发 | 1 | 2 | tests/83 Session API + TaskDrawer/ApprovalCard/ArtifactShelf | 浏览器 E2E 未做；外观/可访问性待验 |
| 安全治理 | 1 | 2 | tests/77–80 P0；tests/87 L4 lockdown；P0-CLOSURE | 真实外部验收缺；其他 L4 动作未接 |
| 可扩展性 | 2 | 2.5 | tests/82 manifest/health/permissions/enable-disable audit + 3 示例 | 签名安装/外部模块/市场未做 |

**合计：27.0 / 36**（保守，不含外部因素）。preview.2 全量测试 185/185；干净克隆 185/185；preview.3 增 tests/93（待全量确认）。12 产品中位约 31.5，外部依赖项（真实 OAuth/SSH/Windows/50 任务/签名）今晚不做；不承诺 31.5。
