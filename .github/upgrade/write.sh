#!/usr/bin/env bash
# tafs cloud's upgradePass, called until none is left: which accounts, and whether it writes or only counts. In production it
# comes after the gate (run.mjs); on the test stack, which holds our own test accounts alone, behind each deploy (runtime.yml).
# Says its counts per outcome and job, and fails on any failed write. The log is public: never an account or a taf.
#   write.sh five|every|back dry|real [function]   TEST_TENANTS: our five accounts' ids, comma-separated, from a secret
#                                                  BACK_TENANTS: those whose Coach goes back to the one before, the same way
#                                                  FRESH_TENANTS: those whose Coach is marked fresh, the same way; none when unset
set -euo pipefail
case "${1:-}" in five | every | back) who=$1 ;; *) echo "::error::write.sh: five, every or back"; exit 1 ;; esac
case "${2:-}" in dry) dry=true ;; real) dry=false ;; *) echo "::error::write.sh: dry or real"; exit 1 ;; esac
fn=${3:-tafs-cloud}
summary=${GITHUB_STEP_SUMMARY:-/dev/null}
out=$(mktemp); all=$(mktemp); trap 'rm -f "$out" "$all"' EXIT
# The way back is a request of its own: a server that doesn't know it yet answers with nothing to count, and writes nothing.
if [ "$who" = back ]; then ask=go_back; else ask=upgrade; fi
payload=$(jq -cn --arg ask "$ask" --argjson dry "$dry" '{($ask): {dry_run: $dry}}')
if [ "$who" != every ]; then
  if [ "$who" = five ]; then names=${TEST_TENANTS:-} secret=UPGRADE_TEST_TENANTS says="our accounts only"
  else names=${BACK_TENANTS:-} secret=UPGRADE_BACK_TENANTS says="accounts named to go back"; fi
  tenants=$(jq -cn --arg s "$names" '$s | split(",") | map(gsub("^\\s+|\\s+$"; "")) | map(select(length > 0)) | unique')
  n=$(jq length <<<"$tenants")
  [ "$n" -gt 0 ] || { echo "::error::$says, but the $secret secret names no account"; exit 1; }
  payload=$(jq -c --arg ask "$ask" --argjson tenants "$tenants" '.[$ask].tenants = $tenants' <<<"$payload")
  echo "$says: $n" | tee -a "$summary"
fi
# The fresh Coach goes only to the accounts this names, each one the run writes; unset or empty, no Coach is marked.
fresh='[]'
if [ "$who" != back ] && [ -n "$(tr -d ' ,' <<<"${FRESH_TENANTS:-}")" ]; then
  fresh=$(jq -cn --arg s "$FRESH_TENANTS" '$s | split(",") | map(gsub("^\\s+|\\s+$"; "")) | map(select(length > 0)) | unique')
  payload=$(jq -c --arg ask "$ask" --argjson fresh "$fresh" '.[$ask].fresh = $fresh' <<<"$payload")
  echo "Coaches to be fresh: $(jq length <<<"$fresh")" | tee -a "$summary"
fi
passes=0; after=null
while :; do
  # A pass ends before the function's 60 seconds, so 90 is an answer that isn't coming. The CLI never asks a second time by itself.
  AWS_MAX_ATTEMPTS=1 aws lambda invoke --function-name "$fn" --cli-binary-format raw-in-base64-out --cli-read-timeout 90 \
    --payload "$payload" "$out" >/dev/null
  if jq -e '.errorMessage' "$out" >/dev/null; then
    echo "::error::pass $((passes + 1)): $(jq -r .errorMessage "$out")"
    exit 1
  fi
  jq -ce '.upgraded | arrays' "$out" >> "$all" || { echo "::error::pass $((passes + 1)) gave nothing to count"; exit 1; }
  passes=$((passes + 1))
  next=$(jq -c '.next' "$out")
  [ "$next" != null ] || break
  [ "$next" != "$after" ] || { echo "::error::pass $passes stopped where the one before it did"; exit 1; }
  after=$next
  payload=$(jq -c --arg ask "$ask" --argjson after "$after" '.[$ask].after = $after' <<<"$payload")
done
jq -s '{upgraded: add}' "$all" > "$out"
echo "dry run: $dry, passes: $passes" | tee -a "$summary"
jq -r '.upgraded | group_by(.outcome) | map("\(.[0].outcome): \(length)" + (if .[0].outcome == "current" then "" else " (" + (group_by(.job) | map("\(.[0].job) \(length)") | join(", ")) + ")" end)) | .[]' "$out" | tee -a "$summary"
jq -r '.upgraded | map(select(.outcome == "failed")) | group_by(.error) | map("failed (\(length)), \(.[0].job): \(.[0].error | gsub("taf-[A-Za-z0-9]+"; "taf-…"))") | .[]' "$out"
gone=$(jq '[.upgraded[] | select(.hadGoneBack)] | length' "$out")
[ "$gone" = 0 ] || echo "had gone back to the one before: $gone" | tee -a "$summary"
marked=$(jq '[.upgraded[] | select(.markedFresh)] | length' "$out")
[ "$marked" = 0 ] || echo "marked fresh: $marked" | tee -a "$summary"
# An account named fresh with no Coach of its own yet has nothing to mark: a Coach is made only once Setup starts in an app.
# Said, and the run stops before anything waits on a look at a Coach that isn't there. A count only, never the account.
nocoach=$(jq --argjson fresh "$fresh" '[.upgraded[] | select(.job == "setup") | .tenant] as $has | [$fresh[] | select(. as $t | $has | index($t) | not)] | length' "$out")
if [ "$nocoach" != 0 ]; then
  echo "named fresh with no Coach to mark: $nocoach" | tee -a "$summary"
  echo "::error::$nocoach account(s) named fresh have no Coach yet: start Setup there once in an app, then run this again"
  exit 1
fi
if [ "$who" = back ] && [ "$(jq '.upgraded | length' "$out")" != "$n" ]; then echo "::error::not each account that was named has a Coach"; exit 1; fi
if jq -e '.upgraded | any(.outcome == "failed")' "$out" >/dev/null; then exit 1; fi
