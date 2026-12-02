#!/usr/bin/env bash
# The owner's go (upgrade-owner-go.sh): it holds for exactly the paths the owner decided, and each way of breaking it is
# refused, among them a changed definition source it doesn't name, which is held and named, never written.
set -euo pipefail
cd "$(dirname "$0")"
script=../upgrade-owner-go.sh
tmp=$(mktemp -d)
fails=0
sources="runtime/src/jobs.ts runtime/src/kiff-skill.ts runtime/skills runtime/src/cloud/tafdef.ts runtime/src/cloud/setupdef.ts"
printf 'runtime/skills/coach/lock.json\nruntime/skills/coach/usage-and-plans/4/SKILL.md\n' > "$tmp/plans"
printf 'runtime/skills/coach/lock.json\nruntime/skills/coach/usage-and-plans/4/SKILL.md\nruntime/src/jobs.ts\n' > "$tmp/plans-jobs"
: > "$tmp/none"
reason='The owner, 12:31 Paris, as relayed on the thread: "override the eval gate, upgrade all accounts now"'
plans="runtime/skills/coach/usage-and-plans/4 runtime/skills/coach/lock.json"
actor=dispatcher-a actors="dispatcher-a, dispatcher-b"
holds() { # name, expected line, then the script's arguments
  local name=$1 want=$2 got; shift 2
  if ! got=$(bash "$script" "$@" "$actor" "$actors" 2>&1); then echo "FAIL: refused ($name): $got"; fails=$((fails + 1)); return; fi
  grep -qF "$want" <<<"$got" || { echo "FAIL: the record ($name) lacks \"$want\": $got"; fails=$((fails + 1)); }
}
refused() { # why, then the script's arguments
  local why=$1 got; shift
  if got=$(bash "$script" "$@" "$actor" "$actors" 2>&1); then echo "FAIL: held ($why): $got"; fails=$((fails + 1)); return; fi
  grep -qF "$why" <<<"$got" || { echo "FAIL: refused for another reason ($why): $got"; fails=$((fails + 1)); }
}

holds "the decided paths" "written as decided: runtime/skills/coach/usage-and-plans/4/SKILL.md (owner_go_paths: runtime/skills/coach/usage-and-plans/4)" "$reason" "$plans" "" "$sources" "$tmp/plans"
holds "the reason and who dispatched are the record" "Owner's go, dispatched by dispatcher-a: $reason" "$reason" "$plans" "" "$sources" "$tmp/plans"
holds "a single source file" "written as decided: runtime/src/jobs.ts (owner_go_paths: runtime/src/jobs.ts)" "$reason" "$plans runtime/src/jobs.ts" "" "$sources" "$tmp/plans-jobs"
# Never a whole tree: the skills root, a group, or a skill with all its versions.
refused "wider than one skill version or one file" "$reason" "runtime/skills" "" "$sources" "$tmp/plans"
refused "wider than one skill version or one file" "$reason" "runtime/skills/coach" "" "$sources" "$tmp/plans"
refused "wider than one skill version or one file" "$reason" "runtime/skills/coach/usage-and-plans" "" "$sources" "$tmp/plans"
holds "nothing changed" "No definition source changed" "$reason" "$plans" "" "$sources" "$tmp/none"
# A changed source the owner didn't name is held, and named: nothing unmeasured and undecided ships.
refused "not in owner_go_paths, so nothing is written: runtime/src/jobs.ts" "$reason" "$plans" "" "$sources" "$tmp/plans-jobs"
# A path that only starts like a listed one isn't under it.
printf 'runtime/skills/coach/usage-and-plans/40/SKILL.md\n' > "$tmp/forty"
refused "not in owner_go_paths, so nothing is written: runtime/skills/coach/usage-and-plans/40/SKILL.md" "$reason" "$plans" "" "$sources" "$tmp/forty"
# Alone: never beside another override.
refused "owner_go goes alone" "$reason" "$plans" "44204192951" "$sources" "$tmp/plans"
refused "owner_go goes alone" "$reason" "$plans" "1 2 - why" "$sources" "$tmp/plans"
# A reason, and a short one.
refused "quoting the owner's decision" "   " "$plans" "" "$sources" "$tmp/plans"
refused "300 characters at most" "$(printf 'x%.0s' $(seq 301))" "$plans" "" "$sources" "$tmp/plans"
# The decision rides on the run: the owner's words in quotes, and their time.
refused "quotes the owner's decision" "The owner said at 12:31 to upgrade everything" "$plans" "" "$sources" "$tmp/plans"
refused "quotes the owner's decision" 'The owner, 12:31: "yes"' "$plans" "" "$sources" "$tmp/plans"
refused "names the time" 'The owner: "override the eval gate, upgrade all accounts now"' "$plans" "" "$sources" "$tmp/plans"
refused "names the time" 'The owner, 25:31: "override the eval gate, upgrade all accounts now"' "$plans" "" "$sources" "$tmp/plans"
# Paths, each a definition source.
refused "names the definition sources" "$reason" "" "" "$sources" "$tmp/plans"
refused "isn't a definition source" "$reason" "$plans runtime/src/cloud/handler.ts" "" "$sources" "$tmp/plans"
refused "isn't a repository path" "$reason" "runtime/skills/../src" "" "$sources" "$tmp/plans"
refused "isn't a repository path" "$reason" "/runtime/skills" "" "$sources" "$tmp/plans"
refused "isn't a repository path" "$reason" 'runtime/skills;rm' "" "$sources" "$tmp/plans"

# Only a login OWNER_GO_ACTORS names dispatches a go; with none named, no one does.
actor=someone-else refused "only a login in the OWNER_GO_ACTORS" "$reason" "$plans" "" "$sources" "$tmp/plans"
actor=dispatcher-a actors="" refused "only a login in the OWNER_GO_ACTORS" "$reason" "$plans" "" "$sources" "$tmp/plans"
actor="" actors="dispatcher-a" refused "only a login in the OWNER_GO_ACTORS" "$reason" "$plans" "" "$sources" "$tmp/plans"
actor=dispatcher actors="dispatcher-a" refused "only a login in the OWNER_GO_ACTORS" "$reason" "$plans" "" "$sources" "$tmp/plans"
actor=dispatcher-b
holds "a second allowed login" "Owner's go, dispatched by dispatcher-b:" "$reason" "$plans" "" "$sources" "$tmp/plans"
actor=dispatcher-a

if [ "$fails" -gt 0 ]; then echo "$fails failed"; exit 1; fi
echo "upgrade-owner-go: every case holds"
