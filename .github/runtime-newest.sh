#!/usr/bin/env bash
# runtime-newest.sh <commit> <main> [workflow]
#
# Says whether <commit> may deploy tafs cloud: it may when no commit on <main>
# after it touches a path the workflow's push trigger lists. Deploys run one at
# a time, but not in the order their tests finish, so an older run reaching the
# deploy queue last would otherwise put older code back live and still pass.
# A newer commit that touches those paths has its own run, which deploys this
# commit's changes too; a newer commit that touches none of them (docs, the
# apps) starts no run, so it doesn't hold this one back.
#
# Prints "deploy", or "skip: <why>" and exits 0 either way; exits 2 when it
# can't tell (a missing commit, no paths), so the caller stops rather than
# guessing.
set -euo pipefail

commit=${1:?commit}
main=${2:?main}
wf=${3:-.github/workflows/runtime.yml}

# The push trigger's paths: the one line `paths: [...]` under `push:`.
paths=()
while IFS= read -r p; do paths+=("$p"); done < <(
  awk '/^  push:/{on=1; next} on && /^  [a-z_]+:/{on=0} on && /paths:/{print; exit}' "$wf" |
    grep -oE '"[^"]+"' | tr -d '"'
)
if [ ${#paths[@]} -eq 0 ]; then
  echo "no push paths in $wf" >&2
  exit 2
fi

for ref in "$commit" "$main"; do
  if ! git rev-parse --quiet --verify "$ref^{commit}" >/dev/null; then
    echo "$ref isn't a commit here" >&2
    exit 2
  fi
done

if ! git merge-base --is-ancestor "$commit" "$main"; then
  echo "skip: ${commit:0:12} isn't on main"
  exit 0
fi

newer=$(git rev-list -1 "$commit..$main" -- "${paths[@]}")
if [ -n "$newer" ]; then
  echo "skip: main has ${newer:0:12}, a newer commit for these paths; its own run deploys it"
else
  echo deploy
fi
