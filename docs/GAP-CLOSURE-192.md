# Aegis RC31 全量审阅与 192 项任务清单

**审阅对象**：`aegis-0.9.22-alpha.2`（包内版本 `1.0.0-rc.31`，tag `v1.0.0-rc.31`，HEAD `5fddad8`）
**审阅日期**：2027-01-01
**审阅方式**：重读两份引用任务 + 历史交付物对照 + RC31 源码取证 + 全量测试复跑
**结论一句话**：RC31 可以按 developer preview 开源，但不能叫 1.0；本轮复跑 259/259 真实通过，历史 30 项安全问题基本闭环，剩下的缺口集中在一致性、权限、durable 任务和上下文四块，共 192 项，已按优先级排好。

---

## 0. 这份清单怎么用

你现在要的是「先拿 RC31 开源，后面慢慢补」。所以这份文档分成两半用：

**上半部分（§1–§3）是「能不能开源」的判决书。** 回答三个问题：RC31 到底修好了什么、还有什么没修、对外能说什么不能说什么。

**下半部分（§4–§8）是「后面怎么补」的施工图。** 192 项，每项都有 RC31 的当前状态、验收标准、优先级和工期。你可以直接把它当 issue 列表导入 GitHub，也可以每次只挑一组做。

如果你只有一天时间，先做这 12 项内部 P0：A01–A06、A09、C04、F08、J01、J02、L01。它们全部是「不改代码逻辑、只改文档和提示语」或「补一条回归测试」，加起来约 5.6 人日，但能让开源第一天的观感完全不同。

如果你有一周，做完 P0 再加 B01–B05、D01–D05、E03–E05、G01–G04。这一批是「让人相信它是个能长期跑的 Agent」而不是「一个功能很多的 demo」。

---

## 1. 这次到底读了什么

你要求「再次全部彻底地看一遍这两个上下文」。下面是实际读的范围，以及为什么这样读。

| 来源 | 读了什么 | 用途 |
|---|---|---|
| 本任务（aegis）用户原话 | 26 条 `sender=user` 消息逐条重读，含「上下文分类存储」「独立全部检查」「Only Ask」「AI 拉群」「一切皆模块」「3D 包容」「一体化规划成型」「数据库」「Skydive」「左对 Manus 右比 DSH Go」等 | 需求源，§3.5 逐条对照 |
| 历史交付物 | 21 份文档 + 4 张清单表，本轮重读 6 份核心：`aegis-0.9.20-独立审查报告.md`（30 项）、`aegis-P0-P1清单.csv`（24 行）、`aegis-rc3-核验矩阵.csv`（71 行）、`rc30-小功能与对标核验清单.md`（93 项）、`rc31-接手评估与5小时开源方案.md`（15 项工期）、`aegis-12模块矩阵.csv`（12 产品对标） | 历史 bug 与功能清单 |
| 对话原始段抽读 | aegis 第 1 段（0.9.20 审计）、Work-Harness 第 1–5 段（v0.7 审计、v0.8 千问审计、v0.9.17 发布清单、架构建议） | 核对「文档是否等于对话」，防止历史结论漏记 |
| RC31 源码 | 133 个测试文件、259 个用例；重点读 `p0/state-tx.js`、`kernel/execution-target.js`、`p0/approval-envelope.js`、`p0/auto-resume.js`、`p0/backup.js`、`p0/groups.js`、`tools/model3d.js`、`kernel/artifacts3d.js`、`p0/trajectory.js` | 判定「是否真修」 |
| RC31 文档 | `P0-CLOSURE.md`、`ROADMAP.md`、`CAPABILITY-MATRIX.md`、`NON-EXTERNAL-AUDIT.md`、`STATE-WRITE-INVENTORY.md`、`RELEASE-NOTES-v1.0.0-rc.31.md`、`验收报告-v1.0.0-rc.31.md`、`README.md`、`SECURITY.md` | 判定「文档是否自洽」 |
| DSH Go 自审 | `pasted_content.txt` 的 15 项未完成清单 | §3.2 逐项对照 |
| 本轮实测 | `npm ci` 320 包；`npm test` 259 用例，exit 0 | §2.3 独立证据 |

**没有做的事，也说清楚**：14 段对话里的 assistant 消息没有逐条重读，因为那 14 段的产出已经落盘成 21 份文档（30 项审计、93 项清单、71 行矩阵都在里面），逐条重读只是把同样的内容再读一遍。我抽读了第 1 段和 Work-Harness 5 段做一致性核对，结论是文档没有漏掉对话里的关键结论。这一点你可以自己抽查：`aegis-0.9.20-独立审查报告.md` 的 30 项问题表，和对话第 1 段里我写报告时的原文一致。

---

## 2. RC31 判决

### 2.1 可以开源，理由不是「功能多」，是「证据齐」

| 开源门槛 | RC31 状态 | 证据 |
|---|---|---|
| 许可证 | 有 | `LICENSE`（MIT）、`COPYRIGHT.md` |
| 安全披露 | 有 | `SECURITY.md` |
| 贡献规范 | 有 | `CONTRIBUTING.md`、`CODE_OF_CONDUCT.md` |
| CI | 有 | `.github/workflows/ci.yml`，security + release 两个 job，Node 22 |
| 测试可复现 | 有 | 本轮 259/259、0 失败、0 跳过、553.9 秒（指定 Chromium） |
| 依赖门禁 | 有 | `audit:gate`、`test:security` 脚本 |
| 诚实声明 | 有 | README 首屏写「developer preview / not production」「默认只监听 127.0.0.1」 |
| 已知限制 | 部分 | README 有 "What's not here yet"，但 15 项自审未逐条列入 |

这 8 项里 7 项达标，第 8 项是文档工作量，不是技术债。所以「今天开源 RC31」这个决定是站得住的。

### 2.2 不能叫 1.0，理由是它自己的 ROADMAP 没过

`docs/ROADMAP.md` 写的 1.0 条件是：12 项能力合同、P1 清零、30 任务基准、24h soak。这四条现在一条都没满足：

- 12 项能力合同：`CAPABILITY-MATRIX.md` 自评 29.0/36，其中至少 6 项只有 2 分；
- P1 清零：15 项自审里 10 项完全未完成；
- 30 任务基准：有 `docs/50任务评估.md` 和 `50任务验收清单.md`，但没有跑过；
- 24h soak：没跑。

所以对外只说一句话：**这是本地单用户 developer preview，不是 1.0，不承诺生产可用。**

### 2.3 本轮实测证据（不是引用它的文档）

```text
npm ci                     320 packages
npm test                   259 tests / 259 pass / 0 fail / 0 cancelled / 0 skipped
duration                   553,870 ms（9 分 14 秒）
exit code                  0
环境                        Linux arm64 / Node v22.23.4 / npm 10.9.9
PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium
日志                        /home/ubuntu/aegis_work/evidence-rc31/rc31-test.log
```

它自己的 `P0-CLOSURE.md` 写的是 926.72 秒，我这台机器跑出 553.9 秒，差异来自硬件，不是测试被跳过——`skipped 0` 是关键。**259/259 这次是真的。**

但要说清楚：259 项通过只证明「这 259 条路径没坏」，不证明「所有路径都验证过」。所以 L 组还有 10 项。

### 2.4 分数：29–31，不是 33–35

`CAPABILITY-MATRIX.md` 自评 29.0/36，我在 rc.3 时独立估 27.5–28.0，RC31 补了群组和 3D 之后可以上调到 **29–31**。要到 33–35，需要 11–12 项拿满分，而 3 分要求「用户可见行为 + 自动化测试 + 失败边界 + 独立复核」四件齐备。现在至少这 6 项拿不到 3 分：上下文记忆、长时任务、多智能体、连接器协议、安全治理、可扩展性。

12 产品中位数 31.5 这个数字仍然成立（见 `aegis-12模块矩阵.csv`），所以准确说法是：**Aegis 已经接近中位线，但还没超过；「远胜 OpenClaw / DeepSeek harness」现在没有同模型同任务的对跑证据，不能这么说。**

---

## 3. 历史问题逐项对照

### 3.1 0.9.20 的 30 项审计：29 项闭环，1 项等真机

| 级别 | 项数 | RC31 状态 | 说明 |
|---|---|---|---|
| 阻断 P0 | 4 | 全部闭环 | P0-1 六条命令路径、P0-2 配对提权 + XSS、P0-3 审批绕过、P0-4 vm 逃逸，rc.3 核验有 `tests/77–80` 对应 |
| 高危 P1 | 9 | 8 项闭环，1 项外部 | P1-4 Office 宏需 Windows 真机；其余 SSRF、同源 HTML、ACL、会话锁、状态覆盖、ffmpeg 注入、跨会话审批、记忆注入均有修复记录 |
| 中危 P2 | 10 | 9 项闭环，1 项部分 | P2-10 会话历史仍整文件重写（→ C08） |
| 低危 P3 | 7 | 全部闭环 | workspace 语义、默认权限、DNS rebinding、dependsOn、终端标记、abort、background cwd |

