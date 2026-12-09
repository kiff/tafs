#!/usr/bin/env bash
# upgrade-override.sh RUNS BASE_STEPS BASE_LOG CHECK_LOG CHECK_STEPS TOUCHED_LOG TOUCHED_STEPS SUITES CHANGED
#
# The owner's override for the Upgrade (upgrade.yml, input owner_override): a
# named owner decision on the thread lets a full Eval that failed in one step
# count, once later runs passed that step and what changed since. It holds
# only when:
#   - the later runs (the check, and the touched run if any) are newer than the
#     base and at the agents commit the Upgrade reads its definitions from:
#     RUNS has one "role id created_at agents_sha" line each for base, check,
#     touched (when there's one) and shipped (that commit, id and time "-");
#   - the base run was a full run of every suite (no override, no run of some
#     suites), not mixed (its "deployed: unchanged" line: tafs cloud, planque
#     and agents the same at its start and end), and exactly one of its steps
#     failed;
#   - the check run ran that step's whole suite at the bar's repeat (1: every
#     suite of the Eval runs once, as kiff/agents' eval.yml sets it), on the
#     shipped model, and every one of its steps passed. Another repeat never
#     counts, more runs included: kiff/agents holds a quality check on most of
#     a suite's runs, so a pass at 3 may hold a miss, and the bar is never
#     averaged;
#   - every other suite the definitions changed between the base and the check
#     touch passed every step, in the check or in the touched run (TOUCHED_*,
#     empty files when there's none): a run on the shipped model at the
#     bar's repeat too. CHANGED lists
#     those paths in kiff/tafs, mapped as kiff/agents maps them (SUITES, its
#     eval/suites.json at the check run's commit: a path's first matching
#     prefix, and one that matches none touches every suite);
#   - in each later run, every other step passed or was skipped, but for its
#     own "A run of some suites counts only on earlier passes", which a run of
#     some suites ends red when nothing carries or at another repeat than the bar's, and
#     for a step another later run passed (a case one run couldn't grade, run
#     again alone).
#
# There may be more than one touched run: TOUCHED_LOG and TOUCHED_STEPS then
# list their files, comma-separated, in the order of RUNS' "touched" lines.
#
# STEPS files are the jobs' steps from the API, one "number conclusion name"
# per line; the LOGs are the jobs' logs as GitHub serves them. Exits 0 when
# the override holds, printing the failed step's name, then the record's line
# on the touched suites; 1 with the reason.
set -euo pipefail
runs=$1 base=$2 baselog=$3 log=$4 check=$5 tlogs=$6 tsteps=$7 suites=$8 changed=$9
# The touched runs given: those whose steps file isn't empty, in order.
tlog_a=() tstep_a=()
IFS=, read -ra _l <<<"$tlogs"; IFS=, read -ra _s <<<"$tsteps"
for i in "${!_s[@]}"; do
  [ -s "${_s[$i]}" ] || continue
  tstep_a+=("${_s[$i]}"); tlog_a+=("${_l[$i]:-}")
done
# Each touched run in RUNS has its steps: tfield's i-th "touched" line is tstep_a's i-th file. A touched run with an
# empty steps file would shift every one after it, so it's refused, never skipped: with touched runs, the files given
# and the non-empty ones are as many as the touched lines; with none, no steps file holds anything.
nt=$(grep -c '^touched ' "$runs" || true)
{ [ "$nt" = 0 ] && [ "${#tstep_a[@]}" = 0 ]; } || { [ "$nt" != 0 ] && [ "${#_s[@]}" = "$nt" ] && [ "${#tstep_a[@]}" = "$nt" ]; } \
  || { echo "::error::The owner's override doesn't hold: the touched runs and their steps don't line up"; exit 1; }
carry="A run of some suites counts only on earlier passes"
over="An override doesn't count for the Upgrade gate"

