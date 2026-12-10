"""The rule for one automatic re-run of an Android pull request run (android_retry.py), on synthetic runs, jobs and logs
shaped as GitHub's API answers them: the lines are from real Android CI logs, cut down to the ones the rule reads."""
import os
import re
import unittest

import android_retry as r

WORKFLOW = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".github", "workflows", "android-retry.yml")

HEAD = "a" * 40
RUN = {"event": "pull_request", "run_attempt": 1, "conclusion": "failure", "head_sha": HEAD}

# The system image didn't install, so the emulator never started (a hosted runner's SDK download broke).
NOT_STARTED = (
    "Installing latest emulator.\n"
    "Warning: An error occurred while preparing SDK package Google APIs Intel x86_64 Atom System Image: Error reading Zip"
    " content from a SeekableByteChannel.\n"
    "Terminate Emulator\n"
    "error: could not connect to TCP port 5554: Connection refused\n"
    "##[error]The process '/usr/bin/sh' failed with exit code 1\n"
)
# The boot timed out: the emulator started but never finished booting.
BOOT_TIMEOUT = (
    "adb -s emulator-5554 shell getprop sys.boot_completed\n"
    "adb: device offline\n"
    "Timeout waiting for emulator to boot.\n"
)
# A real red: the emulator booted (after an adb hiccup on the way) and a test failed.
TESTS_FAILED = (
    "adb: device offline\n"
    "The process '/usr/local/lib/android/sdk/platform-tools/adb' failed with exit code 1\n"
    "Emulator booted.\n"
    "> Task :app:connectedDebugAndroidTest\n"
    "> Task :app:connectedDebugAndroidTest FAILED\n"
    "> There were failing tests. See the report at: file:///home/runner/index.html\n"
)


def step(name, conclusion="success"):
    return {"name": name, "status": "completed", "conclusion": conclusion}


def shard(i, conclusion="success", failed=None, runner="GitHub Actions 1", jid=None):
    steps = [step("Set up job"), step("Enable KVM")]
    if failed:
        steps.append(step(failed, "failure"))
    return {"id": jid or 100 + i, "name": f"ui shard {i}", "conclusion": conclusion, "runner_name": runner, "steps": steps}


def gate(conclusion="failure"):
    steps = [step("Set up job"), step(r.GATE_STEP, "failure" if conclusion == "failure" else "success")]
    return {"id": 200, "name": "ui", "conclusion": conclusion, "runner_name": "GitHub Actions 2", "steps": steps}


def unstarted(name, jid=300, conclusion="cancelled"):
    return {"id": jid, "name": name, "conclusion": conclusion, "runner_name": None, "steps": []}


def ok(name, jid):
    return {"id": jid, "name": name, "conclusion": "success", "runner_name": "GitHub Actions 3", "steps": [step("Set up job")]}


