// 统一 durable task schema（v0.9.18+，设计/校验模块）：为 scheduler run、agent turn、审批等待、子代理任务提供同一任务模型
// 说明：本模块先提供 schema/状态机/校验与迁移映射；现有 scheduler/agent 运行时尚未全部切换至此表（见 docs/durable-task-schema.md）。
export const DURABLE_TASK_VERSION = 1;
export const TASK_STATES = ['pending', 'running', 'waiting_approval', 'waiting_input', 'waiting_subagent', 'completed', 'failed', 'cancelled', 'interrupted'];
export const TASK_KINDS = ['scheduler_run', 'agent_turn', 'subagent_task', 'workflow_step', 'approval_wait'];
export const WAITING_TYPES = ['approval', 'user', 'subagent'];
export const TERMINAL_STATES = new Set(['completed', 'failed', 'cancelled', 'interrupted']);

/** 允许的状态迁移（含重启后 running→interrupted、等待→running、等待超时→failed） */
export const TASK_TRANSITIONS = {
  pending: ['running', 'cancelled', 'failed', 'interrupted'],
  running: ['waiting_approval', 'waiting_input', 'waiting_subagent', 'completed', 'failed', 'cancelled', 'interrupted'],
  waiting_approval: ['running', 'failed', 'cancelled', 'interrupted'],
  waiting_input: ['running', 'failed', 'cancelled', 'interrupted'],
  waiting_subagent: ['running', 'failed', 'cancelled', 'interrupted'],
  completed: [], failed: [], cancelled: [], interrupted: ['pending', 'running'],
};

export function canTransition(from, to) {
  return Array.isArray(TASK_TRANSITIONS[from]) && TASK_TRANSITIONS[from].includes(to);
}

function isObj(v) { return v && typeof v === 'object' && !Array.isArray(v); }

/** 校验一个统一 durable task；返回 {ok, errors}（不抛异常） */
export function validateDurableTask(task) {
  const errors = [];
  if (!isObj(task)) return { ok: false, errors: ['task 必须是对象'] };
  if (task.version !== DURABLE_TASK_VERSION) errors.push(`version 必须为 ${DURABLE_TASK_VERSION}`);
  if (typeof task.id !== 'string' || !task.id.trim()) errors.push('缺少 id');
  if (!TASK_KINDS.includes(task.kind)) errors.push(`kind 必须是 ${TASK_KINDS.join('/')}`);
  if (!TASK_STATES.includes(task.status)) errors.push(`status 必须是 ${TASK_STATES.join('/')}`);
  for (const k of ['createdAt', 'updatedAt']) if (!Number.isFinite(Number(task[k])) || Number(task[k]) <= 0) errors.push(`${k} 必须是正时间戳`);
  if (!isObj(task.inputs)) errors.push('inputs 必须是对象');
  if (!isObj(task.checkpoint)) errors.push('checkpoint 必须是对象');
  if (task.attempts !== undefined && (!Number.isInteger(task.attempts) || task.attempts < 0)) errors.push('attempts 必须是非负整数');
  if (task.waitingOn !== undefined && task.waitingOn !== null) {
    if (!isObj(task.waitingOn)) errors.push('waitingOn 必须是对象或 null');
    else {
      if (!WAITING_TYPES.includes(task.waitingOn.type)) errors.push(`waitingOn.type 必须是 ${WAITING_TYPES.join('/')}`);
      if (!awaitableState(task.waitingOn.type, task.status)) errors.push(`waitingOn.type=${task.waitingOn.type} 与 status=${task.status} 不匹配`);
      if (task.waitingOn.expiresAt !== undefined && !Number.isFinite(Number(task.waitingOn.expiresAt))) errors.push('waitingOn.expiresAt 必须是时间戳');
    }
  }
  if (task.status === 'waiting_approval' && !task.waitingOn) errors.push('waiting_approval 状态需要 waitingOn');
  if (task.status === 'waiting_input' && !task.waitingOn) errors.push('waiting_input 状态需要 waitingOn');
  if (task.status === 'waiting_subagent' && !task.waitingOn) errors.push('waiting_subagent 状态需要 waitingOn');
  if (task.children !== undefined && (!Array.isArray(task.children) || task.children.some((x) => typeof x !== 'string'))) errors.push('children 必须是字符串数组');
  if (task.status === 'failed' && task.error !== undefined && typeof task.error !== 'string' && !isObj(task.error)) errors.push('error 必须是字符串或对象');
  return { ok: errors.length === 0, errors };
}
function awaitableState(type, status) {
  return (type === 'approval' && status === 'waiting_approval') || (type === 'user' && status === 'waiting_input') || (type === 'subagent' && status === 'waiting_subagent');
}

/** 规范化输入为统一 durable task（补齐默认值、不改业务字段）；非法字段由 validateDurableTask 报告 */
export function normalizeDurableTask(input = {}, { now = Date.now() } = {}) {
  if (!isObj(input)) throw new Error('task 必须是对象');
  const ts = Number(now);
  const task = {
    version: DURABLE_TASK_VERSION,
    id: String(input.id || '').trim() || `dt_${ts.toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    kind: input.kind || 'agent_turn',
    status: input.status || 'pending',
    parentId: input.parentId || null,
    rootId: input.rootId || input.parentId || null,
    conversationId: input.conversationId || '',
    scheduleId: input.scheduleId || '',
    scheduleTitle: input.scheduleTitle || '',
    agentId: input.agentId || '',
    idempotencyKey: String(input.idempotencyKey || input.id || '').slice(0, 200),
    attempts: Number.isInteger(input.attempts) ? input.attempts : 0,
    createdAt: Number(input.createdAt) || ts,
    updatedAt: ts,
    startedAt: input.startedAt || 0,
    finishedAt: input.finishedAt || 0,
    inputs: isObj(input.inputs) ? input.inputs : {},
    checkpoint: isObj(input.checkpoint) ? input.checkpoint : {},
    outputs: isObj(input.outputs) ? input.outputs : {},
    error: input.error || '',
    waitingOn: input.waitingOn || null,
    children: Array.isArray(input.children) ? input.children.map(String) : [],
    leaseOwner: input.leaseOwner || '',
    leaseExpiresAt: Number(input.leaseExpiresAt) || 0,
    deadLetter: Boolean(input.deadLetter),
    tags: Array.isArray(input.tags) ? input.tags.map(String).slice(0, 20) : [],
  };
  return task;
}
