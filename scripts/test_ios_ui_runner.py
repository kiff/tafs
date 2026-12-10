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

    def test_ui_tests_asks_for_the_cloud_mac_and_ui_ax(self):
        line = runs_on(job(self.text, "ui-tests"))
        self.assertIn('fromJSON(\'["cloud-mac-ci", "ui-ax"]\')', line)
        # A fork's pull request never runs on a cloud Mac: only this repository's own branches do.
        self.assertIn("github.event.pull_request.head.repo.full_name == github.repository", line)
        # GitHub's own Mac stays the fallback where the cloud Mac is off, or for a fork's pull request.
        self.assertTrue(line.endswith("|| 'macos-26' }}"), line)

    def test_only_ui_tests_needs_the_label(self):
        # The other jobs run on any cloud Mac: their failures weren't the AX wait.
        for name in ("test", "screenshots"):
            self.assertNotIn("ui-ax", runs_on(job(self.text, name)), name)

    def test_unit_watch_and_screenshots_run_on_githubs_macs(self):
        # GitHub's macOS runners: free on this public repository and several at once. None of these needs Xcode 27.
        for name in ("test", "watch", "screenshots"):
            self.assertEqual(runs_on(job(self.text, name)), "runs-on: macos-26", name)
        # The iPad's list tests stay on the cloud Mac for now: macos-26 (Xcode 26.6) lists only a placeholder iPad.
        self.assertIn("vars.CLOUD_MAC == 'on'", runs_on(job(self.text, "ipad")))

    def test_the_ui_tests_and_the_release_stay_on_the_cloud_mac(self):
        # The UI tests pass only on the ui-ax cloud Macs, and the release needs Xcode 27 and the signing keychain.
        ui = runs_on(job(self.text, "ui-tests"))
        self.assertIn("vars.CLOUD_MAC == 'on'", ui)
        self.assertIn("cloud-mac-ci", ui)
        self.assertIn("ui-ax", ui)
        release = runs_on(job(self.text, "testflight"))
        self.assertIn("vars.CLOUD_MAC == 'on' && inputs.cloud_mac_label", release)

    def test_the_comment_names_the_evidence_and_when_it_goes(self):
        lines = job(self.text, "ui-tests")
        comment = " ".join(line.strip().lstrip("#").strip() for line in lines if line.strip().startswith("#"))
        self.assertIn("9 of 9", comment)
        self.assertIn("Remove `ui-ax` here when hosts 1 and 3 pass a ui-tests run.", comment)


if __name__ == "__main__":
    unittest.main()
