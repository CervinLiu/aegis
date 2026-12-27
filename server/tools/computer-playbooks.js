// Computer Use 简易自动化（playbooks）工具
import { deletePlaybook, listPlaybooks, runPlaybook, savePlaybook } from '../p0/computer-playbooks.js';

export default [
  {
    name: 'computer_playbook_save',
    description: '保存 Computer Use 简易自动化 playbook（可重复/定时运行）：steps 数组，支持 click/double_click/right_click/drag/scroll/type/key/wait/wait_window/focus/focus_window/screenshot/ocr/ocr_assert/wait_ocr/set/assert/log；支持 ${vars} 变量。',
    parameters: { type: 'object', properties: { name: { type: 'string' }, description: { type: 'string' }, vars: { type: 'object' }, steps: { type: 'array', items: { type: 'object' } } }, required: ['name', 'steps'] },
    async execute(args = {}) {
      try { const r = await savePlaybook(args); return { ok: true, result: `已保存 playbook ${r.name}（${r.steps} 步）：${r.path}`, data: r }; } catch (err) { return { ok: false, result: '保存失败：' + String(err?.message || err) }; }
    },
  },
  {
    name: 'computer_playbook_list',
    description: '列出已保存的 Computer Use playbook。',
    parameters: { type: 'object', properties: {} },
    async execute() {
      const list = await listPlaybooks();
      return { ok: true, result: list.length ? list.map((p) => `- ${p.name}（${p.steps} 步${p.description ? '：' + p.description : ''}）`).join('\n') : '（没有 playbook）', data: { playbooks: list } };
    },
  },
  {
    name: 'computer_playbook_delete',
    description: '删除一个 playbook。',
    parameters: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] },
    async execute(args = {}) {
      try { await deletePlaybook(args.name); return { ok: true, result: '已删除 playbook ' + args.name }; } catch (err) { return { ok: false, result: String(err?.message || err) }; }
    },
  },
  {
    name: 'computer_playbook_run',
    description: '运行 Computer Use playbook（L3，始终需要审批；也可由调度任务 computer_playbook 在 allowUnsafe 下运行）。可传 name 或 inline steps、vars、dryRun=true 只校验不操作。',
    parameters: { type: 'object', properties: { name: { type: 'string' }, steps: { type: 'array', items: { type: 'object' } }, vars: { type: 'object' }, dryRun: { type: 'boolean' }, timeoutMs: { type: 'number' } } },
    async execute(args = {}, context = {}) {
      try {
        const r = await runPlaybook({ name: args.name, steps: args.steps, vars: args.vars, dryRun: Boolean(args.dryRun), timeoutMs: args.timeoutMs, context });
        return { ok: r.ok, result: r.result, data: r.data };
      } catch (err) { return { ok: false, result: 'playbook 运行失败：' + String(err?.message || err) }; }
    },
  },
];
