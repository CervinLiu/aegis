# 非外部缺口自审（rc.15）

结论：**仍不能说“全部非外部项做完”**。以下按“已做/仍缺”列出。

## 已做（有测试）
- 上下文快照分享、脱敏、吊销；Skip-gram/word2vec + PPMI；OAuth2 通用协议 + provider 预设/Notion/Feishu 适配（本地 mock）；AgentGroup 多轮/并行/群消息/冲突裁决；MCP/agents/durable/takeover 等状态锁；axe 多页/设置/任务抽屉 + 键盘/焦点陷阱/aria-live；路由权限清单；多实例 leader；更新 manifest SHA/Ed25519 验证；cube/pyramid GLB；zip 备份/恢复；groups/ask 静态翻译 + 响应式；旧数据迁移启动调用。

## 仍缺（非外部）
1. groups/ask 的**动态文案**（JS 生成的任务/消息/错误）未完全 i18n；静态页仅覆盖静态节点。
2. **人工 WCAG/屏幕阅读器认证**无法只靠本机自动化；axe+键盘+ARIA 测试不是认证。
3. 多实例是 **leader + 文件锁**，不是无主分布式合并；worker 共享文件状态但无分布式事务/CAS 语义，状态锁对进程内单例仍靠租约。
4. **隐藏失败/并发/UI 路径**未穷尽；235+ 测试不等于所有路径行为验证。
5. **学习型 embedding 是本地 PPMI/Skip-gram**，不是大模型语义 embedding；无跨语言/长上下文语义保证。
6. **OAuth provider 真实应用凭证/回调**与真实数据源 API 未验证（外部）。
7. 发布签名是本地 Ed25519；无证书链/安装器签名/自动更新落地（外部证书/安装器）。
8. 真实外部 3D 模型、Windows 真机、50 任务真实基线、GitHub Actions（外部）。

## 下一步优先级
动态 i18n → 人工 a11y 清单/辅助技术可行性 → 多实例一致性测试/租约失效场景 → 并发/fuzz 路径 → 本地 embedding 质量评估（不下载外部模型）。
