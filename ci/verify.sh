#!/usr/bin/env bash
# kiff-verify's run of this commit, the parts that aren't an app: the same commands as the test jobs of runtime.yml,
# references.yml (with changelog's unit tests), strings.yml, hosts.yml, routes.yml, upgrade-gate.yml, chrome.yml's
# unit tests and chrome-package.yml's checks, and nothing else. Android, iOS and the Mac build on GitHub only. The
# build holds no secret.
set -euo pipefail
cd "$(dirname "$0")/.."
( cd runtime && npm ci && npm run typecheck && npm test && npm run bundle-loads )
pattern='kiff-cloud''#|kiff/kiff''-cloud|[Tt]he ''PM\b'
if git grep -nE "$pattern" -- .; then echo "a private reference is in the tree" >&2; exit 1; fi
python3 -W error -m unittest scripts/test_public_text.py
python3 scripts/public_text.py
python3 -W error -m unittest discover -s scripts -p 'test_*.py'
python3 -W error -m unittest discover -s app/strings
python3 app/strings/generate.py --check
python3 -W error -m unittest discover -s app -p test_hosts.py
python3 -W error -m unittest discover -s app -p test_routes.py
python3 app/routes.py --check
for t in upgrade-rule-b upgrade-override upgrade-owner-go upgrade-measured; do bash ".github/$t/test.sh"; done
( cd chrome && node --test test/*.test.js )
for t in test_package test_icons test_manifest; do python3 -m unittest "chrome/store/$t.py"; done
python3 chrome/store/package.py --check
echo "verified: $(git rev-parse HEAD)"
