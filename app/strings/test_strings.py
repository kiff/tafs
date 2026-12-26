"""The checks over the shared words (README.md): run with
python3 -m unittest discover -s app/strings"""
import glob
import json
import os
import re
import tempfile
import unicodedata
import unittest

import android_literals
import generate
import ios_literals

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))

# The plural forms each language's whole numbers need (CLDR), beside "other".
NEEDS = {lang: set(forms) for lang, forms in generate.PLURALS.items()}

# Lines that read the same in English and another language, on purpose: by language, the keys.
# The lines a language writes as English does, each read and kept on purpose: names (tafs, Coach, Card, Face ID,
# the sample's tafs), units and lines that are only their values, and words the language shares ("Agenda", "Status").
with open(os.path.join(HERE, "same_as_english.json"), encoding="utf-8") as f:
    SAME_AS_ENGLISH = json.load(f)

# The Latin words a language not written in Latin letters may write, each read and kept on purpose: under "all", the names
# and examples any of them writes (tafs, KIFF, Card, Face ID, maria@example.com); under a language, the few more it writes as
# its own users read them (Greek "email" and "online", Hindi's iPhone settings as the phone shows them). Any other Latin word
# in one of these languages is English left in a line. The lists may only shrink.
with open(os.path.join(HERE, "latin_words.json"), encoding="utf-8") as f:
    LATIN_WORDS = json.load(f)
LATIN_WORD = re.compile(r"[A-Za-z][A-Za-z'’]*")
# What a taf may do, and how a step it can't take is said: never a count, a cap of tries or a retry (no digit in any
# language), so no line turns a stop into a number to push past.
PROTECT_PREFIXES = ("protect.", "may_do.")
NO_COUNT_EN = re.compile(r"\b(retry|retries|retried|tries|tried again|attempts?|times)\b", re.IGNORECASE)

# The categories whose act can be asked about (sign-in and money are handed to the person), as tafs cloud serves them.
ASKING_CATEGORIES = {"read", "search", "change", "send", "data_leaving"}


def action_names(lines):
    return {key.removeprefix("protect.action.") for key in lines if key.startswith("protect.action.")}


# A card's line carries a category id (runtime/src/cloud/protect-ask.ts's CATEGORY_IDS) and a kind, and the apps draw
# may_do.category.<id> and may_do.<kind> for it: the words hold the runtime's category ids and a line for each kind the
# apps draw, or an app has no words for a line it's sent.
MAY_DO_KINDS = ("goes_ahead", "asks_first", "hands_to_you", "cant")


def runtime_ids(name, pattern):
    with open(os.path.join(REPO, "runtime", "src", "cloud", name), encoding="utf-8") as f:
        found = re.search(pattern, f.read())
    if not found:
        raise AssertionError(f"{name}: the ids aren't where the words check looks for them")
    return set(re.findall(r'"([a-z_]+)"', found.group(1)))


def may_do_ids(lines, prefix):
    return {key.removeprefix(prefix) for key in lines if key.startswith(prefix) and "." not in key.removeprefix(prefix)}


# "as you would", "like a person", "the way you'd": wording that has a taf, or anyone, act as a person would.
AS_YOU_WOULD = re.compile(r"\b(as|like|the way) (you would|you'd|a person|a human|a real person|you do)\b", re.IGNORECASE)


CALL_TURN_KEYS = ("voice.turn.voice", "voice.turn.said_in_call")


def call_turn_faults(lines_by_lang):
    # A call-turn label is a plain line that names no taf: no placeholder, and not the word "taf", wherever it
    # stands (right after kana, Hangul or Han too, where a word edge is never found; never inside a Latin word).
    faults = []
    for lang, lines in sorted(lines_by_lang.items()):
        for key in CALL_TURN_KEYS:
            line = lines.get(key)
            if not isinstance(line, str) or "{" in line or re.search(r"(?i)(?<![a-z])taf", line):
                faults.append(f"{lang} {key}")
    return faults


CALL_BAR_PLAIN = ("voice.call.mute", "voice.call.unmute", "voice.call.muted")
CALL_STATUS = ("voice.call.listening", "voice.call.thinking", "voice.call.speaking")


def call_bar_faults(lines_by_lang):
    # The call made small (docs/voice.md, "The call made small"): Mute and Unmute are two different lines, and the status while
    # muted is its own line, never one that says the voice is listening, thinking or speaking. The bar's name carries the
    # taf's name ({taf}) and nothing else in braces. The way into the bar has its own name, never End call's.
    faults = []
    for lang, lines in sorted(lines_by_lang.items()):
        plain = [lines.get(k) for k in CALL_BAR_PLAIN]
        if any(not isinstance(line, str) or "{" in line for line in plain):
            faults.append(f"{lang} plain")
            continue
        mute, unmute, muted = plain
        if mute == unmute:
            faults.append(f"{lang} voice.call.unmute")
        if muted in [lines.get(k) for k in CALL_STATUS]:
            faults.append(f"{lang} voice.call.muted")
        if re.findall(r"\{[^}]*\}", lines.get("voice.call.bar_label") or "") != ["{taf}"]:
            faults.append(f"{lang} voice.call.bar_label")
        # The way into the bar makes the call small and never ends it, so its name is never End call's.
        minimize = lines.get("voice.call.minimize")
        if not isinstance(minimize, str) or "{" in minimize or minimize == lines.get("voice.call.end_call"):
            faults.append(f"{lang} voice.call.minimize")
    return faults


def latin_words(text):
    return set(LATIN_WORD.findall(re.sub(r"\{[^}]*\}", "", text)))


# A line that is exactly a glossary term but names a group, where the language says the term in the plural:
# the Record's "Done" filter sits beside "Held" and "Refused", plural as tafs cloud's filters are.
TERM_AS_PLURAL = {"record.filter.done": {"fr": "terminés", "es": "hechas", "it": "fatte", "pt": "concluídas"}}
# A line that is exactly a glossary term but says what just happened, where the language writes the event and not the state:
# the Chrome extension's step log ("Paused", "Stopped" after a step), past tense in Japanese and Polish.
TERM_AS_EVENT = {"extension.step_paused": {"ja": "一時停止しました", "pl": "Wstrzymano"},
                 "extension.step_stopped": {"ja": "中止しました", "pl": "Zatrzymano"}}


def glossary():
    """The glossary's Terms table (docs/languages.md), read as it is: English term to its word in
    each language. The doc stays the one source."""
    with open(os.path.join(REPO, "docs", "languages.md"), encoding="utf-8") as f:
        md = f.read()
    start = md.index("\n## Terms")
    end = md.find("\n## ", start + 1)
    rows = [l for l in md[start:end if end > 0 else len(md)].split("\n") if l.startswith("|")]
    head = [c.strip() for c in rows[0].split("|")[1:-1]]
    assert head == ["English", "German", "French", "Spanish", "Italian", "Portuguese", "Dutch", "Polish"], head
    terms = {}
    for row in rows[2:]:
        cells = [c.strip() for c in row.split("|")[1:-1]]
        english = re.sub(r"\s*\(.*\)$", "", cells[0])
        terms[english] = dict(zip(["en", "de", "fr", "es", "it", "pt", "nl", "pl"], [english] + cells[1:]))
    return terms


def glossary_being_written():
    """The tables under "Korean and Japanese", "Batch 1", "Batch 2", "Batch 3" and "Batch 4" (docs/languages.md): a language that ships before its column joins the
    Terms table is held to its own table, English term to its word ("Approve / Approve once" is two terms)."""
    with open(os.path.join(REPO, "docs", "languages.md"), encoding="utf-8") as f:
        md = f.read()
    codes = {"Korean": "ko", "Japanese": "ja", "Estonian": "et", "Greek": "el", "Lithuanian": "lt", "Latvian": "lv", "Czech": "cs", "Slovak": "sk", "Slovenian": "sl", "Hungarian": "hu", "Romanian": "ro", "Bulgarian": "bg", "Croatian": "hr", "Turkish": "tr", "Indonesian": "id", "Vietnamese": "vi", "Thai": "th", "Traditional Chinese": "zh-Hant", "Serbian": "sr-Latn", "Albanian": "sq", "Georgian": "ka", "Armenian": "hy", "Azerbaijani": "az", "Bengali": "bn", "Hebrew": "he", "Arabic": "ar", "Catalan": "ca", "Macedonian": "mk", "Mongolian": "mn", "Nepali": "ne", "Khmer": "km", "Lao": "lo", "Turkmen": "tk", "Hindi": "hi", "Urdu": "ur", "pt-BR": "pt-BR"}
    tables, rows = [], []
    # Korean and Japanese's tables, batch 1's, then each regional variant's (pt-BR, under "Regional variants").
    text = ""
    for section in ("\n## Korean and Japanese", "\n## Batch 1", "\n## Batch 2", "\n## Batch 3", "\n## Batch 4", "\n## Batch 5", "\n## Batch 6", "\n## Batch 7", "\n## Regional variants"):
        # Every section that opens so ("Batch 3" has more than one piece, Arabic's apart from the others).
        for found in re.finditer(re.escape(section), md):
            start = found.start()
            end = md.find("\n## ", start + 1)
            text += md[start:end if end > 0 else len(md)] + "\n"
    for line in text.split("\n") + [""]:
        if line.startswith("|"):
            rows.append(line)
        elif rows:
            tables.append(rows)
            rows = []
    terms = {}
    for rows in tables:
        head = [c.strip() for c in rows[0].split("|")[1:-1]]
        if len(head) != 2 or head[0] != "English" or head[1] not in codes:
            continue
        for row in rows[2:]:
            english, word = [c.strip() for c in row.split("|")[1:-1]]
            english = re.sub(r"\s*\(.*?\)", "", english)
            word = re.sub(r"\s*\(.*?\)", "", word)
            pairs = list(zip(english.split(" / "), word.split(" / ")))
            assert len(english.split(" / ")) == len(word.split(" / ")), row
            for e, w in pairs:
                terms.setdefault(e.strip(), {})[codes[head[1]]] = w.strip()
    return terms


