"""runner_pick.py: our runner while one is free, GitHub's once the pool is full."""
import io
import os
import unittest
from contextlib import redirect_stderr, redirect_stdout
from unittest import mock

import runner_pick
from runner_pick import asks, busy, decide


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
        def gh(path):
            if "/workflows/" in path:
                return {"workflow_runs": [{"id": 7}, {"id": 8}] if "in_progress" in path else []}
            self.assertNotIn("/runs/7/", path)
            return {"jobs": [job("in_progress", MAC)]}
        with mock.patch.object(runner_pick, "gh", side_effect=gh):
            where, _ = self.run_main(["x", "cloud-mac", "2", "ios.yml"])
        self.assertEqual(where, "own")

    def test_bad_usage_exits(self):
        with self.assertRaises(SystemExit):
            runner_pick.main(["x", "cloud-mac", "two", "ios.yml"])


if __name__ == "__main__":
    unittest.main()
