import os
import subprocess
import sys
import tempfile
import unittest
import unittest.mock

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import changelog  # noqa: E402


class Check(unittest.TestCase):
    def test_one_fragment_named_for_the_branch_passes(self):
        self.assertEqual(changelog.check([("A", "changes/android-batch-56.md"), ("M", "android/x.kt")], "android/batch-56"), [])

    def test_editing_the_changelog_fails(self):
        errors = changelog.check([("A", "changes/a-b.md"), ("M", "CHANGELOG.md")], "a/b")
        self.assertEqual(len(errors), 1)
        self.assertIn("CHANGELOG.md is edited", errors[0])

    def test_no_fragment_or_two_fails(self):
        for changed in ([("M", "ios/x.swift")],
                        [("A", "changes/a-b.md"), ("A", "changes/c.md")]):
            with self.subTest(changed=changed):
                self.assertEqual(len(changelog.check(changed, "a/b")), 1)

    def test_a_fragment_whose_name_says_an_internal_name_fails(self):
        # public_text.named's own example of a name it refuses, joined into a file name as an internal name's would be.
        with unittest.mock.patch("public_text.named", side_effect=lambda w: w if w == "inner-name" else None):
            errors = changelog.check([("A", "changes/claude-inner-name-x1y2.md")], "claude/inner-name-x1y2")
        self.assertTrue(any("public_text" in e for e in errors), errors)

    def test_one_fragment_named_for_the_change_passes(self):
        # A branch name can carry an internal name; the fragment, in the public tree, needn't.
        self.assertEqual(changelog.check([("A", "changes/plan-words.md"), ("M", "x.go")], "some/internal-branch"), [])

    def test_changing_another_pull_requests_fragment_fails(self):
        errors = changelog.check([("A", "changes/a-b.md"), ("D", "changes/old.md")], "a/b")
        self.assertIn("another pull request's fragment", errors[0])

    def test_another_fragment_may_change_only_to_take_out_what_the_public_tree_doesnt_say(self):
        # cleared_of read it: the old text said a name, the new one doesn't, with the same lines.
        changed = [("A", "changes/a-b.md"), ("M", "changes/old.md")]
        self.assertEqual(changelog.check(changed, "a/b", cleared=["changes/old.md"]), [])
        # Any other change to it, or removing it, is still refused.
        self.assertIn("another pull request's fragment", changelog.check(changed, "a/b")[0])
        self.assertIn("another pull request's fragment",
                      changelog.check([("A", "changes/a-b.md"), ("D", "changes/old.md")], "a/b", cleared=["changes/old.md"])[0])

    def test_cleared_of_takes_only_a_name_out(self):
        with unittest.mock.patch("public_text.named", side_effect=lambda w: "inner-name" if "inner-name" in w else None):
            self.assertTrue(changelog.cleared_of("- A first draft by inner-name: fixed forward.\n", "- A first draft: fixed forward.\n"))
            # Nothing named before: not a clean-up, so the entry stays another pull request's.
            self.assertFalse(changelog.cleared_of("- A first draft.\n", "- Something else.\n"))
            # Still named after, or lines added or dropped: refused.
            self.assertFalse(changelog.cleared_of("- by inner-name.\n", "- by inner-name, again.\n"))
            self.assertFalse(changelog.cleared_of("- by inner-name.\n", "- by nobody.\n- and a new entry.\n"))

    def test_an_added_fragment_whose_text_says_an_internal_name_fails(self):
        errors = changelog.check([("A", "changes/plan-words.md")], "a/b", says={"changes/plan-words.md": "inner-name"})
        self.assertTrue(any("says 'inner-name'" in e for e in errors), errors)
        with unittest.mock.patch("public_text.named", side_effect=lambda w: "inner-name" if "inner-name" in w else None):
            self.assertEqual(changelog.text_says("- Docs: the listing.\n- for inner-name to add.\n"), "inner-name")
            self.assertIsNone(changelog.text_says("- Docs: the listing, to add as ko-KR.\n"))

    def test_the_folders_readme_isnt_a_fragment(self):
        self.assertEqual(changelog.check([("A", "changes/a-b.md"), ("M", "changes/README.md")], "a/b"), [])

    def test_a_release_carries_the_fold(self):
        fold = [("M", "CHANGELOG.md"), ("D", "changes/a-b.md"), ("D", "changes/c.md"), ("M", "ios/project.yml")]
        self.assertEqual(changelog.check(fold, "release/1.8.0"), [])
        # A release can't add or change a fragment, nor remove them without folding them in.
        self.assertEqual(len(changelog.check(fold + [("A", "changes/release-1.8.0.md")], "release/1.8.0")), 1)
        self.assertEqual(len(changelog.check([("D", "changes/a-b.md")], "release/1.8.0")), 1)
        # The same fold on any other branch is refused.
        self.assertTrue(changelog.check(fold, "claude/x"))

    def test_a_name_that_comes_back_fills_or_keeps_its_empty_fragment(self):
        # The branch's pull request merged with an empty fragment, and the name came back before a fold.
        mine = "claude/trusting-brown-u8tr1r"
        own = changelog.fragment_name(mine)
        self.assertEqual(changelog.check([("M", own), ("M", "runtime/x.ts")], mine, empty_on_base=True), [])  # filled
        self.assertEqual(changelog.check([("M", "runtime/x.ts")], mine, empty_on_base=True), [])  # left empty
        # A new fragment named for the change is this pull request's entry; the earlier empty one stays as it is.
        self.assertEqual(changelog.check([("A", "changes/other.md")], mine, empty_on_base=True), [])
        # Still refused: two entries, removing its own, and any of it without the empty file.
        self.assertTrue(changelog.check([("M", own), ("A", "changes/other.md")], mine, empty_on_base=True))
        self.assertTrue(changelog.check([("D", own)], mine, empty_on_base=True))
        self.assertTrue(changelog.check([("M", own)], mine))
        self.assertTrue(changelog.check([("M", "runtime/x.ts")], mine))

    def test_a_name_that_comes_back_keeps_an_earlier_entry_as_it_is(self):
        # The branch's pull request merged with an entry, and the name came back before a fold (kiff/tafs#859).
        mine = "claude/trusting-brown-u8tr1r"
        own = changelog.fragment_name(mine)
        self.assertEqual(changelog.check([("M", "runtime/x.ts")], mine, filled_on_base=True), [])  # left as it is
        # Still refused: rewriting or removing that entry.
        self.assertTrue(changelog.check([("M", own), ("M", "runtime/x.ts")], mine, filled_on_base=True))
        self.assertTrue(changelog.check([("D", own)], mine, filled_on_base=True))
        # A new fragment named for the change is this pull request's entry; the earlier one is kept as it is.
        self.assertEqual(changelog.check([("A", "changes/other.md")], mine, filled_on_base=True), [])
        self.assertTrue(changelog.check([("M", "CHANGELOG.md")], mine, filled_on_base=True))

    def test_dependabot_is_exempt(self):
        self.assertEqual(changelog.check([("M", "android/build.gradle.kts")], "dependabot/gradle/x"), [])


