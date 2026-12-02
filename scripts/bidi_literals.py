"""No raw direction control in code: a character that turns text around is written as an escape, so a reader sees it.

U+202A to U+202E (embeddings and overrides) and U+2066 to U+2069 (isolates) can make a line read differently from
what it does. In code and tests each one is written as an escape (`\\u202E`, `\\u{202E}` in a Swift string), with no
change to what the code does. Words and resources keep them as they are: right-to-left languages isolate their
placeholders with U+2066 and U+2069, so `app/strings/`, `*/res/values*/strings.xml` and `*.xcstrings` may hold them.

Run from the repository's root: `python3 scripts/bidi_literals.py`. It prints each file, line and column, and exits 1;
else "clean". `--file PATH` checks one file's text instead, whatever its path (the test uses it).
"""

import re
import subprocess
import sys

CONTROLS = frozenset(chr(c) for c in [*range(0x202A, 0x202F), *range(0x2066, 0x206A)])

# Words and resources, where right-to-left languages isolate their placeholders.
ALLOWED = re.compile(r"^app/strings/|/res/values[^/]*/strings\.xml$|\.xcstrings$")


def found(text):
    """Each raw control in text, as (line, column, code point), lines and columns from 1."""
    out = []
    for n, line in enumerate(text.split("\n"), 1):
        for col, ch in enumerate(line, 1):
            if ch in CONTROLS:
                out.append((n, col, f"U+{ord(ch):04X}"))
    return out


def allowed(path):
    return bool(ALLOWED.search(path))


def tracked():
    return [p for p in subprocess.run(["git", "ls-files", "-z"], capture_output=True, check=True).stdout.decode().split("\0") if p]


def main():
    if len(sys.argv) == 3 and sys.argv[1] == "--file":
        paths = [sys.argv[2]]
        check_all = True
    elif len(sys.argv) == 1:
        paths = tracked()
        check_all = False
    else:
        print("usage: bidi_literals.py [--file PATH]", file=sys.stderr)
        return 2
    bad = []
    for path in paths:
        if not check_all and allowed(path):
            continue
        try:
            with open(path, encoding="utf-8") as f:
                text = f.read()
        except (UnicodeDecodeError, IsADirectoryError, FileNotFoundError):
            continue
        bad += [(path, n, col, cp) for n, col, cp in found(text)]
    if bad:
        print("A raw direction control in code: write it as an escape (\\u202E; in a Swift string \\u{202E}).")
        for path, n, col, cp in bad:
            print(f"{path}:{n}:{col}: {cp}")
        return 1
    print("clean")
    return 0


if __name__ == "__main__":
    sys.exit(main())
