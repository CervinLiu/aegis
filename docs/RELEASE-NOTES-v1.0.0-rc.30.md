# aegis v1.0.0-rc.30 — maintenance mode + state-write inventory

## 完成
- 维护模式：备份恢复 API/CLI 期间阻止新的写 API（503）；GET/health 与 `/api/backup/restore`、`/api/maintenance` 放行；root/local 可开关（tests/153）。
- 状态写入点清单脚本 `scripts/audit-state-writes.mjs` + `npm run audit:state-writes`；tests/154 验证状态模块被列出并标记锁。

## 仍缺
- 恢复期间已在途的写请求无法撤销；恢复后内存缓存仍可能过期（需重启）。
- 其他多资源操作（群组/任务/项目/分享）未全部接入事务 WAL。
- 状态写入点清单是静态扫描，不是形式化证明；仍需逐点审查。
- embedding 字段 i18n 不完整；人工 WCAG/真实外部模型/真实 OAuth。
- 隐藏失败/并发/UI 路径未穷尽；跨节点事务/共识/自替换更新。
