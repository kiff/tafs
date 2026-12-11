#!/usr/bin/env bash
# Which Eval the Upgrade gate reads (upgrade.yml), from kiff/agents' saved API answers, and what it measured. Only what
# a run's own jobs say decides either, never its title: a title is made from dispatch inputs.
#
#   upgrade-measured.sh <runs.json> <jobs dir>
#     the run read: "<conclusion> <head sha> <run id> <commit its title ends with, or -> <commit it counted for, or ->"
#   upgrade-measured.sh --reads <jobs.json>            0 when the gate reads this run, 1 when it's passed over
#   upgrade-measured.sh --measured <judged> <titled> <counted>
#     the commit the gate holds main to: the counted one for the plain gate (judged: no); the one the title ends with
#     for the owner's override or a judged mixed run (judged: yes), which name their runs by id and read them as before
#   upgrade-measured.sh --opens <conclusion> <commit>  0 only when the run read can open the gate on that commit
#
# Read: the latest completed run on main whose eval job ran. Passed over, as measuring nothing that counts:
# - a run whose eval job didn't run (a scheduled night on Bedrock, kiff/agents' scheduled-on-bedrock job);
# - a run of some cases, or one on another model or effort: its eval job ran the step kiff/agents ends such a run red in
#   ("A run of some cases doesn't count for the Upgrade gate", "An override doesn't count for the Upgrade gate"), so a
#   later one never hides the full Eval before it. (Upgrade runs 48445320966 and 48708424227 read a cases run as the
#   latest Eval.)
# Every other run is read, red ones too, so a newer red run always shuts the gate. A run at another repeat is read (it
# ends red in its own step, and the owner's override takes a later one at the bar's repeat or more as the latest Eval),
# and so is a run with not_for_the_gate (it ends red). A run whose jobs can't be read ends the reader with nothing read,
# so the gate refuses: it's never passed over. upgrade.yml fetches each run's jobs, newest first, until --reads says 0.
#
# Counted: the tafs commit in the name of the run's "Counts for the Upgrade gate, tafs <sha>" step, when that step
# succeeded. kiff/agents runs it last, only when every step before it held and the run is at the bar: a full run, or a
# run of some suites whose other suites carry a pass (each passed in the newest earlier run on main that measured it,
# with nothing since touching it: kiff/agents' infra/eval-carry.sh). So "Counts, tafs X" means every suite passed,
# measured at X or carried unchanged up to X. Any other run counted for none ("-"). The plain gate holds main to that commit alone, so a run without the step, whatever
# its title says, never opens it. A mixed run never runs it, nor do the later runs an override names at another repeat:
# those two paths, each the owner's or a judging on the thread, keep the commit the title ends with. --opens: only a
# green run with a full commit opens.
#
# <runs.json> is …/actions/workflows/eval.yml/runs?branch=main&status=completed, newest first; <jobs dir> holds
# <run id>.json, each run's …/actions/runs/<id>/jobs answer. Exits 1 when no run is read.
set -euo pipefail
eval_job='(.jobs | map(select(.name == "eval")) | first)'
reads() {
  # Jobs that can't be read stop the fetch here (0), and the reader then refuses: they're never passed over.
  jq -e . "$1" >/dev/null 2>&1 || return 0
  jq -e "$eval_job"' as $eval
    | ($eval != null and $eval.conclusion != "skipped" and $eval.conclusion != null)
      and ([$eval.steps[]? | select(.name == "A run of some cases doesn'"'"'t count for the Upgrade gate"
                                     or .name == "An override doesn'"'"'t count for the Upgrade gate")
            | select(.conclusion != "skipped" and .conclusion != null)] | length == 0)' "$1" >/dev/null
}
case "${1:-}" in
  --reads) reads "$2"; exit ;;
  --measured) case "$2" in yes) echo "$3" ;; no) echo "$4" ;; *) echo "--measured takes yes or no, not \"$2\"" >&2; exit 1 ;; esac; exit ;;
  --opens) [ "$2" = success ] && [[ "$3" =~ ^[0-9a-f]{40}$ ]]; exit ;;
esac
runs=$1 jobs=$2
while read -r id conclusion sha title; do
  f="$jobs/$id.json"
  [ -f "$f" ] && jq -e . "$f" >/dev/null 2>&1 \
    || { echo "run $id's jobs can't be read, so it isn't passed over: nothing is read" >&2; exit 1; }
  reads "$f" || continue
  # Exactly one step, by its full name, succeeded: anything else (absent, skipped, red, two of them) names none.
  counted=$(jq -r "$eval_job"' | [.steps[]? | select(.conclusion == "success")
          | .name | capture("^Counts for the Upgrade gate, tafs (?<c>[0-9a-f]{40})$")? | .c]
          | if length == 1 then .[0] else "-" end' "$f")
  # The title's end, where kiff/agents' run-name puts a tafs_ref, and only a full sha: for the owner's two paths alone.
  titled=$(grep -oE ', tafs [0-9a-f]{40}$' <<<"$title" | grep -oE '[0-9a-f]{40}' || true)
  echo "$conclusion $sha $id ${titled:--} $counted"
  exit 0
done < <(jq -r '.workflow_runs[] | "\(.id) \(.conclusion) \(.head_sha) \(.display_title)"' "$runs")
echo "no completed Eval on main ran its eval job" >&2
exit 1
