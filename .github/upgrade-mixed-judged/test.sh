#!/usr/bin/env bash
# A judged mixed Eval (upgrade-mixed-judged.sh): the run it holds for, and each way of breaking it refused. The Eval's
# steps and its "What's deployed" block are written here in the form kiff/agents' eval.yml and infra/eval-deployed.sh
# write them; WINDOW is a stand-in listing each service's deploys from a file. Then upgrade-deploy-window.sh's tafs-cloud
# side on a throwaway repository: only main's first-parent commits that touch runtime.yml's push paths.
set -uo pipefail
cd "$(dirname "$0")"
script=../upgrade-mixed-judged.sh
tmp=$(mktemp -d) fails=0
run=47138224165
door=bf224947bb65897fe9b767a13631edb08e16f921 credits=3a9045c927f74fcf7c82a741b31aa97606a9448a
reason='Judged on the thread 18:10: neither deploy reaches a path the suites drive'

cat > "$tmp/window" <<'EOF'
#!/usr/bin/env bash
f="$WINDOW_DIR/$1.$2.$3"
[ -f "$f" ] || exit 1
cat "$f"
EOF
chmod +x "$tmp/window"
export WINDOW="$tmp/window" WINDOW_DIR="$tmp"
printf '%s\n%s\n' "$credits" "$door" > "$tmp/tafs-cloud.3917217aaaaa.3a9045c927f7"

cat > "$tmp/steps" <<EOF
1 success Set up job
2 success Run actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1
3 success What's deployed, at the start
10 success Chargebacks, a dispute answered from the record
11 success API doors, a request from another application
12 success Setup in English
20 success What's deployed, at the end
21 success What this run spent, for the private report
23 skipped An override doesn't count for the Upgrade gate
24 failure A run with a deploy in the middle counts only once judged
25 skipped A run of some suites counts only on earlier passes
30 success Complete job
EOF
row() { echo "2026-12-03T16:40:01.0000000Z | $1 | $2 | $3 |"; }
log() { # tafs-cloud's end, planque's end, the mixed line
  echo '2026-12-03T16:40:00.0000000Z ##[group]Run infra/eval-deployed.sh > deployed-end.txt || echo "the end'"'"'s read failed: the run counts as mixed"'
  echo '2026-12-03T16:40:00.0000000Z ##[endgroup]'
  echo '2026-12-03T16:40:01.0000000Z ## Deployed'
  echo '2026-12-03T16:40:01.0000000Z | service | at the start | at the end |'
  echo '2026-12-03T16:40:01.0000000Z |---|---|---|'
  row tafs-cloud "3917217aaaaa 2026-12-03T15:10:00Z 47100000001" "$1"
  row planque "7cdd77c0047d 2026-12-03T14:00:00Z 47000000001" "$2"
  row agents "e0bd64c3b1a2 2026-12-03T13:00:00Z 46900000001" "e0bd64c3b1a2 2026-12-03T13:00:00Z 46900000001"
  echo "2026-12-03T16:40:01.0000000Z $3"
}
end="3a9045c927f7 2026-12-03T15:44:08Z 47141599548"
same="7cdd77c0047d 2026-12-03T14:00:00Z 47000000001"
log "$end" "$same" "deployed: mixed: tafs-cloud" > "$tmp/log"

holds() { # name, a line the record holds, input [steps] [log]
  local got
  if ! got=$(bash "$script" "$3" "$run" "${4:-$tmp/steps}" "${5:-$tmp/log}" 2>&1); then echo "FAIL  refused ($1): $got"; fails=$((fails + 1)); return; fi
  grep -qF "$2" <<<"$got" && echo "ok    $1" || { echo "FAIL  the record ($1) lacks \"$2\": $got"; fails=$((fails + 1)); }
}
refused() { # name, why, input [steps] [log]
  local got
  if got=$(bash "$script" "$3" "$run" "${4:-$tmp/steps}" "${5:-$tmp/log}" 2>&1); then echo "FAIL  held ($1): $got"; fails=$((fails + 1)); return; fi
  grep -qF "$2" <<<"$got" && echo "ok    $1" || { echo "FAIL  refused for another reason ($1): $got"; fails=$((fails + 1)); }
}

