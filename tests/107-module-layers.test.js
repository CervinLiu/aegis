// P1-05：四层模块 manifest（control/execution/data/external）+ capability/approval 约束
import test from 'node:test';
import assert from 'node:assert/strict';
test('模块分层：数据层不能声明 write/publish；external 默认禁用；approval 按层映射', async () => {
  const m = await import('../server/p0/modules.js');
  assert.deepEqual(Object.keys(m.LAYER_POLICY).sort(), ['control', 'data', 'execution', 'external']);
  const list = m.listModules();
  const research = list.find((x) => x.id === 'tool.research');
  assert.equal(research.layer, 'data');
  assert.deepEqual(research.capabilities, ['read']);
  assert.equal(m.validateModuleManifest(research).length, 0);
  const bad = { ...research, capabilities: ['read', 'write'] };
  assert.ok(m.validateModuleManifest(bad).some((x) => /不允许 capability write/.test(x)), '数据层写能力应被拒绝');
  const ext = { ...research, id: 'external.test', layer: 'external', capabilities: ['publish'], auth: { type: 'oauth2' }, actions: [{ name: 'x', risk: 'L3' }], health: { check: 'x' } };
  assert.equal(m.validateModuleManifest(ext).length, 0);
  assert.equal(m.moduleApprovalFor(research, 'L3'), 'L0', '数据层只读审批应为 L0');
  assert.equal(m.moduleApprovalFor(ext), 'L3', '外接层默认 L3');
  assert.equal(m.moduleApprovalFor(list.find((x) => x.id === 'tool.documents'), 'L2'), 'L2');
});
