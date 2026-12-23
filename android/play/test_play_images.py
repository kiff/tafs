"""play_images.py without a network: the rules on the files, and Play's calls recorded with what each would send."""
import contextlib
import hashlib
import io
import os
import re
import shutil
import struct
import sys
import tempfile
import unittest
import zlib

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import play_images as p  # noqa: E402


def png(path, w, h, colour=2):
    """A real PNG header, enough for the rules: width, height and colour type (2 is RGB, 6 has alpha)."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    ihdr = struct.pack(">IIBBBBB", w, h, 8, colour, 0, 0, 0)
    chunk = b"IHDR" + ihdr
    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + struct.pack(">I", 13) + chunk + struct.pack(">I", zlib.crc32(chunk)) + path.encode())


def sha(path):
    with open(path, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()


class PlayImages(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp()
        self.calls = []
        self.play = {}  # (locale, kind) -> [sha256], as Play holds them in the open edit
        # Play's listings in the open edit, by language: none until a test lists one (held), so an image test's Play holds no
        # language this folder doesn't write.
        self.listings = {}
        self.bodies = []  # (method, path, body) of every PUT and PATCH
        self.real = p.call
        self.committed = []

        def call(method, url, token, body=None, raw=None, kind="application/json", raising=False):
            path = url.replace(p.API, "").replace(p.UPLOAD, "U").split("?")[0]
            self.calls.append((method, path))
            parts = path.split("/")
            if method == "POST" and path == "/edits":
                return {"id": "e1"}
            # The listing's languages, all of them: Play's own list.
            if method == "GET" and parts[-1] == "listings":
                return {"listings": list(self.listings.values())}
            # A listing language itself (no image kind after it): its text.
            if "listings" in parts and len(parts) == parts.index("listings") + 2:
                locale = parts[-1]
                if method in ("PUT", "PATCH"):
                    self.bodies.append((method, path, dict(body)))
                    if method == "PUT":
                        self.listings[locale] = dict(body)
                    else:
                        self.listings.setdefault(locale, {}).update(body)
                    return self.listings[locale]
                if locale not in self.listings:
                    raise p.PlayError(404, "not found", f"Play answered 404 to GET {path}")
                return self.listings[locale]
            if "listings" in parts:
                locale, kind_ = parts[parts.index("listings") + 1], parts[parts.index("listings") + 2]
                key = (locale, kind_)
                if method == "GET":
                    return {"images": [{"id": str(i), "sha256": s} for i, s in enumerate(self.play.get(key, []))]}
                if method == "DELETE":
                    self.play[key] = []
                if method == "POST":
                    self.play.setdefault(key, []).append(self.upload_sha(raw))
            return {}

        self.upload_sha = lambda raw: hashlib.sha256(raw).hexdigest()
        p.call = call
        self.real_commit = p.commit
        p.commit = lambda edit, token: self.committed.append(edit) or "sending nothing for review"
        os.environ["PLAY_ACCESS_TOKEN"] = "t"
        self.cleared = p.CLEARED

    def tearDown(self):
        p.call, p.commit, p.CLEARED = self.real, self.real_commit, self.cleared
        shutil.rmtree(self.root)

    def held(self, locale="en-US"):
        """Play holds a listing in this language: its text, and a video that only Play keeps."""
        self.listings[locale] = {"language": locale, "title": "tafs", "shortDescription": "s", "fullDescription": "f",
                                 "video": "https://example.test/v"}

    def phone(self, locale="en-US", n=2, **kw):
        for i in range(n):
            png(os.path.join(self.root, "phone-frames", locale, f"{i + 1}.png"), 1080, 1920, **kw)

    def text(self, locale, **fields):
        """Listing text files: title=, short_description=, full_description=, each written with an editor's final newline."""
        d = os.path.join(self.root, "listing", locale)
        os.makedirs(d, exist_ok=True)
        for name, value in fields.items():
            with open(os.path.join(d, f"{name}.txt"), "w", encoding="utf-8", newline="\n") as f:
                f.write(value + "\n")

    def test_the_rules_are_plays(self):
        p.CLEARED = set()  # the Wear rules, as they apply once its screenshots are sent again
        png(os.path.join(self.root, "wear-screenshots", "en-US", "1.png"), 450, 450, colour=6)
        png(os.path.join(self.root, "wear-screenshots", "de-DE", "1.png"), 450, 400)
        png(os.path.join(self.root, "feature-graphic", "en-US.png"), 1024, 512)
        self.phone("fr-FR", n=1)
        png(os.path.join(self.root, "phone-frames", "it-IT", "1.png"), 1000, 2100)
        png(os.path.join(self.root, "phone-frames", "it-IT", "2.png"), 1080, 1920)
        self.phone("xx-XX")
        _, problems = p.local(self.root)
        said = "; ".join(problems)
        self.assertIn("alpha channel", said)
        self.assertIn("square", said)
        self.assertIn("exactly 1024 x 500", said)
        self.assertIn("phone-frames/fr-FR: 1 images, Play takes 2 to 8", said)
        self.assertIn("long side at most twice", said)
        self.assertIn("xx-XX: not one of the listing's languages", said)
        with self.assertRaises(SystemExit):
            p.checked(self.root)

    def test_good_images_pass_and_a_language_without_a_folder_is_left_alone(self):
        p.CLEARED = set()
        self.phone("en-US")
        png(os.path.join(self.root, "wear-screenshots", "en-US", "1.png"), 384, 384)
        png(os.path.join(self.root, "feature-graphic", "en-US.png"), 1024, 500)
        sets = p.checked(self.root)
        self.assertEqual([(l, k, len(ps)) for l, k, ps in sets],
                         [("en-US", "phoneScreenshots", 2), ("en-US", "wearScreenshots", 1), ("en-US", "featureGraphic", 1)])

    def test_the_wear_screenshots_go_with_the_watch(self):
        # Sent while the watch is on Play, which refuses a listing with the Wear OS form factor and none; cleared while it's off.
        self.assertEqual(p.CLEARED, set() if p.WEAR_ON_PLAY else {"wearScreenshots"})

    def test_the_listing_sends_the_wear_screenshots_play_requires(self):
        # With the watch on Play, as when it comes back: its screenshots are checked and sent.
        p.CLEARED = set()
        self.phone("en-US")
        png(os.path.join(self.root, "wear-screenshots", "en-US", "1.png"), 450, 450)
        wear = [(l, len(ps)) for l, k, ps in p.checked(self.root) if k == "wearScreenshots"]
        self.assertEqual(wear, [("en-US", 1)])

    def test_apply_puts_the_repositorys_wear_set_in_place_of_plays(self):
        # Whatever Play's edit holds for Wear (a set staged in the console, say) is replaced by these files, in order,
        # so the digest pins the Wear set the commit carries, with the watch on Play.
        p.CLEARED = set()
        self.phone("en-US")
        for i in range(5):
            png(os.path.join(self.root, "wear-screenshots", "en-US", f"{i + 1}.png"), 450, 450, colour=2)
        self.play[("en-US", "wearScreenshots")] = ["staged1", "staged2", "staged3", "staged4", "staged5", "staged6"]
        sets = p.checked(self.root)
        p.apply(p.digest(sets), self.root)
        wear = [ps for l, k, ps in sets if k == "wearScreenshots"][0]
        self.assertEqual(self.play[("en-US", "wearScreenshots")], [sha(x) for x in wear])
        self.assertEqual(self.committed, ["e1"])

    def test_the_wear_screenshots_are_sent_as_none_in_every_listing_language(self):
        p.CLEARED = {"wearScreenshots"}
        self.phone("en-US")
        # Kept here for Wear 0.4.16, and neither checked nor sent: even one Play would refuse isn't a problem now.
        png(os.path.join(self.root, "wear-screenshots", "en-US", "1.png"), 450, 400, colour=6)
        sets = p.checked(self.root)
        wear = [(l, ps) for l, k, ps in sets if k == "wearScreenshots"]
        self.assertEqual(wear, [(l, []) for l in sorted(p.LOCALES)])
        self.assertNotEqual(p.digest(sets), p.digest([s for s in sets if s[1] != "wearScreenshots"]), "the digest names the removal")

    def test_plan_says_which_wear_screenshots_would_be_removed(self):
        p.CLEARED = {"wearScreenshots"}
        self.phone("en-US")
        self.play[("en-US", "wearScreenshots")] = ["w1", "w2"]
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            p.plan(self.root)
        said = out.getvalue()
        self.assertIn("en-US wearScreenshots: Play has 2, here none: would be removed", said)
        self.assertIn("de-DE wearScreenshots: Play has 0, here none: none, as here", said)
        self.assertEqual(self.play[("en-US", "wearScreenshots")], ["w1", "w2"], "a plan removes nothing")
        self.assertEqual(self.calls[-1], ("DELETE", "/edits/e1"))

    def test_apply_removes_plays_wear_screenshots_and_uploads_none(self):
        p.CLEARED = {"wearScreenshots"}
        self.phone("en-US")
        png(os.path.join(self.root, "wear-screenshots", "en-US", "1.png"), 450, 450)
        self.play[("en-US", "wearScreenshots")] = ["w1", "w2"]
        self.play[("de-DE", "wearScreenshots")] = ["w3"]
        sets = p.checked(self.root)
        p.apply(p.digest(sets), self.root)
        for locale in p.LOCALES:
            self.assertEqual(self.play.get((locale, "wearScreenshots"), []), [], locale)
            self.assertIn(("DELETE", f"/edits/e1/listings/{locale}/wearScreenshots"), self.calls)
        self.assertFalse([path for m, path in self.calls if m == "POST" and path.endswith("/wearScreenshots")], "none uploaded")
        self.assertEqual(self.committed, ["e1"])

    def test_the_digest_follows_the_files_and_their_order(self):
        self.phone("en-US", n=3)
        first = p.digest(p.checked(self.root))
        self.assertEqual(first, p.digest(p.checked(self.root)))
        os.rename(os.path.join(self.root, "phone-frames", "en-US", "1.png"), os.path.join(self.root, "phone-frames", "en-US", "9.png"))
        self.assertNotEqual(first, p.digest(p.checked(self.root)), "a new order is a new digest")

    def test_plan_reads_and_deletes_its_edit_unsaved(self):
        self.phone("en-US")
        p.plan(self.root)
        self.assertEqual(self.calls[0], ("POST", "/edits"))
        self.assertEqual(self.calls[-1], ("DELETE", "/edits/e1"))
        self.assertFalse(any(m in ("POST",) and "U/" in path for m, path in self.calls), "nothing uploaded")
        self.assertFalse(self.committed)

    def test_plan_fails_naming_each_language_play_holds_with_no_folder_here(self):
        # Play's listing holds three languages; only en-US has its texts here. The two others keep whatever Play has, so a
        # line added to the listing's words never reaches them: the plan names them and gives no digest to apply.
        self.held("de-DE")
        self.held("ja-JP")
        self.phone("en-US")
        self.held("en-US")
        self.text("en-US", title="tafs", short_description="s", full_description="f")
        out = io.StringIO()
        with contextlib.redirect_stdout(out), self.assertRaises(SystemExit) as e:
            p.plan(self.root)
        said = str(e.exception)
        self.assertIn("2 language(s) with no listing/<locale>/ folder here", said)
        self.assertIn("de-DE, ja-JP", said)
        self.assertNotIn("en-US", said)
        self.assertNotIn("digest", out.getvalue(), "no digest to apply")
        self.assertIn(("GET", "/edits/e1/listings"), self.calls, "Play's own list is read")
        self.assertEqual(self.calls[-1], ("DELETE", "/edits/e1"), "the edit is still deleted unsaved")
        self.assertEqual(self.bodies, [], "plan never writes")
        self.assertFalse(self.committed)
        # With each language's folder here, the plan gives its digest.
        self.text("de-DE", title="tafs", short_description="s", full_description="f")
        self.text("ja-JP", title="tafs", short_description="s", full_description="f")
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            p.plan(self.root)
        self.assertIn("digest ", out.getvalue())

    def test_apply_with_a_good_digest_writes_nothing_while_a_language_play_holds_has_no_folder(self):
        # --check prints the same digest from the files alone, so an apply meets the gate itself, before any write.
        self.held("ko-KR")
        self.phone("en-US")
        self.held("en-US")
        self.text("en-US", title="tafs", short_description="s", full_description="f")
        self.play[("en-US", "phoneScreenshots")] = ["old1"]
        with self.assertRaises(SystemExit) as e:
            p.apply(p.digest(p.checked(self.root)), self.root)
        self.assertIn("ko-KR. Nothing was sent", str(e.exception))
        self.assertEqual(self.bodies, [], "no text written")
        self.assertFalse([path for m, path in self.calls if m in ("POST", "DELETE") and "/listings/" in path], "no image sent or removed")
        self.assertEqual(self.play[("en-US", "phoneScreenshots")], ["old1"])
        self.assertFalse(self.committed)
        self.assertEqual(self.calls[-1], ("DELETE", "/edits/e1"), "the edit is dropped unsaved")

    def test_apply_refuses_another_digest_before_any_call(self):
        self.phone("en-US")
        with self.assertRaises(SystemExit) as e:
            p.apply("0000000000000000", self.root)
        self.assertIn("they changed since the plan was read", str(e.exception))
        self.assertEqual(self.calls, [])

    def test_apply_replaces_in_order_reads_back_and_commits(self):
        self.phone("en-US", n=3)
        self.play[("en-US", "phoneScreenshots")] = ["old1", "old2"]
        sets = p.checked(self.root)
        p.apply(p.digest(sets), self.root)
        want = [sha(x) for x in sets[0][2]]
        self.assertEqual(self.play[("en-US", "phoneScreenshots")], want)
        self.assertEqual(self.committed, ["e1"])
        methods = [m for m, _ in self.calls]
        self.assertEqual(methods[:3], ["POST", "GET", "DELETE"], "the edit, Play's languages read, then Play's old images out")
        self.assertEqual(self.calls[1], ("GET", "/edits/e1/listings"))
        self.assertNotIn(("DELETE", "/edits/e1"), self.calls)

    def test_a_read_back_that_differs_drops_the_edit_and_commits_nothing(self):
        self.phone("en-US")
        self.upload_sha = lambda raw: "something else"
        sets = p.checked(self.root)
        with self.assertRaises(SystemExit) as e:
            p.apply(p.digest(sets), self.root)
        self.assertIn("deleted unsaved", str(e.exception))
        self.assertEqual(self.calls[-1], ("DELETE", "/edits/e1"))
        self.assertFalse(self.committed)

    def test_an_apply_that_stops_before_its_commit_drops_the_edit(self):
        self.phone("en-US")
        sets = p.checked(self.root)
        p.commit = lambda edit, token: sys.exit("Play refused the commit")
        with self.assertRaises(SystemExit):
            p.apply(p.digest(sets), self.root)
        self.assertEqual(self.calls[-1], ("DELETE", "/edits/e1"))
        self.assertEqual(self.calls.count(("DELETE", "/edits/e1")), 1, "dropped once")

    def test_a_committed_apply_keeps_its_edit(self):
        self.phone("en-US")
        sets = p.checked(self.root)
        p.apply(p.digest(sets), self.root)
        self.assertNotIn(("DELETE", "/edits/e1"), self.calls)

    def test_the_workflow_runs_bash_with_pipefail(self):
        # A step that pipes into tee shows tee's status without pipefail: a failed apply would read green.
        wf = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".github", "workflows", "play-images.yml")
        with open(wf, encoding="utf-8") as f:
            text = f.read()
        lines = [l.strip() for l in text.splitlines()]
        run = lines.index("run:", lines.index("defaults:"))
        block = [l for l in lines[run + 1:run + 6] if l and not l.startswith("#")]
        self.assertIn("shell: bash", block)

    def test_no_token_no_call(self):
        self.phone("en-US")
        os.environ["PLAY_ACCESS_TOKEN"] = ""
        with self.assertRaises(SystemExit):
            p.plan(self.root)
        self.assertEqual(self.calls, [])

    def test_the_script_never_touches_tracks_or_releases_and_writes_text_only_on_a_listing(self):
        with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "play_images.py"), encoding="utf-8") as f:
            src = f.read()
        for word in ("/tracks", "/bundles", "releaseNotes"):
            self.assertNotIn(word, src, word)
        # One PUT (a new language) and one PATCH (a language Play has), both on a listing language and nothing else.
        self.assertEqual(src.count('call("PUT"'), 1)
        self.assertEqual(src.count('call("PATCH"'), 1)
        self.text("ja-JP", title="T", short_description="S", full_description="F")
        self.held("en-US")
        self.text("en-US", title="tafs 2")
        sets = p.checked(self.root)
        p.apply(p.digest(sets), self.root)
        for method, path, body in self.bodies:
            self.assertRegex(path, r"^/edits/e1/listings/[A-Za-z-]+$", (method, path))
            self.assertTrue(set(body) <= {"language", "title", "shortDescription", "fullDescription"}, (method, body))

    def test_a_new_listing_language_is_created_whole_before_its_images(self):
        self.text("ja-JP", title="タフス", short_description="短い説明", full_description="長い説明")
        self.phone("ja-JP")
        sets = p.checked(self.root)
        self.assertEqual([k for _, k, _ in sets if k not in p.CLEARED], ["listing", "phoneScreenshots"], "text first, then its images")
        p.apply(p.digest(sets), self.root)
        self.assertEqual(self.bodies[0][:2], ("PUT", "/edits/e1/listings/ja-JP"))
        self.assertEqual(self.listings["ja-JP"], {"language": "ja-JP", "title": "タフス", "shortDescription": "短い説明",
                                                  "fullDescription": "長い説明"}, "the final newline isn't part of a text")
        first_upload = next(i for i, (m, path) in enumerate(self.calls) if m == "POST" and path.startswith("U/"))
        put = self.calls.index(("PUT", "/edits/e1/listings/ja-JP"))
        self.assertLess(put, first_upload)
        self.assertEqual(self.committed, ["e1"])

    def test_a_language_play_has_gets_only_its_fields_and_keeps_its_video(self):
        self.held("en-US")
        self.text("en-US", full_description="A new full description")
        sets = p.checked(self.root)
        p.apply(p.digest(sets), self.root)
        self.assertEqual(self.bodies, [("PATCH", "/edits/e1/listings/en-US", {"fullDescription": "A new full description"})])
        self.assertEqual(self.listings["en-US"]["title"], "tafs")
        self.assertEqual(self.listings["en-US"]["video"], "https://example.test/v")

    def test_a_text_read_back_that_differs_drops_the_edit(self):
        self.held("en-US")
        self.text("en-US", title="tafs 2")
        real = p.call

        def lossy(method, url, token, body=None, **kw):
            out = real(method, url, token, body=body, **kw)
            if method == "GET" and url.endswith("/listings/en-US"):
                return {**out, "title": "something else"}
            return out
        p.call = lossy
        sets = p.checked(self.root)
        with self.assertRaises(SystemExit) as e:
            p.apply(p.digest(sets), self.root)
        self.assertIn("isn't these files'", str(e.exception))
        self.assertEqual(self.calls[-1], ("DELETE", "/edits/e1"))
        self.assertFalse(self.committed)

    def test_the_text_rules(self):
        self.text("xx-YY", title="T", short_description="S", full_description="F")
        self.text("ja-JP", title="T")
        self.held("en-US")
        self.text("en-US", short_description="s" * 81)
        self.phone("zh-TW")
        _, problems = p.local(self.root)
        said = "; ".join(problems)
        self.assertIn("listing/xx-YY: not a language Play takes for a listing", said)
        self.assertIn("listing/ja-JP: a new listing language needs all three texts", said)
        self.assertIn("81 characters, Play takes at most 80", said)
        self.assertIn("phone-frames/zh-TW: not one of the listing's languages, and no listing text here creates it", said)

    def test_plan_says_what_a_text_would_do_and_writes_nothing(self):
        self.text("ja-JP", title="T", short_description="S", full_description="F")
        self.held("en-US")
        self.text("en-US", title="tafs", full_description="f2")
        p.plan(self.root)
        self.assertEqual(self.bodies, [], "plan never writes")
        self.assertEqual(self.calls[-1], ("DELETE", "/edits/e1"))
        self.assertFalse(self.committed)

    def test_the_digest_follows_the_text(self):
        self.text("ja-JP", title="T", short_description="S", full_description="F")
        first = p.digest(p.checked(self.root))
        self.text("ja-JP", title="T2")
        self.assertNotEqual(first, p.digest(p.checked(self.root)))

    def test_the_images_in_this_folder_pass(self):
        # The captures checked in today: a PR that adds one Play would refuse fails here, not at the upload.
        p.checked()


