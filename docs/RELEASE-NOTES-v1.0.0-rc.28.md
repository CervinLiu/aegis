# aegis v1.0.0-rc.28 — update root strip, cross-host TTL, page labels

## 完成
- 更新 apply 识别单一根目录并剥离（真实发布 zip 根 `aegis-.../`）；跨进程 update 锁（tests/142）。
- 租约跨主机用 30s 心跳 TTL 判断，不再对其他主机立即抢占（tests/150）。
- connectors/backup 页面补 label；两个页面 axe 通过（tests/151）。

## 验证
主工作树 255/255（743.10 秒）；clean clone 2f13a81 255/255（790.31 秒）+ release-check PASS；安全 25/25；audit 全 0；health `{"ok":true,"version":"1.0.0-rc.28","name":"aegis","browserAvailable":true,"office":false}`。

## 仍缺
- 人工 WCAG/屏幕阅读器认证。
- connectors/backup 动态文案 i18n、设置 embedding 字段 i18n 仍不完整。
- 其他多资源操作未接入事务 WAL；跨主机租约仅 TTL，不是共识。
- 备份恢复运行中内存一致性、自替换更新、跨节点事务、隐藏路径未穷尽。
- 真实 OAuth/embedding 外部服务。