refuse() { echo "::error::The owner's override doesn't hold: $1"; exit 1; }
own() { grep -vE '^[0-9]+ [a-z_]+ (Set up job|Post .*|Complete job)$' "$1" || true; }
named() { cut -d' ' -f3- <<<"$1"; }
passed() { grep -qxF "success $2" <(cut -d' ' -f2- "$1"); }
# The bar's repeat: every suite of the Eval runs once (kiff/agents' eval.yml, its repeat and "Can this run open the
# gate?"). Said once, here.
bar=1
# How many times each suite in a log ran, one number a line, in the order the steps ran. Each step's part of the log
# starts at its "##[group]Run" line; its go run line is that header, or among the body's ESC[36;1m lines when its script
# starts with a check. Its -repeat is a number, or "$REPEAT" or "$QUALITY_REPEAT", read from that step's env as its part
# of the log has it (kiff/agents' eval.yml passes the input through env, never into a script). A form that can't be read
# as a whole number from 1 prints "? <form>", for the caller to refuse: never guessed.
repeats() {
  local parts f g r v q
  parts=$(mktemp -d)
  sed -E 's/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z //' "$1" | awk -v dir="$parts" '/^##\[group\]Run /{n++} n>0 {print > (dir "/" n)}'
  for f in $(find "$parts" -type f -printf '%f\n' | sort -n); do
    f=$parts/$f
    g=$(grep -E '^(##\[group\]Run |.?\[36;1m)go run \./cmd/(e2e|eval) ' "$f" | head -1 || true)
    r=$(grep -oE -- '-repeat "[^"]*"' <<<"$g" | head -1 || true)
    if [ -z "$r" ]; then
      # A go run with no -repeat runs no suite (the sweep, the seed's close); one whose -repeat isn't quoted can't be read.
      ! grep -qE -- '(^| )-repeat( |=|$)' <<<"$g" || echo "? $(grep -oE -- '-repeat[ =][^ ]*' <<<"$g" | head -1)"
      continue
    fi
    v=${r#-repeat \"} v=${v%\"}
    case $v in
      '$REPEAT' | '$QUALITY_REPEAT') q=$(grep -m1 -E "^  ${v#\$}: " "$f" | sed -E "s/^  ${v#\$}: //" || true) ;;
      *) q=$v ;;
    esac
    if [[ "$q" =~ ^[1-9][0-9]*$ ]]; then echo "$q"; else echo "? $r"; fi
  done
}
# Why the run in role $2 isn't at the bar, from its log ($1): a form it can't read, a log with no suite run, or a step
# at another repeat; nothing when every suite in it ran at the bar's repeat. The caller refuses what it prints (a
# refusal inside $(…) would leave only that subshell).
off_bar() {
  local r
  r=$(repeats "$1")
  if [ -z "$r" ]; then echo "the $2 run's log shows no suite run"
  elif grep -q '^?' <<<"$r"; then echo "the $2 run's repeat can't be read: $(grep -m1 '^?' <<<"$r" | cut -c3-)"
  elif grep -vqx "$bar" <<<"$r"; then echo "the $2 run ran at repeat $(grep -vx "$bar" <<<"$r" | head -1), not the bar's $bar"
  fi
}
# The later runs' steps files: the check, then each touched run.
later_files() { echo "$check"; for f in "${tstep_a[@]}"; do echo "$f"; done; }
# A later run: on the shipped model, no job failure, nothing red but its own carry step, or a step another later run
# passed.
later() {
  local steps=$1 what=$2 others name f ok left=""
  grep -E '^[0-9]+ failure (Set up job|Post .*|Complete job)$' "$steps" >/dev/null && refuse "the $what run failed outside its steps"
  grep -qxF "skipped $over" <(cut -d' ' -f2- "$steps") || refuse "the $what run overrode the model or effort"
  others=$(own "$steps" | grep -vE '^[0-9]+ (success|skipped) ' | grep -vE "^[0-9]+ [a-z_]+ ${carry}\$" || true)
  while IFS= read -r line; do
    [ -n "$line" ] || continue
    name=$(named "$line") ok=""
    while IFS= read -r f; do [ "$f" != "$steps" ] && passed "$f" "$name" && ok=1; done < <(later_files)
    [ -n "$ok" ] || left="$left${left:+;}$name"
  done <<<"$others"
  [ -z "$left" ] || refuse "the $what run failed: $left"
}

