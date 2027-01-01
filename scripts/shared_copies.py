#!/usr/bin/env python3
"""Each file that this repository and another keep as one contract is the same in both, byte for byte.

    python3 -I scripts/shared_copies.py                 main (this checkout) against each partner's main
    python3 -I scripts/shared_copies.py --base <sha>    a pull request, whose base is <sha>

A change to one lands as a pair, one pull request on each side, merged back to back, so for a while one side's pull
request differs from the other side's main by design. On a pull request a file passes when its partner's main matches
the base's copy (the mains agree, and a change here is named so its partner isn't forgotten) or this pull request's own
(the partner merged first), and when the pull request doesn't touch it: a pair that's half in is named there, and holds
nobody else's change. On main any difference fails, so half a pair never stays merged unseen. A partner's copy that
can't be read fails: nothing was compared.
"""

import argparse
import subprocess
import sys
import time
import urllib.error
import urllib.request

AGENTS, PLANQUE = "kiff/agents", "kiff/planque"

# Our copy, the repository that keeps the other, and its path there.
SHARED = [
    ("contracts/coach-result-fields.json", AGENTS, "tool/show/testdata/tafs-result-fields.json"),
    ("contracts/chrome-connections.json", PLANQUE, "internal/planque/testdata/chrome-connections.json"),
    ("contracts/chrome-welcome.json", PLANQUE, "internal/planque/testdata/chrome-welcome.json"),
    ("contracts/pay-ended.json", PLANQUE, "internal/payjob/testdata/pay-ended.json"),
    ("contracts/sign-in-view.json", PLANQUE, "internal/planque/testdata/sign-in-view.json"),
    ("contracts/sign-in-view-refused.json", PLANQUE, "internal/planque/testdata/sign-in-view-refused.json"),
    ("contracts/sign-in-view-signing-in.json", PLANQUE, "internal/planque/testdata/sign-in-view-signing-in.json"),
    ("vectors/browser-acts.json", PLANQUE, "internal/browser/testdata/browser-acts.json"),
    ("vectors/browser-read.json", PLANQUE, "internal/browser/testdata/browser-read.json"),
    ("vectors/browser-sends.json", PLANQUE, "internal/browser/testdata/browser-sends.json"),
    ("vectors/card-mask.json", PLANQUE, "internal/browser/testdata/card-mask.json"),
    ("vectors/chrome-look-seal.json", PLANQUE, "internal/planque/testdata/chrome-look-seal.json"),
    ("vectors/chrome-relay.json", PLANQUE, "internal/planque/testdata/chrome-relay.json"),
    ("vectors/chrome-release.json", PLANQUE, "internal/planque/testdata/chrome-release.json"),
    ("vectors/chrome-seal.json", PLANQUE, "internal/planque/testdata/chrome-seal.json"),
    ("vectors/consent-wall.json", PLANQUE, "internal/browser/testdata/consent-wall.json"),
    ("vectors/fresh-landed.json", PLANQUE, "internal/planque/testdata/fresh-landed.json"),
    ("vectors/fresh-moves.json", PLANQUE, "internal/planque/testdata/fresh-moves.json"),
    ("vectors/grant-digest.json", PLANQUE, "internal/planque/testdata/grant-digest.json"),
    ("vectors/page-look.json", PLANQUE, "internal/browser/testdata/page-look.json"),
    ("vectors/page-refused.json", PLANQUE, "internal/browser/testdata/page-refused.json"),
    ("vectors/text-secret-mask.json", PLANQUE, "internal/browser/testdata/text-secret-mask.json"),
    ("vectors/url-mask.json", PLANQUE, "internal/browser/testdata/url-mask.json"),
]


def verdict(ours, theirs, base=None, pull=False):
    """(passes, why) for one file: its bytes here, at its partner's main, and at a pull request's base (None: not there)."""
    if theirs is None:
        return False, "the partner's copy couldn't be read: nothing was compared"
    if ours is None:
        return False, "it's on the list and isn't here"
    if not pull:
        return ours == theirs, "the same" if ours == theirs else "differs: one side of a change is missing"
    if ours == theirs:
        return True, "the same" if base == ours else "the partner has it already: merging this completes the pair"
    if base == theirs:
        return True, "changed here: its partner's change merges with this one, back to back"
    if base is not None and ours == base:
        return True, "the mains differ, and this change doesn't touch it: main's own check says so until the pair is whole"
    return False, "the partner's main matches neither the base's copy nor this one: the mains drifted, or the halves differ"


def at_main(repo, path):
    url = f"https://raw.githubusercontent.com/{repo}/main/{path}"
    for wait in (1, 3, 0):
        try:
            with urllib.request.urlopen(url, timeout=20) as r:
                return r.read()
        except (urllib.error.URLError, TimeoutError):
            time.sleep(wait)
    return None


def here(path):
    try:
        with open(path, "rb") as f:
            return f.read()
    except FileNotFoundError:
        return None


def at_base(sha, path):
    r = subprocess.run(["git", "show", f"{sha}:{path}"], capture_output=True)
    return r.stdout if r.returncode == 0 else None


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--base", help="a pull request's base commit")
    base = p.parse_args().base
    failed = 0
    for path, repo, theirs in SHARED:
        ok, why = verdict(here(path), at_main(repo, theirs), at_base(base, path) if base else None, bool(base))
        failed += not ok
        kind = "" if why == "the same" else "::notice::" if ok else "::error::"
        print(f"{kind}{path} and {repo}'s {theirs}: {why}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
