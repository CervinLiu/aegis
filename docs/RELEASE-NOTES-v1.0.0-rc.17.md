# aegis v1.0.0-rc.17 — a11y semantics + OAuth replay + anchor lock

## 完成
- a11y：skip link、groups/ask `<main>`、settings/task 按钮 `aria-expanded`/`aria-controls`、模态打开/关闭状态回写（tests/135）。
- OAuth state 一次性：重复 callback 被 400 拒绝（tests/125）。
- anchor 写入加异步文件锁。
- `docs/A11Y-MANUAL-CHECKLIST.md`：人工核对手册（不是认证结果）。

## 验证
主工作树 239/239（557.36 秒）；clean clone a8cd31d 239/239（540.92 秒）；安全 25/25；audit 全 0；release-check PASS；health `{"ok":true,"version":"1.0.0-rc.17","name":"aegis","browserAvailable":true,"office":false}`。

## 仍缺
- 人工 WCAG/屏幕阅读器认证。
- 多实例无主分布式一致性。
- 隐藏失败/并发/UI 路径未尽。
- 本地 embedding 是 PPMI/Skip-gram，不是大模型。
