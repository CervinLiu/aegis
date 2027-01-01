# aegis v1.0.0-rc.29 — conversation WAL + page i18n

## 完成
- 会话保存接入多资源状态事务：messages/llm sidecar、meta.jsonl、meta snapshot 在事务 WAL 内；失败回滚（tests/149 回归）。
- connectors/backup 页面静态中英文切换（tests/152）；label/axe 通过（tests/151）。
- rc.28 更新根剥离/锁、跨主机 TTL、auth-token 竞态修复保留。

## 验证
主工作树 256/256（797.75 秒）；clean clone b794415 256/256（838.59 秒）+ release-check PASS；安全 25/25；audit 全 0；health `{"ok":true,"version":"1.0.0-rc.29","name":"aegis","browserAvailable":true,"office":false}`。

## 仍缺
- 备份恢复运行中一致性/维护模式；CLI/API 恢复时正在写入的请求未暂停。
- 状态锁审计仍是矩阵+静态源码检查，不是形式化全覆盖证明。
- 其他多资源操作（群组/任务/项目/分享）未全部接入事务 WAL。
- 人工 WCAG/真实 OAuth/真实外部 embedding 模型。
- 隐藏失败/并发/UI 路径未穷尽；自替换更新。
