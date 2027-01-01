// MCP 客户端：连接本地 stdio 或 HTTP 的 Model Context Protocol 服务器，把外部工具动态注册进智能体
// 配置位于 <WH workspace>/config/mcp.json，兼容 Claude Code / Codex 的 { "mcpServers": {...} } 格式
import fsp from 'node:fs/promises';
import fs from 'node:fs';
import path from 'node:path';
import { getWorkspaceRoot } from './workspace.js';
import { setDynamicTools } from '../tools/index.js';
import { getTrustStatus } from './trust.js';
import { setMcpToolMeta, clearMcpToolMeta, getMcpToolMeta } from './mcp-state.js';

/** serverName -> { client, transport, tools:[{name,description,inputSchema}], error } */
const sessions = new Map();
let lastRefresh = { at: 0, servers: [] };

export function mcpConfigPath() {
  return path.join(getWorkspaceRoot(), 'config', 'mcp.json');
}

function safeIdent(v) {
  return String(v || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48) || 'x';
}

export function mcpToolName(serverName, toolName) {
  return `mcp__${safeIdent(serverName)}__${String(toolName || '').replace(/[^a-zA-Z0-9_]/g, '_')}`.slice(0, 64);
}

/** 读取 mcp 配置（返回 {serverName: config}） */
export async function readMcpServers() {
  try {
    const raw = JSON.parse(await fsp.readFile(mcpConfigPath(), 'utf8'));
    const servers = raw && typeof raw === 'object' ? (raw.mcpServers || raw.servers || raw) : {};
    if (!servers || typeof servers !== 'object' || Array.isArray(servers)) return {};
    const out = {};
    for (const [name, cfg] of Object.entries(servers)) {
      if (!cfg || typeof cfg !== 'object') continue;
      if (typeof cfg.command !== 'string' && typeof cfg.url !== 'string') continue;
      out[name] = cfg;
    }
    return out;
  } catch {
    return {};
  }
}

export async function writeMcpServers(servers) {
  const file = mcpConfigPath();
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const clean = {};
  for (const [name, cfg] of Object.entries(servers || {})) {
    if (!cfg || typeof cfg !== 'object') continue;
    if (typeof cfg.command !== 'string' && typeof cfg.url !== 'string') continue;
    clean[name] = cfg;
  }
  await fsp.writeFile(file, JSON.stringify({ mcpServers: clean }, null, 2), 'utf8');
  return clean;
}

