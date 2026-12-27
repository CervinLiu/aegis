# aegis v0.9.22-alpha.2 — 50-task evaluation framework

**Developer Preview — not production-ready.** Date: 2026-12-27.

- Added `evals/50-task-suite.json` (15 code / 10 docs / 10 research / 10 ops / 5 multimodal), `evals/validate.mjs`, `scripts/run-50-task-eval.mjs`, `npm run eval:50`.
- Static dry-run: `npm run eval:50 -- --dry-run` (no model key required); real run requires configured model API key; no baseline is fabricated in this environment.
- Added `tests/86-50-task-eval.test.js`; total **178** tests; full run **178/178 pass** on clean commit `c069bf6` (~342s).
- Keeps all alpha.1/alpha.2 features and P0-P3 fixes.
