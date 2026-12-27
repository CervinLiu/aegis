# 统一 durable task schema 设计（v0.9.18）

## 背景
独立审阅指出：scheduler workflow 已有持久任务，但 Agent turn、审批等待、子代理等待与进程退出尚未共享同一任务表，这是长任务可靠性的重要架构差距。本文给出统一 schema、状态机与迁移路线。**当前状态（v0.9.19）：schema/校验（`app/server/p0/durable-task-schema.js`）、存储/协调（`durable-tasks.js`）、Agent turn/审批等待/提问/子代理等待/中断恢复、scheduler run 投影、API/CLI 已实现，tests/75、tests/76 覆盖。仍需诚实说明：scheduler 保留原 taskStore（双写投影，不是单一存储）；workflow step 尚未拆为子任务；durable checkpoint 尚未自动驱动 Agent 续跑（续跑仍走现有 conversation/checkpoint）。**

## 任务模型（JSON）
```json
{
  "version": 1,
  "id": "dt_...",
  "kind": "agent_turn|subagent_task|workflow_step|scheduler_run|approval_wait",
  "status": "pending|running|waiting_approval|waiting_input|waiting_subagent|completed|failed|cancelled|interrupted",
  "parentId": null,
  "rootId": null,
  "conversationId": "",
  "scheduleId": "",
  "scheduleTitle": "",
  "agentId": "",
  "idempotencyKey": "turn-1",
  "attempts": 0,
  "createdAt": 0,
  "updatedAt": 0,
  "startedAt": 0,
  "finishedAt": 0,
  "inputs": {},
  "checkpoint": {},
  "outputs": {},
  "error": "",
  "waitingOn": { "type": "approval|user|subagent", "id": "ap_x", "expiresAt": 0 },
  "children": [],
  "leaseOwner": "",
  "leaseExpiresAt": 0,
  "deadLetter": false,
  "tags": []
}
```
- 时间戳均为毫秒；`inputs/checkpoint/outputs` 为 JSON 对象。
- `waitingOn` 仅在等待态出现：`waiting_approval` ↔ type=approval；`waiting_input` ↔ user；`waiting_subagent` ↔ subagent；`expiresAt` 到达后由协调器转为 `failed`（超时）或重新调度。
- `leaseOwner/leaseExpiresAt` 用于多进程租约；进程重启时租约过期的 `running` 任务标为 `interrupted`，按策略从 `checkpoint` 恢复为 `running` 或标 `failed`（当前 scheduler 已有类似逻辑，迁移时应复用）。
- `idempotencyKey` 保证同一 turn/步骤重试不重复创建任务。
- `children` 记录子任务（子代理/工作流步骤），与 `parentId` 双向引用。

## 状态机
- pending → running | cancelled | failed | interrupted
- running → waiting_approval | waiting_input | waiting_subagent | completed | failed | cancelled | interrupted
- waiting_* → running | failed | cancelled | interrupted
- interrupted → pending | running（重启后恢复）
- completed/failed/cancelled 为终态（不可再迁移）
校验函数 `validateDurableTask` / `canTransition` 在 `server/p0/durable-task-schema.js`；tests/75 覆盖等待类型约束与迁移。

## 现有组件映射与迁移步骤
| 现有 | 统一表字段 | 迁移方式 |
|---|---|---|
| scheduler run | kind=scheduler_run, scheduleId, inputs=step args, checkpoint=step results, status/error | 保留当前 scheduler 持久化，增加投影写入/读取统一表；先只读双写 |
| Agent turn | kind=agent_turn, conversationId, inputs={message}, checkpoint={llmIndex,toolCalls}, outputs={assistantMessage} | 在 runAgentTurn 外层包任务协调器；每轮/工具后写 checkpoint；`resume` 从 checkpoint 重建 |
| 审批等待 | kind=approval_wait / 或 turn 的 waiting_approval + waitingOn(id=approvalId) | `requestApproval` 进入等待态并把 approvalId 写入 waitingOn；resolve/timeout 更新状态；重启后可重新发通知/超时结算 |
| ask_user | turn waiting_input + waitingOn(id=questionId) | 同上，由用户回答恢复 |
| 子代理 | kind=subagent_task, parentId=lead turn, agentId, checkpoint=agent session | spawn 创建子任务，wait 时父任务 waiting_subagent，子完成/失败回填 parent |
| 工作流步骤 | kind=workflow_step, parentId=workflow run, checkpoint | scheduler workflow 每步已持久化；迁移时加 parentId/rootId |
| 进程退出/重启 | running + 过期租约 → interrupted | 协调器启动扫描：过期租约→interrupted，按任务策略重排/失败；死信标记 deadLetter |

建议阶段：
1. 引入统一表与 task-coordinator（不改变现有行为，双写投影；当前已提供 schema/校验）。
2. Agent turn 外层任务化（checkpoint + 审批/提问等待 + resume）。
3. 子代理任务父子化与团队任务板关联。
4. scheduler 迁移为同一存储，移除重复状态机。
5. 端到端故障注入测试：进程 kill/重启、审批超时、子代理失败、重复投递幂等。

## v0.9.19 已实现
- `server/p0/durable-tasks.js`：持久化 `<DATA_DIR>/durable/tasks.json`；createTask（idempotencyKey）、get/list、transitionTask（状态机校验）、updateTask（checkpoint/outputs/inputs 合并）、finishTask、recoverInterruptedTasks、taskSummary。
- Agent turn：`runAgentTurn` 创建 `agent_turn`/`subagent_task` 任务；running ↔ waiting_approval/waiting_input/waiting_subagent；工具结束写 checkpoint；完成写 outputs（preview/files/verification）；失败/取消/中断收尾；父 turn 的 `activeDurableTaskId` 作为子代理任务 `parentId`。
- 审批/提问/子代理等待：`approval_required` → waiting_approval + waitingOn(approval id)；`ask_user` → waiting_input + waitingOn(user id)；`wait_agent` → waiting_subagent + waitingOn(subagent)；批准/回答/等待结束回到 running。
- scheduler：run 起止投影为 kind=scheduler_run（id=dt_sched_<task.id>），保留 scheduler 原 taskStore；run 终态映射 completed/failed/cancelled/interrupted。
- 启动恢复：HTTP 服务启动时 `recoverInterruptedTasks({all:true})`；API `POST /api/durable/tasks/recover` 可对过期任务恢复；`interrupted → running` 允许重新调度。
- 观测：`GET /api/durable/tasks`（kind/status/conversationId/scheduleId/limit）、`GET /api/durable/tasks/:id`、`GET /api/durable/summary`、CLI `tasks [list] [--kind --status --json]`。
- 测试：tests/76（4 项）覆盖普通 turn、审批等待→批准→完成、中断恢复、子代理父子、scheduler 投影。

## 边界（必须保持）
- scheduler 仍保留自身 taskStore（统一表是投影/双写），未迁移为唯一存储。
- workflow step 尚未拆成统一表的子任务；只在 scheduler_run checkpoint 中记录步骤快照。
- durable checkpoint 尚不能自动驱动 Agent 续跑；续跑仍依赖现有 conversation checkpoint/resume 机制。
- 审批/提问进程重启后不会自动重发审批/提问通知（等待任务会被标 interrupted）；需要操作者按需重试/恢复。
- 未做多进程租约/抢占（leaseOwner/leaseExpiresAt 字段已预留未启用）。
