// 50 任务套件静态校验（不调用模型，不需要 API Key）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const EXPECTED_COUNTS = { code: 15, docs: 10, research: 10, ops: 10, multimodal: 5 };
export function validateSuite(suitePath) {
  const file = suitePath || path.join(path.dirname(fileURLToPath(import.meta.url)), '50-task-suite.json');
  const suite = JSON.parse(fs.readFileSync(file, 'utf8'));
  const errors = [];
  const counts = {};
  const ids = new Set();
  if (!Array.isArray(suite.tasks)) errors.push('tasks 必须是数组');
  for (const t of suite.tasks || []) {
    counts[t.category] = (counts[t.category] || 0) + 1;
    if (!t.id) errors.push('task 缺少 id');
    if (ids.has(t.id)) errors.push(`重复 id：${t.id}`); ids.add(t.id);
    if (!t.prompt) errors.push(`${t.id} 缺少 prompt`);
    if (!Array.isArray(t.checks) || !t.checks.length) errors.push(`${t.id} 缺少 checks`);
    for (const c of t.checks || []) if (!c || !c.type) errors.push(`${t.id} check 缺少 type`);
  }
  for (const [k, n] of Object.entries(EXPECTED_COUNTS)) if (counts[k] !== n) errors.push(`${k} 数量应为 ${n}，实际 ${counts[k] || 0}`);
  if ((suite.tasks || []).length !== 50) errors.push(`总任务数应为 50，实际 ${(suite.tasks || []).length}`);
  return { ok: errors.length === 0, total: (suite.tasks || []).length, counts, errors, suite: suite.name || '' };
}
if (process.argv[1] && process.argv[1].endsWith('validate.mjs')) {
  const r = validateSuite(process.argv[2]);
  console.log(JSON.stringify(r, null, 2));
  process.exit(r.ok ? 0 : 1);
}