class SharedWords(unittest.TestCase):
    def setUp(self):
        self.langs = generate.languages()
        self.source = generate.load("en")
        # Every language and each regional variant as the apps read it: its base's lines with its own on top.
        self.lines = generate.load_lines()

    def test_coachs_own_lines_name_coach(self):
        # Eight lines said "Setup" where the person reads "Coach", on Windows on 25 December: what asked, changed or
        # answered in the chat is Coach, by its name, in every language.
        keys = ["coach.answer.approved_more_below", "coach.answer.declined_again_below", "coach.answer_did_not_reach_setup",
                "coach.answer_not_reached", "coach.ask_not_this_cards", "coach.setup_changed_request_see_below",
                "coach.setup_needs", "coach.unknown_answer"]
        for lang, lines in self.lines.items():
            for key in keys:
                if key in lines:
                    with self.subTest(lang=lang, key=key):
                        self.assertIn("Coach", lines[key])

    def test_a_signed_out_phone_is_named_once(self):
        # A phone's own name is "tafs on Android phone" (pair.device_name_of), and the computer's refusal names it:
        # "You're signed out of tafs on {device}" read "tafs on tafs on Android phone" on Windows on 25 December. So the
        # line says the name once, as a name, and says "tafs" no more than the name does.
        for lang, lines in self.lines.items():
            said = lines.get("approval.phone_signed_out")
            name = lines.get("pair.device_name_of")
            if said is None or name is None:
                continue
            with self.subTest(lang=lang):
                own = name.replace("{name}", "Android")
                self.assertEqual(said.replace("{device}", own).count("tafs"), own.count("tafs"), said)

    def test_answer_by_reads_with_a_day_as_well_as_a_time(self):
        # "Answer by" gets the time alone today, and the day with the time on any other day
        # (b-li-answer-by-day). So its words can't be ones that only fit a time: Italian's
        # "entro le" and Portuguese's "até às" name the hours, and "entro le sab 19 dic, 14:05"
        # doesn't read. Home's line says the same words as Needs you's, after its reason, and a
        # hold's alert keeps the same words.
        pinned = {"it": "rispondi entro {time}", "pt": "responda até {time}"}
        for lang, lines in self.lines.items():
            said = lines.get("needs_you.answer_by")
            home = lines.get("home.reason_answer_by")
            if said is None or home is None:
                continue
            with self.subTest(lang=lang):
                self.assertTrue(home.endswith(said), (home, said))
                if lang.split("-")[0] in pinned:
                    self.assertEqual(said, pinned[lang.split("-")[0]])
        # A hold's alert says it too, with the day on another day.
        self.assertIn("Rispondi entro {zone}.", self.lines["it"]["alert.answer_nothing_sent_until_you"])

    def test_no_protect_line_carries_a_count_or_a_retry(self):
        # A wall stops the step and "stuck" is said by what happened, never by how many times: no digit in any language,
        # and no retry or tries in the English the translations follow.
        for lang, lines in self.lines.items():
            for key, line in lines.items():
                if key.startswith(PROTECT_PREFIXES):
                    for text in generate.forms_of(line):
                        self.assertNotRegex(re.sub(r"\{[^}]*\}", "", text), r"\d", f"{lang} {key}: no count in this line")
        for key, line in self.source.items():
            if key.startswith(PROTECT_PREFIXES):
                for text in generate.forms_of(line):
                    self.assertNotRegex(text, NO_COUNT_EN, f"en {key}: say what happened, not how many times")

    def test_the_count_check_still_finds_a_planted_line(self):
        for planted in ("It stopped after 3 tries.", "It retried the step.", "It stopped: the step failed five times."):
            self.assertTrue(re.search(r"\d", planted) or NO_COUNT_EN.search(planted), planted)
        self.assertIsNone(NO_COUNT_EN.search("It stopped: the same step failed the same way again."))

    def test_an_acts_name_is_one_of_the_categories_that_ask(self):
        # protect.ask.what names the act by the category tafs cloud serves, never by a word of its own, so each
        # protect.action.* key is one of the categories that ask (read, search, change, send, data leaving): an extra
        # name could let an app call an act something milder than the category it was held under.
        self.assertEqual(action_names(self.source), ASKING_CATEGORIES)

    def test_the_category_check_still_finds_a_planted_name(self):
        planted = dict(self.source, **{"protect.action.fill": "Fill in a form"})
        self.assertNotEqual(action_names(planted), ASKING_CATEGORIES)
        missing = {k: v for k, v in self.source.items() if k != "protect.action.send"}
        self.assertNotEqual(action_names(missing), ASKING_CATEGORIES)

    def test_the_card_words_hold_the_runtimes_category_ids_and_each_kind(self):
        categories = runtime_ids("protect-ask.ts", r"CATEGORY_IDS = \{([^}]*)\}")
        self.assertEqual(len(categories), 7, "protect-ask.ts's CATEGORY_IDS as read")
        self.assertEqual(may_do_ids(self.source, "may_do.category."), categories)
        for kind in MAY_DO_KINDS:
            self.assertIn(f"may_do.{kind}", self.source, f"no words for a {kind} line")

    def test_the_card_words_check_still_finds_a_planted_id(self):
        categories = runtime_ids("protect-ask.ts", r"CATEGORY_IDS = \{([^}]*)\}")
        renamed = {("may_do.category.signin" if k == "may_do.category.sign_in" else k): v for k, v in self.source.items()}
        self.assertNotEqual(may_do_ids(renamed, "may_do.category."), categories)
        extra = dict(self.source, **{"may_do.category.pay": "Pay"})
        self.assertNotEqual(may_do_ids(extra, "may_do.category."), categories)
        with self.assertRaises(AssertionError):
            runtime_ids("protect-ask.ts", r"CATEGORIES_RENAMED = \{([^}]*)\}")

    def test_the_age_table_is_a_default_and_countries_that_ask_more(self):
        # 16 by default (the GDPR's ceiling), and a country only where its law asks for more.
        table = generate.ages()
        self.assertEqual(table["default"], 16)
        for country, age in table.items():
            if country == "default":
                continue
            self.assertRegex(country, r"^[A-Z]{2}$", "an ISO 3166-1 code, upper case")
            self.assertIsInstance(age, int)
            self.assertGreater(age, table["default"], f"{country}: only a country asking more than the default is listed")
            self.assertLessEqual(age, 21, country)

    def test_the_languages_are_the_eight_then_japanese_and_korean(self):
        # The eight ship, and Korean (complete) and Japanese (complete) with them. A language
        # ships only once every key is there, so no app shows half a language.
        self.assertEqual(self.langs["all"], ["en", "de", "fr", "es", "it", "pt", "nl", "pl", "ja", "ko", "et", "el", "lt", "lv", "cs", "sk", "sl", "hu", "ro", "bg", "hr", "tr", "id", "vi", "th", "zh-Hant", "ar", "sr-Latn", "sq", "ka", "hy", "az", "bn", "he", "ca", "mk", "mn", "ne", "km", "lo", "tk", "hi", "ur"])
        # pt-BR ships as a regional variant of pt (Wave 1, Brazil): its own lines over pt's.
        self.assertEqual(self.langs["shipped"], ["en", "de", "fr", "es", "it", "pt", "nl", "pl", "ko", "ja", "et", "lt", "lv", "cs", "sk", "sl", "hu", "ro", "bg", "hr", "tr", "id", "vi", "th", "zh-Hant", "ar", "sr-Latn", "sq", "ka", "hy", "az", "bn", "he", "ca", "mk", "mn", "ne", "km", "lo", "tk", "hi", "ur", "pt-BR"])
        self.assertIn("en", self.langs["shipped"])
        self.assertTrue(set(self.langs["shipped"]) <= set(self.langs["all"]) | set(self.langs.get("variants", {})))

    def test_every_key_is_named_by_area_and_meaning(self):
        for key in self.source:
            self.assertRegex(key, generate.KEY, key)

    def test_no_two_keys_collide_once_written_for_an_app(self):
        names = [generate.resource_name(k) for k in self.source]
        self.assertEqual(len(names), len(set(names)), "two keys make the same name once their dots are underscores")
        # A key can't be both a line and the start of other keys: Swift nests them.
        for key in self.source:
            self.assertFalse([k for k in self.source if k.startswith(key + ".")], key)

    def test_the_files_are_sorted_by_key(self):
        for lang in self.lines:
            for path, lines in generate.files_of(lang).items():
                self.assertEqual(list(lines), sorted(lines), f"{os.path.relpath(path, REPO)} isn't sorted by key")

    def test_each_feature_has_its_own_file(self):
        # One file per feature in each language: a key lives in its area's file, and in one file only.
        for lang in self.lines:
            for path, lines in generate.files_of(lang).items():
                name = os.path.splitext(os.path.basename(path))[0]
                self.assertEqual(os.path.basename(os.path.dirname(path)), lang, f"{path}: {lang}'s words are in app/strings/{lang}/")
                self.assertEqual([k for k in lines if generate.area(k) != name], [], f"{os.path.relpath(path, REPO)} holds another feature's keys")
                self.assertTrue(lines, f"{os.path.relpath(path, REPO)} is empty: remove it")

    def test_a_key_in_the_wrong_file_or_in_two_is_refused(self):
        with tempfile.TemporaryDirectory() as folder:
            os.makedirs(os.path.join(folder, "en"))
            with open(os.path.join(folder, "en", "home.json"), "w", encoding="utf-8") as f:
                json.dump({"chat.title": "Chat"}, f)
            with self.assertRaises(ValueError):
                generate.load("en", folder)
            with open(os.path.join(folder, "en", "home.json"), "w", encoding="utf-8") as f:
                json.dump({"home.title": "Tafs"}, f)
            with open(os.path.join(folder, "en", "chat.json"), "w", encoding="utf-8") as f:
                json.dump({"chat.title": "Chat", "home.title": "Tafs"}, f)
            with self.assertRaises(ValueError):
                generate.load("en", folder)

    def test_an_old_language_file_beside_its_folder_is_refused(self):
        with tempfile.TemporaryDirectory() as folder:
            generate.save("en", {"home.title": "Tafs"}, folder)
            with open(os.path.join(folder, "en.json"), "w", encoding="utf-8") as f:
                json.dump({"home.title": "Old"}, f)
            with self.assertRaises(ValueError):
                generate.load("en", folder)

    def test_a_line_with_a_control_character_is_refused(self):
        # A line breaks with \n only: a carriage return, a tab, a NUL or a Unicode line separator would end a generated
        # comment early, so loading refuses it, in a plain line and in a count's form alike.
        for bad in ("Chat\r", "Chat\x00", "Ch\tat", "Chat\u2028", "Chat\u0085"):
            for value in (bad, {"one": "Chat", "other": bad}):
                with tempfile.TemporaryDirectory() as folder:
                    generate.save("en", {"chat.title": value}, folder)
                    with self.assertRaises(ValueError, msg=repr(value)):
                        generate.load("en", folder)
        with tempfile.TemporaryDirectory() as folder:
            generate.save("en", {"chat.title": "One line\nand the next"}, folder)
            self.assertEqual(generate.load("en", folder), {"chat.title": "One line\nand the next"})

    def test_a_carriage_return_never_ends_the_swift_comment(self):
        # Even handed one directly, the comment writes it escaped, so nothing after it compiles as Swift.
        swift = generate.ios_swift({"a.b": "x\rstatic var injected = 1"})
        self.assertNotIn("\r", swift)
        self.assertNotIn("\nstatic var injected", swift)
        self.assertIn("/// x\\rstatic var injected = 1", swift)

    def test_saving_writes_one_sorted_file_per_feature(self):
        with tempfile.TemporaryDirectory() as folder:
            generate.save("en", {"home.title": "Tafs", "chat.waiting": "Waiting", "chat.title": "Chat"}, folder)
            self.assertEqual(sorted(os.listdir(os.path.join(folder, "en"))), ["chat.json", "home.json"])
            self.assertEqual(generate.load("en", folder), {"chat.title": "Chat", "chat.waiting": "Waiting", "home.title": "Tafs"})

    def test_no_language_has_a_key_english_lacks(self):
        for lang, lines in self.lines.items():
            self.assertEqual(sorted(set(lines) - set(self.source)), [], lang)

    def test_a_shipped_language_has_every_key(self):
        for lang in self.langs["shipped"]:
            self.assertEqual(sorted(set(self.source) - set(self.lines[lang])), [], lang)

    def test_a_language_not_yet_shipped_lacks_only_the_keys_waits_json_names(self):
        # A language in all and not shipped (Greek) is drawn nowhere yet, so a key written in every shipped language
        # and not in it passes every other check: waits.json names what it lacks, and only that.
        with open(os.path.join(HERE, "waits.json"), encoding="utf-8") as f:
            waits = json.load(f)
        pending = [lang for lang in self.langs["all"] if lang not in self.langs["shipped"]]
        self.assertEqual(sorted(k for k in waits if k != "about"), sorted(lang for lang in pending if waits.get(lang)))
        for lang in pending:
            self.assertEqual(sorted(set(self.source) - set(self.lines[lang])), sorted(waits.get(lang, [])), lang)

    def test_a_call_turns_labels_name_no_taf_in_any_language(self):
        # A call's turns in the chat (docs/voice.md, What is kept): the voice's turn is labelled as the voice's, never with the
        # taf's name, so nobody reads it as the taf's answer; and the mark on every spoken turn is one plain line.
        self.assertEqual(call_turn_faults(self.lines), [])

    def test_the_call_turn_check_still_finds_a_planted_taf(self):
        planted = {"en": dict(self.lines["en"], **{"voice.turn.voice": "{taf}"}),
                   "fr": dict(self.lines["fr"], **{"voice.turn.said_in_call": "Dit par taf"}),
                   "ja": dict(self.lines["ja"], **{"voice.turn.voice": "あなたのtaf"}),
                   "zh-Hant": dict(self.lines["zh-Hant"], **{"voice.turn.said_in_call": "通話中taf說的話"})}
        self.assertEqual(call_turn_faults(planted), ["en voice.turn.voice", "fr voice.turn.said_in_call",
                                                     "ja voice.turn.voice", "zh-Hant voice.turn.said_in_call"])

    def test_the_call_bar_says_muted_only_when_muted_in_every_language(self):
        self.assertEqual(call_bar_faults(self.lines), [])

    def test_the_call_bar_check_still_finds_a_planted_fault(self):
        planted = {"en": dict(self.lines["en"], **{"voice.call.muted": self.lines["en"]["voice.call.listening"]}),
                   "de": dict(self.lines["de"], **{"voice.call.unmute": self.lines["de"]["voice.call.mute"]}),
                   "ja": dict(self.lines["ja"], **{"voice.call.bar_label": "通話を開く"}),
                   "ar": dict(self.lines["ar"], **{"voice.call.muted": "{taf}"}),
                   "fr": dict(self.lines["fr"], **{"voice.call.bar_label": "Ouvrir l’appel avec {taf} ({name})"}),
                   "ko": dict(self.lines["ko"], **{"voice.call.minimize": self.lines["ko"]["voice.call.end_call"]})}
        self.assertEqual(call_bar_faults(planted), ["ar plain", "de voice.call.unmute", "en voice.call.muted",
                                                    "fr voice.call.bar_label", "ja voice.call.bar_label",
                                                    "ko voice.call.minimize"])

    def test_every_phone_line_the_chrome_extension_shows_is_here(self):
        # The extension carries its own area and these lines of the phones' (chrome.py); a key renamed or removed here would
        # otherwise just drop out of its catalogs, and the extension would show the line's name.
        import chrome
        self.assertEqual([k for k in chrome.EXTENSION_KEYS.values() if k not in self.source], [])
        self.assertEqual([k for k in chrome.EXTENSION_KEYS.values() if chrome.is_chromes(k)], [])

    def test_every_extension_note_names_a_line_it_carries(self):
        import chrome
        with open(chrome.NOTES, encoding="utf-8") as f:
            notes = json.load(f)
        self.assertEqual(sorted(set(notes) - set(chrome.names(self.source))), [])

    def test_android_holds_every_key_held_json_names(self):
        # The app refuses a served line for each key words_values.json holds: it must be every key held.json's rule names.
        import android
        import chrome
        import served
        rules = served.load_held()
        phone = generate.phone_lines(self.source, chrome)  # the lines Android writes: never the Chrome extension's own
        want = sorted(k for k in phone if served.held(k, rules))
        self.assertGreater(len(want), 1000)
        with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "android", "app", "src", "main", "res",
                               "raw", "words_values.json"), encoding="utf-8") as f:
            self.assertEqual(json.load(f)["held"], want)
        self.assertEqual(android.held_keys(phone), want)

    def test_android_stops_without_held_json(self):
        # No held.json is no build, never a build that holds nothing.
        import android
        with tempfile.TemporaryDirectory() as empty:
            with self.assertRaises(FileNotFoundError):
                android.held_keys(self.source, folder=empty)

    def test_every_phone_line_the_watch_shows_is_here(self):
        # The Wear OS watch carries its own area and these lines of the phone's (android.py); a key renamed or removed
        # here would otherwise just drop out of the watch's files.
        import android
        self.assertEqual([k for k in android.WEAR_KEYS if k not in self.source], [])

    def test_a_line_is_a_text_or_a_count_everywhere(self):
        for lang, lines in self.lines.items():
            for key, line in lines.items():
                self.assertEqual(isinstance(line, dict), isinstance(self.source[key], dict), f"{lang} {key}")
                for text in generate.forms_of(line):
                    self.assertIsInstance(text, str, f"{lang} {key}")
                    self.assertTrue(text.strip(), f"{lang} {key} is empty")

    def test_a_count_has_the_forms_its_language_needs(self):
        for lang, lines in self.lines.items():
            for key, line in lines.items():
                if not isinstance(line, dict):
                    continue
                self.assertEqual(sorted(set(line) - set(generate.PLURAL_FORMS)), [], f"{lang} {key}")
                self.assertEqual(sorted((NEEDS[lang.split("-")[0]] | {"other"}) - set(line)), [], f"{lang} {key} lacks a plural form")
                # A form needn't show the number ("All of the Cards"), but the count is always its first value.
                self.assertEqual(generate.arguments(key, self.lines["en"])[0], "count", f"{lang} {key}")

    def test_a_line_has_the_same_placeholders_in_every_language(self):
        for lang, lines in self.lines.items():
            for key, line in lines.items():
                want = set(generate.placeholders(self.source[key]))
                for text in generate.forms_of(line):
                    got = set(generate.names_in(text))
                    # A count's form may leave the number out ("One request", "All of the Cards").
                    extra_ok = {"count"} if isinstance(line, dict) else set()
                    self.assertTrue(got <= want and want - got <= extra_ok, f"{lang} {key}: {sorted(got)} != {sorted(want)}")
                    self.assertNotRegex(generate.PLACEHOLDER.sub("", text), r"[{}]", f"{lang} {key} has a stray brace")
                    if lang not in generate.POSSESSIVE:
                        self.assertNotIn("|possessive}", text, f"{lang} {key}: {lang} has no possessive rule; word the line around the name")
                    if lang not in generate.THIS:
                        self.assertNotRegex(text, r"\|[Tt]his\}", f"{lang} {key}: {lang} has no rule for \"this\"; write the word in the line")

    def test_solos_lines_give_kiffs_included_credits_in_every_language(self):
        # Solo's row and page give its month's credits as a figure: KIFF's (meter.SoloIncludedCredits), which tafs cloud
        # keeps as SOLO_INCLUDED_CREDITS once it says them too. Every language gives the same figure, in its own digits.
        want = "500"
        credits = os.path.join(REPO, "runtime", "src", "cloud", "credits.ts")
        if os.path.exists(credits):
            found = re.search(r"SOLO_INCLUDED_CREDITS\s*=\s*(\d+)", open(credits, encoding="utf-8").read())
            if found:
                want = found.group(1)
        for lang, lines in self.lines.items():
            for key in ("billing.tafs_kiff_one_person_every", "billing.one_person_tafs_kiff_your", "billing.solo_on"):
                line = lines.get(key)
                if not isinstance(line, str):
                    continue
                digits = "".join(str(unicodedata.digit(c)) if c.isdigit() else " " for c in line).split()
                self.assertIn(want, digits, f"{lang} {key}: Solo's {want} credits")

    def test_khmer_writes_western_digits_as_the_apps_format_them(self):
        # docs/languages.md: Khmer's numbers are Western digits. Every app formats a Khmer count and date with 0–9 (km's
        # default numbering), so a Khmer digit in a line would put two digit systems on one screen.
        for key, line in self.lines["km"].items():
            for text in generate.forms_of(line):
                self.assertFalse(any("០" <= c <= "៩" for c in text), f"km {key}: write 0–9, not Khmer digits")

    def test_a_right_to_left_language_writes_its_menu_arrows_pointing_left(self):
        # "→" and "←" don't mirror with the text direction, so an Arabic or Hebrew line writes each arrow the other way
        # round: "←" where English writes "→" (a menu's way on), "→" where English writes "←" (the extension's Back).
        # "‹" and "›" do mirror, and stay as English writes them.
        for lang in ("ar", "he"):
            for key, line in self.lines[lang].items():
                english = "".join(generate.forms_of(self.source[key]))
                for text in generate.forms_of(line):
                    if "←" not in english:
                        self.assertNotIn("→", text, f"{lang} {key}: write ← in a right-to-left language")
                    if "→" not in english:
                        self.assertNotIn("←", text, f"{lang} {key}: English's ← is → in a right-to-left language")
                if "→" in english:
                    self.assertIn("←", "".join(generate.forms_of(line)), f"{lang} {key}: English has →, so this line writes ←")
                if "←" in english:
                    self.assertIn("→", "".join(generate.forms_of(line)), f"{lang} {key}: English has ←, so this line writes →")

    def test_a_right_to_left_language_writes_menu_chevrons_as_english_does(self):
        # "›" and "‹" mirror with the text direction, so a right-to-left line writes each one where English does: a path
        # such as Account › Devices keeps "›", and a Back keeps "‹". The apps that don't mirror them swap them as they draw.
        for lang in ("ar", "he", "ur"):
            for key, line in self.lines[lang].items():
                english = "".join(generate.forms_of(self.source[key]))
                text = "".join(generate.forms_of(line))
                for mark in ("›", "‹"):
                    if mark not in english:
                        self.assertNotIn(mark, text, f"{lang} {key}: write the chevron English writes")

    def test_a_right_to_left_language_points_a_closed_disclosure_along_its_line(self):
        # "▸" doesn't mirror with the text direction either, so where English's closed disclosure writes "▸", a right-to-left
        # line writes "◂", which points along the line from its start. "▾" (open) points down in both directions.
        for lang in ("ar", "he", "ur"):
            for key, line in self.lines[lang].items():
                english = "".join(generate.forms_of(self.source[key]))
                text = "".join(generate.forms_of(line))
                self.assertNotIn("▸", text, f"{lang} {key}: write ◂ in a right-to-left language")
                if "▸" in english:
                    self.assertIn("◂", text, f"{lang} {key}: English has ▸, so this line writes ◂")

    def test_a_right_to_left_language_keeps_a_reference_number_in_its_own_left_to_right_run(self):
        # After an Arabic letter the digits of "#5098" become Arabic-script digits (bidi rule W2), which leaves the "#" outside
        # their run: "7802#". A reference written in a line is wrapped in U+2066 … U+2069 so it reads "#7802".
        for lang in ("ar", "he"):
            for key, line in self.lines[lang].items():
                for text in generate.forms_of(line):
                    for found in re.finditer(r"#\d+", text):
                        self.assertEqual(text[max(0, found.start() - 1):found.start()], "\u2066", f"{lang} {key}: isolate {found.group()}")
                        self.assertEqual(text[found.end():found.end() + 1], "\u2069", f"{lang} {key}: close the isolate after {found.group()}")

    def test_what_didnt_go_through_is_quoted_in_each_languages_own_marks(self):
        # {what} is the prompt the person signed or a title ("Pair Pixel 8?", "Unpair Office Chrome", a card's title), so
        # the line names it as a quotation, whatever its grammar: never "Pair Pixel 8? didn't go through" nor an imperative
        # as a subject. Each language uses its own marks, as its other lines do (docs/languages.md). In ar, he and ur the
        # quoted span is a first-strong isolate, so a left-to-right name in it keeps its order.
        marks = {"en": "“”", "de": "„“", "es": "«»", "it": "«»", "pt": "«»", "nl": "‘’", "pl": "„”", "ko": "“”",
                 "ja": "「」", "et": "„”", "el": "«»", "lt": "„“", "lv": "“”", "cs": "„“", "sk": "„“", "sl": "»«", "hu": "„”",
                 "ro": "„”", "bg": "„“", "hr": "„“", "tr": "“”", "id": "“”", "vi": "“”", "th": "“”", "zh-Hant": "「」",
                 "sr-Latn": "„“", "sq": "“”", "ka": "„“", "hy": "«»", "az": "«»", "bn": "«»", "ca": "«»", "mk": "„“",
                 "mn": "“”", "ne": "“”", "km": "“”", "lo": "“”", "tk": "“”", "hi": "“”", "ar": "«»", "he": "«»", "ur": "«»"}
        for lang in self.langs["all"]:
            if lang == "fr":
                quoted = "«\u202f{what}\u202f»"
            elif lang in ("ar", "he", "ur"):
                quoted = marks[lang][0] + "\u2068{what}\u2069" + marks[lang][1]
            else:
                quoted = marks[lang][0] + "{what}" + marks[lang][1]
            for key in ("common.didnt_go_through", "common.didnt_go_through_unconfirmed"):
                self.assertIn(quoted, self.lines[lang][key], f"{lang} {key}: quote {{what}} as {quoted}")

    def test_french_spaces_before_its_high_marks_never_break(self):
        # French puts a space before : ; ? ! and inside « », and that space must never break: a plain one lets a line
        # end on "réessayer" and start the next on a lone "?". The colon takes a no-break space (U+00A0); ; ? ! and the
        # guillemets a narrow no-break space (U+202F), as French typesetting has it (docs/languages.md).
        import re
        for key, line in self.lines["fr"].items():
            for text in generate.forms_of(line):
                self.assertNotRegex(text, r"(?<=\S)[ \u202f]:(?!\d)", f"fr {key}: a no-break space (U+00A0) before :")
                self.assertNotRegex(text, r"(?<=\S)[ \u00a0][;?!]", f"fr {key}: a narrow no-break space (U+202F) before ; ? !")
                self.assertNotRegex(text, r"«[ \u00a0]|[ \u00a0]»", f"fr {key}: a narrow no-break space (U+202F) inside « »")

    def test_a_taf_is_neuter_in_dutch(self):
        # Dutch writes "het taf" (docs/languages.md, the Dutch row): elk, dit, dat and welk taf, "een ander taf", and
        # "dat" after it. Lines that mixed "het taf" and "de taf" put both on one screen.
        import re
        # "dat" after it, never "die" ("elk taf, die met Coach inbegrepen" keeps its comma: that "die" is the chats).
        # The page consent's words are versioned (PAGE_CONSENT_VERSION): its "taf die" changes with its next version,
        # and its article is checked as any line's is.
        article = re.compile(r"\b(de|elke|deze|die|welke|andere|nieuwe)\s+taf\b", re.IGNORECASE)
        relative = re.compile(r"\btaf\s+die\b", re.IGNORECASE)
        for key, line in self.lines["nl"].items():
            for text in generate.forms_of(line):
                self.assertNotRegex(text, article, f"nl {key}: a taf is neuter (het, elk, dit, dat, welk taf)")
                if not key.startswith("extension.page_consent"):
                    self.assertNotRegex(text, relative, f"nl {key}: \"dat\" after a taf, not \"die\"")

    def test_no_line_says_a_taf_or_a_person_acts_as_you_would(self):
        # A taf searches smartly, as itself: no line says anyone acts "as you would" or "like a person", which reads as
        # impersonating someone. The translations follow the English.
        for key, line in self.source.items():
            for text in generate.forms_of(line):
                self.assertNotRegex(text, AS_YOU_WOULD, f"en {key}: say what it does, not that it acts as you would")

    def test_the_as_you_would_check_still_finds_a_planted_line(self):
        for planted in ("Give it a task, as you would the live Refunds.", "It searches like a person.",
                        "It browses the way you would."):
            self.assertRegex(planted, AS_YOU_WOULD, planted)
        self.assertNotRegex("Give it a task that uses the change, the kind the live Refunds gets.", AS_YOU_WOULD)

    def test_a_macs_own_sentence_sits_beside_the_phones_and_names_the_macs_settings(self):
        # A `*_mac` line that isn't a Touch ID prompt (no "prompt" in its key) is a whole sentence for
        # the Mac: its phone line is beside it, it opens with a capital and ends with a stop, and a
        # line that sends the person to settings names macOS's own, for macOS 13 on and for macOS 12,
        # never the iPhone's Settings path.
        for lang, lines in self.lines.items():
            for key, line in lines.items():
                if not key.endswith("_mac") or "prompt" in key:
                    continue
                self.assertIn(key[:-len("_mac")], self.source, f"{key}: the phone's line beside it")
                for text in generate.forms_of(line):
                    bare = generate.PLACEHOLDER.sub("", text).strip()
                    # A script with no capitals (Arabic, Korean, Japanese) opens a sentence with its first letter. So does
                    # Georgian: Unicode gives its letters (Mkhedruli) an upper case (Mtavruli), but a sentence isn't written in it.
                    first = bare[:1]
                    self.assertTrue(first.isupper() or first.lower() == first.upper() or "GEORGIAN" in unicodedata.name(first, ""),
                                    f"{lang} {key} doesn't open a sentence: {text!r}")
                    # Armenian ends a sentence with its own full stop, "։" (U+0589); Bengali with the danda, "।" (U+0964); Khmer with the khan, "។" (U+17D4).
                    self.assertTrue(bare.endswith((".", "!", "?", "。", "։", "।", "។", "۔")), f"{lang} {key} doesn't end a sentence: {text!r}")
                    phone = self.lines[lang][key[:-len("_mac")]]
                    if "›" in (phone if isinstance(phone, str) else "") and key.startswith("voice."):
                        self.assertIn("macOS 12", text, f"{lang} {key}: macOS 12's path too")
                        self.assertNotEqual(text.split("›")[0], phone.split("›")[0], f"{lang} {key} sends the person to the iPhone's Settings")

    def test_a_macs_touch_id_reason_continues_the_systems_sentence(self):
        # A Mac's Touch ID prompt puts the reason after its own "<app> is trying to" ("tafs está intentando"),
        # so a prompt's `*_mac` line (a key with "prompt" in it) is a verb phrase that continues it: no capital to
        # open it, no final stop. Each has the phone's line beside it, which shows the reason alone, as a
        # sentence. Other `*_mac` lines (a Mac's own sentence) are sentences.
        for lang, lines in self.lines.items():
            for key, line in lines.items():
                if not (key.endswith("_mac") and "prompt" in key):
                    continue
                self.assertIn(key[:-len("_mac")], self.source, f"{key}: the phone's line beside it")
                for text in generate.forms_of(line):
                    bare = generate.PLACEHOLDER.sub("", text).lstrip()
                    self.assertFalse(bare[:1].isupper(), f"{lang} {key} opens with a capital: {text!r}")
                    self.assertFalse(text.rstrip().endswith((".", "!", "?", "。", "।", "។", "۔")), f"{lang} {key} ends a sentence: {text!r}")

    def test_a_shipped_language_isnt_left_in_english(self):
        for lang in self.langs["shipped"]:
            if lang == "en":
                continue
            same = [k for k, line in self.lines[lang].items()
                    if line == self.source[k] and k not in SAME_AS_ENGLISH.get(lang, SAME_AS_ENGLISH.get(lang.split("-")[0], ()))]
            self.assertEqual(same, [], lang)

    def test_a_language_not_written_in_latin_letters_leaves_no_english_word_in_a_line(self):
        # A line that isn't the same as English can still keep one English word ("key", "card", "inbox"). Where a language
        # isn't written in Latin letters, every Latin word in its lines is a kept name or one of its own kept words.
        for lang in sorted(set(LATIN_WORDS) - {"all"}):
            kept = set(LATIN_WORDS["all"]) | set(LATIN_WORDS[lang])
            for key, line in self.lines[lang].items():
                for text in generate.forms_of(line):
                    left = sorted(latin_words(text) - kept)
                    self.assertEqual(left, [], f"{lang} {key}: write {left} in {lang}, or keep it in latin_words.json on purpose")

    def test_every_kept_latin_word_is_still_written(self):
        written = {lang: set().union(*(latin_words(text) for line in self.lines[lang].values() for text in generate.forms_of(line)))
                   for lang in set(LATIN_WORDS) - {"all"}}
        for lang, words in LATIN_WORDS.items():
            self.assertEqual(words, sorted(set(words)), f"latin_words.json {lang}: sorted, once each")
            if lang == "all":
                self.assertEqual([w for w in words if not any(w in seen for seen in written.values())], [], "all")
            else:
                self.assertEqual(sorted(set(words) - written[lang]), [], f"{lang}: take a word no line writes out of latin_words.json")

    def test_every_line_kept_as_english_still_is(self):
        # A line kept as English that is then translated, or removed, comes off same_as_english.json.
        for lang, keys in SAME_AS_ENGLISH.items():
            stale = [k for k in keys if self.lines[lang].get(k) != self.source.get(k)]
            self.assertEqual(stale, [], f"{lang}: no longer the same as English")

    def test_a_line_that_is_a_glossary_term_is_that_term_in_every_language(self):
        terms = glossary()
        self.assertIn("Approve once", terms)
        # A shipped language not yet in the Terms table (ko, ja, et, lt, lv) is held to its own table ("Korean and
        # Japanese", "Batch 1").
        for english, words in glossary_being_written().items():
            for lang, word in words.items():
                if lang in self.langs["shipped"]:
                    terms.setdefault(english, {}).setdefault(lang, word)
        for lang in self.langs["shipped"]:
            self.assertTrue(any(lang in words for words in terms.values()), f"{lang} ships with no glossary")
        for key, english in self.source.items():
            if isinstance(english, dict) or english not in terms:
                continue
            for lang in self.langs["shipped"]:
                lines = self.lines[lang]
                if key in lines and lang in terms[english]:
                    want = {**TERM_AS_PLURAL, **TERM_AS_EVENT}.get(key, {}).get(lang, terms[english][lang])
                    self.assertEqual(lines[key].lower(), want.lower(), f"{lang} {key}")

    def test_the_generated_files_are_what_the_generator_writes(self):
        for path, text in generate.generated().items():
            self.assertTrue(os.path.exists(path), os.path.relpath(path, REPO))
            with open(path, encoding="utf-8") as f:
                self.assertEqual(f.read(), text, f"{os.path.relpath(path, REPO)} is out of date: run python3 app/strings/generate.py")



