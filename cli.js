#!/usr/bin/env node
// aegis 命令行入口：node cli.js <command> [args] [--url http://127.0.0.1:31888] [--token ...]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP_DIR = path.dirname(fileURLToPath(import.meta.url));
const rawArgs = process.argv.slice(2);
function takeOpt(name) {
  const i = rawArgs.indexOf(`--${name}`);
  if (i >= 0 && i + 1 < rawArgs.length) {
    const v = rawArgs[i + 1];
    rawArgs.splice(i, 2);
    return v;
  }
  return '';
}
const urlOpt = takeOpt('url');
const tokenOpt = takeOpt('token');
const dataDir = process.env.WH_DATA_DIR || path.join(APP_DIR, 'data');

function resolveBase() {
  if (urlOpt) return urlOpt.replace(/\/+$/, '');
  if (process.env.WH_URL) return process.env.WH_URL.replace(/\/+$/, '');
  for (const dir of [dataDir, path.join(APP_DIR, 'data')]) {
    try {
      const rt = JSON.parse(fs.readFileSync(path.join(dir, 'runtime.json'), 'utf8'));
      if (rt && rt.url) return String(rt.url).replace(/\/+$/, '');
    } catch {
      /* try next */
    }
  }
  return `http://127.0.0.1:${process.env.PORT || 31888}`;
}

function resolveToken() {
  if (tokenOpt) return tokenOpt;
  if (process.env.WH_TOKEN) return process.env.WH_TOKEN;
  for (const dir of [dataDir, path.join(APP_DIR, 'data')]) {
    try {
      const t = fs.readFileSync(path.join(dir, 'auth-token'), 'utf8').trim();
      if (t) return t;
    } catch {
      /* try next */
    }
  }
  return '';
}

const BASE = resolveBase();
const TOKEN = resolveToken();

