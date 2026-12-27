"""store_state.py: each store read now, else kept as it was; nothing that isn't plain."""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import store_state as s  # noqa: E402

NOW = "2026-12-12T00:40:00Z"
BEFORE = "2026-12-11T23:40:00Z"
PLAY = {"phone": {"live": True, "version": "1.2.6"}, "wear": {"live": True, "version": "0.4.12"}, "countries": 110}
APPLE = {"iphone": {"live": True, "version": "1.3"}, "mac": {"live": True, "version": "1.3"}}


class StoreState(unittest.TestCase):
    def test_both_read_now(self):
        out = s.merge(None, APPLE, PLAY, NOW)
        self.assertEqual(out["version"], 1)
        self.assertEqual(out["play"], {"read_at": NOW, **PLAY})
        self.assertEqual(out["app_store"], {"read_at": NOW, **APPLE})

    def test_a_store_not_read_keeps_what_it_said_and_when(self):
        last = s.merge(None, APPLE, PLAY, BEFORE)
        out = s.merge(last, {"iphone": {"live": True, "version": "1.3.1"}, "mac": APPLE["mac"]}, None, NOW)
        self.assertEqual(out["play"], last["play"])
        self.assertEqual(out["play"]["read_at"], BEFORE)
        self.assertEqual(out["app_store"]["iphone"], {"live": True, "version": "1.3.1"})
        self.assertEqual(out["read_at"], NOW)

    def test_no_file_until_both_stores_were_read_once(self):
        with self.assertRaises(ValueError):
            s.merge(None, APPLE, None, NOW)
        with self.assertRaises(ValueError):
            s.merge(None, None, PLAY, NOW)

    def test_what_isnt_plain_is_refused(self):
        for bad in (
            {**PLAY, "countries": 0},
            {**PLAY, "countries": True},
            {**PLAY, "countries": 400},
            {**PLAY, "wear": {"live": True}},
            {**PLAY, "wear": {"live": "yes"}},
            {**PLAY, "phone": {"live": True, "version": "<b>"}},
            {**PLAY, "phone": {"live": False}},
        ):
            with self.assertRaises(ValueError, msg=bad):
                s.merge(None, APPLE, bad, NOW)
        with self.assertRaises(ValueError):
            s.merge(None, APPLE, PLAY, "now")

    def test_the_version_that_waits_is_said_and_kept_while_its_store_isnt_read(self):
        apple = {"iphone": {"live": True, "version": "1.3.1", "next": {"version": "1.3.5", "state": "approved", "build": 7}},
                 "mac": {"live": False, "next": {"version": "1.0", "state": "in_review"}}}
        first = s.merge(None, apple, PLAY, BEFORE)
        self.assertEqual(first["app_store"]["iphone"],
                         {"live": True, "version": "1.3.1", "next": {"version": "1.3.5", "state": "approved"}})
        self.assertEqual(first["app_store"]["mac"], {"live": False, "next": {"version": "1.0", "state": "in_review"}})
        self.assertEqual(s.merge(first, None, PLAY, NOW)["app_store"], first["app_store"])
        # Released since: the next read says nothing of it.
        self.assertNotIn("next", s.merge(first, APPLE, PLAY, NOW)["app_store"]["iphone"])

    def test_a_next_version_that_isnt_plain_is_refused(self):
        for bad in ("1.3.5", {"version": "1.3.5"}, {"version": "<b>", "state": "approved"}, {"version": "1.3.5", "state": "Approved!"}):
            with self.assertRaises(ValueError, msg=bad):
                s.merge(None, {**APPLE, "iphone": {**APPLE["iphone"], "next": bad}}, PLAY, NOW)

    def test_an_app_not_live_carries_no_version(self):
        out = s.merge(None, {"iphone": {"live": False, "version": "1.4"}, "mac": APPLE["mac"]}, PLAY, NOW)
        self.assertEqual(out["app_store"]["iphone"], {"live": False})


if __name__ == "__main__":
    unittest.main()