# Czech, Slovak, Slovenian and Lithuanian address the person formally (docs/languages.md): vy, vy, vi and jūs, with
# the verbs to match. These are the informal forms, as runtime/test/formal-register-words.test.ts checks tafs cloud's
# words for them: "you" and "your"; the verb endings only the informal "you" takes; the past tense ("…l jsi", "…l si");
# and Czech and Slovak 2nd-person imperatives, as their buttons are infinitives. Formal "váš", "vaš" and "naš" are left out.
_L = "A-Za-zÀ-ž"


def _word(alts):
    return re.compile(f"(?<![{_L}])(?:{alts})(?![{_L}])")


def _imperative(verbs):
    return _word("|".join(f"[{v[0]}{v[0].upper()}]{v[1:]}" for v in verbs.split()))


_CS, _SK = "a-zěščřžýáíéůúťďňóA-ZĚŠČŘŽÝÁÍÉŮÚŤĎŇÓ", "a-zäôčďľňšťžýáíéóúŕĺA-ZÄÔČĎĽŇŠŤŽÝÁÍÉÓÚŔĹ"
_SL, _LT = "a-zčšžA-ZČŠŽ", "a-ząčęėįšųūžA-ZĄČĘĖĮŠŲŪŽ"
INFORMAL = {
    "cs": [
        _word("[Tt]ebe|[Tt]obě|[Tt]ebou|[Tt]vůj|[Tt]vou|[Tt]v(?:oj|é|á|ého|ém|ým|ými|ých)[a-zěščřžýáíéůú]*|[Jj]si"),
        _word(f"(?![VvNn]áš)[{_CS}]+(?:eš|íš|áš)"),
        _imperative("otevři zkus připoj přidej pošli použij požádej vyber zkontroluj nainstaluj odeber žádej přečti "
                    "podívej klepni zadej zvol povol zruš ulož smaž odpověz přihlas odhlas napiš změň počkej spusť schval spáruj"),
    ],
    "sk": [
        _word("[Tt]y|[Tt]eba|[Tt]ebe|[Tt]ebou|[Tt]voj[a-zäôčďľňšťžýáíéóúŕĺ]*"),
        _word(f"(?![VvNn]áš)[{_SK}]+(?:eš|íš|áš)"),
        _word(f"[{_SK}]+l[ao]? si"),
        _imperative("otvor skús pripoj pridaj pošli použi požiadaj vyber skontroluj nainštaluj odstráň povoľ žiadaj "
                    "prečítaj pozri klepni zadaj zvoľ zruš ulož zmaž odpovedz prihlás odhlás napíš zmeň počkaj spusti schváľ spáruj"),
    ],
    "sl": [
        _word("[Tt]vo[jg][a-zčšž]*|[Tt]ebe|[Tt]ebi|[Tt]abo|zate|Ti si"),
        _word(f"(?![VvNn]aš)[{_SL}]+(?:aš|eš|iš)"),
        _word(f"[{_SL}]+l[aio]? si"),
    ],
    "lt": [
        _word("[Tt]u|[Tt]avo|[Tt]au|[Tt]ave|[Tt]avęs|[Tt]avimi"),
        _word(f"[{_LT}]+(?:ysi|eisi|ksi|tum)"),
    ],
}


