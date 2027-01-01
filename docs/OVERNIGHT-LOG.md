# aegis 通宵自主执行日志（最终版）

日期：2026-12-27。规则：只写真实结果；外部阻塞/未完成项单独标注；不把 B 写成 A。

```text
2026-12-27 18:55 | Phase 0 开始 | - | 只补 Must ship B；不加新功能 | 目标 22:30 前全 A
2026-12-27 19:12 | Phase 0 收口 | A（本地） | 179/179；干净克隆 179/179；health 200 | preview.1 @ 923c9a6
2026-12-27 19:20 | #17 L4 lockdown | A | tests/87 二次确认/撤销/远程关闭/主令牌轮换/审计 | 其他 L4 动作未接
2026-12-27 19:20 | #13 ConnectorHub echo mock | A（协议 v0/mock） | tests/88 全生命周期+audit | 真实 OAuth 为外部
2026-12-27 19:20 | #14 ExecutionTarget mocks | A（mock 接口） | tests/84 超时/取消/产物 | 真实 SSH/Docker/Cloud 为外部
2026-12-27 19:20 | Session API | A | tests/83 创建/列表/详情/事件/幂等 | preview.3 后补成功回合 E2E 与浏览器 smoke
2026-12-27 19:20 | 模块契约 | A | tests/82 manifest/health/permissions/enable-disable audit | 签名安装/外部模块未做
2026-12-27 19:35 | Phase 2 多代理预算/权限 | A | tests/93 maxTurns 门禁/角色元数据 | 分工/跨代理协调仍有限
2026-12-27 19:46 | Phase 3 preview.3 | A（本地） | 186/186；干净克隆 186/186；bundle | preview.3 @ e862325；仍有非外部 B+
2026-12-27 21:55 | P0-CLOSURE 重生成 | A（待最终 tag 写入） | 最终 tag 一次 npm test/干净克隆/release-check/health | 见 docs/security/P0-CLOSURE.md
2026-12-27 21:55 | SECURITY/社区模板/元数据 | A（本地） | SECURITY 更新；CODE_OF_CONDUCT；Issue/PR 模板；移除 repository/homepage/bugs 占位（暂无公开 remote） | 无真实 remote，不能直接发布到 GitHub
2026-12-27 21:55 | Session API 成功 E2E + 浏览器 smoke | A | tests/94 mock LLM 成功回合/幂等/事件；tests/95 Playwright 首页+TaskDrawer | 浏览器 smoke 需本机 Chromium；CI 无浏览器时 skip
2026-12-27 21:55 | file-lock 心跳/崩溃接管 | A | tests/90 长持有不抢锁、SIGKILL 接管；owner pid/host/token/heartbeat | 锁仍主要覆盖 durable tasks
2026-12-27 21:55 | P1-5 / P1-9 回归 | A | tests/96 并发 runAgentTurn 消息不丢；记忆/MCP 注入标注+清洗 | 标注是缓解，不是硬隔离
2026-12-27 21:55 | npm audit triage | A（记录接受） | critical=0；high=14 全部登记；audit:gate PASS | 1.0 正式版前继续升级/替换
2026-12-27 21:55 | P2-10 存储 | B（已文档） | README/What's not here yet 明确仍是整文件原子重写；已有历史上限/归档 | append-only/分片未做
2026-12-27 21:55 | browser E2E | A（smoke） | tests/95 单窗口/TaskDrawer；未覆盖全部交互 | 可访问性/全页面 E2E 仍有限
2026-12-27 21:55 | tag 历史/回滚/bundle | A（文档） | TAG-HISTORY 记录旧/新映射；ROLLBACK 升级/回滚 | 不移动旧 tag、不 force push
2026-12-27 22:15 | rc.1 收尾 | A（本地） | 全量 191/191；干净克隆 191/191；安全子集 25/25；release-check --start PASS；audit gate PASS；health 200 | tag v1.0.0-rc.1；bundle verify；外部项仍 blocked
2027-01-01 15:10 | rc.31 收尾 | A（本地）/未尽 | embedding i18n；状态写入清单；259/259
2027-01-01 14:05 | rc.30 收尾 | A（本地）/未尽 | 维护模式、状态写入清单；258/258
2027-01-01 13:30 | rc.29 收尾 | A（本地）/未尽 | 会话保存 WAL、页面 i18n；256/256
2027-01-01 13:00 | rc.28 收尾 | A（本地）/未尽 | 更新根剥离/锁、跨主机 TTL、auth-token 竞态、新页面 label/axe；255/255
2027-01-01 11:55 | rc.27 收尾 | A（本地）/未尽 | 状态事务 WAL/回滚/恢复；253/253
2027-01-01 11:15 | rc.26 收尾 | A（本地）/未尽 | 备份 UI/OAuth 跳转/篡改/权限/锁原子写；252/252
2027-01-01 10:40 | rc.25 收尾 | A（本地）/未尽 | embedding UI/设置 tabs a11y/状态锁审计；250/250
2027-01-01 10:15 | rc.24 收尾 | A（本地）/未尽 | apply/backup API/OAuth 页面/3D；248/248
2027-01-01 09:15 | rc.23 收尾 | A（本地）/未尽 | 无主角色租约；CLI；provider；245/245
2027-01-01 03:15 | rc.21 收尾 | A（本地）/未尽 | 移动端 a11y；preview/download 作用域；243/243
2027-01-01 02:50 | rc.20 收尾 | A（本地）/未尽 | 群消息跨实例锁；双实例并发；242/242
2027-01-01 02:30 | rc.19 收尾 | A（本地）/未尽 | leader 故障接管；241/241
2027-01-01 02:10 | rc.18 收尾 | A（本地）/未尽 | 英文 axe/fuzz/混合语义；240/240
2027-01-01 01:45 | rc.17 收尾 | A（本地）/未尽 | a11y 语义；OAuth 重放；anchor 锁；239/239
2027-01-01 01:25 | rc.16 收尾 | A（本地）/未尽 | 动态 i18n；双实例集成；238/238
2027-01-01 01:00 | rc.15 收尾 | A（本地）/非外部未全部完成 | OAuth provider 特化；自审清单；236/236 | 继续
2027-01-01 00:25 | rc.14 收尾 | A（本地）/仍有边界 | 12 项本地增强；235/235 | tag v1.0.0-rc.14
2026-12-31 23:05 | rc.13 收尾 | A（本地）/仍有边界 | OAuth2 通用连接器；群冲突裁决；durable/takeover 锁；焦点陷阱/aria-live；230/230 | tag v1.0.0-rc.13
2026-12-31 22:10 | rc.12 收尾 | A（本地）/仍有边界 | PPMI 学习型 embedding；200000 事件；多轮群聊；MCP state 锁；设置/任务 axe；键盘；路由审计；228/228 | tag v1.0.0-rc.12
2026-12-31 21:40 | rc.11 收尾 | A（本地）/仍有边界 | 独立 root 应急身份；L4 本机/root 门禁；远程 admin 不可 L4；224/224 | tag v1.0.0-rc.11
2026-12-31 21:00 | rc.10 收尾 | A（本地）/仍有边界 | webhook ExternalConnector；L4 release signing；AgentGroup parallel；axe ask/groups/en；223/223 | tag v1.0.0-rc.10
2026-12-31 20:35 | rc.9 收尾 | A（本地）/仍有边界 | 强制文件作用域；群消息工具；全量事件检索；criteria→verifier；audit 全0；axe WCAG 0；L4 9动作；222/222 | tag v1.0.0-rc.9
2026-12-31 19:15 | rc.8 收尾 | A（本地） | 自动续跑；群派发；Only Ask 父上下文；向量检索；模块审批；GLB fallback；uploads 作用域；L4 更多动作；meta append-only；221/221 | tag v1.0.0-rc.8
2026-12-31 18:30 | rc.7 收尾 | A（本地） | 单实例租约；专属 UI 页面；语义检索；审批/下载 E2E；mock 3D 端到端；216/216 | tag v1.0.0-rc.7
2026-12-31 17:32 | rc.6 收尾 | A（本地，全部非外部 MVP） | 会话级隔离；L4 其他动作；high=0；context_search/Only Ask/AgentGroup/四层模块/3D/Goal 锚点；E2E 上传/可访问性；状态锁扩展 | 进程内单例/UI/语义检索/审批卡 E2E/真实 3D 生成仍是边界
2026-12-31 15:16 | rc.5 收尾 | A（本地）/B+ | 全量 203/203（干净克隆约 566s）；安全 25/25；release-check PASS；health 200；audit high=5 | 未绑定会话共享 workspace；其他状态锁/L4 其他动作/P1 架构未完成
2026-12-31 13:02 | rc.4 收尾 | A（本地）/P0-08 部分 | 全量 199/199（干净克隆约 400s）；安全 25/25；release-check PASS；health 200；audit high=15（ws 已接受） | tag v1.0.0-rc.4；P0-08 项目 rootDir 未实现
2026-12-29 22:43 | rc.3 收尾 | A（本地） | 全量 194/194（干净克隆约 579s）；安全子集 25/25；release-check --start PASS；health 200；audit gate PASS | tag v1.0.0-rc.3
2026-12-27 23:51 | rc.2 收尾 | A（本地） | 全量 193/193（约 466s）；干净克隆 193/193（约 439s）；安全子集 25/25；release-check --start PASS；health 200 | tag v1.0.0-rc.2
```

