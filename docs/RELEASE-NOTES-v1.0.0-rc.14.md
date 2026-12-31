# aegis v1.0.0-rc.14 — 12 项本地增强

> Release Candidate / developer preview。

## 完成（APK 不做，替换为上下文分享增强）
1. **上下文分享**：`kind=context` 快照消息/事件/goal/摘要；默认脱敏 key/password/token；公开页只读；可吊销（tests/127）。
2. **更强本地 embedding**：新增 Skip-gram + 负采样 word2vec（`mode=word2vec`），独立于 PPMI（tests/109）。
3. **OAuth provider 适配器**：GitHub/Google/Notion/Feishu 端点与 scope 预设（真实凭证外部）；本地协议测试（tests/128）。
4. **AgentGroup 更自由群聊**：多轮、@mention、并行派发、规则/多数决/升级人工的冲突裁决（tests/121/126）。
5. **状态锁**：durable task/产物、takeover、MCP state、agents、code-hosts、team/project/share/trust 等；锁覆盖审计见 P0。
6. **a11y**：axe 多页面/设置/任务抽屉、设置焦点陷阱/还原、aria-live、Tab 路径、页面双语按钮（tests/118/123）。
7. **运行路径覆盖**：路由/权限清单审计（全局 apiAuth，L4 root/local），230+ 新路径回归。
8. **多实例**：`AEGIS_MULTI_INSTANCE=1` 时不再独占 runtime；leader 选举（data/locks/leader.lock）；仅 leader 运行 scheduler/auto-resume/channels；进程测试（tests/129）。
9. **本地发布/更新验证链**：manifest SHA256 + Ed25519 验签，篡改拒绝（tests/130）。
10. **本地 3D fallback**：程序化 cube/pyramid GLB（tests/109）。
11. **数据备份/恢复**：zip + manifest 往返、路径安全（tests/131）。
12. **UI/i18n**：groups/ask 响应式布局、focus-visible、中英文切换；新页面 axe 0（tests/118）。

## 验证
主工作树 235/235（434.95 秒）；clean clone commit 7e75389 235/235（553.25 秒）；安全 25/25；audit 全 0；release-check PASS；health `{"ok":true,"version":"1.0.0-rc.14","name":"aegis","browserAvailable":true,"office":false}`。

## 仍属外部/边界（如实）
- 真实 OAuth provider 应用/凭证与回调、真实外部 LLM/3D 模型、Windows 真机、50 任务真实基线、受信任签名证书/安装器、GitHub Actions。
- 学习型 embedding 是本地 PPMI + Skip-gram，不是大模型 embedding；a11y 是自动化测试，不是完整人工 WCAG/屏幕阅读器认证。
- 多实例提供 leader 选举和文件锁；不是完整分布式数据库/无主合并；worker 共享文件状态。
- 隐藏的失败/并发/UI 路径仍需持续测试覆盖。
