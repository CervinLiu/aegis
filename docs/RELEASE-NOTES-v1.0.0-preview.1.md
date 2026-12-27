# aegis v1.0.0-preview.1 — 1.0 Preview

> Developer preview. 不是生产版。默认只监听 `127.0.0.1`。

## Highlights

- P0-1 至 P0-4 全部关闭，editor 令牌攻击脚本全部失败（tests/77–80）。
- 本地核心闭环：会话、任务、审批、文档/代码/网页工具、MCP、调度器、审计。
- 单窗口 MVP：Session API（`/api/sessions` 创建/列表/详情/消息/事件）+ EventLog（cursor/哈希链）+ TaskDrawer + ApprovalCard + ArtifactShelf（文件/产物入口）。
- 模块最小契约：manifest + actions + health + permissions + enable/disable + **audit**；3 个示例。
- PTC/run_code 从注册表移除；安全模式默认收口高危路径。
- MIT 许可证；源码 + `npm` 启动，不含 EXE/安装器。

## Security

- 六条 HTTP 命令路径收口到统一能力层；editor 令牌不能执行命令。
- 配对只发受限会话；未认证 `GET /` 不再下发主令牌；设置页 XSS 修复 + CSP。
- `verifier_set` / `eval_run` / `agent_respond` / `code_test` 不能绕过审批。
- PTC 默认关闭/移除，不再把宿主 `vm` 当安全边界。
- 审计哈希链 + L4 Ed25519 envelope 协议（L4 仅协议，未接具体动作）。

## Added

- `AEGIS_SAFE_MODE=1` 安全启动模式。
- `docs/security/P0-CLOSURE.md`：P0 关闭证据。
- `scripts/release-check.sh`：发布前仓库/密钥/测试/启动检查。
- `SECURITY.md` / `CONTRIBUTING.md` / `LICENSE`。
- Session API（`/api/sessions`）与模块启停审计。

## Changed

- `package.json`：`private: false`，`license: MIT`，补 `repository/homepage/bugs`。
- README 重写：5 分钟启动、能力边界、What's not here yet。
- 版本号：`1.0.0-preview.1`。

## Known limitations

- 50 任务真实基线未跑（只有 dry-run；需真实模型 Key）。
- OAuth 连接器 / ConnectorHub 未实现。
- ExecutionTarget 仅 local；SSH/Docker/Cloud 为 planned。
- AgentLoop/ContextEngine 仍是适配层，不是彻底重写。
- Windows 真机未验收（COM/UIA/杀软/OneDrive/签名）。
- L4 envelope 只有协议，未接具体动作。
- 无安装器/签名/自动更新。

## Verification

```text
npm ci && npm test
179 / 179 通过 / 0 失败 / 约 326 秒（commit 2f1e341；干净克隆 commit 8749fdc 同样 179/179）

npm ci && AEGIS_SAFE_MODE=1 npm start
curl -fsS -H "X-WH-Token: $(cat data/auth-token)" http://127.0.0.1:31888/api/health
→ 200 {"ok":true,"version":"1.0.0-preview.1","name":"aegis","browserAvailable":false,"office":false}
```

## Upgrade

从 0.9.20/0.9.22-alpha 升级：备份 `data/`，`npm ci`，`AEGIS_SAFE_MODE=1 npm start`。本版不保证旧数据格式向前兼容；先备份再升级。
