# aegis v0.9.21-alpha.2 — Single-window MVP + module/event contracts

**Developer Preview — not production-ready.** Date: 2026-12-27.

## Added since alpha.1
- Single-window **TaskDrawer** UI (`public/task-drawer.js`): tasks / pending approvals / workspace files; approve/reject, cancel active tasks, open files. No innerHTML; DOM via textContent.
- APIs: `GET /api/tasks`, `GET /api/tasks/:id`, `POST /api/tasks/:id/cancel`, `GET /api/artifacts`; tasks reuse durable task table (no second task table).
- Module contract: `GET /api/modules`, `GET /api/modules/:id`, admin-only `POST /api/modules/:id/enable|disable`; 3 real built-in modules (documents/research/browser); disabling blocks their tools at execution; state in workspace `config/modules.json`.
- Event cursor: `GET /api/conversations/:id/events?cursor=&limit=` over append-only flow.jsonl with `seq`/`nextCursor`/`hasMore`; ACL-protected.
- Tests: `tests/82-modules-events.test.js`, `tests/83-single-window.test.js`; full run **173/173 pass** on clean commit `5d3b789` (~327s).

## Inherited from alpha.1
All security preview fixes: safe mode default, six editor-forbidden command paths, independent pairing tokens, PTC removed, verifier command disabled, eval autoApprove cap, human-only agent_respond, code_test/package.json L3, P0-P3 fixes, SSRF safeFetch, ACL, write-safety, .bak persistence, Office macro guard, CI/docs/LICENSE(MIT).

## Known limitations
Same as alpha.1: Windows real-machine verification, real third-party services, cross-process locking, true PTC sandbox, 1.0 kernel/execution targets/OAuth connectors/50-task benchmark not done. Developer Preview only.

## Rollback
Use v0.9.21-alpha.1 source package; security fixes identical except UI/module/event additions.
