#!/usr/bin/env bash
# Tests .github/upgrade-tested-first.sh with a stand-in for curl on a throwaway repository: a test stack that ran these
# definitions lets the write go on; one that didn't, names no commit, names one not held, or isn't set, stops it. And that
# the Upgrade job runs it before each real write, in its own environment with its own role, never the deploy role.
set -euo pipefail
here=$(cd "$(dirname "$0")/../.." && pwd)
script=$here/.github/upgrade-tested-first.sh
wf=$here/.github/workflows/upgrade.yml
fail=0
expect() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: want '$2', got '$3'"; fail=1; fi; }
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin" "$tmp/repo/skills"
cat > "$tmp/bin/curl" <<'C'
#!/usr/bin/env bash
printf 'HTTP/1.1 401\r\ntafs-commit: %s\r\n\r\n' "${COMMIT:-}"
C
chmod +x "$tmp/bin/curl"
cd "$tmp/repo"
g() { git -c user.name=t -c user.email=t@example.com "$@"; }
# old: the skills before; same: today's skills; HEAD: today's skills and another file changed.
g init -q; echo one > skills/a.md; echo x > other.txt; g add -A; g commit -qm one; old=$(git rev-parse HEAD)
echo two > skills/a.md; g commit -qam two; same=$(git rev-parse HEAD)
echo y >> other.txt; g commit -qam other
run() { env PATH="$tmp/bin:$PATH" "$@" >/dev/null 2>&1; echo $?; }
expect "the test stack ran these definitions (only other files differ): goes on" 0 "$(COMMIT=${same:0:12} run bash "$script" https://test.example/ skills)"
expect "the test stack runs older definitions: stops" 1 "$(COMMIT=${old:0:12} run bash "$script" https://test.example skills)"
expect "the test stack names no commit: stops" 1 "$(COMMIT= run bash "$script" https://test.example skills)"
expect "the test stack names a commit not held: stops" 1 "$(COMMIT=abcdef1234567 run bash "$script" https://test.example skills)"
expect "no test stack URL: stops" 1 "$(COMMIT=${same:0:12} run bash "$script" "" skills)"
expect "no sources named: stops" 1 "$(COMMIT=${same:0:12} run bash "$script" https://test.example)"
cd "$here"
job=$(awk '/^  upgrade:$/{on=1} on' "$wf")
expect "the Upgrade job runs in its own environment" yes "$(grep -qE '^    environment: upgrade$' <<<"$job" && echo yes || echo no)"
expect "it assumes its own role" yes "$(grep -qF 'role-to-assume: ${{ secrets.AWS_UPGRADE_ROLE }}' <<<"$job" && echo yes || echo no)"
expect "it never assumes the deploy role" 0 "$(grep -c 'AWS_DEPLOY_ROLE' "$wf" || true)"
expect "each real write first checks the test stack ran these definitions" yes "$(grep -qE 'deployed_is_approved; bash \.github/upgrade-tested-first\.sh "\$TEST_URL" \$sources; \}' <<<"$job" && echo yes || echo no)"
expect "the test stack's URL comes from the environment's variable" yes "$(grep -qF 'TEST_URL: ${{ vars.TAFS_TEST_URL }}' <<<"$job" && echo yes || echo no)"
[ "$fail" = 0 ] && echo "upgrade-tested-first: all pass" || exit 1
