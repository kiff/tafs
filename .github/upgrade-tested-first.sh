#!/usr/bin/env bash
# Whether the test stack ran these definitions first: Upgrade writes each running taf's definition from what tafs cloud now
# runs, so before a real write the test stack's commit (its tafs-commit header) must hold the same definition sources as
# this checkout, the ones the gate approved. A test stack that names no commit, one this checkout doesn't hold, or one
# whose definitions differ refuses: nothing is written. Every Coach skill version goes to the test stack first.
# usage: upgrade-tested-first.sh <test stack url> <definition source>...
set -euo pipefail
url=${1:-}
shift || true
url=${url%/}
[ -n "$url" ] || { echo "::error::the test stack's URL (TAFS_TEST_URL) isn't set, so whether it ran these definitions is unknown: nothing is written"; exit 1; }
[ "$#" -gt 0 ] || { echo "::error::no definition sources were named: nothing is written"; exit 1; }
tested=$(curl -sS -o /dev/null -D - --max-time 20 "$url/v1/recipes" | tr -d '\r' | awk -F': ' 'tolower($1)=="tafs-commit"{print $2}' || true)
[[ "$tested" =~ ^[0-9a-f]{7,40}$ ]] || { echo "::error::the test stack named no tafs-commit, so whether it ran these definitions is unknown: nothing is written"; exit 1; }
git cat-file -e "$tested^{commit}" 2>/dev/null || { echo "::error::the test stack runs $tested, which this checkout doesn't hold: nothing is written"; exit 1; }
if ! git diff --quiet "$tested" HEAD -- "$@"; then
  echo "::error::the test stack runs ${tested:0:12}, whose definitions differ from the ones approved: they haven't run there first, so nothing is written. Run again once the test stack has them."
  git diff --stat "$tested" HEAD -- "$@" || true
  exit 1
fi
echo "the test stack runs ${tested:0:12}: these definitions ran there first."