这一组是 RC31 最扎实的部分。它没有「假装修了」——每条都有对应测试文件，`tests` 目录 133 个文件里能对上号。

### 3.2 DSH Go 的 15 项自审：0 项完成，4 项部分，10 项未完成，1 项外部

这是本次审阅最重要的一张表。它自己列的 15 项，我逐项核对了 RC31 代码。

| # | 自审项 | RC31 实际状态 | 关键证据 | 对应清单 |
|---|---|---|---|---|
| 1 | 跨主机无主共识 | **未完成** | 无 quorum/fencing/CAS/Raft/Paxos；只有角色租约 + 30s heartbeat TTL | K01–K10 |
| 2 | 多资源状态事务 WAL | **未完成** | `withStateTransaction` 只被 `server/store.js` 调用 | C01–C07 |
| 3 | 备份恢复在线一致性 | **未完成** | `backup.js` 遍历实时目录直读；`maintenance.js` 只挡 API | D01–D07 |
| 4 | 状态锁缺口 | **未完成** | 清单中 approval-envelope/audit-log/checkpoint/connectors/mcp/release-signing/scheduler/trajectory/security/workspace/util 仍为 NO | C06–C07 |
| 5 | L4 信封接入业务 | **未完成** | `approval-envelope.js` 只被 `lockdown.js:134` 和 `tests/85` 引用 | B01 |
| 6 | ExecutionTarget snapshot/restore | **未完成** | `execution-target.js` 的 `local.snapshot()`/`restore()` 直接抛 `planned`；ssh/docker/cloud 为 mock | I11–I12 |
| 7 | 运行中进程自替换更新 | **未完成** | apply 只作用于目标目录 | D08–D09 |
| 8 | Durable 任务边界 | **部分** | `auto-resume.js` 存在，但 checkpoint 无 stepId/argsHash/resultHash/幂等键，是「重跑」不是「续跑」 | E01–E14 |
| 9 | 项目 ACL / 审计 / 预算 | **部分** | `canAccessProject` 仅 4 处；`/api/audit/export` 只导计算机动作；无硬预算 | B02、B12、B13 |
| 10 | 外部 CLI Agent / ACP | **部分** | `acp-server.js` 有流式 `agent_message_chunk`；但作为 ACP 客户端连外部 Agent 仍单轮 | H20 |
| 11 | 新 UI 缺口 | **未完成** | `public/connectors.js` 仍硬编码「已连接」「未安装 oauth2 连接器」；backup 页无进度/确认 | J01–J06 |
| 12 | 人工 WCAG | **外部** | 只有 axe/键盘/焦点/aria-live | J08、M06 |
| 13 | 测试/隐藏路径 | **部分** | 259 全绿；无性质测试、混沌、跨节点故障；跨主机租约测试用伪造 owner 文件 | L02–L05、K07 |
| 14 | 24h soak | **未完成** | 未跑 | L07 |
| 15 | 扩展签名安装 | **未完成** | 无 extension sign/verifySignature | I05–I06 |

**这张表的含义**：DSH Go 说自己「5 小时干不完」是对的，但它说「只剩外部因素」是错的。15 项里 10 项是纯内部工程，跟外部条件无关。

### 3.3 93 项小功能抽样：大功能没掩盖小功能，但也没补齐

`rc30-小功能与对标核验清单.md` 里 B01–B16、C01–C14、S01–S08、G01–G30、D01–D15、V01–V10 共 93 项，按组给结论：

| 组 | 项数 | RC31 状态 | 主要缺口 |
|---|---|---|---|
| B 浏览器自动化 | 16 | 部分 | 工具在、health 为 true，但 E2E 只测首页 + TaskDrawer；登录态、上传下载、接管、崩溃恢复、并发隔离未见证据 |
| C 上下文完整分享 | 14 | 部分 | 事件流有，工具调用/结果/审批可查；缺「压缩后仍可检索」「双索引」「分享范围」 |
| S 定时总括 | 8 | 部分 | 有自动摘要，无「每 N 轮/每 T 分钟」定时总括、无 citation、无用户纠正 |
| G 通用小功能 | 30 | 多数有 | 停止/重试/续跑/队列/上传/通知/设置/成本近似都在；缺剪贴板、离线态、Runtime Center、预算告警 |
| D 数据库 | 15 | 仅内部 | 内部 SQLite 有；用户 SQLite/PG/MySQL 连接、只读查询、导入导出全无 |
| V Skydive | 10 | 全无 | 无 webrtc/frameStream/continuousVision 命中 |

结论：**「小功能被大功能掩盖」这个担心是对的，但 RC31 的情况是「两边都没补齐」**——大功能有 10 项未完成，小功能有 4 组只有部分证据。

### 3.4 你提的七项新想法：1 项新落地，2 项部分，4 项未动

| 新想法 | RC31 状态 | 说明 |
|---|---|---|
| 上下文分类存储 | **未实现** | 单摘要 + flow.jsonl；FTS5 只索引当前消息；无任务分段、无双索引 |
| 独立全部检查 | **未实现** | `selfcheck` 只查最后消息文件存在；verifier 只跑声明 checks；无隐藏 reviewer |
| Only Ask | **未实现** | 全仓无 onlyAsk/askSession；子代理是执行者且完成后删除会话 |
| AI 拉群 | **部分实现（RC31 新增）** | `p0/groups.js` 有建群/成员/群消息/群任务/群审/裁决/群聊；缺「每成员独立上下文」和完整 UI |
| 一切皆模块四层 | **部分** | 有 kernel/tools/p0 分层；manifest 无 layer/capability/auth/risk；数据层缺失 |
| 模型能力包容（3D） | **部分实现（RC31 新增）** | `model_3d_save`/`model_3d_generate`/`artifact_3d_list`；GLB/GLTF/OBJ/STL + three.js 预览 + opaque 兜底；缺原生 3D 通道 |
| 一体化规划成型 | **部分** | 有 anchor-plan，但 plan 只首轮注入，不写长期记忆，压缩会丢 |

**RC31 真正的两个新增是「AI 拉群」和「3D 产物」**，这两项是它相对 rc.3 的实质进步，值得在 release notes 里写清楚。

### 3.5 你点名要过的功能，逐条状态

| 你提到的功能 | RC31 状态 | 证据/缺口 |
|---|---|---|
| 代码工程 | 有边界 | code_apply_patch/code_check/code_deps/code_run/code_test/git_*；非 repo 级重构 |
| 屏幕操控 | 仅 Windows | PowerShell + user32；非 Windows 返回不支持 |
| 工作目录 | 部分 | 全局 workspace + 沙箱；`sessions/<id>` 未被文件工具使用 |
| 子代理自动规划 | 部分 | subagent_run 1–6 并行、深度 2；无自动拆解规划器 |
| 批准执行 | 有 | L1–L3 审批 + L4 lockdown；L4 未接入普通动作 |
| 上下文 + 反复验证 | 部分 | 自动摘要 + verifier + selfcheck；无独立 reviewer |
| 时间 | 基本 | 系统提示当前时间 + cron/时区 |
| token / 账号记忆 | 部分 | usage 统计；主循环 chars/2.2；profile 无写接口 |
| 开放自由录音 | **无** | `public/voice.js` 只有 Web Speech，无 MediaRecorder |
| OCR | 仅 Windows | `Windows.Media.Ocr`，非 Windows 422 |
| 浏览器两套机制 | 部分 | 权限与自动允许分离有设计；2×2 矩阵无完整 E2E |
| 上下文完全分享 | 部分 | 事件可查；无「思考链/工具/输出」分范围分享 |
| 定时总括性回答 | 部分 | 有摘要，无定时总括与 citation |
| 数据库功能 | **无（用户库）** | 仅内部 SQLite |
| Skydive 实时视觉 | **无** | 无连续推帧管线 |
| 3D 模型 | 部分（新增） | 落盘/预览/兜底有；原生生成通道无 |
| 群组 | 部分（新增） | 后端有，UI 与独立上下文缺 |
| EigenFlux | 外部项目 | 建议做 Aegis 外接层 Track D，不自建网络 |

---

## 4. 清单总览

192 项，14 组。优先级定义：**P0 = 开源前建议做完（12 项内部 + 1 项外部）**；**P1 = 1.0 之前必须（125 项，含 4 项外部）**；**P2 = 1.1 之后（44 项，含 2 项外部）**；**P3 = 明确不做（1 项）**；**纯外部（8 项）**；**已完成（1 项）**。合计 192 项，无重复、编号连续。

