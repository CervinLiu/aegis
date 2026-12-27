// 调度内核：内置任务类型（agent_prompt / tool_call / http_request / shell / reindex_files / notify / delay / emit_event）
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR, WORKSPACE_DIR } from '../../util.js';
import { classifyToolRisk } from '../approvals.js';
import { safeFetch } from '../../net-guard.js';
import { runProcess } from '../process.js';
import { RISK_ORDER } from './engine.js';
import { sendConnector } from '../connectors.js';

const RISK_MAX = { L0: 0, L1: 1, L2: 2, L3: 3 };

export function registerBuiltinJobs(kernel) {
  const reg = (def) => kernel.registry.registerJobType({ ...def, builtIn: true, source: 'builtin', override: true });

  reg({
    name: 'agent_prompt',
    title: '智能体对话',
    risk: 'L1',
    description: '创建/复用会话并执行一轮智能体任务。args: {prompt, title?, conversationId?, systemContext?, role?}',
    handler: async (args, ctx) => {
      const rt = kernel.runtime || {};
      if (typeof rt.runAgentTurn !== 'function' || typeof rt.createConversation !== 'function') throw new Error('调度器未配置智能体运行时适配器（runAgentTurn/createConversation）');
      const prompt = String(args.prompt || '').trim();
      if (!prompt) throw new Error('agent_prompt 需要 prompt');
      let conv = null;
      if (args.conversationId) {
        try { if (typeof rt.getConversation === 'function') conv = await rt.getConversation(String(args.conversationId)); } catch { conv = null; }
      }
      if (!conv) conv = await rt.createConversation({ title: String(args.title || '定时任务：' + prompt.slice(0, 24)) });
      const message = await rt.runAgentTurn({
        conversation: conv,
        content: prompt,
        attachments: [],
        emit: () => {},
        signal: ctx.signal,
        systemContext: String(args.systemContext || ''),
        role: args.role || 'chat',
      });
      return { ok: true, output: String(message?.content || ''), data: { conversationId: conv.id } };
    },
  });

  reg({
    name: 'tool_call',
    title: '调用工具',
    risk: 'L1',
    description: '调用一个智能体工具。args: {tool, args?, allowRisk?}；默认仅允许 L0/L1 工具，L2/L3 需显式 allowRisk（L3 还需计划 allowUnsafe）',
    handler: async (args, ctx) => {
      const tool = String(args.tool || '').trim();
      if (!tool) throw new Error('tool_call 需要 tool 名称');
      const risk = classifyToolRisk(tool, args.args && typeof args.args === 'object' ? args.args : {});
      const allowed = String(args.allowRisk || ctx.schedule.allowRisk || 'L1').toUpperCase();
      if ((RISK_MAX[risk] ?? 3) > (RISK_MAX[allowed] ?? 1)) {
        throw new Error(`工具 ${tool} 属于 ${risk} 风险，超过本计划允许的 ${allowed}；如需执行请在计划/步骤中显式 allowRisk`);
      }
      if (risk === 'L3' && !ctx.schedule.allowUnsafe) throw new Error(`工具 ${tool} 属于 L3 高风险，需计划显式 allowUnsafe:true`);
      const { executeTool } = await import('../../tools/index.js');
      const outcome = await executeTool(tool, args.args && typeof args.args === 'object' ? args.args : {}, { scheduleId: ctx.scheduleId, signal: ctx.signal });
      if (!outcome || outcome.ok === false) {
        return { ok: false, output: String(outcome?.result || ''), error: String(outcome?.result || '工具执行失败').slice(0, 800), data: outcome?.data };
      }
      return { ok: true, output: String(outcome.result || ''), data: outcome.data, files: outcome.files || [] };
    },
  });

  reg({
    name: 'http_request',
    title: 'HTTP 请求',
    risk: 'L1',
    description: '发起 HTTP 请求（经 SSRF 防护）。args: {url, method?, headers?, body?, timeoutMs?}',
    handler: async (args, ctx) => {
      const url = String(args.url || '').trim();
      if (!/^https?:\/\//i.test(url)) throw new Error('http_request 需要 http/https 地址');
      const method = String(args.method || 'GET').toUpperCase();
      if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].includes(method)) throw new Error('不支持的 HTTP 方法：' + method);
      const timeoutMs = Math.max(1000, Math.min(120000, Number(args.timeoutMs) || 30000));
      const headers = { 'User-Agent': 'Aegis-Scheduler', ...(args.headers || {}) };
      let body;
      if (args.body !== undefined && method !== 'GET' && method !== 'HEAD') {
        body = typeof args.body === 'string' ? args.body : JSON.stringify(args.body);
        if (!Object.keys(headers).some((k) => k.toLowerCase() === 'content-type')) headers['Content-Type'] = 'application/json';
      }
      const { resp } = await safeFetch(url, { method, headers, body, timeoutMs, signal: ctx.signal });
      const text = (await resp.text()).slice(0, 20000);
      return { ok: resp.ok, output: text, error: resp.ok ? '' : `HTTP ${resp.status}`, data: { status: resp.status, contentType: resp.headers.get('content-type') || '' } };
    },
  });

  reg({
    name: 'shell',
    title: '执行命令',
    risk: 'L3',
    description: '执行 shell 命令（工作目录默认 workspace，需计划 allowUnsafe）。args: {command, cwd?, timeoutMs?}',
    handler: async (args, ctx) => {
      const { isSafeMode } = await import('../../safe-mode.js');
      if (isSafeMode()) throw new Error('安全模式已禁用 shell 调度任务');
      const command = String(args.command || '').trim();
      if (!command) throw new Error('shell 需要 command');
      const base = path.resolve(WORKSPACE_DIR);
      let cwd = base;
      if (args.cwd) {
        const cand = path.resolve(base, String(args.cwd));
        const rel = path.relative(base, cand);
        if (rel.startsWith('..') || path.isAbsolute(rel)) throw new Error('cwd 不能越出 workspace');
        cwd = cand;
      }
      await fsp.mkdir(cwd, { recursive: true }).catch(() => {});
      const timeoutMs = Math.max(1000, Math.min(600000, Number(args.timeoutMs) || 60000));
      let runBin = process.platform === 'win32' ? 'cmd.exe' : '/bin/sh';
      let runArgs = process.platform === 'win32' ? ['/d', '/s', '/c', command] : ['-c', command];
      let sandboxInfo = { enforced: false, backend: 'none' };
      try {
        const { wrapCommand } = await import('../sandbox.js');
        const wrapped = wrapCommand(runBin, runArgs, { cwd });
        runBin = wrapped.command; runArgs = wrapped.args; sandboxInfo = { enforced: wrapped.enforced, backend: wrapped.backend, note: wrapped.note };
      } catch (err) { throw new Error('沙箱拒绝执行：' + String(err?.message || err)); }
      const r = await runProcess(runBin, runArgs, { cwd, timeoutMs, maxStdout: 512 * 1024, maxStderr: 128 * 1024 });
      const output = [r.stdout, r.stderr ? `[stderr]\n${r.stderr}` : ''].filter(Boolean).join('\n').slice(0, 8000);
      return { ok: r.ok && !r.timedOut, output, error: r.timedOut ? `命令超时（${timeoutMs}ms）` : r.ok ? '' : `退出码 ${r.code}`, data: { code: r.code, timedOut: r.timedOut, durationMs: r.durationMs, sandbox: sandboxInfo } };
    },
  });

  reg({
    name: 'reindex_files',
    title: '重建文件内容索引',
    risk: 'L0',
    description: '重建/增量更新本地文件内容全文索引（FTS）。args: 无',
    handler: async () => {
      const search = await import('../search.js');
      const res = await search.indexFileContents();
      return { ok: true, output: typeof res === 'object' ? JSON.stringify(res) : String(res ?? '已更新文件内容索引'), data: res || null };
    },
  });

  reg({
    name: 'notify',
    title: '写入通知日志',
    risk: 'L0',
    description: '写一条通知到 workspace/logs/notifications.jsonl，并触发 notification 事件。args: {title?, message, level?}',
    handler: async (args, ctx) => {
      const message = String(args.message || '').trim();
      if (!message) throw new Error('notify 需要 message');
      const record = { ts: Date.now(), title: String(args.title || 'aegis 通知'), message, level: String(args.level || 'info'), scheduleId: ctx.scheduleId, runId: ctx.run.id };
      try {
        const dir = path.join(DATA_DIR, 'workspace', 'logs');
        fs.mkdirSync(dir, { recursive: true });
        fs.appendFileSync(path.join(dir, 'notifications.jsonl'), JSON.stringify(record) + '\n', 'utf8');
      } catch { /* ignore */ }
      await kernel.emitEvent('notification', record).catch(() => {});
      // 连接器推送：args.channels 或 config.notifications.channels；失败不影响通知日志，但记录在结果里
      let deliveries = [];
      try {
        const cfg = (await import('../../config.js')).loadConfig();
        let channels = args.channels || cfg.notifications?.channels || [];
        if (typeof channels === 'string') channels = channels.split(',').map((x) => x.trim()).filter(Boolean);
        if (Array.isArray(channels)) {
          for (const name of channels.slice(0, 10)) {
            try {
              const r = await sendConnector(String(name), { text: message, subject: record.title });
              deliveries.push({ name: String(name), ok: Boolean(r.ok), status: r.status, error: r.ok ? '' : String(r.responsePreview || '').slice(0, 200) });
            } catch (err) {
              deliveries.push({ name: String(name), ok: false, error: String(err?.message || err).slice(0, 200) });
            }
          }
        }
      } catch { /* ignore */ }
      record.deliveries = deliveries;
      return { ok: true, output: `通知：${record.title} - ${message}${deliveries.length ? `；连接器推送：${deliveries.map((d) => `${d.name}:${d.ok ? 'ok' : 'fail'}`).join(',')}` : ''}`, data: record };
    },
  });

  reg({
    name: 'delay',
    title: '延时等待',
    risk: 'L0',
    description: '等待指定毫秒（最多 60 秒），用于工作流编排。args: {ms}',
    handler: async (args, ctx) => {
      const ms = Math.max(0, Math.min(60000, Number(args.ms) || 0));
      await new Promise((resolve, reject) => {
        if (ctx.signal?.aborted) { reject(Object.assign(new Error('已取消'), { name: 'CancelError' })); return; }
        const timer = setTimeout(() => { cleanup(); resolve(); }, ms);
        const onAbort = () => { cleanup(); reject(Object.assign(new Error('已取消'), { name: 'CancelError' })); };
        function cleanup() { clearTimeout(timer); ctx.signal?.removeEventListener('abort', onAbort); }
        ctx.signal?.addEventListener('abort', onAbort, { once: true });
      });
      return { ok: true, output: `已等待 ${ms}ms` };
    },
  });

  reg({
    name: 'emit_event',
    title: '触发事件',
    risk: 'L0',
    description: '触发一个调度事件（可触发 event 类计划，也可通知已注册监听器）。args: {event, payload?}',
    handler: async (args) => {
      const event = String(args.event || '').trim();
      if (!event) throw new Error('emit_event 需要 event');
      const res = await kernel.emitEvent(event, args.payload && typeof args.payload === 'object' ? args.payload : {});
      return { ok: true, output: `事件 ${event}：触发 ${res.triggered.length} 个计划，监听器 ${res.listeners} 个`, data: res };
    },
  });
  reg({
    name: 'parallel',
    title: '并行分支',
    risk: 'L0',
    description: '并发执行多个子任务：args { branches: [{name?, type, args?, timeoutMs?, retries?}], maxConcurrency?, allowPartialFailures? }；每个分支按对应任务类型的风险规则单独检查（L2/L3 仍需 allowUnsafe）。',
    handler: async (args, ctx) => {
      const branches = Array.isArray(args.branches) ? args.branches : [];
      if (!branches.length) throw new Error('parallel 需要 branches 数组');
      if (branches.length > 30) throw new Error('parallel 最多 30 个分支');
      if (!ctx.kernel || typeof ctx.kernel.executeStep !== 'function' || !ctx.scheduleRef || !ctx.runRef || !ctx.runController) throw new Error('parallel 缺少运行上下文（仅支持调度运行内使用）');
      const results = new Array(branches.length);
      const queue = branches.map((b, i) => [i, b]);
      const maxConcurrency = Math.max(1, Math.min(20, Number(args.maxConcurrency) || branches.length));
      const worker = async () => {
        while (queue.length) {
          const [i, b] = queue.shift();
          if (!b || typeof b !== 'object' || typeof b.type !== 'string' || !b.type.trim()) {
            results[i] = { name: `branch${i + 1}`, status: 'failed', output: '', error: '分支缺少 type' };
            continue;
          }
          const subStep = {
            id: `${ctx.step?.id || 'parallel'}:${b.name || `b${i + 1}`}`,
            type: b.type.trim(),
            args: b.args || {},
            timeoutMs: b.timeoutMs,
            retries: b.retries,
            retryDelayMs: b.retryDelayMs,
          };
          try {
            const rec = await ctx.kernel.executeStep(ctx.scheduleRef, subStep, ctx.runRef, ctx.runController, { ...ctx, step: { id: subStep.id, type: subStep.type } }, ctx.results || new Map(), ctx.outputs || {});
            results[i] = { name: String(b.name || `branch${i + 1}`), type: subStep.type, status: rec.status, output: rec.output || '', error: rec.error || '', attempts: rec.attempts || 0 };
          } catch (err) {
            results[i] = { name: String(b.name || `branch${i + 1}`), type: subStep.type, status: 'failed', output: '', error: String(err?.message || err).slice(0, 500) };
          }
        }
      };
      await Promise.all(Array.from({ length: maxConcurrency }, worker));
      const failed = results.filter((r) => r.status !== 'success');
      const output = results.map((r) => `[${r.status}] ${r.name}: ${String(r.output || r.error || '').slice(0, 240)}`).join('\n');
      if (failed.length && !args.allowPartialFailures) return { ok: false, output, error: `并行分支失败：${failed.map((r) => r.name).join(', ')}`, data: { branches: results } };
      return { ok: true, output, data: { branches: results, failed: failed.map((r) => r.name), partial: failed.length > 0 } };
    },
  });
  reg({
    name: 'computer_playbook',
    title: 'Computer Use 自动化',
    risk: 'L3',
    description: '运行已保存或内联的 Computer Use playbook（简易自动化）：args {name?, steps?, vars?, dryRun?, timeoutMs?}。高风险，调度计划需显式 allowUnsafe:true。',
    handler: async (args, ctx) => {
      const { runPlaybook } = await import('../computer-playbooks.js');
      const r = await runPlaybook({ name: args.name, steps: args.steps, vars: args.vars || {}, dryRun: Boolean(args.dryRun), timeoutMs: args.timeoutMs, context: { scheduleId: ctx.scheduleId, run: ctx.run, signal: ctx.signal } });
      return { ok: r.ok, output: r.result, data: r.data };
    },
  });
}
