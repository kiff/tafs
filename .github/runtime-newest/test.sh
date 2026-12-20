#!/usr/bin/env bash
# Tests .github/runtime-newest.sh against a small history built here, and
# checks the deploy job runs it before any AWS step.
set -euo pipefail
here=$(cd "$(dirname "$0")/../.." && pwd)
script=$here/.github/runtime-newest.sh
wf=$here/.github/workflows/runtime.yml
fail=0
expect() { # expect <name> <want> <got>
  if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: want '$2', got '$3'"; fail=1; fi
}

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
git init -q -b main .
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t
mkdir -p .github/workflows runtime/src docs
cp "$wf" .github/workflows/runtime.yml
commit() { # commit <file> → prints the new commit
  mkdir -p "$(dirname "$1")"; echo "$RANDOM" >> "$1"; git add -A; git commit -q -m "$1"; git rev-parse HEAD
}
first=$(commit runtime/src/a.ts)
docs=$(commit docs/readme.md)
expect "a later commit outside the paths doesn't hold a deploy back" deploy "$(bash "$script" "$first" main)"
expect "main's head deploys" deploy "$(bash "$script" "$docs" main)"

fix=$(commit runtime/src/b.ts)
expect "an older commit doesn't deploy over a newer runtime one" \
  "skip: main has ${fix:0:12}, a newer commit for these paths; its own run deploys it" "$(bash "$script" "$first" main)"
expect "the newer one deploys" deploy "$(bash "$script" "$fix" main)"

words=$(commit docs/languages.md)
expect "a file outside runtime/ that the push paths list counts as newer" \
  "skip: main has ${words:0:12}, a newer commit for these paths; its own run deploys it" "$(bash "$script" "$fix" main)"

deep=$(commit runtime/src/cloud/deep/c.ts)
expect "a deep path under runtime/** counts" \
  "skip: main has ${deep:0:12}, a newer commit for these paths; its own run deploys it" "$(bash "$script" "$words" main)"

git checkout -q -b side "$first"
side=$(commit runtime/src/side.ts)
git checkout -q main
expect "a commit that isn't on main doesn't deploy" "skip: ${side:0:12} isn't on main" "$(bash "$script" "$side" main)"

set +e
bash "$script" 0123456789abcdef0123456789abcdef01234567 main >/dev/null 2>&1
expect "an unknown commit stops with 2" 2 "$?"
printf 'on:\n  pull_request:\n' > nopaths.yml
bash "$script" "$deep" main nopaths.yml >/dev/null 2>&1
expect "a workflow with no push paths stops with 2" 2 "$?"
set -e

# Each deploy job (the test stack's, then production's) runs the check after it checks out full history and before AWS
# credentials; each job is read alone, up to the next job.
check_name="- name: Only main's newest runtime commit deploys"
for name in deploy-test deploy-production; do
  job=$(awk -v j="  $name:" '$0==j{on=1; print; next} on && /^  [a-z][a-z-]*:$/{exit} on' "$wf")
  if [ -z "$job" ]; then echo "FAIL the $name job is missing"; fail=1; continue; fi
  line() { grep -nF "$1" <<<"$job" | head -1 | cut -d: -f1 || true; }
  check=$(line 'runtime-newest.sh')
  creds=$(line 'configure-aws-credentials')
  depth=$(line 'fetch-depth: 0')
  if [ -n "$check" ] && [ -n "$creds" ] && [ -n "$depth" ] && [ "$depth" -lt "$check" ] && [ "$check" -lt "$creds" ]; then
    echo "ok   $name checks before its AWS credentials"
  else
    echo "FAIL $name must check out full history, run runtime-newest.sh, then take AWS credentials"; fail=1
  fi
  # Every step after the check carries its gate: a step without it would still run when the check skips the deploy.
  gates=$(awk -v mark="$check_name" '
    function flush(  a) {
      if (blk == "") return
      if (after) { n++; if (blk !~ /\n        if: steps[.]newest[.]outputs[.]deploy == .true.(\n|$)/) { split(blk, a, "\n"); print "ungated: " a[1] } }
      if (index(blk, mark)) after = 1
      blk = ""
    }
    /^      - / { flush(); blk = $0; next }
    blk != "" { blk = blk "\n" $0 }
    END { flush(); print "after: " n + 0 }' <<<"$job")
  after=$(sed -n 's/^after: //p' <<<"$gates")
  if ! grep -q '^ungated: ' <<<"$gates" && [ "$after" -ge 2 ]; then
    echo "ok   $name: all $after steps after the check carry its gate"
  else
    echo "FAIL $name: every step after the check needs its gate:"; grep '^ungated: ' <<<"$gates" | sed 's/^/       /' || true; fail=1
  fi
  if grep -qE '^      queue: max$' <<<"$job"; then
    echo "ok   $name: waiting deploys keep their place (queue: max)"
  else
    echo "FAIL $name's concurrency needs queue: max, or a later older run cancels the newest one waiting"; fail=1
  fi
done
for p in '.github/runtime-newest.sh' '.github/runtime-newest/**'; do
  n=$(grep -cF "\"$p\"" "$wf" || true)
  expect "the push and pull request paths both list $p" 2 "$n"
done

exit $fail
