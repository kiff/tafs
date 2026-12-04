#!/usr/bin/env python3
"""
The listing's images on Google Play: the phone screenshots, the Wear OS screenshots and the feature graphic, per listing
language (docs/android-app.md, "The listing's images"). Never the listing's text, a track or a release.

  play_images.py --check           the images in this folder against Play's rules, read locally; prints the plan's digest
  play_images.py --plan            Play's images now beside these, per language and kind; opens an edit, reads, and deletes
                                   it unsaved, so nothing changes
  play_images.py --apply DIGEST    one edit: for each language and kind that has images here, Play's are replaced by these,
                                   in order, read back by their SHA-256, and committed as play_internal.py commits. DIGEST must
                                   be the one --check printed for these very files, so what's applied is what was read and agreed

The images, each kind in its own folder, one folder per language (only LOCALES; a language with no folder is left as it is):
  phone-frames/<locale>/*.png          2 to 8, in file-name order: the framed screenshots (the app's own captures, from
                                       phone-screenshots/, inside the listing's frames and words)
  wear-screenshots/<locale>/*.png      1 to 8, in file-name order: square, the app's own screen with no frame or caption
  feature-graphic/<locale>.png         exactly 1024 x 500

Standard library only, like play_internal.py, whose token, call and commit this uses.
"""
import hashlib
import os
import struct
import sys

from play_internal import API, LOCALES, UPLOAD, call, commit

HERE = os.path.dirname(os.path.abspath(__file__))

# Play's own names for the kinds, each with this folder's layout for it.
KINDS = {
    "phoneScreenshots": "phone-frames",
    "wearScreenshots": "wear-screenshots",
    "featureGraphic": "feature-graphic",
}


def size(path: str):
    """(width, height, has_alpha) of a PNG or a JPEG, read from its header; None for anything else."""
    with open(path, "rb") as f:
        head = f.read(33)
        if head[:8] == b"\x89PNG\r\n\x1a\n" and head[12:16] == b"IHDR":
            w, h = struct.unpack(">II", head[16:24])
            # Colour types 4 and 6 carry an alpha channel; a palette (3) can carry one in tRNS, so it's refused too.
            return w, h, head[25] in (3, 4, 6)
        if head[:2] != b"\xff\xd8":
            return None
        f.seek(2)
        while True:
            marker = f.read(2)
            if len(marker) < 2 or marker[0] != 0xFF:
                return None
            length = struct.unpack(">H", f.read(2))[0]
            if marker[1] in (0xC0, 0xC1, 0xC2):
                h, w = struct.unpack(">xHH", f.read(5))
                return w, h, False
            f.seek(length - 2, 1)


def problems_of(kind: str, path: str):
    """What Play would refuse in one image, in plain words (empty when it's fine)."""
    got = size(path)
    if got is None:
        return ["not a PNG or a JPEG"]
    w, h, alpha = got
    out = ["has an alpha channel (Play takes 24-bit PNG or JPEG)"] if alpha else []
    if kind == "featureGraphic":
        if (w, h) != (1024, 500):
            out.append(f"{w} x {h}, the feature graphic is exactly 1024 x 500")
    elif kind == "wearScreenshots":
        if w != h or w < 384:
            out.append(f"{w} x {h}, a Wear screenshot is square and at least 384 x 384")
    else:
        if min(w, h) < 320 or max(w, h) > 3840 or max(w, h) > 2 * min(w, h):
            out.append(f"{w} x {h}, a phone screenshot is 320 to 3840 on each side, its long side at most twice the short")
    return out


def local(root: str = HERE):
    """[(locale, kind, [paths in order])] for each language and kind with images here, and every problem found."""
    sets, problems = [], []
    for kind, folder in KINDS.items():
        base = os.path.join(root, folder)
        if not os.path.isdir(base):
            continue
        if kind == "featureGraphic":
            names = sorted(n for n in os.listdir(base) if n.lower().endswith((".png", ".jpg", ".jpeg")))
            found = {os.path.splitext(n)[0]: [os.path.join(base, n)] for n in names}
        else:
            found = {}
            for locale in sorted(os.listdir(base)):
                d = os.path.join(base, locale)
                if os.path.isdir(d):
                    found[locale] = [os.path.join(d, n) for n in sorted(os.listdir(d)) if n.lower().endswith((".png", ".jpg", ".jpeg"))]
        for locale, paths in sorted(found.items()):
            if locale not in LOCALES:
                problems.append(f"{folder}/{locale}: not one of the listing's languages")
                continue
            low, high = {"phoneScreenshots": (2, 8), "wearScreenshots": (1, 8), "featureGraphic": (1, 1)}[kind]
            if not low <= len(paths) <= high:
                problems.append(f"{folder}/{locale}: {len(paths)} images, Play takes {low} to {high}")
            for p in paths:
                problems += [f"{os.path.relpath(p, root)}: {w}" for w in problems_of(kind, p)]
            sets.append((locale, kind, paths))
    return sets, problems


