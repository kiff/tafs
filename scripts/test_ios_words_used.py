"""Two checks that need no Mac, so a change to the words alone can skip the watch and the UI tests on a Mac (ios.yml's
`changes`) without either breaking unseen:

- the watch: every `Words.…` name the watch's targets use is still in the generated `ios/Tafs/Design/Words.swift`, with
  the labels a call gives it. The watch compiles that file, and the `Tafs` scheme `test` runs doesn't build the watch;
- the iPhone's UI tests: every literal a UI test finds an element by is still something the app draws, either an English
  line in `app/strings/en/` or a name written in the app's own source."""
import glob
import json
import os
import re
import unittest

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
WORDS = os.path.join(ROOT, "ios", "Tafs", "Design", "Words.swift")
WATCH = ["ios/TafsWatch", "ios/TafsWatchTests", "ios/TafsWatchWidgets", "ios/WatchShared", "ios/Shared"]


def swift_files(folders):
    for folder in folders:
        yield from glob.glob(os.path.join(ROOT, folder, "**", "*.swift"), recursive=True)


def generated_names(text):
    """Each name `Words.swift` declares, as `Words.A.b`, with its call's labels (None for a property)."""
    names = {}
    stack = []
    depth = 0
    for line in text.splitlines():
        code = re.sub(r'"(?:[^"\\]|\\.)*"', '""', line)
        opened = re.match(r"\s*(?:public\s+|internal\s+)?enum\s+(\w+)", code)
        member = re.match(r"\s*(?:public\s+|internal\s+)?(?:nonisolated(?:\(unsafe\))?\s+)?(?:private\s+|fileprivate\s+)?static\s+(var|let|func)\s+(\w+)\s*(\(([^)]*)\))?", code)
        if member and stack:
            path = ".".join(name for name, _ in stack + [(member.group(2), 0)])
            labels = None
            if member.group(1) == "func":
                labels = []
                for param in filter(None, (p.strip() for p in (member.group(4) or "").split(","))):
                    first = param.split(":")[0].split()
                    labels.append(first[0])
            names[path] = labels
        if opened:
            stack.append((opened.group(1), depth))
        depth += code.count("{") - code.count("}")
        while stack and depth <= stack[-1][1]:
            stack.pop()
    return names


def used_names(paths):
    """Each `Words.…` the files use, with the labels each call gives, as {name: [labels per call]}."""
    used = {}
    for path in paths:
        with open(path, encoding="utf-8") as f:
            text = f.read()
        for m in re.finditer(r"\bWords((?:\.[A-Za-z_]\w*)+)(\(([^()]*)\))?", text):
            name = "Words" + m.group(1)
            labels = None
            if m.group(2) is not None:
                labels = [a.split(":")[0].strip() for a in m.group(3).split(",") if ":" in a]
            used.setdefault(name, []).append(labels)
    return used


def ui_test_literals():
    """Each literal a UI test finds an element by (`app.buttons["…"]` and the like), without interpolation."""
    found = set()
    for path in glob.glob(os.path.join(ROOT, "ios", "TafsUITests", "**", "*.swift"), recursive=True):
        with open(path, encoding="utf-8") as f:
            for m in re.finditer(r'\.(?:buttons|staticTexts|otherElements|cells|switches|textFields|links|menuItems|'
                                 r'navigationBars|alerts|sheets|images|tabBars|segmentedControls|searchFields|'
                                 r'secureTextFields|textViews)\["((?:[^"\\]|\\.)+)"\]', f.read()):
                if "\\(" not in m.group(1):
                    found.add(m.group(1))
    return found


def english_lines():
    lines = set()
    for path in glob.glob(os.path.join(ROOT, "app", "strings", "en", "*.json")):
        with open(path, encoding="utf-8") as f:
            lines.update(v for v in json.load(f).values() if isinstance(v, str))
    return lines


def code(text):
    """Swift source with its comments taken out (`//` to the end of a line, and `/* … */`), strings kept."""
    out, i, n = [], 0, len(text)
    in_string = False
    while i < n:
        c = text[i]
        if in_string:
            out.append(c)
            if c == "\\" and i + 1 < n:
                out.append(text[i + 1])
                i += 2
                continue
            if c == '"' or c == "\n":
                in_string = False
        elif text.startswith("//", i):
            while i < n and text[i] != "\n":
                i += 1
            continue
        elif text.startswith("/*", i):
            end = text.find("*/", i + 2)
            i = n if end < 0 else end + 2
            continue
        else:
            out.append(c)
            if c == '"':
                in_string = True
        i += 1
    return "".join(out)


