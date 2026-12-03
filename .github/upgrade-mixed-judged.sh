#!/usr/bin/env bash
# A mixed Eval, judged (upgrade.yml's mixed_judged): a run that measured more than one version because a deploy
# landed during it ends red at kiff/agents' eval.yml step "A run with a deploy in the middle counts only once
# judged", whatever its suites said. The judges read what each deploy changed against what the suites drive, and
# name the commits they judged. This lets that run count for the gate only when:
#   - it is the latest completed Eval on main (the gate's run_id), and the input names it;
#   - its eval job's only failed step is the mixed one: every suite passed, no override, no run of some suites;
#   - every side of "What's deployed, at the end" was read, none still deploying or unknown;
#   - every commit a mixed service deployed in the run's window is named, and nothing else is.
# A failing suite is never rescued here: that is the plain gate's, rule B's or the owner's override's.
#
#   upgrade-mixed-judged.sh INPUT RUN_ID STEPS LOG
#     INPUT   "<Eval run id> <commit>[,<commit>...] <reason>", the reason 300 characters at most
#     RUN_ID  the latest completed Eval on main
#     STEPS   the eval job's steps, one "<number> <conclusion> <name>" per line
#     LOG     the eval job's log, as GitHub serves it
#   WINDOW, a command: "$WINDOW <service> <start> <end>" prints, one full sha per line, the commits that service could
#   have deployed after <start> up to <end> (.github/upgrade-deploy-window.sh), and fails when it can't tell.
# On success, the record on stdout: the run, the services, the commits named, the reason.
set -euo pipefail
input=$1 run_id=$2 steps=$3 log=$4
mixed_step="A run with a deploy in the middle counts only once judged"
refuse() { echo "::error::mixed_judged: $1"; exit 1; }
[ -n "${WINDOW:-}" ] || { echo "WINDOW names the command that lists the deploys of a service" >&2; exit 2; }

read -r named commits reason <<<"$input"
[[ "$named" =~ ^[0-9]+$ && "$commits" =~ ^[0-9a-f]{7,40}(,[0-9a-f]{7,40})*$ && -n "$reason" && ${#reason} -le 300 ]] \
  || refuse "it is \"<Eval run id> <commit>,<commit> <reason>\", the reason 300 characters at most"
[ "$named" = "$run_id" ] || refuse "it names $named, not the latest completed Eval on main ($run_id)"

# The steps: the mixed one failed, and nothing else did. "skipped" and "success" are the only other conclusions taken.
# This reads a suite's own step as its verdict, which holds because no suite step in kiff/agents' eval.yml continues on
# error. Three other steps do: "What's deployed, at the start", whose failed read leaves its side unread (refused below),
# and the two sweeps of the test account, which measure nothing. A
# suite step given continue-on-error would read as passed here, so such a change to eval.yml changes this check too.
grep -qxF "failure $mixed_step" <(cut -d' ' -f2- "$steps") || refuse "the run didn't end red at \"$mixed_step\": it isn't a mixed run"
odd=$(grep -vE '^[0-9]+ (success|skipped) ' "$steps" | cut -d' ' -f2- | grep -vxF "failure $mixed_step" || true)
[ -z "$odd" ] || refuse "another step didn't pass: $(head -1 <<<"$odd")"

# "What's deployed, at the end" (kiff/agents' infra/eval-deployed.sh compare): one table row per service and the
# "deployed: mixed:" line, each exactly once in the log.
text=$(sed -E 's/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z //' "$log")
rows=$(grep -E '^\| (tafs-cloud|planque|agents) \| ' <<<"$text" || true)
for s in tafs-cloud planque agents; do
  [ "$(grep -cE "^\| $s \| " <<<"$rows" || true)" = 1 ] || refuse "the log's \"What's deployed\" table doesn't have $s once: it can't be read"
done
[ "$(grep -cE '^deployed: mixed: ' <<<"$text" || true)" = 1 ] || refuse "the log has no single \"deployed: mixed:\" line: it can't be read"
mixed=$(grep -E '^deployed: mixed: ' <<<"$text" | sed -E 's/^deployed: mixed: //')
[[ "$mixed" =~ ^(tafs-cloud|planque|agents)( (tafs-cloud|planque|agents))*$ ]] || refuse "the mixed services ($mixed) can't be read"

# Each mixed service: both sides read as one "<12-character commit> <time> <run id>", and the commits it could have
# deployed in between.
window=$(mktemp) one_side='^[0-9a-f]{12} [0-9TZ:.-]+ [0-9]+$'
for s in $mixed; do
  row=$(grep -E "^\| $s \| " <<<"$rows")
  start=$(awk -F' [|] ' '{ print $2 }' <<<"$row") end=$(awk -F' [|] ' '{ sub(/ [|]$/, "", $3); print $3 }' <<<"$row")
  for side in "$start" "$end"; do
    if ! [[ "$side" =~ $one_side ]]; then
      refuse "$s was not read as one deployed commit at both ends (\"$side\"): a version no one can name can't be judged"
    fi
  done
  a=${start%% *} b=${end%% *}
  [ "$a" != "$b" ] || continue # redeployed, the same commit: the same code
  list=$("$WINDOW" "$s" "$a" "$b") || refuse "$s's deploys between $a and $b can't be listed"
  [ -n "$list" ] || refuse "$s moved from $a to $b, and nothing it could have deployed is in between"
  sed "s/^/$s /" <<<"$list" >> "$window"
done
[ -s "$window" ] || refuse "no mixed service changed commit: nothing to judge"

# Every commit in the window is named, and every named commit is one of them (a prefix matching exactly one).
while read -r s sha; do
  hit=""
  for c in ${commits//,/ }; do [[ "$sha" == "$c"* ]] && hit=1; done
  [ -n "$hit" ] || refuse "$s deployed ${sha:0:12} during the run, and it isn't named: it wasn't judged"
done < "$window"
for c in ${commits//,/ }; do
  n=$(cut -d' ' -f2 "$window" | grep -c "^$c" || true)
  [ "$n" = 1 ] || refuse "$c is not one commit a mixed service deployed during the run"
done

echo "Mixed Eval $run_id, judged: $mixed deployed during it; the commits judged: $(cut -d' ' -f2 "$window" | cut -c1-12 | paste -sd' ' -). Reason: $reason"
