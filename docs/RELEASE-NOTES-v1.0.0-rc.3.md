# aegis v1.0.0-rc.3 — tokenizer/compact + team-task locks

> **Release Candidate / developer preview; not production.**
> 外部依赖（真实 OAuth/SSH-Cloud/Windows/50 task baseline/签名安装器）仍未完成。

## Added since rc.2
- **ContextEngine**：`gpt-tokenizer` 真实 token 计数（cl100k 风格）；`build` 的 maxTokens 预算基于真实计数；`compact` 改为抽取式摘要（优先目标/验收/未完成/结论）；`retrieve` 增加置信度、limit/maxResults、作用域边界。
- **团队任务跨进程锁**：`createTeamTask`/`updateTeamTask` 增加文件锁；两个进程各创建 10 条，最终 20 条不丢（测试 tests/92 扩展）。
- 继承 rc.2：kill -9 手动续跑（启动不自动恢复）、跨进程会话锁、rc.1 发布工程收尾。

## Verification
```text
npm ci && npm test
194 / 194 通过 / 0 失败 / 约 579 秒（干净克隆 commit 84a783f）；安全子集 25/25（约 110 秒）；release-check --start PASS；health 200（version=1.0.0-rc.3）

npm run test:security
bash scripts/release-check.sh --start
AEGIS_AUDIT_REGISTRY=https://registry.npmjs.org npm run audit:gate
git bundle verify aegis-preview.bundle
```

## Known limitations
- 50 任务真实基线/真实 OAuth/真实 SSH-Docker-Cloud/Windows/安装器签名未完成。
- 会话存储仍为每轮整文件原子重写（已有历史上限/归档）；P2-10 未改 append-only/分片。
- 跨进程锁覆盖 durable tasks + withConversationLock + team tasks；其他状态文件未全部覆盖。
- L4 只有 lockdown 具体动作；PTC 等待隔离 worker；浏览器仅 smoke。
- 14 high 依赖风险已记录接受，正式 1.0.0 前需继续升级/替换。