function withTimeout(promise, ms, label = '连接超时') {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label}（${Math.round(ms / 1000)} 秒）`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function pullAllTools(client, name) {
  const tools = [];
  let cursor;
  let pages = 0;
  do {
    const listed = await withTimeout(client.listTools(cursor ? { cursor } : undefined), 15000, `MCP server "${name}" 工具列表超时`);
    if (Array.isArray(listed?.tools)) tools.push(...listed.tools);
    cursor = listed?.nextCursor || null;
    pages += 1;
  } while (cursor && pages < 50);
  return { tools, pages };
}

async function refreshSessionTools(name, cfg, client) {
  const { tools, pages } = await pullAllTools(client, name);
  const denied = new Set(Array.isArray(cfg.denyTools) ? cfg.denyTools.map(String) : []);
  const blockedTools = tools.filter((t) => !t?.name || denied.has(t.name)).map((t) => t?.name || '(invalid)');
  const allowed = tools.filter((t) => t && t.name && !denied.has(t.name));
  const session = sessions.get(name);
  if (!session) return;
  session.tools = allowed;
  session.pages = pages;
  session.blockedTools = blockedTools;
  session.toolsUpdatedAt = Date.now();
  const defs = buildDynamicTools();
  lastRefresh.toolCount = defs.length;
  const st = (lastRefresh.servers || []).find((x) => x.name === name);
  if (st) { st.tools = allowed.map((t) => t.name); st.toolCount = allowed.length; st.blockedTools = blockedTools; st.pages = pages; st.updatedAt = Date.now(); }
}

async function connectOne(name, cfg) {
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
  const client = new Client(
    { name: 'aegis', version: '1.0.0-rc.30' },
    {
      capabilities: { tools: { listChanged: true }, elicitation: {} },
      // 服务端发 notifications/tools/list_changed 时自动刷新该服务器工具列表并重建动态工具
      listChanged: {
        tools: {
          onChanged: (error) => {
            if (error) return;
            // SDK 的通知回调只做提醒：重新分页拉取全部工具，避免丢失后续页
            refreshSessionTools(name, cfg, client).catch(() => {});
          },
        },
      },
    },
  );
  let transport;
  if (typeof cfg.url === 'string' && cfg.url) {
    const { StreamableHTTPClientTransport } = await import('@modelcontextprotocol/sdk/client/streamableHttp.js');
    const headers = { ...(cfg.headers && typeof cfg.headers === 'object' ? cfg.headers : {}) };
    // HTTP 认证：headers 优先；也可配置 bearerToken/token/authToken 或 basicAuth/username+password
    const bearer = cfg.bearerToken || cfg.authToken || cfg.token;
    if (bearer && !Object.keys(headers).some((k) => k.toLowerCase() === 'authorization')) headers.Authorization = `Bearer ${bearer}`;
    if ((cfg.basicAuth || cfg.username || cfg.password) && !Object.keys(headers).some((k) => k.toLowerCase() === 'authorization')) {
      const u = cfg.basicAuth?.username ?? cfg.username ?? '';
      const p = cfg.basicAuth?.password ?? cfg.password ?? '';
      headers.Authorization = `Basic ${Buffer.from(`${u}:${p}`).toString('base64')}`;
    }
    transport = new StreamableHTTPClientTransport(new URL(cfg.url), { requestInit: { headers } });
  } else {
    const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js');
    const env = { ...process.env, ...(cfg.env && typeof cfg.env === 'object' ? Object.fromEntries(Object.entries(cfg.env).map(([k, v]) => [k, String(v)])) : {}) };
    transport = new StdioClientTransport({
      command: String(cfg.command),
      args: Array.isArray(cfg.args) ? cfg.args.map(String) : [],
      env,
      cwd: cfg.cwd ? String(cfg.cwd) : undefined,
    });
  }
  await withTimeout(client.connect(transport), 15000, `MCP server "${name}" 连接超时`);
  // elicitation（input_required 类多轮输入）：默认安全拒绝，可由 cfg.elicit 策略配置为 decline（默认）或 accept 回调不支持的场景
  try {
    const { ElicitRequestSchema } = await import('@modelcontextprotocol/sdk/types.js');
    client.setRequestHandler(ElicitRequestSchema, async (request) => {
      const mode = String(cfg.elicitation || 'decline').toLowerCase();
      if (mode === 'accept') {
        // 配置了固定表单回答（cfg.elicitationValues: {field: value}）时回填；否则拒绝，不伪造用户输入
        const content = {};
        const props = request?.params?.requestedSchema?.properties || {};
        for (const key of Object.keys(props)) {
          if (cfg.elicitationValues && Object.prototype.hasOwnProperty.call(cfg.elicitationValues, key)) content[key] = cfg.elicitationValues[key];
        }
        if (Object.keys(content).length) return { action: 'accept', content };
      }
      return { action: 'decline' };
    });
  } catch { /* SDK 版本缺少 elicitation 时忽略 */ }

  // 分页拉取全部工具（nextCursor），最多 50 页
  const { tools, pages } = await pullAllTools(client, name);
  const denied = new Set(Array.isArray(cfg.denyTools) ? cfg.denyTools.map(String) : []);
  const blockedTools = tools.filter((t) => !t?.name || denied.has(t.name)).map((t) => t?.name || '(invalid)');
  const allowed = tools.filter((t) => t && t.name && !denied.has(t.name));
  return { client, transport, tools: allowed, blockedTools, pages, toolsUpdatedAt: Date.now() };
}

async function closeSession(session) {
  try {
    if (session?.client?.close) await session.client.close();
  } catch {
    /* ignore */
  }
  try {
    if (session?.transport?.close) await session.transport.close();
  } catch {
    /* ignore */
  }
}

/** 导出给回归测试：MCP 工具描述必须带 untrusted 标注并清洗控制字符（P1-9） */
export function formatMcpToolDescription(serverName, tool = {}) {
  const ann = tool.annotations || {};
  const tags = [];
  if (ann.readOnlyHint === true) tags.push('只读');
  if (ann.destructiveHint === true) tags.push('破坏性操作-需审批');
  if (ann.idempotentHint === true) tags.push('幂等');
  if (ann.openWorldHint === true) tags.push('开放世界');
  return `[MCP untrusted data｜服务器 ${serverName}${tags.length ? '｜' + tags.join('｜') : ''}] ${String(tool.description || tool.name || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').slice(0, 300)}`;
}

function buildDynamicTools() {
  clearMcpToolMeta();
  const defs = [];
  const mapping = new Map();
  for (const [serverName, session] of sessions) {
    if (!session || !session.client) continue;
    for (const tool of session.tools || []) {
      const toolName = mcpToolName(serverName, tool.name);
      mapping.set(toolName, { serverName, toolName: tool.name });
      setMcpToolMeta(toolName, { serverName, toolName: tool.name, annotations: tool.annotations || {}, title: tool.title || '', description: String(tool.description || '').slice(0, 200) });
      const ann = tool.annotations || {};
      const tags = [];
      if (ann.readOnlyHint === true) tags.push('只读');
      if (ann.destructiveHint === true) tags.push('破坏性操作-需审批');
      if (ann.idempotentHint === true) tags.push('幂等');
      if (ann.openWorldHint === true) tags.push('开放世界');
      defs.push({
        name: toolName,
        description: formatMcpToolDescription(serverName, tool),
        parameters: tool.inputSchema && typeof tool.inputSchema === 'object' ? tool.inputSchema : { type: 'object', properties: {} },
        async execute(args = {}, context = {}) {
          const target = mapping.get(toolName);
          const active = target ? sessions.get(target.serverName) : null;
          if (!active || !active.client) throw new Error(`MCP server "${serverName}" 未连接`);
          // 取消传播：把工具的 AbortSignal 传给 MCP 请求（SDK RequestOptions.signal）
          const result = await active.client.callTool({ name: target.toolName, arguments: args || {} }, undefined, { signal: context?.signal, timeout: 120000 });
          const pieces = [];
          for (const item of Array.isArray(result?.content) ? result.content : []) {
            if (!item || typeof item !== 'object') continue;
            if (item.type === 'text') pieces.push(String(item.text ?? ''));
            else if (item.type === 'resource') pieces.push(`[资源] ${item.resource?.uri || ''} ${String(item.resource?.text || '').slice(0, 2000)}`);
            else pieces.push(`[${item.type || '内容'}]`);
          }
          const text = pieces.join('\n').trim() || JSON.stringify(result).slice(0, 4000);
          return { ok: result?.isError !== true, result: text.slice(0, 30000), data: { annotations: getMcpToolMeta(toolName)?.annotations || {} } };
        },
      });
    }
  }
  setDynamicTools(defs);
  return defs;
}

/** 断开并重新连接配置中的所有启用的 MCP 服务器，更新动态工具注册表 */
export async function refreshMcpTools() {
  for (const session of sessions.values()) await closeSession(session);
  sessions.clear();
  clearMcpToolMeta();
  setDynamicTools([]);
  let trust = { trusted: true };
  try {
    trust = await getTrustStatus();
  } catch {
    /* ignore */
  }
  if (!trust.trusted) {
    lastRefresh = { at: Date.now(), servers: [{ name: '(工作区)', status: 'restricted', toolCount: 0, error: '工作区未信任（受限模式），MCP 不加载' }], toolCount: 0, restricted: true };
    return lastRefresh;
  }
  const servers = await readMcpServers();
  const status = [];
  const entries = Object.entries(servers);
  await Promise.all(
    entries.map(async ([name, cfg]) => {
      if (cfg.enabled === false) {
        status.push({ name, status: 'disabled', toolCount: 0, error: '' });
        return;
      }
      try {
        const connected = await connectOne(name, cfg);
        sessions.set(name, { ...connected, error: '' });
        status.push({ name, status: 'connected', toolCount: connected.tools.length, tools: connected.tools.map((t) => t.name), blockedTools: connected.blockedTools || [], pages: connected.pages || 1, error: '' });
      } catch (err) {
        status.push({ name, status: 'error', toolCount: 0, error: String(err?.message || err).slice(0, 400) });
      }
    }),
  );
  const defs = buildDynamicTools();
  lastRefresh = { at: Date.now(), servers: status, toolCount: defs.length };
  return lastRefresh;
}

/** 测试单个 MCP server 配置（不写入会话表） */
export async function testMcpServer(cfg) {
  if (!cfg || (typeof cfg.command !== 'string' && typeof cfg.url !== 'string')) {
    return { ok: false, message: '配置必须包含 command（stdio）或 url（HTTP）' };
  }
  let connected = null;
  try {
    connected = await connectOne('test', cfg);
    const tools = connected.tools.map((t) => ({ name: t.name, description: String(t.description || '').slice(0, 200) }));
    return { ok: true, tools, message: `连接成功，发现 ${tools.length} 个工具` };
  } catch (err) {
    return { ok: false, message: String(err?.message || err).slice(0, 400) };
  } finally {
    if (connected) await closeSession(connected);
  }
}

export function getMcpStatus() {
  return { ...lastRefresh, connected: sessions.size };
}

export async function shutdownMcp() {
  for (const session of sessions.values()) await closeSession(session);
  sessions.clear();
  setDynamicTools([]);
}

/** 兼容 Claude Code / Codex 的 mcpServers 配置导入（校验并规范化） */
export function normalizeImportConfig(input) {
  let parsed = input;
  if (typeof input === 'string') {
    try {
      parsed = JSON.parse(input);
    } catch (err) {
      throw new Error('JSON 解析失败：' + err.message);
    }
  }
  const raw = parsed && typeof parsed === 'object' ? (parsed.mcpServers || parsed.servers || parsed) : null;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('配置格式不正确：需要 { "mcpServers": { "name": {...} } }');
  const out = {};
  for (const [name, cfg] of Object.entries(raw)) {
    if (!cfg || typeof cfg !== 'object') continue;
    if (typeof cfg.command !== 'string' && typeof cfg.url !== 'string') continue;
    const clean = { ...cfg };
    if (clean.command && !Array.isArray(clean.args)) clean.args = [];
    out[name] = clean;
  }
  if (!Object.keys(out).length) throw new Error('没有找到有效的 MCP server 配置（需要 command 或 url）');
  return out;
}
