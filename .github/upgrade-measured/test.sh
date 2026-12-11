#!/usr/bin/env bash
# Which Eval the gate reads (upgrade-measured.sh), on saved API answers.
set -euo pipefail
cd "$(dirname "$0")"
s=../upgrade-measured.sh
fails=0
want() { local got; got=$(bash "$s" "$1" . 2>&1) || true; [ "$got" = "$2" ] || { echo "FAIL: $1: got \"$got\", want \"$2\""; fails=$((fails + 1)); }; }
# A Bedrock night that ran nothing is passed over; the run before it is read, with the tafs ref its title names.
want runs-bedrock-night.json "success aaa2 302 3b2884f7a1b2c3d4e5f60718293a4b5c6d7e8f90"
# A red run whose eval job ran is the one read: it closes the gate, as it should.
want runs-red.json "failure bbb2 402 -"
# No run ran its eval job: nothing to read.
want runs-none.json "no completed Eval on main ran its eval job"
# A title whose ", tafs <sha>" isn't a full sha at its very end names none.
want runs-badtitle.json "success ddd1 601 -"
want runs-short.json "success eee1 701 -"
want runs-notend.json "success fff2 811 -"
# A run on another model or effort never counts either: with nothing else, there's no Eval to read.
want runs-notlast.json "no completed Eval on main ran its eval job"
# A run of some cases never counts (kiff/agents' cases input): a later one is passed over, and the full Eval before it
# is read with its own tafs ref, green or red. With nothing but cases runs, there's no Eval to read.
want runs-cases-after-full.json "success ggg1 901 4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f"
want runs-cases-red.json "failure hhh1 911 4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f"
want runs-cases-only.json "no completed Eval on main ran its eval job"
# A run at another repeat is still read: the owner's override takes a later one, at the bar's repeat or more, as the
# latest Eval (upgrade.yml), so passing it over would refuse every override.
want runs-repeat-after-full.json "success jjj2 932 4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f"
# An override run as kiff/agents titles it (the label before the tafs commit) is passed over though it names a commit:
# the red full Eval before it is read.
want runs-override-named.json "failure kkk1 941 4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f"
# upgrade.yml fetches jobs only for the runs that can count, by the same rule.
counting() { local got; got=$(bash "$s" --counting "$1" | tr '\n' ' '); [ "$got" = "$2" ] || { echo "FAIL: --counting $1: got \"$got\", want \"$2\""; fails=$((fails + 1)); }; }
counting runs-cases-after-full.json "901 "
counting runs-cases-only.json ""
counting runs-bedrock-night.json "303 302 301 "
counting runs-notlast.json ""
counting runs-repeat-after-full.json "932 931 "
counting runs-override-named.json "941 "
# Only a green run that names its tafs commit can open the plain gate (upgrade.yml reads --opens): green with a
# commit opens; green with none, or with less than a full sha, doesn't; red doesn't.
opens() { local got=0; bash "$s" --opens "$1" "$2" || got=1; [ "$got" = "$3" ] || { echo "FAIL: --opens $1 $2: exit $got, want $3"; fails=$((fails + 1)); }; }
opens success 4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f 0
opens success - 1
opens success 3b2884f7a1b2 1
opens success 4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7fx 1
opens failure 4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f 1
if [ "$fails" -gt 0 ]; then echo "$fails failed"; exit 1; fi
echo "upgrade-measured: every case holds"
