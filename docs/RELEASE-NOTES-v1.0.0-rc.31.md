# aegis v1.0.0-rc.31 — embedding i18n + state write inventory

## 完成
- Embedding Base URL/Model/API Key/说明中英文 i18n（tests/155）。
- `docs/STATE-WRITE-INVENTORY.md` 由 `scripts/audit-state-writes.mjs` 生成；列出写调用与锁标记（tests/154）。
- 维护模式、WAL release 保留。

## 验证
主工作树 259/259（926.72 秒）；clean clone 35c7ad1 259/259（986.07 秒）+ release-check PASS；安全 25/25；audit 全 0；health `{"ok":true,"version":"1.0.0-rc.31","name":"aegis","browserAvailable":true,"office":false}`。

## 清单暴露的未加锁写入（如实，未在本轮全部修）
approval-envelope/release-signing 密钥、trajectory/checkpoint、webhooks/connectors、code-loop/task-planner、security/workspace/util 等；部分为业务输出/工具文件，部分是状态；需要逐点判定是否加锁。