| 组 | 主题 | 项数 | 其中 P0 | 核心问题 |
|---|---|---|---|---|
| A | 发布可信度与文档 | 12 | 7 | 文档残留旧版本号、能力矩阵口径不一 |
| B | 安全与权限 | 24 | 0（1 外部） | L4 信封未接入、ACL 不全、无硬预算 |
| C | 状态一致性与事务 | 16 | 1 | 事务只覆盖一个调用方、锁缺口、轮转断链 |
| D | 备份、恢复与更新 | 10 | 0 | 备份非一致快照、无进程自替换 |
| E | Durable 任务内核 | 14 | 0 | 双写投影、checkpoint 无幂等键 |
| F | 上下文与记忆 | 18 | 1 | 无分类存储、无双索引、主循环未接 tokenizer |
| G | 规划、审阅、Only Ask、群组 | 16 | 0 | 无独立 reviewer、无 Only Ask、群组缺独立上下文 |
| H | 工具与执行层 | 20 | 0 | 浏览器 E2E 不足、OCR/屏幕 Windows-only、无录音/数据库 |
| I | 连接器、模块与生态 | 12 | 0 | 无签名安装、无模块隔离、四层未显式 |
| J | 界面、交互与可访问性 | 14 | 2 | connectors/backup 动态提示仍中文 |
| K | 分布式与多实例 | 10 | 0 | 无 quorum/fencing/CAS/共识 |
| L | 测试与质量 | 10 | 1 | 无性质/混沌/跨节点/24h soak |
| M | 外部条件 | 8 | — | 凭证、真机、证书、人工 a11y |
| N | 开源治理 | 8 | 0（1 已完成） | CI 无 Windows job、发布未自动化 |

**建议节奏**：P0 十二项约 5.6 人日 → 开源 → M1 可信基线（4 周）→ M2 1.0 RC（8 周）→ P2 与分布式另立项目。工期口径见 §6.4，不要用「6–10 周」概括全部 P1。
## 5. 全量任务清单（A–N 组，共 192 项）

阅读说明：每一行的「RC31 现状」都对应一处代码、测试或文档证据；没有证据的一律写「未见」，不写「应该没问题」。优先级定义见 §6.1。工期是单人工期估算，不含等待外部条件的时间。

### A 组｜发布可信度与文档（12 项）

这一组决定「开源出去会不会被第一天就打脸」。RC31 的 README 已经写了 developer preview 和「不要暴露公网」，这是对的；问题在于内部文档还留着旧版本号，能力矩阵和对外口径也不一致。

| ID | 事项 | RC31 现状 | 验收标准 | 优先级·工期 |
|---|---|---|---|---|
| A01 | 清除 P0-CLOSURE 的旧版本残留 | 未修复。`docs/security/P0-CLOSURE.md:10` 写「本次 rc.6」，`:208` 写 health 为 `1.0.0-rc.6` | 全文版本号与 rc.31 一致；CI 增加 grep 断言，出现旧版本号即失败 | P0 · 0.5d |
| A02 | health 示例与实现一致 | 实现返回 `1.0.0-rc.31`；文档示例仍是 rc.6 | 文档示例由脚本从实际接口生成，不手写 | P0 · 0.2d |
| A03 | 能力矩阵口径统一 | `docs/CAPABILITY-MATRIX.md:20` 自评 29.0/36，与「33–35」的对外说法冲突 | 对外只引用矩阵分数；每项附证据路径；不达标项写「2 分」而非四舍五入 | P0 · 0.5d |
| A04 | 测试数与运行前提 | 官方 259/259；需 `PLAYWRIGHT_CHROMIUM_EXECUTABLE` 才不 skip。本轮复跑结果见 §2.3 | README 与 release notes 写明环境变量；无变量时 skip 数量显式打印 | P0 · 0.3d |
| A05 | 1.0 门禁清单化 | `docs/ROADMAP.md` 的 1.0 条件（12 能力合同 + P1 清零 + 30 任务基准 + 24h soak）均未满足 | 打 1.0 tag 前逐条勾选；未满足不得 tag，CI 阻断 | P0 · 持续 |
| A06 | 补仓库元数据 | `package.json` 无 `repository`/`homepage`/`bugs` | 填真实 GitHub 地址；npm 页面可跳转 | P0 · 0.1d |
| A07 | 目录名与版本号一致 | 解压目录 `aegis-0.9.22-alpha.2`，包内版本 `1.0.0-rc.31` | 发布包目录名等于版本号；打包脚本自动命名 | P1 · 0.2d |
| A08 | tag 与 bundle 纪律 | `aegis-preview.bundle` 存在；TAG-HISTORY 自述 rc.2 重打过 tag | tag 不再移动；每次发布附 commit + bundle + SHA256 三件套 | P1 · 0.3d |
| A09 | 已知限制逐条落地 | README 有「What's not here yet」；DSH Go 自审的 15 项未逐条写入 | 15 项逐条列入 release notes，明确标「未完成」而非「规划中」 | P0 · 0.5d |
| A10 | 发布日志合并 | rc.1–rc.31 共 31 份 release notes，无统一 CHANGELOG | 合并为 CHANGELOG，按语义化版本归类，标 breaking | P2 · 0.5d |
| A11 | 中英文档一致 | 部分中英混排，`NON-EXTERNAL-AUDIT.md` 全中文 | 对外主文档英文、中文附译；关键限制两边一致 | P2 · 1d |
| A12 | 交付包体积 | 源码目录含 `node_modules`（Windows 原生依赖） | 发布包不含 node_modules；提供 lock + 安装说明 | P1 · 0.3d |

### B 组｜安全与权限（24 项）

0.9.20 审计的 30 项里，P0 四项和 P1 八项在 rc.3 已闭环，RC31 保留了对应测试。这一组只列「仍未闭环」和「当时没提、但现在必须补」的部分。判断标准只有一条：安全边界要做在能力层，不能做在角色层。

| ID | 事项 | RC31 现状 | 验收标准 | 优先级·工期 |
|---|---|---|---|---|
| B01 | L4 Ed25519 信封接入业务动作 | 未修复。`server/p0/approval-envelope.js` 只被 `lockdown.js:134` 与 `tests/85` 引用，审批流未消费 | 11 个 L4 动作全部调用 `verifyL4Envelope`；绑定 actor/resource/diffHash/nonce/expires/oneTime；保留二次确认 | P1 · 2d |
| B02 | 项目 ACL 全覆盖 | 部分。`canAccessProject` 在 `server/index.js` 仅 4 处使用（1618/1636/1777/2202）；子路由与工具内部未全覆盖 | 所有带 `:id` 路由走统一中间件；search/export/shares/delete/rewind/fork 全过滤；工具内部调用同样校验 | P1 · 3d |
| B03 | 统一能力层 | 部分。P0-1 靠 admin-only + 审批收口，未见统一 `requireCapability` | 所有 spawn/exec/shell 只经一个 PrivilegedRunner；路由不得直调底层函数 | P1 · 3d |
| B04 | 审批绑定五要素 | 基本闭环。rc.3 记录按项目/会话过滤（tests/79） | 审批令牌绑定 actor+conversation+tool+argsHash+TTL+oneTime；跨会话批准返回 403 | P1 · 1d |
| B05 | 审批卡片信息完整 | 部分。有 L1–L3 审批，L4 二次确认只覆盖 lockdown | 卡片展示影响面、是否联网、是否计费、可否回滚、失败如何恢复 | P1 · 1d |
| B06 | 提示注入对抗 | 部分。记忆与 MCP 描述有 untrusted 标注 + 控制字符清洗（rc.3 tests/96） | 至少 20 条注入样例回归；记忆写入需用户确认；MCP 描述限长 | P1 · 2d |
| B07 | PTC 隔离 | 已缓解。PTC/run_code 移除或默认禁用 | 若恢复，必须独立 worker/容器 + 白名单能力，不得再用 `vm` | P2 · 3d |
| B08 | Office 宏禁用 | 代码已设 `AutomationSecurity=3`（rc.3 记录），缺真机 | Windows 真机验证宏不执行；只读打开；关闭告警 | P0 外部 · 0.5d |
| B09 | 分享页隔离 | 已闭环。强制下载 + CSP sandbox（rc.3 tests/81） | 独立源或 attachment；回归覆盖 html/svg/xml | P1 · 0.5d |
| B10 | 密钥存储与轮换 | 部分。`data/auth-token` 明文；连接器密钥有脱敏 | 密钥加密存储（DPAPI/keychain）；可轮换；日志脱敏测试 | P1 · 2d |
| B11 | 审计日志防篡改 | 部分。有审计日志，未见哈希链 | 追加写 + 哈希链 + 导出校验；篡改可检测 | P1 · 2d |
| B12 | 审计导出范围 | 未修复。`/api/audit/export`（index.js:1694）只导计算机动作审计 | 覆盖工具/审批/配置/登录/连接器；按时间与项目过滤 | P1 · 2d |
| B13 | 硬预算截断 | 未实现。全仓无 hardBudget/costLimit 命中 | 每会话/每日硬上限；超限中止并提示；不可被模型参数绕过 | P1 · 2d |
| B14 | 逐轮账单 | 部分。用量按会话汇总，按日/模型近似 | 每轮记录 model/in/out/cache/费用；可导出 CSV | P1 · 2d |
| B15 | 数据保留与删除 | 部分。有会话删除，无保留策略 | 可配保留天数；删除覆盖归档/索引/备份；提供整包导出 | P2 · 2d |
| B16 | 多用户与 RBAC | 未实现。单用户 + admin/editor 两角色 | 多用户、项目成员、角色矩阵；否则在 README 明确「单用户」 | P2 · 5d |
| B17 | 远程访问加固 | 部分。默认只监听 127.0.0.1，远程靠配对 | 远程必须 TLS 或反代 + 强认证 + 限速；文档写清风险 | P1 · 2d |
| B18 | 统一出站出口 | 已闭环。`guardedLookup` 绑定 DNS（rc.3 tests/81） | 所有出站走 safeFetch；逐跳校验；禁 link-local/私网 | P1 · 1d |
| B19 | 出口域名策略 | 未实现。无域名白名单 | 按连接器配置允许域；越界拒绝并审计 | P2 · 2d |
| B20 | 路径沙箱 | 已闭环。`resolveDataPath` + 拒绝 symlink（rc.3） | 所有文件工具统一走沙箱；补符号链接/硬链接测试 | P1 · 1d |
| B21 | 终端/代码沙箱 | 部分。有 safe mode 与审批，无 OS 级隔离 | 可选容器/低权限用户；CPU/内存/时长上限 | P2 · 5d |
| B22 | Computer Use 审批 | 部分。Windows-only，有 playbook 与策略 | 键鼠注入按窗口/应用授权；可急停；操作留痕 | P1 · 2d |
| B23 | 浏览器凭据隔离 | 未见。profile 隔离未确认 | 每项目独立 profile；Cookie 加密；退出清理 | P1 · 2d |
| B24 | 供应链与 SBOM | 部分。audit gate 0/0/0/0，有 ci.yml | 生成 SBOM；lock 校验；依赖升级流程 | P2 · 1d |

