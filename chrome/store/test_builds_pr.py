"""builds_pr.py, against a fake GitHub API: the pull request is opened only for a line planque doesn't list, never
twice, and with the line written as the packing printed it."""

import base64
import os
import unittest
from unittest import mock

import builds_pr

LINE = "fb00e17e05fa1fec0d36fa0b11e1cd905f66dd3fe175d481251291c2c9a3818b 0.2.42 screenshots look full"
LIST = "# the list\nd0307da92dbd4afc01365f60de2d76995b3b02766bf1c67a82e8b664114752d3 0.2.41 screenshots look\n"


class FakeAPI:
    def __init__(self, text=LIST, branch_there=False, fail=None):
        self.text, self.branch_there, self.fail, self.calls = text, branch_there, fail or {}, []

    def __call__(self, method, path, body=None):
        self.calls.append((method, path, body))
        key = (method, path.split("?")[0])
        if key in self.fail:
            return self.fail[key], None
        if method == "GET" and path.startswith("/repos/kiff/planque/contents/"):
            return 200, {"content": base64.b64encode(self.text.encode()).decode(), "sha": "filesha"}
        if method == "GET" and path.endswith("/git/ref/heads/main"):
            return 200, {"object": {"sha": "mainsha"}}
        if method == "GET" and "/git/ref/heads/" in path:
            return (200, {}) if self.branch_there else (404, None)
        if method == "POST" and path.endswith("/git/refs"):
            return 201, {}
        if method == "PUT":
            return 201, {}
        if method == "POST" and path.endswith("/pulls"):
            return 201, {"html_url": "https://github.com/kiff/planque/pull/1"}
        return 500, None

    def written(self):
        put = [b for m, _, b in self.calls if m == "PUT"]
        return base64.b64decode(put[0]["content"]).decode() if put else None


def quiet(*_):
    pass


class BuildsPR(unittest.TestCase):
    def test_a_new_line_is_added_on_its_own_branch_and_proposed(self):
        api = FakeAPI()
        self.assertEqual(builds_pr.run(api, LINE, "0.2.42", "c7d0d95", out=quiet), 0)
        self.assertEqual(api.written(), LIST + LINE + "\n")
        ref = [b for m, p, b in api.calls if m == "POST" and p.endswith("/git/refs")][0]
        self.assertEqual(ref, {"ref": "refs/heads/chrome-builds-0.2.42", "sha": "mainsha"})
        pr = [b for m, p, b in api.calls if m == "POST" and p.endswith("/pulls")][0]
        self.assertEqual((pr["head"], pr["base"]), ("chrome-builds-0.2.42", "main"))
        self.assertIn(LINE, pr["body"])
        self.assertIn("kiff/tafs@c7d0d95", pr["body"])
        for needed in ("Graph: ", "Docs: ", "At 10,000 users"):
            self.assertIn(needed, pr["body"])

    def test_a_listed_line_opens_nothing(self):
        api = FakeAPI(text=LIST + "  " + LINE.replace(" ", "  ") + "\n")
        self.assertEqual(builds_pr.run(api, LINE, "0.2.42", "c7d0d95", out=quiet), 0)
        self.assertEqual([m for m, _, _ in api.calls], ["GET"])

    def test_a_commented_out_line_isnt_listed(self):
        api = FakeAPI(text=LIST + "# " + LINE + "\n")
        self.assertEqual(builds_pr.run(api, LINE, "0.2.42", "c7d0d95", out=quiet), 0)
        self.assertIsNotNone(api.written())

    def test_a_branch_already_there_opens_nothing_again(self):
        api = FakeAPI(branch_there=True)
        self.assertEqual(builds_pr.run(api, LINE, "0.2.42", "c7d0d95", out=quiet), 0)
        self.assertIsNone(api.written())
        self.assertFalse([1 for m, _, _ in api.calls if m == "POST"])

    def test_another_line_for_the_same_version_still_proposes_this_one(self):
        other = LINE.replace("fb00e17e", "aaaaaaaa")
        api = FakeAPI(text=LIST + other + "\n")
        self.assertEqual(builds_pr.run(api, LINE, "0.2.42", "c7d0d95", out=quiet), 0)
        self.assertTrue(api.written().endswith(other + "\n" + LINE + "\n"))

    def test_a_list_with_no_last_newline_keeps_its_lines_apart(self):
        api = FakeAPI(text=LIST.rstrip("\n"))
        builds_pr.run(api, LINE, "0.2.42", "c7d0d95", out=quiet)
        self.assertEqual(api.written(), LIST + LINE + "\n")

    def test_each_refusal_fails_the_run(self):
        for key in [
            ("GET", "/repos/kiff/planque/contents/deploy/chrome-builds.txt"),
            ("GET", "/repos/kiff/planque/git/ref/heads/main"),
            ("POST", "/repos/kiff/planque/git/refs"),
            ("PUT", "/repos/kiff/planque/contents/deploy/chrome-builds.txt"),
            ("POST", "/repos/kiff/planque/pulls"),
        ]:
            with self.subTest(key=key):
                self.assertEqual(builds_pr.run(FakeAPI(fail={key: 403}), LINE, "0.2.42", "c7d0d95", out=quiet), 1)


class Main(unittest.TestCase):
    def env(self, **kw):
        base = {"LINE": LINE, "VERSION": "0.2.42", "COMMIT": "c7d0d95"}
        base.update(kw)
        return mock.patch.dict(os.environ, base, clear=True)

    def test_no_token_opens_nothing_and_says_so(self):
        with self.env(), mock.patch.object(builds_pr, "run") as run, mock.patch("builtins.print") as p:
            self.assertEqual(builds_pr.main(), 0)
        run.assert_not_called()
        self.assertIn("no PLANQUE_BUILDS_TOKEN", p.call_args[0][0])

    def test_a_line_for_another_version_is_refused(self):
        with self.env(VERSION="0.2.43", PLANQUE_BUILDS_TOKEN="t"), mock.patch.object(builds_pr, "run") as run, mock.patch("builtins.print"):
            self.assertEqual(builds_pr.main(), 1)
        run.assert_not_called()


if __name__ == "__main__":
    unittest.main()
