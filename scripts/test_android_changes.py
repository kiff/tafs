"""android.yml's `changes` job picks whether a pull request starts the emulator's UI shards and the release build. A
change to words alone (app/strings/, and what the strings generator writes for Android: each values*/strings.xml,
locales_config.xml and the two Words.kt), to Play's store text and images, or to files Android isn't built from (the
iPhone's, tafs cloud's, the docs) starts neither: the unit tests still run, and main's run after the merge runs
everything. Anything Android is built or tested from (its code, its other resources, contracts/, vectors/, the UI
tests' app/map/, this workflow) starts both, and so does an empty diff, a diff that can't be read, and any event but a pull request.

The step is run here as it's written in android.yml, with `git diff` answering from a file list."""
import os
import re
import subprocess
import tempfile
import unittest

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
WORKFLOW = os.path.join(ROOT, ".github", "workflows", "android.yml")

# A words-only pull request, as the generator writes it: the shared words, Android's and the watch's strings and
# Words.kt, the locales list, and the iPhone's two generated files.
WORDS = [
    "app/strings/en/protect.json",
    "app/strings/fr/protect.json",
    "android/app/src/main/res/values/strings.xml",
    "android/app/src/main/res/values-fr/strings.xml",
    "android/app/src/main/res/xml/locales_config.xml",
    "android/app/src/main/kotlin/bot/tafs/app/model/Words.kt",
    "android/wear/src/main/res/values-fr/strings.xml",
    "android/wear/src/main/kotlin/bot/tafs/wear/Words.kt",
    "ios/Tafs/Design/Words.swift",
    "ios/Tafs/Localizable.xcstrings",
]
# Play's store text and images, and the docs.
STORE = [
    "android/play/release-notes/185/en-US.txt",
    "android/play/listing/en-US/short.txt",
    "android/play/phone-screenshots/en-US/1.png",
    "android/play/phone-frames/en-US/1.png",
    "android/play/wear-screenshots/en-US/1.png",
    "android/play/feature-graphic/en-US.png",
    "docs/android-app.md",
    "docs/screenshots/android/184/a.png",
    "docs/brand/mascot/idle.png",
    "changes/x.md",
]


def diff_step(text):
    """The `run:` script of the step with `id: diff` in the `changes` job, unindented."""
    lines = text.splitlines()
    job = next(i for i, line in enumerate(lines) if line == "  changes:")
    start = next(i for i in range(job, len(lines)) if lines[i].strip() == "- id: diff")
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


def app(files, event="pull_request", diff_fails=False, script=None):
    """What the step writes as `app` for these changed files, with `git diff` answering from them."""
    if script is None:
        with open(WORKFLOW, encoding="utf-8") as f:
            script = diff_step(f.read())
    with tempfile.TemporaryDirectory() as d:
        listed = os.path.join(d, "files")
        with open(listed, "w", encoding="utf-8", newline="\n") as f:
            f.write("".join(name + "\n" for name in files))
        git = os.path.join(d, "git")
        with open(git, "w", encoding="utf-8", newline="\n") as f:
            f.write('#!/bin/sh\ncase "$1" in\n  diff) %s ;;\nesac\n' % ("exit 128" if diff_fails else 'cat "$FILES"'))
        os.chmod(git, 0o755)
        out = os.path.join(d, "out")
        open(out, "w").close()
        env = dict(os.environ, PATH=d + os.pathsep + os.environ["PATH"], FILES=listed, GITHUB_OUTPUT=out,
                   EVENT=event, BASE="b" * 40, HEAD="h" * 40)
        # Stricter than the runner today (a `run:` with no `shell:` is `bash -e`): -o pipefail too, which an explicit
        # `shell: bash` would add, so the step must hold under both.
        subprocess.run(["bash", "--noprofile", "--norc", "-eo", "pipefail", "-c", script], env=env, check=True, cwd=ROOT,
                       stdout=subprocess.DEVNULL)
        with open(out, encoding="utf-8") as f:
            got = dict(line.split("=", 1) for line in f.read().splitlines() if "=" in line)
        return got["app"]


class WordsAndStoreTextStartNoEmulator(unittest.TestCase):
    def test_words_only_skip_the_ui_shards_and_the_release_build(self):
        self.assertEqual(app(WORDS), "false")

    def test_store_text_images_and_docs_skip_them_too(self):
        self.assertEqual(app(STORE), "false")
        self.assertEqual(app(WORDS + STORE), "false")

    def test_files_android_isnt_built_from_skip_them(self):
        self.assertEqual(app(["ios/Tafs/Views/HomeView.swift", "runtime/src/cloud/handler.ts", "chrome/src/page.js"]), "false")