def informal_lines(lang, lines):
    """The (key, form) of each line in the informal register; values like {sites} are taken out first."""
    found = []
    for key, text in sorted(lines.items()):
        if not isinstance(text, str):
            continue
        text = re.sub(r"\{[^}]*\}", " ", text)
        for pattern in INFORMAL[lang]:
            m = pattern.search(text)
            if m:
                found.append((key, m.group(0)))
                break
    return found


class FormalRegister(unittest.TestCase):
    def test_czech_slovak_slovenian_and_lithuanian_address_the_person_formally(self):
        for lang in INFORMAL:
            lines = {}
            folder = os.path.join(HERE, lang)
            for name in sorted(os.listdir(folder)):
                if name.endswith(".json"):
                    with open(os.path.join(folder, name), encoding="utf-8") as f:
                        lines.update(json.load(f))
            with self.subTest(lang=lang):
                self.assertEqual(informal_lines(lang, lines), [])

    def test_the_check_still_finds_an_informal_line(self):
        for lang, line in [("cs", "Zkontroluj to a spáruj znovu."), ("cs", "Vrátí se, až je znovu připojíš."),
                           ("sk", "Setup túto žiadosť zmenil: pozri nižšie"), ("sk", "Pripojil si Slack."),
                           ("sl", "Vrnejo se šele, ko jih znova povežeš."), ("lt", "Nieko nesiunčiama, kol neleisi.")]:
            with self.subTest(lang=lang, line=line):
                self.assertNotEqual(informal_lines(lang, {"k": line}), [])
        for lang, line in [("cs", "Zkontrolujte to a spárujte znovu."), ("sk", "Prečítajte si ho."),
                           ("sl", "Preverite in seznanite znova."), ("lt", "Patvirtinti dar kartą")]:
            with self.subTest(lang=lang, line=line):
                self.assertEqual(informal_lines(lang, {"k": line}), [])

