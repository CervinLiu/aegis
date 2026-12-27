// 1.0 Kernel contract: Scheduler（包装现有调度内核，暴露查询/创建/取消）
import { schedulerKernel } from '../p0/scheduler/index.js';
export function status() { return schedulerKernel.status(); }
export function list() { return schedulerKernel.listSchedules({ includeDisabled: true }); }
export function create(input) { return schedulerKernel.createSchedule(input); }
export function cancel(runId) { return schedulerKernel.cancelRun(runId); }
export function cancelSchedule(id) { const r = schedulerKernel.removeSchedule(id); return r; }
