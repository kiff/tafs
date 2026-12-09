"""ios.yml's ui-tests job runs only on cloud Macs that carry `ui-ax` (hosts 2 and 4), until hosts 1 and 3 pass a ui-tests
run: every run there timed out waiting for the simulator's accessibility on 9 Dec. The label can't drift away silently."""
import os
import re
import unittest

WORKFLOW = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".github", "workflows", "ios.yml")


def job(text, name):
    """The lines of one job, from its key to the next job's."""
    lines = text.splitlines()
    start = next(i for i, line in enumerate(lines) if line == f"  {name}:")
    end = next((i for i in range(start + 1, len(lines)) if re.match(r"^  [A-Za-z0-9_-]+:$", lines[i])), len(lines))
    return lines[start:end]


def runs_on(lines):
    return next(line.strip() for line in lines if line.strip().startswith("runs-on:"))


class UITestsOnTheHostsThatPass(unittest.TestCase):
    def setUp(self):
        with open(WORKFLOW, encoding="utf-8") as f:
            self.text = f.read()

    def test_ui_tests_asks_for_ui_ax_alone(self):
        # ui-ax alone: a host can register a ui-ax-only runner while a UI job waits, and take it first.
        line = runs_on(job(self.text, "ui-tests"))
        self.assertIn('fromJSON(\'["ui-ax"]\')', line)
        # A fork's pull request never runs on a cloud Mac: only this repository's own branches do.
        self.assertIn("github.event.pull_request.head.repo.full_name == github.repository", line)
        # GitHub's own Mac stays the fallback where the cloud Mac is off, or for a fork's pull request.
        self.assertTrue(line.endswith("|| 'macos-26' }}"), line)

    def test_only_ui_tests_needs_the_label(self):
        # The other jobs run on any cloud Mac: their failures weren't the AX wait.
        for name in ("test", "watch", "ipad", "screenshots", "watch-store-shots"):
            line = runs_on(job(self.text, name))
            self.assertNotIn("ui-ax", line, name)
            # The general Mac jobs ask for ios-general, so they never take a ui-ax-only runner's place.
            self.assertIn("&& 'ios-general' ||", line, name)

    def test_the_comment_names_the_evidence_and_when_it_goes(self):
        lines = job(self.text, "ui-tests")
        comment = " ".join(line.strip().lstrip("#").strip() for line in lines if line.strip().startswith("#"))
        self.assertIn("9 of 9", comment)
        self.assertIn("Back to [\"ios-general\"] when hosts 1 and 3 pass a ui-tests run.", comment)


if __name__ == "__main__":
    unittest.main()