# Catalan, Estonian and Latvian address the person informally, and Hebrew as one reader (docs/languages.md): tu, sina,
# tu, and the masculine singular or an impersonal "יש ל…". These are the formal and plural forms, which the extension's
# own lines (`extension.*`) mixed in until all four read one way: "your" and "you" in the formal or plural, and the
# verb forms only that "you" takes. Catalan, Latvian and Hebrew are held to it in every file; Estonian in the extension's.
_CA, _ET, _LV = "a-zàèéíïòóúüç·A-ZÀÈÉÍÏÒÓÚÜÇ", "a-zäöõüšžA-ZÄÖÕÜŠŽ", "a-zāčēģīķļņšūžA-ZĀČĒĢĪĶĻŅŠŪŽ"
FORMAL = {
    "ca": [
        _word("[Vv]ostr[ea]s?|[Vv]ostè|[Vv]ós|us"),
        _word("[Pp]odeu|[Vv]oleu|[Vv]ulgueu|[Ff]eu|[Ss]ou|[Hh]eu|[Hh]àgiu|[Tt]eniu|[Vv]eieu"),
        _imperative("envieu escriviu inicieu deixeu fixeu torneu aproveu obriu toqueu retireu canvieu trieu"),
    ],
    "et": [
        _word("[Tt]eie|[Tt]eil|[Tt]eid|[Tt]eile|[Tt]eilt|[Tt]e"),
        _word(f"[{_ET}]+(?:ate|ete|ite|ute)"),
        _imperative("saatke lubage kinnitage klõpsake proovige vaadake avage sisestage"),
    ],
    "lv": [
        _word("[Jj]ūs|[Jj]ums|[Jj]ūsu|[Jj]ūs[uaā][ms]?"),
        _word(f"[{_LV}]+(?:at|iet|siet|ieties)"),
        # "-āt" is also every infinitive ("strādāt", "apstiprināt"), so the formal forms in "-āt" and "-aties" are named.
        _word("[Ss]ūtāt|[Rr]akstāt|[Ll]asāt|[Gg]aidāt|[Mm]ēģināt|[Vv]ēlaties|[Gg]ribat|[Zz]ināt|[Rr]edzat|[Dd]arāt"),
    ],
    "he": [
        re.compile("שלכם|שלכן|אתם|אתן|לכם|אתכם|אתכן"),
        re.compile(r"(?:^|\s)(?:[ושלבכ]|כש)?(?:בדקו|נסו|הקלידו|לחצו|שלחו|פתחו|אשרו|תרצו|כיביתם|כתבתם|שלחתם)(?=$|[\s.,:;!?])"),
    ],
}
# Words that look formal but aren't: Estonian plural genitives in "-ate"/"-ete"/"-ite"/"-ute", and Latvian words in
# "-at"/"-iet" that aren't verbs in the formal "you" (an infinitive "pāriet", "tāpat", "pat", "mazliet"), and the
# infinitive buttons "Mēģināt vēlreiz" and "Mēģināt atbildi", and "nevar zināt".
NOT_FORMAL = {
    "et": _word("täiskasvanute|ebaõnnestumiste|korduvate|vahekaartide|kaardinumbrite|saitide|lehtede|sõnumite|väljade|"
                "paroolide|numbrite|tafide|failide|sammude|piltide|kiirete|pikkade|lühikeste|ülejäänute|tööriistade|"
                "rakenduste|ühenduste|seadete|kontode|teadete|tegevuste|vastuste|küsimuste|vigade|minutite|sekundite|"
                "katsete|lubade|nõuete|reeglite|hinnete|kuupäevade|summade|maksete|kaartide|aadresside|"
                "salasõnade|koodide|õiguste|näite|lõpute|algusete"),
    "lv": _word("[Pp]āriet|[Aa]iziet|neaiziet|tāpat|[Kk]at|[Pp]at|[Mm]azliet|Mēģināt (?:vēlreiz|atbildi)|nevar zināt"),
}


def formal_lines(lang, lines):
    """The (key, form) of each line in the formal or plural register; values like {sites} are taken out first."""
    found = []
    for key, text in sorted(lines.items()):
        if not isinstance(text, str):
            continue
        text = re.sub(r"\{[^}]*\}", " ", text)
        if lang in NOT_FORMAL:
            text = NOT_FORMAL[lang].sub(" ", text)
        for pattern in FORMAL[lang]:
            m = pattern.search(text)
            if m:
                found.append((key, m.group(0)))
                break
    return found


# taf takes no endings in Latvian and no plural "s" in Catalan (docs/languages.md): "tavi taf", "els teus taf". "tafs" alone
# is the app's name in both, so these are the forms only the word taf takes: a Latvian ending, a Catalan "tafs" after
# an article or a "your".
TAF_FORMS = {
    "ca": _word("(?:[Ee]ls|[Dd]els|[Aa]ls|[Pp]els|[Aa]quests|[Tt]eus|[Ss]eus|[Vv]ostres|[Nn]ostres) tafs"),
    "lv": _word("[Tt]af(?:a|am|u|i|iem|us|os|ā)"),
}


def taf_forms(lang, lines):
    """The (key, form) of each line where taf takes an ending or a plural "s"."""
    found = []
    for key, text in sorted(lines.items()):
        if isinstance(text, str):
            m = TAF_FORMS[lang].search(text)
            if m:
                found.append((key, m.group(0)))
    return found


def _lines(lang, name=None):
    lines = {}
    for path in sorted(glob.glob(os.path.join(HERE, lang, (name or "*") + ".json"))):
        with open(path, encoding="utf-8") as f:
            lines.update(json.load(f))
    return lines


