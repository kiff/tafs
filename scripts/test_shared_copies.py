"""What passes and what fails when a file that two repositories keep differs, and that the list names files that are here."""

import os
import unittest

import shared_copies as s

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class Verdict(unittest.TestCase):
    def test_each_way_two_copies_can_stand(self):
        for name, args, want in [
            ("main, alike", (b"a", b"a"), True),
            ("main, one byte apart", (b"a", b"a\n"), False),
            ("main, partner unread", (b"a", None), False),
            ("main, both missing", (None, None), False),
            ("main, ours missing", (None, b"a"), False),
            ("a pull request that touches nothing", (b"a", b"a", b"a", True), True),
            ("the pair's first half", (b"b", b"a", b"a", True), True),
            ("the pair's second half", (b"b", b"b", b"a", True), True),
            ("the halves differ", (b"b", b"c", b"a", True), False),
            ("the mains drifted, untouched here", (b"a", b"c", b"a", True), True),
            ("the mains drifted, and changed here", (b"b", b"c", b"a", True), False),
            ("the file taken away here", (None, b"a", b"a", True), False),
            ("a new file its partner has", (b"b", b"b", None, True), True),
            ("a new file its partner lacks", (b"b", None, None, True), False),
        ]:
            with self.subTest(name):
                self.assertIs(s.verdict(*args)[0], want)

    def test_the_list_names_files_that_are_here_once_each(self):
        ours = [o for o, _, _ in s.SHARED]
        self.assertEqual(len(ours), len(set(ours)))
        for o in ours:
            self.assertTrue(os.path.isfile(os.path.join(ROOT, o)), o)


if __name__ == "__main__":
    unittest.main()