### C 组｜状态一致性与事务（16 项）

这是 DSH Go 自审第 2、4 项的直接展开。RC31 的 `withStateTransaction` 只有一个调用方，这不是「覆盖不全」，是「基本没接」。凡是「两个进程可能同时写同一个 JSON」的地方，都要在这一组里结清。

| ID | 事项 | RC31 现状 | 验收标准 | 优先级·工期 |
|---|---|---|---|---|
| C01 | 事务覆盖全部共享状态 | 未修复。`server/p0/state-tx.js` 的 `withStateTransaction` 只被 `server/store.js` 的保存/删除调用 | 群组/任务/项目/分享/站点/信任/配置/审批/agents/MCP 全部接入；每个写点有测试 | P1 · 5d |
| C02 | 快照版本校验 | 未实现。回滚无版本校验 | 快照带 version+hash；回滚冲突拒绝并提示 | P1 · 2d |
| C03 | 写清单准确性 | 部分。`docs/STATE-WRITE-INVENTORY.md` 为静态正则扫描，有误报/漏报 | 改逐点人工判定 + 运行时写探针；CI 校验清单更新 | P2 · 2d |
| C04 | trajectory 轮转不断链 | 部分。`tests/99-trajectory-rotation.test.js` 存在，`trajectory.js` 有 `rotateIfNeeded`；rc.3 曾实测首次轮转即 `{ok:false,index:0}` | 1000×6KB 后 `chain.ok=true`；旧段可分页；跨段 seq 连续 | P0 · 1d |
| C05 | 段间哈希链 | 部分。见 C04 | 每段首尾 hash 相连；断链可检测可修复 | P1 · 1d |
| C06 | 安全类状态锁 | 未修复。`security`/`mcp`/`scheduler/builtins`/`workspace`/`util` 在清单中标 NO | 共享写全部加锁；并发回归（两进程同写不丢） | P1 · 2d |
| C07 | 其余状态锁 | 未修复。approval-envelope/release-signing/audit-log/webhooks/connectors/checkpoint/task-planner 无锁 | 同上；锁粒度按文件而非全局 | P1 · 2d |
| C08 | 会话增量持久化 | 部分。`saveConversation` 仍整文件原子重写 | 增量 append + 定期 compact；崩溃不丢已确认消息 | P1 · 3d |
| C09 | 多写者互斥 | 部分。HTTP/scheduler/heartbeat 共用会话，靠 busy 标志 | 统一互斥队列 + 版本 CAS；冲突重载合并 | P1 · 2d |
| C10 | 幂等键 | 未实现。checkpoint 无 idempotency key | 每个副作用带 key；重放不重复执行；有账本 | P1 · 3d |
| C11 | 统一状态机 | 未实现。任务状态分散在多处 | task/run/step 状态机；非法迁移拒绝并审计 | P1 · 3d |
| C12 | 崩溃一致性 | 部分。依赖 rename 原子写 | 关键路径 fsync；断电/杀进程测试 | P2 · 2d |
| C13 | 数据迁移框架 | 部分。文件有 version 字段，无迁移框架 | schema 版本 + 前进/回滚脚本 + 演练记录 | P2 · 3d |
| C14 | 归档可检索 | 部分。1500 条/2MB/5000 UI + `.archive.jsonl` | 归档可检索、不丢事件、可导出 | P1 · 2d |
| C15 | 锁超时与死锁 | 未见 | 锁等待超时告警；死锁检测；指标暴露 | P2 · 1d |
| C16 | 写点治理 | 同 C03 | 新增写点必须更新清单，CI 校验 | P2 · 1d |

### D 组｜备份、恢复与更新（10 项）

自审第 3、7 项。RC31 的备份是「边写边读实时目录」，恢复靠维护模式挡新请求；这两件事在单用户本地场景能凑合，一旦有调度器和后台 agent 就不可靠。

| ID | 事项 | RC31 现状 | 验收标准 | 优先级·工期 |
|---|---|---|---|---|
| D01 | 备份一致性快照 | 未实现。`server/p0/backup.js` 遍历实时 data 目录直接读文件 | 备份前冻结或快照；manifest 带每文件 hash；恢复后可校验 | P1 · 3d |
| D02 | 维护模式全覆盖 | 部分。`maintenance.js` 只写 maintenance.json，API 层阻止新写 | 覆盖在途写、scheduler、channel、后台 agent；有排空等待 | P1 · 2d |
| D03 | 恢复后缓存失效 | 未实现。恢复后可能读到旧缓存，需重启 | 恢复后主动失效 + 自检；无需重启 | P1 · 1d |
| D04 | 恢复前快照 | 未实现 | 恢复前自动快照，可一键回滚 | P1 · 1d |
| D05 | 在线一致性检查 | 未实现 | 恢复后校验条数/哈希/引用完整性；失败阻断启动 | P1 · 2d |
| D06 | 备份加密与异地 | 未实现 | 加密 + 校验和 + 可选异地副本 | P2 · 2d |
| D07 | 备份 UI 完整 | 未实现。无进度、无恢复前确认、无失败细节 | 进度条、恢复前确认、失败原因、日志下载 | P1 · 2d |
| D08 | 运行中进程自替换 | 未实现。apply 只作用于目标目录，不替换当前 server | 下载→验签→暂存→优雅重启→健康检查→失败回滚 | P1 · 3d |
| D09 | 更新验签与降级保护 | 部分。有 `verify:update` 脚本 | 签名链 + 版本单调 + 拒绝降级 | P1 · 1d |
| D10 | 数据降级保护 | 未实现 | 新版本写过的数据，旧版本拒绝启动并提示 | P2 · 1d |

### E 组｜Durable 任务内核（14 项）

自审第 8 项。RC31 的 `auto-resume.js` 会在启动时扫描 running/interrupted checkpoint 并重跑整轮对话，但 checkpoint 里没有 step id、参数哈希、结果哈希、幂等键——这不叫「续跑」，叫「重跑」。任务系统要能回答四个问题：现在在哪一步、这一步做过没有、做过的结果在哪、重做会不会有副作用。