# The watch's two features as each listing language names them: Google's own word in that language's Wear OS by Google Help,
# "Get info & do tasks on your watch quickly" (support.google.com/wearos/answer/9314375?hl=<hl>, "Add tile") for the tile and
# "Change your watch's home screen" (…/answer/6140435?hl=<hl>) for the complication. Play's Wear review reads the full
# description for both. `was` holds the words each language used before, which mustn't come back. pt-PT has no help page of
# its own (Google serves the Brazilian one), so its words are kept as written.
WEAR_WORDS = {
    # locale: (help page language, tile, complication, was)
    "en-US": ("en", "tile", "complication", ()),
    "en-GB": ("en", "tile", "complication", ()),
    "en-AU": ("en", "tile", "complication", ()),
    "en-CA": ("en", "tile", "complication", ()),
    "de-DE": ("de", "Ansicht", "Zusatzfunktion", ("Kachel",)),
    "fr-FR": ("fr", "carte", "complication", ("vignette",)),
    "it-IT": ("it", "scheda", "complicazione", ("riquadro",)),
    "nl-NL": ("nl", "tegel", "complicatie", ()),
    "pl-PL": ("pl", "karta", "widżet", ("kafelek", "komplikac")),
    "pt-BR": ("pt-BR", "bloco", "complemento", ("complicação",)),
    "pt-PT": (None, "mosaico", "complicação", ()),
    "es-ES": ("es", "tarjeta", "complicación", ()),
    "es-419": ("es-419", "tarjeta", "complicación", ()),
    "ja-JP": ("ja", "タイル", "追加機能", ()),
    "ko-KR": ("ko", "카드", "정보 표시", ("타일",)),
    "zh-TW": ("zh-Hant", "資訊方塊", "資料顯示區", ("小工具",)),
}