def app_source():
    """The app's own code, comments taken out, as {path: code}."""
    out = {}
    for p in glob.glob(os.path.join(ROOT, "ios", "Tafs", "**", "*.swift"), recursive=True):
        with open(p, encoding="utf-8") as f:
            out[p] = code(f.read())
    return out


def drawn(literal, english, source):
    """Whether a UI test's literal is still something the app draws:
    - an English line: decided by app/strings/en/ alone, never by a quote of it somewhere in the source;
    - a name the app's code gives an element: `.accessibilityIdentifier("…")` or `.accessibilityLabel("…")`, or one built
      there from a fixed start ending in `.` or `-` and an id (`"plans.buy.\\(plan.id)"`, `"bar." + item.title`);
    - the app's own sample data (a `*Sample.swift` file's `words:` or `label:`), which the screens draw in a UI test."""
    if literal in english:
        return True
    q = re.escape(literal)
    for path, text in source.items():
        if re.search(r'\.accessibility(?:Identifier|Label)\("' + q + r'"\)', text):
            return True
        for start in re.findall(r'\.accessibilityIdentifier\("([^"\\]*[.-])(?:\\\(|"\s*\+)', text):
            if literal.startswith(start) and len(literal) > len(start):
                return True
        if os.path.basename(path).endswith("Sample.swift") and re.search(r'\b(?:words|label):\s*"' + q + '"', text):
            return True
    return False


class TheWatchsWordsStillExist(unittest.TestCase):
    def setUp(self):
        with open(WORDS, encoding="utf-8") as f:
            self.names = generated_names(f.read())
        self.used = used_names(swift_files(WATCH))

    def test_the_parser_reads_the_generated_file(self):
        self.assertGreater(len(self.names), 1000)
        self.assertIn("Words.Common.cancel", self.names)

    def test_every_name_the_watch_uses_is_generated_with_its_labels(self):
        self.assertGreater(len(self.used), 50)
        missing, wrong = [], []
        for name, calls in self.used.items():
            if name not in self.names:
                parts = name.split(".")
                # A nested enum named in passing (`Words.Halt` before `.Explain`) is a prefix of a generated name; a
                # generated name followed by its value's own members (`Words.Watch.linking.contains`) starts with one.
                if not any(n.startswith(name + ".") for n in self.names) and not any(
                        ".".join(parts[:i]) in self.names for i in range(2, len(parts))):
                    missing.append(name)
                continue
            declared = self.names[name]
            for labels in calls:
                if labels and declared is not None and [l for l in declared if l != "_"] != labels:
                    wrong.append(f"{name}({', '.join(l + ':' for l in labels)}) vs {declared}")
        self.assertEqual(missing, [], "the watch uses words the generator no longer writes")
        self.assertEqual(wrong, [], "the watch calls words with labels the generator no longer writes")

    def test_a_renamed_key_is_caught(self):
        with open(WORDS, encoding="utf-8") as f:
            renamed = generated_names(f.read().replace("static var cancel:", "static var dismiss:", 1))
        self.assertNotIn("Words.Common.cancel", renamed)
        self.assertIn("Words.Common.cancel", self.used, "the plant needs a name the watch uses")


class TheUITestsFindWhatTheAppDraws(unittest.TestCase):
    def setUp(self):
        self.literals = ui_test_literals()
        self.english = english_lines()
        self.source = app_source()

    def test_every_literal_is_drawn(self):
        self.assertGreater(len(self.literals), 20)
        lost = sorted(l for l in self.literals if not drawn(l, self.english, self.source))
        self.assertEqual(lost, [], "a UI test finds an element by words the app no longer draws")

    def test_every_reworded_english_line_is_caught(self):
        # Each English line a UI test finds, taken out of the strings in turn: none is still counted as drawn, not even
        # one quoted in a comment ("Open this link?") or matching an unrelated string in code ("Done", "Open").
        used = sorted(l for l in self.literals if l in self.english)
        self.assertGreater(len(used), 10)
        for line in used:
            self.assertFalse(drawn(line, self.english - {line}, self.source), line)

    def test_a_line_only_quoted_in_a_comment_isnt_drawn(self):
        self.assertIn("Open this link?", self.literals)
        self.assertFalse(drawn("Open this link?", self.english - {"Open this link?"}, self.source))

    def test_comments_are_taken_out_and_strings_kept(self):
        self.assertEqual(code('let a = "x // y" // gone\n/* "Open" */ b'), 'let a = "x // y" \n b')

    def test_a_built_name_needs_its_start_to_end_in_a_dot_or_dash(self):
        source = {"V.swift": '.accessibilityIdentifier("bar." + item.title)\n.accessibilityIdentifier("a\\(x)")'}
        self.assertTrue(drawn("bar.Record", set(), source))
        self.assertFalse(drawn("all", set(), source))


if __name__ == "__main__":
    unittest.main()
