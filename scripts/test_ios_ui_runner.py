"""Where ios.yml's jobs run: every pull request job on GitHub's macOS runners (free on this public repository), the
release on the cloud Mac, and the UI tests on the cloud Mac's `ui-ax` host while CLOUD_MAC is on (for the
Apple jobs GitHub's runners can't place) for a push or this repository's own branches. A fork's pull request never
reaches a self-hosted Mac, so each route is pinned here and can't drift silently."""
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

    SAME_REPO = ("((github.event_name == 'pull_request'"
                 " && github.event.pull_request.head.repo.full_name == github.repository)"
                 " || (github.event_name != 'pull_request' && github.ref == 'refs/heads/main'))")
    UI_TESTS = ("runs-on: ${{ vars.CLOUD_MAC == 'on' && " + SAME_REPO +
                " && fromJSON('[\"cloud-mac-ci\",\"ui-ax\"]') || 'macos-26' }}")

    def test_ui_tests_go_to_the_cloud_mac_only_for_this_repositorys_own_branches(self):
        # A fork's pull request fails the same-repository test, and a tag or a branch dispatch fails the main test
        # (the loop takes only main's, and one it refuses holds its whole queue): each gets macos-26.
        self.assertEqual(runs_on(job(self.text, "ui-tests")), self.UI_TESTS)

    def test_where_ui_tests_runs_for_each_event(self):
        # The expression evaluated, row by row: GitHub's && and || return an operand, as Python's and/or do.
        expr = re.search(r"\$\{\{ (.*) \}\}", runs_on(job(self.text, "ui-tests"))).group(1)
        py = (expr.replace("&&", " and ").replace("||", " or ")
              .replace("fromJSON('[\"cloud-mac-ci\",\"ui-ax\"]')", "MAC")
              .replace("vars.CLOUD_MAC", "cloud_mac").replace("github.event_name", "event")
              .replace("github.event.pull_request.head.repo.full_name", "head_repo")
              .replace("github.repository", "repo").replace("github.ref", "ref"))
        mac, hosted = ["cloud-mac-ci", "ui-ax"], "macos-26"
        rows = [
            # (CLOUD_MAC, event, ref, the pull request's head repository) → where it runs
            (("on", "push", "refs/heads/main", None), mac),
            (("on", "workflow_dispatch", "refs/heads/main", None), mac),
            (("on", "pull_request", "refs/pull/1/merge", "kiff/tafs"), mac),
            (("on", "pull_request", "refs/pull/2/merge", "someone/tafs"), hosted),
            (("on", "workflow_dispatch", "refs/heads/a-branch", None), hosted),
            (("on", "push", "refs/tags/v1.3", None), hosted),
            (("off", "push", "refs/heads/main", None), hosted),
            (("off", "pull_request", "refs/pull/1/merge", "kiff/tafs"), hosted),
            ((None, "push", "refs/heads/main", None), hosted),
        ]
        for (cloud_mac, event, ref, head_repo), want in rows:
            got = eval(py, {}, {"cloud_mac": cloud_mac, "event": event, "ref": ref, "head_repo": head_repo,
                                "repo": "kiff/tafs", "MAC": mac})
            self.assertEqual(got, want, (cloud_mac, event, ref, head_repo))

    def test_only_ui_tests_asks_for_ui_ax(self):
        asking = [n for n in ("test", "watch", "screenshots", "ui-tests", "ipad", "watch-store-shots", "testflight")
                  if "ui-ax" in runs_on(job(self.text, n))]
        self.assertEqual(asking, ["ui-tests"])

    def test_unit_watch_and_screenshots_run_on_githubs_macs(self):
        # GitHub's macOS runners: free on this public repository and several at once. None of these needs Xcode 27.
        for name in ("test", "watch", "screenshots", "ipad", "watch-store-shots"):
            self.assertEqual(runs_on(job(self.text, name)), "runs-on: macos-26", name)

    def test_every_cloud_mac_route_keeps_pull_requests_off(self):
        # A job that can reach cloud-mac-ci must carry, in its own runs-on, the same-repository test for pull requests
        # (the release is a dispatch or a tag, never a pull request).
        for name in ("ui-tests",):
            self.assertIn(self.SAME_REPO, runs_on(job(self.text, name)), name)
        for line in self.text.splitlines():
            if line.strip().startswith("runs-on:") and "cloud-mac-ci" in line:
                self.assertIn(line.strip(), (self.UI_TESTS,), line.strip())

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

    def test_the_cloud_mac_job_holds_no_secret(self):
        # ui-tests is the one pull request job that runs on our own Mac, and a main push's run can reach a deploy
        # environment: so it names none, reads no secret, and the workflow's token only reads.
        lines = job(self.text, "ui-tests")
        body = "\n".join(line for line in lines if not line.strip().startswith("#"))
        self.assertNotIn("environment:", body)
        self.assertNotIn("secrets.", body)
        # A job's own permissions replace the workflow's: this job keeps the top-level, read-only ones.
        self.assertNotIn("permissions:", body)
        top = re.search(r"^permissions:\n((?:  .*\n)+)", self.text, re.M)
        self.assertIsNotNone(top, "the workflow sets its token's permissions")
        self.assertEqual([l.strip() for l in top.group(1).splitlines()], ["contents: read"])

    def test_the_comment_says_why_it_moved(self):
        lines = job(self.text, "ui-tests")
        comment = " ".join(line.strip().lstrip("#").strip() for line in lines if line.strip().startswith("#"))
        self.assertIn("macos-26", comment)
        self.assertIn("ui-ax", comment)
        self.assertIn("for the Apple jobs GitHub's runners can't place", comment)
        # What stops a fork is named, not credited to the test: a fork runs its own copy of this file.
        self.assertIn("approval for all outside", comment)
        self.assertIn("every queued cloud-mac-ci job's run has this", comment)

    def test_pull_requests_come_by_pull_request_only(self):
        # pull_request_target would run with this repository's secrets and could put a fork's code on our Mac.
        # The triggers are the keys under `on:`, read by indentation (the header's comments may name the word).
        triggers = re.search(r"^on:\n((?:[ #].*\n|\n)*)", self.text, re.M).group(1)
        self.assertEqual(re.findall(r"^  ([a-z_]+):", triggers, re.M), ["push", "pull_request", "workflow_dispatch"])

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
