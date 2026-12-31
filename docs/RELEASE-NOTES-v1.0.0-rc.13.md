# aegis v1.0.0-rc.13 — OAuth2 connector, group adjudication, locks, focus a11y

> Release Candidate / developer preview。

## 完成
- **通用 OAuth2 数据源连接器**：`oauth2` 内置 connector；`oauth/start` 生成 state + PKCE S256；`oauth/callback` 换 token；`oauth/refresh`；`invoke get` 用 access token 发起授权 GET；token 存 `data/connector-tokens.json`（0600 + 文件锁）；本地 mock OAuth server 测试（tests/125）。真实 provider（Gmail/GitHub/Notion/飞书）仍需要外部凭证和回调。
- **AgentGroup 冲突自动裁决**：抽取成员 `key=value` 声明；规则优先 → 多数决 → 平局/无规则升级人工；`POST /api/groups/:id/adjudicate`；裁决记录持久化、群消息播报（tests/126）。
- **状态锁**：durable task/产物写入加锁；takeover 快照锁；MCP state 持久化锁（rc.12）。
- **a11y**：模态焦点陷阱（Tab/Shift+Tab）、关闭后焦点归还、`aria-live` 播报模态开关；设置/任务抽屉 axe 仍 0（tests/118/123）。

## 外部条件
真实 OAuth provider 凭证/回调、真实 SSH/Docker/Cloud、Windows 真机、50 任务真实基线、安装器/自动更新、GitHub Actions、真实外部 3D 模型。

## 仍非外部边界（如实）
- OAuth2 是通用协议实现，未内置 Gmail/GitHub/Notion/飞书的 provider 特化与真实凭证。
- 学习型 embedding 是 PPMI 共现；a11y 是自动化测试，不是完整人工 WCAG/屏幕阅读器认证。
- 状态锁覆盖主要持久化状态；进程内单例仍由 runtime 租约限制。
