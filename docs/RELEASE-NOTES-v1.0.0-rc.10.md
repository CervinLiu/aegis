# aegis v1.0.0-rc.10 — webhook connector, release signing, parallel groups, axe pages

> Release Candidate / developer preview。

## 完成
- **真实本地 HTTP Webhook ExternalConnector**：`webhook` 内置 connector；apiKey Bearer token；POST JSON；SSRF 校验（本机默认拒绝，测试显式 WH_ALLOW_PRIVATE_FETCH=1）；审计（tests/119）。
- **L4 本地发布签名**：`rotate-release-key`、`sign-release`（Ed25519 release key，独立于审批 L4 key）；返回 publicKey/signature，可验签（tests/111）。
- **AgentGroup 并行派发**：`dispatch` 支持 `parallel:true`，多成员并发运行；群消息工具继续可用（tests/117）。
- **axe WCAG 扩展**：首页 zh/en、`/groups.html`、`/ask.html` 全部 0 违规（tests/118）。
- L4 现共 11 个动作（含 signing/rotate keys/clear pairings/deny approvals/reset permissions/freeze outbound 等）。

## 外部依赖 blocked
真实 OAuth/SSH/Cloud、Windows 真机、50 任务真实基线、签名安装器/自动更新、GitHub Actions、真实外部 3D 模型供应商。

## 仍非外部边界（如实）
- 真正 OAuth 数据源连接器（Gmail/GitHub/Notion/飞书等）仍需外部凭证与回调；本地 webhook 已真实可用。
- 根权限模型仍以现有 admin/editor/viewer + L4 二次确认为主，未建立独立 root 身份层。
- 学习型 embedding 语义检索未接入（本地 hashed-bigram 向量）。
- axe 自动审计覆盖主要页面，不等于完整人工 WCAG 审计。
- 真实外部 3D 模型生成未验证（本地 GLB code-render fallback 已测）。