| ID | 事项 | RC31 现状 | 验收标准 | 优先级·工期 |
|---|---|---|---|---|
| E01 | 单一任务表 | 未实现。scheduler 的 taskStore 与统一任务表双写投影 | 合并为一张表；无双写；迁移脚本 | P1 · 5d |
| E02 | workflow step 子任务化 | 未实现。step 不是独立任务 | 每 step 一个子任务，可单独重试/审批/查看 | P1 · 3d |
| E03 | checkpoint 字段完整 | 未实现。`checkpoint.js` 只有 status/round/maxRounds/model/lastUserContent/assistantPreview/files/todos/lastTool/note | 增加 stepId/toolName/argsHash/resultHash/idempotencyKey | P1 · 2d |
| E04 | 确定性续跑 | 部分。`auto-resume.js` 以 systemContext「自动续跑」重跑整轮 | 从 step 边界续跑；已完成步骤跳过；副作用只一次 | P1 · 3d |
| E05 | 审批/提问重发 | 未实现。重启后不自动重发 | pending 审批/提问持久化，启动时重发 | P1 · 1d |
| E06 | pending worker | 未实现 | 后台 worker 消费 pending；队列深度可见 | P1 · 3d |
| E07 | 任务对象模型 | 未实现。对象分散 | task/run/step/approval/artifact/event/retry/checkpoint/audit 统一 | P1 · 4d |
| E08 | 取消/超时/重试 | 部分。队列上限 200、取消落盘（rc.3） | 每工具超时；指数退避；最大重试；取消杀进程树 | P1 · 2d |
| E09 | 死信队列 | 部分。v0.9.17 记录有死信 | 死信可查看/重放/丢弃；带失败原因 | P2 · 1d |
| E10 | 优先级与配额 | 部分。有优先级字段 | 公平调度；每项目配额；饥饿保护 | P2 · 2d |
| E11 | 统一事件源 | 部分。有 cron/interval/webhook | 文件变化/邮件/GitHub/日历/健康事件统一入 inbox | P2 · 3d |
| E12 | inbox 与 heartbeat | 部分。有 heartbeat | 事件→inbox→策略→任务→通知；可暂停 | P2 · 2d |
| E13 | 前后台隔离 | 未实现。共用进程 | 后台任务不阻塞前台会话；有资源配额 | P1 · 2d |
| E14 | 运行可观测 | 部分。有运行历史 | 耗时/成本/失败率/重试次数面板 | P2 · 2d |

### F 组｜上下文与记忆（18 项）

这一组是用户提出的「上下文分类存储」的工程化。核心不是「记得多」，而是三件事：按任务能分段、按时间能回放、压缩后还能查到原始细节。RC31 目前是单摘要 + 事件日志，两者都没有索引到「可检索」的程度。

| ID | 事项 | RC31 现状 | 验收标准 | 优先级·工期 |
|---|---|---|---|---|
| F01 | 上下文分类存储 | 未实现。只有单摘要 + flow.jsonl | 按任务/项目分段存储；段可命名/合并/检索 | P1 · 5d |
| F02 | 时间序完整流水 | 部分。flow.jsonl 记事件，但非「每句话/每次工具调用/每段思考」的完整流水 | 用户消息/助手消息/工具调用/工具结果/思考全部入流水，带时间与引用 | P1 · 3d |
| F03 | 双索引 | 未实现。FTS5 只索引当前消息；facts 词面检索 | 任务索引 + 时间索引；同一事件两路可查 | P1 · 4d |
| F04 | 语义检索 | 部分。只有 PPMI/Skip-gram | 本地向量或外部 embedding；召回率有基线 | P1 外部 · 3d |
| F05 | 摘要定位 | 部分。自动摘要每轮注入；`summary.md` 与 `conversation.summary` 曾不一致 | 摘要只用于回顾；不覆盖原始；可按段生成 | P1 · 2d |
| F06 | 摘要单一来源 | 未修复（rc.3 缺陷）。GET summary 读 summary.md，自动压缩写 conversation.summary | 单一来源；读写一致；回归测试 | P1 · 1d |
| F07 | 压缩后可回溯 | 未实现。摘要无 citation | 每个结论回指事件 id；点击跳原始 | P1 · 2d |
| F08 | 轮转不断链 | 同 C04 | 同 C04 | P0 · 1d |
| F09 | 跨段分页 | 未实现。rc.3 记录旧段不可分页 | 分页跨段；seq 连续 | P1 · 1d |
| F10 | 历史上限可配 | 部分。1500 条/2MB/5000 UI + archive | 可配置；超限归档不丢 | P1 · 1d |
| F11 | 主循环 token 预算 | 未修复。`agent.js` 仍 `chars/2.2`；ContextEngine 用 tokenizer 但未接入主循环 | 主循环统一 tokenizer；预算可配；超限策略明确 | P1 · 2d |
| F12 | 记忆写入约束 | 部分。`memory_write` 为 L1，允许换行 | 写入需确认；禁换行/控制字符；标来源与时间 | P1 · 1d |
| F13 | 记忆生命周期 | 部分。facts.jsonl + profile.json；profile 无写接口 | 过期/删除/导出；按项目隔离 | P1 · 2d |
| F14 | 记忆作用域 | 未实现。全局 facts 注入所有会话 | 项目/会话级作用域；跨项目不串 | P1 · 2d |
| F15 | 事件检索 UI | 部分。有会话搜索 | 按工具/时间/类型筛选；结果带上下文 | P2 · 2d |
| F16 | 分享范围可控 | 部分。有会话分享 | 可选范围（仅结论/含工具/含思考）；脱敏 | P1 · 2d |
| F17 | 可见推理标注 | 部分。记录供应商返回的 reasoning | 不返回时标「不可见」；不伪造 | P1 · 1d |
| F18 | 长会话性能 | 部分。5000 条 UI 上限 | 虚拟滚动；移动端不卡 | P2 · 2d |
### G 组｜规划、审阅、Only Ask 与群组（16 项）

这一组是「Manus 侧」的核心体验，也是 RC31 进步最明显的一组：`server/p0/groups.js` 已经有建群、加成员、群消息、群任务、群审、裁决、群聊，`server/tools/model3d.js` 也补上了 3D 产物。缺的是三件事：规划要进长期记忆、审阅要独立、Only Ask 完全不存在。

| ID | 事项 | RC31 现状 | 验收标准 | 优先级·工期 |
|---|---|---|---|---|
| G01 | 一体化规划成型 | 部分。有 `classifyTask`/`generateAnchorPlan`/`anchor-plan.md`；plan 只首轮注入 | goal + 原始需求 + 背景文件写入长期记忆；每轮可见；压缩不丢 | P1 · 3d |
| G02 | 计划常驻与版本 | 部分。计划是首轮文本 | 计划为独立对象，随会话持久化，可版本比较 | P1 · 2d |
| G03 | 计划批准与变更 | 部分。有 pendingPlan | 批准/驳回/修改留痕；变更需重批 | P1 · 1d |
| G04 | 独立全部检查 | 未实现。`selfcheck` 只查最后消息文件是否存在；verifier 只跑声明 checks | 隐藏 reviewer 会话：输入需求+产出+证据，输出逐项判定与理由 | P1 · 4d |
| G05 | 需求对照 | 未实现 | 需求条目 ↔ 产出 ↔ 证据 三元组；缺一即不通过 | P1 · 2d |
| G06 | 自动返工闭环 | 未实现 | reviewer 不通过→生成修复任务→重跑→再审，最多 N 轮 | P1 · 3d |
| G07 | 产物清单 | 未实现 | 每个产物 path/MIME/size/SHA256/生成者/来源步骤 | P1 · 2d |
| G08 | Only Ask 只读子会话 | 未实现。全仓无 onlyAsk/askSession 命中 | 子会话只读、不能执行工具；可查主会话全部历史 | P1 · 3d |
| G09 | Only Ask 追溯压缩前细节 | 未实现 | 可检索压缩前原始事件；回答带 citation | P1 · 2d |
| G10 | AI 拉群成员平等 | 部分。`groups.js` 有 createGroup/addGroupMember/postGroupMessage | 成员平等；用户可直接派发；不依赖主代理转达 | P1 · 2d |
| G11 | 群内互聊与线程 | 部分。`postGroupMessage` 支持 threadId/mentions | 成员间可对话；线程可见；不刷屏 | P1 · 1d |
| G12 | 用户直接派发与验收 | 部分。有 createGroupTask/dispatchGroupTasks | UI 可建群、派活、看进度、逐项验收 | P1 · 3d |
| G13 | 群审与裁决 | 部分。有 reviewGroup/adjudicateGroup | 多成员并审；冲突规则可配；结论留痕 | P1 · 2d |
| G14 | 群成员独立上下文 | 未实现。未见每成员独立会话 | 每成员独立上下文 + 双索引（任务/时间） | P1 · 3d |
| G15 | 群组 UI | 部分。有 `public` 页面与 API，未见完整群工作台 | 群列表/成员/消息/任务板/裁决记录/成本 | P1 · 3d |
| G16 | 群组预算与权限 | 未实现 | 每群预算上限；成员权限继承项目 ACL | P2 · 2d |

### H 组｜工具与执行层（20 项）

工具不是「有没有」，而是「失败时怎么办」。浏览器 16 项检查、屏幕操控、OCR、录音、数据库、3D、文档保真、ACP，这一组按「能不能拿出去演示」的标准写。

