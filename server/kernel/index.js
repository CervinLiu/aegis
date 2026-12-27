// 1.0 Kernel facade：可执行契约的统一目录（模块契约/测试使用）
import * as modelGateway from './model-gateway.js';
import * as agentLoop from './agent-loop.js';
import * as contextEngine from './context-engine.js';
import * as toolRuntime from './tool-runtime.js';
import * as policyEngine from './policy-engine.js';
import * as scheduler from './scheduler.js';
import * as multiAgent from './multi-agent.js';
import * as artifacts from './artifacts.js';
import * as executionTarget from './execution-target.js';

export const CONTRACTS = [
  { name: 'ModelGateway', status: 'adapter', methods: ['stream', 'complete', 'capabilities', 'estimateCost'], module: modelGateway },
  { name: 'AgentLoop', status: 'adapter', methods: ['run', 'resume', 'cancel'], module: agentLoop },
  { name: 'ContextEngine', status: 'adapter', methods: ['build', 'compact', 'retrieve'], module: contextEngine },
  { name: 'ToolRuntime', status: 'adapter', methods: ['list', 'execute'], module: toolRuntime },
  { name: 'PolicyEngine', status: 'adapter', methods: ['evaluate', 'requestApproval', 'audit'], module: policyEngine },
  { name: 'Scheduler', status: 'adapter', methods: ['status', 'list', 'create', 'cancel'], module: scheduler },
  { name: 'MultiAgent', status: 'adapter', methods: ['listAgents', 'spawnAgent', 'waitAgent'], module: multiAgent },
  { name: 'Artifacts', status: 'adapter', methods: ['list', 'get'], module: artifacts },
  { name: 'ExecutionTarget', status: 'local-only', methods: ['listTargets', 'getTarget'], module: executionTarget },
];
export function contractStatus() {
  return CONTRACTS.map((c) => ({ name: c.name, status: c.status, methods: c.methods, methodsPresent: c.methods.every((m) => typeof c.module[m] === 'function') }));
}
export { modelGateway, agentLoop, contextEngine, toolRuntime, policyEngine, scheduler, multiAgent, artifacts, executionTarget };