async function api(pathname, options = {}) {
  const res = await fetch(`${BASE}${pathname}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(TOKEN ? { 'X-WH-Token': TOKEN } : {}),
      ...(options.headers || {}),
    },
  });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  if (!res.ok) {
    const msg = data && typeof data === 'object' ? data.error || data.message : String(data || '').slice(0, 300);
    throw new Error(`HTTP ${res.status}：${msg || '请求失败'}`);
  }
  return data;
}

function usage() {
  console.log(`aegis CLI
用法：node cli.js <命令> [参数]
  health                      查看服务状态
  chat <消息> [--conversation <id>] [--json]
                              发送消息（自动创建会话；流式输出）
  exec <消息> [--conversation <id>] [--yes] [--json]
                              无交互执行一次并返回 JSON（默认审批自动拒绝；--yes 全部批准）
  search <关键词>             本地检索（历史消息/文件内容/文件名）
  memory list                 列出长期记忆
  memory add <事实>           写入一条长期记忆
  config get                  查看当前配置（Key 已脱敏）
  doctor [--json]             环境自检（Node/canvas/ffmpeg/浏览器/OCR/Office/模型/搜索/存储/MCP）
  contract [--live] [--json]  模型合同测试（默认 recorded 录制回放；--live 调用真实模型）
  diagnose [--json] [--out <file>]  诊断包（环境/信任/调度/MCP/门禁/配置脱敏）
  extensions                   本地扩展静态审计（哈希清单+风险扫描，不执行代码）
  webhook list|add <name> <event> [--secret <s>] [--dedupe <field>]|remove <name>
  memory export [file]         导出长期记忆（含治理元数据）
  memory import <file>         导入长期记忆 JSON
  remote [--enable] [--json]  远程/局域网访问状态；--enable 生成一次性配对码
  connectors list|add <name> <type> [config-json]|test <name>|delete <name>  连接器状态/创建/测试/删除
  heartbeat [on|off] [--min N] [--channel name]  主动助理心跳
  agents list|spawn <prompt> [--name n] [--role explore] [--wait]|wait <id>|send <id> <msg>|interrupt <id>|interactions|respond <id> approve|deny|answer <text>
  team list|create <title> [--assignee a] [--desc d]|update <id> --status s [--result r]
  projects list|create <name> [--instructions x]|use <conversationId> <projectId>
  tokens list|create <name> [--role viewer|editor|admin] [--limit N] [--project <id>]|revoke <id>
  sites list|publish <source> [--name n]|delete <name>
  shares list|create --conversation <id>|--text <t>|--file <path> [--title x]|delete <token>
  external list|run <name> <prompt>
  eval <suite.json> [--yes] [--json]  Agent 评测套件
  usage [--days N] [--json]     token 用量/成本/预算汇总
  tasks [list] [--kind agent_turn] [--status running] [--json]  统一 durable 任务列表
  usage set --daily N --monthly N [--currency CNY]  设置 token 预算
  stop                        触发电脑操控急停
  sched list                  列出调度计划
  sched create <JSON>         用 JSON 创建计划（也可 --json-file 读文件）
  sched run <id>              立即运行一次计划
  sched runs [id]             查看运行历史
  sched pause|resume <id>     暂停/恢复计划
  sched delete <id>           删除计划
  sched status                调度器状态
  sched emit <event> [JSON]   触发调度事件
  sched deadletters           查看死信队列
  sched retry-dead <id>       重试死信
  help                        显示帮助
通用选项：--url <地址>（默认读取 data/runtime.json）  --token <本机令牌>（默认读取 data/auth-token）`);
}

async function cmdHealth() {
  const data = await api('/api/health');
  console.log(JSON.stringify(data, null, 2));
}

async function cmdSearch(args) {
  const q = args.join(' ').trim();
  if (!q) throw new Error('用法：cli.js search <关键词>');
  const data = await api(`/api/search?q=${encodeURIComponent(q)}&limit=10`);
  if (data.messages?.length) {
    console.log(`【历史消息】${data.messages.length} 条`);
    for (const m of data.messages) console.log(`- [${m.role}] ${String(m.snippet || '').replace(/\s+/g, ' ').slice(0, 200)}`);
  }
  if (data.contents?.length) {
    console.log(`【文件内容】${data.contents.length} 条`);
    for (const c of data.contents) console.log(`- ${c.path}：${String(c.snippet || '').slice(0, 220)}`);
  }
  if (data.files?.length) {
    console.log(`【文件】${data.files.length} 个`);
    for (const f of data.files) console.log(`- ${f.path}（${f.size} B）`);
  }
  if (!data.messages?.length && !data.contents?.length && !data.files?.length) console.log(`没有找到与"${q}"相关的内容`);
}

async function cmdChat(args, { json = false } = {}) {
  const convIdx = args.indexOf('--conversation');
  let conversationId = '';
  if (convIdx >= 0) {
    conversationId = args[convIdx + 1] || '';
    args.splice(convIdx, 2);
  }
  const message = args.join(' ').trim();
  if (!message) throw new Error('用法：cli.js chat <消息> [--conversation <id>]');
  if (!conversationId) {
    const created = await api('/api/conversations', { method: 'POST', body: JSON.stringify({ title: message.slice(0, 30) }) });
    conversationId = created.conversation.id;
  }
  const res = await fetch(`${BASE}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(TOKEN ? { 'X-WH-Token': TOKEN } : {}) },
    body: JSON.stringify({ conversationId, message }),
  });
  if (res.status === 202) {
    const d = await res.json();
    console.log(`已排队（第 ${d.position || 1} 位）`);
    return;
  }
  if (!res.ok) {
    const t = await res.text();
    throw new Error(`对话失败（HTTP ${res.status}）：${t.slice(0, 300)}`);
  }
  if (json) {
    const text = await res.text();
    const events = [];
    for (const block of text.split('\n\n')) {
      const ev = block.match(/^event: (.+)$/m)?.[1];
      const dataLine = block.match(/^data: (.+)$/m)?.[1];
      if (!ev || !dataLine) continue;
      try {
        events.push({ event: ev, data: JSON.parse(dataLine) });
      } catch {
        /* ignore */
      }
    }
    console.log(JSON.stringify({ conversationId, events }, null, 2));
    return;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let hadError = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!line.startsWith('data:')) continue;
      let data;
      try {
        data = JSON.parse(line.slice(5).trim());
      } catch {
        continue;
      }
      if (line.includes('"text"') && typeof data.text === 'string') process.stdout.write(data.text);
      if (data.name && data.id && !data.result) process.stdout.write(`\n[工具] ${data.name}\n`);
    }
  }
  process.stdout.write('\n');
  if (hadError) process.exitCode = 1;
}

