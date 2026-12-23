#!/usr/bin/env bash
# One pass of tafs cloud's upgradeDefinitions, after the gate (run.mjs): which accounts, and whether it writes or only counts.
# Says its counts per outcome and job, and fails on any failed write. The log is public: never an account or a taf.
#   write.sh five|every dry|real        TEST_TENANTS: our five accounts' ids, comma-separated, from a secret
set -euo pipefail
case "${1:-}" in five | every) who=$1 ;; *) echo "::error::write.sh: five or every"; exit 1 ;; esac
case "${2:-}" in dry) dry=true ;; real) dry=false ;; *) echo "::error::write.sh: dry or real"; exit 1 ;; esac
summary=${GITHUB_STEP_SUMMARY:-/dev/null}
out=$(mktemp); trap 'rm -f "$out"' EXIT
payload=$(jq -cn --argjson dry "$dry" '{upgrade: {dry_run: $dry}}')
if [ "$who" = five ]; then
  tenants=$(jq -cn --arg s "${TEST_TENANTS:-}" '$s | split(",") | map(gsub("^\\s+|\\s+$"; "")) | map(select(length > 0)) | unique')
  n=$(jq length <<<"$tenants")
  [ "$n" -gt 0 ] || { echo "::error::our five accounts only, but the UPGRADE_TEST_TENANTS secret names no account"; exit 1; }
  payload=$(jq -cn --argjson dry "$dry" --argjson tenants "$tenants" '{upgrade: {dry_run: $dry, tenants: $tenants}}')
  echo "our accounts only: $n" | tee -a "$summary"
fi
aws lambda invoke --function-name tafs-cloud --cli-binary-format raw-in-base64-out \
  --payload "$payload" "$out" >/dev/null
if jq -e '.errorMessage' "$out" >/dev/null; then
  echo "::error::$(jq -r .errorMessage "$out")"
  exit 1
fi
echo "dry run: $dry" | tee -a "$summary"
jq -r '.upgraded | group_by(.outcome) | map("\(.[0].outcome): \(length)" + (if .[0].outcome == "current" then "" else " (" + (group_by(.job) | map("\(.[0].job) \(length)") | join(", ")) + ")" end)) | .[]' "$out" | tee -a "$summary"
jq -r '.upgraded | map(select(.outcome == "failed")) | group_by(.error) | map("failed (\(length)), \(.[0].job): \(.[0].error | gsub("taf-[A-Za-z0-9]+"; "taf-…"))") | .[]' "$out"
if jq -e '.upgraded | any(.outcome == "failed")' "$out" >/dev/null; then exit 1; fi
