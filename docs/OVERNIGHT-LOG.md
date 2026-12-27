# aegis 通宵自主执行日志

格式：时间 | 项 | 状态 | 测试命令/证据 | 备注。只写真实结果；未验证写未验证。

```text
2026-12-27 18:55 | Phase 0 开始 | - | 只补 Must ship B；不加新功能 | 目标 22:30 前全 A
2026-12-27 19:00 | #9 Session API | A | tests/83 扩展（创建/列表/详情/消息/事件/幂等） | /api/sessions
2026-12-27 19:00 | #10 模块启停 audit + health | A | tests/82 通过 | audit + health 接口
2026-12-27 19:00 | #5 仓库卫生 | A | 测试报告移出仓库；release-check 通过 | 外部证据目录 /root/workspace/aegis-release-evidence/
2026-12-27 19:00 | #6 元数据 | A | package.json 1.0.0-preview.1/MIT/repository-homepage-bugs | 后续 preview.2 同步
2026-12-27 19:00 | #7 文档 | A | README/SECURITY/CONTRIBUTING 按模板 | P0-CLOSURE 已链接
2026-12-27 19:12 | #8 CI | A（本地验证） | security 子集 23/23；全量 179/179；release job 就绪 | GitHub 未 push，未远端实跑
2026-12-27 19:26 | Phase 3 收尾 | A | preview.2 全量 185/185；干净克隆 185/185；release-check PASS；health 200 | tag v1.0.0-preview.2；preview.1 @ 923c9a6 保留
2026-12-27 19:20 | Phase 1 #17 L4 lockdown | A | tests/87；二次确认/撤销/远程关闭/主令牌轮换/审计 | AEGIS_SAFE_MODE=0 验证远程关闭；安全模式仍可用
2026-12-27 19:20 | Phase 1 #13 ConnectorHub | A（协议 v0 / mock） | tests/88 install-enable-health-invoke-disable-uninstall + audit | 真实 OAuth 仍为 C；external blocked
2026-12-27 19:20 | Phase 1 #14 ExecutionTarget | A（mock 接口） | tests/84 mock ssh/docker/cloud：超时/取消/产物 | 真实 SSH/Docker/Cloud 仍为 B/blocked
2026-12-27 19:20 | Phase 1 交互分发 | A（API/静态） | tests/83 Session API + TaskDrawer/ApprovalCard/ArtifactShelf | 浏览器 E2E 未做
2026-12-27 19:20 | Phase 1 可扩展性 | A | tests/82 manifest/health/permissions/enable-disable audit | 签名安装/外部模块未做
2026-12-27 19:20 | Phase 2 step 落盘 + 取消 | A/B+ | tests/89：工具后 checkpoint 可见 lastTool；取消后不再请求下一轮 | kill -9 自动恢复未端到端测
2026-12-27 19:20 | Phase 2 token 预算 | A | tests/84：保留 system+最后一条，裁剪较早消息 | 估算非 tokenizer
2026-12-27 19:20 | Phase 2 durable 重试/幂等 | A | tests/91：同 idempotencyKey 不重复；取消后可重试；retry 幂等 | resume 以 checkpoint/retry 为准，非完整 runner
2026-12-27 19:20 | Phase 2 跨进程锁 | A | tests/90：两个进程并发写 30 条不丢 | 当前覆盖 durable tasks；其他状态文件未全部覆盖
2026-12-27 19:20 | Phase 2 多代理原子认领 | A | tests/92：两个进程同时认领仅一个成功 | 每代理预算见 preview.3
2026-12-27 19:35 | Phase 2 多代理预算/权限 | A | tests/93：maxTurns 预算阻止第二次模型调用；角色 read_only/read_write | preview.3
2026-12-27 19:46 | Phase 3 preview.3 收尾 | A | 全量 186/186；干净克隆 186/186（约 392s）；release-check PASS；health 200 | tag v1.0.0-preview.3；bundle 待生成
```

## Blocked（外部依赖，今晚不做）

- #12 50 任务真实基线：需要真实模型 API Key/预算。
- #13 真实 OAuth 连接器：需要 GitHub/Google/Notion/飞书凭证与回调域名。
- #14 真实 SSH/Cloud：需要目标机/云账号；Docker 真实适配未验证。
- #16 Windows 真机验收：需要 Windows 硬件/Office/杀软/OneDrive。
- #18 安装器/签名/自动更新：需要证书/更新服务器。
- 浏览器 UI E2E / 多代理预算执行 / kill -9 自动恢复 / 全量状态跨进程锁：未完成或仅部分。

## 规则提醒
- P0 回归立即停；每项必须有测试；不把 B 写 A；不 force push/不重写旧 tag；不配 remote。
