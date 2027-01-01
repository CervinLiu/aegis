# Security Policy

## Supported versions

| Version | Supported |
|---|---|
| `1.0.0-rc.22` | 是，安全修复优先 |
| `< 1.0` | 否，请升级到最新 preview |

## Reporting a vulnerability

请不要在公开 issue 里贴利用代码、令牌、个人路径或数据。

优先使用 GitHub Security Advisory（仓库 `Security` → `Report a vulnerability`）。如果不可用，请通过仓库维护者公开资料中的私密联系方式报告，并在标题写 `[SECURITY]`。

报告请包含：

- 受影响版本/commit
- 复现步骤或最小 PoC
- 影响（RCE/越权/数据泄露/拒绝服务）
- 是否已公开
- 你希望如何署名

我们会在 72 小时内确认收到；修复时间取决于严重性。没有 bug bounty。

## Scope

本版是本地优先的 developer preview。以下属于已知边界，不是漏洞：

- 默认只监听 `127.0.0.1`；你把它暴露到公网导致的风险由部署者承担。
- 真实 OAuth 连接器未实现；ConnectorHub 协议 v0 + 本地 echo mock 已实现，不要用未实现的连接器做生产集成。
- 没有 Windows 真机验收；Windows 生产使用不在支持范围。
- L4 envelope 协议已实现，并有本地 `lockdown` 动作；改审批协议/根权限/发布签名等其他 L4 动作尚未接入。
- PTC/run_code 在本预览已从注册表移除；需要独立进程/容器隔离后才能回归。
- 真实 SSH/Docker/Cloud 执行目标、Windows 真机、50 任务真实基线、安装器/签名/自动更新不在本版范围。
- 插件市场不存在；不要安装来源不明的模块。

## Security model

- 本地优先，BYO model key；aegis 不托管 Key。
- `AEGIS_SAFE_MODE=1` 收口高危命令路径。
- L3/L4 必须人工批准；模型侧工具不能代批。
- editor/受限令牌不能执行命令、不能提权、不能跨项目。
- 连接器/模块按能力授权，不按角色授权。
- 审计记录关键操作；日志不含明文 Key。

## P0 closure

发布前必须完成 `docs/security/P0-CLOSURE.md`，并用真实命令输出证明：

- P0-1 六条命令路径对 editor 令牌全部 403/审批；
- P0-2 配对只发受限会话，根路径不再下发主令牌；
- P0-3 审批矩阵不能被 `verifier_set`/`eval_run`/`agent_respond`/`code_test` 绕过；
- P0-4 PTC 不在宿主 `vm` 里执行。

没有这份证据，不要发 release。