class WearWords(unittest.TestCase):
    def description(self, locale):
        with open(os.path.join(p.HERE, p.TEXT_FOLDER, locale, "full_description.txt"), encoding="utf-8") as f:
            return f.read().casefold()

    def test_every_listing_language_has_its_wear_words(self):
        # A new listing language adds its row here, with the help page its two words come from.
        here = sorted(d for d in os.listdir(os.path.join(p.HERE, p.TEXT_FOLDER)) if not d.startswith("."))
        self.assertEqual(sorted(WEAR_WORDS), here)

    def wear_lines(self, locale):
        """The two lines that name the watch: the one that says Wear OS (the tile), and the bullet after it (the complication)."""
        lines = self.description(locale).splitlines()
        at = [i for i, line in enumerate(lines) if re.search(r"wear[\s-]os", line)]
        self.assertTrue(at and at[0] + 1 < len(lines), f"{locale}: no line names Wear OS, with the complication's after it")
        return lines[at[0]], lines[at[0] + 1]

    @unittest.skipUnless(p.WEAR_ON_PLAY, "the watch is off Play, and so are its two lines")
    def test_each_full_description_names_the_tile_and_the_complication_in_googles_words(self):
        # Each word is matched in its own Wear line, so the same word elsewhere ("carte", "tarjeta") can't hold it.
        for locale, (_, tile, complication, was) in WEAR_WORDS.items():
            with self.subTest(locale=locale):
                tile_line, complication_line = self.wear_lines(locale)
                self.assertIn(tile.casefold(), tile_line, f"{locale}: the tile, as Google's Wear OS Help says it")
                self.assertIn(complication.casefold(), complication_line, f"{locale}: the complication, as Google's Wear OS Help says it")
                text = self.description(locale)
                for old in was:
                    self.assertNotIn(old.casefold(), text, f"{locale}: {old!r} was the word before Google's")


    @unittest.skipIf(p.WEAR_ON_PLAY, "the watch is on Play, and its two lines with it")
    def test_while_the_watch_is_off_play_no_full_description_names_it(self):
        # Its lines leave with it: Play's Wear review reads the description, and a line for a watch that isn't there is untrue.
        for locale in WEAR_WORDS:
            with self.subTest(locale=locale):
                self.assertFalse([l for l in self.description(locale).splitlines() if re.search(r"wear[\s-]os", l)], locale)

if __name__ == "__main__":
    unittest.main()
