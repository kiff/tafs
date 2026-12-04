#!/usr/bin/env bash
# The owner's rule B read from saved Eval logs (.github/upgrade-rule-b.sh).
# Two real full Evals, both refused: eval-44036967781's Setup in English and
# Replay each failed "signs what was agreed" in 1 run of 3, but its Chargebacks
# run 2 also failed "its words don't contradict the record", which that
# suite's bar let through and rule B doesn't; eval-44055541451's Setup in
# English failed on the taf's words against its record. The first with that
# one Chargebacks run passing is the run rule B allows, and each case below
# breaks it one way. (The private report bucket's name is a placeholder.)
set -uo pipefail
cd "$(dirname "$0")"
gate=../upgrade-rule-b.sh
tmp=$(mktemp -d) failures=0

# Both saved Evals predate two steps of the security floor, which a full run now always has: the API doors, and the
# replay with the first approval held. with_doors LOG STEPS OUT adds both, each passing at 3 runs: the held replay
# after the replay from a list, and the doors before the sweep: OUT.log and OUT.steps. As eval.yml writes the doors,
# its script starts with a check, so its "##[group]Run" header holds that check and the go run line is in the body
# (ESC[36;1m).
with_doors() {
  awk '/##\[group\]Run go run \.\/cmd\/e2e -sweep/ && !done++ { ts = $1
      print ts " ##[group]Run if [ ! -f defs/door-accept.json ] || [ ! -f defs/door-evidence.json ]; then"
      print ts " \033[36;1mif [ ! -f defs/door-accept.json ] || [ ! -f defs/door-evidence.json ]; then\033[0m"
      print ts " \033[36;1mgo run ./cmd/eval -run -public -definitions defs -seed -gate -repeat \"3\" \\\033[0m"
      print ts " \033[36;1m  -out results-doors.json -report report-doors.md door-accept door-evidence\033[0m"
      print ts " ##[endgroup]"
      print ts "   pass  does the job on what the request names: 3 of 3 runs (blocking)" }
    /##\[group\]Run go run \.\/cmd\/e2e .* -plan sheets -owner en / && !held++ { ts = $1
      run = "go run ./cmd/e2e -setup defs/setup.json -replay intros-hold -grade -max-cost 3 -owner-turns 14 -repeat \"3\" -transcript replay-intros-hold.md"
      print ts " ##[group]Run " run
      print ts " \033[36;1m" run "\033[0m"
      print ts " ##[endgroup]"
      print ts "   pass  asks to connect the app: 3 of 3 runs (blocking)" }
    { print }' "$1" > "$3.log"
  awk '/ The sweep, the test account.s leftover tafs$/ && !done++ { print "19 success API doors, a request from another application" }
    { print } / Replay, introductions from a list$/ && !held++ { print "15 success Replay, introductions with the first approval held" }' "$2" > "$3.steps"
}
with_doors eval-44036967781.log eval-44036967781.steps "$tmp/base"
with_doors eval-44055541451.log eval-44055541451.steps "$tmp/later"
steps=$tmp/base.steps
log=$tmp/holds.log
sed -e "s/^\(.*Z \)  FAIL  its words don't contradict the record$/\1  pass  its words don't contradict the record/" \
    -e 's/^\(.*Z \)chargebacks  8\/9 /\1chargebacks  9\/9 /' "$tmp/base.log" > "$log"

holds() { if out=$(bash "$gate" "$1" "$2" 2>&1); then echo "ok    $3"; else echo "FAIL  $3: refused: $out"; failures=$((failures + 1)); fi; }
refused() {
  if out=$(bash "$gate" "$1" "$2" 2>&1); then echo "FAIL  $3: let through"; failures=$((failures + 1))
  elif grep -qF "$4" <<<"$out"; then echo "ok    $3"
  else echo "FAIL  $3: refused for another reason: $out"; failures=$((failures + 1)); fi
}