async function main() {
  const cmd = rawArgs.shift() || 'help';
  const rest = rawArgs;
  switch (cmd) {
    case 'help':
    case '--help':
    case '-h':
      usage();
      break;
    case 'health':
      await cmdHealth();
      break;
    case 'search':
      await cmdSearch(rest);
      break;
    case 'chat':
      await cmdChat(rest, { json: rest.includes('--json') });
      break;
    case 'exec': {
      const args2 = [...rest];
      const convIdx = args2.indexOf('--conversation');
      let conversationId = '';
      if (convIdx >= 0) { conversationId = args2[convIdx + 1] || ''; args2.splice(convIdx, 2); }
      const yes = args2.includes('--yes');
      const titleIdx = args2.indexOf('--title');
      let title = '';
      if (titleIdx >= 0) { title = args2[titleIdx + 1] || ''; args2.splice(titleIdx, 2); }
      const msg = args2.filter((x) => x !== '--yes' && x !== '--json').join(' ').trim();
      if (!msg) throw new Error('用法：cli.js exec <消息> [--conversation <id>] [--yes] [--json]');
      const result = await api('/api/exec', { method: 'POST', body: JSON.stringify({ message: msg, conversationId: conversationId || undefined, title: title || undefined, approvalPolicy: yes ? 'allow' : 'deny' }) });
      if (args2.includes('--json')) console.log(JSON.stringify(result, null, 2));
      else console.log(result.text || JSON.stringify(result));
      if (result.ok === false) process.exitCode = 1;
      break;
    }
    case 'memory': {
      const sub = rest.shift();
      if (sub === 'list') {
        const data = await api('/api/memory/global');
        if (!data.facts?.length) console.log('（长期记忆为空）');
        for (const f of data.facts || []) console.log(`- ${f.fact}${f.id ? `  [${f.id}]` : ''}`);
      } else if (sub === 'add') {
        const fact = rest.join(' ').trim();
        if (!fact) throw new Error('用法：cli.js memory add <事实>');
        await api('/api/memory/global', { method: 'POST', body: JSON.stringify({ fact }) });
        console.log('已写入长期记忆');
      } else if (sub === 'export') {
        const bundle = await api('/api/memory/export');
        const file = rest[0];
        if (file) { fs.writeFileSync(file, JSON.stringify(bundle, null, 2), 'utf8'); console.log(`已导出 ${bundle.facts?.length || 0} 条记忆到 ${file}`); }
        else console.log(JSON.stringify(bundle, null, 2));
      } else if (sub === 'import') {
        const file = rest[0];
        if (!file) throw new Error('用法：cli.js memory import <file>');
        const bundle = JSON.parse(fs.readFileSync(file, 'utf8'));
        const r2 = await api('/api/memory/import', { method: 'POST', body: JSON.stringify(bundle) });
        console.log(`已导入：新增 ${r2.added} 条，当前共 ${r2.total} 条`);
      } else {
        throw new Error('用法：cli.js memory list|add <事实>|export [file]|import <file>');
      }
      break;
    }
    case 'config': {
      const sub = rest.shift();
      if (sub !== 'get') throw new Error('用法：cli.js config get');
      console.log(JSON.stringify(await api('/api/config'), null, 2));
      break;
    }
    case 'sched':
    case 'schedules': {
      const sub = rest.shift();
      if (sub === 'list') {
        const data = await api('/api/schedules');
        if (!data.schedules?.length) console.log('（没有调度计划）');
        for (const x of data.schedules || []) {
          const next = x.nextAt ? new Date(x.nextAt).toLocaleString() : '-';
          console.log(`- ${x.id}「${x.title}」${x.enabled ? '' : ' [暂停]'} ${JSON.stringify(x.trigger)} 下次=${next} 最近=${x.lastStatus || '-'}`);
        }
      } else if (sub === 'create') {
        let body;
        if (rest[0] === '--json-file') {
          body = JSON.parse(fs.readFileSync(rest[1], 'utf8'));
        } else {
          const raw = rest.join(' ').trim();
          if (!raw) throw new Error('用法：cli.js sched create <JSON> 或 --json-file <文件>');
          body = JSON.parse(raw);
        }
        const r = await api('/api/schedules', { method: 'POST', body: JSON.stringify(body) });
        console.log('已创建：' + r.id + '，下次触发 ' + (r.nextAt ? new Date(r.nextAt).toLocaleString() : '无'));
      } else if (sub === 'run') {
        const id = rest[0];
        if (!id) throw new Error('用法：cli.js sched run <id>');
        const r = await api(`/api/schedules/${encodeURIComponent(id)}/run`, { method: 'POST', body: '{}' });
        console.log('已触发：runId=' + r.runId);
      } else if (sub === 'runs') {
        const id = rest[0];
        const data = await api(id ? `/api/schedules/${encodeURIComponent(id)}/runs?limit=20` : '/api/scheduler/runs?limit=20');
        for (const r of data.runs || []) console.log(`- ${r.id} [${r.status}] ${r.title} ${r.durationMs}ms${r.error ? ' 错误：' + String(r.error).slice(0, 120) : ''}${r.output ? ' 输出：' + String(r.output).slice(0, 160) : ''}`);
        if (!data.runs?.length) console.log('（没有运行记录）');
      } else if (sub === 'pause' || sub === 'resume') {
        const id = rest[0];
        if (!id) throw new Error(`用法：cli.js sched ${sub} <id>`);
        await api(`/api/schedules/${encodeURIComponent(id)}/${sub}`, { method: 'POST', body: '{}' });
        console.log(sub === 'pause' ? '已暂停' : '已恢复');
      } else if (sub === 'delete') {
        const id = rest[0];
        if (!id) throw new Error('用法：cli.js sched delete <id>');
        await api(`/api/schedules/${encodeURIComponent(id)}`, { method: 'DELETE' });
        console.log('已删除');
      } else if (sub === 'deadletters') {
        const data = await api('/api/scheduler/dead-letters');
        if (!data.deadLetters?.length) console.log('（没有死信）');
        for (const d of data.deadLetters || []) console.log(`- ${d.id} [${d.status}] ${d.title || d.scheduleId}：${String(d.error || '').slice(0, 160)}${d.retriedRunId ? `（已重试→${d.retriedRunId}）` : ''}`);
      } else if (sub === 'retry-dead') {
        const id = rest[0];
        if (!id) throw new Error('用法：cli.js sched retry-dead <id>');
        const r = await api(`/api/scheduler/dead-letters/${encodeURIComponent(id)}/retry`, { method: 'POST', body: '{}' });
        console.log('已重试死信，runId=' + r.runId);
      } else if (sub === 'status') {
        console.log(JSON.stringify(await api('/api/scheduler/status'), null, 2));
      } else if (sub === 'emit') {
        const event = rest[0];
        if (!event) throw new Error('用法：cli.js sched emit <event> [JSON payload]');
        const payload = rest[1] ? JSON.parse(rest.slice(1).join(' ')) : {};
        const r = await api('/api/scheduler/emit', { method: 'POST', body: JSON.stringify({ event, payload }) });
        console.log(`事件 ${event}：触发 ${r.triggered?.length || 0} 个计划，监听器 ${r.listeners || 0} 个`);
      } else {
        throw new Error('用法：cli.js sched list|create|run|runs|pause|resume|delete|status|emit');
      }
      break;
    }
    case 'remote': {
      let st = await api('/api/remote/status');
      if (rest.includes('--enable')) {
        st = await api('/api/remote/enable', { method: 'POST', body: JSON.stringify({ host: '0.0.0.0' }) });
        console.log('已保存远程访问配置：' + (st.note || '需重启服务后生效'));
      }
      const pairing = await api('/api/remote/pairing', { method: 'POST', body: JSON.stringify({}) });
      if (rest.includes('--json')) console.log(JSON.stringify({ status: st, pairing }, null, 2));
      else {
        console.log(`远程访问：${st.remoteAccess ? '已开启' : '未开启'}；监听 ${st.host || st.envHost || '127.0.0.1'}；局域网地址：${(st.lan || []).map((x) => x.address).join(', ') || '无'}`);
        console.log(`一次性配对码（${new Date(pairing.expiresAt).toLocaleTimeString()} 前有效）：${pairing.code}`);
        for (const u of pairing.urls || []) console.log('  打开：' + u);
        if (!st.remoteAccess || !(st.host === '0.0.0.0' || st.envHost === '0.0.0.0')) console.log('注意：当前仍只监听本机；请以 HOST=0.0.0.0 重启服务（或先 --enable，再重启）。');
      }
      break;
    }
    case 'connectors': {
      const sub = rest.shift();
      if (sub === 'list') {
        const d = await api('/api/connectors');
        if (!d.connectors?.length) console.log('（没有连接器；类型：' + (d.types || []).join('/') + '）');
        for (const c of d.connectors || []) console.log(`- ${c.name}（${c.type}${c.enabled ? '' : '，停用'}）：${JSON.stringify(c.config)}`);
      } else if (sub === 'add') {
        const name = rest.shift(); const type = rest.shift(); const cfgRaw = rest.join(' ').trim();
        if (!name || !type) throw new Error('用法：cli.js connectors add <name> <type> [config-json]');
        let config = {};
        if (cfgRaw) { try { config = JSON.parse(cfgRaw); } catch { throw new Error('config 必须是合法 JSON，例如 {"url":"https://example.com/hook"}'); } }
        const r = await api('/api/connectors', { method: 'POST', body: JSON.stringify({ name, type, config }) });
        console.log('已保存连接器：' + r.connector.name + '（' + r.connector.type + '）'); 
      } else if (sub === 'test') {
        const name = rest[0]; if (!name) throw new Error('用法：cli.js connectors test <name>');
        const r = await api(`/api/connectors/${encodeURIComponent(name)}/test`, { method: 'POST', body: JSON.stringify({ text: 'aegis CLI 测试消息' }) });
        console.log(JSON.stringify(r.result, null, 2));
      } else if (sub === 'delete') {
        const name = rest[0]; if (!name) throw new Error('用法：cli.js connectors delete <name>');
        await api(`/api/connectors/${encodeURIComponent(name)}`, { method: 'DELETE' });
        console.log('已删除连接器：' + name);
      } else throw new Error('用法：cli.js connectors list|add|test|delete');
      break;
    }
    case 'heartbeat': {
      const sub = rest.shift();
      if (sub === 'on' || sub === 'off') {
        const mi = rest.indexOf('--min'); const ci = rest.indexOf('--channel');
        const body = { enabled: sub === 'on' };
        if (mi >= 0) body.everyMin = Number(rest[mi + 1]) || 30;
        if (ci >= 0) body.channel = rest[ci + 1] || '';
        const r = await api('/api/heartbeat', { method: 'POST', body: JSON.stringify(body) });
        console.log(JSON.stringify(r.applied || r, null, 2));
      } else {
        const r = await api('/api/heartbeat');
        console.log(`Heartbeat：${r.enabled ? '开启' : '关闭'}${r.enabled ? `（每 ${r.config?.everyMin || '?'} 分钟）` : ''}，scheduleId=${r.scheduleId || '-'}`);
      }
      break;
    }
    case 'agents': {
      const sub = rest.shift();
      const getFlag = (flag) => { const i = rest.indexOf(flag); if (i < 0) return ''; const v = rest[i + 1] || ''; rest.splice(i, 2); return v; };
      if (sub === 'list') {
        const d = await api('/api/agents?all=1');
        console.log(d.agents?.length ? d.agents.map((a) => `- ${a.name}（${a.id}）[${a.role}] ${a.status}：${String(a.lastResult || a.lastError || '').replace(/\s+/g, ' ').slice(0, 120)}`).join('\n') : '（没有子代理）');
      } else if (sub === 'spawn') {
        const name = getFlag('--name'); const role = getFlag('--role') || 'general'; const wait = rest.includes('--wait'); const prompt = rest.filter((x) => x !== '--wait').join(' ').trim();
        if (!prompt) throw new Error('用法：cli.js agents spawn <prompt> [--name n] [--role r] [--wait]');
        const r = await api('/api/agents', { method: 'POST', body: JSON.stringify({ prompt, name: name || undefined, role, wait }) });
        console.log(JSON.stringify(r.agent, null, 2));
      } else if (sub === 'wait') {
        const id = rest[0]; if (!id) throw new Error('用法：cli.js agents wait <id>');
        const r = await api(`/api/agents/${encodeURIComponent(id)}/wait`, { method: 'POST', body: JSON.stringify({ timeoutMs: 120000 }) });
        console.log(JSON.stringify(r.agent, null, 2));
      } else if (sub === 'send') {
        const id = rest.shift(); const msg = rest.join(' ').trim(); if (!id || !msg) throw new Error('用法：cli.js agents send <id> <message>');
        const r = await api(`/api/agents/${encodeURIComponent(id)}/message`, { method: 'POST', body: JSON.stringify({ message: msg }) });
        console.log(r.queued ? '已排队' : '已发送');
      } else if (sub === 'interrupt') {
        const id = rest[0]; if (!id) throw new Error('用法：cli.js agents interrupt <id>');
        await api(`/api/agents/${encodeURIComponent(id)}/interrupt`, { method: 'POST', body: JSON.stringify({}) });
        console.log('已中断');
      } else if (sub === 'interactions') {
        const r = await api('/api/agent-interactions');
        console.log(r.interactions?.length ? r.interactions.map((x) => `- ${x.id} [${x.kind}] ${x.agentName} ${x.kind === 'approval' ? `${x.tool}(${x.risk}) ${x.argsPreview}` : x.question}`).join('\n') : '（没有待处理交互）');
      } else if (sub === 'respond') {
        const id = rest.shift(); const decision = rest.shift(); const answer = rest.join(' ');
        if (!id || !decision) throw new Error('用法：cli.js agents respond <id> approve|deny|answer <text>');
        const r = await api(`/api/agent-interactions/${encodeURIComponent(id)}/respond`, { method: 'POST', body: JSON.stringify(decision === 'answer' ? { answer } : { decision }) });
        console.log('已处理：' + JSON.stringify(r));
      } else throw new Error('用法：cli.js agents list|spawn|wait|send|interrupt|interactions|respond');
      break;
    }
    case 'team': {
      const sub = rest.shift();
      const getFlag = (flag) => { const i = rest.indexOf(flag); if (i < 0) return ''; const v = rest[i + 1] || ''; rest.splice(i, 2); return v; };
      if (sub === 'list') {
        const d = await api('/api/team/tasks?limit=50');
        console.log(d.tasks?.length ? d.tasks.map((t) => `- ${t.id} [${t.status}${t.assignee ? ' @' + t.assignee : ''}] ${t.title}${t.result ? '：' + String(t.result).replace(/\s+/g, ' ').slice(0, 100) : ''}`).join('\n') : '（团队任务板为空）');
      } else if (sub === 'create') {
        const assignee = getFlag('--assignee'); const desc = getFlag('--desc');
        const title = rest.join(' ').trim(); if (!title) throw new Error('用法：cli.js team create <title> [--assignee a] [--desc d]');
        const r = await api('/api/team/tasks', { method: 'POST', body: JSON.stringify({ title, description: desc || undefined, assignee: assignee || undefined }) });
        console.log('已创建：' + r.task.id);
      } else if (sub === 'update') {
        const id = rest.shift(); const status = getFlag('--status') || undefined; const assignee = getFlag('--assignee'); const result = getFlag('--result');
        if (!id) throw new Error('用法：cli.js team update <id> --status s [--result r]');
        const body = {}; if (status) body.status = status; if (assignee) body.assignee = assignee; if (result) body.result = result;
        const r = await api(`/api/team/tasks/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) });
        console.log(`已更新 ${r.task.id} [${r.task.status}]`);
      } else throw new Error('用法：cli.js team list|create|update');
      break;
    }
    case 'projects': {
      const sub = rest.shift();
      const getFlag = (flag) => { const i = rest.indexOf(flag); if (i < 0) return ''; const v = rest[i + 1] || ''; rest.splice(i, 2); return v; };
      if (sub === 'list') {
        const d = await api('/api/projects');
        console.log(d.projects?.length ? d.projects.map((p) => `- ${p.name}（${p.id}）${p.description ? '：' + p.description : ''}`).join('\n') : '（没有项目）');
      } else if (sub === 'create') {
        const instructions = getFlag('--instructions'); const name = rest.join(' ').trim(); if (!name) throw new Error('用法：cli.js projects create <name> [--instructions x]');
        const r = await api('/api/projects', { method: 'POST', body: JSON.stringify({ name, instructions: instructions || '' }) });
        console.log('已创建项目：' + r.project.id);
      } else if (sub === 'use') {
        const cid = rest[0]; const pid = rest[1]; if (!cid || !pid) throw new Error('用法：cli.js projects use <conversationId> <projectId>');
        const r = await api(`/api/conversations/${encodeURIComponent(cid)}/project`, { method: 'POST', body: JSON.stringify({ projectId: pid }) });
        console.log('已绑定：' + (r.projectName || r.projectId));
      } else throw new Error('用法：cli.js projects list|create|use');
      break;
    }
    case 'tokens': {
      const sub = rest.shift();
      const getFlag = (flag) => { const i = rest.indexOf(flag); if (i < 0) return ''; const v = rest[i + 1] || ''; rest.splice(i, 2); return v; };
      if (sub === 'list') {
        const d = await api('/api/access-tokens');
        console.log(d.tokens?.length ? d.tokens.map((t) => `- ${t.id} ${t.name} [${t.role}] ${t.prefix}${t.revokedAt ? '（已吊销）' : ''}${t.requestLimitPerDay ? ` 每日上限 ${t.requestLimitPerDay}` : ''}`).join('\n') : '（没有访问令牌）');
      } else if (sub === 'create') {
        const role = getFlag('--role') || 'editor'; const limit = getFlag('--limit'); const project = getFlag('--project'); const name = rest.join(' ').trim() || 'cli-token';
        const r = await api('/api/access-tokens', { method: 'POST', body: JSON.stringify({ name, role, requestLimitPerDay: Number(limit) || 0, projectIds: project ? [project] : [] }) });
        console.log(`已创建访问令牌（仅显示一次）：${r.token}\n角色：${r.role}，id：${r.id}${r.projectIds?.length ? '，项目：' + r.projectIds.join(',') : ''}`);
      } else if (sub === 'revoke') {
        const id = rest[0]; if (!id) throw new Error('用法：cli.js tokens revoke <id>');
        await api(`/api/access-tokens/${encodeURIComponent(id)}`, { method: 'DELETE' });
        console.log('已吊销');
      } else throw new Error('用法：cli.js tokens list|create|revoke');
      break;
    }
    case 'sites': {
      const sub = rest.shift();
      const getFlag = (flag) => { const i = rest.indexOf(flag); if (i < 0) return ''; const v = rest[i + 1] || ''; rest.splice(i, 2); return v; };
      if (sub === 'list') {
        const d = await api('/api/sites');
        console.log(d.sites?.length ? d.sites.map((x) => `- ${x.name}：${x.url}`).join('\n') : '（没有站点）');
      } else if (sub === 'publish') {
        const name = getFlag('--name'); const source = rest[0]; if (!source) throw new Error('用法：cli.js sites publish <workspace/...> [--name n]');
        const r = await api('/api/sites', { method: 'POST', body: JSON.stringify({ source, name: name || undefined }) });
        console.log('已发布：' + r.fullUrl);
      } else if (sub === 'delete') {
        const name = rest[0]; if (!name) throw new Error('用法：cli.js sites delete <name>');
        await api(`/api/sites/${encodeURIComponent(name)}`, { method: 'DELETE' });
        console.log('已删除');
      } else throw new Error('用法：cli.js sites list|publish|delete');
      break;
    }
    case 'shares': {
      const sub = rest.shift();
      const getFlag = (flag) => { const i = rest.indexOf(flag); if (i < 0) return ''; const v = rest[i + 1] || ''; rest.splice(i, 2); return v; };
      if (sub === 'list') {
        const d = await api('/api/shares');
        console.log(d.shares?.length ? d.shares.map((x) => `- ${x.token} [${x.kind}] ${x.title || x.path || x.conversationId} ${x.url}`).join('\n') : '（没有分享）');
      } else if (sub === 'create') {
        const conv = getFlag('--conversation'); const text = getFlag('--text'); const file = getFlag('--file'); const title = getFlag('--title'); const ttl = getFlag('--ttlMin');
        const kind = conv ? 'conversation' : file ? 'file' : 'text';
        const body = { kind, conversationId: conv || undefined, path: file || undefined, text: text || '', title: title || '', ttlMs: Number(ttl) > 0 ? Number(ttl) * 60000 : 0 };
        const r = await api('/api/shares', { method: 'POST', body: JSON.stringify(body) });
        console.log('分享链接：' + r.fullUrl);
      } else if (sub === 'delete') {
        const token = rest[0]; if (!token) throw new Error('用法：cli.js shares delete <token>');
        await api(`/api/shares/${encodeURIComponent(token)}`, { method: 'DELETE' });
        console.log('已删除');
      } else throw new Error('用法：cli.js shares list|create --conversation <id>|--text <t>|--file <path>|delete <token>');
      break;
    }
    case 'external': {
      const sub = rest.shift();
      if (sub === 'list') {
        const d = await api('/api/external-agents');
        console.log(d.agents?.length ? d.agents.map((a) => `- ${a.name}（${a.title}）${a.available ? '可用' : '未安装'}：${a.note}`).join('\n') : '（无）');
      } else if (sub === 'run') {
        const name = rest.shift(); const prompt = rest.join(' ').trim(); if (!name || !prompt) throw new Error('用法：cli.js external run <name> <prompt>');
        console.log('请通过对话/工具调用 external_agent_run，或在设置中开启自动批准后使用 API（CLI 直接运行可能触发审批）。');
      } else throw new Error('用法：cli.js external list|run');
      break;
    }
    case 'eval': {
      const yes = rest.includes('--yes'); const asJson = rest.includes('--json');
      const suitePath = rest.find((x) => x !== '--yes' && x !== '--json');
      if (!suitePath) throw new Error('用法：cli.js eval <suite.json> [--yes] [--json]');
      const raw = fs.readFileSync(suitePath, 'utf8');
      const suite = JSON.parse(raw);
      const r = await api('/api/eval/run', { method: 'POST', body: JSON.stringify({ suite, autoApprove: yes, timeoutMs: 180000 }) });
      if (asJson) console.log(JSON.stringify(r, null, 2));
      else {
        console.log(`评测 ${r.suite}：${r.passed}/${r.total} 通过（${r.passRate}%），失败 ${r.failed}，待人工 ${r.needsReview}`);
        for (const x of r.results || []) console.log(`- ${x.id} [${x.status}] ${x.error || ''}`);
        if (r.reportRelPath) console.log('报告：workspace/' + r.reportRelPath);
      }
      if (r.failed > 0) process.exitCode = 1;
      break;
    }
    case 'tasks': {
      const rest2 = rest[0] === 'list' ? rest.slice(1) : rest;
      const get = (flag) => { const i = rest2.indexOf(flag); return i >= 0 ? rest2[i + 1] : ''; };
      if (get('--kind') || get('--status')) {
        const q = new URLSearchParams(); if (get('--kind')) q.set('kind', get('--kind')); if (get('--status')) q.set('status', get('--status'));
        const r = await api('/api/durable/tasks?' + q.toString());
        if (rest2.includes('--json')) console.log(JSON.stringify(r, null, 2));
        else console.log(r.tasks?.length ? r.tasks.map((t) => `- ${t.id} [${t.kind}/${t.status}] ${t.conversationId || t.scheduleId || ''} ${t.error || ''}`).join('\n') : '（没有任务）');
      } else if (rest2.includes('--json')) console.log(JSON.stringify(await api('/api/durable/tasks'), null, 2));
      else {
        const [s, t] = await Promise.all([api('/api/durable/summary'), api('/api/durable/tasks?limit=20')]);
        console.log(`durable 任务：共 ${s.total}（终态 ${s.terminal}）` + Object.entries(s.byStatus || {}).map(([k, v]) => ` ${k}=${v}`).join(''));
        for (const x of t.tasks || []) console.log(`- ${x.id} [${x.kind}/${x.status}] ${x.conversationId || x.scheduleId || ''} ${x.error || ''}`);
      }
      break;
    }
    case 'usage': {
      if (rest[0] === 'set') {
        const get = (flag) => { const i = rest.indexOf(flag); return i >= 0 ? rest[i + 1] : undefined; };
        const body = {};
        if (get('--daily') !== undefined) body.dailyTokenBudget = Number(get('--daily')) || 0;
        if (get('--monthly') !== undefined) body.monthlyTokenBudget = Number(get('--monthly')) || 0;
        if (get('--currency') !== undefined) body.currency = get('--currency');
        const r = await api('/api/usage/config', { method: 'POST', body: JSON.stringify(body) });
        console.log('用量配置已更新：' + JSON.stringify(r.usage));
        break;
      }
      const di = rest.indexOf('--days'); const days = di >= 0 ? rest[di + 1] : 30; const asJson = rest.includes('--json');
      const r = await api(`/api/usage/summary?days=${encodeURIComponent(days || 30)}`);
      if (asJson) console.log(JSON.stringify(r, null, 2));
      else {
        console.log(`用量（近 ${r.days} 天）：${r.totals.conversations} 个会话，${r.totals.turns} 轮，${r.totals.modelCalls} 次模型调用，${r.totals.totalTokens} tokens（prompt ${r.totals.promptTokens} / completion ${r.totals.completionTokens} / cached ${r.totals.cachedTokens}）`);
        console.log(`今日 ${r.today.tokens} tokens${r.today.budget ? ` / 预算 ${r.today.budget}（${r.today.percent}%）` : ''}；本月 ${r.month.tokens} tokens${r.month.budget ? ` / 预算 ${r.month.budget}（${r.month.percent}%）` : ''}`);
        if (r.totals.cost > 0) console.log(`估算成本：${r.totals.cost.toFixed(4)} ${r.currency}（未定价 token：${r.totals.costUnpricedTokens}）`);
        for (const w of r.warnings || []) console.log('⚠ ' + w.message);
        for (const c of (r.topConversations || []).slice(0, 8)) console.log(`- ${c.totalTokens} tokens｜${c.title}（${c.id}）`);
      }
      break;
    }
    case 'diagnose': {
      const diag = await api('/api/diagnostics');
      if (rest.includes('--json')) {
        console.log(JSON.stringify(diag.diagnostics || diag, null, 2));
      } else {
        const d = diag.diagnostics || diag;
        console.log(`aegis 诊断包 v${d.appVersion || '?'} · ${d.platform?.os}/${d.platform?.arch} · Node ${d.platform?.node}`);
        console.log(`环境自检：可用 ${d.envAudit?.counts?.available ?? '?'}，降级 ${d.envAudit?.counts?.degraded ?? '?'}，缺失 ${d.envAudit?.counts?.missing ?? '?'}`);
        for (const c of d.envAudit?.checks || []) if (c.status !== 'available') console.log(`- [${c.status}] ${c.id}: ${c.detail}`);
        console.log(`工作区信任：${d.trust?.trusted ? '已信任' : '受限模式（' + (d.trust?.reason || '') + '）'}`);
        console.log(`调度器：计划 ${d.scheduler?.schedules ?? '?'}，启用 ${d.scheduler?.enabled ?? '?'}，死信 ${d.scheduler?.deadLetters ?? '?'}`);
        console.log(`门禁：${JSON.stringify(d.permissions?.gates || {})}`);
      }
      const outIdx = rest.indexOf('--out');
      if (outIdx >= 0 && rest[outIdx + 1]) {
        fs.writeFileSync(rest[outIdx + 1], JSON.stringify(diag.diagnostics || diag, null, 2), 'utf8');
        console.log('已写入：' + rest[outIdx + 1]);
      }
      break;
    }
    case 'extensions': {
      const r = await api('/api/extensions/audit', { method: 'GET' });
      console.log(r.result || JSON.stringify(r, null, 2));
      break;
    }
    case 'webhook': {
      const sub = rest.shift();
      if (sub === 'list') {
        const data = await api('/api/webhooks');
        if (!data.webhooks?.length) console.log('（没有 webhook）');
        for (const h of data.webhooks || []) console.log(`- ${h.name} → 事件 ${h.event}${h.enabled ? '' : ' [停用]'} secret=${h.secretMasked}${h.dedupeField ? ` dedupe=${h.dedupeField}` : ''}`);
      } else if (sub === 'add') {
        const name = rest.shift();
        const event = rest.shift();
        if (!name || !event) throw new Error('用法：cli.js webhook add <name> <event> [--secret <s>] [--dedupe <field>]');
        const getFlag = (flag) => { const i = rest.indexOf(flag); return i >= 0 ? rest[i + 1] : undefined; };
        const r = await api('/api/webhooks', { method: 'POST', body: JSON.stringify({ name, event, secret: getFlag('--secret'), dedupeField: getFlag('--dedupe') || '' }) });
        console.log(`已保存 webhook ${r.webhook.name} → ${r.webhook.event}`);
        console.log(`secret（仅本次显示，请保存）：${r.webhook.secret}`);
      } else if (sub === 'remove') {
        const name = rest[0];
        if (!name) throw new Error('用法：cli.js webhook remove <name>');
        await api(`/api/webhooks/${encodeURIComponent(name)}`, { method: 'DELETE' });
        console.log('已删除 webhook');
      } else throw new Error('用法：cli.js webhook list|add|remove');
      break;
    }
    case 'contract': {
      const live = rest.includes('--live');
      const result = await api('/api/model/contract', { method: 'POST', body: JSON.stringify({ live }) });
      if (rest.includes('--json')) console.log(JSON.stringify(result, null, 2));
      else console.log(result.summary || JSON.stringify(result, null, 2));
      if (result.result?.failed) process.exitCode = 1;
      break;
    }
    case 'doctor': {
      const audit = await api('/api/environment/selfcheck');
      if (rest.includes('--json')) {
        console.log(JSON.stringify(audit, null, 2));
      } else {
        const icon = { available: '✓', degraded: '!', missing: '✗' };
        console.log(`环境自检 v${audit.version || '?'} · ${audit.platform.os}/${audit.platform.arch} · Node ${audit.platform.node}`);
        console.log(`可用 ${audit.counts.available} · 降级 ${audit.counts.degraded} · 缺失 ${audit.counts.missing}`);
        for (const c of audit.checks || []) console.log(`${icon[c.status] || '?'} [${c.status}] ${c.label}: ${c.detail}${c.action ? ' → ' + c.action : ''}`);
      }
      break;
    }
    case 'stop': {
      const data = await api('/api/computer/stop', { method: 'POST', body: JSON.stringify({ stop: true }) });
      console.log('已触发急停：', JSON.stringify(data));
      break;
    }
    default:
      usage();
      process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('错误：' + (err?.message || err));
  process.exitCode = 1;
});
