# 状态锁审计矩阵（rc.25）

| 状态 | 模块 | 机制 |
|---|---|---|
| 会话锁/元数据 | store.js / conversation lock | 文件锁 + 原子写/append-only 日志 |
| 配置 | config.js | withFileLock |
| access tokens | p0/access.js | withFileLock |
| agents registry | p0/agents.js | withFileLock |
| code hosts | p0/code-hosts.js | withFileLock |
| projects | p0/projects.js | withFileLock |
| shares | p0/shares.js | withFileLock |
| sites | p0/sites.js | withFileLock |
| team tasks | p0/team-tasks.js | withFileLock |
| groups index/messages | p0/groups.js | withFileLock |
| trust | p0/trust.js | withFileLock |
| approvals/permissions | p0/approvals.js / policy-gates.js | withFileLockSync |
| MCP state | p0/mcp-state.js | withFileLockSync + JSON |
| durable tasks/artifacts | p0/durable-task.js | withFileLock |
| takeover snapshot | p0/takeover.js | withFileLockSync |
| anchor | p0/anchor.js | withFileLock |
| connectors/oauth tokens | kernel/connector-hub.js/connector-oauth.js | withFileLockSync |

## 例外/边界
- 进程内单例（旧 leader 时代）已改为无主角色租约；角色租约由 singleton 锁目录 + heartbeat 管理。
- 备份 zip/更新目标目录是文件输出，不是共享状态；没有跨节点事务。
- 多资源事务（例如同时改会话+任务+配置）不原子；当前是分资源锁 + 幂等/重试。
- 单实例 runtime 模式仍是单进程租约；多实例模式才允许多个 runtime。
