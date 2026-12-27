// MCP server 核心（v0.9.8+）：供 stdio（mcp-server.js）和 Streamable HTTP（/mcp）共用
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema, ListResourcesRequestSchema, ReadResourceRequestSchema, ListPromptsRequestSchema, GetPromptRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import fsp from 'node:fs/promises';
import { resolveDataPath } from '../util.js';
import { ALL_TOOLS, executeTool, isReadOnlyTool } from '../tools/index.js';
import { classifyToolRisk } from './approvals.js';
import { evaluatePolicyGate } from './policy-gates.js';

const EXCLUDE = new Set(['request_tools', 'ask_user']);

export function toolAllowed(name, mode) {
  if (EXCLUDE.has(name)) return false;
  let risk = 'L3';
  let gate = { policy: 'ask', gate: 'general' };
  try { risk = classifyToolRisk(name); } catch { /* ignore */ }
  try { gate = evaluatePolicyGate(name); } catch { /* ignore */ }
  if (gate.policy === 'deny') return false;
  if (mode === 'all') return true;
  if (mode === 'read') return isReadOnlyTool(name) || (risk === 'L0' && gate.policy === 'allow');
  if (risk !== 'L0' && risk !== 'L1') return false;
  return gate.policy !== 'ask';
}

export function createMcpServer({ mode = 'read', version = '0.9.8', source = 'mcp-server' } = {}) {
  const MODE = ['read', 'write', 'all'].includes(mode) ? mode : 'read';
  const toolList = ALL_TOOLS.filter((t) => toolAllowed(t.name, MODE));
  const allowedNames = new Set(toolList.map((t) => t.name));
  const server = new Server(
    { name: 'aegis', version },
    { capabilities: { tools: { listChanged: false }, resources: { listChanged: false }, prompts: { listChanged: false } }, instructions: `aegis MCP server (mode=${MODE}). Tools expose local files, code, documents, media, scheduler, memory, diagnostics and more; mutating tools require write/all mode. Resources/prompts expose built-in skills.` },
  );
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: toolList.map((t) => ({
      name: t.name,
      description: `[aegis] ${String(t.description || '').slice(0, 1500)}`,
      inputSchema: t.parameters && typeof t.parameters === 'object' ? t.parameters : { type: 'object', properties: {} },
    })),
  }));
  // Resources：内置/本地技能（只读 markdown）；workspace 文本文件（限 200KB）
  server.setRequestHandler(ListResourcesRequestSchema, async () => {
    let skills = [];
    try { const ext = await import('./extensions.js'); skills = await ext.listSkills(); } catch { /* ignore */ }
    return { resources: skills.map((s) => ({ uri: `wh://skills/${encodeURIComponent(s.name)}`, name: `技能：${s.name}`, description: s.description || '', mimeType: 'text/markdown' })) };
  });
  server.setRequestHandler(ReadResourceRequestSchema, async (req) => {
    const uri = String(req.params?.uri || '');
    if (uri.startsWith('wh://skills/')) {
      const name = decodeURIComponent(uri.slice('wh://skills/'.length));
      const ext = await import('./extensions.js');
      const skill = await ext.getSkill(name);
      if (!skill) throw new Error('技能不存在：' + name);
      return { contents: [{ uri, mimeType: 'text/markdown', text: skill.content || '' }] };
    }
    if (uri.startsWith('wh://workspace/')) {
      const rel = decodeURIComponent(uri.slice('wh://workspace/'.length)).replace(/^\/+/, '');
      if (!rel || rel.split('/').includes('..')) throw new Error('非法 workspace 路径');
      const abs = resolveDataPath('workspace/' + rel, { mustExist: true });
      const st = await fsp.stat(abs); if (st.size > 200 * 1024) throw new Error('资源过大（>200KB）');
      const text = await fsp.readFile(abs, 'utf8');
      return { contents: [{ uri, mimeType: /\.json$/i.test(rel) ? 'application/json' : 'text/markdown', text }] };
    }
    throw new Error('不支持的资源 URI：' + uri);
  });
  // Prompts：技能作为可复用提示词模板（可选 input 参数）
  server.setRequestHandler(ListPromptsRequestSchema, async () => {
    let skills = [];
    try { const ext = await import('./extensions.js'); skills = await ext.listSkills(); } catch { /* ignore */ }
    return { prompts: skills.map((s) => ({ name: `skill-${s.name}`, description: s.description || '', arguments: [{ name: 'input', description: '任务/输入（可选）', required: false }] })) };
  });
  server.setRequestHandler(GetPromptRequestSchema, async (req) => {
    const pname = String(req.params?.name || '');
    if (!pname.startsWith('skill-')) throw new Error('不存在的 prompt：' + pname);
    const name = pname.slice('skill-'.length);
    const ext = await import('./extensions.js');
    const skill = await ext.getSkill(name);
    if (!skill) throw new Error('技能不存在：' + name);
    const input = String(req.params?.arguments?.input || '').trim();
    return { description: skill.description || '', messages: [{ role: 'user', content: { type: 'text', text: `请按以下技能说明完成任务${input ? '：' + input : ''}\n\n# 技能：${skill.name}\n${skill.content || ''}` } }] };
  });

  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const name = String(req.params?.name || '');
    if (!allowedNames.has(name)) {
      return { content: [{ type: 'text', text: `工具 ${name} 在此 MCP server 模式（${MODE}）未暴露（只读=默认；写入用 --write；全部用 --all）` }], isError: true };
    }
    try {
      const out = await executeTool(name, req.params?.arguments && typeof req.params.arguments === 'object' ? req.params.arguments : {}, { source });
      let text = String(out?.result ?? '');
      if (Array.isArray(out?.files) && out.files.length) text += '\n\n[files]\n' + out.files.map((f) => typeof f === 'string' ? f : JSON.stringify(f)).join('\n');
      return { content: [{ type: 'text', text: text.slice(0, 100000) }], isError: out?.ok === false };
    } catch (err) {
      return { content: [{ type: 'text', text: `工具执行异常：${String(err?.message || err)}` }], isError: true };
    }
  });
  return { server, toolList, allowedNames, mode: MODE };
}
