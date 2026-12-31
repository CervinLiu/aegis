# P0 Closure — 发布前证据（v1.0.0-rc.6）

- 版本：1.0.0-rc.6
- Tag：v1.0.0-rc.6（tag 指向本证据文件所在提交；代码提交为 a47f919）
- 代码 Commit：`a47f919`（clean clone 验证提交；tag 与本文件为证据提交，差异仅文档/证据）
- 测试人：DSH Go（自动化 + 人工核对）
- 环境：Linux arm64 / Node v24.22.3 / npm 11.19.1；CI 目标 Ubuntu Node 22
- 日期：2026-12-31

> 本文件只写本次 rc.6 的真实证据。

## 本轮完成（rc.5 → rc.6）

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
命令：npm test（rc.6 clean clone commit a47f919）
结果：tests 212 / pass 212 / fail 0 / skipped 0
耗时：515011.825569 ms（clean clone）；主工作树 741309.513352 ms
```

```text
命令：npm run test:security
结果：25/25 通过；耗时 100.63 秒
```

```text
audit gate：critical=0 high=0 moderate=6 low=1 — RESULT PASS
```

## 干净克隆 / health

clean clone 212/212；release-check --start 清理旧端口后 PASS；rc.6 health：`{"ok":true,"version":"1.0.0-rc.6","name":"aegis","browserAvailable":true,"office":false}`；release-check 前需清理占用 31888 的旧测试服务。

## 仍未完成 / 未外部验证（如实）

- 进程内单例（scheduler 实例、agents registry、Telegram runtime）不保证多实例共享；跨进程锁只保护其写入序列化，不做状态合并。
- Only Ask、AgentGroup 无专属 UI 页面；目前 API + 工具 + 后端。
- context_search 为词面事件检索，无向量/语义检索。
- 浏览器 E2E 未覆盖审批卡全流程与下载校验。
- 3D 未做真实模型生成端到端（mock 保存/预览已测）。
- 外部依赖：真实 OAuth/SSH/Cloud、Windows 真机、50 任务真实基线、签名安装器/自动更新、GitHub remote/Actions。

## 最终判定

- `[x]` rc.5 之后列出的非外部项已实现/收口（含上述最小可验收版）
- `[x]` 全量 212、clean clone 212、audit high=0、release-check PASS、bundle 校验
- `[x]` 可打 `v1.0.0-rc.6`；**仍不是 1.0.0 正式版**