holds "both deploys named, judged" "the commits judged: 3a9045c927f7 bf224947bb65. Reason: $reason" "$run bf22494,3a9045c $reason"
holds "full commits, either order" "tafs-cloud deployed during it" "$run $credits,$door $reason"
refused "one deploy left out" "tafs-cloud deployed bf224947bb65 during the run, and it isn't named" "$run 3a9045c $reason"
refused "a commit outside the window" "131b670 is not one commit a mixed service deployed during the run" "$run bf22494,3a9045c,131b670 $reason"
refused "a prefix matching nothing" "3a9045d is not one commit" "$run bf22494,3a9045c,3a9045d $reason"
refused "another run" "it names 47138224164, not the latest completed Eval on main ($run)" "47138224164 bf22494,3a9045c $reason"
refused "no reason" "it is \"<Eval run id> <commit>,<commit> <reason>\"" "$run bf22494,3a9045c"
refused "a reason over 300 characters" "the reason 300 characters at most" "$run bf22494,3a9045c $(printf 'x%.0s' {1..301})"
refused "a commit that isn't one" "it is \"<Eval run id>" "$run bf22494,main $reason"

# The steps: only the mixed one may fail, so a failing suite is never rescued.
sed 's/^12 success Setup in English$/12 failure Setup in English/' "$tmp/steps" > "$tmp/suite.steps"
refused "a suite failed too" "another step didn't pass: failure Setup in English" "$run bf22494,3a9045c $reason" "$tmp/suite.steps"
sed 's/^11 success /11 cancelled /' "$tmp/steps" > "$tmp/cancelled.steps"
refused "a suite cancelled" "another step didn't pass: cancelled API doors" "$run bf22494,3a9045c $reason" "$tmp/cancelled.steps"
sed 's/^23 skipped /23 failure /' "$tmp/steps" > "$tmp/override.steps"
refused "a run on another model" "another step didn't pass: failure An override" "$run bf22494,3a9045c $reason" "$tmp/override.steps"
sed 's/^24 failure /24 skipped /' "$tmp/steps" > "$tmp/green.steps"
refused "not a mixed run" "didn't end red at \"A run with a deploy in the middle counts only once judged\"" "$run bf22494,3a9045c $reason" "$tmp/green.steps"
sed 's/^30 success Complete job$/30 failure Complete job/' "$tmp/steps" > "$tmp/job.steps"
refused "the job failed outside its steps" "another step didn't pass: failure Complete job" "$run bf22494,3a9045c $reason" "$tmp/job.steps"

# What's deployed: every side read as one commit, the block there once.
log "tafs-cloud deploying 47141599548" "$same" "deployed: mixed: tafs-cloud" > "$tmp/deploying.log"
refused "a deploy still under way at the end" "tafs-cloud was not read as one deployed commit at both ends" "$run bf22494,3a9045c $reason" "" "$tmp/deploying.log"
log "not read" "$same" "deployed: mixed: tafs-cloud" > "$tmp/unread.log"
refused "a side not read" "tafs-cloud was not read as one deployed commit at both ends (\"not read\")" "$run bf22494,3a9045c $reason" "" "$tmp/unread.log"
log "unknown" "$same" "deployed: mixed: tafs-cloud" > "$tmp/unknown.log"
refused "a side unknown" "tafs-cloud was not read as one deployed commit at both ends (\"unknown\")" "$run bf22494,3a9045c $reason" "" "$tmp/unknown.log"
grep -v '| planque |' "$tmp/log" > "$tmp/noplanque.log"
refused "a service missing from the table" "doesn't have planque once" "$run bf22494,3a9045c $reason" "" "$tmp/noplanque.log"
cat "$tmp/log" "$tmp/log" > "$tmp/twice.log"
refused "the table twice" "doesn't have tafs-cloud once" "$run bf22494,3a9045c $reason" "" "$tmp/twice.log"
grep -v 'deployed: mixed:' "$tmp/log" > "$tmp/nomixed.log"
refused "no mixed line" "no single \"deployed: mixed:\" line" "$run bf22494,3a9045c $reason" "" "$tmp/nomixed.log"
log "$end" "$same" "deployed: mixed: tafs-cloud elsewhere" > "$tmp/oddmixed.log"
refused "a mixed line that can't be read" "the mixed services (tafs-cloud elsewhere) can't be read" "$run bf22494,3a9045c $reason" "" "$tmp/oddmixed.log"
log "$end" "$same" "deployed: mixed: planque" > "$tmp/planque-only.log"
refused "a redeploy of the same commit alone" "no mixed service changed commit: nothing to judge" "$run bf22494,3a9045c $reason" "" "$tmp/planque-only.log"

