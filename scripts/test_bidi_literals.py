"""scripts/bidi_literals.py: a raw direction control in code fails, its escape passes, and words keep theirs."""

import os
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(__file__))
import bidi_literals  # noqa: E402

SCRIPT = os.path.join(os.path.dirname(__file__), "bidi_literals.py")


class BidiLiterals(unittest.TestCase):
    def test_every_control_is_found_where_it_is(self):
        for c in [*range(0x202A, 0x202F), *range(0x2066, 0x206A)]:
            self.assertEqual(bidi_literals.found(f"ok\nab{chr(c)}c"), [(2, 3, f"U+{c:04X}")])

    def test_escapes_and_other_marks_pass(self):
        # The escapes as each language writes them, and the marks this check isn't about (LRM, RLM, ALM).
        self.assertEqual(bidi_literals.found('"a\\u202Eb" "\\u{2066}" /[\\u202A-\\u202E]/ \u200E\u200F\u061C'), [])

    def test_words_and_resources_are_allowed(self):
        for path in ["app/strings/ar/sample.json", "android/app/src/main/res/values-he/strings.xml",
                     "android/app/src/main/res/values/strings.xml", "ios/Tafs/Localizable.xcstrings"]:
            self.assertTrue(bidi_literals.allowed(path), path)
        for path in ["android/app/src/main/kotlin/bot/tafs/app/files/FilesModel.kt", "chrome/src/hand.js",
                     "runtime/src/cloud/doors/api.ts", "ios/TafsTests/DirectionCharacterTests.swift",
                     "app/strings.py", "android/app/src/main/res/values-he/other.xml"]:
            self.assertFalse(bidi_literals.allowed(path), path)

    def test_a_planted_control_fails_the_script(self):
        with tempfile.NamedTemporaryFile("w", suffix=".kt", delete=False, encoding="utf-8") as f:
            f.write('val name = "report\u202Efdp.exe"\n')  # the raw control, planted at run time
        try:
            run = subprocess.run([sys.executable, SCRIPT, "--file", f.name], capture_output=True, text=True)
            self.assertEqual(run.returncode, 1, run.stdout)
            self.assertIn(":1:19: U+202E", run.stdout)
        finally:
            os.unlink(f.name)

    def test_its_escape_passes(self):
        with tempfile.NamedTemporaryFile("w", suffix=".kt", delete=False, encoding="utf-8") as f:
            f.write('val name = "report\\u202Efdp.exe"\n')
        try:
            run = subprocess.run([sys.executable, SCRIPT, "--file", f.name], capture_output=True, text=True)
            self.assertEqual((run.returncode, run.stdout.strip()), (0, "clean"))
        finally:
            os.unlink(f.name)


if __name__ == "__main__":
    unittest.main()
