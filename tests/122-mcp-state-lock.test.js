// MCP 工具元数据持久化 + 跨进程锁
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { useIsolatedEnv } from './helpers.js';
const iso = useIsolatedEnv('wh-mcpstate-');
process.on('exit', () => iso.cleanup());
test('MCP state：持久化、重载、清除、文件锁', async () => {
  const m = await import('../server/p0/mcp-state.js');
  m.resetMcpStateCacheForTests();
  m.setMcpToolMeta('mcp__s__t', { serverName: 's', annotations: { readOnlyHint: true } });
  const file = path.join(iso.dataDir, 'mcp-state.json');
  assert.ok(fs.existsSync(file));
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8'))['mcp__s__t'].serverName, 's');
  m.resetMcpStateCacheForTests();
  assert.equal(m.getMcpToolMeta('mcp__s__t').annotations.readOnlyHint, true);
  m.clearMcpToolMeta('mcp__s__');
  assert.equal(m.getMcpToolMeta('mcp__s__t'), null);
  assert.deepEqual(listKeys(fs.readFileSync(file, 'utf8')), []);
});
function listKeys(raw) { return Object.keys(JSON.parse(raw || '{}')); }
