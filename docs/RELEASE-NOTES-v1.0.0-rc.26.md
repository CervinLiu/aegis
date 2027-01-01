# aegis v1.0.0-rc.26 — backup UI + OAuth redirect + permission tests

## 完成
- 备份/恢复前端 `/backup.html`：创建/列表/恢复按钮；恢复提示重启（tests/147）。
- OAuth 回调 `redirect=1` 302 到 connectors 页面（tests/148）。
- 更新篡改包拒绝且不触碰 target（tests/142）；远程 admin token 不能调用恢复 API（tests/143）。

## 验证
主工作树 252/252（560.11 秒）；clean clone a20e481 252/252（600.43 秒）；安全 25/25；audit 全 0；release-check PASS；health `{"ok":true,"version":"1.0.0-rc.26","name":"aegis","browserAvailable":true,"office":false}`。

## 仍缺
- 人工 WCAG/屏幕阅读器认证。
- 真实 OAuth provider/真实 embedding 模型权重/服务。
- 无主多实例是角色租约+文件锁，不是 Raft/无主事务数据库；多资源事务不原子。
- 隐藏失败/并发/UI 路径未穷尽。
- 运行中进程自替换更新。
