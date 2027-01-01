# aegis v1.0.0-rc.22 — optional external embedding provider

## 完成
- 新增 OpenAI-compatible `/embeddings` provider（配置 `embedding.baseUrl/model/apiKey`）；`context_search mode=provider`；未配置时明确错误（tests/140）。
- 配置接口接受 embedding 字段；公共配置只展示 baseUrl/model/hasApiKey/masked。
- 本地 PPMI + Skip-gram 仍为默认 fallback；真实模型权重/服务是外部条件。

## 仍缺
- 真实 embedding 模型服务/权重（外部）。
- 人工 WCAG/屏幕阅读器认证。
- 无主分布式事务/合并（leader + failover + 文件锁）。
- 隐藏失败/并发/UI 路径未穷尽。
