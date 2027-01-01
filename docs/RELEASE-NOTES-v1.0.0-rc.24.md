# aegis v1.0.0-rc.24 — apply/rollback, backup API, OAuth page, 3D shapes

## 完成
- 更新包 **实际 apply/rollback**：验签+SHA → 备份 target → 解压覆盖；失败自动回滚；`applyUpdatePackage`/`rollbackUpdate`/CLI `apply:update`（tests/142）。
- **备份 API**：`POST /api/backup`、`GET /api/backups`、`POST /api/backup/restore`（root/local + config.write；恢复需重启提示）（tests/143）。
- **OAuth 浏览器入口**：`/connectors.html` 选择 provider、clientId/secret、开始授权；回调 `?redirect=1` 跳回页面（tests/144）。
- **3D**：sphere/cylinder 程序化 GLB（tests/109）。
- 无主角色租约/故障接管、backup/restore CLI、embedding provider 保留。

## 验证
主工作树 248/248（544.01 秒）；clean clone 08be460 248/248（588.14 秒）；安全 25/25；audit 全 0；release-check PASS；health `{"ok":true,"version":"1.0.0-rc.24","name":"aegis","browserAvailable":true,"office":false}`。

## 仍缺
- 人工 WCAG/屏幕阅读器认证。
- 真实 embedding 模型权重/服务；真实 OAuth provider 应用 API 验证。
- 无主多实例仍为角色租约+文件锁，不是 Raft/无主事务数据库/跨节点多资源事务。
- 状态锁形式化全覆盖证明、隐藏失败路径穷尽。
- 更新 apply 只对目标目录生效；不自动替换正在运行的进程/服务重启。
