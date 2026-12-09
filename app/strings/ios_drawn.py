"""The iPhone and iPad app's lines that can open on a value or on Latin words in a right-to-left language, where a
screen draws them.

A line in `generate.drawn_keys` (`{taf} بانتظارك`, `Gmail: …` in Arabic, Hebrew or Urdu) could read left to right
where it's drawn. A screen draws it through its twin, `Words.Drawn.…`, which adds the mark for the app's language at
draw time (DrawnLines.swift, contracts/flows/rtl-lines.json). The bare `Words.…` stays for whatever is copied, sent
or compared, so none of that ever carries a mark. This scans `ios/Tafs` for a drawing call (`Text(`, `Label(`, …) on
the same line as a bare accessor of such a key. A line that also copies, shares or sends is left for a person to split,
and listed.

    python3 app/strings/ios_drawn.py           lists what is left, as file:line: accessor
    python3 app/strings/ios_drawn.py --write   draws each one through its twin
"""
import os
import re
import sys

import generate

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
SOURCES = os.path.join(REPO, "ios", "Tafs")

# The generated accessors themselves.
SKIPPED = {"Design/Words.swift"}
# A call that draws its words: a view's text, a title, a label VoiceOver reads.
DRAWS = re.compile(r"(?<![\w.])(Text|Label|Button|Link|Toggle|Section|Picker|LabeledContent|TextField|SecureField)\("
                   r"|\.(navigationTitle|accessibilityLabel|accessibilityHint|accessibilityValue|alert|confirmationDialog|help)\(")
# A line that also takes words out of the screen: those keep the bare line, so a person splits it.
LEAVES = re.compile(r"\b(Clipboard\.copy|UIPasteboard|ShareLink|activityItems|\.send\(|\.post\(|httpBody)")
# An accessor: `Words.Alert.tafNeedsYou`, `Words.Drawn.Alert.tafNeedsYou`.
ACCESSOR = re.compile(r"\bWords((?:\.[A-Z]\w*)+)\.([a-z]\w*)\b")


def accessor(key):
    """A key's accessor as Words.swift writes it: `alert.taf_needs_you` is `Words.Alert.tafNeedsYou`."""
    parts = key.split(".")
    return ".".join(["Words"] + [generate.camel(p, upper=True) for p in parts[:-1]] + [generate.camel(parts[-1])])


def drawn_accessors(folder=generate.HERE):
    """The bare accessors whose line has a drawn twin, by accessor."""
    lines = generate.load_lines(folder)
    shipped = generate.languages(folder)["shipped"]
    return {accessor(key) for key in generate.drawn_keys(lines, shipped)}


def sources(root=SOURCES):
    for folder, _, names in os.walk(root):
        for name in sorted(names):
            path = os.path.join(folder, name)
            rel = os.path.relpath(path, root).replace(os.sep, "/")
            if name.endswith(".swift") and rel not in SKIPPED:
                yield rel, path


def scan(text, drawn):
    """Each (line number, accessor, leaves) on a drawing line of [text] that draws a bare accessor in [drawn]."""
    out = []
    for n, line in enumerate(text.split("\n"), 1):
        if not DRAWS.search(line.split("//", 1)[0]):
            continue
        for m in ACCESSOR.finditer(line):
            name = m.group(0)
            if name in drawn:
                out.append((n, name, bool(LEAVES.search(line))))
    return out


def rewrite(text, drawn):
    """[text] with each bare accessor in [drawn] on a drawing line drawn through its twin, except on a line that also
    takes words out of the screen."""
    lines = text.split("\n")
    for i, line in enumerate(lines):
        if not DRAWS.search(line.split("//", 1)[0]) or LEAVES.search(line):
            continue
        lines[i] = ACCESSOR.sub(lambda m: "Words.Drawn" + m.group(0)[len("Words"):] if m.group(0) in drawn else m.group(0), line)
    return "\n".join(lines)


def left(root=SOURCES, drawn=None):
    """What is still drawn bare, as `file:line: accessor` (with "copies too" where a person splits the line)."""
    drawn = drawn if drawn is not None else drawn_accessors()
    out = []
    for rel, path in sources(root):
        with open(path, encoding="utf-8") as f:
            for n, name, leaves in scan(f.read(), drawn):
                out.append(f"{rel}:{n}: {name}" + ("  (copies too: split the line)" if leaves else ""))
    return out


def main(argv):
    drawn = drawn_accessors()
    if "--write" in argv:
        for rel, path in sources():
            with open(path, encoding="utf-8") as f:
                text = f.read()
            new = rewrite(text, drawn)
            if new != text:
                with open(path, "w", encoding="utf-8", newline="\n") as f:
                    f.write(new)
                print(f"drew {rel} through Words.Drawn")
    rest = left(drawn=drawn)
    print("\n".join(rest) if rest else "nothing drawn bare")
    return 1 if rest else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
