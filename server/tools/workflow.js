// workflow / ralph 工具
import { runRalph, runWorkflow } from '../p0/workflow.js';

export default [
  {
    name: 'workflow',
    description: '用 JS 编排多个子代理（类似 DSH workflow）：脚本是 async 函数体，可用 `await agent(prompt,{name,role,apiId,model})`、`await parallel([()=>agent(...),...])`、`await mapLimit(items,limit,async(item,i)=>...)`、`log/phase`，用 return 返回结果。适合并行研究/实现/审查后汇总；每个子代理独立会话，最多 20 个、并发 4。',
    parameters: {
      type: 'object',
      properties: {
        script: { type: 'string', description: 'JS async 函数体；如 `const [a,b]=await parallel([()=>agent("任务A"),()=>agent("任务B")]); return a+b;`' },
        timeoutMs: { type: 'number' }, maxAgents: { type: 'number' }, maxConcurrent: { type: 'number' },
      },
      required: ['script'],
    },
    async execute(args = {}, context = {}) {
      try {
        const r = await runWorkflow({ script: args.script, timeoutMs: args.timeoutMs, maxAgents: args.maxAgents, maxConcurrent: args.maxConcurrent, parentConversationId: context.conversationId || '', parentDepth: Number(context.depth) || 0, signal: context.signal || null });
        return { ok: r.ok, result: r.result, data: r.data };
      } catch (err) { return { ok: false, result: 'workflow 失败：' + String(err?.message || err) }; }
    },
  },
  {
    name: 'ralph',
    description: 'Ralph 循环：围绕一个目标，每轮启动全新子代理推进；子代理确认完成时输出 RALPH_COMPLETE 即停止，否则最多跑 maxRounds 轮。适合长目标/反复修复直到完成。',
    parameters: {
      type: 'object',
      properties: { objective: { type: 'string' }, maxRounds: { type: 'number' }, role: { type: 'string', enum: ['general', 'explore', 'review', 'research', 'plan'] }, apiId: { type: 'string' }, model: { type: 'string' } },
      required: ['objective'],
    },
    async execute(args = {}, context = {}) {
      try {
        const r = await runRalph({ objective: args.objective, maxRounds: args.maxRounds, role: args.role, apiId: args.apiId, model: args.model, parentConversationId: context.conversationId || '', parentDepth: Number(context.depth) || 0, signal: context.signal || null });
        return { ok: r.ok, result: r.result, data: r.data };
      } catch (err) { return { ok: false, result: 'ralph 失败：' + String(err?.message || err) }; }
    },
  },
];