class Renamed(unittest.TestCase):
    def test_a_fragment_renamed_whole_is_the_same_entry(self):
        # Fragments named for a branch carried its words; renamed whole, beside this pull request's own fragment.
        changed = [("D", "changes/old-name.md"), ("A", "changes/new-name.md"), ("D", "changes/old-empty.md"),
                   ("A", "changes/new-empty.md"), ("A", "changes/public-names.md")]
        renamed = [("changes/old-name.md", "changes/new-name.md"), ("changes/old-empty.md", "changes/new-empty.md")]
        self.assertEqual(changelog.check(changed, "a/b", renamed=renamed), [])
        # Without the pairs, the same changes remove other fragments and add three: refused.
        self.assertEqual(len(changelog.check(changed, "a/b")), 2)

    def test_a_rename_that_changes_the_text_or_keeps_a_name_is_refused(self):
        changed = [("D", "changes/old-name.md"), ("A", "changes/new-name.md"), ("A", "changes/public-names.md")]
        # Its text changed: git's blobs differ, so it isn't a pair, and the old entry would be rewritten.
        self.assertIn("another pull request's fragment", changelog.check(changed, "a/b")[0])
        with unittest.mock.patch("public_text.named", side_effect=lambda w: w if w == "inner-name" else None):
            errors = changelog.check([("D", "changes/old.md"), ("A", "changes/x-inner-name.md"), ("A", "changes/c.md")], "a/b",
                                     renamed=[("changes/old.md", "changes/x-inner-name.md")])
        self.assertTrue(any("renamed from changes/old.md" in e for e in errors), errors)

    def test_pairs_are_read_from_the_raw_diff_by_blob_empty_files_included(self):
        empty, entry, other = "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391", "1" * 40, "2" * 40
        zero = "0" * 40
        raw = "\n".join([
            f":100644 000000 {entry} {zero} D\tchanges/old-name.md",
            f":100644 000000 {empty} {zero} D\tchanges/old-empty.md",
            f":000000 100644 {zero} {empty} A\tchanges/new-empty.md",
            f":000000 100644 {zero} {entry} A\tchanges/new-name.md",
            f":000000 100644 {zero} {other} A\tchanges/public-names.md",
            f":100644 100644 {other} {entry} M\tx.go",
        ])
        self.assertEqual(sorted(changelog.renamed_whole(raw)),
                         [("changes/old-empty.md", "changes/new-empty.md"), ("changes/old-name.md", "changes/new-name.md")])


