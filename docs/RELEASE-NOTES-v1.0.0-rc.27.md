# aegis v1.0.0-rc.27 — multi-resource state transaction WAL

## 完成
- `state-tx`：跨进程事务锁 + 快照日志；多文件写入抛错自动恢复；启动 `recoverStateTransactions()` 恢复崩溃遗留 journal；会话删除接入（tests/149）。
- 无主角色租约 + 文件锁 + 事务 WAL；仍不是 Raft/分布式事务数据库。

## 验证
主工作树 253/253（616.93 秒）；clean clone def92e6 253/253（640.50 秒）+ release-check PASS；安全 25/25；audit 全 0；health `{"ok":true,"version":"1.0.0-rc.27","name":"aegis","browserAvailable":true,"office":false}`。

## 仍缺
- 人工 WCAG/屏幕阅读器认证。
- 真实 OAuth provider/真实 embedding 模型权重/服务。
- 跨节点多资源分布式事务（当前 WAL 是单 data 目录、共享文件系统）。
- 隐藏失败/并发/UI 路径未穷尽。
- 运行中进程自替换更新。
