# 验收报告 · Phase 4（竞品本地核心功能落地）

日期：2026-12-19
状态：**Gate D 通过**

## 竞品调研（B4）
- 4 组调研原稿 + 汇总：`docs/竞品调研/`（23 个产品、11 维功能矩阵、70 行差距矩阵、275 条来源 URL、20 项本地 backlog L-01~L-20）。
- Top10 本地功能（按评分）全部落地或等价落地：

| 排名 | 编号 | 功能 | 落地位置 | 验证 |
|---|---|---|---|---|
| 1 | L-01 | 本地仓库地图 Repo Map | `server/p0/repomap.js` + `repo_map` 工具（TS AST/Python 符号、token 预算、mtime 缓存增量） | tests 34 |
| 2 | L-02 | 工作区信任与受限模式 | `server/p0/trust.js`；未信任暂停规则/技能/命令/hooks/MCP；指纹绑定路径+配置内容；`/api/workspace/trust`；管理面板 | tests 34 |
| 3 | L-04 | 只读角色子代理 | `subagent_run(role=explore/review/research/plan)` 只读工具过滤 + `executeTool` 只读守卫 | tests 34 |
| 4 | L-07 | 规格驱动任务契约 | `spec_create/spec_tasks/spec_update_task`（requirements/design/tasks + 依赖波次） | tests 34 |
| 5 | L-08 | 会话导出/导入/搜索/批量管理 | `/api/conversations/export|import|search|batch-delete` | tests 34 |
| 6 | L-16 | @ 引用文件/目录/URL 与上下文预算 | `server/p0/refs.js`；`/api/chat` 注入 `@path` 内容；`/api/conversations/:id/context` | tests 34 |
| 7 | L-03 | 目标模式 + 验收 + 自检/心跳/预算 | `/api/conversations/:id/goal`、`goal_update` 工具、系统提示注入、每轮 heartbeat、`agent.maxTurnSeconds` 时间预算 | tests 34 |
| 8 | L-05 | Git worktree 隔离 | `worktree_create/list/remove` 工具 | tests 34 |
| 9 | L-09 | 本地模型按角色路由 | `agent.roleApiIds`（chat/summary/subagent）+ `applyApiById`；摘要/子代理使用对应 API | tests 34 |
| 10 | L-15 | 项目知识库 | `knowledge_write/knowledge_search`（workspace/knowledge + FTS） | tests 34 |

## 测试
`bash scripts/test-linux.sh 34-research` → 5/5 通过；全量 61 项通过。

## 说明
- 额外相关改动：只读角色与 `executeTool` 只读守卫、目标模式工具、时间预算/心跳事件、README/管理面板同步。
- 未落地（backlog 第二批，非 Top10）：L-06 本地模型能力探测/离线模式、L-10 Office 模板套版、L-11 审批对象化/持久授权、L-12 记忆治理与自动候选、L-13 浏览器专用 profile/站点策略、L-14 纠正→教训/技能、L-17 本地语义代码索引、L-18 任务看板、L-19 凭据隔离输入、L-20 多代理团队任务板；C 类云依赖不纳入。
- 真实第三方 API/MCP HTTP 服务器未做联网实测（mock 验证协议）。