| ID | 事项 | RC31 现状 | 验收标准 | 优先级·工期 |
|---|---|---|---|---|
| H01 | 浏览器启动/连接 | 部分。有 `browser_*` 工具；health `browserAvailable:true` | 独立 profile 或连已有浏览器；失败有明确错误码 | P1 · 1d |
| H02 | 导航/前进后退/标签 | 部分。有基础导航 | 多页导航正确；超时/404 有状态；多标签不串会话 | P1 · 1d |
| H03 | 上传/下载边界 | 部分。有点击/填写；上传下载限制未确认 | 上传限根；下载隔离目录 + 哈希；危险类型不自动打开 | P1 · 2d |
| H04 | 截图/PDF | 部分。有截图 | 全页/视口；大页不 OOM；PDF 可打开 | P1 · 1d |
| H05 | 等待与 SPA | 未见显式等待策略 | 等元素/网络空闲；SPA 不误判 | P1 · 1d |
| H06 | JS 执行策略 | 部分。有开关与审批 | 默认关闭；高风险审批；全程审计 | P1 · 0.5d |
| H07 | 登录态与凭据 | 未见。profile 持久化未确认 | Cookie/存储持久化；加密；不写日志；退出清理 | P1 · 2d |
| H08 | 用户接管 | 未见 | 验证码/登录可暂停交人；恢复后继续 | P1 · 2d |
| H09 | 崩溃恢复 | 未见 | 崩溃标 interrupted；可续跑；不重复提交表单 | P1 · 2d |
| H10 | 并发隔离 | 未见队列 | 两任务不串 profile；有队列与上限 | P1 · 1d |
| H11 | 浏览器网络策略 | 部分。依赖全局 net-guard | 重定向逐跳校验；代理可控；禁内网 | P1 · 1d |
| H12 | 屏幕操控跨平台 | 未实现。`computer_*`/`window_*`/`screen_ocr` 为 PowerShell + user32，非 Windows 返回不支持 | Linux/macOS 支持或明确声明；Windows 真机测试 | P1 外部 · 3d |
| H13 | OCR 跨平台 | 未实现。`server/ocr.js` 用 `Windows.Media.Ocr`，非 Windows 422 | 跨平台 OCR（tesseract/PaddleOCR）；中英基线；版面分析 | P1 · 3d |
| H14 | 开放录音 | 未实现。`public/voice.js` 只有 Web Speech，无 MediaRecorder/getUserMedia | 录音→转写→入上下文；权限提示；本地保存与删除 | P1 · 2d |
| H15 | 用户数据库 | 未实现。无 pg/mysql2 依赖，仅内部 SQLite | SQLite/PG/MySQL 连接、schema、只读查询、导入导出、审计 | P1 · 5d |
| H16 | 3D 产物 | 已实现。`model_3d_save`/`model_3d_generate`/`artifact_3d_list`；GLB/GLTF/OBJ/STL + three.js 预览 + opaque 兜底 | 原生模型 3D 通道；格式转换；缩略图；大小上限；失败降级 | P1 · 3d |
| H17 | 文档保真 | 部分。docx/xlsx 有损时拒绝原地保存 | 扩大支持范围；富编辑；回读校验；另存副本 | P1 · 5d |
| H18 | 媒体依赖诊断 | 部分。曾因 ffprobe 权限 0644 导致 EACCES | 启动自检区分「缺失/不可执行/架构不符」；Windows 链路 | P1 · 1d |
| H19 | 代码工程深度 | 部分。有 code_* + git_*，非 repo 级 | 全仓库重构、LSP 诊断、测试选择、diff 审查 | P2 · 10d |
| H20 | ACP/MCP 双向 | 部分。有 `acp-server.js`（流式 agent_message_chunk）；外部 Agent 仍单轮 | 作为 ACP 客户端连 Zed/DSH-Go；流式多轮；文件/终端回调 | P1 · 5d |

### I 组｜连接器、模块与生态（12 项）

用户的原话是「插件市场可以不做，但开放连接器」。所以 I07 明确写「不做」，其余按「一切皆模块」的四层落地。

| ID | 事项 | RC31 现状 | 验收标准 | 优先级·工期 |
|---|---|---|---|---|
| I01 | 四层架构显式化 | 部分。有 kernel/tools/p0 分层；manifest 无 layer 字段 | 调度/执行/数据/外接四层显式；模块声明所属层 | P1 · 5d |
| I02 | 数据层（只读大库） | 未实现 | 内置可检索数据集，AI 自行搜索，不可发布 | P2 · 5d |
| I03 | 外接层（可发布） | 部分。ConnectorHub 有 OAuth2/SMTP/Telegram 等 | 用户配置账号后才可发布；scope 最小化；可撤销 | P1 · 3d |
| I04 | 模块清单字段 | 部分。manifest 有 name/version，无 capability/auth/risk | 补 layer/capability/permissions/risk/timeout/cost/health | P1 · 3d |
| I05 | 扩展签名安装 | 未实现。无 extension sign/verifySignature 命中 | manifest 签名 + 发布者公钥 + 安装校验 | P1 · 3d |
| I06 | 模块加载隔离 | 部分。有扩展审计与清单 | 子进程 + 权限声明 + 资源限制 + 崩溃隔离 | P1 · 5d |
| I07 | 插件市场 | 不做（用户已决定） | 只提供 registry 格式与本地安装，不建市场 | P3 · — |
| I08 | OAuth 账号管理 | 部分。有 oauth2 连接器；页面无账号列表/断开/撤销 | 多账号、断开、撤销、刷新 token、scope 展示 | P1 · 2d |
| I09 | 连接器健康与限流 | 部分。有健康检查 | 失败不阻塞主流程；限流/退避；告警 | P1 · 1d |
| I10 | Webhook 安全 | 部分。有 webhooks | 签名校验、重放保护、重试 | P1 · 1d |
| I11 | 云电脑连接器 | 未实现。ExecutionTarget cloud 为 planned/mock | 真实远端执行；文件同步；断线重连 | P2 外部 · 10d |
| I12 | SSH/Docker 目标 | 未实现。均 planned/mock | 真实连接；快照/恢复；权限边界 | P2 外部 · 10d |

### J 组｜界面、交互与可访问性（14 项）

自审第 11、12 项。这一组有两项是「开源前就该改」的：connectors.js 和 backup.js 的动态提示仍是硬编码中文，英文用户会直接看到中文。

| ID | 事项 | RC31 现状 | 验收标准 | 优先级·工期 |
|---|---|---|---|---|
| J01 | connectors.js 动态 i18n | 未修复。`public/connectors.js` 仍有「已连接」「未安装 oauth2 连接器」等硬编码中文 | 全部走 i18n key；中英切换无残留 | P0 · 0.5d |
| J02 | backup.js 动态 i18n | 未修复。`public/backup.js` 动态提示为中文 | 同上 | P0 · 0.5d |
| J03 | OAuth 页面完整 | 未实现。只有状态文本 | 账号列表、断开、撤销、刷新、scope | P1 · 2d |
| J04 | 备份页面完整 | 未实现。无进度/确认/失败细节 | 进度、恢复前确认、失败原因、日志 | P1 · 2d |
| J05 | OAuth 回调 E2E | 未见 | 真实回调流程 E2E（可用本地 mock provider） | P1 · 2d |
| J06 | 备份恢复 E2E | 未见 | 建数据→备份→改坏→恢复→校验 | P1 · 2d |
| J07 | 键盘/焦点/aria 回归 | 已实现。有 axe/键盘/焦点/aria-live（rc.14 记录） | 回归保持；新增页面同步覆盖 | P1 · 1d |
| J08 | 人工 WCAG 认证 | 未实现。只有自动化 | 真实辅助技术用户走查；出报告 | P1 外部 · 外部 |
| J09 | 移动端 | 部分。有适配 | 窄屏不横滚；输入不被键盘遮挡 | P1 · 2d |
| J10 | 空态与错误态 | 部分 | 每页有下一步指引；错误可操作 | P2 · 1d |
| J11 | 成本面板 | 部分。有 usage 统计 | 按会话/日/模型；预算进度；告警 | P1 · 2d |
| J12 | Runtime Center | 未实现 | 当前任务/队列/审批/失败/资源/上下文/模型状态 | P2 · 3d |
| J13 | 时间线视图 | 部分。有事件流 | 筛选/折叠/搜索/跳转/导出 | P1 · 3d |
| J14 | 设置完整性 | 部分。有模型/权限/通知 | 加隐私/保留/预算/连接器/更新 | P2 · 2d |

### K 组｜分布式与多实例（10 项）

自审第 1 项。这一组全部是 P2，理由很简单：本地单用户用不到，而且它是 2–4 周量级的独立工程。但要在文档里写清楚「现在不是无主分布式，是单写者 + 租约」，不要含糊。

