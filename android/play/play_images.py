#!/usr/bin/env python3
"""
The listing on Google Play, per listing language (docs/android-app.md, "The listing's images and text"): its images (the
phone screenshots, the Wear OS screenshots and the feature graphic) and, for a language that has its files here, its text
(the title, the short description and the full description), including a listing language Play doesn't have yet. Never a
track or a release.

  play_images.py --check           these files against Play's rules, read locally; prints the plan's digest
  play_images.py --plan            Play's listing now beside these, per language and kind; opens an edit, reads, and deletes
                                   it unsaved, so nothing changes. Fails, with no digest, naming each language Play holds
                                   that has no listing/<locale>/ folder here
  play_images.py --apply DIGEST    one edit: each language's text first (a language Play doesn't have is created with all
                                   three fields; one it has gets only the fields whose files are here, so nothing else on
                                   it is cleared), then for each language and kind that has images here, Play's are replaced
                                   by these, in order; every text and image is read back, and the edit is committed as
                                   play_internal.py commits. DIGEST must be the one --check printed for these very files, so
                                   what's applied is what was read and agreed

The files, each kind in its own folder, one folder per language (a language with no folder is left as it is):
  listing/<locale>/title.txt               the title, at most 30 characters
  listing/<locale>/short_description.txt   at most 80 characters
  listing/<locale>/full_description.txt    at most 4,000 characters (UTF-8; one final newline isn't part of a text). A
                                           language Play doesn't list yet needs all three
  phone-frames/<locale>/*.png          2 to 8, in file-name order: the framed screenshots (the app's own captures, from
                                       phone-screenshots/, inside the listing's frames and words)
  wear-screenshots/<locale>/*.png      1 to 8, in file-name order: square, the app's own screen with no frame or caption
  feature-graphic/<locale>.png         exactly 1024 x 500
Images go only to a language in LOCALES (the listing's languages) or one whose text creates it in the same edit.

Standard library only, like play_internal.py, whose token, call and commit this uses.
"""
import hashlib
import os
import struct
import sys

from play_internal import API, LOCALES, UPLOAD, PlayError, call, commit

HERE = os.path.dirname(os.path.abspath(__file__))

# Play's own names for the kinds, each with this folder's layout for it.
KINDS = {
    "phoneScreenshots": "phone-frames",
    "wearScreenshots": "wear-screenshots",
    "featureGraphic": "feature-graphic",
}

# Whether the Wear OS watch is on Play beside the phone. Off for now: Play's Wear review refused the listing twice for a tile
# and a complication its full description names, and a listing goes out only with every change in it approved, so the
# phone waited behind the watch. The watch app, its two lines in each full description and its screenshots leave Play
# together, the watch app first (Play won't save a listing that has the Wear OS form factor and no Wear OS screenshots:
# "Cannot opt-in to Android Wear without screenshots", a 403 at the commit, 14 Dec), and come back together with its next
# version (docs/watch-wear.md).
WEAR_ON_PLAY = False

# Kinds the listing sends none of: an apply deletes Play's images of the kind in every listing language and puts none
# up, and a plan says how many would go. The folder stays here, unchecked and unsent, until the kind comes back: the Wear
# OS screenshots while the watch is off Play (docs/android-app.md, "The listing's images and text").
CLEARED = set() if WEAR_ON_PLAY else {"wearScreenshots"}

# A listing's text: Play's field, its file here, and Play's limit in characters.
TEXT = "listing"
TEXT_FOLDER = "listing"
TEXT_FIELDS = {
    "title": ("title.txt", 30),
    "shortDescription": ("short_description.txt", 80),
    "fullDescription": ("full_description.txt", 4000),
}

# The language codes Play Console takes for a store listing (its "Manage translations" list). A language outside it is
# refused here, before any call; one Play refuses anyway answers 400 at the apply, which then commits nothing.
PLAY_LANGUAGES = frozenset("""
af am ar hy-AM az-AZ eu-ES be bn-BD bg my-MM ca zh-HK zh-CN zh-TW hr cs-CZ da-DK nl-NL en-AU en-CA en-IN en-SG en-ZA en-GB
en-US et fil fi-FI fr-CA fr-FR gl-ES ka-GE de-DE el-GR gu iw-IL hi-IN hu-HU is-IS id it-IT ja-JP kn-IN kk km-KH ko-KR
ky-KG lo-LA lv lt mk-MK ms ms-MY ml-IN mr-IN mn-MN ne-NP no-NO fa pl-PL pt-BR pt-PT pa ro rm ru-RU sr si-LK sk sl
es-419 es-ES es-US sw sv-SE ta-IN te-IN th tr-TR uk ur vi zu
""".split())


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


