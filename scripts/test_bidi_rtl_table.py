"""scripts/bidi_rtl_table.py reads DerivedBidiClass.txt as Unicode means it: @missing defaults first, each over the ones
before it, then each code point's own line over them. Run from the repository's root: python3 -m unittest scripts/test_bidi_rtl_table.py"""

import json
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bidi_rtl_table as t  # noqa: E402


class TheTable(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with open(t.PATH, encoding="utf-8") as f:
            kept = json.load(f)
        cls.version = kept["unicode"]
        cls.points = t.points(kept["ranges"])

    def test_a_code_point_not_yet_assigned_in_a_right_to_left_block_is_in_it(self):
        # Nothing is assigned to these in 15.1: U+05C8 (Hebrew), U+07BB (@missing R), U+10D3A (Hanifi Rohingya, AL), and two more.
        for cp in (0x05C8, 0x07BB, 0x10D3A, 0x1EC70, 0x1EFFF):
            self.assertIn(cp, self.points, f"U+{cp:04X}")

    def test_a_default_or_its_own_line_that_isnt_r_or_al_stays_out(self):
        # Latin, an unassigned currency sign (@missing ET), a noncharacter, and Arabic digits (AN) inside the Arabic block.
        for cp in (0x0041, 0x20C1, 0xFFFF, 0x0660, 0x0669, 0x10FFFF):
            self.assertNotIn(cp, self.points, f"U+{cp:04X}")

    def test_the_marks_classes_are_kept_as_unicode_gives_them(self):
        # U+200F is R and U+061C AL; the rule leaves them out, not the table.
        self.assertIn(0x200F, self.points)
        self.assertIn(0x061C, self.points)

    def test_the_tables_version_is_the_files(self):
        self.assertEqual(self.version, t.ucd()[0])


class TheReading(unittest.TestCase):
    def read(self, body: str) -> bytearray:
        with tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False, encoding="utf-8") as f:
            f.write("# DerivedBidiClass-99.0.0.txt\n" + body)
        try:
            v, rtl = t.ucd(f.name)
        finally:
            os.unlink(f.name)
        self.assertEqual(v, "99.0.0")
        return rtl

    def test_a_later_default_wins_over_an_earlier_one_and_a_code_points_own_line_over_both(self):
        rtl = self.read(
            "# @missing: 0000..10FFFF; Left_To_Right\n"
            "# @missing: 0590..05FF; Right_To_Left\n"
            "05D0..05D1   ; R # Lo\n"
            "05F0         ; L # (a test's own line over the default)\n"
        )
        self.assertEqual([rtl[0x0041], rtl[0x0590], rtl[0x05D0], rtl[0x05F0], rtl[0x05FF], rtl[0x0600]], [0, 1, 1, 0, 1, 0])

    def test_a_default_below_its_own_lines_in_the_file_still_comes_first(self):
        rtl = self.read("0600 ; AN # x\n# @missing: 0600..06FF; Arabic_Letter\n")
        self.assertEqual([rtl[0x0600], rtl[0x0601]], [0, 1])

    def test_a_file_with_no_version_is_refused(self):
        with tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False, encoding="utf-8") as f:
            f.write("# something else\n")
        try:
            with self.assertRaises(SystemExit):
                t.ucd(f.name)
        finally:
            os.unlink(f.name)


if __name__ == "__main__":
    unittest.main()