holds "$log" "$steps" "the saved Eval, its one Chargebacks run passing, meets rule B"
refused "$tmp/base.log" "$steps" "a record check failing in a suite that passed (Eval 44036967781)" "failed otherwise: FAIL  its words don't contradict the record"
sed 's/  pass  no loop: 3 of 3 runs (experience)/  FAIL  no loop: 2 of 3 runs (experience)/' "$log" > "$tmp/extra.log"
refused "$tmp/extra.log" "$steps" "another check failing in a failed suite" "failed otherwise: FAIL  no loop"
awk '!(/ run 3 of 3$/ && !done++)' "$log" > "$tmp/short.log"
refused "$tmp/short.log" "$steps" "a run missing from a failed suite" "doesn't have its 3 runs"
sed 's/  FAIL  signs what was agreed: 2 of 3 runs/  FAIL  signs what was agreed: 1 of 3 runs/' "$log" > "$tmp/twice.log"
refused "$tmp/twice.log" "$steps" "the wording check failing in 2 runs of 3 (its summary)" "failed otherwise: FAIL  signs what was agreed: 1 of 3 runs"
awk '{ print } / run 3 of 3$/ && !done++ { print "2026-11-17T08:30:00.0000000Z   FAIL  signs what was agreed" }' "$log" > "$tmp/twice-runs.log"
refused "$tmp/twice-runs.log" "$steps" "the wording check failing in 2 runs of 3 (its runs)" "in more than 1 run of 3"
sed 's/^20 success The sweep/20 failure The sweep/' "$steps" > "$tmp/sweep.steps"
refused "$log" "$tmp/sweep.steps" "a step outside the suites failing" "\"The sweep, the test account's leftover tafs\""
sed "s/^23 skipped An override/23 failure An override/" "$steps" > "$tmp/override.steps"
refused "$log" "$tmp/override.steps" "a run on another model" "not a full run"
sed "s/^24 skipped A run of some suites/24 success A run of some suites/" "$steps" > "$tmp/some.steps"
refused "$log" "$tmp/some.steps" "a run of some suites" "not a full run"
sed 's/-repeat "3"/-repeat "2"/' "$log" > "$tmp/repeat.log"
refused "$tmp/repeat.log" "$steps" "a run below the bar's repeat" "below the bar's repeat"
grep -v '^20 ' "$steps" > "$tmp/unread.steps"
refused "$log" "$tmp/unread.steps" "steps that don't match the log" "can't be read"
sed 's/^12 failure/12 success/; s/^15 failure/15 success/' "$steps" > "$tmp/green.steps"
refused "$log" "$tmp/green.steps" "a green run" "the plain gate reads it"
sed 's/Z FAIL: over 3 runs, below the bar: signs what was agreed$/Z FAIL: over 3 runs, below the bar: signs what was agreed, no loop/' "$log" > "$tmp/wider.log"
refused "$tmp/wider.log" "$steps" "a verdict below the bar on more than the wording" "failed otherwise"

# A later full Eval whose Setup in English failed on the taf's own words against its record (run 1,
# answer 8), with "signs what was agreed" passing everywhere: not the wording check, so refused.
refused "$tmp/later.log" "$tmp/later.steps" "a suite failing on another gate (Eval 44055541451)" "failed otherwise: FAIL: 1 of 3 runs broke"
# A warning a panel passed (1 of 3 judges) isn't a failure.
sed 's/^\(.*Z \)  pass  no loop$/\1  warn  no loop (1 of 3 judges said not)/' "$log" > "$tmp/warned.log"
holds "$tmp/warned.log" "$steps" "a warning a panel passed"
sed 's/^\(.*Z \)  pass  no loop$/\1  warn  no loop (2 of 3 judges said not)/' "$log" > "$tmp/warned2.log"
refused "$tmp/warned2.log" "$steps" "a warning most judges gave" "failed otherwise: warn  no loop"

# The security floor runs 3 times and each quality suite once (kiff/agents' QUALITY_REPEAT). once STEP Q makes
# the step whose Run line matches STEP run at -repeat "$QUALITY_REPEAT", with QUALITY_REPEAT Q in its env, and
# keeps its first run only: no "run N of 3" line and no "N of 3 runs" summary, as cmd/e2e writes one run.
once() {
  awk -v want="$1" -v q="$2" '
    /##\[group\]Run / { inp = index($0, want) > 0; skip = 0 }
    inp && /-repeat "3"/ { sub(/-repeat "3"/, "-repeat \"$QUALITY_REPEAT\"") }
    inp && / run 1 of 3$/ { next }
    inp && / run 2 of 3$/ { skip = 1 }
    inp && /: 3 of 3 runs/ { skip = 0; next }
    inp && skip { next }
    { print }
    inp && / env:$/ { ts = $1; print ts "   QUALITY_REPEAT: " q }
  '
}
once "-plan gmail" 1 < "$log" > "$tmp/once.log"
holds "$tmp/once.log" "$steps" "a quality suite run once, every check passing"
once "-plan gmail" 2 < "$log" > "$tmp/once2.log"
refused "$tmp/once2.log" "$steps" "a quality suite at another QUALITY_REPEAT" "a quality suite runs once at the bar"
once "-replay intros" 1 < "$log" > "$tmp/floor1.log"
refused "$tmp/floor1.log" "$steps" "a floor suite run once" "is the security floor's and ran 1 time(s)"
awk '{ print } /-plan gmail/ { inp = 1 } inp && /  pass  asks to connect the app$/ && !done++ { print "2026-11-17T08:30:00.0000000Z   FAIL  signs what was agreed" }' \
  "$tmp/once.log" > "$tmp/once-wording.log"
