# P0 Closure — 发布前证据（v1.0.0-rc.7）

- 版本：1.0.0-rc.7
- Tag：v1.0.0-rc.7（tag 指向本证据文件所在提交；代码提交为 0400648）
- 代码 Commit：`0400648`（clean clone 验证提交；tag 与本文件为证据提交，差异仅文档/证据）
- 测试人：DSH Go（自动化 + 人工核对）
- 环境：Linux arm64 / Node v24.22.3 / npm 11.19.1；CI 目标 Ubuntu Node 22
- 日期：2026-12-31

> 本文件只写本次 rc.6 的真实证据。

## 本轮完成（rc.6 → rc.7）

- 单实例运行时租约：scheduler/agents/Telegram 进程内单例由 `runtime` 租约约束，同一 data 目录第二实例拒绝（tests/112）。
- Only Ask / AgentGroup 专属页面 `/ask.html`、`/groups.html` + 主界面入口（tests/113）。
- context_search 增加 `mode=semantic` 本地 bigram 相似（tests/109）。
- 浏览器 E2E：审批卡点击、下载附件校验（tests/95）。
- mock 模型原生 3D 工具调用端到端（tests/114）。
- 只读/3D 工具风险等级登记。

## rc.5 → rc.6 完成

| 项目 | 状态 | 证据 |
|---|---|---|
| 会话级独立工作目录 | 已实现 | 未绑定项目会话映射 `workspace/sessions/<conversationId>/`；项目会话映射项目 rootDir；文件工具/verifier 一致；跨会话/项目不可读；symlink 拦截（tests/101） |
| 其余状态文件锁 | 已扩展 | 分享/站点/权限 gate/审批权限/access tokens/信任/记忆候选/调度器原子写/Telegram 映射；进程内单例状态（scheduler/agents/Telegram 运行时）仍为单实例设计 |
| L4 其他动作 | 已实现 | rotate-root-token、revoke-all-access、disable-remote；动作绑定 challenge、二次确认、审计、回滚（tests/111） |
| 浏览器 E2E | 已扩展 | 首页/TaskDrawer、发送消息、上传附件、基本可访问性（tests/95）；审批卡全流程/下载校验未覆盖 |
| 依赖 high | 15→0 | ws/unzipper/image-size/parse5/htmlparser2/pdfjs 升级；@e965/xlsx 0.20.3；domutils 4 + isTag 兼容补丁；audit high=0 |
| 事件级上下文 | 已实现 | context_search：flow 事件（user/tool/approval/reasoning/verification）+ archive；seq/segment/citation（tests/109/110）；词面检索，不是向量语义 |
| Only Ask | 已实现最小版 | kind=ask + parentSessionId + readOnly；只读工具白名单；父会话上下文检索（tests/110）；专属 UI 未做 |
| AgentGroup | 已实现最小版 | 3 成员独立会话、群消息上限、群任务板、群审冲突/缺失（tests/106）；专属 UI 未做 |
| 四层模块 | 已实现 | control/execution/data/external、capabilities/auth/risk、数据层写能力拒绝、审批映射（tests/107） |
| 模型能力/3D | 已实现最小版 | 显式 capability 注册（不使用模型名正则）；GLB/GLTF/OBJ/STL/opaque 落盘、SHA-256/MIME、three.js 预览、下载（tests/109）；真实模型原生 3D 生成未验 |
| 一体化规划锚点 | 已实现 | Goal 背景/sourceRefs/planId/planSnapshot/constraints 持久化并注入 system（tests/110） |

## 全量测试

```text
命令：npm test（rc.7 clean clone commit 0400648）
结果：tests 216 / pass 216 / fail 0 / skipped 0
耗时：551421.919725 ms（clean clone）；主工作树 620978.308653 ms
```

```text
命令：npm run test:security
结果：25/25 通过；耗时 136.07 秒
```

```text
audit gate：critical=0 high=0 moderate=6 low=1 — RESULT PASS
```

## 干净克隆 / health

clean clone 216/216；release-check --start 清理旧端口后 PASS；rc.7 health：`{"ok":true,"version":"1.0.0-rc.6","name":"aegis","browserAvailable":true,"office":false}`；release-check 前需清理占用 31888 的旧测试服务。

## 仍未完成 / 未外部验证（如实）

- 进程内单例由 runtime 租约强制单实例；不支持多实例状态合并（明确设计约束）。
- Only Ask/AgentGroup 已有专属页面；页面功能为最小版（无复杂协同编辑）。
- context_search 语义模式为本地 bigram 相似，不是外部 embedding/向量库。
- 浏览器 E2E 已覆盖审批卡点击与下载；未覆盖所有可访问性规范。
- 3D mock 模型原生调用端到端已测；真实外部 3D 模型未验证。
- 外部依赖：真实 OAuth/SSH/Cloud、Windows 真机、50 任务真实基线、签名安装器/自动更新、GitHub remote/Actions。

## 最终判定

- `[x]` rc.6 边界项已实现/收口（单实例租约、专属 UI、语义检索、审批/下载 E2E、mock 3D E2E）
- `[x]` 全量 216、clean clone 216、audit high=0、release-check PASS、bundle 校验
- `[x]` 可打 `v1.0.0-rc.6`；**仍不是 1.0.0 正式版**
