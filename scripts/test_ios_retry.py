"""ios_retry.py: one re-run for a red that was the Mac's, never for a test's."""
import os
import re
import unittest

from ios_retry import decide, signature

WORKFLOW = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".github", "workflows", "ios-retry.yml")

# Job 149436146211's own lines (10 Dec): the app was built and installed, and the simulator never started it.
LAUNCH_LOG = """2026-12-10T19:26:15.5823140Z     t =     1.30s     Launch bot.tafs.app
2026-12-10T19:27:08.1693940Z 2026-12-10 19:27:08.152 xcodebuild[6684:25498] [MT] IDELaunchParametersSnapshot: no debugger version
2026-12-10T19:27:42.8668830Z /Users/runner/work/tafs/tafs/ios/TafsUITests/TafsUITestCase.swift:41: error: -[TafsUITests.RouteWalkUITests testEveryRouteInTheSample] : Failed to launch <XCUIApplicationImpl: 0x10a510140 bot.tafs.app at /Users/runner/Library/Developer/Xcode/DerivedData/Tafs/Build/Products/Debug-iphonesimulator/Tafs.app> via Xcode: Timed out while launching application via Xcode.
2026-12-10T19:27:51.6615300Z Test Case '-[TafsUITests.RouteWalkUITests testEveryRouteInTheSample]' failed (97.409 seconds).
2026-12-10T19:29:16.0796020Z ##[error]Process completed with exit code 65.
"""
ASSERT_LOG = """/Users/runner/work/tafs/tafs/ios/TafsTests/PlansTests.swift:88: error: -[TafsTests.PlansTests testTheUpgradeLine] : XCTAssertEqual failed: ("a") is not equal to ("b")
Test Case '-[TafsTests.PlansTests testTheUpgradeLine]' failed (0.012 seconds).
"""
BOTH_LOG = LAUNCH_LOG + ASSERT_LOG
BUILD_LOG = "error: cannot find 'PictureBound' in scope\n** TEST BUILD FAILED **\n"


def job(name, conclusion, runner="GitHub Actions 1000", steps=None, id=1):
    if steps is None:
        steps = [{"name": "Set up job", "status": "completed", "conclusion": "success"},
                 {"name": "Run tests", "status": "completed", "conclusion": conclusion}]
    return {"id": id, "name": name, "conclusion": conclusion, "runner_name": runner, "steps": steps}


NO_RUNNER = job("test", "cancelled", runner="", steps=[], id=7)
RUN = {"event": "pull_request", "run_attempt": 1, "conclusion": "failure", "head_sha": "abc"}


class Signatures(unittest.TestCase):
    def test_a_job_that_never_got_a_runner(self):
        self.assertEqual(signature(NO_RUNNER, ""), "no_runner")
        self.assertEqual(signature(job("check", "failure", runner=None, steps=[]), ""), "no_runner")

    def test_a_job_with_a_runner_and_steps_is_not_no_runner(self):
        self.assertIsNone(signature(job("test", "cancelled"), ""))

    def test_steps_that_ran_mean_a_runner_had_it_even_with_no_name(self):
        # A one-job runner can be gone (its name blank) after its steps ran and failed: that's a real red.
        self.assertIsNone(signature(job("test", "failure", runner=""), ""))

    def test_the_simulator_that_never_started_the_app(self):
        self.assertEqual(signature(job("ui-tests (host-blocked)", "failure"), LAUNCH_LOG), "app_not_launch")

    def test_a_real_assertion_is_never_a_signature(self):
        self.assertIsNone(signature(job("test", "failure"), ASSERT_LOG))
        self.assertIsNone(signature(job("ui-tests (host-blocked)", "failure"), BOTH_LOG), "a launch timeout beside a real failure")
        self.assertIsNone(signature(job("test", "failure"), BUILD_LOG))

    def test_a_passing_job_has_none(self):
        self.assertIsNone(signature(job("test", "success"), LAUNCH_LOG))


class Decide(unittest.TestCase):
    def test_capacity_reds_are_re_run_once(self):
        jobs = [NO_RUNNER, job("ui-tests (host-blocked)", "failure", id=8), job("changes", "success", id=9)]
        rerun, why = decide(RUN, jobs, {8: LAUNCH_LOG}, "abc")
        self.assertTrue(rerun)
        self.assertIn("test: no_runner", why)
        self.assertIn("ui-tests (host-blocked): app_not_launch", why)

    def test_one_real_red_beside_a_capacity_red_is_left_alone(self):
        jobs = [NO_RUNNER, job("ui-tests (host-blocked)", "failure", id=8)]
        rerun, why = decide(RUN, jobs, {8: ASSERT_LOG}, "abc")
        self.assertFalse(rerun)
        self.assertIn("a real red: ui-tests (host-blocked)", why)

    def test_never_twice_never_outside_a_pull_request(self):
        for change, want in (({"run_attempt": 2}, "already re-run once"), ({"event": "push"}, "not a pull request run"),
                             ({"event": "workflow_dispatch"}, "not a pull request run"),
                             ({"conclusion": "success"}, "the run is success")):
            rerun, why = decide({**RUN, **change}, [NO_RUNNER], {}, "abc")
            self.assertFalse(rerun, change)
            self.assertEqual(why, want)

    def test_a_run_a_newer_commit_replaced_is_left_alone(self):
        rerun, why = decide(RUN, [NO_RUNNER], {}, "def")
        self.assertFalse(rerun)
        self.assertEqual(why, "a newer commit replaced this run")
        self.assertFalse(decide(RUN, [NO_RUNNER], {}, None)[0], "no pull request found")

    def test_a_red_run_with_no_red_job_is_left_alone(self):
        self.assertEqual(decide(RUN, [job("test", "success")], {}, "abc"), (False, "no red job"))


class TheWorkflow(unittest.TestCase):
    def setUp(self):
        with open(WORKFLOW, encoding="utf-8") as f:
            self.text = f.read()

    def test_it_starts_only_when_an_ios_run_ends(self):
        triggers = re.search(r"^on:\n((?:[ #].*\n|\n)*)", self.text, re.M).group(1)
        self.assertEqual(re.findall(r"^  ([a-z_]+):", triggers, re.M), ["workflow_run"])
        self.assertIn("workflows: [iOS]", triggers)

    def test_it_runs_mains_rule_with_a_token_that_only_re_runs(self):
        self.assertIn("ref: main", self.text)
        self.assertIn("persist-credentials: false", self.text)
        self.assertIn("permissions: {}", self.text)
        job_permissions = re.search(r"    permissions:\n((?:      .*\n)+)", self.text).group(1)
        self.assertEqual(sorted(l.strip() for l in job_permissions.splitlines()),
                         ["actions: write", "contents: read", "pull-requests: read"])
        self.assertNotIn("secrets.", self.text)

    def test_its_gate_is_a_pull_requests_first_red_attempt(self):
        gate = re.search(r"    if: >-\n((?:      .*\n)+)", self.text).group(1)
        self.assertIn("github.event.workflow_run.event == 'pull_request'", gate)
        self.assertIn("github.event.workflow_run.run_attempt == 1", gate)


if __name__ == "__main__":
    unittest.main()