def text_of(path: str) -> str:
    """A listing text as its file holds it: UTF-8, without the one final newline an editor adds."""
    with open(path, "rb") as f:
        text = f.read().decode("utf-8")
    return text[:-1] if text.endswith("\n") else text


def texts(root: str):
    """{locale: {Play field: path}} for each language with listing text here, and every problem found."""
    found, problems = {}, []
    base = os.path.join(root, TEXT_FOLDER)
    if not os.path.isdir(base):
        return found, problems
    for locale in sorted(os.listdir(base)):
        d = os.path.join(base, locale)
        if not os.path.isdir(d):
            continue
        if locale not in PLAY_LANGUAGES:
            problems.append(f"{TEXT_FOLDER}/{locale}: not a language Play takes for a listing")
            continue
        fields = {f: os.path.join(d, name) for f, (name, _) in TEXT_FIELDS.items() if os.path.isfile(os.path.join(d, name))}
        if not fields:
            problems.append(f"{TEXT_FOLDER}/{locale}: no {', '.join(n for n, _ in TEXT_FIELDS.values())}")
            continue
        if locale not in LOCALES and len(fields) < len(TEXT_FIELDS):
            missing = [TEXT_FIELDS[f][0] for f in TEXT_FIELDS if f not in fields]
            problems.append(f"{TEXT_FOLDER}/{locale}: a new listing language needs all three texts; missing {', '.join(missing)}")
        for field, path in fields.items():
            name, limit = TEXT_FIELDS[field]
            try:
                text = text_of(path)
            except UnicodeDecodeError:
                problems.append(f"{os.path.relpath(path, root)}: not UTF-8")
                continue
            if not text.strip():
                problems.append(f"{os.path.relpath(path, root)}: empty")
            elif len(text) > limit:
                problems.append(f"{os.path.relpath(path, root)}: {len(text)} characters, Play takes at most {limit}")
        found[locale] = fields
    return found, problems


def local(root: str = HERE):
    """[(locale, kind, [paths in order])] for each language's listing text, then each language and kind with images here,
    and every problem found. Text comes first, so a language it creates exists before its images go up."""
    found, problems = texts(root)
    sets = [(locale, TEXT, [fields[f] for f in TEXT_FIELDS if f in fields]) for locale, fields in sorted(found.items())]
    listed = set(LOCALES) | set(found)
    for kind, folder in KINDS.items():
        if kind in CLEARED:
            sets += [(locale, kind, []) for locale in sorted(listed)]
            continue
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
            if locale not in listed:
                problems.append(f"{folder}/{locale}: not one of the listing's languages, and no listing text here creates it")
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
        sys.exit("the listing's files don't pass Play's rules: " + "; ".join(problems))
    if not sets:
        sys.exit("no listing images or text here: nothing to check")
    return sets


def token() -> str:
    t = os.environ.get("PLAY_ACCESS_TOKEN", "")
    if not t:
        sys.exit("PLAY_ACCESS_TOKEN is empty: the workload identity sign-in didn't run")
    return t


def on_play(edit: str, locale: str, kind: str, tok: str) -> list:
    """The SHA-256 of each of Play's images for one language and kind, in Play's order."""
    return [i.get("sha256", "") for i in call("GET", f"{API}/edits/{edit}/listings/{locale}/{kind}", tok).get("images", [])]


def listing_on_play(edit: str, locale: str, tok: str):
    """Play's listing for one language in the open edit, or None when Play has no listing in that language."""
    try:
        return call("GET", f"{API}/edits/{edit}/listings/{locale}", tok, raising=True)
    except PlayError as e:
        if e.code == 404:
            return None
        sys.exit(str(e))


