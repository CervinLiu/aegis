# aegis v1.0.0-rc.1 — Release engineering closure

> **Release Candidate / developer preview; not production.**
> 外部依赖（真实 OAuth/SSH/Cloud、Windows 真机、50 任务真实基线、签名安装器）仍未完成；本版不宣称生产可用。

## Highlights since preview.3

- **P0-CLOSURE** 用最终 tag 的一次真实运行重新生成（见 `docs/security/P0-CLOSURE.md`；全量/干净克隆/release-check/health 均附真实输出）。
- **安全/社区文档**：`SECURITY.md` 更新（ConnectorHub echo mock、L4 lockdown、真实 OAuth 未实现）；新增 `CODE_OF_CONDUCT.md`、Issue/PR 模板。
- **仓库元数据**：暂无公开 remote；当前不填 repository/homepage/bugs（不再指向 404 或 example.invalid 占位）；`npm pack --dry-run` 可读。
- **Session API E2E**：mock LLM 验证发消息→助手回复→事件落盘→同 Idempotency-Key 不重复调用；Playwright Chromium 浏览器 smoke（单窗口 + TaskDrawer）。
- **file-lock 加固**：owner 写 pid/host/token/heartbeat；stale 清理检查 pid 存活/心跳；长持有与崩溃接管测试。
- **P1-5/P1-9 回归**：并发 `runAgentTurn` 消息不丢；记忆/MCP 注入标注与清洗回归；安全子集扩展。
- **依赖风险**：`canvas` 可选链 override 到 `@napi-rs/canvas`，critical=0；剩余 14 high 全部登记在 `docs/security/DEPENDENCY-RISK.md`，`npm run audit:gate` 拦截未登记 high/critical。
- **发布工程**：`docs/TAG-HISTORY.md` 记录 4 个旧 alpha tag 的旧/新映射（不再移动 tag）；`docs/ROLLBACK.md` 升级/回滚；git bundle 重新生成并验证。
- **P2-10**：README/What's not here yet 明确会话仍是整文件原子重写（已有历史上限/归档），未改 append-only/分片。

## Verification

```text
npm ci && npm test
191 / 191 通过 / 0 失败 / 约 394 秒（代码提交 dfabcfd；干净克隆 191/191，约 402 秒）

npm run test:security
25 / 25 通过 / 约 60 秒

bash scripts/release-check.sh --start
RESULT: PASS；health 200 {"ok":true,"version":"1.0.0-rc.1","name":"aegis","browserAvailable":false,"office":false}

npm run audit:gate
audit gate: critical=0 high=14 moderate=2 low=1 — RESULT: PASS

git bundle create aegis-preview.bundle --all
git bundle verify aegis-preview.bundle
（最终 bundle 在 tag 后生成/校验）
```

## Known limitations / B+

- 50 任务真实基线（需模型 Key）、真实 OAuth、真实 SSH/Docker/Cloud、Windows 真机、安装器/签名/自动更新未完成。
- 内核仍是增量：kill -9 手动续跑（未实现自动恢复）未端到端验收；ContextEngine 仍是估算 tokenizer；compact 简化；跨进程锁只覆盖 durable tasks；浏览器 smoke 已通过但未覆盖所有交互。
- 会话存储仍是每轮整文件原子重写（已有历史上限/归档，未改 append-only/分片）。
- L4 仅 `lockdown` 具体动作；其他 L4 动作未接。
- 依赖仍有已记录的 high（见 DEPENDENCY-RISK）；1.0 正式版前需继续升级/替换。
- 无公开 remote，GitHub Actions 未实际运行；CI workflow 与本地等价检查已通过。

## Upgrade / Rollback
见 `docs/ROLLBACK.md`：回滚代码到 `v1.0.0-preview.3` 并恢复升级前 `data/` 备份；不要只换代码不换数据。
