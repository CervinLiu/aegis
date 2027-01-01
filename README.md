# aegis

本地优先的文档、代码与网页自主工作智能体。

> **Status: developer preview / not production.**
> 这是 `v1.0.0-rc.31`，不是 `v1.0.0` 正式版。默认只监听 `127.0.0.1`，不要直接暴露到公网。
> 安全边界与未完成项见 [What's not here yet](#whats-not-here-yet) 和 [SECURITY.md](SECURITY.md)。

## What it is

aegis 是一个可本地运行的 Agent 工作台：会话、任务、审批、文档/代码/网页工具、MCP、调度器、审计，全部跑在你自己的机器上。模型 Key 由你提供，不经过 aegis 的服务器。

设计取向是“本地优先 + 开放连接器”，不是“插件市场 + 云账号”。1.0 的目标是 DSH 类本地 Agent 的基线，不是十二个产品的全量功能对等。

## Quick start

要求：Node.js >= 22.5（推荐 22 LTS），npm。

```bash
npm ci
AEGIS_SAFE_MODE=1 npm start
```

默认地址：

```text
http://127.0.0.1:31888
```

健康检查（本机首次启动会生成 `data/auth-token`，健康接口需带上本机令牌）：

```bash
curl -fsS -H "X-WH-Token: $(cat data/auth-token)" \
  http://127.0.0.1:31888/api/health
```

停止：`Ctrl+C`。数据默认在本地 `data/`（以 `WH_DATA_DIR`/实际配置为准），不要提交到 Git。

## Bring your own model key

在设置页填入你的模型 API Key，或编辑本地 `data/config.json`（不要提交真实密钥）。aegis 不托管 Key。

没有 Key 也可以启动，但涉及模型的会话/任务不可用；50 任务真实基线还需要真实 Key/预算。

## What works

> 发布前逐项确认；没实现的删掉，不要保留空头承诺。

- [x] 本地会话与任务：`/api/sessions` 创建/列表/详情/消息/事件，`/api/tasks` 任务列表/取消，TaskDrawer，EventLog cursor + 哈希链
- [x] 审批：L1–L3 风险分级；L3 必须人工批准；ApprovalCard；L4 有 Ed25519 envelope 协议 + `lockdown` 本地动作（其他 L4 动作未接）
- [x] 工具：文档读写、代码执行（安全模式下关闭）、网页/研究、MCP、调度器
- [x] 单窗口 MVP：Session API + EventLog + TaskDrawer + ApprovalCard + ArtifactShelf（文件/产物入口）
- [x] 模块契约：manifest + actions + health + permissions + enable/disable + audit；3 个示例模块（documents/research/browser）
- [x] 多代理：角色只读/读写权限元数据 + 每代理 `maxTurns` 预算门禁；团队任务原子认领
- [x] 审计：事件哈希链 + 关键操作审计日志（含模块启停）
- [x] 安全模式：`AEGIS_SAFE_MODE=1` 默认收口高危路径
- [x] 50 任务评估框架：固定 50 任务套件 + 校验器 + dry-run；**真实基线尚未运行**
- [x] L4 本地动作：`lockdown`（撤销全部会话令牌/配对码 + 轮换本机主令牌 + 关闭远程访问 + 二次确认 + 审计 + 回滚说明）
- [x] ConnectorHub 协议 v0 + 本地 `echo` mock connector（install/enable/health/invoke/disable/uninstall + 审计）；真实 OAuth 仍未实现
- [x] ExecutionTarget mock：ssh/docker/cloud mock（超时/取消/产物回传）；真实远端仍是 planned

## What's not here yet

这些不是 bug，是明确的 1.0 欠账。不要在本版生产环境依赖它们。

- **50 任务真实基线**：目前只有 dry-run；需要真实模型 Key 才能跑完整基准。
- **OAuth 连接器**：ConnectorHub 协议 v0 + echo mock 已实现，但 GitHub、Google、Notion、飞书等真实 OAuth 连接器尚未实现，也没有凭证。
- **ExecutionTarget 远程适配器**：local 真实可用；ssh/docker/cloud 只有 mock 接口（超时/取消/产物），真实 SSH/Docker/Cloud 仍是 planned。
- **kill -9 不是自动恢复**：重启后只会标记 interrupted/保留 checkpoint；需要上层调用 `POST /api/conversations/:id/messages {resume:true}`（或自行重新调用续跑）。没有 pending worker，也没有步骤级幂等账本。
- **内核彻底重写**：已做 step 级 checkpoint、取消传播、gpt-tokenizer 真实 token 预算、抽取式 compact、durable 重试/幂等、跨进程锁、团队任务原子认领等增量，但仍是增量/适配层，不是完全重写（真实子进程 SIGKILL + checkpoint 续跑 tests/97 已验）。
- **工作目录**：项目会话的 `workspace/` 映射到项目 `rootDir`（默认 `projects/<projectId>`）；未绑定项目会话映射到 `workspace/sessions/<conversationId>/`；文件工具与 verifier 一致；跨会话/跨项目不可互读，symlink 不能逃出作用域。
- **跨进程锁范围**：durable tasks、会话、团队任务、项目、配置、模块、连接器、分享、站点、权限 gate、审批权限、access tokens、信任、记忆候选等持久化 JSON 已有文件锁；scheduler/agents/Telegram 为进程内单例，启动时用 runtime 单实例租约保证同一 data 目录只允许一个实例（不做多实例状态合并）。
- **会话存储**：消息/LLM 侧边 append-only JSONL；元数据 JSON 仍每轮原子重写（小文件）；rewind/裁剪时侧边日志原子重写。
- **Windows 真机验收**：Office COM 宏、UIA、杀软/OneDrive 文件锁、便携外壳与签名尚未实测。Windows 用户请先用 WSL/Linux；不要把本版当 Windows 生产版。
- **L4 动作**：lockdown、rotate-root-token、revoke-all-access、disable-remote（二次确认/动作绑定/审计/回滚）；更广的根权限/发布签名不在现有验收定义内。
- **安装器/签名/自动更新**：本版只发源码 + `npm` 启动，不提供 EXE/安装器。
- **多租户/团队权限**：不在本版范围。
- **插件市场**：不做。
- **PTC/run_code**：本预览已从注册表移除；需要独立进程/容器隔离后才能回归。
- **50 任务 / 真实 OAuth / 真实 SSH-Cloud / Windows / 安装器**：均不在本预览完成范围（见上）。

## Security model

- 默认绑定 `127.0.0.1`；远程访问是实验性的，默认关闭。
- `AEGIS_SAFE_MODE=1` 会收口高危命令路径；不要为了“方便”关掉。
- L3 操作必须人工批准；模型侧工具不能代批；L4 `lockdown` 需要二次确认，其他 L4 动作未接。
- editor/受限令牌不能执行命令、不能提权、不能跨项目。
- 连接器/模块按能力授权，不按“角色”授权。
- 发现安全问题请走私密渠道，见 [SECURITY.md](SECURITY.md)。不要在公开 issue 贴利用代码。

P0 关闭证据：[docs/security/P0-CLOSURE.md](docs/security/P0-CLOSURE.md)。

## Architecture

四层：

```text
Interface   单窗口 / CLI / API / PWA
Control     会话、任务、审批、调度、审计
Execution   PrivilegedRunner / ExecutionTarget(local) / 工具
Data        EventLog / 状态 / 产物 / 连接器 manifest
```

1.0 目标架构与路线见 `docs/ROADMAP.md`、`docs/内核契约.md`。本版只实现 local 执行目标；远程目标是 1.0.x。

## Development

```bash
npm ci
npm test
npm run test:security   # 安全子集
bash scripts/release-check.sh
```

测试要求：Linux Node 22；全量测试约 5–6 分钟。发布前还要跑：

```bash
bash scripts/release-check.sh --test --start
```

## Roadmap

- `v1.0.0-preview.1`：P0 关闭、本地核心闭环、Session API、单窗口 TaskDrawer、模块契约。
- `v1.0.0-rc.31`（待验收）：发布工程收尾、依赖风险登记、浏览器 smoke、锁心跳、P1 回归补齐。
- `v1.0.0-rc.31`：L4 lockdown、ConnectorHub echo mock、ExecutionTarget mocks、内核增量（step 落盘/取消/token 预算/跨进程锁/重试/原子认领）。
- `1.0.x`：真实 OAuth 连接器、真实 SSH/Docker/Cloud、Windows 真机、其他 L4 动作、50 任务真实基线。
- `1.0.0` 正式版：12 项能力合同 + P1 清零 + 30 任务基准 + 24h soak。

当前缺口已整理为 192 项可执行任务，见 [docs/GAP-CLOSURE-192.md](docs/GAP-CLOSURE-192.md)（同目录附 CSV，可直接导入 GitHub Issues）。欢迎认领。

## Credits

<p align="left"><img src="public/assets/brand/fromalpha.png" alt="FromAlpha" width="120"></p>

| | |
|---|---|
| 开发者 / Developer | Cervin Liu |
| 著作权 / Copyright | Copyright © FromAlpha, 2026–2027. All Rights Reserved. |
| 首次发布 / First release | 2027-01-01 |
| 编写 / Written with | 部分代码使用 DSH Go 2.3.3（DeepSeek Harness 0.3.0-rc.2）配合 DeepSeek V4.1 flash 1217 |
| 审阅 / Reviewed by | ButterflyEffect Manus 2.0 v26.21.1 |
| 状态 / Status | 开发者预览版，未达生产要求，持续迭代中 |
| 参与 / Contributing | 欢迎愿意帮助本项目追平行业先进平均水平的开发者，见 GitHub Issues 或 `fromalpha@mail.manus.bot` |

完整署名与第三方说明见 [NOTICE](NOTICE)。

## License

**MITNC（MIT No-Claude）**：MIT 条款 + 三项附加限制（不得用于训练/改进 Claude、不得并入 Claude 品牌产品、不得由 Claude 驱动的编码 Agent 改写再分发）。详见 [LICENSE](LICENSE) 与 [NOTICE](NOTICE)。

这不是 OSI 认可的开源许可证。`v1.0.0-rc.31` 及更早的 tag 仍以 MIT 发布，MITNC 自本提交起适用于 `main` 及其后的版本。
