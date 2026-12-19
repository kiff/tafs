"""ios.yml's `changes` job picks which Mac jobs a change starts. A change to the words alone (app/strings/, and what
the generator writes from it: ios/Tafs/Design/Words.swift, ios/Tafs/Localizable.xcstrings) starts none, the unit tests
included: the Linux checks read it, and the next full iOS run draws it. A screen file, a UI test, the watch's own code
or any other code still starts its jobs.

The step is run here as it's written in ios.yml, with `git diff` answering from a file list, on a pull request's
files: one that changes only words (as #3157 did on 9 Dec), and one that changes screens (as #3074 did)."""
import os
import re
import subprocess
import tempfile
import unittest

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
WORKFLOW = os.path.join(ROOT, ".github", "workflows", "ios.yml")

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


GENERATED = {"ios/Tafs/Design/Words.swift", "ios/Tafs/Localizable.xcstrings"}


def watch_sources_from_the_app():
    """The iPhone app's files (ios/Tafs/...) that a watchOS target in ios/project.yml lists in its sources."""
    with open(os.path.join(ROOT, "ios", "project.yml"), encoding="utf-8") as f:
        lines = f.read().splitlines()
    found, watch_targets, target, in_sources = [], set(), None, False
    for line in lines:
        named = re.match(r"^  (\w[\w-]*):\s*$", line)
        if named:
            target, in_sources = named.group(1), False
        elif target is None:
            continue
        elif re.match(r"^    platform:\s*watchOS\s*$", line):
            watch_targets.add(target)
        elif re.match(r"^    sources:\s*$", line):
            in_sources = True
        elif re.match(r"^    \S", line):
            in_sources = False
        elif in_sources:
            item = re.match(r"^      - (?:path:\s*)?(\S+)\s*$", line)
            if item and item.group(1).startswith("Tafs/"):
                found.append((target, "ios/" + item.group(1)))
    return sorted({path for t, path in found if t in watch_targets})


def outputs(files, event="pull_request", full=False, base=True):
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
            f.write('#!/bin/sh\ncase "$1" in\n  cat-file) exit %d ;;\n  diff) cat "$FILES" ;;\nesac\n' % (0 if base else 1))
        os.chmod(git, 0o755)
        out = os.path.join(d, "out")
        open(out, "w").close()
        env = dict(os.environ, PATH=d + os.pathsep + os.environ["PATH"], FILES=listed, GITHUB_OUTPUT=out,
                   EVENT=event, REF="refs/pull/1/merge", SHOTS="full", BASE="b" * 40, HEAD="h" * 40,
                   FULL="true" if full or event != "pull_request" else "false")
        subprocess.run(["bash", "-e", "-c", script], env=env, check=True, cwd=ROOT)
        with open(out, encoding="utf-8") as f:
            return dict(line.split("=", 1) for line in f.read().splitlines() if "=" in line)


