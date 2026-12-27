// P0-4（v0.9.21-alpha.1）：PTC 默认从工具注册表移除；安全模式阻断高危工具
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.AEGIS_SAFE_MODE = '1';

test('P0-4：PTC/run_code 已从注册表移除；安全模式阻断 code_run/computer/terminal/background 工具', async () => {
  const { getToolNames, executeTool } = await import('../server/tools/index.js');
  const names = getToolNames();
  assert.ok(!names.includes('run_code'), 'run_code 不应在工具注册表');
  const r = await executeTool('run_code', { code: 'return 1' });
  assert.equal(r.ok, false);
  assert.match(r.result, /未知工具|安全模式已禁用工具/);
  // 安全模式下危险工具即使存在也不可执行
  for (const name of ['code_run', 'terminal_open', 'computer_screenshot', 'background_run']) {
    const rr = await executeTool(name, {});
    assert.equal(rr.ok, false, name + ' 应被安全模式阻断');
  }
});