| ID | 事项 | RC31 现状 | 验收标准 | 优先级·工期 |
|---|---|---|---|---|
| K01 | quorum 写确认 | 未实现。无 quorum 命中 | 写需多数派确认；少数派拒绝写 | P2 · 10d |
| K02 | fencing token | 未实现 | 每次租约带单调 token；旧持有者写被拒 | P2 · 5d |
| K03 | CAS 写 | 未实现 | 状态写带版本 compare-and-swap | P2 · 5d |
| K04 | 共识算法 | 未实现。无 Raft/Paxos | 选主 + 日志复制；或明确「单写者 + 租约」边界并测试 | P2 · 15d |
| K05 | 存储抽象 | 未实现。依赖共享文件系统 | 抽象存储接口；支持对象存储/DB | P2 · 10d |
| K06 | 去除本机 PID 依赖 | 未实现。租约用本机 PID 判活 | 心跳 + 任期；PID 复用不误判 | P2 · 3d |
| K07 | 真实两节点测试 | 未实现。跨主机租约测试用伪造 owner 文件 | 两节点真实起服务；断网/杀进程/时钟偏移 | P2 · 5d |
| K08 | 分区与时钟容忍 | 未实现 | 分区下不双写；时钟偏移有容忍窗口 | P2 · 5d |
| K09 | leader 选举 | 已实现（rc.14+） | 保持；补选举风暴/脑裂测试 | P2 · 2d |
| K10 | 故障接管语义 | 部分。有角色租约/30s heartbeat TTL | 接管后旧节点自动只读；数据不丢 | P2 · 5d |

### L 组｜测试与质量（10 项）

RC31 本轮复跑 259/259、0 失败、0 跳过、553.9 秒，这是可信的。但「259 项通过」和「所有路径都验证过」是两件事，这一组就是把差距写清楚。

| ID | 事项 | RC31 现状 | 验收标准 | 优先级·工期 |
|---|---|---|---|---|
| L01 | 全量可复现 | 已实现。本轮 259/259，exit 0，553.9s，Chromium 指定 | CI 固定 Chromium；结果与日志入发布包 | P0 · 0.5d |
| L02 | 性质测试 | 未实现 | 状态机/事务/锁的不变量测试 | P2 · 5d |
| L03 | 混沌测试 | 未实现 | 随机杀进程/断网/磁盘满；不丢已确认写 | P2 · 5d |
| L04 | 跨节点故障 | 未实现。见 K07 | 同 K07 | P2 · 5d |
| L05 | UI 状态覆盖 | 部分。`tests/95` 只测首页 + TaskDrawer | 每个关键页面有 E2E；覆盖错误/空/加载态 | P1 · 5d |
| L06 | 真实模型合同 | 部分。有 12 个录制回放场景，live 未跑 | 至少 3 家真实模型 live 合同测试 | P1 外部 · 2d |
| L07 | 24h soak | 未实现 | 24h 连续任务；内存/句柄/错误率曲线 | P1 · 1d + 24h |
| L08 | 30 任务基准 | 未实现。有 50 任务清单文档，未跑 | 30 个真实任务，记录完成率/干预/成本 | P1 · 5d |
| L09 | 对抗样例集 | 部分。有零散安全测试 | 注入/越权/SSRF/路径穿越样例集，CI 常跑 | P1 · 3d |
| L10 | flaky 治理 | 未见 | 失败重跑统计；隔离不稳定用例 | P2 · 2d |

### M 组｜外部条件（8 项）

这一组不是「不做」，是「做不了」。凡是标在这里的，都不应该算进「内部完成度」，也不应该拿来当发布门槛。

| ID | 事项 | RC31 现状 | 验收标准 | 优先级 |
|---|---|---|---|---|
| M01 | 真实 OAuth 凭证 | 需用户提供 | 三家 provider 真机授权跑通 | 外部 |
| M02 | Windows 真机 | 需真机 | 便携包/WebView2/UIA/OCR/中文 OCR 包 | 外部 |
| M03 | Office COM 与宏 | 需 Windows + Office | 宏不执行；大文档只读打开 | 外部 |
| M04 | 签名证书与安装器 | 需证书 | 代码签名 + 安装包 + 卸载 | 外部 |
| M05 | 真实 3D 服务 | 需服务 | 原生 3D 生成接入并落盘 | 外部 |
| M06 | 人工 a11y | 需真实用户 | 见 J08 | 外部 |
| M07 | 语义 embedding | 需模型/服务 | 见 F04 | 外部 |
| M08 | 云/SSH 环境 | 需环境 | 见 I11/I12 | 外部 |

### N 组｜开源治理（8 项）

这一组是 RC31 做得比预期好的地方：MIT、SECURITY.md、CONTRIBUTING.md、CODE_OF_CONDUCT.md、`.github/workflows/ci.yml` 都在，README 也写了 developer preview。剩下的是一致性和自动化。

| ID | 事项 | RC31 现状 | 验收标准 | 优先级·工期 |
|---|---|---|---|---|
| N01 | 许可证 | 已实现。MIT + LICENSE + COPYRIGHT.md | 保持；补第三方依赖许可证清单 | 已完成 · — |
| N02 | README 完整度 | 部分。有 Quick start 与限制声明 | 补架构图、截图、FAQ、与竞品边界 | P1 · 1d |
| N03 | 安全披露流程 | 部分。有 SECURITY.md | 补披露渠道、响应时限、致谢名单 | P1 · 0.5d |
| N04 | 贡献流程 | 部分。有 CONTRIBUTING/COC | 补开发环境、测试要求、PR 模板 | P1 · 0.5d |
| N05 | CI 覆盖 | 部分。`ci.yml` 有 security + release 两个 job | 补 Windows job；缓存；超时；状态徽章 | P1 · 1d |
| N06 | 发布自动化 | 部分。有 release-check/bundle/SHA256 脚本 | 自动化 tag→build→sign→publish | P1 · 2d |
| N07 | Issue/PR 模板与公开 roadmap | 未实现 | issue/PR 模板；公开 roadmap（可直接用本清单） | P1 · 0.5d |
| N08 | 语义化版本纪律 | 部分。rc.1–rc.31 连号，tag 曾重打 | 明确 rc→1.0 条件；breaking 变更规则 | P1 · 0.5d |
---

## 6. 里程碑、依赖与工期

### 6.1 优先级定义

| 级别 | 含义 | 判定标准 |
|---|---|---|
| P0 | 开源前建议做完 | 不做会让第一天就被指出「文档说假话」或「提示语是中文」 |
| P1 | 1.0 之前必须 | 不做就不能把 developer preview 升级成 1.0 |
| P2 | 1.1 之后 | 产品完善度，不影响「能不能用」 |
| P3 | 明确不做 | 已由你决定砍掉（插件市场） |
| 外部 | 依赖外部条件 | 凭证、真机、证书、人工验收 |

### 6.2 四个里程碑

**M0 开源（现在，约 1 周）**
做完 12 项内部 P0：A01–A06、A09、C04、F08、J01、J02、L01。不改架构，只改文档、提示语、补一条轮转回归。产出：`v1.0.0-rc.31` 或 `v1.0.0-rc.32` + 完整的 known limitations。

**M1 可信基线（约 4 周）**
B01–B05（L4 信封、ACL、能力层、审批绑定）、C01–C09（事务、锁、增量持久化）、D01–D05（备份一致性、维护模式、恢复校验）、E03–E05（checkpoint 字段、确定性续跑、审批重发）、G01–G04（规划入长期记忆、独立审阅）、L01–L05（测试补齐）。
做完这一批，才能说「它是一个能长期跑的 Agent」。

**M2 1.0 RC（约 8 周）**
剩余 P1：E01/E02/E06/E07（单一任务表、step 子任务、pending worker、对象模型）、F01–F03/F05–F14（分类存储、双索引、摘要治理、记忆作用域）、G08–G15（Only Ask、群组 UI 与独立上下文）、H01–H11/H16–H18（浏览器 E2E、3D 原生通道、文档保真）、I03–I06（外接层、模块清单、签名、隔离）、J03–J07/J09/J11/J13（OAuth/备份页、移动端、成本面板、时间线）、L07–L09（24h soak、30 任务、对抗集）、N02–N08（治理补齐）。

**M3 1.0 正式（约 12 周+）**
P2 与外部条件：K 组分布式、H12–H15（跨平台屏幕/OCR/录音/数据库）、I11–I12（云/SSH）、J12（Runtime Center）、B15–B16（保留策略、多用户）、M 组全部。

### 6.3 关键依赖（不按这个顺序会返工）

```text
B03 统一能力层
  └→ B01 L4 信封接入
  └→ B02 ACL 全量

C01 事务覆盖
  └→ C08 增量持久化
      └→ E01 单一任务表
          └→ E04 确定性续跑
              └→ E06 pending worker

D01 备份一致快照
  └→ D05 恢复后一致性检查
      └→ D08 进程自替换更新
          └→ D09 验签与降级保护

F01 分类存储
  └→ F03 双索引
      └→ G09 Only Ask 追溯
          └→ G04 独立审阅（引用原始证据）

I04 模块清单字段
  └→ I05 签名安装
      └→ I06 加载隔离
```