class InformalRegister(unittest.TestCase):
    def test_the_extension_speaks_to_you_one_way_in_catalan_estonian_latvian_and_hebrew(self):
        for lang in FORMAL:
            with self.subTest(lang=lang):
                self.assertEqual(formal_lines(lang, _lines(lang, "extension")), [])

    def test_catalan_latvian_and_hebrew_speak_to_you_one_way_in_every_file(self):
        for lang in ("ca", "lv", "he"):
            with self.subTest(lang=lang):
                self.assertEqual(formal_lines(lang, _lines(lang)), [])

    def test_taf_takes_no_ending_in_latvian_and_no_plural_in_catalan(self):
        for lang in TAF_FORMS:
            with self.subTest(lang=lang):
                self.assertEqual(taf_forms(lang, _lines(lang)), [])

    def test_the_check_still_finds_a_taf_form(self):
        for lang, line in [("ca", "Els teus tafs encara no fan imatges a Chrome."), ("ca", "les execucions dels teus tafs"),
                           ("lv", "Tavi tafi tur var strādāt."), ("lv", "Pievieno tafam krātuvi."), ("lv", "Cits tafu")]:
            with self.subTest(lang=lang, line=line):
                self.assertNotEqual(taf_forms(lang, {"k": line}), [])
        for lang, line in [("ca", "Els teus taf encara no fan imatges a Chrome."), ("ca", "tafs guarda la teva clau xifrada."),
                           ("lv", "Tavi taf tur var strādāt."), ("lv", "tafs to neredz."), ("lv", "Tafs")]:
            with self.subTest(lang=lang, line=line):
                self.assertEqual(taf_forms(lang, {"k": line}), [])

    def test_the_check_still_finds_a_formal_line(self):
        for lang, line in [("ca", "Podeu enviar un missatge sense la pàgina."), ("ca", "Opcional: envieu la pàgina on sou."),
                           ("ca", "Coach i els vostres tafs llegeixen la pàgina."),
                           ("et", "See leht läheb teie sõnumiga kaasa."), ("et", "Valikuline: saatke leht Coachile."),
                           ("et", "Kui saadate siin sõnumi Coachile."),
                           ("lv", "Šī lapa aiziet līdzi jūsu ziņai."), ("lv", "Katru palaišanu redzat šeit."),
                           ("lv", "Kad šeit sūtāt ziņu Coach."), ("lv", "Atstājiet tukšu."), ("lv", "Pierakstieties vietnē."),
                           ("ca", "Retireu el vostre consentiment."), ("ca", "Trieu el taf i després inicieu la sessió."), ("he", "ולהפסיק את זה כאן מתי שתרצו."), ("he", "הודעה וכתבתם אותה."),
                           ("he", "הדף שאתם נמצאים בו לא נשלח."), ("he", "בדקו את הסכום הכולל בדף.")]:
            with self.subTest(lang=lang, line=line):
                self.assertNotEqual(formal_lines(lang, {"k": line}), [])
        for lang, line in [("ca", "Pots enviar un missatge sense la pàgina."), ("ca", "Opcional: envia la pàgina on ets."),
                           ("et", "See leht läheb sinu sõnumiga kaasa."), ("et", "Pausil korduvate ebaõnnestumiste järel"),
                           ("lv", "Šī lapa aiziet līdzi tavai ziņai."), ("lv", "Pāriet uz tā cilni"), ("lv", "Kad šeit sūti ziņu, tafs var strādāt."),
                           ("lv", "Pieraksties vietnē, pēc tam pieskaries Gatavs."), ("lv", "Mēģināt vēlreiz"),
                           ("lv", "Mazliet uzgaidi, pat ja tafs ir aizvērts."), ("lv", "KIFF nevar zināt."), ("lv", "Aiziet"),
                           ("ca", "Tria el taf i després inicia la sessió."),
                           ("he", "ולהפסיק את זה כאן מתי שתרצה."),
                           ("he", "הדף שאתה נמצא בו לא נשלח עם ההודעות שלך."), ("he", "בדוק את הסכום הכולל בדף.")]:
            with self.subTest(lang=lang, line=line):
                self.assertEqual(formal_lines(lang, {"k": line}), [])


