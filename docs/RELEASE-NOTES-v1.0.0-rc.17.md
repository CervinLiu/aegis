# aegis v1.0.0-rc.17 — a11y semantics + OAuth replay + anchor lock

## 完成
- a11y：skip link、groups/ask `<main>`、settings/task 按钮 `aria-expanded`/`aria-controls`、模态打开/关闭状态回写（tests/135）。
- OAuth state 一次性：重复 callback 被 400 拒绝（tests/125）。
- anchor 写入加异步文件锁。
- `docs/A11Y-MANUAL-CHECKLIST.md`：人工核对手册（不是认证结果）。

## 仍缺
- 人工 WCAG/屏幕阅读器认证。
- 多实例无主分布式一致性。
- 隐藏失败/并发/UI 路径未尽。
- 本地 embedding 是 PPMI/Skip-gram，不是大模型。
