"""Where ios.yml's jobs run. With CLOUD_MAC on, test runs on a cloud Mac runner made for it alone, by the one-time label
mac-label gives it (cloud-mac-<32 hex>), for what the cloud Mac's loop takes (a pull request from this repository's own
branches, a push to main, a dispatch on main, a release's included, so the release's tests build with the Xcode it ships
with). With CLOUD_MAC_UI on, ui-tests runs on a UI runner (a user logged in at the console) by its own cloud-mac-ui-<hex>. Everything else, a fork's pull request and every
job while its switch is off run on GitHub's `macos-26`. The release keeps its one-time label. No job builds with Xcode 26
any more (sdk-26 is retired). These tests pin that, so the routing can't drift silently."""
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
            " (github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main'))")
    UI_GATE = GATE.replace("vars.CLOUD_MAC == 'on'", "vars.CLOUD_MAC_UI == 'on'")
    OWN = GATE.replace("vars.CLOUD_MAC == 'on' && (", "(", 1)[1:-1]

    def label_step(self, text, name="mac-label"):
        lines = job(text, name)
        env = {}
        for line in lines:
            m = re.match(r"\s+(OWN|CLOUD_MAC|CLOUD_MAC_UI): (.*)$", line)
            if m:
                env[m.group(1)] = m.group(2)
        i = next(i for i, l in enumerate(lines) if l.strip() == "run: |")
        body = [l[10:] for l in lines[i + 1:] if l.startswith("          ")]
        return env, "\n".join(body)

    def run_label(self, text, own, ci, ui="off", name="mac-label", **extra):
        _, script = self.label_step(text, name)
        out = os.path.join(os.environ.get("TMPDIR", "/tmp"), "mac-label-out-%d" % os.getpid())
        open(out, "w").close()
        subprocess.run(["bash", "-c", script], check=True,
                       env={**os.environ, "OWN": own, "CLOUD_MAC": ci, "CLOUD_MAC_UI": ui, "GITHUB_OUTPUT": out, **extra})
        got = dict(l.split("=", 1) for l in open(out).read().split())
        os.remove(out)
        return got

    def test_each_cloud_mac_job_gets_its_own_label_only_for_this_repositorys_code(self):
        env, _ = self.label_step(self.text)
        self.assertEqual(env["OWN"], "${{ " + self.OWN + " }}")
        own = self.run_label(self.text, "true", "on", "on")
        self.assertRegex(own["ci"], r"^cloud-mac-[0-9a-f]{32}$")
        self.assertRegex(own["ui"], r"^cloud-mac-ui-[0-9a-f]{32}$")
        self.assertNotEqual(own["ci"], self.run_label(self.text, "true", "on")["ci"])  # a new label every run
        # The screenshots keep GitHub's macos-26 off a pull request (a push to main, a dispatch): only a pull request from
        # this repository may place them on a cloud Mac, through runner_pick.
        self.assertEqual(own["shots"], "macos-26")
        # A fork's pull request, a tag, another branch: macos-26 for all three, whatever the switches say. Switches off: macos-26.
        fork = {"ci": "macos-26", "ui": "macos-26", "shots": "macos-26"}
        self.assertEqual(self.run_label(self.text, "false", "on", "on"), fork)
        self.assertEqual(self.run_label(self.text, "false", "on", "on", EVENT="pull_request", RUN_TEST="true", RUN_SHOTS="true"), fork)
        self.assertEqual(self.run_label(self.text, "true", "off", "off"), fork)
        self.assertNotIn("secrets.", "\n".join(job(self.text, "mac-label")))
        self.assertEqual(runs_on(job(self.text, "mac-label")), "runs-on: ubuntu-latest")

    def test_ui_tests_run_on_the_ui_runner_only_with_its_switch(self):
        # 14 Dec: the cloud Mac's per-job CI user timed out waiting for the simulator's accessibility (run 49326312284).
        # The UI runner is a user logged in at the console; with CLOUD_MAC_UI off, GitHub's macos-26.
        self.assertEqual(runs_on(job(self.text, "ui-tests")), "runs-on: ${{ needs.mac-label.outputs.ui }}")
        self.assertIn("mac-label", "\n".join(job(self.text, "ui-tests")).split("if:")[0])
        # The job holds no signing and no secret: a release's UI tests may run there.
        self.assertNotIn("secrets.", "\n".join(job(self.text, "ui-tests")))

    def test_no_job_asks_for_ui_ax(self):
        self.assertNotIn("ui-ax", "\n".join(line for line in self.text.splitlines() if line.strip().startswith("runs-on:")))

    def test_unit_tests_run_on_the_cloud_mac_only_for_what_its_loop_takes(self):
        # A fork's pull request, a tag, another branch and CLOUD_MAC off: macos-26. A release dispatch's tests: the cloud Mac.
        self.assertEqual(runs_on(job(self.text, "test")), "runs-on: ${{ needs.mac-label.outputs.ci }}")
        self.assertIn("needs: [changes, mac-label]", "\n".join(job(self.text, "test")))

    def test_watch_and_ipad_run_on_githubs_macs(self):
        # 14 Dec: on the cloud Mac's one runner, a main push's test, ipad and watch took ~53 min in a row (run 49363364074).
        for name in ("watch", "ipad"):
            self.assertEqual(runs_on(job(self.text, name)), "runs-on: macos-26", name)
            comment = " ".join(l.strip().lstrip("#").strip() for l in job(self.text, name) if l.strip().startswith("#"))
            self.assertIn("one job at a time", comment, name)

    def test_the_screenshot_jobs_run_on_githubs_macs(self):
        # The store's watch shots are dispatch only: always GitHub's. The screenshots take mac-label's shots label, which is
        # macos-26 but on a pull request from this repository (test_each_cloud_mac_job…), and macos-26 if it's missing.
        self.assertEqual(runs_on(job(self.text, "watch-store-shots")), "runs-on: macos-26")
        self.assertEqual(runs_on(job(self.text, "screenshots")), "runs-on: ${{ needs.mac-label.outputs.shots || 'macos-26' }}")

    def test_no_other_job_asks_for_a_cloud_mac(self):
        # No job names a shared cloud Mac label any more; only test, ui-tests and the screenshots take mac-label's.
        for line in self.text.splitlines():
            if line.strip().startswith("runs-on:"):
                self.assertNotIn("cloud-mac-ci", line)
                self.assertNotIn("'cloud-mac-ui'", line)
        takers = sorted(n for n in ("test", "ui-tests", "watch", "ipad", "screenshots", "watch-store-shots")
                        if "mac-label.outputs" in runs_on(job(self.text, n)))
        self.assertEqual(takers, ["screenshots", "test", "ui-tests"])
        # The trigger is pull_request only, never pull_request_target (a fork's code with the repository's secrets).
        self.assertFalse(re.search(r"^\s*pull_request_target\s*:", self.text, re.M))

    def test_ios_k5_takes_the_cloud_mac_only_on_main_or_this_repositorys_pull_requests(self):
        # ios-k5.yml asks for cloud-mac-ci only where the loop takes it: a dispatch from another branch would make it HOLD.
        with open(os.path.join(os.path.dirname(WORKFLOW), "ios-k5.yml"), encoding="utf-8") as f:
            k5 = f.read()
        own = ("(github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name"
               " == github.repository) || ((github.event_name == 'push' || github.event_name == 'workflow_dispatch') &&"
               " github.ref == 'refs/heads/main')")
        self.assertEqual(runs_on(job(k5, "k5")), "runs-on: ${{ needs.mac-label.outputs.ci }}")
        env, _ = self.label_step(k5)
        self.assertEqual(env["OWN"], "${{ " + own + " }}")
        self.assertRegex(self.run_label(k5, "true", "on")["ci"], r"^cloud-mac-[0-9a-f]{32}$")
        self.assertEqual(self.run_label(k5, "false", "on"), {"ci": "macos-26"})
        self.assertEqual(self.run_label(k5, "true", "off"), {"ci": "macos-26"})

    def test_no_job_builds_with_xcode_26(self):
        # We ship with Xcode 27, and every check builds with it on our Macs: sdk-26 is retired.
        self.assertNotIn("\n  sdk-26:", self.text)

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
        # The release needs Xcode 27 and the signing keychain: with CLOUD_MAC on, its one-time label, as cloud-mac-label
        # decided it (the test below).
        self.assertEqual(runs_on(job(self.text, "testflight")), "runs-on: ${{ needs.cloud-mac-label.outputs.runner }}")

    def test_a_signing_job_runs_only_on_a_one_time_release_label(self):
        # The signing secrets must never reach a standing runner (cloud-mac-ci, cloud-mac-ui). In both workflows that
        # sign, cloud-mac-label decides testflight's runner once: it runs on every upload, checks any label given and
        # requires one with CLOUD_MAC on, and testflight runs only when it succeeded, on its output alone. CLOUD_MAC can
        # change while a release runs, so testflight reads neither it nor the label itself.
        with open(os.path.join(os.path.dirname(WORKFLOW), "mac-testflight.yml"), encoding="utf-8") as f:
            mac = f.read()
        for name, text in (("ios.yml", self.text), ("mac-testflight.yml", mac)):
            release = job(text, "testflight")
            self.assertEqual(runs_on(release), "runs-on: ${{ needs.cloud-mac-label.outputs.runner }}", name)
            body = "\n".join(release)
            self.assertNotIn("vars.CLOUD_MAC", body, name)
            self.assertNotIn("inputs.cloud_mac_label", body, name)
            needs = next(l.strip() for l in release if l.strip().startswith("needs:"))
            self.assertIn("cloud-mac-label", needs, name)
            self.assertIn("needs.cloud-mac-label.result == 'success'", body, name)
            self.assertNotIn("needs.cloud-mac-label.result != 'failure'", body, name)
            label = job(text, "cloud-mac-label")
            check = "\n".join(label)
            # Never skipped for an upload: its condition doesn't hang on the variable.
            cond = next((l.strip() for l in label if l.strip().startswith("if:")), "")
            self.assertNotIn("vars.CLOUD_MAC", cond, name)
            self.assertIn('[ -n "$LABEL" ] || [ "$CLOUD_MAC" = "on" ]', check, name)
            pattern = re.search(r'\[\[ "\$LABEL" =~ (\S+) \]\]', check)
            self.assertIsNotNone(pattern, name)
            regex = re.compile(pattern.group(1))
            for bad in ("cloud-mac-ui", "cloud-mac-ci", "macos-26", "release-", "release-xyz0000000000000000", ""):
                self.assertIsNone(regex.fullmatch(bad), (name, bad))
            self.assertIsNotNone(regex.fullmatch("release-" + "0123456789abcdef" * 2), name)
            # Exactly the starter's 32 hex (openssl rand -hex 16): a shorter or longer label is refused.
            for wrong in ("release-" + "0" * 16, "release-" + "0" * 31, "release-" + "0" * 33, "release-" + "0" * 64):
                self.assertIsNone(regex.fullmatch(wrong), (name, wrong))
            self.assertIn('echo "runner=$LABEL"', check, name)
            self.assertIn('echo "runner=macos-26"', check, name)
            # The label given decides, not the variable: the release chain registers its runner after the dispatch.
            self.assertIn('if [ -n "$LABEL" ]; then echo "runner=$LABEL"', check, name)
            self.assertNotIn('if [ "$CLOUD_MAC" = "on" ]; then echo "runner=', check, name)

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
