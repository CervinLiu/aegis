# aegis v1.0.0-rc.19 — leader failover

## 完成
- 多实例 worker 每 3s 尝试晋升；leader 进程死亡后接管 leader 锁并启动 scheduler/auto-resume/channels（tests/137）。
- 仍为 leader + 文件锁，不是无主分布式事务。

## 验证
主工作树 241/241（550.54 秒）；clean clone 4576a6e 241/241（548.78 秒）；安全 25/25；audit 全 0；release-check PASS；health `{"ok":true,"version":"1.0.0-rc.19","name":"aegis","browserAvailable":true,"office":false}`。

## 仍缺
- 人工 WCAG/屏幕阅读器认证。
- 无主分布式一致性/事务。
- 隐藏失败/并发/UI 路径非穷尽。
- 大模型 embedding 未接入（PPMI/Skip-gram）。
