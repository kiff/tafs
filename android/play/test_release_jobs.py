"""Both Android uploads to Play (the phone's release and the watch's wear-release in .github/workflows/android.yml) commit on a
merge's run only with the console read before the merge, and the same way: a job that left it out would commit nothing on a
merge and split a release in two (the watch half of 187 waited for a run by hand)."""

import pathlib
import re
import unittest

WORKFLOW = pathlib.Path(__file__).resolve().parents[2] / ".github" / "workflows" / "android.yml"
CLEAR = (
    "PLAY_CONSOLE_CLEAR: ${{ ((github.event_name == 'workflow_dispatch' && inputs.console_clear) || "
    "(github.event_name == 'push' && steps.console.outputs.clear == 'yes')) && 'yes' || '' }}"
)


def job(name: str) -> str:
    text = WORKFLOW.read_text(encoding="utf-8")
    start = re.search(rf"^  {re.escape(name)}:\n", text, re.M)
    assert start, f"no job {name}"
    rest = text[start.end():]
    end = re.search(r"^  [a-z][a-z0-9-]*:\n", rest, re.M)
    return rest[: end.start()] if end else rest


class ReleaseJobs(unittest.TestCase):
    def test_each_upload_takes_the_console_read_on_a_merge(self):
        for name in ("release", "wear-release"):
            with self.subTest(job=name):
                body = job(name)
                self.assertIn("id: console", body)
                self.assertIn("python3 play/console_read.py", body)
                self.assertIn(CLEAR, body)

    def test_each_reads_the_pull_request_and_nothing_more(self):
        for name in ("release", "wear-release"):
            with self.subTest(job=name):
                body = job(name)
                self.assertIn("pull-requests: read", body)
                self.assertIn("issues: read", body)
                self.assertNotIn("pull-requests: write", body)
                self.assertNotIn("contents: write", body)

    def test_the_watch_counts_a_read_for_its_own_version_too(self):
        body = job("wear-release")
        self.assertIn("wear/build.gradle.kts", body)
        self.assertIn('console_read.py "$GITHUB_SHA" "$watch"', body)


if __name__ == "__main__":
    unittest.main()