三条硬约束：

1. **E01 之前不要做 E04。** 双写投影还在的时候做续跑，会出现「scheduler 说完成了、统一任务表说没完成」。
2. **C01 之前不要做 D01。** 事务没覆盖全，备份快照拿到的仍然是半写状态。
3. **B03 之前不要做 B01。** L4 信封没有能力层可绑，接进去也只是多一层装饰。

### 6.4 工期：把话说清楚

按本清单逐项估算（单人、串行、不含等待外部条件）：

| 范围 | 项数 | 人日 | 单人 | 2 人并行 | 3 人并行 |
|---|---|---|---|---|---|
| 只做 P0（M0 开源） | 12 | 5.6 | 1 周 | 3 天 | 2 天 |
| 只做 15 项自审的核心 5 项（K01/K04、C01、D01、E01+E04） | 5 | 约 60 | 3 个月 | 6 周 | 4 周 |
| 全部 P1（M1+M2） | 121 | 259 | 12 个月 | 6 个月 | 4–5 个月 |
| 全部 P1+P2 | 163 | 410 | 20 个月 | 10 个月 | 7 个月 |

这里要修正我此前说的「6–10 周」。那个数字只覆盖 15 项自审里最核心的 5 项、并且假设 2–3 人并行；它不覆盖全部 P1。**192 项里有大量「产品级完善」（Runtime Center、OAuth 页面、数据库连接器、跨平台 OCR），不是修 bug，不能按修 bug 的速度估。**

所以准确的说法是：

- 「5 小时全量完成」不可能，这一条没变；
- 「6–10 周全部内部完成」也不成立，除非只做核心 5 项且 2–3 人并行；
- 「单人把 192 项做完」是 20 个月量级；
- 你现在的策略——先开源、按清单慢慢补——是唯一诚实且可行的路径。

---

## 7. 验收规则：什么叫「做完了」

### 7.1 证据分级

| 级别 | 含义 | 能否标「完成」 |
|---|---|---|
| E0 | 只有文档或口头宣称 | 不能 |
| E1 | 代码存在，无测试 | 不能 |
| E2 | 有单元测试 | 只能标「已实现」 |
| E3 | 有集成/E2E 测试，失败路径有覆盖 | 可以标「已修复」 |
| E4 | 干净环境独立复现，或第三方复核 | 才能标「完成」 |

**规则**：清单里任何一项要改成「完成」，必须附 E3 以上证据；要在 release notes 里写「已完成」，必须 E4。这条规则是为了防止第 13 次「全干完了」。

### 7.2 不允许的对外表述

以下 12 句，在对应项没到 E4 之前不能说：

1. 「这是 1.0」——ROADMAP 四条门禁没过。
2. 「33–35 分，远超中位」——自评 29.0，独立估计 29–31。
3. 「无主分布式 / 高可用」——没有 quorum/fencing/CAS/共识，只有单写者 + 租约。
4. 「在线备份一致性」——备份是遍历实时目录。
5. 「kill -9 自动恢复」——只是标 interrupted，续跑是非确定性的重跑。
6. 「全量审计」——`/api/audit/export` 只导计算机动作。
7. 「硬预算 / 费用封顶」——只有统计，没有截断。
8. 「跨平台屏幕操控 / OCR」——Windows-only。
9. 「通过 WCAG / 屏幕阅读器认证」——只有自动化。
10. 「完整 ACP 客户端」——有 ACP server 流式，作为 client 连外部 Agent 仍单轮。
11. 「插件市场 / 签名生态」——签名安装未做，市场明确不做。
12. 「24h 稳定性验证」——没跑。

### 7.3 每一项的完成定义怎么写

本清单每一项的「验收标准」列已经是可执行的完成定义。执行时按这个模板落到 issue：

```text
标题：[组-编号] 事项
背景：RC31 现状（引用本文档对应行）
验收：
  1. 行为：<用户能看到什么>
  2. 失败路径：<出错时怎么表现>
  3. 证据：<测试文件名 / 日志 / 截图>
  4. 回归：<哪条既有测试不能挂>
依赖：<前置编号>
不做：<明确不包含什么>
```

---

## 8. 证据索引

### 8.1 本轮生成的证据

| 文件 | 内容 |
|---|---|
| `/home/ubuntu/aegis_work/evidence-rc31/rc31-test.log` | 259 用例完整 TAP 输出，553,870 ms |
| `/home/ubuntu/aegis_work/evidence-rc31/rc31-test.exit` | 退出码 0 |
| `/home/ubuntu/aegis_verify_rc31/aegis-0.9.22-alpha.2` | RC31 源码，HEAD `5fddad8`，git clean |
| `/home/ubuntu/upload/aegis-1.0.0-rc.31.zip` | 原始上传包 |
| `/home/ubuntu/upload/pasted_content.txt` | DSH Go 15 项自审原文 |

### 8.2 历史证据（本轮重读）

| 文件 | 用途 |
|---|---|
| `aegis-0.9.20-独立审查报告.md` | 30 项问题原始记录（P0 4 / P1 9 / P2 10 / P3 7） |
| `aegis-P0-P1清单.csv` | 24 行问题表，含位置与修复方向 |
| `aegis-rc3-核验矩阵.csv` | 71 行核验，覆盖发布证据、30 项审计、十项功能、七项新想法 |
| `rc30-小功能与对标核验清单.md` | 93 项小功能（B/C/S/G/D/V）与 20 个对标任务 |
| `rc31-接手评估与5小时开源方案.md` | 15 项工期表与 5 小时范围 |
| `aegis-12模块矩阵.csv` | 12 产品 × 12 维评分，中位 31.5 |
| `aegis-1.0-总纲-给DSH-Go.md` | 此前的总纲（1324 行） |
| `onownline-扫描与可借鉴项.md` | OOL 四层架构与「一个窗口，无数任务」参考 |

### 8.3 RC31 代码取证位置

| 结论 | 证据 |
|---|---|
| 事务只覆盖会话 | `server/p0/state-tx.js`；唯一调用方 `server/store.js` |
| 本地快照未实现 | `server/kernel/execution-target.js`：`local.snapshot()`/`restore()` 抛 `planned` |
| L4 信封未接入 | `server/p0/approval-envelope.js` 仅被 `lockdown.js:134`、`tests/85-l4-envelope.test.js` 引用 |
| 续跑非确定性 | `server/p0/auto-resume.js` + `checkpoint.js`（无 stepId/argsHash/resultHash） |
| 备份非快照 | `server/p0/backup.js` 遍历实时目录；`maintenance.js` 只写 maintenance.json |
| 轮转有测试 | `tests/99-trajectory-rotation.test.js`；`server/p0/trajectory.js` 的 `rotateIfNeeded` |
| 群组已实现 | `server/p0/groups.js`（createGroup/addGroupMember/postGroupMessage/createGroupTask/dispatchGroupTasks/reviewGroup/runGroupChat/adjudicateGroup） |
| 3D 已实现 | `server/tools/model3d.js`（save/generate/list）+ `server/kernel/artifacts3d.js`（GLB/GLTF/OBJ/STL + three.js 预览 + opaque） |
| 动态 i18n 未修 | `public/connectors.js` 硬编码「已连接」「未安装 oauth2 连接器」 |
| 无硬预算 | 全仓无 `hardBudget`/`costLimit` 命中 |
| 无 Only Ask | 全仓无 `onlyAsk`/`askSession` 命中 |
| 无录音 | 全仓无 `MediaRecorder`/`getUserMedia` 命中 |
| 无用户数据库 | 无 `pg`/`mysql2` 依赖 |
| 无 Skydive | 全仓无 `skydive`/`webrtc`/`frameStream` 命中 |
| 文档残留旧版本 | `docs/security/P0-CLOSURE.md:10`、`:208` |
| 能力矩阵 29.0 | `docs/CAPABILITY-MATRIX.md:20` |
| 无仓库元数据 | `package.json` 无 `repository`/`homepage`/`bugs` |
| 开源治理齐备 | `LICENSE`（MIT）、`SECURITY.md`、`CONTRIBUTING.md`、`CODE_OF_CONDUCT.md`、`.github/workflows/ci.yml` |

---

## 9. 一句话总结

RC31 是一个**证据比宣传更硬**的版本：259/259 是真的，30 项安全问题基本闭环是真的，群组和 3D 是这轮新长出来的真东西。它同时也是一个**离 1.0 还有 192 项**的版本：一致性、权限、durable 任务、上下文四块的地基还没浇完。

所以：**今天就开源，用 developer preview 的口径；把这份清单当公开 roadmap，按 P0 → P1 → P2 慢慢补。** 不要再让任何人（包括我）对你说「全部干完了」——从今天起，只有 E4 证据才算完成。
