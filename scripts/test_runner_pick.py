"""runner_pick.py: our runner while one is free, GitHub's once the pool is full."""
import io
import os
import re
import sys
import unittest
from contextlib import redirect_stderr, redirect_stdout
from unittest import mock

# Run from the repository root too (android.yml's changes job): the script sits beside this test.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import runner_pick  # noqa: E402
from runner_pick import asks, busy, decide, decide_many, github_waiting, waiting


def job(status, *labels):
    return {"status": status, "labels": list(labels)}


MAC = "cloud-mac-0123456789abcdef0123456789abcdef"
UI = "cloud-mac-ui-0123456789abcdef0123456789abcdef"
REL = "release-0123456789abcdef0123456789abcdef"


class Asks(unittest.TestCase):
    def test_cloud_mac_counts_ci_and_release_labels(self):
        self.assertTrue(asks(job("queued", MAC), "cloud-mac"))
        self.assertTrue(asks(job("queued", REL), "cloud-mac"))

    def test_cloud_mac_leaves_out_the_ui_host_and_github(self):
        self.assertFalse(asks(job("queued", UI), "cloud-mac"))
        self.assertFalse(asks(job("queued", "macos-26"), "cloud-mac"))
        self.assertFalse(asks(job("queued", "self-hosted", "pc-ci"), "cloud-mac"))

    def test_pc_ci_is_its_label(self):
        self.assertTrue(asks(job("queued", "self-hosted", "pc-ci"), "pc-ci"))
        self.assertFalse(asks(job("queued", "ubuntu-latest"), "pc-ci"))
        self.assertFalse(asks(job("queued"), "pc-ci"))


class Decide(unittest.TestCase):
    def test_free_slot_is_ours(self):
        jobs = [job("in_progress", MAC), job("completed", MAC), job("queued", "macos-26")]
        self.assertEqual(busy(jobs, "cloud-mac"), 1)
        self.assertEqual(decide(jobs, "cloud-mac", 2)[0], "own")

    def test_full_pool_goes_to_github(self):
        jobs = [job("in_progress", MAC), job("queued", REL), job("queued", MAC)]
        where, why = decide(jobs, "cloud-mac", 3)
        self.assertEqual(where, "github")
        self.assertIn("3 of 3", why)

    def test_a_waiting_job_sends_the_next_to_github(self):
        # One machine is free by count, but a job already waits for ours: the next one goes to GitHub at once.
        jobs = [job("in_progress", MAC), job("queued", MAC)]
        self.assertEqual(waiting(jobs, "cloud-mac"), 1)
        where, why = decide(jobs, "cloud-mac", 3)
        self.assertEqual(where, "github")
        self.assertIn("1 waiting", why)

    def test_free_machine_and_nothing_waiting_is_ours(self):
        jobs = [job("in_progress", MAC), job("in_progress", REL), job("queued", "macos-26")]
        self.assertEqual(waiting(jobs, "cloud-mac"), 0)
        where, why = decide(jobs, "cloud-mac", 3)
        self.assertEqual(where, "own")
        self.assertIn("none waiting", why)

    def test_every_machine_running_goes_to_github(self):
        jobs = [job("in_progress", MAC)] * 3
        self.assertEqual(decide(jobs, "cloud-mac", 3)[0], "github")

    def test_a_waiting_job_on_another_pool_doesnt_count(self):
        jobs = [job("queued", "macos-26"), job("queued", UI), job("queued", "self-hosted", "pc-ci")]
        self.assertEqual(decide(jobs, "cloud-mac", 3)[0], "own")

    def test_githubs_longer_queue_keeps_ours(self):
        # A job handed to one of our hosts waits through GitHub's hand-off; with GitHub's macOS queue longer, ours wins.
        jobs = [job("in_progress", MAC)] * 2 + [job("queued", MAC)] + [job("queued", "macos-26")] * 4
        self.assertEqual(github_waiting(jobs, "cloud-mac"), 4)
        where, why = decide(jobs, "cloud-mac", 3)
        self.assertEqual(where, "own")
        self.assertIn("GitHub's queue is 4", why)

    def test_equal_queues_go_to_github(self):
        # A tie: GitHub's free runner starts at once, ours waits for a host.
        jobs = [job("in_progress", MAC)] * 3 + [job("queued", MAC)] + [job("queued", "macos-26")]
        self.assertEqual(decide(jobs, "cloud-mac", 3)[0], "github")

    def test_githubs_shorter_queue_takes_it(self):
        jobs = [job("in_progress", MAC)] * 3 + [job("queued", MAC)] * 2 + [job("queued", "macos-26")]
        where, why = decide(jobs, "cloud-mac", 3)
        self.assertEqual(where, "github")
        self.assertIn("GitHub's queue is 1", why)

    def test_githubs_running_jobs_arent_its_queue(self):
        jobs = [job("in_progress", MAC)] * 3 + [job("queued", MAC)] + [job("in_progress", "macos-26")] * 6
        self.assertEqual(decide(jobs, "cloud-mac", 3)[0], "github")

    def test_the_pc_pool_has_no_github_queue_rule(self):
        self.assertIsNone(github_waiting([job("queued", "macos-26")], "pc-ci"))

    def test_many_one_free_machine_takes_one(self):
        # One free machine of three: the first job takes it; the second sees it queued on ours, and GitHub's queue
        # (now holding nothing) isn't longer, so it goes to GitHub.
        jobs = [job("in_progress", MAC)] * 2
        self.assertEqual([w for w, _ in decide_many(jobs, "cloud-mac", 3, 2)], ["own", "github"])

    def test_many_counts_githubs_placed_jobs(self):
        # GitHub's queue grows with each job placed there, until ours is the shorter again.
        jobs = [job("in_progress", MAC)] * 3 + [job("queued", MAC)]
        self.assertEqual([w for w, _ in decide_many(jobs, "cloud-mac", 3, 4)], ["github", "github", "own", "github"])

    def test_many_on_the_pc_counts_its_own(self):
        # One PC: the first job takes it, the second sees it busy and goes to GitHub.
        self.assertEqual([w for w, _ in decide_many([], "pc-ci", 1, 2)], ["own", "github"])

    def test_many_of_one_is_decide(self):
        jobs = [job("in_progress", MAC)] * 3 + [job("queued", MAC)] + [job("queued", "macos-26")] * 4
        self.assertEqual(decide_many(jobs, "cloud-mac", 3, 1), [decide(jobs, "cloud-mac", 3)])

    def test_one_pc(self):
        self.assertEqual(decide([], "pc-ci", 1)[0], "own")
        self.assertEqual(decide([job("queued", "self-hosted", "pc-ci")], "pc-ci", 1)[0], "github")

    def test_finished_jobs_dont_count(self):
        jobs = [job("completed", MAC)] * 5
        self.assertEqual(decide(jobs, "cloud-mac", 1)[0], "own")


