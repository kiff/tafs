#!/bin/bash
# The cases ci/pc-ci/job-started.sh must decide, run before it's installed on the PC: bash ci/pc-ci/test.sh [hook].
# Needs bash and jq, as the hook does. Prints one line per case; exits 1 if any case decides wrongly.
set -u
hook=${1:-$(dirname "$0")/job-started.sh}
ev=$(mktemp)
trap 'rm -f "$ev"' EXIT
fail=0
mk() { printf '{"pull_request":{"head":{"repo":{"full_name":"%s"}},"user":{"login":"%s"}}}' "$1" "$2" > "$ev"; }
run() {
  want=$1; shift
  out=$(env -i PATH=/usr/bin:/bin GITHUB_REPOSITORY=kiff/tafs GITHUB_WORKFLOW_REF=kiff/tafs/.github/workflows/android.yml@refs/pull/1/merge \
    GITHUB_EVENT_PATH="$ev" GITHUB_ACTOR=someone GITHUB_TRIGGERING_ACTOR=someone "$@" bash "$hook" 2>&1)
  if [ $? -eq 0 ]; then got=accept; else got=refuse; fi
  if [ "$got" = "$want" ]; then echo "ok   $want: $*"; else echo "FAIL want $want, got $got: $* :: $out"; fail=1; fi
}
mk kiff/tafs someone
run accept GITHUB_EVENT_NAME=pull_request GITHUB_JOB=test
run accept GITHUB_EVENT_NAME=pull_request GITHUB_JOB=release-build
run refuse GITHUB_EVENT_NAME=pull_request GITHUB_JOB=release
run refuse GITHUB_EVENT_NAME=pull_request GITHUB_JOB=ui-shard
run refuse GITHUB_EVENT_NAME=pull_request GITHUB_JOB=release-start
run refuse GITHUB_EVENT_NAME=push GITHUB_JOB=test
run refuse GITHUB_EVENT_NAME=push GITHUB_JOB=release-build
run refuse GITHUB_EVENT_NAME=workflow_dispatch GITHUB_JOB=release-build
run refuse GITHUB_EVENT_NAME=pull_request GITHUB_JOB=release-build GITHUB_REPOSITORY=someone/tafs
run refuse GITHUB_EVENT_NAME=pull_request GITHUB_JOB=release-build GITHUB_WORKFLOW_REF=kiff/tafs/.github/workflows/ios.yml@x
run refuse GITHUB_EVENT_NAME=pull_request GITHUB_JOB=release-build GITHUB_ACTOR='dependabot[bot]'
mk someone/fork someone
run refuse GITHUB_EVENT_NAME=pull_request GITHUB_JOB=release-build
mk kiff/tafs 'dependabot[bot]'
run refuse GITHUB_EVENT_NAME=pull_request GITHUB_JOB=test
# Each refusal has its own case, so dropping any one of them fails here (each was a surviving plant without it). These also
# check the refusal's reason, so a case pins the line that refuses, not some later failure that refuses too (a missing event
# file would still be refused by jq failing under set -e).
runsay() {
  said=$1; shift
  run "$@"
  case "$out" in *"$said"*) ;; *) echo "FAIL want \"$said\" in: $out"; fail=1 ;; esac
}
mk kiff/tafs someone
# Dependabot re-running someone's job: the triggering actor, not the actor.
runsay "a job Dependabot started" refuse GITHUB_EVENT_NAME=pull_request GITHUB_JOB=test GITHUB_TRIGGERING_ACTOR='dependabot[bot]'
# No event file to read the pull request's head and author from.
runsay "no event file" refuse GITHUB_EVENT_NAME=pull_request GITHUB_JOB=test GITHUB_EVENT_PATH=/nonexistent/event.json
# A pull request whose author can't be read.
mk kiff/tafs ''
runsay "a pull request by an unknown author" refuse GITHUB_EVENT_NAME=pull_request GITHUB_JOB=test
exit $fail