class Generator(unittest.TestCase):
    """What the generator writes, over a small set of its own."""

    def write(self, files):
        folder = tempfile.mkdtemp()
        for name, value in files.items():
            with open(os.path.join(folder, name), "w", encoding="utf-8") as f:
                json.dump(value, f, ensure_ascii=False)
        return folder

    def setUp(self):
        self.folder = self.write({
            "languages.json": {"all": ["en", "pl", "de"], "shipped": ["en", "pl"]},
            "ages.json": {"default": 16, "IN": 18},
            "en.json": {
                "chat.kept_for": {"one": "Kept {count} for {name}, whose Card uses it.", "other": "Kept {count} for {name}, whose Cards use them."},
                "chat.waiting": "{taf} is waiting on {who}: 100% of it's \"held\" & <new>",
                "home.all_of": {"one": "All of the Card", "other": "All of the Cards"},
                "home.title": "Tafs",
                "usage.all": "100% used",
                "usage.two_lines": "They taf.\nYou kiff.",
            },
            "pl.json": {
                "chat.kept_for": {"one": "{name}: zachowano {count}", "few": "{name}: zachowano {count}", "many": "{name}: zachowano {count}", "other": "{name}: zachowano {count}"},
                "chat.waiting": "{who} czeka na {taf}",
                "home.all_of": {"one": "Cała Card", "few": "Całe Cards", "many": "Całe Cards", "other": "Całe Cards"},
                "home.title": "Tafy",
                "usage.all": "100% zużyte",
                "usage.two_lines": "Oni tafują.\nTy kiffujesz.",
            },
            "de.json": {"home.title": "Tafs"},
        })
        self.files = {os.path.relpath(p, REPO): t for p, t in generate.generated(self.folder).items()}

    def test_a_preview_puts_an_unshipped_language_in_the_ios_catalog_only(self):
        files = {os.path.relpath(p, REPO): t for p, t in generate.generated(self.folder, preview=["de"]).items()}
        self.assertIn('"de"', files["ios/Tafs/Localizable.xcstrings"])
        self.assertIn('"de"', files["ios/Tafs/Design/Words.swift"])
        self.assertEqual([f for f in files if f.startswith("android/")], [], "Android isn't written for a preview")
        self.assertNotIn('"de"', self.files["ios/Tafs/Localizable.xcstrings"], "without it, nothing changes")
        # de has only home.title here: every other key reads in English in de's own catalog, never as the key.
        catalog = json.loads(files["ios/Tafs/Localizable.xcstrings"])["strings"]
        self.assertEqual(catalog["usage.all"]["localizations"]["de"]["stringUnit"]["value"], "100% used")
        self.assertEqual(catalog["home.title"]["localizations"]["de"]["stringUnit"]["value"], "Tafs")

    def test_a_regional_variant_is_its_base_with_its_own_lines_on_top(self):
        # pt-BR (languages.json's "variants") holds only the lines that read differently in Brazil: every other key reads
        # as pt's, so the variant never falls behind. Shipped, it's its own iOS localization and Android's values-pt-rBR.
        folder = self.write({
            "languages.json": {"all": ["en", "pt"], "shipped": ["en", "pt", "pt-BR"], "variants": {"pt-BR": "pt"}},
            "ages.json": {"default": 16},
            "en.json": {"home.title": "Tafs", "needs_you.title": "Needs you", "home.count": {"one": "{count} taf", "other": "{count} tafs"}},
            "pt.json": {"home.title": "Tafs", "needs_you.title": "Precisa de si", "home.count": {"one": "{count} taf", "other": "{count} tafs"}},
        })
        os.makedirs(os.path.join(folder, "pt-BR"))
        with open(os.path.join(folder, "pt-BR", "needs_you.json"), "w", encoding="utf-8") as f:
            json.dump({"needs_you.title": "Precisa de você"}, f, ensure_ascii=False)
        lines = generate.load_lines(folder)
        self.assertEqual(lines["pt-BR"]["needs_you.title"], "Precisa de você", "the variant's own line")
        self.assertEqual(lines["pt-BR"]["home.title"], "Tafs", "the base's line where the variant has none")
        self.assertEqual(generate.base_of("pt-BR", folder), "pt")
        self.assertEqual(generate.base_of("pt", folder), "pt")
        files = {os.path.relpath(p, REPO): t for p, t in generate.generated(folder).items()}
        catalog = json.loads(files["ios/Tafs/Localizable.xcstrings"])["strings"]
        self.assertEqual(catalog["needs_you.title"]["localizations"]["pt-BR"]["stringUnit"]["value"], "Precisa de você")
        self.assertEqual(catalog["needs_you.title"]["localizations"]["pt"]["stringUnit"]["value"], "Precisa de si")
        self.assertEqual(catalog["home.title"]["localizations"]["pt-BR"]["stringUnit"]["value"], "Tafs")
        counts = [k for k in catalog if k.startswith("home.count")]
        self.assertTrue(counts, "the count is in the catalog")
        self.assertTrue(all("pt-BR" in catalog[k]["localizations"] for k in counts), "a count takes its base's plural forms")
        self.assertIn('"pt-BR"', files["ios/Tafs/Design/Words.swift"])
        import android
        self.assertEqual(android.folder("pt-BR"), "values-pt-rBR")
        self.assertEqual(android.folder("pt"), "values-pt")
        # A script is no region: Android takes it only in its BCP 47 form (zh-Hant, when Traditional Chinese ships).
        self.assertEqual(android.folder("zh-Hant"), "values-b+zh+Hant")
        self.assertEqual(android.folder("zh-Hant-TW"), "values-b+zh+Hant+TW")
        # Batch 4: Hebrew also under its old code, as the libraries ship it; Serbian in Latin script in its BCP 47 folder, never
        # plain values-sr (Cyrillic); Azerbaijani in Latin script also in plain values-az, the libraries' Latin.
        self.assertEqual(android.folders("he"), ["values-he", "values-iw"])
        self.assertEqual(android.folders("sr-Latn"), ["values-b+sr+Latn"])
        self.assertEqual(android.folders("az-Latn"), ["values-b+az+Latn", "values-az"])
        self.assertEqual(android.folders("az"), ["values-az"])
        # Batch 5: plain folders, as the libraries ship them (Uzbek is Latin by default on Android).
        for lang in ("ca", "mk", "mn", "ne", "km", "lo", "tk", "hi", "ur", "ru", "ms", "uz"):
            self.assertEqual(android.folders(lang), [f"values-{lang}"])
        for lang in ("sr", "he", "sq", "ka", "hy", "az", "bn", "ca", "mk", "mn", "ne", "km", "lo", "tk", "hi", "ur", "ru", "ms", "uz"):
            self.assertIn(lang, generate.PLURALS, f"{lang} has its plural forms")
        # A library's folder Android would take before ours gets the same lines: Indonesian's old code, Chinese by region.
        self.assertEqual(android.folders("id"), ["values-id", "values-in"])
        self.assertEqual(android.folders("zh-Hant"), ["values-b+zh+Hant", "values-zh-rTW", "values-zh-rHK", "values-zh-rMO"])
        self.assertEqual(android.folders("pt-BR"), ["values-pt-rBR"])
        self.assertIn("android/app/src/main/res/values-pt-rBR/strings.xml", files)
        self.assertIn("Precisa de você", files["android/app/src/main/res/values-pt-rBR/strings.xml"])
        self.assertIn('<locale android:name="pt-BR" />', files["android/app/src/main/res/xml/locales_config.xml"])

    def test_a_shipped_variant_ships_with_its_base(self):
        # The repo's own languages.json: a variant's base is shipped too (pt-BR reads pt's lines where it has none), and
        # every key a variant holds is one its base has, so a variant never carries a line English doesn't.
        langs = generate.languages()
        for variant, base in langs.get("variants", {}).items():
            self.assertIn(base, langs["all"], variant)
            if variant in langs["shipped"]:
                self.assertIn(base, langs["shipped"], variant)
            own = generate.load(variant)
            self.assertEqual(sorted(set(own) - set(generate.load(base))), [], variant)

    def test_the_age_table_is_written_for_the_welcome(self):
        swift = self.files["ios/Tafs/Design/MinimumAge.swift"]
        self.assertIn("static let standard = 16", swift)
        self.assertIn('static let byCountry: [String: Int] = ["IN": 18]', swift)

    def test_only_shipped_languages_are_written(self):
        self.assertEqual(sorted(f for f in self.files if f.startswith("ios/")),
                         ["ios/Tafs/Design/MinimumAge.swift", "ios/Tafs/Design/Words.swift", "ios/Tafs/Localizable.xcstrings",
                          "ios/Tafs/words_values.json"])
        self.assertNotIn('"de"', self.files["ios/Tafs/Localizable.xcstrings"])

    def test_ios_places_each_value_by_position_so_a_language_may_reorder(self):
        strings = json.loads(self.files["ios/Tafs/Localizable.xcstrings"])["strings"]
        waiting = strings["chat.waiting"]["localizations"]
        self.assertEqual(waiting["en"]["stringUnit"]["value"], "%1$@ is waiting on %2$@: 100%% of it's \"held\" & <new>")
        self.assertEqual(waiting["pl"]["stringUnit"]["value"], "%2$@ czeka na %1$@")

    def test_ios_leaves_a_line_with_no_values_as_it_is(self):
        # Words.line returns a line with no values without formatting it, so "%%" would show.
        strings = json.loads(self.files["ios/Tafs/Localizable.xcstrings"])["strings"]
        self.assertEqual(strings["usage.all"]["localizations"]["en"]["stringUnit"]["value"], "100% used")
        self.assertEqual(strings["usage.all"]["localizations"]["pl"]["stringUnit"]["value"], "100% zużyte")

    def test_a_line_with_a_line_break_stays_one_comment_line_in_swift(self):
        swift = self.files["ios/Tafs/Design/Words.swift"]
        self.assertIn("/// They taf.\\nYou kiff.\n", swift)
        self.assertNotIn("\nYou kiff.", swift.replace("\\nYou kiff.", ""), "a raw line break would end the comment")

    def test_ios_gets_an_entry_for_each_plural_form_a_language_has(self):
        strings = json.loads(self.files["ios/Tafs/Localizable.xcstrings"])["strings"]
        self.assertNotIn("chat.kept_for", strings, "a count has an entry per form, none of its own")
        # The count is the first value, then English's order.
        self.assertEqual(strings["chat.kept_for|one"]["localizations"]["en"]["stringUnit"]["value"], "Kept %1$@ for %2$@, whose Card uses it.")
        self.assertEqual(strings["chat.kept_for|few"]["localizations"]["pl"]["stringUnit"]["value"], "%2$@: zachowano %1$@")
        self.assertEqual(sorted(strings["chat.kept_for|few"]["localizations"]), ["pl"], "English has no few")
        self.assertEqual(sorted(strings["chat.kept_for|other"]["localizations"]), ["en", "pl"])
        # A count whose words don't show the number still has its forms.
        self.assertEqual(strings["home.all_of|one"]["localizations"]["en"]["stringUnit"]["value"], "All of the Card")
        self.assertEqual(strings["home.all_of|other"]["localizations"]["en"]["stringUnit"]["value"], "All of the Cards")

    def test_ios_asks_the_catalog_which_form_a_number_takes(self):
        plural = json.loads(self.files["ios/Tafs/Localizable.xcstrings"])["strings"]["_plural"]["localizations"]
        self.assertEqual(sorted(plural["en"]["variations"]["plural"]), ["one", "other"])
        self.assertEqual(sorted(plural["pl"]["variations"]["plural"]), ["few", "many", "one", "other"])
        self.assertEqual(plural["pl"]["variations"]["plural"]["few"]["stringUnit"]["value"], "%lld|few")

    def test_ios_catalog_names_the_language_of_its_lines(self):
        language = json.loads(self.files["ios/Tafs/Localizable.xcstrings"])["strings"]["_language"]["localizations"]
        self.assertEqual({lang: v["stringUnit"]["value"] for lang, v in language.items()}, {lang: lang for lang in language})
        self.assertIn("en", language)

    def test_ios_gets_a_typed_accessor_for_each_key(self):
        swift = self.files["ios/Tafs/Design/Words.swift"]
        self.assertIn('static var title: String { Words.line("home.title") }', swift)
        self.assertIn('static func waiting(taf: String, who: String) -> String { Words.line("chat.waiting", taf, who) }', swift)
        self.assertIn('static func keptFor(count: Int, name: String) -> String { Words.count("chat.kept_for", count, name) }', swift)
        # A count always takes its number, to pick the form, even when its words don't show it.
        self.assertIn('static func allOf(count: Int) -> String { Words.count("home.all_of", count) }', swift)
        # A count's number is written as the app's language writes it, never as plain digits.
        self.assertIn("[number(count)] + values", swift)
        # In the language of the lines, as the catalog names it, never the device's region.
        self.assertIn('bundle.localizedString(forKey: "_language", value: "en", table: nil)', swift)
        # Read from one catalog the app can swap, so a language picked in the app applies at once.
        self.assertIn("nonisolated(unsafe) static var bundle = Bundle.main", swift)
        self.assertNotIn("Bundle.main.localizedString", swift)
        self.assertIn("formatter.locale = locale", swift)
        self.assertNotIn("Locale.current", swift)
        self.assertNotIn("String(count)", swift)
        self.assertIn("enum Chat {", swift)

    def test_a_counts_number_always_comes_first(self):
        source = {"a.shown": {"one": "{name} has {count}", "other": "{name} has {count}"},
                  "a.hidden": {"one": "All of the Card", "other": "All of the Cards"}, "a.plain": "{count} of {name}"}
        self.assertEqual(generate.arguments("a.shown", source), ["count", "name"])
        self.assertEqual(generate.arguments("a.hidden", source), ["count"])
        self.assertEqual(generate.arguments("a.plain", source), ["count", "name"], "a plain line keeps its own order")

    def test_a_reserved_word_is_still_a_swift_name(self):
        self.assertEqual(generate.camel("default"), "`default`")
        self.assertEqual(generate.camel("approve_once"), "approveOnce")
        self.assertEqual(generate.camel("needs_you", upper=True), "NeedsYou")


class Possessives(unittest.TestCase):
    """`{name|possessive}`: the name's possessive by the line language's rule (generate.POSSESSIVE)."""

    def test_the_rule_by_language(self):
        self.assertEqual([generate.possessive(n, "en") for n in ["Refunds", "Rae", "Chargebacks", "BILLS"]], ["Refunds'", "Rae's", "Chargebacks'", "BILLS'"])
        self.assertEqual([generate.possessive(n, "de") for n in ["Klaus", "Rae", "Fritz", "Max"]], ["Klaus'", "Raes", "Fritz'", "Max'"])
        self.assertEqual(generate.possessive("Rae", "fr"), "Rae", "a language with no rule keeps the name")
        self.assertEqual(sorted(generate.POSSESSIVE), ["de", "en"])

    def test_a_possessive_is_a_value_after_the_lines_own(self):
        source = {"a.also_on": "Also on {taf|possessive} Card, with {vendor}"}
        lines = {"de": {"a.also_on": "Auch auf {taf|possessive} Karte, mit {vendor}"},
                 "fr": {"a.also_on": "Aussi sur la Carte de {taf}, avec {vendor}"}}
        self.assertEqual(generate.arguments("a.also_on", source), ["taf", "vendor"], "the accessor takes the name as it is")
        self.assertEqual(generate.possessives("a.also_on", source, lines), ["taf"])
        owned = generate.derived("a.also_on", source, lines)
        self.assertEqual(generate.ios_text(source["a.also_on"], "a.also_on", source, owned), "Also on %3$@ Card, with %2$@")
        self.assertEqual(generate.ios_text(lines["de"]["a.also_on"], "a.also_on", source, owned), "Auch auf %3$@ Karte, mit %2$@")
        self.assertEqual(generate.ios_text(lines["fr"]["a.also_on"], "a.also_on", source, owned), "Aussi sur la Carte de %1$@, avec %2$@")
        swift = generate.ios_swift(source, lines)
        self.assertIn('static func alsoOn(taf: String, vendor: String) -> String { Words.line("a.also_on", taf, vendor, Words.possessive(taf)) }', swift)

    def test_ios_writes_the_rule_from_the_table(self):
        swift = generate.ios_swift({"a.b": "x"})
        self.assertIn('case "en": return name + ("s".contains(last) ? "\'" : "\'s")', swift)
        self.assertIn('case "de": return name + ("sßxz".contains(last) ? "\'" : "s")', swift)
        self.assertIn("switch locale.language.languageCode?.identifier", swift, "picked by the lines' language, never the device's")


