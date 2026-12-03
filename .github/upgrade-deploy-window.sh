#!/usr/bin/env bash
# The commits a service could have deployed after START up to END, one full sha per line, for a judged mixed Eval
# (.github/upgrade-mixed-judged.sh). Fails when END doesn't descend from START, or the window can't be read.
#   tafs-cloud  this checkout of kiff/tafs: main's first-parent commits in the window that touch runtime.yml's push
#               paths, the ones a push deploys (read from runtime.yml itself, so the two can't drift)
#   planque     kiff/planque, every commit in the window (GitHub's compare; GH_TOKEN)
#   agents      kiff/agents, the same
#   upgrade-deploy-window.sh SERVICE START END
set -euo pipefail
service=$1 start=$2 end=$3
[[ "$start" =~ ^[0-9a-f]{7,40}$ && "$end" =~ ^[0-9a-f]{7,40}$ ]] || { echo "START and END are commits" >&2; exit 2; }
case "$service" in
tafs-cloud)
  root=$(git rev-parse --show-toplevel)
  a=$(git rev-parse --verify "$start^{commit}") b=$(git rev-parse --verify "$end^{commit}")
  git merge-base --is-ancestor "$a" "$b" || { echo "$end doesn't descend from $start" >&2; exit 1; }
  paths=$(awk '/^  push:/ { p = 1; next } p && /^    paths:/ { print; exit } p && /^  [a-z]/ { exit }' "$root/.github/workflows/runtime.yml" |
    sed -E 's/^ *paths: *\[//; s/\] *$//' | tr ',' '\n' | sed -E 's/^ *"//; s/" *$//' | grep . || true)
  [ -n "$paths" ] || { echo "runtime.yml's push paths can't be read" >&2; exit 1; }
  mapfile -t specs < <(sed 's/^/:(glob)/' <<<"$paths")
  git log --first-parent --format=%H "$a..$b" -- "${specs[@]}"
  ;;
planque | agents)
  gh api "repos/kiff/$service/compare/$start...$end" --jq 'if .status != "ahead" then error("\(.status), not ahead")
      elif .total_commits != (.commits | length) then error("more commits than one read lists") else .commits[].sha end'
  ;;
*) echo "unknown service $service" >&2; exit 2 ;;
esac
