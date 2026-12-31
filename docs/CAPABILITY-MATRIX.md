# aegis 能力矩阵（今晚最大范围）

> 评分按“行为 + 测试 + 文档 + 对抗条件”，不是按代码行数。保守估计；不承诺 31.5。

| 模块 | 旧分 | 新分 | 证据（测试/命令） | 剩余差距 |
|---|---:|---:|---|---|
| 模型网关 | 2 | 2 | 现有 LLM 测试 | provider 全量能力未全验 |
| 智能体循环 | 2 | 2.5 | tests/89 step checkpoint + cancel；tests/97 真实子进程 SIGKILL + 续跑；tests/16 取消 | 非彻底重写；崩溃恢复为 checkpoint 续跑 |
| 上下文记忆 | 2 | 3 | tests/84 gpt-tokenizer 真实预算、抽取式 compact、检索置信度/作用域边界 | 语义摘要需模型；检索仍为本地词面/标签 |
| 工具运行时 | 2 | 2.5 | tests/84 ToolRuntime 适配层；tests/101 项目 rootDir 隔离 | 完整 registry/schema 未重写；未绑定项目仍共享全局 workspace |
| 编码工作流 | 2 | 2 | 现有编码测试 | 不追 Codex repo 级能力 |
| 长时任务 | 2 | 2.5 | tests/91 retry/idempotency；tests/90/98 跨进程锁；tests/97 SIGKILL 手动续跑；tests/76 durable runtime | 自动恢复/pending worker 未实现；重试为派生任务 |
| 多智能体 | 2 | 2.5 | tests/92 原子认领；tests/93 每代理 maxTurns 预算/权限元数据 | 分工/跨代理协调仍有限 |
| 连接器协议 | 2 | 2.5 | tests/88 ConnectorHub + echo mock 全生命周期 | 真实 OAuth 连接器 = C |
| 产物共享 | 2 | 2 | 现有分享/产物测试 | 不追分享生态 |
| 交互分发 | 1 | 2.5 | tests/83 Session API；tests/94 mock LLM 成功回合；tests/95 Playwright 浏览器 smoke | 全页面/可访问性 E2E 仍有限 |
| 安全治理 | 1 | 2.5 | tests/77–80 P0；tests/87 L4 lockdown；P0-CLOSURE；audit gate | 真实外部验收缺；其他 L4 动作未接；14 high 已记录接受 |
| 可扩展性 | 2 | 2.5 | tests/82 manifest/health/permissions/enable-disable audit + 3 示例 | 签名安装/外部模块/市场未做 |

**合计：29.0 / 36**（保守，不含外部因素）。rc.3 全量/干净克隆见 P0-CLOSURE；gpt-tokenizer/compact tests/84、团队任务创建锁 tests/92 扩展 已加。12 产品中位约 31.5，外部依赖项（真实 OAuth/SSH/Windows/50 任务/签名）今晚不做；不承诺 31.5。
