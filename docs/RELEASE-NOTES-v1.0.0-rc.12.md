# aegis v1.0.0-rc.12 — learned embedding, group chat, MCP state, a11y/kb/route audits

> Release Candidate / developer preview。

## 完成
- **本地学习型 embedding**：PPMI 共现 + 词表向量（非外部模型）；`context_search` 的 `mode=semantic/embedding` 使用共现 embedding；测试“规范/模板”共现命中。
- **历史事件检索**：`readAllTrajectory` 上限 200000；测试 20005 条事件仍找到最早 seq=1。
- **AgentGroup 多轮群聊**：`POST /api/groups/:id/chat`；多成员×有限轮次；保留 @mention；返回 transcript/review/线程（tests/121）。
- **MCP state 持久化**：`data/mcp-state.json` + 同步文件锁；重载/清除测试（tests/122）。
- **axe 扩展**：新增设置模态、任务抽屉；测试修复 `.atw-empty` 对比度（tests/118）。
- **键盘 a11y**：Tab 焦点路径、设置模态键盘打开/Esc、任务抽屉键盘开关、输入框焦点（tests/123）。
- **路由/权限清单审计**：所有 /api 路由在全局 apiAuth 后；唯一例外为 HMAC 签名 `/api/hooks/:name`；L4 路由全部 `requireRootOrLocal`（tests/124）。
- takeover 快照加锁。

## 外部条件（未验证）
真实 OAuth/SSH/Cloud、Windows 真机、50 任务真实基线、签名安装器/自动更新、GitHub Actions、真实外部 3D 模型供应商。

## 仍属本地边界（如实）
- 学习型 embedding 是小型 PPMI 共现（非神经网络/外部模型）；效果与规模有限。
- 键盘/axe 自动化不等于完整人工 WCAG/屏幕阅读器认证。
- 群聊是有轮次/成员/消息上限的调度，不是无限自由对话；冲突汇总仍是 review。
- 状态锁覆盖主要持久化状态；MCP state 已落盘加锁；进程内单例仍由 runtime 租约限制。
