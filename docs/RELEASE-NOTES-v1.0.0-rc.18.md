# aegis v1.0.0-rc.18 — English a11y, fuzz, hybrid semantic

## 完成
- groups/ask 英文切换后 axe 仍 0；修复 pageLang 被翻译循环覆盖的 bug。
- fuzz：OAuth state 篡改/文件 URL、文件路径遍历、坏备份 zip（tests/136）。
- word2vec 与 PPMI 混合评分，语义命中断言增强（tests/109）。
- 英文页面 axe 0（tests/118）。

## 验证
主工作树 240/240（547.48 秒）；clean clone 696b90a 240/240（544.19 秒）；安全 25/25；audit 全 0；release-check PASS；health `{"ok":true,"version":"1.0.0-rc.18","name":"aegis","browserAvailable":true,"office":false}`。

## 仍缺
- 人工 WCAG/屏幕阅读器认证。
- 多实例 leader+文件锁非无主分布式事务。
- 隐藏路径仍未穷尽。
- 大模型 embedding 未接入（本地 PPMI/Skip-gram）。
