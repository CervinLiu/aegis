// PTC（Programmatic Tool Calling）：模型写一段 JS 程序编排工具调用，比逐次 tool call 更紧凑
// 安全边界：脚本在 node:vm 中运行（禁用 codeGeneration）；嵌套工具调用仅允许 L0/L1 且 policy gate=allow；
// 不允许嵌套 run_code；默认禁用高危工具（L2/L3）；每次调用计数/超时/并发上限；外层 run_code 自身仍需审批（L2）。
import vm from 'node:vm';

function preview(v, max = 500) {
  let s;
  try { s = typeof v === 'string' ? v : JSON.stringify(v); } catch { s = String(v); }
  s = String(s ?? '');
  return s.length > max ? s.slice(0, max) + `…(+${s.length - max})` : s;
}

export default [
  {
    name: 'run_code',
    description: 'PTC 程序化工具调用：用一段 JS（async 函数体）配合 tools.call(name,args) 编排多个工具调用，支持 Promise.all 并行。脚本在受限 vm 中运行，不能直接 require/import/process；嵌套工具仅允许 L0/L1 且门禁非 ask/deny（写入类 L1 可用，但 run_code 外层需审批）。返回调用日志与结果。',
    parameters: {
      type: 'object',
      properties: {
        code: { type: 'string', description: 'JS async 函数体；如 `const r = await tools.call("read_file", {path:"..."}); return r.result;`' },
        timeoutMs: { type: 'number', description: '总超时（默认 30000，最大 300000）' },
        maxCalls: { type: 'number', description: '最多嵌套工具调用次数（默认 50，最大 200）' },
        maxConcurrent: { type: 'number', description: '并发调用上限（默认 4，最大 16）' },
        allowTools: { type: 'array', items: { type: 'string' }, description: '可选：额外允许的 L1 工具名；L2/L3 始终禁止' },
      },
      required: ['code'],
    },
    async execute(args = {}, context = {}) {
      const code = String(args.code || '').trim();
      if (!code) return { ok: false, result: 'code 不能为空' };
      if (code.length > 60000) return { ok: false, result: 'code 过长（最多 60000 字符）' };
      const timeoutMs = Math.max(100, Math.min(300000, Number(args.timeoutMs) || 30000));
      const maxCalls = Math.max(1, Math.min(200, Number(args.maxCalls) || 50));
      const maxConcurrent = Math.max(1, Math.min(16, Number(args.maxConcurrent) || 4));
      const allowExtra = new Set(Array.isArray(args.allowTools) ? args.allowTools.map(String) : []);
      const { executeTool, getToolNames, isReadOnlyTool } = await import('./index.js');
      const { classifyToolRisk } = await import('../p0/approvals.js');
      const { evaluatePolicyGate, readGatePolicies } = await import('../p0/policy-gates.js');
      const known = new Set(getToolNames().filter((n) => n !== 'run_code' && n !== 'request_tools'));
      const logs = [];
      const calls = [];
      let callCount = 0;
      let active = 0;
      const waiting = [];
      const acquire = () => new Promise((resolve) => {
        if (active < maxConcurrent) { active += 1; resolve(); return; }
        waiting.push(resolve);
      });
      const release = () => {
        active = Math.max(0, active - 1);
        const next = waiting.shift();
        if (next) { active += 1; next(); }
      };
      const callTool = async (name, toolArgs = {}) => {
        const n = String(name || '');
        if (!known.has(n)) throw new Error(`PTC 不允许或未知工具：${n}`);
        if (callCount >= maxCalls) throw new Error(`超过最大工具调用次数（${maxCalls}）`);
        const risk = classifyToolRisk(n);
        if (risk !== 'L0' && risk !== 'L1') throw new Error(`PTC 禁止嵌套 ${risk} 工具：${n}（请直接调用或由外层 agent 执行）`);
        if (context.readOnly && !isReadOnlyTool(n)) throw new Error(`只读上下文禁止工具：${n}`);
        let gateInfo;
        try { gateInfo = evaluatePolicyGate(n); } catch { gateInfo = { policy: 'ask', gate: 'general' }; }
        if (gateInfo.policy === 'deny') throw new Error(`策略门禁拒绝：${gateInfo.gate}（${n}）`);
        if (gateInfo.policy === 'ask') throw new Error(`PTC 不自动执行需审批门禁 ${gateInfo.gate} 的工具：${n}`);
        if (allowExtra.size && !allowExtra.has(n) && risk === 'L1' && !isReadOnlyTool(n) && !['file_write', 'network', 'browser', 'desktop', 'general'].includes(gateInfo.gate)) {
          throw new Error(`PTC 非白名单 L1 工具：${n}`);
        }
        callCount += 1;
        const started = Date.now();
        await acquire();
        try {
          const out = await executeTool(n, toolArgs || {}, { ...context, readOnly: Boolean(context.readOnly) });
          const rec = { name: n, ok: Boolean(out.ok), resultPreview: preview(out.result, 500), durationMs: Date.now() - started };
          calls.push(rec);
          logs.push(`[${rec.ok ? 'ok' : 'fail'}] ${n} (${rec.durationMs}ms) ${rec.resultPreview.slice(0, 180)}`);
          return out;
        } finally {
          release();
        }
      };
      const sleep = (ms) => new Promise((resolve) => { const t = setTimeout(resolve, Math.max(0, Math.min(300000, Number(ms) || 0))); t.unref?.(); });
      const consoleObj = {
        log: (...xs) => { logs.push('[log] ' + xs.map((x) => preview(x, 300)).join(' ')); },
        error: (...xs) => { logs.push('[error] ' + xs.map((x) => preview(x, 300)).join(' ')); },
        warn: (...xs) => { logs.push('[warn] ' + xs.map((x) => preview(x, 300)).join(' ')); },
      };
      const sandbox = {
        tools: { call: callTool, names: [...known] },
        callTool,
        sleep,
        console: consoleObj,
        JSON, Math, Array, Object, String, Number, Boolean, Date, RegExp, Map, Set, Promise,
        Error, TypeError, RangeError, TextEncoder, TextDecoder,
      };
      const ctx = vm.createContext(sandbox, { codeGeneration: { strings: false, wasm: false } });
      let resultValue;
      let error = '';
      let timedOut = false;
      const timer = new Promise((_, reject) => {
        const t = setTimeout(() => { timedOut = true; reject(Object.assign(new Error(`run_code 执行超时（${timeoutMs}ms）`), { name: 'TimeoutError' })); }, timeoutMs);
        t.unref?.();
      });
      try {
        const script = new vm.Script(`(async () => {\n${code}\n})()`, { filename: 'run_code.js' });
        const promise = script.runInContext(ctx, { timeout: Math.min(timeoutMs, 30000), displayErrors: true });
        resultValue = await Promise.race([Promise.resolve(promise), timer]);
      } catch (err) {
        error = String(err?.message || err);
      }
      const summary = [
        error ? `PTC 执行${timedOut ? '超时' : '失败'}：${error}` : 'PTC 执行完成',
        `工具调用 ${calls.length} 次（上限 ${maxCalls}）；日志 ${logs.length} 条`,
        logs.length ? '日志：\n' + logs.slice(-60).join('\n') : '',
        error ? '' : `返回值：${preview(resultValue, 2000)}`,
      ].filter(Boolean).join('\n');
      return {
        ok: !error,
        result: summary,
        data: { calls, logs, value: preview(resultValue, 4000), callCount, timedOut, error },
      };
    },
  },
];