class AnythingAndroidIsBuiltFromRunsEverything(unittest.TestCase):
    def test_each_built_file_beside_words_starts_the_emulator(self):
        for built in [
            "android/app/src/main/kotlin/bot/tafs/app/views/HomeView.kt",
            "android/app/src/main/kotlin/bot/tafs/app/model/MinimumAge.kt",
            "android/app/src/main/res/values/colors.xml",
            "android/app/src/main/res/drawable-nodpi/mascot_idle.png",
            "android/app/build.gradle.kts",
            "android/play/play_internal.py",
            "android/wear/src/main/kotlin/bot/tafs/wear/WatchModel.kt",
            "contracts/kiff-offering-google.json",
            "vectors/plan-cards.json",
            "app/map/android.json",
            ".github/workflows/android.yml",
        ]:
            with self.subTest(built=built):
                self.assertEqual(app(WORDS + STORE + [built]), "true")

    def test_a_large_change_reads_whole_under_pipefail(self):
        # Thousands of built files, alone or beside thousands of words: the pipeline must not end early (a grep stopping at
        # its first match would cut the grep before it off, and under pipefail a large code change would read as words only).
        kotlin = ["android/app/src/main/kotlin/bot/tafs/app/views/V%d.kt" % i for i in range(4000)]
        strings = ["android/app/src/main/res/values-l%d/strings.xml" % i for i in range(4000)]
        for name, files, want in [
            ("4000 Kotlin files", kotlin, "true"),
            ("1 Kotlin file, then 4000 strings.xml", kotlin[:1] + strings, "true"),
            ("4000 strings.xml alone", strings, "false"),
        ]:
            for run in range(3):
                with self.subTest(case=name, run=run):
                    self.assertEqual(app(files), want)

    def test_each_folder_gradle_adds_from_outside_android_starts_the_emulator(self):
        # The UI tests' assets from beside the app (`assets.directories.add("../../<dir>")`): a change to one of them alone
        # must start the emulator, so a folder added there later fails here until the gate lists it.
        with open(os.path.join(ROOT, "android", "app", "build.gradle.kts"), encoding="utf-8") as f:
            outside = re.findall(r'directories\.add\("\.\./\.\./([^"]+)"\)', f.read())
        self.assertIn("app/map", outside)
        for folder in outside:
            with self.subTest(folder=folder):
                self.assertEqual(app([folder + "/any.json"]), "true")

    def test_names_that_only_look_like_words_are_code(self):
        for near in [
            "android/app/src/main/res/values/strings.xml.bak",
            "android/app/src/main/res/values/strings_extra.xml",
            "android/app/src/main/kotlin/bot/tafs/app/model/Words.kt.orig",
            "android/app/src/main/kotlin/bot/tafs/app/views/Words.kt",
            "android/app/src/main/kotlin/bot/tafs/app/docs/Help.kt",
            "android/playground/release-notes/x.txt",
        ]:
            with self.subTest(near=near):
                self.assertEqual(app([near]), "true")

    def test_an_empty_or_unreadable_diff_and_other_events_run_everything(self):
        self.assertEqual(app([]), "true")
        self.assertEqual(app(WORDS, diff_fails=True), "true")
        for event in ("push", "workflow_dispatch"):
            with self.subTest(event=event):
                self.assertEqual(app(WORDS, event=event), "true")


class TheJobsReadTheGate(unittest.TestCase):
    def test_the_ui_shards_and_the_release_build_need_changes_and_skip_only_on_false(self):
        with open(WORKFLOW, encoding="utf-8") as f:
            text = f.read()
        for job in ("ui-shard", "release-build"):
            with self.subTest(job=job):
                block = text.split("\n  %s:\n" % job, 1)[1].split("\n  steps:", 1)[0].split("\n    steps:", 1)[0]
                # release-build also needs pc-pick (which runner it takes); `changes` is still among its needs.
                self.assertRegex(block, r"needs: (changes|\[changes(, [a-z-]+)*\])\n")
                # A failed `changes` leaves `app` empty: only an explicit 'false' skips, never a missing answer.
                self.assertIn("needs.changes.outputs.app != 'false'", block)
                self.assertIn("!cancelled()", block)


if __name__ == "__main__":
    unittest.main()
