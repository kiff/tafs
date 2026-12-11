#!/usr/bin/env bash
# Which Eval the gate reads (upgrade-measured.sh), on saved API answers, and whether the plain gate could open on it.
set -euo pipefail
cd "$(dirname "$0")"
s=../upgrade-measured.sh
A=4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f
C=3b2884f7a1b2c3d4e5f60718293a4b5c6d7e8f90
B=c56eef6e205c6312fe9c7da4cdf03c15efa0afd7
fails=0
fail() { echo "FAIL: $*"; fails=$((fails + 1)); }
# want <runs.json> <what's read> [opens|shut]: the reader's line, and whether the plain gate opens on it: --opens on
# its conclusion and the commit --measured gives the plain gate (the counted one).
want() {
  local got gate=shut; got=$(bash "$s" "$1" . 2>&1) || true
  [ "$got" = "$2" ] || fail "$1: got \"$got\", want \"$2\""
  local conclusion _sha _id titled counted measured; read -r conclusion _sha _id titled counted <<<"$got"
  measured=$(bash "$s" --measured "" "${titled:--}" "${counted:--}")
  bash "$s" --opens "$conclusion" "$measured" && gate=opens
  [ -z "${3:-}" ] || [ "$gate" = "$3" ] || fail "$1: the gate $gate, want $3"
}
code() { local want_code=$1 got=0; shift; bash "$s" "$@" >/dev/null 2>&1 || got=1; [ "$got" = "$want_code" ] || fail "$*: exit $got, want $want_code"; }

# A Bedrock night that ran nothing is passed over; the green run before it is read, with the commit its Counts step names.
want runs-bedrock-night.json "success aaa2 302 $C $C" opens
# A red run is read: it shuts the gate.
want runs-red.json "failure bbb2 402 - -" shut
want runs-none.json "no completed Eval on main ran its eval job"
# A title never names the commit the plain gate holds main to, a full sha at its end or not: only the Counts step
# does. (Its full-sha end is read for the owner's override and a judged mixed run alone, the fourth field.)
want runs-badtitle.json "success ddd1 601 - -" shut
want runs-short.json "success eee1 701 - -" shut
want runs-notlast.json "success fff1 801 - -" shut
want runs-notend.json "success fff2 811 - -" shut
want runs-forged-title.json "success sss2 1012 $B -" shut
# A run of some cases, or on another model, ran its own "doesn't count" step: passed over, so it never hides the full
# Eval before it, green or red. With nothing but cases runs, there's no Eval to read.
want runs-cases-after-full.json "success ggg1 901 $A $A" opens
want runs-cases-red.json "failure hhh1 911 $A -" shut
want runs-cases-only.json "no completed Eval on main ran its eval job"
want runs-override-named.json "failure kkk1 941 $A -" shut
# The steps decide, never the title: a title that says cases on a run that ran no such step is read; an ordinary title
# on a run that ran the cases step is passed over.
want runs-cases-title-only.json "failure ttt2 1022 - -" shut
want runs-ordinary-title.json "failure uuu1 1031 $A -" shut
# Read, and red, so the gate stays shut though a green run that counted is before it: a run at another repeat (the
# owner's override takes a later one as the latest Eval), one with not_for_the_gate, a full run that failed.
want runs-repeat-after-full.json "failure jjj2 932 $A -" shut
want runs-not-for-the-gate.json "failure rrr2 1002 $B -" shut
want runs-red-after-green.json "failure vvv2 1042 $B -" shut
# The Counts step names the commit only when exactly one, by its full name, succeeded with a full sha.
want runs-counts-not-ok.json "success www2 1052 - -" shut
want runs-counts-red.json "success xxx2 1062 - -" shut
want runs-counts-two.json "success yyy2 1072 - -" shut
want runs-counts-short.json "success zzz2 1082 - -" shut
want runs-counts-unfilled.json "success aab2 1092 - -" shut
want runs-counts-renamed.json "success aac2 1102 - -" shut
want runs-counts-long.json "success aad2 1112 - -" shut
# Jobs that can't be read, or weren't fetched, are never passed over: nothing is read, and the gate refuses.
want runs-unreadable.json "run 952's jobs can't be read, so it isn't passed over: nothing is read"
want runs-unfetched.json "run 982's jobs can't be read, so it isn't passed over: nothing is read"
# upgrade.yml fetches jobs until --reads says 0, by the same rule.
code 0 --reads 901.json; code 0 --reads 932.json; code 0 --reads 1002.json; code 0 --reads 1022.json; code 0 --reads 952.json
code 1 --reads 902.json; code 1 --reads 942.json; code 1 --reads 1032.json; code 1 --reads 501.json
# The commit main is held to: with neither owner_override nor mixed_judged, the plain gate's, the counted one; with
# either, the one the title ends with (upgrade.yml). Nothing else is taken.
[ "$(bash "$s" --measured "" "$B" "$A")" = "$A" ] || fail "--measured, plain: not the counted commit"
[ "$(bash "$s" --measured "" "$B" -)" = - ] || fail "--measured, plain: a title's commit stood in for none counted"
[ "$(bash "$s" --measured "48337502286 48337502287 - why" "$B" "$A")" = "$B" ] || fail "--measured, an override: not the title's commit"
[ "$(bash "$s" --measured "48337502286" "$B" -)" = "$B" ] || fail "--measured, a judged mixed run: not the title's commit"
# upgrade.yml calls the reader, --measured and --opens exactly so, once each: the owner's two inputs go to --measured
# as they are, and the commit it gives is the one --opens and the sources check read. A failing reader stops the step.
yml=../workflows/upgrade.yml
for line in \
  'if ! measured_line=$(bash .github/upgrade-measured.sh eval.runs eval.jobs 2>eval.why); then' \
  'read -r conclusion agents_sha run_id named counted <<<"$measured_line"' \
  'measured=$(bash .github/upgrade-measured.sh --measured "$OWNER_OVERRIDE$MIXED_JUDGED" "$named" "$counted")' \
  'if bash .github/upgrade-measured.sh --opens "$conclusion" "$measured" && git diff --quiet "$measured" HEAD -- $sources; then'; do
  [ "$(grep -cxF "          $line" "$yml")" = 1 ] || fail "upgrade.yml doesn't hold, once: $line"
done
for call in 'upgrade-measured.sh eval.runs' 'upgrade-measured.sh --measured' 'upgrade-measured.sh --opens'; do
  [ "$(grep -cF "$call" "$yml")" = 1 ] || fail "upgrade.yml calls $call other than once"
done
# Only a green run that names a full commit can open the gate.
code 0 --opens success "$A"
code 1 --opens success -; code 1 --opens success 3b2884f7a1b2; code 1 --opens success "${A}x"; code 1 --opens failure "$A"
if [ "$fails" -gt 0 ]; then echo "$fails failed"; exit 1; fi
echo "upgrade-measured: every case holds"
