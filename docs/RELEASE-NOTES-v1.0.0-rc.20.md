# aegis v1.0.0-rc.20 — cross-instance group message lock

## 完成
- 群消息追加加跨进程文件锁（读取计数+追加原子化）。
- 双实例 server 并发 20 条群消息测试不丢不坏（tests/138）。
- leader 故障接管保留（tests/137）。

## 验证
主工作树 242/242（558.77 秒）；clean clone 5144368 242/242（551.30 秒）；安全 25/25；audit 全 0；release-check PASS；health `{"ok":true,"version":"1.0.0-rc.20","name":"aegis","browserAvailable":true,"office":false}`。

## 仍缺
- 人工 WCAG/屏幕阅读器认证。
- 无主分布式事务/合并（当前 leader + 文件锁 + CAS 式写锁）。
- 隐藏失败/并发/UI 路径未穷尽。
- 大模型 embedding 未接入（本地 PPMI/Skip-gram）。
