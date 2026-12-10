"""What a pull request may change in the served words (held.json, served_ok.json, README "Served words").

A served line reaches every install at the next runtime deploy, on whatever screen each build shows it, so:

- **a key's meaning never changes.** An English line that changes under the same key needs a commit message in the
  pull request naming it (`same-meaning: <key>`), which the Words read then checks. A sentence that says something new
  is a new key. A held key is never served, so it changes with a build and needs no such line.
- **every new key is decided.** A key that isn't on the base yet, outside a held file, is listed in held.json or in
  served_ok.json, as the Words read decides. No list of words decides it.

    python3 app/strings/served_check.py --base <the pull request's base commit>
"""
import argparse
import json
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import generate  # noqa: E402
import served  # noqa: E402

SAME_MEANING = re.compile(r"^same-meaning:[ \t]*(.+)$", re.MULTILINE)


def named_same(messages):
    """The keys commit messages name as keeping their meaning: `same-meaning: a.b, c.d` on a line of its own."""
    keys = set()
    for m in SAME_MEANING.finditer(messages):
        keys |= {k for k in re.split(r"[\s,]+", m.group(1)) if k}
    return keys


def refusals(base, head, rules, ok, messages):
    """What the check refuses, one line each: `base` and `head` are English's lines by key before and after."""
    out = []
    same = named_same(messages)
    for key in sorted(head):
        if served.held(key, rules):
            continue
        if key not in base:
            if key not in ok:
                out.append(f"{key} is a new key: list it in app/strings/held.json or app/strings/served_ok.json, "
                           "as the Words read decides")
        elif head[key] != base[key] and key not in same:
            out.append(f"{key}'s English line changed: a served line reaches every build, so a new meaning is a new key; "
                       f"if it means the same, say so in a commit message (same-meaning: {key})")
    return out


ROOT = os.path.dirname(os.path.dirname(HERE))


def _git(*args):
    return subprocess.run(["git", *args], check=True, capture_output=True, text=True, cwd=ROOT).stdout


def english_at(rev):
    """English's lines by key at a commit, read from git, as generate.load reads the files."""
    lines = {}
    for path in _git("ls-tree", "--name-only", rev, "--", "app/strings/en/").split():
        if path.endswith(".json"):
            lines.update(json.loads(_git("show", f"{rev}:{path}")))
    return lines


def main(argv):
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("--base", required=True, help="the pull request's base commit")
    a = p.parse_args(argv)
    with open(os.path.join(HERE, "served_ok.json"), encoding="utf-8") as f:
        ok = set(json.load(f)["keys"])
    found = refusals(english_at(a.base), generate.load("en"), served.load_held(), ok,
                     _git("log", "--format=%B", f"{a.base}..HEAD"))
    for line in found:
        print(line, file=sys.stderr)
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