# Two services deployed: each one's commits named.
planque_end="c325c29fcd1c 2026-12-03T15:50:00Z 47000000002"
log "$end" "$planque_end" "deployed: mixed: tafs-cloud planque" > "$tmp/two.log"
printf 'c325c29fcd1cb4a1e0aa5c0f2e9ad6d7b1f8e901\n' > "$tmp/planque.7cdd77c0047d.c325c29fcd1c"
holds "two services, every commit named" "tafs-cloud planque deployed during it" "$run bf22494,3a9045c,c325c29 $reason" "" "$tmp/two.log"
refused "two services, planque's left out" "planque deployed c325c29fcd1c during the run, and it isn't named" "$run bf22494,3a9045c $reason" "" "$tmp/two.log"
rm "$tmp/planque.7cdd77c0047d.c325c29fcd1c"
refused "a window that can't be listed" "planque's deploys between 7cdd77c0047d and c325c29fcd1c can't be listed" "$run bf22494,3a9045c,c325c29 $reason" "" "$tmp/two.log"
: > "$tmp/planque.7cdd77c0047d.c325c29fcd1c"
refused "a window with nothing in it" "planque moved from 7cdd77c0047d to c325c29fcd1c, and nothing it could have deployed is in between" "$run bf22494,3a9045c,c325c29 $reason" "" "$tmp/two.log"

# upgrade-deploy-window.sh, tafs-cloud: on a throwaway repository with this checkout's runtime.yml.
repo=$tmp/repo
git init -q -b main "$repo" && mkdir -p "$repo/.github/workflows" "$repo/runtime" "$repo/ios" "$repo/infra" "$repo/docs"
cp ../workflows/runtime.yml "$repo/.github/workflows/runtime.yml"
commit() { (cd "$repo" && echo "$RANDOM" >> "$1" && git add -A && git -c user.name=t -c user.email=t@example.com commit -qm "$1" && git rev-parse HEAD); }
start=$(commit ios/a.swift)
c_ios=$(commit ios/b.swift)
c_rt=$(commit runtime/a.ts)
c_infra=$(commit infra/a.sh)
c_docs=$(commit docs/x.md)
got=$(cd "$repo" && bash "$OLDPWD/../upgrade-deploy-window.sh" tafs-cloud "${start:0:12}" "${c_docs:0:12}" 2>&1)
want=$(printf '%s\n%s' "$c_infra" "$c_rt")
[ "$got" = "$want" ] && echo "ok    the tafs cloud window: the commits that touch runtime.yml's push paths" \
  || { echo "FAIL  the tafs cloud window: got \"$got\", want \"$want\""; fails=$((fails + 1)); }
if got=$(cd "$repo" && bash "$OLDPWD/../upgrade-deploy-window.sh" tafs-cloud "${c_docs:0:12}" "${start:0:12}" 2>&1); then
  echo "FAIL  a backwards tafs cloud window was listed: $got"; fails=$((fails + 1))
else echo "ok    a backwards tafs cloud window refused"; fi

[ "$fails" = 0 ] || { echo "$fails case(s) wrong"; exit 1; }
