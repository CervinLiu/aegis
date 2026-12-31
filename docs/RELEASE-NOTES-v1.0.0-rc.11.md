# aegis v1.0.0-rc.11 — 独立 root 应急身份层

> Release Candidate / developer preview。

## 完成
- **root 角色**：访问令牌新增独立 root 应急身份；拥有全部能力与 `root.emergency`；`adminOnly` 路径仍只认 admin（root 不能管理 access tokens/config/permissions）。
- **L4 门禁**：L4 challenge/action 只允许本机管理会话（kind=local）或 root 应急令牌；普通远程 admin 令牌被 403 拒绝。
- **测试**：tests/120 root 身份验证；原 L4/admin 测试回归通过。

## 外部依赖 blocked
真实 OAuth/SSH/Cloud、Windows 真机、50 任务真实基线、签名安装器/自动更新、GitHub Actions、真实外部 3D 模型供应商。

## 仍非外部边界（如实）
- 真正 OAuth 数据源连接器仍需外部凭证和回调；本地 webhook 已真实可用。
- 学习型 embedding 语义检索未接入（本地 hashed-bigram 向量）。
- axe 自动审计覆盖主要页面/两种语言，不等于完整人工 WCAG。
- 真实外部 3D 模型生成未验证（本地 GLB code-render fallback 已测）。
- AgentGroup 并行派发 + 群消息工具已有，不是无限自由群聊。