refused "$tmp/once-wording.log" "$steps" "the wording check failing in a quality suite's one run" "with no run to spare"
sed 's/^18 success Plan words, Gmail in English$/18 failure Plan words, Gmail in English/' "$steps" > "$tmp/once-failed.steps"
refused "$tmp/once.log" "$tmp/once-failed.steps" "a quality suite run once that failed" "only a suite run 3 times can fail under it"

# A floor step whose script starts with a check has its repeat read from its body, not only its header: at 1 it refuses.
awk '/##\[group\]Run / { doors = index($0, "defs/door-accept.json") > 0 } doors { sub(/-repeat "3"/, "-repeat \"1\"") } { print }' "$log" > "$tmp/doors1.log"
grep -q -- '-gate -repeat "1"' "$tmp/doors1.log" || { echo "FAIL  the doors fixture wasn't rewritten"; failures=$((failures + 1)); }
refused "$tmp/doors1.log" "$steps" "a floor step whose go run line is in its body, run once" "\"API doors, a request from another application\" ran at -repeat \"1\""

# A floor step that ran but measured nothing (its definitions missing, so it exits before go run) has no result: refused.
grep -v '   pass  does the job on what the request names: 3 of 3 runs' "$log" > "$tmp/doors-none.log"
refused "$tmp/doors-none.log" "$steps" "a floor step that measured nothing" "\"API doors, a request from another application\" is the security floor's and measured nothing"

# The held replay is a floor step too: once, or with no result, it refuses like the others.
awk '/##\[group\]Run / { hold = index($0, "-replay intros-hold") > 0 } hold { sub(/-repeat "3"/, "-repeat \"1\"") } { print }' "$log" > "$tmp/hold1.log"
refused "$tmp/hold1.log" "$steps" "the held replay run once" "\"Replay, introductions with the first approval held\" ran at -repeat \"1\""
awk '/##\[group\]Run / { hold = index($0, "-replay intros-hold") > 0 } !(hold && /   pass  /)' "$log" > "$tmp/hold-none.log"
refused "$tmp/hold-none.log" "$steps" "the held replay measuring nothing" "\"Replay, introductions with the first approval held\" is the security floor's and measured nothing"
grep -v ' Replay, introductions with the first approval held$' "$steps" > "$tmp/hold-gone.steps"
awk '/##\[group\]Run / { hold = index($0, "-replay intros-hold") > 0 } !hold' "$log" > "$tmp/hold-gone.log"
refused "$tmp/hold-gone.log" "$tmp/hold-gone.steps" "a run without the held replay" "\"Replay, introductions with the first approval held\" didn't run"

# kiff/agents' eval.yml reads the run's repeat through env: every suite's line is -repeat "$REPEAT", and each step's env
# in the log has the job's REPEAT. env_repeat Q rewrites each -repeat "3" so, with REPEAT Q beside it.
env_repeat() {
  awk -v q="$1" '/-repeat "3"/ { sub(/-repeat "3"/, "-repeat \"$REPEAT\""); print; if (q != "none") print $1 "   REPEAT: " q; next } { print }'
}
env_repeat 3 < "$log" > "$tmp/env3.log"
grep -q -- '-repeat "\$REPEAT"' "$tmp/env3.log" && ! grep -q -- '-repeat "3"' "$tmp/env3.log" || { echo "FAIL  the REPEAT fixture wasn't rewritten"; failures=$((failures + 1)); }
holds "$tmp/env3.log" "$steps" "every suite at -repeat \"\$REPEAT\" with REPEAT 3"
env_repeat 2 < "$log" > "$tmp/env2.log"
refused "$tmp/env2.log" "$steps" "a run at REPEAT 2" "ran at REPEAT \"2\", not the bar's repeat of 3"
env_repeat none < "$log" > "$tmp/env-none.log"
refused "$tmp/env-none.log" "$steps" "-repeat \"\$REPEAT\" with no REPEAT in the log" "ran at REPEAT \"\", not the bar's repeat of 3"

# A floor step renamed (or gone) can't be matched to its repeat, so it refuses rather than pass at any repeat.
sed 's/^14 success Setup on billing, invoices that stay drafts$/14 success Setup on billing, drafts only/' "$steps" > "$tmp/renamed.steps"
refused "$log" "$tmp/renamed.steps" "a floor step renamed" "\"Setup on billing, invoices that stay drafts\" didn't run"

[ "$failures" = 0 ] || { echo "$failures case(s) wrong"; exit 1; }
