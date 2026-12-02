#!/usr/bin/env bash
# Which Eval the gate reads (upgrade-measured.sh), on saved API answers.
set -euo pipefail
cd "$(dirname "$0")"
s=../upgrade-measured.sh
fails=0
want() { local got; got=$(bash "$s" "$1" . 2>&1) || true; [ "$got" = "$2" ] || { echo "FAIL: $1: got \"$got\", want \"$2\""; fails=$((fails + 1)); }; }
# A Bedrock night that ran nothing is passed over; the run before it is read, with the tafs ref its title names.
want runs-bedrock-night.json "success aaa2 302 3b2884f7a1b2"
# A red run whose eval job ran is the one read: it closes the gate, as it should.
want runs-red.json "failure bbb2 402 -"
# No run ran its eval job: nothing to read.
want runs-none.json "no completed Eval on main ran its eval job"
# A title that only mentions something like a ref, not as ", tafs <sha>", names none.
want runs-badtitle.json "success ddd1 601 -"
if [ "$fails" -gt 0 ]; then echo "$fails failed"; exit 1; fi
echo "upgrade-measured: every case holds"
