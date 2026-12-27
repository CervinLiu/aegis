// P1 代码工程：ANCHOR.md 锚点生成工具
import { generateCodeAnchor } from '../p0/anchor.js';

export default [
  {
    name: 'code_anchor',
    description: '为代码工程自动生成/更新 workspace/code/ANCHOR.md 锚点文件（项目目标、文件结构、进度、自检清单、交付物）。',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: '项目名称' },
        goal: { type: 'string', description: '项目目标一句话' },
      },
    },
    async execute(args) {
      const data = await generateCodeAnchor({ title: args.title || '代码工程', goal: args.goal || '（未填写）' });
      return { ok: true, result: `已生成 ${data.path}（${data.files} 个文件）`, path: data.path, files: data.files };
    },
  },
];
