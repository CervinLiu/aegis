# aegis v1.0.0-rc.15 — OAuth provider adapters + self-audit

## 完成
- OAuth provider 特化：Notion 用 Basic + JSON token 请求；Feishu 用 JSON + 嵌套 `data.access_token`；refresh 同样适配（tests/132）。GitHub/Google 走通用表单流程。真实 provider 应用凭证/回调仍外部。
- 非外部自审清单 `docs/NON-EXTERNAL-AUDIT.md`。

## 验证
主工作树 236/236（474.13 秒）；clean clone 04c24ea 236/236（490.63 秒）；安全 25/25；audit 全 0；release-check PASS；health `{"ok":true,"version":"1.0.0-rc.15","name":"aegis","browserAvailable":true,"office":false}`。

## 未完成（自审后仍为非外部）
见 `docs/NON-EXTERNAL-AUDIT.md`：页面动态文案 i18n 未全覆盖、人工 WCAG/屏幕阅读器认证不可自动化、多实例是 leader+文件锁而非分布式无主合并、隐藏失败/并发路径仍需持续测试、状态锁对进程内单例仍靠租约。

## 外部
真实 OAuth 凭证/回调、真实外部 LLM/3D、Windows 真机、50 任务真实基线、受信任签名/安装器/自动更新、GitHub Actions。
