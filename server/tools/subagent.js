// P1 子智能体：把任务拆给多个并行子智能体执行，汇总结果（带深度限制/并发上限/取消传播/审批转发）
import { loadConfig } from '../config.js';

const MAX_DEPTH = 2;
const DEFAULT_CONCURRENCY = 3;
let activeCount = 0;
const waitQueue = [];

function acquireSlot(limit) {
  if (activeCount < limit) {
    activeCount += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => waitQueue.push(resolve));
}

function releaseSlot() {
  activeCount = Math.max(0, activeCount - 1);
  const next = waitQueue.shift();
  if (next) {
    activeCount += 1;
    next();
  }
}

export default [
  {
    name: 'subagent_run',
    description: '把多个独立子任务交给并行子智能体执行（各自拥有独立对话上下文），最后汇总每个子任务的结果。支持 role 选择只读角色：general（默认，可读写）、explore/review/research/plan（只读，只读取/搜索/审查/规划，禁止修改文件或执行命令）。子代理最多嵌套 2 层。',
    parameters: {
      type: 'object',
      properties: {
        tasks: {
          type: 'array',
          description: '子任务列表（1~6 个，每个是一段完整指令）',
          items: { type: 'string' },
        },
        role: {
          type: 'string',
          enum: ['general', 'explore', 'review', 'research', 'plan'],
          description: '可选：子代理角色。explore/review/research/plan 为只读角色（禁止写文件/执行命令）',
        },
      },
      required: ['tasks'],
    },
    async execute(args, context = {}) {
      const list = (Array.isArray(args.tasks) ? args.tasks : []).map((t) => String(t || '').trim()).filter(Boolean).slice(0, 6);
      if (!list.length) return { ok: false, result: '需要至少一个子任务' };
      const depth = Number(context.depth) || 0;
      if (depth >= MAX_DEPTH) {
        return { ok: false, result: `已达到子代理最大嵌套深度（${MAX_DEPTH} 层），不能再派发子代理，请直接完成该子任务。` };
      }
      if (context.signal?.aborted) return { ok: false, result: '任务已取消' };
      const cfg = loadConfig();
      const role = ['general', 'explore', 'review', 'research', 'plan'].includes(String(args.role || 'general')) ? String(args.role || 'general') : 'general';
      const readOnly = role !== 'general';
      const rolePrompts = {
        general: '',
        explore: '你是只读探索子代理（explore）：只能读取/搜索/分析文件与代码，不修改任何文件、不执行代码或命令；返回关键位置、结构与结论。',
        review: '你是只读审查子代理（review）：只能读取文件与运行只读检查/检索；不修改文件。请给出问题清单、严重程度、位置与修改建议。',
        research: '你是只读研究子代理（research）：只能搜索、抓取网页、检索本地资料并汇总；不修改文件。结果要附来源标题与 URL 链接。',
        plan: '你是只读规划子代理（plan）：只读取必要信息，输出可执行计划、步骤与验收标准；不修改文件。',
      };
      const limit = Math.max(1, Math.min(6, Number(cfg.agent?.maxSubagentConcurrency) || DEFAULT_CONCURRENCY));
      // 动态导入，避免与 agent 模块形成静态循环依赖
      const { runAgentTurn } = await import('../agent.js');
      const store = await import('../store.js');

      const runOne = async (task, index) => {
        let conversation = null;
        await acquireSlot(limit);
        try {
          if (context.signal?.aborted) return { task, ok: false, result: '已取消' };
          conversation = await store.createConversation({ title: '子智能体 ' + (index + 1) });
          conversation.subagentDepth = depth + 1;
          const forwardEmit = (event, data) => {
            if (!context.emit) return;
            if (!['approval_required', 'ask_user', 'error'].includes(event)) return;
            try {
              context.emit(event, { ...data, subagent: true, subagentTaskIndex: index + 1, childConversationId: conversation.id });
            } catch {
              /* ignore */
            }
          };
          const message = await runAgentTurn({
            conversation,
            content: task,
            attachments: [],
            emit: forwardEmit,
            signal: context.signal,
            role: 'subagent',
            readOnly,
            systemContext: `你是子智能体（第 ${depth + 1} 层，任务 ${index + 1}/${list.length}，角色 ${role}）。独立完成下面这个子任务，不要再派发超过剩余深度限制的子代理；完成后给出简洁结果。\n${rolePrompts[role]}`,
          });
          return { task, ok: true, result: String((message && message.content) || '').slice(0, 4000) };
        } catch (err) {
          return { task, ok: false, result: (context.signal?.aborted ? '已取消：' : '失败：') + ((err && err.message) || err) };
        } finally {
          releaseSlot();
          if (conversation && conversation.id && typeof store.deleteConversation === 'function') {
            await store.deleteConversation(conversation.id).catch(() => {});
          }
        }
      };

      const results = await Promise.all(list.map((task, index) => runOne(task, index)));
      const summary = results.map((r, i) => `## 子任务 ${i + 1}${r.ok ? '' : '（失败）'}\n指令：${r.task}\n结果：${r.result}`).join('\n\n');
      return { ok: results.some((r) => r.ok), result: summary.slice(0, 16000), results };
    },
  },
];
