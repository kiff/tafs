"""workflow_pipes.py: a step that pipes into tee runs with pipefail, and the repository's workflows all do."""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import workflow_pipes as w  # noqa: E402

HEAD = "name: x\non: push\n"


def job(steps, defaults=""):
    return HEAD + "jobs:\n  a:\n    runs-on: ubuntu-latest\n" + defaults + "    steps:\n" + steps


class WorkflowPipes(unittest.TestCase):
    def test_a_tee_with_no_shell_is_found_inline_and_in_a_block(self):
        text = job("      - run: reader | tee -a out\n"
                   "      - name: b\n        run: |\n          echo one\n          reader | tee out\n")
        self.assertEqual([n for n, _ in w.unguarded(text)], [7, 9])

    def test_set_pipefail_in_the_script_guards_it(self):
        text = job("      - name: b\n        run: |\n          set -euo pipefail\n          reader | tee out\n")
        self.assertEqual(w.unguarded(text), [])

    def test_the_steps_own_shell_bash_guards_it_and_another_shell_does_not(self):
        text = job("      - name: b\n        shell: bash\n        run: reader | tee out\n"
                   "      - name: c\n        run: reader | tee out\n        shell: sh\n")
        self.assertEqual([n for n, _ in w.unguarded(text)], [11])

    def test_the_jobs_defaults_guard_it(self):
        text = job("      - run: reader | tee out\n", defaults="    defaults:\n      run:\n        shell: bash\n        working-directory: x\n")
        self.assertEqual(w.unguarded(text), [])

    def test_a_defaults_working_directory_alone_does_not(self):
        text = job("      - run: reader | tee out\n", defaults="    defaults:\n      run:\n        working-directory: x\n")
        self.assertEqual(len(w.unguarded(text)), 1)

    def test_the_workflows_defaults_guard_every_job(self):
        text = HEAD + "defaults:\n  run:\n    shell: bash\n" + "jobs:\n  a:\n    steps:\n      - run: reader | tee out\n"
        self.assertEqual(w.unguarded(text), [])

    def test_another_jobs_defaults_do_not(self):
        text = (HEAD + "jobs:\n  a:\n    defaults:\n      run:\n        shell: bash\n    steps:\n      - run: echo\n"
                "  b:\n    steps:\n      - run: reader | tee out\n")
        self.assertEqual([n for n, _ in w.unguarded(text)], [12])

    def test_a_pipe_into_something_else_is_left_alone(self):
        self.assertEqual(w.unguarded(job("      - run: reader | grep x\n")), [])

    def test_the_repositorys_workflows_pass(self):
        # A workflow added or changed with an unguarded tee fails here, before its run shows a failed step as green.
        bad = []
        for name in sorted(os.listdir(w.WORKFLOWS)):
            if name.endswith((".yml", ".yaml")):
                with open(os.path.join(w.WORKFLOWS, name), encoding="utf-8") as f:
                    bad += [f"{name}:{n}" for n, _ in w.unguarded(f.read())]
        self.assertEqual(bad, [])


if __name__ == "__main__":
    unittest.main()
