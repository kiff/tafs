#!/usr/bin/env bash
# The owner's override (upgrade-override.sh) on saved runs: Eval 44204192951,
# red only in "Plan words, Google Sheets in English"; a run of the plan-words
# suite that passed it, its saved log at repeat 3 and the default here at the bar's 1; and a run of the suites the core's
# change touches (connect, route, setup) at repeat 1. It holds;
# each way of breaking it is refused.
set -euo pipefail
cd "$(dirname "$0")"
script=../upgrade-override.sh
tmp=$(mktemp -d)
fails=0
# The defaults; a case changes one.
runs=runs base=eval-44204192951.steps baselog=eval-44204192951.log
check=check-plan-words.steps log=check-plan-words.log
touched=touched-connect-route-setup.steps tlog=touched-connect-route-setup.log suites=suites.json
printf 'runtime/src/cloud/setupdef.ts\n' > "$tmp/core"; chg=$tmp/core
: > "$tmp/empty"

run() { bash "$script" "$runs" "$base" "$baselog" "$log" "$check" "$tlog" "$touched" "$suites" "$chg" 2>&1; }
holds() {
  local got
  if ! got=$(run); then echo "FAIL: refused ($1): $got"; fails=$((fails + 1)); return; fi
  [ "$(head -1 <<<"$got")" = "Plan words, Google Sheets in English" ] || { echo "FAIL: held for $got"; fails=$((fails + 1)); }
  [ -z "${2:-}" ] || grep -qF "$2" <<<"$got" || { echo "FAIL: the record ($1) lacks \"$2\": $got"; fails=$((fails + 1)); }
}
refused() {
  local got
  if got=$(run); then echo "FAIL: held ($1)"; fails=$((fails + 1)); return; fi
  # Only the script's own refusal, its ::error:: line: a shell error that happens to quote the words doesn't count.
  grep -F '::error::' <<<"$got" | grep -qF "$1" || { echo "FAIL: refused for another reason ($1): $got"; fails=$((fails + 1)); }
}
edit() { sed -E "$1" "$2" > "$tmp/$3"; echo "$tmp/$3"; }
# A log whose suites run at -repeat "$<var>", kiff/agents' form, with "  <var>: <n>" in each step's env (none when n is
# blank): envform LOG VAR N NAME.
envform() {
  awk -v v="$2" -v n="$3" '/##\[group\]Run go run/ { sub(/-repeat "[0-9]+"/, "-repeat \"$" v "\""); print; if (n != "") print "  " v ": " n; next } { print }' "$1" > "$tmp/$4"
  echo "$tmp/$4"
}
# The same, each go run line among the body's ESC[36;1m lines under a header that starts with a check, as a step whose
# script checks its definitions first writes it: bodyform LOG N NAME.
bodyform() {
  awk -v n="$2" '/##\[group\]Run go run/ { line = $0; sub(/^.*##\[group\]Run /, "", line); sub(/-repeat "[0-9]+"/, "-repeat \"$REPEAT\"", line)
      print "##[group]Run if [ ! -f defs/setup.json ]; then"; printf "\033[36;1mif [ ! -f defs/setup.json ]; then exit 0; fi\033[0m\n"
      printf "\033[36;1m%s\033[0m\n", line; print "  REPEAT: " n; next } { print }' "$1" > "$tmp/$3"
  echo "$tmp/$3"
}
# Each case sets one thing, then the defaults come back.
case_() { local saved_runs=$runs saved_base=$base saved_baselog=$baselog saved_check=$check saved_log=$log saved_touched=$touched saved_tlog=$tlog saved_chg=$chg
  eval "$1"; shift; "$@"
  runs=$saved_runs base=$saved_base baselog=$saved_baselog check=$saved_check log=$saved_log touched=$saved_touched tlog=$saved_tlog chg=$saved_chg; }

# The check, as the saved log has it but at the bar's repeat of 1, the default from here on.
log=$(edit 's/-repeat "3"/-repeat "1"/' check-plan-words.log check-at-1)
# Plan-words, connect, route and setup at repeat 1: it holds, and the record says so.
holds "every run at the bar" "suite plan-words at repeat 1 (Eval 100); touched suites connect route setup at repeat 1 (Eval 101)"
# Nothing else touched: the check alone holds.
case_ "chg=$tmp/empty runs=\$(edit '/^touched /d' runs r00) touched=$tmp/empty tlog=$tmp/empty" holds "no other suite" "no other suite touched"

