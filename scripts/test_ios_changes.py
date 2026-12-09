"""ios.yml's `changes` job picks which Mac jobs a change starts. The words the generator writes from app/strings/
(ios/Tafs/Design/Words.swift, ios/Tafs/Localizable.xcstrings) start the unit tests alone: no UI tests, no screenshots,
no watch. A screen file, a UI test or the watch's own code still starts its job.

The step is run here as it's written in ios.yml, with `git diff` answering from a file list, on a pull request's
files: one that changes only words (as #3157 did on 9 Dec), and one that changes screens (as #3074 did)."""
import os
import re
import subprocess
import tempfile
import unittest

WORKFLOW = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".github", "workflows", "ios.yml")

# A words-only pull request: the shared words, Android's, and the two files the generator writes for the iPhone.
WORDS = [
    "app/strings/en/protect.json",
    "app/strings/fr/protect.json",
    "android/app/src/main/res/values-fr/strings.xml",
    "android/app/src/main/kotlin/bot/tafs/app/model/Words.kt",
    "ios/Tafs/Design/Words.swift",
    "ios/Tafs/Localizable.xcstrings",
]
# A pull request that changes screens: a view, the app model, a test, and the same generated words.
SCREENS = WORDS + [
    "ios/Tafs/Views/TafItemViews.swift",
    "ios/Tafs/App/AppModel.swift",
    "ios/TafsTests/ProductPicksTests.swift",
]


def diff_step(text):
    """The `run:` script of the step with `id: diff`, unindented."""
    lines = text.splitlines()
    start = next(i for i, line in enumerate(lines) if line.strip() == "- id: diff")
    run = next(i for i in range(start, len(lines)) if lines[i].strip() == "run: |")
    body = []
    indent = None
    for line in lines[run + 1:]:
        if line.strip() == "":
            body.append("")
            continue
        here = len(line) - len(line.lstrip())
        if indent is None:
            indent = here
        if here < indent:
            break
        body.append(line[indent:])
    return "\n".join(body)


def outputs(files, event="pull_request"):
    """What the step writes to GITHUB_OUTPUT for these changed files, with `git` answering from them."""
    with open(WORKFLOW, encoding="utf-8") as f:
        script = diff_step(f.read())
    with tempfile.TemporaryDirectory() as d:
        listed = os.path.join(d, "files")
        with open(listed, "w", encoding="utf-8") as f:
            f.write("\n".join(files) + "\n")
        git = os.path.join(d, "git")
        with open(git, "w", encoding="utf-8") as f:
            # `git cat-file -e` finds the base; `git diff --name-only` answers with the list.
            f.write('#!/bin/sh\ncase "$1" in\n  cat-file) exit 0 ;;\n  diff) cat "$FILES" ;;\nesac\n')
        os.chmod(git, 0o755)
        out = os.path.join(d, "out")
        open(out, "w").close()
        env = dict(os.environ, PATH=d + os.pathsep + os.environ["PATH"], FILES=listed, GITHUB_OUTPUT=out,
                   EVENT=event, REF="refs/pull/1/merge", SHOTS="full", BASE="b" * 40, HEAD="h" * 40)
        subprocess.run(["bash", "-e", "-c", script], env=env, check=True)
        with open(out, encoding="utf-8") as f:
            return dict(line.split("=", 1) for line in f.read().splitlines() if "=" in line)


class GeneratedWordsStartOnlyTheUnitTests(unittest.TestCase):
    def test_words_only_start_no_ui_tests_screenshots_or_watch(self):
        got = outputs(WORDS)
        self.assertEqual(got["ui"], "false")
        self.assertEqual(got["shots"], "none")
        self.assertEqual(got["watch"], "false")
        self.assertEqual(got["ipad"], "false")

    def test_a_screen_change_still_starts_ui_tests_and_screenshots(self):
        got = outputs(SCREENS)
        self.assertEqual(got["ui"], "true")
        self.assertEqual(got["shots"], "key")
        self.assertEqual(got["walk"], "true")
        self.assertEqual(got["watch"], "false")

    def test_the_watchs_own_code_still_starts_the_watch(self):
        self.assertEqual(outputs(WORDS + ["ios/TafsWatch/ContentView.swift"])["watch"], "true")
        self.assertEqual(outputs(WORDS + ["ios/WatchShared/Relay.swift"])["watch"], "true")

    def test_a_push_to_main_reads_the_same_way(self):
        got = outputs(WORDS, event="push")
        self.assertEqual((got["ui"], got["watch"], got["shots"]), ("false", "false", "none"))

    def test_the_rule_is_in_ios_yml(self):
        with open(WORKFLOW, encoding="utf-8") as f:
            text = f.read()
        self.assertIn("generated='^ios/Tafs/(Design/Words\\.swift|Localizable\\.xcstrings)$'", text)
        self.assertEqual(len(re.findall(r'changed=\$\(git diff --name-only "\$BASE" "\$HEAD" \| grep -Ev "\$generated" \|\| true\)', text)), 2)


if __name__ == "__main__":
    unittest.main()
