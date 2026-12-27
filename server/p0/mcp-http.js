// MCP Streamable HTTP（v0.9.8+）：无状态端点，供远程/IDE/DSH-Go 等通过 HTTP 连接
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createMcpServer } from './mcp-core.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
let VERSION = '0.9.8';
try { VERSION = JSON.parse(fs.readFileSync(path.join(HERE, '..', '..', 'package.json'), 'utf8')).version || VERSION; } catch { /* ignore */ }

export async function handleMcpHttp(req, res, { mode = 'read' } = {}) {
  const info = createMcpServer({ mode, version: VERSION, source: 'mcp-http' });
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on('close', () => { Promise.resolve(transport.close()).catch(() => {}); Promise.resolve(info.server.close()).catch(() => {}); });
  await info.server.connect(transport);
  await transport.handleRequest(req, res, req.body);
}