class Main(unittest.TestCase):
    def run_main(self, argv):
        out, err = io.StringIO(), io.StringIO()
        with redirect_stdout(out), redirect_stderr(err):
            runner_pick.main(argv)
        return out.getvalue().strip(), err.getvalue()

    @mock.patch.dict(os.environ, {"GITHUB_REPOSITORY": "kiff/tafs", "GITHUB_RUN_ID": "7"})
    def test_a_failed_read_keeps_our_runner(self):
        with mock.patch.object(runner_pick, "gh", side_effect=RuntimeError("rate limited")):
            where, why = self.run_main(["x", "cloud-mac", "2", "ios.yml"])
        self.assertEqual(where, "own")
        self.assertIn("couldn't read", why)

    @mock.patch.dict(os.environ, {"GITHUB_REPOSITORY": "kiff/tafs", "GITHUB_RUN_ID": "7"})
    def test_this_run_is_left_out(self):
        asked = []

        def gh(path):
            asked.append(path)
            if "/workflows/" in path:
                return {"workflow_runs": [{"id": 7}, {"id": 8}] if "in_progress" in path else []}
            return {"jobs": [job("in_progress", MAC)]}
        with mock.patch.object(runner_pick, "gh", side_effect=gh):
            where, why = self.run_main(["x", "cloud-mac", "2", "ios.yml"])
        self.assertEqual(where, "own")
        self.assertIn("1 of 2", why)  # run 8's job only; run 7 (this run) would make it 2 of 2
        self.assertFalse([p for p in asked if "/runs/7/" in p])

    @mock.patch.dict(os.environ, {"GITHUB_REPOSITORY": "kiff/tafs", "GITHUB_RUN_ID": "7"})
    def test_jobs_n_prints_n_decisions(self):
        def gh(path):
            if "/workflows/" in path:
                return {"workflow_runs": [{"id": 8}] if "in_progress" in path else []}
            return {"jobs": [job("in_progress", MAC)]}
        with mock.patch.object(runner_pick, "gh", side_effect=gh):
            where, why = self.run_main(["x", "cloud-mac", "3", "--jobs", "4", "ios.yml"])
        # 1 of 3 busy: two jobs take the two free machines, the third goes to GitHub, and the fourth waits on ours,
        # whose queue (none) is now shorter than GitHub's (one).
        self.assertEqual(where.split("\n"), ["own", "own", "github", "own"])
        self.assertEqual(len(why.strip().split("\n")), 4)

    @mock.patch.dict(os.environ, {"GITHUB_REPOSITORY": "kiff/tafs", "GITHUB_RUN_ID": "7"})
    def test_jobs_n_failed_read_keeps_all_ours(self):
        with mock.patch.object(runner_pick, "gh", side_effect=RuntimeError("rate limited")):
            where, _ = self.run_main(["x", "cloud-mac", "3", "--jobs", "3", "ios.yml"])
        self.assertEqual(where.split("\n"), ["own"] * 3)

    def test_jobs_n_bad_count_exits(self):
        for bad in (["--jobs", "0", "ios.yml"], ["--jobs", "11", "ios.yml"], ["--jobs", "x", "ios.yml"], ["--jobs", "2"],
                    ["--jobs", "\u00b2", "ios.yml"], ["--jobs", "9" * 5000, "ios.yml"]):
            with self.assertRaises(SystemExit):
                runner_pick.main(["x", "cloud-mac", "3", *bad])

    def test_bad_usage_exits(self):
        for slots in ("two", "\u00b2", "9" * 5000):
            with self.assertRaises(SystemExit) as e:
                runner_pick.main(["x", "cloud-mac", slots, "ios.yml"])
            self.assertIn("usage", str(e.exception.code))


