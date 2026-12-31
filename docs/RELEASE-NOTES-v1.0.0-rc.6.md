# aegis v1.0.0-rc.6 — 非外部缺口收口（会话隔离/L4/高依赖/上下文/Only Ask/群组/四层模块/3D/规划锚点）

> **Release Candidate / developer preview; not production.**

## 完成
- **P0-08 会话级工作目录**：未绑定项目会话的 `workspace/` 映射到 `workspace/sessions/<conversationId>/`；项目会话映射到项目 rootDir；文件工具/verifier 一致；跨会话不可读；symlink 逃逸拒绝（tests/101）。
- **L4 动作**：lockdown + rotate-root-token + revoke-all-access + disable-remote；动作绑定挑战、二次确认、审计、回滚说明（tests/111）。
- **依赖 high 5→0**：domutils 4 + isTag 兼容补丁（postinstall）、htmlparser2 12、unzipper 0.12.5、@e965/xlsx 0.20.3、image-size 2.4、parse5 8.1.1、pdfjs 6.5、ws 8.23.4；audit critical=0 high=0。
- **事件级上下文**：`context_search` 搜索 flow 事件（用户/工具/审批/思考/验证）与 `.archive.jsonl`，返回 seq/segment/citation（tests/109/110）。
- **Only Ask**：`kind='ask'`、parentSessionId、readOnly；工具白名单只读；上下文检索父会话（tests/110）。
- **AgentGroup**：平等成员、成员独立会话、群消息上限、群任务板、群审冲突/缺失报告（tests/106）。
- **四层模块**：layer=control/execution/data/external、capabilities、auth、risk、审批映射与数据层写能力拒绝（tests/107）。
- **模型能力/3D**：显式 capabilities（不再按模型名猜）；`model_3d_save` 支持 GLB/GLTF/OBJ/STL/opaque，SHA-256/MIME/预览 HTML（three.js）+ 下载（tests/109）。
- **一体化规划锚点**：Goal 持久化 background/sourceRefs/planId/planSnapshot/constraints 并注入 system（tests/110）。
- **浏览器 E2E**：发送消息、上传附件 chip、基本可访问性（tests/95）。
- **额外状态锁**：分享/站点/权限 gate/审批权限/access tokens/信任/记忆候选。

## Still not externally verifiable
- 真实 OAuth/SSH/Docker/Cloud、Windows 真机、50 任务真实基线、安装器/签名/自动更新、GitHub remote/Actions。

## Non-external residuals (如实)
- 调度器/agent registry/Telegram 映射等进程内单例状态仍为单进程拥有；未做多实例共享。
- Only Ask/AgentGroup 目前以 API + Agent 工具/后端为主，未做完整专属 UI 页面。
- context_search 为词面事件检索（含工具/思考/归档），未做向量语义检索。
- 浏览器 E2E 未覆盖审批卡全流程/下载文件校验。
- 3D 预览依赖本机 three.js 静态资源；未做模型生成端到端（mock 保存/预览已测）。

## Verification
主工作树：212/212 通过（741.3 秒）；安全子集 25/25；audit gate critical=0 high=0 moderate=6 low=1；release-check --start PASS；health 200（version=1.0.0-rc.6, browserAvailable=true）；clean clone commit a47f919：212/212（约 515 秒）；release-check --start PASS；health 200。
