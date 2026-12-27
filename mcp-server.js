#!/usr/bin/env node
// aegis MCP server（stdio）：把 aegis 工具面作为 MCP 工具开放给 Claude Code / Codex / DSH / DSH-Go 等 MCP 客户端
// 用法：node mcp-server.js [--read]（默认只读）| --write（L0/L1 且门禁非 ask）| --all（所有工具，仍受策略门禁 deny 阻止）
// 注意：stdio 协议下 stdout 只能输出 JSON-RPC；日志写 stderr。
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMcpServer } from './server/p0/mcp-core.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const mode = args.includes('--all') ? 'all' : args.includes('--write') ? 'write' : 'read';
let pkgVersion = '0.0.0';
try { pkgVersion = JSON.parse(fs.readFileSync(path.join(HERE, 'package.json'), 'utf8')).version || pkgVersion; } catch { /* ignore */ }
const info = createMcpServer({ mode, version: pkgVersion, source: 'mcp-server' });
const transport = new StdioServerTransport();
await info.server.connect(transport);
console.error(`[aegis-mcp] v${pkgVersion} mode=${mode} tools=${info.toolList.length}`);
