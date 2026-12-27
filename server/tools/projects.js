// 项目上下文工具
import { createProject, getProject, listProjects, setConversationProject, updateProject } from '../p0/projects.js';

export default [
  {
    name: 'project_list',
    description: '列出项目（共享指令/项目范围/连接器/成员）。',
    parameters: { type: 'object', properties: {} },
    async execute() {
      const list = await listProjects();
      return { ok: true, result: list.length ? list.map((p) => `- ${p.name}（${p.id}）${p.description ? '：' + p.description : ''} 连接器:${(p.connectors || []).join(',') || '无'}`).join('\n') : '（没有项目）', data: { projects: list } };
    },
  },
  {
    name: 'project_create',
    description: '创建项目：name/description/instructions（每次任务注入的共享指令）/knowledgeScope/connectors/members。',
    parameters: { type: 'object', properties: { name: { type: 'string' }, description: { type: 'string' }, instructions: { type: 'string' }, knowledgeScope: { type: 'string' }, connectors: { type: 'array', items: { type: 'string' } }, members: { type: 'array', items: { type: 'string' } } }, required: ['name'] },
    async execute(args = {}, context = {}) {
      try { const p = await createProject(args); return { ok: true, result: `已创建项目 ${p.name}（${p.id}）`, data: p }; } catch (err) { return { ok: false, result: '创建项目失败：' + String(err?.message || err) }; }
    },
  },
  {
    name: 'project_use',
    description: '把当前会话绑定到项目（projectId 为空则解除绑定）。绑定后该会话注入项目共享指令，并优先/过滤项目范围记忆。',
    parameters: { type: 'object', properties: { projectId: { type: 'string' } }, required: ['projectId'] },
    async execute(args = {}, context = {}) {
      try {
        const r = await setConversationProject(context.conversationId || context.conversation?.id, String(args.projectId || '').trim());
        return { ok: true, result: r.projectId ? `当前会话已绑定项目：${r.projectName}（${r.projectId}）` : '已解除项目绑定', data: r };
      } catch (err) { return { ok: false, result: '绑定项目失败：' + String(err?.message || err) }; }
    },
  },
  {
    name: 'project_update',
    description: '更新项目的共享指令/描述/成员/连接器等。',
    parameters: { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' }, description: { type: 'string' }, instructions: { type: 'string' }, knowledgeScope: { type: 'string' }, connectors: { type: 'array', items: { type: 'string' } }, members: { type: 'array', items: { type: 'string' } } }, required: ['id'] },
    async execute(args = {}) {
      try { const { id, ...patch } = args; const p = await updateProject(id, patch); return { ok: true, result: `已更新项目 ${p.name}`, data: p }; } catch (err) { return { ok: false, result: '更新项目失败：' + String(err?.message || err) }; }
    },
  },
];
