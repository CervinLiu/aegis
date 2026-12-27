# aegis

**Developer Preview — not production-ready.** `v0.9.22-alpha.2` is a security preview with a single-window MVP of a local-first autonomous work agent by **FromAlpha**.

> `AEGIS_SAFE_MODE=1` is the default. Remote access, PTC, computer control, shell schedules and code-run are disabled by default. Do not expose it to the public internet.

## What it is
aegis runs locally on your computer, uses your own model API key, and works with documents, code projects, browser pages and local files. It records tool calls and asks for human approval on high-risk actions. The previous product name was Work Harness.

## Quick start (Node 22.5+)
```bash
npm ci --no-audit --no-fund
AEGIS_SAFE_MODE=1 npm start
# 首次在本机打开 UI 时配置模型 API（或手工编辑 data/config.json；不要提交真实密钥）
# open http://127.0.0.1:31888
```
- `npm test` — full regression suite (178 tests; existing suite explicitly opts into unsafe mode for legacy capability coverage).
- `npm run test:report` — machine-readable test report.
- On first local page load a local access token is issued only to a loopback request, and `data/auth-token` is stored with `0600` permissions.

## Bring your own model key
Use the settings UI (or `data/config.json`). API keys stay local; they are never sent anywhere except the model endpoint you configure. Local endpoints are supported but are blocked from the SSRF-prone connection-test path by default; see `WH_ALLOW_PRIVATE_FETCH=1` only if you understand the risk.

## What works
- Chat, file/document generation and editing (Word/Excel/PPT/PDF/HTML/Markdown), browser automation, code project tools, scheduled workflows, durable tasks, approvals, MCP client, CLI, SDK/ACP.
- Local-only security model: role/capability checks, remote pairing with short-lived scoped tokens, project ACL, safeFetch SSRF guard, CSP, sandboxed share/site responses.
- 178 regression tests including new editor-token P0 tests (`tests/77`–`tests/80`) and P1/P2/P3 tests (`tests/81`) + `tests/82` modules/events + `tests/83` single-window + `tests/84` kernel contracts + `tests/85` L4/audit chain + `tests/86` 50-task eval.

## What's not here yet
- No plugin marketplace, no 56-module registry, no 10 admin pages, no self-evolving auto-adoption.
- PTC/run_code is removed from the tool registry in this preview; it needs an isolated worker/container before it can return.
- Windows installer/signing/auto-update, cloud computer, Docker/SSH execution targets, OAuth connectors, multi-tenant/SSO and 1.0 stability are not included.
- `v0.9.22-alpha.2` is a preview; target is `1.0.0` only after production acceptance.

## Security model
- Default safe mode: remote access, PTC, computer control, shell schedules, code-run disabled.
- L3 approvals never auto-approve; `approvalPolicy=allow` removed; eval auto-approve capped at L1/L2; verifier command disabled; `agent_respond` human-only; `code_test` and package.json writes L3.
- Editor tokens cannot use verify, MCP management, schedules, code-run, exec or computer input (403).
- Pairing requires admin and issues an independent short-lived editor/viewer token; never the local admin token.
- See `SECURITY.md`, `docs/RELEASE-THREAT-MODEL.md` and `docs/安全修复报告-v0.9.21-alpha.1.md`.

## Architecture
`server/` (HTTP API, agent loop, tools, policies, scheduler) · `public/` (local web UI) · `tests/` (Node test runner) · `docs/` (reviews, acceptance, brand) · `skills/` · CLI/SDK/MCP/ACP entrypoints at repo root.

## Development
```bash
npm ci --no-audit --no-fund
npm test
node --check server/index.js
```
CI: `.github/workflows/ci.yml` (Node 22, full test + safe-mode smoke).

## Roadmap
- `0.9.21-alpha.1` — security preview (this release)
- `0.9.21` — true P0/P1 hardening (remaining Windows/real-service verification)
- `1.0.0` — production-ready: P0/P1 complete, 50-task eval, Windows/signing, OAuth connectors, execution targets.

## License
MIT — see `LICENSE`. Copyright © 2026 FromAlpha. Brand assets and third-party names remain subject to their respective notices; see `COPYRIGHT.md`.
