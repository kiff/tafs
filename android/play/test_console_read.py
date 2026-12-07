"""The console read before a release's merge (play/console_read.py): each condition refuses on its own, and only a valid read counts."""
import datetime
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import console_read  # noqa: E402

NOW = datetime.datetime(2026, 12, 7, 3, 0, tzinfo=datetime.timezone.utc)
READERS = {"reader-a"}


def comment(body="Play Console clear for versionCode 179", login="reader-a", at="2026-12-07T02:30:00Z", edited=None):
    return {"user": {"login": login}, "body": body, "created_at": at, "updated_at": edited or at}


class ConsoleRead(unittest.TestCase):
    def decide(self, comments, readers=READERS, code=179):
        return console_read.decide(comments, readers, code, NOW)

    def test_a_valid_read_counts(self):
        ok, said = self.decide([comment()])
        self.assertTrue(ok)
        self.assertIn("reader-a", said)

    def test_a_note_after_the_sentence_still_counts(self):
        self.assertTrue(self.decide([comment("Play Console clear for versionCode 179\nPublishing overview: nothing waiting.")])[0])

    def test_no_readers_named_counts_no_one(self):
        ok, why = self.decide([comment()], readers=set())
        self.assertFalse(ok)
        self.assertIn("names no one", why)

    def test_a_login_not_named_doesnt_count(self):
        ok, why = self.decide([comment(login="someone-else")])
        self.assertFalse(ok)
        self.assertIn("isn't named", why)

    def test_another_version_doesnt_count(self):
        ok, why = self.decide([comment("Play Console clear for versionCode 178")])
        self.assertFalse(ok)
        self.assertIn("178", why)

    def test_other_words_dont_count(self):
        for body in ["play console clear for versionCode 179", "Play Console clear for versionCode 179.", "Console clear, 179",
                     "I think Play Console clear for versionCode 179", ""]:
            self.assertFalse(self.decide([comment(body)])[0], body)

    def test_an_edited_read_doesnt_count(self):
        ok, why = self.decide([comment(edited="2026-12-07T02:40:00Z")])
        self.assertFalse(ok)
        self.assertIn("edited", why)

    def test_a_read_older_than_two_hours_doesnt_count(self):
        ok, why = self.decide([comment(at="2026-12-07T00:59:00Z")])
        self.assertFalse(ok)
        self.assertIn("older than 2 hours", why)

    def test_a_read_dated_after_now_doesnt_count(self):
        self.assertFalse(self.decide([comment(at="2026-12-07T03:05:00Z")])[0])

    def test_a_valid_read_among_others_counts(self):
        self.assertTrue(self.decide([comment(login="someone-else", at="2026-12-07T02:50:00Z"), comment(),
                                     comment("Play Console clear for versionCode 178", at="2026-12-07T02:55:00Z")])[0])

    def test_readers_split_on_commas_and_spaces(self):
        self.assertEqual(console_read.readers(" reader-a, reader-b  reader-c\n"), {"reader-a", "reader-b", "reader-c"})
        self.assertEqual(console_read.readers(""), set())

    def test_no_comments_doesnt_count(self):
        self.assertFalse(self.decide([])[0])


if __name__ == "__main__":
    unittest.main()