class Decide(unittest.TestCase):
    def test_an_emulator_that_never_started_gets_one_rerun_with_its_gate(self):
        jobs = [ok("test", 1), shard(0), shard(1, "failure", r.EMULATOR_STEP), gate()]
        rerun, why = r.decide(RUN, jobs, {101: NOT_STARTED}, HEAD)
        self.assertTrue(rerun, why)
        self.assertIn("ui shard 1: emulator_not_started", why)
        self.assertIn("ui: follows_shards", why)

    def test_a_boot_that_timed_out_is_the_emulators(self):
        jobs = [shard(0, "failure", r.EMULATOR_STEP), shard(1), gate()]
        self.assertTrue(r.decide(RUN, jobs, {100: BOOT_TIMEOUT}, HEAD)[0])

    def test_a_job_that_never_got_a_runner_gets_one_rerun(self):
        jobs = [ok("test", 1), unstarted("release-build", conclusion="failure")]
        rerun, why = r.decide(RUN, jobs, {}, HEAD)
        self.assertTrue(rerun, why)
        self.assertIn("release-build: no_runner", why)

    def test_a_failing_test_is_a_real_red(self):
        jobs = [shard(0), shard(1, "failure", r.EMULATOR_STEP), gate()]
        rerun, why = r.decide(RUN, jobs, {101: TESTS_FAILED}, HEAD)
        self.assertFalse(rerun)
        self.assertIn("a real red: ui shard 1", why)

    def test_one_real_red_beside_a_capacity_one_keeps_the_run_red(self):
        jobs = [shard(0, "failure", r.EMULATOR_STEP), shard(1, "failure", r.EMULATOR_STEP, jid=101), gate()]
        rerun, why = r.decide(RUN, jobs, {100: NOT_STARTED, 101: TESTS_FAILED}, HEAD)
        self.assertFalse(rerun)
        self.assertIn("ui shard 1", why)

    def test_a_unit_test_or_build_failure_is_a_real_red(self):
        jobs = [{"id": 1, "name": "test", "conclusion": "failure", "runner_name": "GitHub Actions 1",
                 "steps": [step("Set up job"), step("Unit tests and the debug builds", "failure")]}]
        self.assertFalse(r.decide(RUN, jobs, {}, HEAD)[0])

    def test_a_shard_cancelled_mid_run_is_a_real_red(self):
        cancelled = shard(1, "cancelled")
        self.assertFalse(r.decide(RUN, [shard(0), cancelled, gate()], {}, HEAD)[0])

    def test_the_gate_alone_is_a_real_red(self):
        rerun, why = r.decide(RUN, [shard(0), shard(1), gate()], {}, HEAD)
        self.assertFalse(rerun)
        self.assertIn("ui", why)

    def test_the_gate_beside_only_a_no_runner_job_that_isnt_a_shard_is_a_real_red(self):
        rerun, why = r.decide(RUN, [shard(0), shard(1), gate(), unstarted("release-build", conclusion="failure")], {}, HEAD)
        self.assertFalse(rerun, why)

    def test_an_emulator_step_with_no_log_is_a_real_red(self):
        self.assertFalse(r.decide(RUN, [shard(0, "failure", r.EMULATOR_STEP), gate()], {}, HEAD)[0])

    def test_another_step_failing_is_a_real_red_even_without_a_boot(self):
        jobs = [shard(0, "failure", "The emulator's AVD, cached"), gate()]
        self.assertFalse(r.decide(RUN, jobs, {100: NOT_STARTED}, HEAD)[0])

    def test_only_a_pull_requests_first_attempt_of_its_head_is_rerun(self):
        jobs = [shard(0, "failure", r.EMULATOR_STEP), gate()]
        logs = {100: NOT_STARTED}
        for run, why in [
            (dict(RUN, event="push"), "not a pull request run"),
            (dict(RUN, event="workflow_dispatch"), "not a pull request run"),
            (dict(RUN, run_attempt=2), "already re-run once"),
            (dict(RUN, conclusion="success"), "the run is success"),
        ]:
            self.assertEqual((False, why), r.decide(run, jobs, logs, HEAD))
        self.assertEqual((False, "a newer commit replaced this run"), r.decide(RUN, jobs, logs, "b" * 40))
        self.assertEqual((False, "a newer commit replaced this run"), r.decide(RUN, jobs, logs, None))

    def test_a_boot_that_never_started_the_tests_is_a_real_red(self):
        # The emulator booted, then the test APK didn't build: a build error, not the emulator's.
        log = chr(10).join(["Emulator booted.", "> Task :app:compileDebugAndroidTestKotlin FAILED", "Compilation error. See log for more details"]) + chr(10)
        jobs = [shard(0, "failure", r.EMULATOR_STEP), shard(1), gate()]
        rerun, why = r.decide(RUN, jobs, {100: log}, HEAD)
        self.assertFalse(rerun)
        self.assertIn("a real red: ui shard 0", why)

    def test_tests_that_started_with_no_boot_line_are_a_real_red(self):
        log = chr(10).join(["> Task :app:connectedDebugAndroidTest", "> Task :app:connectedDebugAndroidTest FAILED"]) + chr(10)
        jobs = [shard(0, "failure", r.EMULATOR_STEP), shard(1), gate()]
        self.assertFalse(r.decide(RUN, jobs, {100: log}, HEAD)[0])

    def test_the_gate_red_on_another_step_is_a_real_red(self):
        broken = gate()
        broken["steps"] = [step("Set up job"), step("Read the shards' results", "failure")]
        jobs = [shard(0, "failure", r.EMULATOR_STEP), shard(1), broken]
        rerun, why = r.decide(RUN, jobs, {100: NOT_STARTED}, HEAD)
        self.assertFalse(rerun)
        self.assertIn("ui", why)

    def test_no_red_job_is_no_rerun(self):
        self.assertEqual((False, "no red job"), r.decide(RUN, [shard(0), shard(1)], {}, HEAD))


class Signature(unittest.TestCase):
    def test_a_job_with_a_runner_or_a_started_step_isnt_no_runner(self):
        self.assertIsNone(r.signature({"conclusion": "cancelled", "runner_name": "GitHub Actions 1", "steps": []}, ""))
        self.assertIsNone(r.signature({"conclusion": "cancelled", "runner_name": "", "steps": [step("Set up job")]}, ""))
        self.assertEqual("no_runner", r.signature(unstarted("x"), ""))

    def test_a_green_job_has_no_signature(self):
        self.assertIsNone(r.signature(ok("test", 1), NOT_STARTED))


class TheWorkflow(unittest.TestCase):
    def setUp(self):
        with open(WORKFLOW, encoding="utf-8") as f:
            self.text = f.read()

    def test_it_starts_only_when_an_android_run_ends(self):
        triggers = re.search(r"^on:\n((?:[ #].*\n|\n)*)", self.text, re.M).group(1)
        self.assertEqual(re.findall(r"^  ([a-z_]+):", triggers, re.M), ["workflow_run"])
        self.assertIn("workflows: [Android]", triggers)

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
