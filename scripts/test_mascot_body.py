"""vectors/mascot-motion.json's body is what scripts/mascot_body.py writes, and its stills are there to move."""
import json
import pathlib
import struct
import subprocess
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import mascot_body  # noqa: E402


class TheMascotsBodyMotion(unittest.TestCase):
    def test_the_file_is_what_the_functions_write(self):
        spec = json.loads((ROOT / "vectors" / "mascot-motion.json").read_text())
        self.assertEqual(spec["body"], mascot_body.body())
        run = subprocess.run([sys.executable, str(ROOT / "scripts" / "mascot_body.py"), "--check"], capture_output=True, text=True)
        self.assertEqual(run.returncode, 0, run.stderr)

    def test_every_state_has_a_still_a_pivot_and_samples_over_its_loop(self):
        body = mascot_body.body()
        self.assertEqual(set(body["states"]), {"idle", "calling", "working", "needs_you", "success"})
        for state, m in body["states"].items():
            with self.subTest(state=state):
                path = ROOT / body["stills"][state]
                with open(path, "rb") as f:
                    head = f.read(26)
                # PNG, 512 x 512, RGBA (colour type 6): a transparent still the apps draw at any size.
                self.assertEqual(head[:8], b"\x89PNG\r\n\x1a\n")
                self.assertEqual(struct.unpack(">II", head[16:24]), (512, 512))
                self.assertEqual(head[25], 6)
                self.assertTrue(all(0 < v < 1 for v in m["pivot"]))
                times = [s[0] for s in m["samples"]]
                self.assertEqual(times[0], 0)
                self.assertEqual(times[-1], m["loop_ms"])
                for t, dx, dy, sx, sy, rot in m["samples"]:
                    # Small, cute moves: never more than an eighth of its width, a 12% squash, or 0.15 rad.
                    self.assertLessEqual(max(abs(dx), abs(dy)), 0.125)
                    self.assertTrue(0.88 <= sx <= 1.12 and 0.88 <= sy <= 1.12)
                    self.assertLessEqual(abs(rot), 0.15)

    def test_each_state_starts_at_rest_and_idle_settles_on_it(self):
        rest = [0, 0, 1, 1, 0]
        for state, (fn, *_rest) in mascot_body.MOTIONS.items():
            with self.subTest(state=state):
                self.assertEqual([round(v, 9) + 0.0 for v in fn(0)], rest)
        # idle_settle_loops (3) breaths of 3.2 s end exactly at rest, so Idle shows its still with no jump.
        self.assertEqual([round(v, 9) + 0.0 for v in mascot_body.idle(9.6)], rest)
        # Success's one loop ends at rest too, before it shows its still.
        self.assertEqual([round(v, 9) + 0.0 for v in mascot_body.success(1.999999)], rest)

    def test_a_motion_changed_without_its_samples_fails_the_check(self):
        spec = json.loads((ROOT / "vectors" / "mascot-motion.json").read_text())
        spec["body"]["states"]["working"]["samples"][1][1] += 0.01
        self.assertNotEqual(spec["body"], mascot_body.body())


if __name__ == "__main__":
    unittest.main()
