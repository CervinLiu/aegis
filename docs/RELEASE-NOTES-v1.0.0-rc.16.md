# aegis v1.0.0-rc.16 — dynamic i18n + multi-instance integration

## 完成
- groups/ask 动态文案完整 i18n（JS 生成的任务/消息/错误/按钮），切换语言不丢状态（tests/133）。
- 双实例 server 集成测试：同一 data 目录 `AEGIS_MULTI_INSTANCE=1` 两个实例均 health，leader 锁存在（tests/134）。

## 验证
主工作树 238/238（511.81 秒）；clean clone f6fa698 238/238（543.71 秒）；安全 25/25；audit 全 0；release-check PASS；health `{"ok":true,"version":"1.0.0-rc.16","name":"aegis","browserAvailable":true,"office":false}`。

## 仍缺（非外部）
- 人工 WCAG/屏幕阅读器认证不可由本机自动化替代。
- 多实例 leader+文件锁，非无主分布式合并/分布式事务。
- 隐藏失败/并发/UI 路径非穷尽。
- 本地 embedding 是 PPMI/Skip-gram，不是大模型语义模型。
