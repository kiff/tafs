"""android.yml's UI shards: the emulator settles before the tests (android/ci/settle-emulator.sh), and only the tests decide the
step. The step's script is run here as it's written in android.yml, with a stub adb and a stub gradlew: a test that fails still
fails the step, a settle that can't reach the device never does, and nothing runs the tests twice. The `ui` check that gathers
the shards is skipped only for a run cancelled as a whole, and the release APK's start runs whenever its build passed."""
import os
import re
import shutil
import subprocess
import tempfile
import unittest

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
WORKFLOW = os.path.join(ROOT, ".github", "workflows", "android.yml")
SETTLE = os.path.join(ROOT, "android", "ci", "settle-emulator.sh")


def workflow():
    with open(WORKFLOW, encoding="utf-8") as f:
        return f.read()


def ui_script():
    """The UI tests step's script, folded as YAML's `>-` folds it, for shard 0."""
    text = workflow()
    step = text[text.index("      - name: UI tests on an emulator"):]
    block = step[step.index("          script: >-\n") + len("          script: >-\n"):]
    lines = []
    for line in block.splitlines():
        if not line.startswith("            "):
            break
        lines.append(line.strip())
    return " ".join(lines).replace("${{ matrix.shard }}", "0")


class UiStart(unittest.TestCase):
    def run_step(self, gradle_exit, adb_works=True):
        with tempfile.TemporaryDirectory() as d:
            os.makedirs(os.path.join(d, "ci"))
            shutil.copy(SETTLE, os.path.join(d, "ci", "settle-emulator.sh"))
            bin_dir = os.path.join(d, "bin")
            os.makedirs(bin_dir)
            calls = os.path.join(d, "calls")
            adb = '#!/bin/sh\necho "adb $*" >> "%s"\n' % calls + (
                'case "$*" in *boot_completed*) echo 1;; esac\nexit 0\n' if adb_works else "exit 1\n")
            gradlew = '#!/bin/sh\necho "gradlew $*" >> "%s"\nexit %d\n' % (calls, gradle_exit)
            for name, body in (("adb", adb), ("timeout", '#!/bin/sh\nshift\n"$@"\n')):
                with open(os.path.join(bin_dir, name), "w", newline="\n") as f:
                    f.write(body)
                os.chmod(os.path.join(bin_dir, name), 0o755)
            with open(os.path.join(d, "gradlew"), "w", newline="\n") as f:
                f.write(gradlew)
            os.chmod(os.path.join(d, "gradlew"), 0o755)
            env = dict(os.environ, PATH=bin_dir + os.pathsep + os.environ.get("PATH", ""), SETTLE_TRIES="1")
            done = subprocess.run(["sh", "-c", ui_script()], cwd=d, env=env, capture_output=True, text=True, timeout=60)
            with open(calls, encoding="utf-8") as f:
                return done.returncode, f.read().splitlines()

    def test_a_failing_test_still_fails_the_step(self):
        code, calls = self.run_step(gradle_exit=1)
        self.assertNotEqual(code, 0)
        self.assertEqual(1, sum(c.startswith("gradlew ") for c in calls), "the tests run once, never again")

    def test_passing_tests_pass_and_settle_first(self):
        code, calls = self.run_step(gradle_exit=0)
        self.assertEqual(code, 0)
        gradle = [i for i, c in enumerate(calls) if c.startswith("gradlew ")]
        self.assertEqual(1, len(gradle))
        self.assertIn("connectedDebugAndroidTest", calls[gradle[0]])
        settled = [i for i, c in enumerate(calls) if "wait-for-broadcast-idle" in c]
        self.assertTrue(settled and settled[0] < gradle[0], "the device settles before the tests")

    def test_a_settle_that_cant_reach_the_device_never_decides_the_step(self):
        self.assertEqual(self.run_step(gradle_exit=0, adb_works=False)[0], 0)
        self.assertNotEqual(self.run_step(gradle_exit=1, adb_works=False)[0], 0)

    def test_the_settle_never_runs_a_test(self):
        with open(SETTLE, encoding="utf-8") as f:
            settle = f.read()
        self.assertNotIn("gradlew", settle)
        self.assertNotIn("am instrument", settle)

    def test_the_ui_check_is_skipped_only_for_a_cancelled_run(self):
        text = workflow()
        job = text[text.index("\n  ui:\n"):]
        cond = re.search(r"\n    if: (.*)\n", job).group(1)
        self.assertIn("!cancelled()", cond)
        self.assertIn("always()", cond)
        self.assertIn('test "${{ needs.ui-shard.result }}" = success', job[:job.index("\n  release-start:")])

    def test_the_release_apk_start_runs_whenever_its_build_passed(self):
        # pc-pick is skipped on every push to main and on every pull request while PC_CI is off. A job whose `if` has no
        # status check is skipped when any job before it was, so release-start (and `release`, which needs it) would never
        # run on a merge that raised versionCode. It goes by release-build's own result, as release-build goes by `!cancelled()`.
        text = workflow()
        job = text[text.index("\n  release-start:\n"):]
        job = job[:job.index("\n  version:\n")]
        self.assertIn("\n    needs: release-build\n", job)
        cond = re.search(r"\n    if: (.*)\n", job).group(1)
        self.assertIn("!cancelled()", cond)
        self.assertIn("needs.release-build.result == 'success'", cond)
        release = text[text.index("\n  release:\n"):text.index("\n  wear-release:\n")]
        self.assertIn("needs.release-start.result == 'success'", release)


if __name__ == "__main__":
    unittest.main()
