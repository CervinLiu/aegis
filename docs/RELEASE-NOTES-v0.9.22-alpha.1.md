# aegis v0.9.22-alpha.1 — Kernel contract adapters + audit chain/L4 envelope

**Developer Preview — not production-ready.** Date: 2026-12-27.

## Added
- 1.0 kernel contract adapters (`server/kernel/`): ModelGateway, AgentLoop, ContextEngine, ToolRuntime, PolicyEngine, Scheduler, MultiAgent, Artifacts, ExecutionTarget-local; `/api/kernel/contracts`, `/api/targets`.
- Audit hash chain (`prevHash`/`hash`, verifyTrajectoryChain, `/api/conversations/:id/events/verify`).
- Approval L4 Ed25519 envelope utility (`server/p0/approval-envelope.js`) with actor/resource/diffHash/nonce/expires/oneTime, replay/tamper/expiry rejection.
- Tests `tests/84-kernel-contracts.test.js`, `tests/85-l4-envelope.test.js`; total **177**; full run **177/177 pass** on clean commit `ded16f6` (~357s).

## Inherited
- alpha.2 single-window TaskDrawer / `/api/tasks` / `/api/artifacts` / module contracts / event cursor.
- alpha.1 all P0–P3 security fixes, safe mode default, MIT open-source repo, CI, threat model.

## Limits
Local-only execution target; ssh/docker/cloud planned; no real OAuth connector; no 50-task benchmark run; Windows real-machine checks pending; L4 envelope not yet wired to a concrete L4 tool; kernel adapters wrap existing implementations, not a full rewrite.
