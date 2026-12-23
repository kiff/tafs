#!/usr/bin/env bash
# Tests .github/runtime-deploy.sh with stand-ins for aws and curl: what it deploys, what it reads back, and that any
# failure puts the previous code back on every function. And that the Runtime workflow deploys the test stack first,
# then production only behind its environment, both through this script.
set -euo pipefail
here=$(cd "$(dirname "$0")/../.." && pwd)
script=$here/.github/runtime-deploy.sh
wf=$here/.github/workflows/runtime.yml
fail=0
expect() { # expect <name> <want> <got>
  if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: want '$2', got '$3'"; fail=1; fi
}

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin"
# aws: logs each update (function and zip), answers a code location for get-function.
cat > "$tmp/bin/aws" <<'A'
#!/usr/bin/env bash
case "$*" in
  *get-function*) echo "https://code.test/$(printf '%s' "$*" | sed -E 's/.*--function-name ([^ ]+).*/\1/')";;
  *update-function-code*) fn=$(printf '%s' "$*" | sed -E 's/.*--function-name ([^ ]+).*/\1/'); zip=$(printf '%s' "$*" | sed -E 's/.*fileb:\/\/([^ ]+).*/\1/'); echo "$fn $zip" >> "$LOG"; [ "${AWS_FAIL_ON:-}" != "$fn" ];;
  *) :;;
esac
A
# curl: a code download writes a file; a status read answers STATUS; a header read names COMMIT.
cat > "$tmp/bin/curl" <<'C'
#!/usr/bin/env bash
args="$*"
case "$args" in
  *-sfL*) out=$(printf '%s' "$args" | sed -E 's/.*-o ([^ ]+).*/\1/'); echo old > "$out";;
  *"%{http_code}"*) printf '%s' "${STATUS:-401}";;
  *"-D -"*) printf 'HTTP/1.1 401\r\ntafs-commit: %s\r\n\r\n' "${COMMIT:-}";;
esac
C
chmod +x "$tmp/bin/aws" "$tmp/bin/curl"
run() { # run <env…> -- prints the deploys made, then the exit code
  ( cd "$tmp" && : > log && echo new > lambda.zip && env PATH="$tmp/bin:$PATH" LOG="$tmp/log" RUNTIME_DEPLOY_RETRY_S=0 GITHUB_SHA=abcdef0123456789 "$@" \
    bash "$script" eu-west-1 "fn-a fn-b" https://stream.test https://front.test >/dev/null 2>&1; echo "exit $?" >> log; tr '\n' ';' < log )
}

expect "a deploy that reads back names the commit: each function gets the new bundle once" \
  "fn-a lambda.zip;fn-b lambda.zip;exit 0;" "$(run COMMIT=abcdef012345 STATUS=401)"
expect "another commit read back: the previous code goes back on both" \
  "fn-a lambda.zip;fn-b lambda.zip;fn-a previous-fn-a.zip;fn-b previous-fn-b.zip;exit 1;" "$(run COMMIT=999999999999 STATUS=401)"
expect "a 5xx read back: the previous code goes back on both" \
  "fn-a lambda.zip;fn-b lambda.zip;fn-a previous-fn-a.zip;fn-b previous-fn-b.zip;exit 1;" "$(run COMMIT=abcdef012345 STATUS=502)"
expect "a deploy failing part-way: the previous code goes back" \
  "fn-a lambda.zip;fn-b lambda.zip;fn-a previous-fn-a.zip;fn-b previous-fn-b.zip;exit 1;" "$(run COMMIT=abcdef012345 STATUS=401 AWS_FAIL_ON=fn-b)"
# The test stack has no domain in front: its stream function's read-back is its only commit check.
alone() { # alone <env…> -- as run, with no front URL
  ( cd "$tmp" && : > log && echo new > lambda.zip && env PATH="$tmp/bin:$PATH" LOG="$tmp/log" RUNTIME_DEPLOY_RETRY_S=0 GITHUB_SHA=abcdef0123456789 "$@" \
    bash "$script" eu-west-1 "fn-a fn-b" https://stream.test >/dev/null 2>&1; echo "exit $?" >> log; tr '\n' ';' < log )
}
expect "no front URL, the stream names the commit: deployed" \
  "fn-a lambda.zip;fn-b lambda.zip;exit 0;" "$(alone COMMIT=abcdef012345 STATUS=401)"
expect "no front URL, the stream names another commit: the previous code goes back" \
  "fn-a lambda.zip;fn-b lambda.zip;fn-a previous-fn-a.zip;fn-b previous-fn-b.zip;exit 1;" "$(alone COMMIT=999999999999 STATUS=401)"
expect "no front URL, the stream names no commit: the previous code goes back" \
  "fn-a lambda.zip;fn-b lambda.zip;fn-a previous-fn-a.zip;fn-b previous-fn-b.zip;exit 1;" "$(alone COMMIT= STATUS=401)"
got=$( cd "$tmp" && : > log && env PATH="$tmp/bin:$PATH" LOG="$tmp/log" GITHUB_SHA=abc bash "$script" eu-west-1 "" https://stream.test >/dev/null 2>&1; echo "exit $? $(wc -l < log | tr -d ' ')" )
expect "no functions named: nothing deployed" "exit 1 0" "$got"

# The workflow: the test stack first, automatically; production after it, behind its environment; both through the script,
# with the bundle built once and handed on.
# A job's text is read whole before it's searched: `job | grep -q` ends the pipe at the first match, and with pipefail
# the job's own end was then the answer, a "no" for a line that is there.
job() { awk -v j="  $1:" '$0==j{f=1;next} f&&/^  [a-z-]+:$/{f=0} f' "$wf"; }
expect "deploy-test runs the script" yes "$(grep -q 'bash ../.github/runtime-deploy.sh' <<<"$(job deploy-test)" && echo yes || echo no)"
expect "deploy-test says whether it deployed, from its newest-commit check" yes "$(grep -qE "^      deployed: \\$\\{\\{ steps\\.newest\\.outputs\\.deploy \\}\\}$" <<<"$(job deploy-test)" && echo yes || echo no)"
expect "deploy-production runs only where deploy-test deployed" yes "$(grep -qE "^    if: needs\\.deploy-test\\.outputs\\.deployed == 'true'$" <<<"$(job deploy-production)" && echo yes || echo no)"
expect "deploy-production needs deploy-test" yes "$(grep -qE '^    needs: \[?deploy-test' <<<"$(job deploy-production)" && echo yes || echo no)"
expect "deploy-production waits on the production environment" yes "$(grep -qE '^    environment: production$' <<<"$(job deploy-production)" && echo yes || echo no)"
expect "deploy-production runs the script" yes "$(grep -q 'bash ../.github/runtime-deploy.sh' <<<"$(job deploy-production)" && echo yes || echo no)"
expect "deploy-production deploys the bundle deploy-test built" yes "$(grep -q 'actions/download-artifact' <<<"$(job deploy-production)" && grep -q 'actions/upload-artifact' <<<"$(job deploy-test)" && echo yes || echo no)"
expect "deploy-production checks main's newest commit again" yes "$(grep -q 'runtime-newest.sh' <<<"$(job deploy-production)" && echo yes || echo no)"
expect "no job deploys to production but deploy-production" 1 "$(grep -c 'cloud.tafs.kiff.dev' "$wf")"
[ "$fail" = 0 ] && echo "runtime-deploy: all pass" || exit 1
