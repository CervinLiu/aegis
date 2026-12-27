// 本地 Skills 工具：列出 / 按需加载技能内容
import { getSkill, listSkills } from '../p0/extensions.js';
import { HttpError } from '../util.js';

export default [
  {
    name: 'list_skills',
    description: '列出本地技能（<WH workspace>/skills/<name>/SKILL.md），返回名称与用途简介。',
    parameters: { type: 'object', properties: {} },
    async execute() {
      const skills = await listSkills();
      if (!skills.length) return { ok: true, result: '当前没有本地技能。可把技能放到 <工作目录>/skills/<名称>/SKILL.md。' };
      return { ok: true, result: `本地技能（${skills.length} 个）：\n${skills.map((s) => `- ${s.name}：${s.description}`).join('\n')}` };
    },
  },
  {
    name: 'load_skill',
    description: '加载一个本地技能的完整说明（SKILL.md 正文），然后按其中的流程执行任务。',
    parameters: {
      type: 'object',
      properties: { name: { type: 'string', description: '技能名称' } },
      required: ['name'],
    },
    async execute(args = {}) {
      const skill = await getSkill(args.name);
      if (!skill) throw new HttpError(404, `找不到技能：${args.name || ''}`);
      return { ok: true, result: `技能「${skill.name}」说明：\n\n${skill.content}` };
    },
  },
];
