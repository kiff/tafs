"""No raw direction control or other invisible character in code: each is written as an escape, so a reader sees it.

Two rules:

- **Direction controls.** U+202A to U+202E (embeddings and overrides) and U+2066 to U+2069 (isolates) can make a line
  read differently from what it does. No tracked file holds one raw, except words and resources: right-to-left
  languages isolate their placeholders with U+2066 and U+2069, so `app/strings/`, `*/res/values*/strings.xml`,
  `*.xcstrings` and `chrome/_locales/` may.
- **Other invisible characters in code.** Every other format character (Unicode category Cf: LRM, RLM, ALM,
  zero-width space and joiners, the byte-order mark) and the line and paragraph separators (U+2028, U+2029) can't be
  seen in review either. A code file (by its extension: CODE below) holds none raw. The runtime's words
  (`runtime/src/cloud/words/`) may, as right-to-left languages mark a placeholder's direction with RLM, and Nepali
  joins letters with ZWJ.

In code each one is written as an escape (`\\u202E`; in a Swift string `\\u{202E}`), with no change to what the code
does.

Run from the repository's root: `python3 scripts/bidi_literals.py`. It prints each file, line and column, and exits 1;
else "clean". `--file PATH` checks one file as code, whatever its path (the test uses it).
"""

import re
import subprocess
import sys
import unicodedata

CONTROLS = frozenset(chr(c) for c in [*range(0x202A, 0x202F), *range(0x2066, 0x206A)])

# Words and resources, where right-to-left languages isolate their placeholders.
ALLOWED = re.compile(r"^app/strings/|^chrome/_locales/|/res/values[^/]*/strings\.xml$|\.xcstrings$")

# Code files, by extension, which hold no invisible character raw.
CODE = re.compile(r"\.(kt|kts|java|swift|ts|tsx|js|mjs|cjs|py|sh|rb|yml|yaml|toml|gradle)$")

# The runtime's words: code files whose strings may mark direction or join letters.
WORDS_IN_CODE = re.compile(r"^runtime/src/cloud/words/")


def invisible(ch):
    return ch in CONTROLS or unicodedata.category(ch) in ("Cf", "Zl", "Zp")


def found(text, every_invisible=False):
    """Each raw direction control in text (with every_invisible, each invisible character), as (line, column, code
    point), lines and columns from 1."""
    test = invisible if every_invisible else CONTROLS.__contains__
    out = []
    for n, line in enumerate(text.split("\n"), 1):
        for col, ch in enumerate(line, 1):
            if test(ch):
                out.append((n, col, f"U+{ord(ch):04X}"))
    return out


def allowed(path):
    """Whether path may hold raw direction controls (words and resources)."""
    return bool(ALLOWED.search(path))


def is_code(path):
    """Whether path holds no invisible character raw: a code file that isn't words."""
    return bool(CODE.search(path)) and not WORDS_IN_CODE.search(path) and not allowed(path)


def tracked():
    return [p for p in subprocess.run(["git", "ls-files", "-z"], capture_output=True, check=True).stdout.decode().split("\0") if p]


def main():
    if len(sys.argv) == 3 and sys.argv[1] == "--file":
        checks = [(sys.argv[2], True)]
    elif len(sys.argv) == 1:
        checks = [(p, is_code(p)) for p in tracked() if not allowed(p)]
    else:
        print("usage: bidi_literals.py [--file PATH]", file=sys.stderr)
        return 2
    bad = []
    for path, code in checks:
        try:
            with open(path, encoding="utf-8") as f:
                text = f.read()
        except (UnicodeDecodeError, IsADirectoryError, FileNotFoundError):
            continue
        bad += [(path, n, col, cp) for n, col, cp in found(text, every_invisible=code)]
    if bad:
        print("A raw direction control or invisible character: in code, write it as an escape (\\u202E; in a Swift "
              "string \\u{202E}).")
        for path, n, col, cp in bad:
            print(f"{path}:{n}:{col}: {cp}")
        return 1
    print("clean")
    return 0


if __name__ == "__main__":
    sys.exit(main())
