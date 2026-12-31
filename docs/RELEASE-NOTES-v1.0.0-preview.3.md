# aegis v1.0.0-preview.3 — Per-agent budget/permissions

> Developer preview. 不是生产版。

## Added since preview.2

- 子代理每代理预算：`spawnAgent({budget:{maxTurns}})`；超过预算在发起下一次模型调用前失败并记录 `lastError`（tests/93）。
- 子代理权限元数据：角色 `general` → `read_write`；`explore/review/research/plan` → `read_only`（实际只读执行沿用现有 runAgentTurn 权限）。
- 保留 preview.2 全部能力：L4 lockdown、ConnectorHub echo mock、ExecutionTarget mocks、step checkpoint/取消传播、ContextEngine token 预算、durable 重试/幂等、跨进程 durable 锁、团队任务原子认领、模块 health/audit。

## Verification

```text
npm ci && npm test
186 / 186 通过 / 0 失败 / 约 377 秒（代码/版本提交 c3ec46f）；干净克隆 commit c3ec46f：186/186，约 392 秒；release-check PASS；health 200
```

## Known limitations
同 preview.2：真实 OAuth/SSH-Cloud、Windows、50 任务真实基线、安装器/签名、其他 L4 动作未做；kill -9 手动续跑（未实现自动恢复）未端到端测。
