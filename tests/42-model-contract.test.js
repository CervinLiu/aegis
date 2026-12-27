// P0-C 模型合同测试：录制回放覆盖协议/重试/超时/取消/Anthropic thinking；live 模式缺配置时明确 skipped
import test from 'node:test';
import assert from 'node:assert/strict';
import { useIsolatedEnv } from './helpers.js';

const iso = useIsolatedEnv('wh-contract-');
process.on('exit', () => iso.cleanup());

test('录制回放合同测试：OpenAI 普通/推理/工具/缓存/429/500/401/超时/取消 + Anthropic 普通/thinking/降级 全部通过', async () => {
  const { runModelContract, contractSummary } = await import('../server/p0/model-contract.js');
  const r = await runModelContract({ mode: 'recorded' });
  assert.equal(r.mode, 'recorded');
  assert.equal(r.status, 'passed', r.cases.filter((c) => c.status !== 'passed').map((c) => `${c.name}: ${c.detail}`).join('\n'));
  assert.equal(r.failed, 0);
  assert.equal(r.passed, 12);
  const names = r.cases.map((c) => c.name);
  for (const n of ['openai_normal', 'openai_reasoning', 'openai_tool_call', 'openai_cache_usage', 'openai_retry_500', 'openai_retry_429', 'openai_error_401', 'openai_timeout', 'openai_cancel', 'anthropic_normal', 'anthropic_thinking', 'anthropic_thinking_fallback']) {
    assert.ok(names.includes(n), `缺少用例 ${n}`);
  }
  assert.match(r.note, /不代表真实/);
  const text = contractSummary(r);
  assert.match(text, /模型合同测试（recorded）：passed/);
  assert.match(text, /不代表真实/);
});

test('live 合同测试：未配置模型时明确 skipped，不得伪称通过', async () => {
  const { runModelContract } = await import('../server/p0/model-contract.js');
  const { saveConfig } = await import('../server/config.js');
  await saveConfig({ llm: { provider: 'custom', baseUrl: '', apiKey: '', model: '' } });
  const r = await runModelContract({ mode: 'live' });
  assert.equal(r.mode, 'live');
  assert.equal(r.status, 'skipped');
  assert.equal(r.passed, 0);
  assert.equal(r.cases.length, 0);
  assert.match(r.reason, /未配置|API Key/);
  assert.match(r.note, /未调用真实服务/);
});
