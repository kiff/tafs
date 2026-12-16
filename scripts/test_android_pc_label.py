"""Where android.yml's release-build runs. With PC_CI on, and only for a pull request from this repository's own branch
that a person opened, it runs on a PC runner made for it alone, by the one-time label pc-label gives it (pc-ci-<32 hex>).
Everything else, a fork's pull request, Dependabot's, a push and every run while PC_CI is off, runs on GitHub's
`ubuntu-latest`. No job asks for the bare `pc-ci` label, so a fork's own copy of the file has no standing runner to name.
These tests pin that, so the routing can't drift silently."""
import os
import re
import subprocess
import unittest

WORKFLOW = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".github", "workflows", "android.yml")


def job(text, name):
    """The lines of one job, from its key to the next job's."""
    lines = text.splitlines()
    start = next(i for i, line in enumerate(lines) if line == f"  {name}:")
    end = next((i for i in range(start + 1, len(lines)) if re.match(r"^  [A-Za-z0-9_-]+:$", lines[i])), len(lines))
    return lines[start:end]


def runs_on(lines):
    return next(line.strip() for line in lines if line.strip().startswith("runs-on:"))


class ReleaseBuildOnThePCByItsOwnLabel(unittest.TestCase):
    def setUp(self):
        with open(WORKFLOW, encoding="utf-8") as f:
            self.text = f.read()

    def run_label(self, own, pc):
        lines = job(self.text, "pc-label")
        i = next(i for i, l in enumerate(lines) if l.strip() == "run: |")
        script = "\n".join(l[10:] for l in lines[i + 1:] if l.startswith("          "))
        out = os.path.join(os.environ.get("TMPDIR", "/tmp"), "pc-label-out-%d" % os.getpid())
        open(out, "w").close()
        subprocess.run(["bash", "-c", script], check=True, env={**os.environ, "OWN": own, "PC_CI": pc, "GITHUB_OUTPUT": out})
        with open(out, encoding="utf-8") as f:
            got = dict(l.split("=", 1) for l in f.read().split())
        os.remove(out)
        return got

    def test_a_one_time_label_only_for_this_repositorys_own_pull_requests_with_pc_ci_on(self):
        for _ in range(3):
            got = self.run_label("true", "on")["runner"]
            self.assertRegex(got, r"^pc-ci-[0-9a-f]{32}$")
        self.assertNotEqual(self.run_label("true", "on")["runner"], self.run_label("true", "on")["runner"])
        for own, pc in (("false", "on"), ("true", "off"), ("true", ""), ("false", "off")):
            self.assertEqual(self.run_label(own, pc), {"runner": "ubuntu-latest"}, (own, pc))

    def test_the_label_job_is_this_repositorys_own_pull_request_by_a_person(self):
        lines = "\n".join(job(self.text, "pc-label"))
        self.assertIn("github.event_name == 'pull_request'", lines)
        self.assertIn("github.event.pull_request.head.repo.full_name == github.repository", lines)
        self.assertIn("github.event.pull_request.user.login != 'dependabot[bot]'", lines)
        self.assertIn("PC_CI: ${{ vars.PC_CI }}", lines)
        self.assertNotIn("secrets.", lines)
        self.assertEqual(runs_on(job(self.text, "pc-label")), "runs-on: ubuntu-latest")

    def test_the_label_job_runs_in_the_workspace_not_the_unchecked_out_android_folder(self):
        # It checks nothing out, so the workflow's default `working-directory: android` doesn't exist there (run 49877912916).
        lines = job(self.text, "pc-label")
        self.assertFalse(any("actions/checkout" in l for l in lines))
        i = next(i for i, l in enumerate(lines) if l.strip() == "defaults:")
        self.assertEqual([l.strip() for l in lines[i + 1:i + 3]], ["run:", "working-directory: ."])

    def test_release_build_takes_its_runner_from_the_label_job(self):
        lines = job(self.text, "release-build")
        self.assertEqual(runs_on(lines), "runs-on: ${{ needs.pc-label.outputs.runner }}")
        head = "\n".join(lines).split("steps:")[0]
        self.assertIn("pc-label", head.split("runs-on:")[0])
        self.assertIn("needs.pc-label.result == 'success'", head)

    def test_no_job_asks_for_the_bare_pc_ci_label(self):
        self.assertNotRegex(self.text, r"""["']pc-ci["']""")
        self.assertNotIn('"self-hosted","pc-ci"', self.text)


if __name__ == "__main__":
    unittest.main()