HERE = os.path.dirname(os.path.abspath(__file__))


def block(workflow, job):
    with open(os.path.join(HERE, "..", ".github", "workflows", workflow), encoding="utf-8") as f:
        text = f.read()
    # The job's lines, up to the next job (a line at two spaces' indent: a key or a comment).
    return re.split(r"\n\n  (?=[a-z#])", text.split("\n  %s:\n" % job, 1)[1], maxsplit=1)[0]


class Wiring(unittest.TestCase):
    def test_ios_places_test_and_the_screenshots_together_only_on_a_pull_request(self):
        b = block("ios.yml", "mac-label")
        self.assertIn("needs: changes", b)
        self.assertIn('runner_pick.py cloud-mac "$CLOUD_MAC_HOSTS" --jobs "${#jobs[@]}"', b)
        self.assertIn("mac.yml", b)
        self.assertIn('[ "$DRAFT" != true ]', b)
        j = block("ios.yml", "screenshots")
        self.assertIn("runs-on: ${{ needs.mac-label.outputs.shots || 'macos-26' }}", j)
        self.assertIn("needs: [changes, mac-label]", j)
        self.assertIn("!cancelled() && needs.changes.result == 'success'", j)

    def test_xcuitest_jobs_keep_githubs_runner(self):
        # ipad and watch run XCUITest, which needs a console session our CI Macs don't have.
        for job in ("ipad", "watch"):
            self.assertIn("runs-on: macos-26", block("ios.yml", job), job)

    def test_no_release_or_signing_job_is_routed(self):
        # A release, TestFlight or signing job keeps a fixed runner: never runner_pick, however full the queue.
        for workflow in ("mac-testflight.yml", "mac-developer-id.yml"):
            with open(os.path.join(HERE, "..", ".github", "workflows", workflow), encoding="utf-8") as f:
                self.assertNotIn("runner_pick", f.read(), workflow)
        for job in ("testflight", "watch-store-shots", "cloud-mac-label"):
            self.assertNotIn("runner_pick", block("ios.yml", job), job)
        self.assertIn("runs-on: macos-26", block("ios.yml", "watch-store-shots"))

    def test_ios_overflows_only_a_pull_request(self):
        b = block("ios.yml", "mac-label")
        self.assertIn('[ "$EVENT" = pull_request ]', b)
        self.assertNotIn('"$EVENT" = push', b)
        self.assertNotIn("workflow_dispatch", b.split("run: |", 1)[1])
        self.assertIn("ref: main", b)

    def test_android_pick_keeps_its_guard_and_the_pc_on_a_failed_pick(self):
        pick = block("android.yml", "pc-pick")
        self.assertIn("vars.PC_CI == 'on' && github.event_name == 'pull_request'", pick)
        self.assertIn("head.repo.full_name == 'kiff/tafs'", pick)
        self.assertIn("dependabot[bot]", pick)
        self.assertIn("working-directory: .", pick)
        self.assertIn("ref: main", pick)
        rb = block("android.yml", "release-build")
        self.assertIn("needs.pc-pick.result == 'skipped' || needs.pc-pick.outputs.where == 'github'", rb)


if __name__ == "__main__":
    unittest.main()
