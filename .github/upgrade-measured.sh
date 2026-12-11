#!/usr/bin/env bash
# Which Eval the Upgrade gate reads (upgrade.yml), from kiff/agents' saved API answers: the latest completed run on main
# whose eval job ran. A run where it didn't (a scheduled night on Bedrock, kiff/agents' scheduled-on-bedrock job) measured
# nothing, so it neither opens nor closes the gate. And the tafs commit that run measured: the one its title ends with
# ("…, tafs <40 hex>", when kiff/agents' Eval was dispatched on a tafs ref), else "-" (read eval/tafs.ref then).
#
#   upgrade-measured.sh <runs.json> <jobs dir>
#   upgrade-measured.sh --counting <runs.json>
#   upgrade-measured.sh --opens <conclusion> <tafs ref or ->
#
# --opens: 0 only when the run read can open the plain gate, green and naming the tafs commit it measured. One that
# names none is still read, so a red one still shuts the gate, but kiff/agents' eval/tafs.ref is never taken for what a
# green one measured.
#
# A run of some cases ("…, cases <names>" in its title, kiff/agents' cases input) never counts for the Upgrade, as
# kiff/agents' eval.yml says of it, nor does one on another model or effort (", override <label>"): each is passed over
# like a Bedrock night, so a later one never hides the full Eval before it. A run at another repeat (", repeat <n>") is
# still read: the owner's override takes a later run at the bar's repeat or more as the latest Eval (upgrade.yml). Its title also puts ", cases" after the tafs ref, so read as a full run it named no ref and the gate
# compared main with an older eval/tafs.ref (Upgrade runs 48445320966 and 48708424227). --counting prints, newest
# first, the ids of the runs whose title can count: upgrade.yml fetches the jobs of those alone, by the same rule.
#
# <runs.json> is …/actions/workflows/eval.yml/runs?branch=main&status=completed, newest first; <jobs dir> holds
# <run id>.json, each run's …/actions/runs/<id>/jobs answer. Prints "<conclusion> <head sha> <run id> <tafs ref or ->";
# exits 1 when no run's eval job ran.
set -euo pipefail
counts() { case "$1" in *", cases "* | *", override "*) return 1 ;; esac; }
if [ "${1:-}" = --opens ]; then
  [ "$2" = success ] && [[ "$3" =~ ^[0-9a-f]{40}$ ]]
  exit
fi
if [ "${1:-}" = --counting ]; then
  while read -r id title; do counts "$title" && echo "$id"; done < <(jq -r '.workflow_runs[] | "\(.id) \(.display_title)"' "$2")
  exit 0
fi
runs=$1 jobs=$2
while read -r id conclusion sha title; do
  counts "$title" || continue
  f="$jobs/$id.json"
  [ -f "$f" ] || continue
  ran=$(jq -r '[.jobs[] | select(.name == "eval") | .conclusion] | first // "none"' "$f")
  # Skipped, or with no conclusion: it measured nothing (the same rule as upgrade.yml's jobs loop).
  case "$ran" in skipped|none|null) continue ;; esac
  # Only the title's end, where kiff/agents' run-name puts it, and only a full sha: no other part of a title is read.
  ref=$(grep -oE ', tafs [0-9a-f]{40}$' <<<"$title" | grep -oE '[0-9a-f]{40}' || true)
  echo "$conclusion $sha $id ${ref:--}"
  exit 0
done < <(jq -r '.workflow_runs[] | "\(.id) \(.conclusion) \(.head_sha) \(.display_title)"' "$runs")
echo "no completed Eval on main ran its eval job" >&2
exit 1
