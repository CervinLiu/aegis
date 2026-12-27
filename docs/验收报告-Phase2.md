# 验收报告 · Phase 2（Block 2 增内核）

日期：2026-12-19
状态：**Gate B 通过（tests 20/21 共 17 项通过；全量测试待 Phase 3 前回归）**

## 测试结果
```bash
cd /root/workspace/work-harness && bash scripts/test-linux.sh 20-kernel   # 10/10
cd /root/workspace/work-harness && bash scripts/test-linux.sh 21-kernel   # 7/7
```

| 内核能力 | 实现 | 验证 |
|---|---|---|
| B2-01 沙箱四层 | Phase1 三层 + `code_run` 受控执行（限 workspace/code、超时杀进程树：Unix 进程组 / Windows taskkill /T /F、输出上限） | tests 20 code_run 超时后子进程被清理 |
| B2-02 工具并行 | 只读安全工具集合 + 连续批次 Promise.all，结果按原顺序回填；写入/需审批/ask_user 串行 | tests 21 两个 web_fetch 并发（服务端 maxActive=2）、结果两条完整 |
| B2-03 自适应轮数 | `computeMaxRounds`：研究类 40、代码类 30、其余配置值（默认 12，上限 60） | tests 20 |
| B2-04 结构化压缩 | 四段 Markdown（目标/已完成含文件清单/关键结论/待办）；按估算 token 或字符阈值触发；保留最近对话 | tests 21 触发非流式摘要并落盘四节 |
| B2-05 checkpoint 续跑 | 每轮工具后写 `memory/conversations/<id>/checkpoint.json`；达上限/取消/中断保留；完成清除；`GET /api/conversations/:id/checkpoint`、`GET /api/checkpoints/pending`、`/api/chat {resume:true}`；前端"继续任务"按钮；残缺 tool_call 自动补配对 | tests 21 达 2 轮上限→checkpoint→resume→清除；前端按钮已接入 |
| B2-06 子代理治理 | 深度限制 2；父 signal 传播；审批/AskUser/error 事件转发父会话（含子会话 id）；全局并发槽（默认 3）；取消返回 | tests 20 深度/取消 |
| B2-07 工具懒加载 | 工具分组（docs/docedit/browser/desktop/media/code/subagent/background）+ 核心工具集 + `request_tools(group)`；默认关闭，`agent.lazyTools=true` 开启 | tests 20/21（开启后第一轮无 create_docx，加载后出现） |
| B2-08 MCP 客户端 | 官方 SDK stdio + Streamable HTTP；`<workspace>/config/mcp.json`；动态工具 `mcp__server__tool`；/api/mcp/* 管理/测试/导入/重载；启动自动连接；未知 mcp 工具按 L2 审批 | tests 20 mock stdio MCP 列工具+调用 |
| B2-09 重试容错 | `streamChat`/`completeText` 对 429/5xx/网络错误最多重试 2 次（指数退避、未产生输出才重试、支持取消）；进度/取消语义 | tests 21 首次 500 后成功 |
| B2-10 记忆内核 | `memory_write/search/list` 工具 + 稳定 id；`POST/GET/DELETE /api/memory/global`；事实注入系统提示 | tests 20 |
| B2-11 计划/Todo | 原有锚点计划 planMode + `todo_write/read` 持久化到会话并在系统提示显示 | tests 20 |
| B2-12 项目规则文件 | `<workspace>/WORKHARNESS.md、AGENTS.md、CLAUDE.md` 自动读取注入（20k 字符上限） | tests 20/21（注入系统提示） |
| B2-13 会话分叉/回滚 | 每轮 turnSnapshots；`/api/conversations/:id/snapshots|fork|rewind`；分叉复制消息/llm/模型覆盖/快照 | tests 20；代码 diff 审阅随 B3-01 |
| B2-14 本地 Skills/斜杠/hooks | `<workspace>/skills/<name>/SKILL.md` 按需加载（list_skills/load_skill）；`commands/<name>.md` 的 `/命令` 展开；`config/hooks.json` 的 session_start/session_end/before_tool/after_tool（可阻断工具，超时保护） | tests 20/21 |
| B2-15 本地模型端点 | Ollama（11434）/LM Studio（1234）预设；127.0.0.1/localhost 端点允许空 API Key 且不发送 Authorization | tests 20/21 |
| B2-16 轨迹审计 | 原有 tool/user/approval/plan 事件 + resume/cancel/fork/rewind 事件；WS 人工操作日志待 B3-05 | 代码检查 |

## 新增/修改文件
- 新增：`server/p0/checkpoint.js`、`server/p0/rules.js`、`server/p0/mcp.js`、`server/p0/extensions.js`、`server/p0/branches.js`、`server/p0/code-run.js`、`server/tools/memory.js`、`server/tools/todo.js`、`server/tools/extensions.js`、`server/tools/code-run.js`、`tests/20-kernel-basic.test.js`、`tests/21-kernel-agent.test.js`。
- 修改：`server/agent.js`（并行/自适应/规则/扩展/压缩/checkpoint/工具对修复）、`server/llm.js`（重试/本地免 Key）、`server/index.js`（续跑/取消/分叉回滚/记忆删除/MCP API/扩展 API/代码运行）、`server/tools/index.js`（分组/动态工具/懒加载/透传附加字段）、`server/p0/approvals.js`（MCP L2/code_run L3）、`server/p0/trajectory.js`（稳定 id/删除）、`server/config.js`（新配置项）、`public/app.js`（继续任务按钮）、`app/package.json`+lock（exceljs、MCP SDK）。

## 提醒 / 待办
- 新纯 JS 依赖 `exceljs`、`@modelcontextprotocol/sdk` 尚未同步进 `app/node_modules`（Windows 发布包），Phase 5 打包时同步。
- MCP HTTP 传输与真实第三方 MCP server 未在本机实测（仅 mock stdio）；Windows 真机需验证。
- 工具懒加载默认关闭（避免存量流程回归），可在设置/配置 `agent.lazyTools=true` 开启；UI 开关在 B3-07 补。
