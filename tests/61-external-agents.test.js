// v0.9.6+ 外部 Agent 后端与记忆语义近似检索
import test from 'node:test';
import assert from 'node:assert/strict';
import { useIsolatedEnv } from './helpers.js';

const iso = useIsolatedEnv('wh-extagent-');
process.on('exit', () => iso.cleanup());

test('外部 Agent：列表/自定义 mock 执行/未知与未安装拒绝；不拼 shell', async () => {
  const { saveConfig } = await import('../server/config.js');
  await saveConfig({ externalAgents: { mockagent: { title: 'Mock Agent', command: process.execPath, args: ['-e', 'console.log("EXT:" + process.argv[1])', '{prompt}'], note: '测试用' }, missing: { command: 'definitely-not-installed-xyz', args: ['{prompt}'] } } });
  const { executeTool } = await import('../server/tools/index.js');
  let r = await executeTool('external_agent_list', {});
  assert.equal(r.ok, true, r.result);
  const mock = r.data.agents.find((a) => a.name === 'mockagent');
  assert.ok(mock);
  assert.equal(mock.available, true);
  const missing = r.data.agents.find((a) => a.name === 'missing');
  assert.equal(missing.available, false);
  r = await executeTool('external_agent_run', { name: 'mockagent', prompt: 'hello; echo pwned' });
  assert.equal(r.ok, true, r.result);
  assert.match(r.result, /EXT:hello; echo pwned/, '提示词应作为单个参数传递，不被 shell 解释');
  r = await executeTool('external_agent_run', { name: 'missing', prompt: 'x' });
  assert.equal(r.ok, false);
  assert.match(r.result, /未安装|找不到命令/);
  r = await executeTool('external_agent_run', { name: 'nope', prompt: 'x' });
  assert.equal(r.ok, false);
  assert.match(r.result, /未知外部 Agent/);
  r = await executeTool('external_agent_run', { name: 'mockagent', prompt: 'x', cwd: '../../etc' });
  assert.equal(r.ok, false);
  assert.match(r.result, /workspace/);
});

test('记忆语义近似检索：关键词不足时用本地 bigram 相似补充并标注', async () => {
  const { executeTool } = await import('../server/tools/index.js');
  await executeTool('memory_write', { fact: '用户偏好简洁回答，不要长篇解释', tags: ['偏好'] });
  let r = await executeTool('memory_search', { query: '回答风格要简洁' });
  assert.equal(r.ok, true);
  assert.match(r.result, /简洁/);
  assert.match(r.result, /语义近似/);
});
