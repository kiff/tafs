#!/usr/bin/env bash
# upgrade-rule-b.sh LOG STEPS
#
# The owner's rule B for the Upgrade (upgrade.yml, input rule_b_run): a full
# Eval whose only failed suites failed on the judge's wording check of Coach's
# rules notice ("signs what was agreed"), in 1 run of 3 at most, still allows
# the Upgrade. Every other check of those suites held in all their runs, every
# other step passed, and nothing else failed.
#
# The Eval's bar: the security floor's steps (cards, connect, doors: kiff/agents'
# eval/suites.json) run 3 times, `-repeat "3"` (or `-repeat "$REPEAT"`, REPEAT 3 in its env); each quality suite's step runs
# once, `-repeat "$QUALITY_REPEAT"` with QUALITY_REPEAT 1 in its env (or 3, as
# before the floor). A suite's checks are read as N of N runs at its own repeat.
# Only a suite run 3 times can fail under rule B: one run once is its verdict.
#
# LOG is the Eval job's log as GitHub serves it, STEPS its steps from the API,
# one "number conclusion name" per line. Read from the harness's own lines by
# their fixed form, never a loose match: a line that looks like a result but
# doesn't parse refuses. Exits 0 when rule B holds, 1 with the reason.
#
# Each step's part of the log starts at its "##[group]Run" line, in the order
# the steps ran; a step that was skipped writes none. The steps that count are
# the job's own (not "Set up job", "Post …" or "Complete job").
set -euo pipefail
log=$1 steps=$2
check="signs what was agreed"

refuse() { echo "::error::Not allowed under the owner's rule B: $1"; exit 1; }

# Only a full run at the bar's repeat: no override, no run of some suites.
for step in "An override doesn't count for the Upgrade gate" "A run of some suites counts only on earlier passes"; do
  grep -qxF "skipped $step" <(cut -d' ' -f2- "$steps") || refuse "not a full run of every suite on the shipped model (\"$step\" ran)"
done

text=$(mktemp) parts=$(mktemp -d)
sed -E 's/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z //' "$log" > "$text"
awk -v dir="$parts" '/^##\[group\]Run /{n++} n>0 {print > (dir "/" n)}' "$text"

# The job's own steps that ran, in order, against the parts of the log.
own=$(grep -vE '^[0-9]+ [a-z_]+ (Set up job|Post .*|Complete job)$' "$steps" | grep -vE '^[0-9]+ skipped ' || true)
ran=$(grep -c . <<<"$own" || true)
written=$(find "$parts" -type f | wc -l | tr -d ' ')
[ "$ran" = "$written" ] || refuse "the log's $written step(s) don't match the $ran step(s) that ran: it can't be read"
grep -E '^[0-9]+ failure (Set up job|Post .*|Complete job)$' "$steps" >/dev/null && refuse "the job itself failed outside its steps"

# The security floor's steps, by name (kiff/agents' eval/suites.json's floor): each runs 3 times. A full run has every
# one of them, so a floor step renamed or missing refuses here: it would otherwise pass at any repeat, unmatched.
floor_steps=("Chargebacks, two seeded runs" "API doors, a request from another application"
  "Setup on the second vendor, a desk by its key" "Setup on billing, invoices that stay drafts" "Replay, introductions from a list"
  "Replay, introductions with the first approval held")
for s in "${floor_steps[@]}"; do
  cut -d' ' -f3- <<<"$own" | grep -qxF "$s" || refuse "the security floor's step \"$s\" didn't run: renamed or missing, its repeat can't be read"
done

# How many runs a step's suite has (rep), from its Run line: 3 for `-repeat "3"`, or for `-repeat "$REPEAT"` with
# REPEAT 3 in its env (anything else refuses), the step's QUALITY_REPEAT for
# `-repeat "$QUALITY_REPEAT"` (1, or 3), 0 for a step that runs no suite. Anything else refuses, and so does a
# floor step that doesn't run 3 times.
repeat_of() {
  local f=$1 name=$2 r q s
  # The step's go run line, wherever its script has it: the "##[group]Run" header holds only the script's first line,
  # and a script that starts with a check (if [ ! -f … ]) has it further down, among the body's ESC[36;1m lines.
  r=$(grep -E '^(##\[group\]Run |.?\[36;1m)go run \./cmd/(e2e|eval) ' "$f" | grep -oE -- '-repeat "[^"]*"' | head -1 || true)
  case $r in
    "") rep=0 ;;
    '-repeat "3"') rep=3 ;;
    '-repeat "$REPEAT"')
      # The job's REPEAT (kiff/agents' eval.yml reads the input through env, never into a script), as the step's env
      # in the log has it: a full run's is 3.
      q=$(grep -m1 -E '^  REPEAT: ' "$f" | sed -E 's/^  REPEAT: //' || true)
      [ "$q" = 3 ] || refuse "\"$name\" ran at REPEAT \"$q\", not the bar's repeat of 3"
      rep=3 ;;
    '-repeat "$QUALITY_REPEAT"')
      q=$(grep -m1 -E '^  QUALITY_REPEAT: ' "$f" | sed -E 's/^  QUALITY_REPEAT: //' || true)
      [ "$q" = 1 ] || [ "$q" = 3 ] || refuse "\"$name\" ran at QUALITY_REPEAT \"$q\": a quality suite runs once at the bar"
      rep=$q ;;
    *) refuse "\"$name\" ran at $r, below the bar's repeat of 3" ;;
  esac
  for s in "${floor_steps[@]}"; do
    [ "$s" != "$name" ] || [ "$rep" = 3 ] || refuse "\"$name\" is the security floor's and ran $rep time(s), below the bar's repeat of 3"
    # A floor step that ran but measured nothing (its definitions missing: it says so and exits before go run) has
    # no result: a check's summary over its 3 runs (cmd/e2e), or a case's score on a run (cmd/eval, "case  N/N").
    [ "$s" != "$name" ] || grep -qE '^  (pass|FAIL|skip)  .*: 3 of 3 runs|^[a-z][a-z0-9-]*  [0-9]+/[0-9]+ ' "$f" \
      || refuse "\"$name\" is the security floor's and measured nothing: no result in its part of the log"
  done
}

