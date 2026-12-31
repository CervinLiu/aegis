# aegis v1.0.0-rc.5 — project cwd, append-only store, state locks, expanded E2E

> **Release Candidate / developer preview; not production.**

## Added since rc.4
- **P0-08 项目工作目录**：项目 `rootDir`（默认 `projects/<projectId>`）；项目会话 `workspace/` 经 AsyncLocalStorage 映射到项目根，文件工具与 verifier 同步；项目间文件隔离，symlink 不能逃出项目根（tests/101）。**未绑定项目的会话仍共享全局 workspace，没有每会话独立 cwd。**
- **P2-10 会话存储**：消息/LLM 历史写入侧边 append-only JSONL；元数据 JSON 不再包含完整历史、正常回合只追加数据（tests/102）；非追加变更（rewind/裁剪）原子重写侧边日志。归档仍保留。
- **状态锁**：项目/配置/模块/连接器状态写路径增加跨进程锁（tests/103）；并发项目创建与模块开关不丢。
- **浏览器 E2E**：tests/95 增加发送消息并收到 mock 助手回复（仍需本机 Chromium）。
- **依赖**：ws→8.23.4、unzipper→0.12.5、image-size→2.4.0、parse5→8.1.1、htmlparser2→12.0.0、pdfjs-dist→6.5.438（Node 动态 import + 前端 ESM 加载）；audit high 15→5。

## Remaining non-external (如实)
- 未绑定项目的会话仍共享全局 `workspace/`；无每会话 cwd。
- 其他状态文件（调度器/审批/站点/分享/渠道等）未全部加跨进程锁。
- L4 其他具体动作仍未定义/接入（只有 lockdown）。
- 浏览器 E2E 仍非全交互/可访问性覆盖。
- 剩余 5 个 high（cheerio/cheerio-select/css-select/domutils/xlsx）已记录接受；xlsx 无 npm 修复。
- rc.3 审阅的 7 项新架构（事件级上下文存储/Only Ask/AgentGroup/四层模块/3D/一体化规划）仍未实现。

## Verification
203 / 203 通过 / 0 失败 / 约 566 秒（干净克隆 commit 39eeafa）；安全子集 25/25（约 74 秒）；release-check --start PASS；health 200（version=1.0.0-rc.5, browserAvailable=true）；audit gate critical=0 high=5 moderate=3 low=1。
