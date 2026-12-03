#!/usr/bin/env bash
# The owner's go (upgrade.yml's owner_go): the owner's decision on the thread, quoted with its time in the reason, lets the Upgrade
# write definitions the latest Eval didn't measure. Its reach is exactly what was decided and no wider: every definition
# source changed since the measured ref must be one of the paths it names, or nothing is written and the rest are named.
#
#   upgrade-owner-go.sh <owner_go> <owner_go_paths> <others> <sources> <changed.paths> <actor> <allowed actors>
#
# <others> is the other overrides' inputs joined (rule_b_run, owner_override, eval_report_only, mixed_judged): owner_go goes alone.
# <sources> the definition sources (space-separated), <changed.paths> the paths changed since the measured ref, one a line.
# <actor> is who dispatched the run, <allowed actors> the OWNER_GO_ACTORS repository variable: the logins allowed to
# dispatch a go, set once by the owner. Empty, no one may.
# Prints the record (the reason, then each changed path and the listed path that covers it); exits 1 with why otherwise.
set -euo pipefail
reason=$1 paths=$2 others=$3 sources=$4 changed=$5 actor=${6:-} actors=${7:-}
fail() { echo "owner_go: $*" >&2; exit 1; }
# Who may dispatch it: a login the OWNER_GO_ACTORS variable names, and no other.
allowed=false
for a in ${actors//,/ }; do [ -n "$actor" ] && [ "$a" = "$actor" ] && allowed=true; done
$allowed || fail "only a login in the OWNER_GO_ACTORS repository variable may dispatch owner_go, and this one isn't"
[ -z "$others" ] || fail "owner_go goes alone, without rule_b_run, owner_override, eval_report_only or mixed_judged"
reason=$(printf '%s' "$reason" | tr -s '[:space:]' ' ' | sed -E 's/^ //; s/ $//')
[ -n "$reason" ] || fail "owner_go is the reason, quoting the owner's decision on the thread"
[ "${#reason}" -le 300 ] || fail "owner_go's reason is 300 characters at most"
# The decision itself rides on the run: the owner's words, quoted, and when they said them.
[[ "$reason" =~ \"[^\"]{8,}\" ]] || fail "owner_go quotes the owner's decision in double quotes, as relayed on the thread"
[[ "$reason" =~ (^|[^0-9])([01][0-9]|2[0-3]):[0-5][0-9]([^0-9]|$) ]] || fail "owner_go names the time of the owner's decision (HH:MM)"
read -r -a listed <<<"$paths"
[ "${#listed[@]}" -gt 0 ] || fail "owner_go_paths names the definition sources the owner decided to roll out"
for p in "${listed[@]}"; do
  [[ "$p" =~ ^[A-Za-z0-9._/@-]+$ && "$p" != *..* && "$p" != /* ]] || fail "owner_go_paths: \"$p\" isn't a repository path"
  inside=false
  for s in $sources; do
    if [ "$p" = "$s" ] || [[ "$p" == "$s"/* ]]; then inside=true; fi
  done
  $inside || fail "owner_go_paths: $p isn't a definition source ($sources)"
  # Never a whole tree: under the skills, only one skill's version directory or a single file, so the scope is as narrow
  # as what was decided, whoever types it.
  if [ "$p" = runtime/skills ] || { [[ "$p" == runtime/skills/* ]] && ! [[ "${p%/}" =~ ^runtime/skills/[^/]+/[^/]+/[0-9]+$ || "$p" =~ \.[a-z]+$ ]]; }; then
    fail "owner_go_paths: $p is wider than one skill version or one file"
  fi
done
# A listed path covers itself and, as a directory, what's under it.
covers() { local f=$1 p; for p in "${listed[@]}"; do p=${p%/}; if [ "$f" = "$p" ] || [[ "$f" == "$p"/* ]]; then echo "$p"; return 0; fi; done; return 1; }
held=()
record=()
while IFS= read -r f; do
  [ -n "$f" ] || continue
  if by=$(covers "$f"); then record+=("$f (owner_go_paths: $by)"); else held+=("$f"); fi
done < "$changed"
if [ "${#held[@]}" -gt 0 ]; then
  fail "changed since the measured ref but not in owner_go_paths, so nothing is written: ${held[*]}"
fi
echo "Owner's go, dispatched by $actor: $reason"
if [ "${#record[@]}" -eq 0 ]; then echo "No definition source changed since the measured ref."; fi
for r in "${record[@]}"; do echo "written as decided: $r"; done
