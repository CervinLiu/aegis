# aegis v1.0.0-rc.23 — leaderless roles + backup/update CLI

## 完成
- **无主多实例**：不再用固定 leader；autoresume/scheduler/channels 三个角色各自独立租约，所有实例竞争；持有者死亡后 3s 内其他实例接管（tests/134/137）。
- **CLI**：`backup:data`、`restore:data`、`verify:update`（tests/141）。
- **可选 embedding provider**（rc.22）：OpenAI-compatible /embeddings，`mode=provider`，未配置明确错误（tests/140）；配置脱敏展示。
- 角色租约 + 状态文件锁/并发写；不是分布式事务数据库。

## 验证
主工作树 245/245（607.95 秒）；clean clone 5180b74 245/245（527.83 秒）；安全 25/25；audit 全 0；release-check PASS；health `{"ok":true,"version":"1.0.0-rc.23","name":"aegis","browserAvailable":true,"office":false}`。

## 仍缺
- 真实外部 embedding 模型权重/服务（provider 代码+本地 mock 已验）。
- 人工 WCAG/屏幕阅读器认证。
- 无主多实例仍是共享文件+角色租约，不是 Raft/无主事务数据库；无跨节点多资源 CAS/事务。
- OAuth 前端连接入口/真实浏览器回调产品化。
- 更新链只有验证 CLI，没有自动 apply/回滚执行器。
- 隐藏失败/并发/UI 路径未穷尽。
