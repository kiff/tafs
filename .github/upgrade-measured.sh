#!/usr/bin/env bash
# Which Eval the Upgrade gate reads (upgrade.yml), from kiff/agents' saved API answers: the latest completed run on main
# whose eval job ran. A run where it didn't (a scheduled night on Bedrock, kiff/agents' scheduled-on-bedrock job) measured
# nothing, so it neither opens nor closes the gate. And the tafs commit that run measured: the one its title ends with
# ("…, tafs <40 hex>", when kiff/agents' Eval was dispatched on a tafs ref), else "-" (read eval/tafs.ref then).
#
#   upgrade-measured.sh <runs.json> <jobs dir>
#
# <runs.json> is …/actions/workflows/eval.yml/runs?branch=main&status=completed, newest first; <jobs dir> holds
# <run id>.json, each run's …/actions/runs/<id>/jobs answer. Prints "<conclusion> <head sha> <run id> <tafs ref or ->";
# exits 1 when no run's eval job ran.
set -euo pipefail
runs=$1 jobs=$2
while read -r id conclusion sha title; do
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
