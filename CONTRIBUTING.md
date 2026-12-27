# Contributing

1. Fork the repository, use Node 22.5+.
2. `npm ci --no-audit --no-fund`
3. `npm test` (the legacy suite opts into `AEGIS_SAFE_MODE=0`; security tests spawn safe-mode servers explicitly).
4. Add a regression test for every security or data-integrity fix. For P0/P1 areas use an **editor** access token (not the local admin token) in at least one test.
5. Keep the safe mode default; do not re-enable PTC, remote pairing, shell schedules, computer input or code-run by default.
6. Run `node --check server/index.js`.
7. Open a PR with: problem, change, test commands/results, residual risk.

Security work should follow `SECURITY.md` and avoid committing `node_modules`, `data`, `runtime`, EXE/DLL binaries, logs, tokens, cookies or personal paths.