def play_languages(edit: str, tok: str) -> list:
    """Every language Play's listing holds in the open edit (one `GET` of its listings), sorted."""
    held = call("GET", f"{API}/edits/{edit}/listings", tok).get("listings", [])
    return sorted({l.get("language", "") for l in held if l.get("language")})


def unwritten(languages: list, root: str = HERE) -> list:
    """The languages Play's listing holds that have no listing/<locale>/ folder here: their text is never written from here,
    so a line added to the listing's words never reaches them."""
    base = os.path.join(root, TEXT_FOLDER)
    return [l for l in languages if not os.path.isdir(os.path.join(base, l))]


def text_fields(paths: list) -> dict:
    """{Play field: text} for one language's text files here."""
    by_name = {name: f for f, (name, _) in TEXT_FIELDS.items()}
    return {by_name[os.path.basename(p)]: text_of(p) for p in paths}


def plan(root: str = HERE) -> None:
    sets = checked(root)
    tok = token()
    edit = call("POST", f"{API}/edits", tok, body={})["id"]
    try:
        # Play's own list of the listing's languages, read from Play, never assumed to be the folders here.
        missing = unwritten(play_languages(edit, tok), root)
        for locale, kind, paths in sets:
            if kind == TEXT:
                now, here = listing_on_play(edit, locale, tok), text_fields(paths)
                if now is None:
                    print(f"{locale} listing: Play has no {locale} listing; would be created ({', '.join(here)})")
                    continue
                for field, text in here.items():
                    old = now.get(field, "")
                    print(f"{locale} {field}: Play has {len(old)} characters, here {len(text)}: {'the same' if old == text else 'would change'}")
                continue
            now = on_play(edit, locale, kind, tok)
            if not paths:
                print(f"{locale} {kind}: Play has {len(now)}, here none: {'none, as here' if not now else 'would be removed'}")
                continue
            same = now == [sha256(p) for p in paths]
            print(f"{locale} {kind}: Play has {len(now)}, here {len(paths)}: {'the same, in order' if same else 'would be replaced'}")
    finally:
        # Read only: the edit is deleted unsaved, whatever happened.
        call("DELETE", f"{API}/edits/{edit}", tok)
    if missing:
        # No digest: a language with no folder here keeps whatever text Play has, so the listing can't be applied as one.
        sys.exit(f"Play's listing holds {len(missing)} language(s) with no {TEXT_FOLDER}/<locale>/ folder here, so their text "
                 f"is never written from here: {', '.join(missing)}. Add each one's title, short and full description first")
    print(f"digest {digest(sets)}: to apply these, run --apply {digest(sets)}")


def apply(agreed: str, root: str = HERE) -> None:
    sets = checked(root)
    if digest(sets) != agreed:
        sys.exit(f"these images' digest is {digest(sets)}, not {agreed}: they changed since the plan was read. Nothing was sent")
    tok = token()
    edit = call("POST", f"{API}/edits", tok, body={})["id"]
    committed = False
    try:
        # The plan's gate again, before any write: --check prints the same digest from the files alone, so an apply can't
        # count on a plan having passed. The edit is dropped unsaved below.
        missing = unwritten(play_languages(edit, tok), root)
        if missing:
            sys.exit(f"Play's listing holds {len(missing)} language(s) with no {TEXT_FOLDER}/<locale>/ folder here, so their "
                     f"text is never written from here: {', '.join(missing)}. Nothing was sent")
        for locale, kind, paths in sets:
            if kind == TEXT:
                here = text_fields(paths)
                if listing_on_play(edit, locale, tok) is None:
                    # A language Play doesn't have: created whole (checked() made sure all three texts are here).
                    call("PUT", f"{API}/edits/{edit}/listings/{locale}", tok, body={"language": locale, **here})
                else:
                    # A language Play has: only these fields change, so its video and any other field stay as they are.
                    call("PATCH", f"{API}/edits/{edit}/listings/{locale}", tok, body=here)
                back = listing_on_play(edit, locale, tok) or {}
                if any(back.get(f, "") != t for f, t in here.items()):
                    sys.exit(f"{locale} listing: Play's text after the change isn't these files'. The edit was deleted unsaved")
                continue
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
    print(f"the listing ({', '.join(f'{l} {k} {len(p)}' for l, k, p in sets)}) is committed, {how}. digest {agreed}")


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
