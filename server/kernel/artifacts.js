// 1.0 Kernel contract: Artifacts（从 durable task outputs 派生，不把路径当唯一真相）
import { listTasks, getTask } from '../p0/durable-tasks.js';

export async function list({ taskId = '', limit = 100 } = {}) {
  const tasks = taskId ? [await getTask(taskId)].filter(Boolean) : await listTasks({ limit: 200 });
  const out = []; const seen = new Set();
  for (const t of tasks) {
    for (const f of Array.isArray(t?.outputs?.files) ? t.outputs.files : []) {
      const path = typeof f === 'string' ? f : f?.path;
      if (!path || seen.has(path)) continue;
      seen.add(path);
      out.push({ id: `${t.id}:${path}`, taskId: t.id, conversationId: t.conversationId || '', path, name: path.split('/').pop(), source: 'task_output', version: 1, taskStatus: t.status, updatedAt: t.updatedAt || 0 });
    }
  }
  return out.slice(0, Math.max(1, Math.min(1000, Number(limit) || 100)));
}
export async function get(id) { const all = await list({ limit: 1000 }); return all.find((a) => a.id === String(id)) || null; }