# The runs: both newer than the base, both at the commit shipped.
case_ "runs=\$(edit 's/^check 100 [^ ]+/check 100 2026-11-17T23:00:00Z/' runs r1)" refused "the check run isn't newer than the base"
case_ "runs=\$(edit 's/^touched 101 ([^ ]+) eb05ab7/touched 101 \1 1234567/' runs r2)" refused "the touched run isn't at the agents commit"
case_ "runs=\$(edit 's/^check 100 ([^ ]+) eb05ab7/check 100 \1 1234567/' runs r3)" refused "the check run isn't at the agents commit"
# The base: a full run, not mixed, red in exactly one step.
case_ "base=\$(edit 's/^27 skipped /27 failure /' eval-44204192951.steps b1)" refused "isn't a full run"
case_ "base=\$(edit 's/^18 success /18 failure /' eval-44204192951.steps b2)" refused "exactly one step"
case_ "base=\$(edit 's/^17 failure /17 success /' eval-44204192951.steps b3)" refused "exactly one step"
case_ "base=\$(edit 's/^55 success /55 failure /' eval-44204192951.steps b4)" refused "outside its steps"
case_ "baselog=\$(edit 's/deployed: unchanged/deployed: changed (tafs-cloud)/' eval-44204192951.log bl)" refused "is mixed"
# The check: the failed step's whole suite, at the bar's repeat of 1 and no other, on the shipped model. More runs never
# count: a quality check that holds on most of 3 runs may hold a miss.
case_ "log=check-plan-words.log" refused "the check run ran at repeat 3, not the bar's 1"
case_ "log=\$(edit 's/-repeat \"3\"/-repeat \"0\"/' check-plan-words.log l3)" refused "the check run's repeat can't be read: -repeat \"0\""
case_ "log=\$(edit '0,/-repeat \"3\"/s//-repeat \"1\"/' check-plan-words.log l4)" refused "the check run ran at repeat 3, not the bar's 1"
# kiff/agents' form: the repeat through env, read from each step's own part of the log.
case_ "log=\$(envform check-plan-words.log REPEAT 1 l5)" holds "REPEAT from env" "suite plan-words at repeat 1 (Eval 100)"
case_ "log=\$(envform check-plan-words.log QUALITY_REPEAT 1 l6)" holds "QUALITY_REPEAT from env" "suite plan-words at repeat 1 (Eval 100)"
case_ "log=\$(envform check-plan-words.log QUALITY_REPEAT 3 l14)" refused "the check run ran at repeat 3, not the bar's 1"
case_ "log=\$(envform check-plan-words.log REPEAT '' l7)" refused "the check run's repeat can't be read: -repeat \"\$REPEAT\""
case_ "log=\$(envform check-plan-words.log REPEAT 0 l8)" refused "the check run's repeat can't be read"
case_ "log=\$(envform check-plan-words.log REPEAT x l9)" refused "the check run's repeat can't be read"
# The bar is said once, in the script: set to 3, a check run at 1 is off it, and runs at 3 hold.
sed 's/^bar=1$/bar=3/' "$script" > "$tmp/bar3.sh"; grep -qx 'bar=3' "$tmp/bar3.sh" || { echo "FAIL: the script's bar=1 line is gone"; fails=$((fails + 1)); }
script=$tmp/bar3.sh
refused "the check run ran at repeat 1, not the bar's 3"
case_ "log=check-plan-words.log tlog=\$(edit 's/-repeat \"1\"/-repeat \"3\"/' touched-connect-route-setup.log t9)" holds "runs at a bar of 3" "suite plan-words at repeat 3 (Eval 100); touched suites connect route setup at repeat 3 (Eval 101)"
script=../upgrade-override.sh
case_ "log=\$(bodyform check-plan-words.log 1 l10)" holds "a go run among the body's lines" "suite plan-words at repeat 1 (Eval 100)"
# Each step's own env: one step's "  REPEAT: 1" says nothing of another's.
case_ "log=\$(envform check-plan-words.log REPEAT 1 l12 >/dev/null; awk 'BEGIN{k=0} /^  REPEAT: /{k++; if (k > 1) next} {print}' $tmp/l12 > $tmp/l13; echo $tmp/l13)" refused "the check run's repeat can't be read"
# A step's env is its first "  REPEAT:" line: its own output printing one later says nothing of its repeat.
case_ "log=\$(envform check-plan-words.log REPEAT 1 l15 >/dev/null; awk '{print} /^  REPEAT: 1\$/{print \"  REPEAT: 3\"}' $tmp/l15 > $tmp/l16; echo $tmp/l16)" holds "the env's first line" "suite plan-words at repeat 1 (Eval 100)"
# A -repeat that isn't quoted can't be read; a go run with none (the sweep, the seed's close) runs no suite.
case_ "log=\$(edit 's/-repeat \"3\"/-repeat 1/' check-plan-words.log l17)" refused "the check run's repeat can't be read: -repeat 1"
case_ "log=\$(edit '0,/-repeat \"3\"/s//-repeat=1/' check-plan-words.log l18)" refused "the check run's repeat can't be read: -repeat=1"
case_ "log=\$(printf '##[group]Run go run ./cmd/e2e -sweep\\nswept\\n' | cat - $tmp/check-at-1 > $tmp/l19; echo $tmp/l19)" holds "a go run with no suite" "suite plan-words at repeat 1 (Eval 100)"
case_ "tlog=\$(envform touched-connect-route-setup.log REPEAT 1 t10)" holds "touched at its env's repeat" "touched suites connect route setup at repeat 1 (Eval 101)"
case_ "tlog=\$(envform touched-connect-route-setup.log REPEAT '' t7)" refused "the touched run's repeat can't be read"
case_ "tlog=\$(envform touched-connect-route-setup.log REPEAT 2 t8)" refused "the touched run ran at repeat 2, not the bar's 1"
case_ "check=\$(edit 's/^17 success /17 failure /' check-plan-words.steps c1)" refused "the check run failed"
case_ "check=\$(edit 's/^18 success /18 skipped /' check-plan-words.steps c2)" refused "(suite plan-words) didn't pass"
case_ "check=\$(edit 's/^25 skipped /25 success /' check-plan-words.steps c3)" refused "the check run overrode the model"
case_ "log=\$(edit '/##\[group\]Run go run/d' check-plan-words.log l2)" refused "shows no suite run"
# The touched suites: every step passed in one run or the other.
case_ "touched=\$(edit 's/^20 success /20 skipped /' touched-connect-route-setup.steps t1)" refused "touch suite route"
case_ "touched=\$(edit 's/^14 success /14 failure /' touched-connect-route-setup.steps t2)" refused "the touched run failed"
case_ "runs=\$(edit '/^touched /d' runs r0) touched=$tmp/empty tlog=$tmp/empty" refused "touch suite connect"
# A touched run named with no steps: the touched runs and their files must line up, one each, in order.
case_ "touched=$tmp/empty tlog=$tmp/empty" refused "the touched runs and their steps don't line up"
case_ "touched=\$(edit 's/^25 skipped /25 success /' touched-connect-route-setup.steps t3)" refused "the touched run overrode the model"
# A path the map doesn't name touches every suite, cards included.
case_ "chg=\$(printf 'runtime/src/cloud/tafdef.ts\n' > $tmp/all; echo $tmp/all)" refused "touch suite cards"
# A carry that held is as good.
case_ "check=\$(edit 's/^27 failure /27 success /' check-plan-words.steps c4)" holds "carry held"

