# aegis v1.0.0-rc.25 — embedding UI + state-lock audit

## 完成
- Settings API tab 新增 embedding Base URL/Model/API Key 配置；保存后 `/api/config` 生效，公共配置只返回 masked/hasKey（tests/145）。
- 设置 password/about tabs axe 通过；滚动区可聚焦、about 对比度修复（tests/118）。
- 状态锁审计矩阵 `docs/STATE-LOCK-MATRIX.md` + 模块锁检查测试（tests/146）。
- 无主角色租约、apply/rollback、备份 API、OAuth 页面、3D shapes 保留。

## 验证
主工作树 250/250（574.40 秒）；clean clone b3f4bf0 250/250（585.77 秒）；安全 25/25；audit 全 0；release-check PASS；health `{"ok":true,"version":"1.0.0-rc.25","name":"aegis","browserAvailable":true,"office":false}`。

## 仍缺
- 人工 WCAG/屏幕阅读器认证。
- 真实 OAuth provider API/真实 embedding 模型权重/服务。
- 无主多实例是角色租约+文件锁，不是 Raft/无主事务数据库；多资源事务不原子。
- 隐藏失败/并发/UI 路径未穷尽。
- 运行中进程自替换更新。
