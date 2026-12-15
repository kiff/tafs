"""Where ios.yml's jobs run. With CLOUD_MAC on, only test runs on the cloud Mac's `cloud-mac-ci` runner, and only for
what the cloud Mac's loop takes (a pull request from this repository's own branches, a push to main, a dispatch on main
that uploads nothing); everything else, a fork's pull request and every job while CLOUD_MAC is off run on GitHub's
`macos-26`. watch, ipad, ui-tests and the screenshot jobs stay on `macos-26`: the cloud Mac has one runner and takes one
job at a time. The release keeps its one-time label. These tests pin that, so the routing can't drift silently."""
import os
import re
import subprocess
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

    GATE = ("vars.CLOUD_MAC == 'on' && ((github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name"
            " == github.repository) || (github.event_name == 'push' && github.ref == 'refs/heads/main') ||"
            " (github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main' && !inputs.upload))")

    def test_ui_tests_run_on_githubs_macs(self):
        # 14 Dec: the cloud Mac's per-job CI user timed out waiting for the simulator's accessibility (run 49326312284).
        self.assertEqual(runs_on(job(self.text, "ui-tests")), "runs-on: macos-26")

    def test_no_job_asks_for_ui_ax(self):
        self.assertNotIn("ui-ax", "\n".join(line for line in self.text.splitlines() if line.strip().startswith("runs-on:")))

    def test_unit_tests_run_on_the_cloud_mac_only_for_what_its_loop_takes(self):
        # A fork's pull request, a tag, another branch, a release dispatch's own tests and CLOUD_MAC off: macos-26.
        self.assertEqual(runs_on(job(self.text, "test")), "runs-on: ${{ " + self.GATE + " && 'cloud-mac-ci' || 'macos-26' }}")

    def test_watch_and_ipad_run_on_githubs_macs(self):
        # 14 Dec: on the cloud Mac's one runner, a main push's test, ipad and watch took ~53 min in a row (run 49363364074).
        for name in ("watch", "ipad"):
            self.assertEqual(runs_on(job(self.text, name)), "runs-on: macos-26", name)
            comment = " ".join(l.strip().lstrip("#").strip() for l in job(self.text, name) if l.strip().startswith("#"))
            self.assertIn("one job at a time", comment, name)

    def test_the_screenshot_jobs_run_on_githubs_macs(self):
        for name in ("screenshots", "watch-store-shots", "sdk-26", "ui-tests"):
            self.assertEqual(runs_on(job(self.text, name)), "runs-on: macos-26", name)

    def test_no_other_job_asks_for_a_cloud_mac(self):
        allowed = {runs_on(job(self.text, "test"))}
        for line in self.text.splitlines():
            if line.strip().startswith("runs-on:") and "cloud-mac-ci" in line:
                self.assertIn(line.strip(), allowed)
        # The trigger is pull_request only, never pull_request_target (a fork's code with the repository's secrets).
        self.assertFalse(re.search(r"^\s*pull_request_target\s*:", self.text, re.M))

    def test_ios_k5_takes_the_cloud_mac_only_on_main_or_this_repositorys_pull_requests(self):
        # ios-k5.yml asks for cloud-mac-ci only where the loop takes it: a dispatch from another branch would make it HOLD.
        with open(os.path.join(os.path.dirname(WORKFLOW), "ios-k5.yml"), encoding="utf-8") as f:
            k5 = f.read()
        gate = ("vars.CLOUD_MAC == 'on' && ((github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name"
                " == github.repository) || ((github.event_name == 'push' || github.event_name == 'workflow_dispatch') &&"
                " github.ref == 'refs/heads/main'))")
        self.assertEqual(runs_on(job(k5, "k5")), "runs-on: ${{ " + gate + " && 'cloud-mac-ci' || 'macos-26' }}")

    def test_the_release_sdk_builds_whenever_test_is_on_the_cloud_mac(self):
        # The cloud Mac's Xcode is newer than macos-26's, which the release's own test uses: an API newer than that SDK
        # would pass on the cloud Mac and first fail at release time. sdk-26 builds on macos-26 exactly when test doesn't.
        lines = job(self.text, "sdk-26")
        self.assertEqual(runs_on(lines), "runs-on: macos-26")
        cond = next(line.strip() for line in lines if line.strip().startswith("if:"))
        test_if = next(line.strip() for line in job(self.text, "test") if line.strip().startswith("if:"))[len("if: "):]
        self.assertEqual(cond, "if: (" + test_if + ") && (" + self.GATE + ")")
        steps = "\n".join(lines)
        self.assertIn("-scheme Tafs \\", steps)
        self.assertIn("-scheme TafsWatch", steps)
        self.assertIn("generic/platform=iOS Simulator", steps)
        # Its own checkout keeps no token on disk (a per-job check: other jobs carrying the line don't count).
        self.assertIn("persist-credentials: false", steps)

    def test_the_ipad_is_on_the_iphones_runtime(self):
        # On macos-26 the newest runtime's own iPad booted, but Xcode 26.6 couldn't test on it (9 Dec), and Xcode listed
        # no iPad among its destinations (10 Dec). The iPad is on the runtime the iPhone's UI tests pass on, made there
        # when it has none, and the step says what the runner has.
        steps = "\n".join(job(self.text, "ipad"))
        self.assertIn('"Duo" not in d["name"]', steps)
        self.assertIn('"xcrun", "simctl", "create"', steps)
        self.assertIn('t.get("productFamily") == "iPad"', steps)
        self.assertIn("xcrun simctl list runtimes", steps)
        self.assertNotIn("startswith(\"iPad\")\n              if ipads:\n                  break", steps)

    def test_the_release_stays_on_the_cloud_mac(self):
        # The release needs Xcode 27 and the signing keychain.
        release = runs_on(job(self.text, "testflight"))
        self.assertIn("vars.CLOUD_MAC == 'on' && inputs.cloud_mac_label", release)

    def test_the_comment_says_why_it_moved(self):
        lines = job(self.text, "ui-tests")
        comment = " ".join(line.strip().lstrip("#").strip() for line in lines if line.strip().startswith("#"))
        self.assertIn("macos-26", comment)
        self.assertIn("ui-ax", comment)

    def test_the_ipad_pickers_python_has_no_single_quote(self):
        # The picker is Python inside a single-quoted shell string: one apostrophe ends the string, and the step dies
        # before it runs (10 Dec, "unexpected EOF while looking for matching").
        steps = "\n".join(job(self.text, "ipad"))
        start = steps.index("DEVICE_ID=$(python3 -c '\n") + len("DEVICE_ID=$(python3 -c '\n")
        end = steps.index("\n          ')", start)
        self.assertNotIn("'", steps[start:end])

    def test_every_run_block_parses_as_bash(self):
        # A step that can't parse dies before it runs: each `run: |` block, read by its indentation, through `bash -n`.
        lines = self.text.splitlines()
        blocks = 0
        for i, line in enumerate(lines):
            m = re.match(r"^(\s*)(?:- )?run: \|\s*$", line)
            if not m:
                continue
            indent = len(m.group(1))
            body = []
            for nxt in lines[i + 1:]:
                if nxt.strip() and len(nxt) - len(nxt.lstrip()) <= indent:
                    break
                body.append(nxt)
            shown = subprocess.run(["bash", "-n"], input="\n".join(body) + "\n", text=True, capture_output=True)
            self.assertEqual(shown.returncode, 0, f"line {i + 1}: {shown.stderr.strip()}")
            blocks += 1
        self.assertGreater(blocks, 20)

if __name__ == "__main__":
    unittest.main()
