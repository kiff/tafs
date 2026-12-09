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


def outputs(files, event="pull_request", full=False, base=True, diff_fails=False):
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
            f.write('#!/bin/sh\ncase "$1" in\n  cat-file) exit %d ;;\n  diff) %s ;;\nesac\n' % (0 if base else 1, "exit 128" if diff_fails else 'cat "$FILES"'))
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
        # The watch and the iPad start on their own files, label or not; the screenshots wait for ios-full.
        self.assertEqual((got["ipad"], got["watch"], got["shots"]), ("true", "true", "none"))
        got = outputs(SCREENS)
        self.assertEqual((got["ipad"], got["watch"]), ("false", "false"), "a screen change alone starts neither")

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
        self.assertEqual((got["code"], got["ui"], got["ipad"], got["watch"]), ("true", "true", "true", "true"))
        self.assertEqual(got["shots"], "none", "the screenshots still wait for ios-full")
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
        for path in ("vectors/currency-digits.json", "vectors/chrome-qr-pairing.json", "vectors/taf-result.json"):
            self.assertEqual(outputs([path])["code"], "true", path)
        # Read only by Chrome: no Mac job. (A name matched by chance, like a vector that isn't in vectors/, never counts.)
        for path in ("vectors/browser-read.json", "vectors/browser-acts.json"):
            self.assertEqual(outputs(WORDS + [path])["code"], "false", path)

    def test_the_vector_map_is_what_the_iphone_reads(self):
        # ios/vectors-used.txt is exactly the vectors/ files the iPhone's code names, by path, file name or base name.
        names = sorted(f for f in os.listdir(os.path.join(ROOT, "vectors")) if f.endswith(".json"))
        text = ""
        for dirpath, _, files in os.walk(os.path.join(ROOT, "ios")):
            for f in files:
                if f == "vectors-used.txt":
                    continue
                try:
                    with open(os.path.join(dirpath, f), encoding="utf-8") as h:
                        text += h.read()
                except (UnicodeDecodeError, OSError):
                    pass
        used = [v for v in names if f"vectors/{v}" in text or f'"{v}"' in text or f'"{v[:-5]}"' in text]
        with open(os.path.join(ROOT, "ios", "vectors-used.txt"), encoding="utf-8") as f:
            self.assertEqual(f.read().split(), used, "ios/vectors-used.txt drifted from what ios/ reads")

    def test_a_failed_diff_stops_the_job(self):
        with self.assertRaises(subprocess.CalledProcessError):
            outputs(SCREENS, diff_fails=True)
        with self.assertRaises(subprocess.CalledProcessError):
            outputs(SCREENS, event="push", diff_fails=True)

    def test_a_rename_or_a_deletion_counts_its_old_path(self):
        with open(WORKFLOW, encoding="utf-8") as f:
            text = f.read()
        self.assertEqual(text.count('git diff --no-renames --name-only "$BASE" "$HEAD"'), 2)
        # --no-renames lists a moved watch file's old path: moving it out, or deleting it, starts the watch.
        self.assertEqual(outputs(["ios/TafsWatch/Old.swift", "docs/old.swift"])["watch"], "true")
        self.assertEqual(outputs(["ios/Tafs/Views/HomeSplitView.swift"])["ipad"], "true", "a deleted iPad view")

    def test_a_labeled_run_never_cancels(self):
        with open(WORKFLOW, encoding="utf-8") as f:
            text = f.read()
        self.assertIn("cancel-in-progress: ${{ github.event_name == 'pull_request' && github.event.action != 'labeled' }}", text)

    def test_the_unit_tests_job_waits_for_code(self):
        with open(WORKFLOW, encoding="utf-8") as f:
            lines = f.read().splitlines()
        start = lines.index("  test:")
        condition = next(l for l in lines[start:start + 6] if l.strip().startswith("if:"))
        self.assertIn("needs.changes.outputs.code != 'false'", condition)

    def test_the_watchs_own_code_still_starts_the_watch(self):
        self.assertEqual(outputs(WORDS + ["ios/TafsWatch/ContentView.swift"], full=True)["watch"], "true")
        self.assertEqual(outputs(WORDS + ["ios/WatchShared/Relay.swift"], event="push")["watch"], "true")

    def test_a_push_to_main_reads_the_same_way(self):
        got = outputs(WORDS, event="push")
        self.assertEqual((got["code"], got["ui"], got["watch"], got["shots"]), ("false", "false", "false", "none"))

    def test_the_rule_is_in_ios_yml(self):
        with open(WORKFLOW, encoding="utf-8") as f:
            text = f.read()
        self.assertIn("generated='^ios/Tafs/(Design/Words\\.swift|Localizable\\.xcstrings)$'", text)
        self.assertEqual(text.count('changed=$(printf \'%s\\n\' "$all" | grep -Ev "$generated" || true)'), 2)


if __name__ == "__main__":
    unittest.main()