class Fold(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        run = lambda *a: subprocess.run(["git", *a], cwd=self.dir, check=True, capture_output=True)
        self.run_git = run
        run("init", "-q"); run("config", "user.email", "t@example.com"); run("config", "user.name", "t")
        os.makedirs(os.path.join(self.dir, "changes"))
        self.write("CHANGELOG.md", "# Changelog\n\nIntro.\n\n## Unreleased\n\n- **Old.** Already here.\n")
        self.write("changes/README.md", "How to write one.\n")
        self.commit("start", 1_700_000_000)

    def write(self, name, text):
        with open(os.path.join(self.dir, name), "w", encoding="utf-8") as f:
            f.write(text)

    def read(self, name):
        with open(os.path.join(self.dir, name), encoding="utf-8") as f:
            return f.read()

    def commit(self, msg, at):
        env = dict(os.environ, GIT_AUTHOR_DATE=f"{at} +0000", GIT_COMMITTER_DATE=f"{at} +0000")
        subprocess.run(["git", "add", "-A"], cwd=self.dir, check=True)
        subprocess.run(["git", "commit", "-qm", msg], cwd=self.dir, check=True, env=env)

    def test_fragments_go_on_top_newest_first_and_are_removed(self):
        self.write("changes/a.md", "- **First.** Added first.\n"); self.commit("a", 1_700_000_100)
        self.write("changes/b.md", "- **Second.** Added second.\n"); self.commit("b", 1_700_000_200)
        self.write("changes/empty.md", ""); self.commit("empty", 1_700_000_300)
        self.assertEqual(changelog.fold(self.dir), 2)
        log = self.read("CHANGELOG.md")
        self.assertEqual(log, "# Changelog\n\nIntro.\n\n## Unreleased\n\n- **Second.** Added second.\n"
                              "- **First.** Added first.\n- **Old.** Already here.\n")
        self.assertEqual(sorted(os.listdir(os.path.join(self.dir, "changes"))), ["README.md"])

    def test_a_renamed_fragment_keeps_its_place(self):
        self.write("changes/a.md", "- **First.** Added first.\n"); self.commit("a", 1_700_000_100)
        self.write("changes/b.md", "- **Second.** Added second.\n"); self.commit("b", 1_700_000_200)
        self.run_git("mv", "changes/a.md", "changes/first.md"); self.commit("renamed", 1_700_000_300)
        changelog.fold(self.dir)
        self.assertIn("## Unreleased\n\n- **Second.** Added second.\n- **First.** Added first.\n", self.read("CHANGELOG.md"))

    def test_only_an_empty_fragment_on_the_base_counts_as_the_names_own(self):
        self.write("changes/a-b.md", ""); self.write("changes/c-d.md", "- **C.** It.\n"); self.commit("merged", 1_700_000_100)
        self.assertTrue(changelog.own_fragment_empty("HEAD", "a/b", self.dir))
        self.assertFalse(changelog.own_fragment_empty("HEAD", "c/d", self.dir))  # an entry, not the empty file
        self.assertFalse(changelog.own_fragment_empty("HEAD", "e/f", self.dir))  # none
        self.assertTrue(changelog.own_fragment_filled("HEAD", "c/d", self.dir))  # an earlier entry
        self.assertFalse(changelog.own_fragment_filled("HEAD", "a/b", self.dir))
        self.assertFalse(changelog.own_fragment_filled("HEAD", "e/f", self.dir))

    def test_a_release_takes_everything_and_unreleased_starts_empty(self):
        self.write("changes/a.md", "- **New.** It.\n"); self.commit("a", 1_700_000_100)
        changelog.fold(self.dir, release="1.8.0 (2026-11-12)")
        log = self.read("CHANGELOG.md")
        self.assertEqual(log, "# Changelog\n\nIntro.\n\n## Unreleased\n\n## 1.8.0 (2026-11-12)\n\n- **New.** It.\n- **Old.** Already here.\n")


if __name__ == "__main__":
    unittest.main()
