# Security Policy

aegis 0.9.21-alpha.1 is a **developer preview**; it is not production-ready. We still take vulnerabilities seriously.

## Supported versions
- `0.9.21-alpha.1` — security preview, best-effort fixes.
- Older `0.9.x` versions are unsupported.

## Reporting
Please report suspected vulnerabilities privately to the repository maintainers (do not open a public issue with exploit details). Include:
- affected version/commit and platform;
- minimal reproduction;
- impact and any suggested fix.

## Security defaults
- `AEGIS_SAFE_MODE=1` is the default: remote access, PTC, computer control, shell schedules and code-run are disabled.
- The application listens on `127.0.0.1` by default. Remote access is an explicit high-risk opt-in.
- Never run the service as an administrator/root user unless you understand the risk.

## Known limitations
See `docs/RELEASE-THREAT-MODEL.md` and `docs/RELEASE-NOTES-v0.9.21-alpha.1.md`.
