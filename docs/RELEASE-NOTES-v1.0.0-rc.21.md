# aegis v1.0.0-rc.21 — mobile a11y + scoped file APIs

## 完成
- 375/320 窄屏 axe、groups/ask 无横向溢出（tests/139）。
- 会话列表 `role=navigation`，修复 aria-label 禁止属性。
- preview/download 文件 API 会话作用域测试（tests/115）。

## 验证
主工作树 243/243（570.17 秒）；clean clone ceb4002 243/243（558.43 秒）；安全 25/25；audit 全 0；release-check PASS；health `{"ok":true,"version":"1.0.0-rc.21","name":"aegis","browserAvailable":true,"office":false}`。

## 仍缺
- 人工 WCAG/屏幕阅读器认证。
- 无主分布式事务/合并。
- 隐藏失败/并发/UI 路径未穷尽。
- 大模型 embedding 未接入。
