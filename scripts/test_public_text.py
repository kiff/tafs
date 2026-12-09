"""scripts/public_text.py: it finds a thread, a lane, its manager or a dated rule, and leaves ordinary words alone."""

import hashlib
import os
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(__file__))
import public_text  # noqa: E402


class PublicText(unittest.TestCase):
    def test_a_thread_the_pm_or_a_dated_rule_is_found(self):
        pm = "P" + "M"
        for line in ["see kiff/work#16", f"decided ({pm})", f"{pm} 18 Nov 23:35", f"({pm}, 20 Nov)", f"the {pm}'s call",
                     "(owner, 13 Nov 2026)", "owner's 22 Nov",
                     "(read on #12)", "(review of kiff/tafs#1858)", "(review on)"]:
            self.assertIsNotNone(public_text.named(line), line)

    def test_a_status_line_is_found(self):
        for line in ["READY → merge it", "READY -> the release", "BOARD: waiting on a review"]:
            self.assertIsNotNone(public_text.named(line), line)
        for line in ["Ready to send", "a circuit BOARD", "the board: three columns", "READY_STATE = 2"]:
            self.assertIsNone(public_text.named(line), line)

    def test_a_pull_requests_text_is_checked_and_its_footer_passes(self):
        """--text, as the pull request job runs it: a planted line in a body fails, and the standard footer passes."""
        script = os.path.join(os.path.dirname(os.path.abspath(__file__)), "public_text.py")
        lane = "-".join(["qa", "kiff"])
        footer = "\U0001f916 Generated with [Claude Code](https://claude.com/claude-code)\n\nhttps://claude.ai/code/session_0123abc"
        run = lambda body: subprocess.run([sys.executable, script, "--text"], input=body, capture_output=True, text=True)
        for planted in [f"Thanks {lane} for the read", "Decided on " + "kiff/" + "work#35", "READY → merge"]:
            failed = run(f"## Change\n\nThe rule itself.\n{planted}\n\n{footer}\n")
            self.assertEqual(failed.returncode, 1, planted)
            self.assertIn("line 4:", failed.stdout, planted)
        passed = run(f"## Change\n\nA failed turn says why.\n\n{footer}\n")
        self.assertEqual((passed.returncode, passed.stdout.strip()), (0, "clean"))

    def test_a_text_file_is_read_and_a_third_argument_refused(self):
        """--text FILE checks that file's text, never the tree; --text with more than one file is refused."""
        script = os.path.join(os.path.dirname(os.path.abspath(__file__)), "public_text.py")
        lane = "-".join(["integrations", "prover"])
        with tempfile.TemporaryDirectory() as d:
            planted, clean = os.path.join(d, "planted.md"), os.path.join(d, "clean.md")
            with open(planted, "w", encoding="utf-8") as f:
                f.write(f"## Change\n\nAs {lane} said.\n")
            with open(clean, "w", encoding="utf-8") as f:
                f.write("## Change\n\nThe rule itself.\n")
            run = lambda *a: subprocess.run([sys.executable, script, "--text", *a], capture_output=True, text=True)
            failed = run(planted)
            self.assertEqual(failed.returncode, 1)
            self.assertIn("line 3:", failed.stdout)
            self.assertEqual(run(clean).returncode, 0)
            self.assertEqual(run(clean, clean).returncode, 1, "a second file is refused, never read as a path")

    def test_the_working_names_are_all_known(self):
        for name in ["-".join(["knowledge", "graph"]), "-".join(["integrations", "prover"]), "-".join(["qa", "review"])]:
            self.assertIsNotNone(public_text.named(f"as {name} said"), name)
        # A service's name that is also an infrastructure id here: a pull request's text can't carry it, the code can.
        service = "-".join(["tafs", "cloud"])
        self.assertIsNotNone(public_text.named(f"as {service} said", in_text=True))
        self.assertIsNone(public_text.named(f"--ids {service} "))
        self.assertTrue(public_text.in_text([f"Thanks {service} for the read"]))

    def test_a_bare_planning_item_is_found_in_a_pull_requests_text(self):
        """A planning item by its bare number fails a pull request's text; a longer word that ends in "work" doesn't."""
        item = "work" + "#658"
        for line in [f"Design: {item}, frames J1 to J5", f"(see {item})", f"{item}'s frames"]:
            self.assertEqual(public_text.named(line, in_text=True), item, line)
            self.assertTrue(public_text.in_text(["## Change", line]), line)
        for line in ["network#12", "framework#3 is a tag", "homework#4", "Work#5", "work #6", "work#"]:
            self.assertIsNone(public_text.named(line, in_text=True), line)
        # The code isn't read for it yet: older comments still cite one.
        self.assertIsNone(public_text.named(f"// as {item} has it"))

    def test_ordinary_words_are_left(self):
        for line in ["2:05 PM", "AM/PM", "var lane: UInt64 = 0", "the owner's rule: approve on your phone",
                     "dashlane.com", "a PM2.5 reading", "a read on the same connection)"]:
            self.assertIsNone(public_text.named(line), line)

    def test_a_name_is_matched_by_its_hash_as_a_whole_word(self):
        name = "exampleteam-lane"
        public_text.NAMES.add(hashlib.sha256(name.encode()).hexdigest()[:16])
        try:
            self.assertEqual(public_text.named(f"(exampleteam-lane's read)"), name)
            self.assertIsNone(public_text.named("an exampleteam-lane-two note"))
            self.assertEqual(public_text.named("@exampleteam-lane"), name, "an @mention is caught too, outside KEEP")
        finally:
            public_text.NAMES.discard(hashlib.sha256(name.encode()).hexdigest()[:16])

    def test_a_name_in_a_files_path_is_found(self):
        lane = "-".join(["qa", "kiff"])  # built here so this file never spells it out
        for path in [f"changes/{lane}-handoff.md", f"changes/claude-{lane}-x.md", f"docs/{lane}/a.md", f"changes/a_{lane.replace('-', '_')}.md"]:
            self.assertEqual(public_text.path_named(path), lane, path)
        for path in ["changes/plan-words.md", "chrome/src/mask.js", "changes/claude-busy-heisenberg-98c522-allow.md"]:
            self.assertIsNone(public_text.path_named(path), path)

    def test_ci_fails_on_a_file_named_for_a_name_even_under_changes(self):
        script = os.path.join(os.path.dirname(os.path.abspath(__file__)), "public_text.py")
        name = "-".join(["integrations", "prover"])
        with tempfile.TemporaryDirectory() as repo:
            run = lambda *a: subprocess.run(a, cwd=repo, capture_output=True, text=True)
            run("git", "init", "-q")
            os.makedirs(os.path.join(repo, "changes"))
            path = os.path.join(repo, "changes", f"{name}-home-newest.md")
            with open(path, "w", encoding="utf-8") as f:
                f.write("- **Home.** The newest first.\n")
            run("git", "add", "-A")
            failed = run(sys.executable, script)
            self.assertEqual(failed.returncode, 1)
            self.assertIn(f"changes/{name}-home-newest.md: its name says '{name}'", failed.stdout)
            run("git", "mv", f"changes/{name}-home-newest.md", "changes/home-newest.md")
            passed = run(sys.executable, script)
            self.assertEqual((passed.returncode, passed.stdout.strip()), (0, "clean"))

    def test_ci_fails_on_a_planted_line_and_passes_once_it_is_gone(self):
        """The script as CI runs it, in a repository of its own: a planted line fails it, the cleaned file passes."""
        script = os.path.join(os.path.dirname(os.path.abspath(__file__)), "public_text.py")
        # A lane's name, built here so this file never spells it out.
        lane = "-".join(["qa", "kiff"])
        for planted in [f"// ({lane}'s read)", "// see " + "kiff/" + "work#24", "// decided (" + "PM" + ", 20 Nov)"]:
            with tempfile.TemporaryDirectory() as repo:
                run = lambda *a: subprocess.run(a, cwd=repo, capture_output=True, text=True)
                run("git", "init", "-q")
                path = os.path.join(repo, "a.kt")
                with open(path, "w", encoding="utf-8") as f:
                    f.write(f"val x = 1\n{planted}\n")
                run("git", "add", "a.kt")
                failed = run(sys.executable, script)
                self.assertEqual(failed.returncode, 1, planted)
                self.assertIn("a.kt:2:", failed.stdout)
                with open(path, "w", encoding="utf-8") as f:
                    f.write("val x = 1\n// The rule itself.\n")
                passed = run(sys.executable, script)
                self.assertEqual((passed.returncode, passed.stdout.strip()), (0, "clean"), planted)


if __name__ == "__main__":
    unittest.main()