class GeneratedWordsStartOnlyTheUnitTests(unittest.TestCase):
    def test_words_only_start_no_mac_job_not_even_the_unit_tests(self):
        got = outputs(WORDS)
        self.assertEqual(got["code"], "false")
        self.assertEqual(got["ui"], "false")
        self.assertEqual(got["shots"], "none")
        self.assertEqual(got["watch"], "false")
        self.assertEqual(got["ipad"], "false")

    def test_a_pull_request_runs_the_unit_and_ui_tests_and_nothing_more(self):
        # The watch, the iPad and the screenshots wait for main, a tag, a manual run or the ios-full label.
        got = outputs(SCREENS + ["ios/Tafs/Views/HomeSplitView.swift", "ios/TafsWatch/ContentView.swift"])
        self.assertEqual((got["code"], got["ui"], got["walk"]), ("true", "true", "true"))
        self.assertEqual((got["ipad"], got["watch"], got["shots"]), ("false", "false", "none"))

    def test_the_ios_full_label_and_main_run_the_whole_set(self):
        for got in (outputs(SCREENS + ["ios/Tafs/Views/HomeSplitView.swift", "ios/TafsWatch/ContentView.swift"], full=True),
                    outputs(SCREENS + ["ios/Tafs/Views/HomeSplitView.swift", "ios/TafsWatch/ContentView.swift"], event="push")):
            self.assertEqual((got["ipad"], got["watch"]), ("true", "true"))
            self.assertIn(got["shots"], ("key", "none"))
        self.assertEqual(outputs(SCREENS, full=True)["shots"], "key")

    def test_only_the_ios_full_label_starts_a_run(self):
        with open(WORKFLOW, encoding="utf-8") as f:
            text = f.read()
        self.assertIn("types: [opened, synchronize, reopened, ready_for_review, labeled]", text)
        self.assertIn("if: github.event.action != 'labeled' || github.event.label.name == 'ios-full'", text)
        # Another label's run has a group of its own, so it can't cancel the run at the pull request's head.
        self.assertIn("group: ios-${{ github.event_name == 'pull_request' && (github.event.action != 'labeled' || "
                      "github.event.label.name == 'ios-full') && github.ref || github.run_id }}", text)
        # FULL is the label on a pull request, and true for every other event.
        self.assertIn("FULL: ${{ github.event_name != 'pull_request' || "
                      "contains(github.event.pull_request.labels.*.name, 'ios-full') }}", text)

    def test_with_no_base_a_pull_request_still_waits_for_the_label(self):
        got = outputs(SCREENS, base=False)
        self.assertEqual((got["code"], got["ui"]), ("true", "true"))
        self.assertEqual((got["ipad"], got["watch"], got["shots"]), ("false", "false", "none"))
        got = outputs(SCREENS, base=False, full=True)
        self.assertEqual((got["ipad"], got["watch"], got["shots"]), ("true", "true", "key"))

    def test_a_screen_change_still_starts_ui_tests_and_screenshots(self):
        got = outputs(SCREENS, full=True)
        self.assertEqual(got["ui"], "true")
        self.assertEqual(got["shots"], "key")
        self.assertEqual(got["walk"], "true")
        self.assertEqual(got["watch"], "false")
        self.assertEqual(got["code"], "true")

    def test_any_other_code_still_starts_the_unit_tests(self):
        for path in ("ios/Tafs/KIFF/TafsCloud.swift", "contracts/home.json", "app/routes.json", ".github/workflows/ios.yml",
                     "vectors/chrome-pairing.json", "vectors/currency-digits.json"):
            self.assertEqual(outputs(WORDS + [path])["code"], "true", path)

    def test_a_vector_counts_only_when_the_iphone_names_it(self):
        # By its path ("vectors/currency-digits.json"), its file name (vector("chrome-qr-pairing.json")) or its base
        # name (vector("notion-pages")).
        for path in ("vectors/currency-digits.json", "vectors/chrome-qr-pairing.json", "vectors/notion-pages.json"):
            self.assertEqual(outputs([path])["code"], "true", path)
        # Read only by Chrome: no Mac job.
        for path in ("vectors/browser-read.json", "vectors/browser-acts.json"):
            self.assertEqual(outputs(WORDS + [path])["code"], "false", path)

    def test_the_unit_tests_job_waits_for_code(self):
        with open(WORKFLOW, encoding="utf-8") as f:
            lines = f.read().splitlines()
        start = lines.index("  test:")
        condition = next(l for l in lines[start:start + 6] if l.strip().startswith("if:"))
        self.assertIn("needs.changes.outputs.code != 'false'", condition)

    def test_the_watchs_own_code_still_starts_the_watch(self):
        self.assertEqual(outputs(WORDS + ["ios/TafsWatch/ContentView.swift"], full=True)["watch"], "true")
        self.assertEqual(outputs(WORDS + ["ios/WatchShared/Relay.swift"], event="push")["watch"], "true")

    def test_every_file_the_watch_takes_from_the_iphone_app_starts_the_watch(self):
        # A watchOS target in ios/project.yml that builds one of the iPhone app's files (ios/Tafs/...) breaks when that
        # file changes, so a change to it builds the watch on main. tafs#3819 changed VoiceCall.swift, which the filter
        # didn't list, and main's watch build broke unseen until a release run.
        shared = watch_sources_from_the_app()
        self.assertIn("ios/Tafs/KIFF/VoiceCall.swift", shared)
        self.assertIn("ios/Tafs/KIFF/DrawsNothing.swift", shared)
        for path in shared:
            if path in GENERATED:
                continue  # the generated words start nothing, by design (the tests above)
            self.assertEqual(outputs([path], event="push")["watch"], "true", path)

    def test_a_push_to_main_reads_the_same_way(self):
        got = outputs(WORDS, event="push")
        self.assertEqual((got["code"], got["ui"], got["watch"], got["shots"]), ("false", "false", "false", "none"))

    def test_the_rule_is_in_ios_yml(self):
        with open(WORKFLOW, encoding="utf-8") as f:
            text = f.read()
        self.assertIn("generated='^ios/Tafs/(Design/Words\\.swift|Localizable\\.xcstrings)$'", text)
        self.assertEqual(len(re.findall(r'changed=\$\(git diff --name-only "\$BASE" "\$HEAD" \| grep -Ev "\$generated" \|\| true\)', text)), 2)


if __name__ == "__main__":
    unittest.main()