# The runs: the later ones newer than the base, at the commit the Upgrade ships from.
field() { awk -v r="$1" -v n="$2" '$1 == r { print $n }' "$runs"; }
# The i-th touched run's field n (RUNS may hold several "touched" lines, in order).
tfield() { awk -v i="$1" -v n="$2" '$1 == "touched" { k++; if (k == i) print $n }' "$runs"; }
newer() {
  local role=$1 id=$2 created=$3 sha=$4
  [ -n "$id" ] || refuse "the $role run isn't named"
  [[ "$(field base 3)" < "$created" ]] || refuse "the $role run isn't newer than the base"
  [ "$sha" = "$(field shipped 4)" ] || refuse "the $role run isn't at the agents commit the Upgrade ships from ($(field shipped 4 | cut -c1-12))"
}
newer check "$(field check 2)" "$(field check 3)" "$(field check 4)"
for i in "${!tstep_a[@]}"; do newer touched "$(tfield $((i + 1)) 2)" "$(tfield $((i + 1)) 3)" "$(tfield $((i + 1)) 4)"; done

# The base.
grep -E '^[0-9]+ failure (Set up job|Post .*|Complete job)$' "$base" >/dev/null && refuse "the base run failed outside its steps"
for step in "$over" "$carry"; do
  grep -qxF "skipped $step" <(cut -d' ' -f2- "$base") || refuse "the base run isn't a full run of every suite on the shipped model (\"$step\" ran)"
done
sed -E 's/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z //' "$baselog" | grep -qxF "deployed: unchanged" \
  || refuse "the base run is mixed: a service was deployed during it, or its log doesn't say"
failed=$(own "$base" | grep -vE '^[0-9]+ (success|skipped) ' || true)
[ "$(grep -c . <<<"$failed" || true)" = 1 ] || refuse "the base run must have failed in exactly one step, not: $(named "$failed" | paste -sd ';' -)"
step=$(named "$failed")
suite=$(jq -r --arg s "$step" '[.suites | to_entries[] | select(.value.steps | index($s)) | .key][0] // empty' "$suites")
[ -n "$suite" ] || refuse "\"$step\" is in no suite"

# The check: that step's whole suite, at the bar's repeat.
later "$check" check
why=$(off_bar "$log" check)
[ -z "$why" ] || refuse "$why"
while IFS= read -r name; do
  passed "$check" "$name" || refuse "\"$name\" (suite $suite) didn't pass in the check run"
done < <(jq -r --arg s "$suite" '.suites[$s].steps[]' "$suites")

# The touched runs, when there are any, at the bar's repeat too.
for i in "${!tstep_a[@]}"; do
  later "${tstep_a[$i]}" touched
  why=$(off_bar "${tlog_a[$i]}" touched)
  [ -z "$why" ] || refuse "$why"
done

# Every suite the changed definitions touch passed every step, in one run or the other.
touched_suites=$(jq -r --rawfile ch "$changed" '(.paths["kiff/tafs"] // []) as $rules
  | [($ch | split("\n") | map(select(length > 0)))[] as $p | ([$rules[] | select(. as $r | $p | startswith($r.prefix))][0])
     | if . == null then "*" else .suites[] end] | unique | .[]' "$suites") || refuse "the suites' map can't be read"
grep -qxF '*' <<<"$touched_suites" && touched_suites=$(jq -r '.suites | keys[]' "$suites")
others=""
for t in $touched_suites; do
  [ "$t" = "$suite" ] && continue
  others="$others $t"
  while IFS= read -r name; do
    [ -n "$name" ] || continue
    ok=""
    while IFS= read -r f; do passed "$f" "$name" && ok=1; done < <(later_files)
    [ -n "$ok" ] \
      || refuse "the definitions changed since the base touch suite $t, and no later run passed \"$name\""
  done < <(jq -r --arg s "$t" '.suites[$s].steps[]?' "$suites")
done
echo "$step"
if [ -n "$others" ]; then
  echo "suite $suite at repeat $bar (Eval $(field check 2)); touched suites${others} at repeat $bar (Eval $(awk '$1 == "touched" { print $2 }' "$runs" | paste -sd, -))"
else
  echo "suite $suite at repeat $bar (Eval $(field check 2)); no other suite touched"
fi