class This(unittest.TestCase):
    """`{name|this}`: "this name" by the line language's rule (generate.THIS), `{name|This}` to open a sentence."""

    def test_the_rule_both_ways(self):
        # French: "ce" before a consonant, "cet" before a vowel or a mute h, for every device word it has.
        self.assertEqual([generate.this(n, "fr") for n in ["Mac", "PC", "PC Windows", "appareil", "iPad", "écran", "hôte"]],
                         ["ce Mac", "ce PC", "ce PC Windows", "cet appareil", "cet iPad", "cet écran", "cet hôte"])
        self.assertEqual([generate.this(n, "fr", capital=True) for n in ["Mac", "appareil"]], ["Ce Mac", "Cet appareil"])
        self.assertEqual(generate.this("Mac", "en"), "Mac", "a language with no rule keeps the name")
        self.assertEqual(generate.this("", "fr"), "")
        self.assertEqual(sorted(generate.THIS), ["fr"])

    def test_french_never_writes_its_own_word_before_a_device(self):
        # "cet {device}" read "cet Mac" on a Mac, "ce {device}" "ce appareil" on a phone, and "l'{device}" "l'Mac":
        # the rule picks the word.
        for key, line in generate.load("fr").items():
            for text in generate.forms_of(line):
                self.assertNotRegex(text, r"(\b([Cc]e(t|tte)?|[Ll][ea]|[Dd]u|[Aa]u) |\b[Ll]')\{device\}", f"fr {key}: write {{device|this}}")

    def test_this_is_a_value_after_the_lines_own_and_each_app_says_it(self):
        source = {"a.on_device": "Alerts on this {device} for {taf|possessive} Card"}
        lines = {"fr": {"a.on_device": "Alertes sur {device|this} pour la Carte de {taf}"},
                 "pl": {"a.on_device": "Alerty na tym {device} dla Karty {taf}"},
                 "nl": {"a.on_device": "{device|This}: meldingen voor {taf}"}}
        self.assertEqual(generate.derived("a.on_device", source, lines),
                         [("taf", "possessive"), ("device", "this"), ("device", "This")], "English first, then each language's")
        self.assertEqual(generate.possessives("a.on_device", source, lines), ["taf"])
        owned = generate.derived("a.on_device", source, lines)
        self.assertEqual(generate.ios_text(lines["fr"]["a.on_device"], "a.on_device", source, owned), "Alertes sur %4$@ pour la Carte de %2$@")
        self.assertEqual(generate.ios_text(lines["pl"]["a.on_device"], "a.on_device", source, owned), "Alerty na tym %1$@ dla Karty %2$@")
        self.assertEqual(generate.ios_text(lines["nl"]["a.on_device"], "a.on_device", source, owned), "%5$@: meldingen voor %2$@")
        swift = generate.ios_swift(source, lines)
        self.assertIn('static func onDevice(device: String, taf: String) -> String { Words.line("a.on_device", device, taf, '
                      'Words.possessive(taf), Words.demonstrative(device), Words.demonstrative(device, capital: true)) }', swift)
        self.assertIn('case "fr": word = "aeiouyhàâäéèêëîïôöùûüœæ".contains(first) ? "cet " : "ce "', swift)
        import android
        kotlin = android.words_kt(source, lines)
        self.assertIn('fun onDevice(device: String, taf: String): String = Res.s(R.string.a_on_device, device, taf, '
                      'Words.possessive(taf), Words.demonstrative(device), Words.demonstrative(device, capital = true))', kotlin)
        self.assertIn('"fr" -> if (name.first().lowercaseChar() in "aeiouyhàâäéèêëîïôöùûüœæ") "cet " else "ce "', kotlin)
        self.assertEqual(android.android_text(lines["fr"]["a.on_device"], ["device", "taf"], owned, True),
                         "Alertes sur %4$s pour la Carte de %2$s")

class IOSLiterals(unittest.TestCase):
    """No English left in the iPhone and iPad app's code, outside what must stay (ios_literals.py)."""

    def test_every_ios_line_reads_through_words(self):
        left = ios_literals.scan()
        self.assertEqual(left, [], "English still in code; give it a key in app/strings/en/, or keep it in ios_kept.json with why:\n"
                         + "\n".join(f"  {f}:{n}: {b}" for f, n, b in left))

    def test_the_scan_judges_each_literal_on_its_own(self):
        swift = "\n".join([
            'let a = n == 1 ? "One thing waits" : "\\(n) things wait"',
            'if answer == "declined" { title = "Not now" }',
            'let b = ["Tried today", counts].joined()',
            'lines.append("\\(waiting) thing\\(waiting == 1 ? " waits" : "s wait") on you")',
            'request.setValue("Bearer \\(t)", forHTTPHeaderField: "Authorization")',
            'let path = "/v1/tafs/\\(id)"',
            'let x = dict["some key"]',
            'let id = "knob.showing"',
            '// "A comment with words"',
        ])
        with tempfile.TemporaryDirectory() as d:
            with open(os.path.join(d, "View.swift"), "w") as f:
                f.write(swift)
            left = [b for _, _, b in ios_literals.scan(d, kept_path=None)]
        # Both sides of a ternary, words beside a comparison, an array of words, a count made in code and its parts.
        self.assertEqual(sorted(left), sorted(["One thing waits", "\\(n) things wait", "Not now", "Tried today",
                                               '\\(waiting) thing\\(waiting == 1 ? " waits" : "s wait") on you', "s wait"]))

    def test_ci_runs_the_scan_on_every_change_to_the_ios_sources(self):
        with open(os.path.join(REPO, ".github", "workflows", "strings.yml"), encoding="utf-8") as f:
            workflow = f.read()
        sources = os.path.relpath(ios_literals.SOURCES, REPO).replace(os.sep, "/")
        triggers = re.findall(r"paths: \[(.*)\]", workflow)
        self.assertEqual(len(triggers), 2, "the push and pull_request paths weren't found")
        for paths in triggers:
            self.assertIn(f'"{sources}/**"', paths, f"a change to {sources} doesn't run the strings checks")

    def test_every_kept_literal_is_still_in_its_file(self):
        with open(ios_literals.KEPT, encoding="utf-8") as f:
            kept = json.load(f)
        for rel, bodies in kept.items():
            with open(os.path.join(ios_literals.SOURCES, rel), encoding="utf-8") as f:
                found = {b for _, _, b in ios_literals.literals(f.read())}
            for body, why in bodies.items():
                self.assertTrue(why, f"{rel}: {body!r} has no reason")
                self.assertIn(body, found, f"{rel} no longer has {body!r}: remove it from ios_kept.json")



class AndroidLiterals(unittest.TestCase):
    """No English left in the Android app's code, outside what must stay (android_literals.py)."""

    def test_every_android_line_reads_through_words(self):
        left = android_literals.scan()
        self.assertEqual(left, [], "English still in code; give it a key in app/strings/en/, or keep it in android_kept.json with why:\n"
                         + "\n".join(f"  {f}:{n}: {b}" for f, n, b in left))

    def test_the_scan_judges_each_literal_on_its_own(self):
        kotlin = "\n".join([
            'val a = if (n == 1) "One thing waits" else "$n things wait"',
            'if (answer == "declined") title = "Not now"',
            'val b = when (stop) { "cost_cap" -> "Over its limit"; else -> "" }',
            'lines += "$waiting thing${if (waiting == 1) " waits" else "s wait"} on you"',
            'request.header("Authorization", "Bearer $t")',
            'val path = "/v1/tafs/$id"',
            'val x = map["some key"]',
            'val id = "knob.showing"',
            'val c = \'"\'',
            '// "A comment with words"',
        ])
        with tempfile.TemporaryDirectory() as d:
            with open(os.path.join(d, "View.kt"), "w") as f:
                f.write(kotlin)
            left = [b for _, _, b in android_literals.scan(d, kept_path=None)]
        # Both sides of an if, words beside a comparison or a when branch, a count made in code and its parts.
        self.assertEqual(sorted(left), sorted(["One thing waits", "$n things wait", "Not now", "Over its limit",
                                               '$waiting thing${if (waiting == 1) " waits" else "s wait"} on you', "s wait"]))

    def test_ci_runs_the_scan_on_every_change_to_the_android_sources(self):
        with open(os.path.join(REPO, ".github", "workflows", "strings.yml"), encoding="utf-8") as f:
            workflow = f.read()
        triggers = re.findall(r"paths: \[(.*)\]", workflow)
        self.assertEqual(len(triggers), 2, "the push and pull_request paths weren't found")
        for module in ("app", "voice"):
            sources = os.path.relpath(os.path.join(REPO, "android", module, "src", "main", "kotlin"), REPO).replace(os.sep, "/")
            for paths in triggers:
                self.assertIn(f'"{sources}/**"', paths, f"a change to {sources} doesn't run the strings checks")

    def test_every_kept_literal_is_still_in_its_file(self):
        with open(android_literals.KEPT, encoding="utf-8") as f:
            kept = json.load(f)
        for rel, bodies in kept.items():
            with open(android_literals.path_of(rel), encoding="utf-8") as f:
                found = {b for _, _, b in android_literals.literals(f.read())}
            for body, why in bodies.items():
                self.assertTrue(why, f"{rel}: {body!r} has no reason")
                self.assertIn(body, found, f"{rel}: {body!r} is kept but no longer in the file")

class AppIntentWords(unittest.TestCase):
    """Apple reads an App Intent's title and description keys as its words when it processes a build, and
    refuses a build whose words contain "siri" (ITMS 90626: "App Intent description … cannot contain
    'siri'"), as it refused 1.0 (1930) over `siri.halt_all.description`. So no key an intent uses, and no
    phrase Siri hears, says it."""

    SOURCES = os.path.join(REPO, "ios", "Tafs")
    RESOURCE = re.compile(r'LocalizedStringResource\(\s*"([^"]+)"')
    PHRASE = re.compile(r'"((?:[^"\\]|\\.)*)"')

    def intent_files(self):
        for root, _, files in os.walk(self.SOURCES):
            for name in files:
                if not name.endswith(".swift"):
                    continue
                path = os.path.join(root, name)
                with open(path, encoding="utf-8") as f:
                    text = f.read()
                if re.search(r":\s*(AppIntent|AppShortcutsProvider)\b", text):
                    yield os.path.relpath(path, REPO), text

    def test_no_intent_key_or_phrase_contains_siri(self):
        found = 0
        for rel, text in self.intent_files():
            for key in self.RESOURCE.findall(text):
                found += 1
                self.assertNotIn("siri", key.lower(), f"{rel}: {key!r}")
            for block in re.findall(r"phrases:\s*\[(.*?)\]", text, re.S):
                for phrase in self.PHRASE.findall(block):
                    self.assertNotIn("siri", phrase.lower(), f"{rel}: {phrase!r}")
        self.assertGreaterEqual(found, 2, "the scan found no intent's words")
        for root, _, files in os.walk(self.SOURCES):
            for name in files:
                if name == "AppShortcuts.strings":
                    path = os.path.join(root, name)
                    with open(path, encoding="utf-8") as f:
                        for k, v in re.findall(r'^"(.*?)"\s*=\s*"(.*?)";', f.read(), re.M):
                            self.assertNotIn("siri", (k + v).lower(), os.path.relpath(path, REPO))

    def test_every_intent_key_is_a_shared_line(self):
        lines = generate.load("en")
        for rel, text in self.intent_files():
            for key in self.RESOURCE.findall(text):
                self.assertIn(key, lines, f"{rel}: {key!r} isn't in app/strings")


if __name__ == "__main__":
    unittest.main()


class SensitiveSites(unittest.TestCase):
    """The panel's two lines about the sites it never reads name the owner's list (`vectors/chrome-sensitive.json`):
    finance (banks, payments, investment, crypto), adult and piracy sites, and password managers. Mail, health and
    government sites are open under a taf's Card, so no line may still say they're never read."""

    KEYS = ("extension.aside_sensitive", "extension.page_consent_when")

    def test_english_names_the_list(self):
        en = generate.load("en")
        for key in self.KEYS:
            line = en[key].lower()
            for word in ("finance", "adult", "piracy", "password manager"):
                self.assertIn(word, line, key)
            for word in ("bank", "payment", "health", "mail", "government"):
                self.assertNotIn(word, line, key)

    def test_every_language_says_it_in_its_own_words(self):
        en = generate.load("en")
        for lang, lines in generate.load_lines().items():
            if lang == "en":
                continue
            for key in self.KEYS:
                if key in lines:  # the languages the panel ships in
                    self.assertNotEqual(lines[key], en[key], f"{lang} {key}")