## Blocked（外部依赖，未做）

- #12 50 任务真实基线：需要真实模型 API Key/预算。
- #13 真实 OAuth 连接器：需要 GitHub/Google/Notion/飞书凭证与回调域名。
- #14 真实 SSH/Cloud：需要目标机/云账号；真实 Docker 适配未验证。
- #16 Windows 真机：需要 Windows 硬件/Office/杀软/OneDrive。
- #18 安装器/签名/自动更新：需要证书/更新服务器。
- 真实 GitHub Actions 绿勾/公开仓库：需要 remote 与 push（本地 CI 脚本与等价检查已通过）。

## P0-08 状态（部分）
- 已实现项目 rootDir（默认 `projects/<projectId>`）与项目级文件工具/verifier 隔离（tests/101）；symlink 不能逃出项目根。
- 未绑定项目的会话仍共享全局 `workspace/`；没有每会话独立 cwd。

## 非外部但仍是 B/B+（如实保留）

- kill -9：真实子进程 SIGKILL + step checkpoint，由上层重新调用续跑 tests/97 已通过（rc.2）；**不是启动自动恢复**，未实现 pending worker。
- ContextEngine：rc.3 已改用 gpt-tokenizer 真实计数、抽取式 compact、检索置信度/作用域边界；仍非语义摘要（useModel 可选）。
- 跨进程锁：durable tasks、withConversationLock 会话、团队任务创建/更新已有文件锁（tests/90/98/99）；模块/连接器/配置等其他状态文件未全部覆盖。
- 内核：增量/适配层，不是彻底重写。
- P2-10：历史上限/归档已有，仍为每轮整文件原子重写。
- 浏览器：smoke 已过；全部交互/可访问性未验。
- 其他 L4 动作未接。

## 历史注意
- 4 个旧 alpha tag 曾被移动（见 docs/TAG-HISTORY.md 的旧对象映射）；从 v1.0.0-preview.1 起不再移动任何 tag。不要 force push。