def sha256(path: str) -> str:
    with open(path, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()


def digest(sets) -> str:
    """One short id for exactly these images, in this order, per language and kind: what an --apply must name."""
    h = hashlib.sha256()
    for locale, kind, paths in sets:
        h.update(f"{locale}/{kind}:{','.join(sha256(p) for p in paths)};".encode())
    return h.hexdigest()[:16]


def checked(root: str = HERE):
    sets, problems = local(root)
    if problems:
        sys.exit("the listing's images don't pass Play's rules: " + "; ".join(problems))
    if not sets:
        sys.exit("no listing images here: nothing to check")
    return sets


def token() -> str:
    t = os.environ.get("PLAY_ACCESS_TOKEN", "")
    if not t:
        sys.exit("PLAY_ACCESS_TOKEN is empty: the workload identity sign-in didn't run")
    return t


def on_play(edit: str, locale: str, kind: str, tok: str) -> list:
    """The SHA-256 of each of Play's images for one language and kind, in Play's order."""
    return [i.get("sha256", "") for i in call("GET", f"{API}/edits/{edit}/listings/{locale}/{kind}", tok).get("images", [])]


def plan(root: str = HERE) -> None:
    sets = checked(root)
    tok = token()
    edit = call("POST", f"{API}/edits", tok, body={})["id"]
    try:
        for locale, kind, paths in sets:
            now = on_play(edit, locale, kind, tok)
            same = now == [sha256(p) for p in paths]
            print(f"{locale} {kind}: Play has {len(now)}, here {len(paths)}: {'the same, in order' if same else 'would be replaced'}")
    finally:
        # Read only: the edit is deleted unsaved, whatever happened.
        call("DELETE", f"{API}/edits/{edit}", tok)
    print(f"digest {digest(sets)}: to apply these, run --apply {digest(sets)}")


def apply(agreed: str, root: str = HERE) -> None:
    sets = checked(root)
    if digest(sets) != agreed:
        sys.exit(f"these images' digest is {digest(sets)}, not {agreed}: they changed since the plan was read. Nothing was sent")
    tok = token()
    edit = call("POST", f"{API}/edits", tok, body={})["id"]
    committed = False
    try:
        for locale, kind, paths in sets:
            call("DELETE", f"{API}/edits/{edit}/listings/{locale}/{kind}", tok)
            for p in paths:
                with open(p, "rb") as f:
                    kind_of = "image/png" if p.lower().endswith(".png") else "image/jpeg"
                    call("POST", f"{UPLOAD}/edits/{edit}/listings/{locale}/{kind}?uploadType=media", tok, raw=f.read(), kind=kind_of)
            # Read back before anything is saved: Play's images are these, in this order, or the edit is dropped.
            if on_play(edit, locale, kind, tok) != [sha256(p) for p in paths]:
                sys.exit(f"{locale} {kind}: Play's images after the upload aren't these, in this order. The edit was deleted unsaved")
        how = commit(edit, tok)
        committed = True
    finally:
        # Anything that stops the apply before its commit (a refusal, a read-back that differs, an error) drops the edit
        # unsaved, as plan does, so nothing half-written waits in Play Console.
        if not committed:
            try:
                call("DELETE", f"{API}/edits/{edit}", tok)
            except BaseException:
                pass
    print(f"the listing's images ({', '.join(f'{l} {k} {len(p)}' for l, k, p in sets)}) are committed, {how}. digest {agreed}")


def main(argv: list) -> None:
    if argv == ["--check"]:
        sets = checked()
        for locale, kind, paths in sets:
            print(f"{locale} {kind}: {len(paths)}")
        print(f"digest {digest(sets)}")
    elif argv == ["--plan"]:
        plan()
    elif len(argv) == 2 and argv[0] == "--apply":
        apply(argv[1])
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main(sys.argv[1:])