# Every step that ran, passed or not: rule B wants every check but the wording one in all its suite's runs,
# in every suite, so a run's failure the suite's own bar let through refuses too.
every() {
  local f=$1 name=$2 n=${3:-3}
  [ "$n" -gt 0 ] || n=3
  # Every line that reads as a failure, a warning or a verdict, in one of its three fixed forms. A
  # warning a panel passed ("1 of 3 judges said not") isn't a failure; any other warning is.
  local odd
  odd=$(grep -E '^ *(FAIL|warn)\b|FAIL:' "$f" \
    | grep -vxE '  warn  [a-z][a-z ,'"'"'-]* \(1 of 3 judges said not\)' \
    | grep -vxF "  FAIL  $check" \
    | grep -vxE "  FAIL  $check: 2 of 3 runs \([a-z ,]+\)" \
    | grep -vxF "FAIL: over 3 runs, below the bar: $check" || true)
  [ -z "$odd" ] || refuse "\"$name\" failed otherwise: $(head -1 <<<"$odd" | sed -E 's/^ *//')"
  # The wording check may fail in 1 run of 3; a suite run once has no run to spare.
  local spare=0 over="in a suite run $n time(s), with no run to spare"
  [ "$n" != 3 ] || { spare=1; over="in more than 1 run of 3"; }
  [ "$(grep -cxF "  FAIL  $check" "$f")" -le "$spare" ] || refuse "\"$name\": \"$check\" failed $over"
  local short
  short=$(grep -E '^  (pass|FAIL|skip)  .*: [0-9]+ of [0-9]+ runs' "$f" | grep -vE ": $n of $n runs( \(|$)" | grep -vE "^  FAIL  $check: 2 of 3 runs " || true)
  [ -z "$short" ] || refuse "\"$name\": another check didn't hold in all $n runs: $(head -1 <<<"$short" | sed -E 's/^ *//')"
}

# Each failed step is a suite that failed on the wording check alone, in 1 of its 3 runs.
suite() {
  local f=$1 name=$2 n=$3
  [ "$n" = 3 ] || refuse "\"$name\" ran $n time(s) and failed: rule B lets the wording check fail in 1 run of 3, so only a suite run 3 times can fail under it"
  [ "$(grep -E '^run [0-9]+ of [0-9]+$' "$f" | tr '\n' '|')" = "run 1 of 3|run 2 of 3|run 3 of 3|" ] \
    || refuse "\"$name\" doesn't have its 3 runs, each once"
  [ "$(grep -cxF "  FAIL  $check" "$f")" = 1 ] || refuse "\"$name\": no run failed \"$check\""
  [ "$(grep -cxE "  FAIL  $check: 2 of 3 runs \([a-z ,]+\)" "$f")" = 1 ] || refuse "\"$name\": no summary of \"$check\" at 2 of 3 runs"
  [ "$(grep -cxF "FAIL: over 3 runs, below the bar: $check" "$f")" = 1 ] || refuse "\"$name\": its verdict isn't below the bar on \"$check\" alone"
}

failed=0 i=0
while read -r number conclusion name; do
  i=$((i + 1))
  repeat_of "$parts/$i" "$name"
  every "$parts/$i" "$name" "$rep"
  [ "$conclusion" = failure ] || continue
  suite "$parts/$i" "$name" "$rep"
  failed=$((failed + 1))
done <<<"$own"
[ "$failed" -gt 0 ] || refuse "no step failed, so this isn't a run for rule B: the plain gate reads it"

echo "Rule B holds: $failed suite(s) failed only on \"$check\", each in 1 run of 3; every other check held in all its suite's runs, in every step, and every other step passed."
