# aegis v1.0.0-rc.9 — 非外部边界第三轮收口

> Release Candidate / developer preview。

## 完成
- **文件 API 强制会话作用域**：`workspace/sessions/<id>/*`、`uploads/sessions/<id>/*` 访问必须匹配 `conversationId`；缺参 403、错会话 403；前端文件库/下载/预览/保存/删除统一带当前会话（tests/115/95）。
- **AgentGroup 成员群消息工具**：`group_info`/`group_messages`/`group_send_message`；自动派发时成员可 group-to-group 发言；非成员拒绝（tests/117）。
- **context_search 全量事件**：`readAllTrajectory` 跨所有分段，不再只取最近 2000 条；工具结果事件存储上限提升到 8000 字（tests/109）。
- **goal.criteria 可执行 verifier**：`file_exists:`/`file_contains:`/`file_hash:`/`file_size:` 等前缀转成真实 checks，其余 manual（tests/110）。
- **依赖 audit 全 0**：@mozilla/readability→0.6.0、uuid→11.1.1、css-what→8.1.0；agent 增加 axe-core；audit critical=0 high=0 moderate=0 low=0。
- **axe-core WCAG**：首页 zh 的 wcag2a/2aa/21a/21aa 违规为 0；修复文件输入 label、语言按钮可访问名、对比度（tests/118）。
- **L4 更多动作**：clear-pairings、deny-pending-approvals、reset-permissions（tests/111）。
- **agents registry 状态锁**。

## 外部依赖 blocked
真实 OAuth/SSH/Cloud、Windows 真机、50 任务真实基线、签名安装器/自动更新、GitHub Actions、真实外部 3D 模型供应商。

## 验证
主工作树 222/222（617.77 秒）；clean clone commit 4c58876 222/222（508.77 秒）；安全子集 25/25；audit critical=0 high=0 moderate=0 low=0；release-check PASS；health `{"ok":true,"version":"1.0.0-rc.9","name":"aegis","browserAvailable":true,"office":false}`。
