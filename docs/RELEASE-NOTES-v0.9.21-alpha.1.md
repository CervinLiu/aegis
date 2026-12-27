# aegis v0.9.21-alpha.1 — Security Preview

**Developer Preview — not production-ready.** Date: 2026-12-27.

## Highlights
- Default `AEGIS_SAFE_MODE=1`: remote access, PTC, computer control, shell schedules, code-run disabled; loopback only.
- P0-1: editor tokens get 403 on verify / MCP / schedules / code-run / exec / computer paths; capability layer (`requireCapability`).
- P0-2: pairing is admin-only and issues an independent short-lived editor/viewer access token (`role/projectIds/exp/jti`), never the local admin token; remote `GET /` no longer auto-issues the main cookie; settings API list XSS removed; CSP enforced.
- P0-3: `verifier` command disabled; `eval_run` autoApprove caps at L1/L2; `agent_respond` human-only; `code_test`/package.json writes elevated to L3; custom test command allowlist.
- P0-4: `run_code`/PTC removed from the tool registry; safe-mode tool guards block code-run/computer/terminal/background tools.
- P1: unified `safeFetch` (SSRF + DNS binding), share/site sandbox + download, project ACL middleware/search/export/shares/delete/fork/rewind, conversation lock, durable task/agents/schedules backups and read-failure safety, Office macro disable, ffmpeg numeric validation, approval project ACL/dynamic reason, untrusted memory/MCP labels.
- P2/P3: xlsx/docx lossy feature detection, text encoding preservation, CSV formula injection prevention, resource caps (OCR/collage/zip), atomic xlsx chart write, scheduler backlog/coalescing/cancel persistence, policy-gate coverage, MCP annotation risk floor, conversation history archive/trim, event-log rotation, default workspace unification, permissions default, terminal nonce, background cwd validation, Python temp isolation, site symlink rejection, abort propagation.
- Repository: root = source app; `README.md`, `SECURITY.md`, `CONTRIBUTING.md`, `LICENSE` (MIT), `COPYRIGHT.md`, CI, threat model.
- Tests: 172/172 pass on clean commit `2e87f71` (Linux/arm64, ~295s); see `docs/test-reports/test-report-v0.9.21-alpha.1.json` / `.log`.

## Breaking / behavior changes
- Safe mode is default; remote access/PTC/computer/shell schedules/code-run require explicit `AEGIS_SAFE_MODE=0` (unsafe mode, not recommended).
- `run_code` removed; `verifier` command checks rejected; `approvalPolicy=allow` rejected; `agent_respond` via model rejected.
- Default permissions `L1` now `ask`; explicit `agent.autoApprove` still auto-approves L1 but not L2/L3.
- Default workspace root unified to `data/workspace` (env `WH_WORKSPACE_ROOT` still overrides for tests/deployments).

## Known limitations
- Windows real-machine tests (Office COM macro disable, UIA/lock screen, AV/OneDrive file locks) not executed on Linux.
- No cross-process session lock; multi-instance deployment unsupported.
- PTC true sandbox not implemented (feature disabled).
- Real model/provider/connector end-to-end acceptance not run in this environment.
- v0.9.21-alpha.1 is not 1.0; 50-task benchmark and production-grade installers remain roadmap items.

## Rollback
Return to v0.9.20 source/release package; note it predates the security preview. Do not expose v0.9.20 to untrusted users/editor tokens.