# Two touched runs (the second a case the first couldn't grade, run again alone): each touched suite passed every step
# in one of them, and a step red in the first counts only because the second passed it.
two="runs=runs-two-touched touched=touched-setup-unsigned.steps,touched-setup-alone.steps tlog=touched-setup-unsigned.log,touched-setup-alone.log"
case_ "$two" holds "two touched runs" "touched suites connect route setup at repeat 1 (Eval 101,102)"
# The first alone: its red step passed nowhere else.
case_ "runs=\$(edit '/^touched 102 /d' runs-two-touched r1) touched=touched-setup-unsigned.steps tlog=touched-setup-unsigned.log" refused "the touched run failed: Setup with the taf, in English, graded"
# The second red in the same step: nobody passed it.
case_ "$two touched=touched-setup-unsigned.steps,\$(edit 's/^13 success /13 failure /' touched-setup-alone.steps t4) tlog=touched-setup-unsigned.log,touched-setup-alone.log" refused "the touched run failed: Setup with the taf, in English, graded"
# The second run newer than the base and at the commit shipped, like the first.
case_ "$two runs=\$(edit 's/^touched 102 ([^ ]+) eb05ab7/touched 102 \1 1234567/' runs-two-touched r4)" refused "the touched run isn't at the agents commit"
case_ "$two runs=\$(edit 's/^touched 102 [^ ]+/touched 102 2026-11-17T23:00:00Z/' runs-two-touched r5)" refused "the touched run isn't newer than the base"
# The first of two touched runs with no steps: refused, not read as the second.
case_ "$two touched=$tmp/empty,touched-setup-alone.steps tlog=$tmp/empty,touched-setup-alone.log" refused "the touched runs and their steps don't line up"
# Two touched runs and three files, the first empty: the files given must be the touched runs', one each.
case_ "$two touched=$tmp/empty,touched-setup-unsigned.steps,touched-setup-alone.steps tlog=$tmp/empty,touched-setup-unsigned.log,touched-setup-alone.log" refused "the touched runs and their steps don't line up"
# A failed job in the second is never excused.
case_ "$two touched=touched-setup-unsigned.steps,\$(edit 's/^55 success /55 failure /' touched-setup-alone.steps t5) tlog=touched-setup-unsigned.log,touched-setup-alone.log" refused "failed outside its steps"
# The second on another model is refused.
case_ "$two touched=touched-setup-unsigned.steps,\$(edit 's/^25 skipped /25 success /' touched-setup-alone.steps t6) tlog=touched-setup-unsigned.log,touched-setup-alone.log" refused "overrode the model"

[ "$fails" = 0 ] && echo "the owner's override: every case as expected" || exit 1
