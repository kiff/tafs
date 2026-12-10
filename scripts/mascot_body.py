#!/usr/bin/env python3
"""The mascot's body motion: each state's still moved at the screen's own rate, the samples every app's test checks.

Each state's motion is a function of time: [dx, dy, sx, sy, rot]. dx and dy are fractions of the drawn still's width d
(y down, so a negative dy is up); sx and sy scale about the state's pivot (the bottom centre of its body, as fractions
of the still's width and height); rot is radians, clockwise, about the same pivot. An app draws the still at d, moves
it by (dx x d, dy x d), then scales and turns it about the pivot, every frame its screen draws (60 to 120 a second).

  python3 scripts/mascot_body.py           # writes "body" into vectors/mascot-motion.json
  python3 scripts/mascot_body.py --check   # fails when the file's body isn't what this writes

docs/brand/mascot/motion.html runs the same functions, for a look.
"""
import json
import math
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
SPEC = ROOT / "vectors" / "mascot-motion.json"
U = 1024  # the drawings' own width, in which the amplitudes below were set


def bump(q):
    return math.sin(q * math.pi)


def idle(s):
    # From rest and back to it each 3.2 s breath: idle_settle_loops (3) breaths end exactly on the still.
    b = math.sin(s * 2 * math.pi / 3.2)
    return [0, -8 * (1 - math.cos(s * 2 * math.pi / 3.2)) / U, 1 + 0.015 * b, 1 - 0.015 * b, 0.02 * math.sin(s * 2 * math.pi / 6.4)]


def calling(s):
    h = bump((s % 1.2) / 1.2)
    return [0, -26 * h / U, 1 - 0.03 * h, 1 + 0.03 * h, 0.05 * math.sin(s * 2 * math.pi / 2.4)]


def working(s):
    w = math.sin(s * 2 * math.pi / 0.7)
    return [8 * w / U, 0, 1, 1, 0.07 * w]


def needs_you(s):
    p = (s % 1.6) / 1.6
    dy, sx, sy = 0.0, 1.0, 1.0
    if p < 0.12:  # crouch
        k = bump(p / 0.12)
        sx, sy = 1 + 0.06 * k, 1 - 0.06 * k
    elif p < 0.5:  # hop
        k = bump((p - 0.12) / 0.38)
        dy, sx, sy = -60 * k / U, 1 - 0.03 * k, 1 + 0.03 * k
    elif p < 0.6:  # land
        k = bump((p - 0.5) / 0.1)
        sx, sy = 1 + 0.05 * k, 1 - 0.05 * k
    return [0, dy, sx, sy, 0]


def success(s):
    p = (s % 2) / 2
    dy, sx, sy, rot = 0.0, 1.0, 1.0, 0.0
    if p < 0.1:  # crouch
        k = bump(p / 0.1)
        sx, sy = 1 + 0.08 * k, 1 - 0.08 * k
    elif p < 0.55:  # jump, with a twist each way
        q = (p - 0.1) / 0.45
        k = bump(q)
        dy, sx, sy, rot = -120 * k / U, 1 - 0.05 * k, 1 + 0.05 * k, 0.12 * math.sin(q * 2 * math.pi)
    elif p < 0.68:  # squish on landing
        k = bump((p - 0.55) / 0.13)
        sx, sy = 1 + 0.1 * k, 1 - 0.1 * k
    return [0, dy, sx, sy, rot]


MOTIONS = {
    "idle": (idle, [478, 857], 6400, "breathes (a 1.5% squash and stretch every 3.2 s), floats up to 16/1024 of its width and back with each breath, and sways 0.02 rad every 6.4 s"),
    "calling": (calling, [461, 857], 2400, "bobs 26/1024 of its width every 1.2 s, stretching 3% as it rises, and tilts 0.05 rad every 2.4 s"),
    "working": (working, [461, 858], 700, "wiggles 8/1024 of its width side to side and turns 0.07 rad with it, every 0.7 s"),
    "needs_you": (needs_you, [511, 857], 1600, "every 1.6 s: crouches (6%), hops 60/1024 of its width, lands with a 5% squash, then rests"),
    "success": (success, [511, 933], 2000, "every 2 s: crouches (8%), jumps 120/1024 of its width with a 0.12 rad twist each way, and squishes 10% as it lands"),
}


def r(x):
    return round(x, 6) + 0.0


def body():
    out = {
        "about": "Each state's body moves by itself, at the screen's own rate (60 to 120 frames a second): its still (below, the "
                 "drawing without its floating pieces) is moved, scaled and turned about its pivot. Values are functions of the time "
                 "since the state began, at rest at 0; samples pins each one so every app's test can check it.",
        "drawn_under": ["simple", "rich"],
        "still_under": "still, and reduced motion (reduced_motion): the state's still in stills above, unmoved",
        "replaces": "Under body, an app draws body's stills, not stills above, and applies only body's motion: not all.float, all.breathe "
                    "or states.success.bounce (body's Idle floats and breathes, and its Success jumps), and not px_rule (body's moves "
                    "are fractions of the drawn width, the same at every size). sizes' drawn sizes still hold.",
        "keeps": "states.calling.ring_pulse, states.working.dots, states.needs_you's and states.success's own marks, drawn around "
                 "the moving body as before, centred on the still as drawn at rest; and performance: one moving at a time, stopped "
                 "off screen.",
        "floating_pieces": "None: body's stills have no floating pieces, and nothing draws them. Success's swirl is part of its "
                           "body and jumps and turns with it.",
        "ends": "Idle plays idle_settle_loops breaths of 3.2 s (9.6 s, ending exactly at rest), then shows its still. Success plays "
                "its loop once (2 s), then shows its still. Calling, Working and Needs you loop while the state lasts.",
        "units": "[dx, dy, sx, sy, rot]: dx and dy as fractions of the drawn still's width d (y down, negative is up); sx and sy "
                 "scale about the pivot; rot in radians, clockwise, about the pivot. pivot is the body's bottom centre as fractions "
                 "of the still's width and height.",
        "reference": "scripts/mascot_body.py (the functions) and docs/brand/mascot/motion.html (the same, in a page)",
        "stills": {k: "docs/brand/mascot/body/" + k.replace("_", "-") + ".png" for k in MOTIONS},
        "states": {},
    }
    for k, (fn, pivot, period, say) in MOTIONS.items():
        out["states"][k] = {
            "motion": say,
            "loop_ms": period,
            "pivot": [r(pivot[0] / U), r(pivot[1] / U)],
            "samples": [[r(period * i / 16)] + [r(v) for v in fn(period * i / 16 / 1000)] for i in range(17)],
        }
    return out


def main():
    spec = json.loads(SPEC.read_text())
    want = body()
    if sys.argv[1:] == ["--check"]:
        if spec.get("body") != want:
            sys.exit("vectors/mascot-motion.json's body isn't what scripts/mascot_body.py writes: run it")
        print("mascot body: ok")
        return
    spec["body"] = want
    SPEC.write_text(json.dumps(spec, indent=2, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
