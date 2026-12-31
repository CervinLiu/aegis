#!/usr/bin/env bash
# aegis release check
# 用法:
#   bash scripts/release-check.sh
#   bash scripts/release-check.sh --test
#   bash scripts/release-check.sh --test --start
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

RUN_TEST=0
RUN_START=0
for arg in "$@"; do
  case "$arg" in
    --test) RUN_TEST=1 ;;
    --start) RUN_START=1 ;;
    *) echo "unknown arg: $arg"; exit 2 ;;
  esac
done

fail=0
ok()  { printf 'OK   %s\n' "$1"; }
bad() { printf 'FAIL %s\n' "$1"; fail=$((fail + 1)); }
warn(){ printf 'WARN %s\n' "$1"; }

echo "== aegis release check =="
echo "root: $ROOT"
echo

# 1. required files
for f in README.md LICENSE SECURITY.md CONTRIBUTING.md docs/security/P0-CLOSURE.md; do
  if [ -s "$f" ]; then ok "file: $f"; else bad "missing/empty: $f"; fi
done

# 2. package metadata
if [ -f package.json ]; then
  if node --input-type=commonjs - <<'NODE'
const fs = require('fs');
const p = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const problems = [];
if (p.private === true) problems.push('package.json private=true');
if (!p.license || p.license === 'UNLICENSED') problems.push('package.json license is UNLICENSED/empty');
if (!p.version) problems.push('package.json has no version');
if (p.license !== 'MIT') problems.push(`package.json license is ${p.license}, expected MIT`);
if (!p.repository) console.log('WARN package.json has no repository (no public remote yet)');
if (problems.length) {
  for (const x of problems) console.log('FAIL ' + x);
  process.exit(1);
}
NODE
  then
    ok "package.json metadata"
  else
    bad "package.json metadata"
  fi
else
  bad "missing package.json"
fi

# 3. forbidden directories/files
# 注意：node_modules 在本地一定存在；要检查的是它有没有被 git 跟踪，而不是它存不存在。
if [ -d .git ]; then
  for d in node_modules runtime test-reports app/data; do
    if [ -n "$(git ls-files -- "$d" | head -n 1)" ]; then
      bad "tracked forbidden path: $d"
    else
      ok "not tracked: $d"
    fi
  done

  forbidden_files="$(git ls-files | grep -E '(^|/)([^/]+\.(exe|dll|pem|key)|editor-token\.json)$' || true)"
  if [ -n "$forbidden_files" ]; then
    while IFS= read -r f; do
      bad "tracked forbidden file: $f"
    done < <(printf '%s\n' "$forbidden_files")
  else
    ok "no tracked EXE/DLL/token/private key files"
  fi
else
  for d in node_modules runtime test-reports app/data; do
    if [ -e "$d" ]; then warn "exists but no git; make sure it is not packaged: $d"; else ok "no $d"; fi
  done

  forbidden_files="$(find . -path ./.git -prune -o -path ./node_modules -prune -o -type f \( -name '*.exe' -o -name '*.dll' -o -name 'editor-token.json' -o -name '*.pem' -o -name '*.key' \) -print 2>/dev/null || true)"
  if [ -n "$forbidden_files" ]; then
    while IFS= read -r f; do
      bad "forbidden file: $f"
    done < <(printf '%s\n' "$forbidden_files")
  else
    ok "no EXE/DLL/token/private key files (excluding node_modules)"
  fi
fi

# 4. secret scan
# 只扫文本文件；排除 .git、node_modules、package-lock（含大量 hash）
secret_hits="$(grep -RInE \
  --exclude-dir=.git --exclude-dir=node_modules --exclude-dir=tests --exclude-dir=test \
  --exclude='package-lock.json' --exclude='release-check.sh' \
  'wh_session=[A-Za-z0-9]{16,}|sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY' \
  . 2>/dev/null || true)"
if [ -n "$secret_hits" ]; then
  printf '%s\n' "$secret_hits"
  bad "possible secret found (see above)"
else
  ok "no obvious secret pattern"
fi

# 5. git status
if [ -d .git ]; then
  if [ -z "$(git status --porcelain)" ]; then ok "git status clean"; else
    bad "git status not clean:"
    git status --short
  fi
else
  warn "not a git repo; skip git status"
fi

# 6. tests
if [ "$RUN_TEST" -eq 1 ]; then
  echo
  echo "== npm test =="
  if npm test; then ok "npm test"; else bad "npm test"; fi
fi

# 7. start + health
if [ "$RUN_START" -eq 1 ]; then
  echo
  echo "== start + health =="
  PORT="${PORT:-31888}"
  LOG="$(mktemp -t aegis-start.XXXXXX.log)"
  AEGIS_SAFE_MODE=1 PORT="$PORT" npm start >"$LOG" 2>&1 &
  pid=$!
  trap 'kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true' EXIT
  healthy=0
  # /api/health 需要本机令牌（安全设计）；UI 首次访问会生成 data/auth-token
  for _ in $(seq 1 30); do
    TOKEN="$(cat data/auth-token 2>/dev/null || true)"
    if [ -n "$TOKEN" ] && curl -fsS -H "X-WH-Token: $TOKEN" "http://127.0.0.1:${PORT}/api/health" >/tmp/aegis-health.json 2>/dev/null; then
      healthy=1
      break
    fi
    sleep 1
  done
  if [ "$healthy" -eq 1 ]; then
    ok "health 200 on 127.0.0.1:${PORT}"
    cat /tmp/aegis-health.json || true
    echo
  else
    bad "health check failed; log: $LOG"
    tail -50 "$LOG" || true
  fi
fi

echo
if [ "$fail" -gt 0 ]; then
  echo "RESULT: FAIL ($fail issue(s))"
  exit 1
fi
echo "RESULT: PASS"
