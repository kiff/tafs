"""The served words reference (served.py) against the shared vector, and held.json and served_ok.json against the
English keys."""
import json
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import generate  # noqa: E402
import served  # noqa: E402
import served_check  # noqa: E402
import signed  # noqa: E402

VECTOR = os.path.join(HERE, "..", "..", "vectors", "served-words.json")


class ServedWordsVector(unittest.TestCase):
    def setUp(self):
        with open(VECTOR, encoding="utf-8") as f:
            self.cases = json.load(f)["cases"]

    def test_every_case_is_the_references(self):
        for case in self.cases:
            with self.subTest(case["name"]):
                self.assertEqual(served.usable(case["built"], case["served"], case.get("held", False)), case["use"])

    def test_each_refusal_has_a_case(self):
        names = " | ".join(c["name"] for c in self.cases if not c["use"])
        for kind in ("wrong placeholder", "possessive}", "plural form missing", "direction", "markdown", "tag",
                     "entity", "web address", "e-mail", "phone", "empty line", "held key", "build doesn't have"):
            self.assertIn(kind, names)
        self.assertTrue(any(c["use"] for c in self.cases), "a case a served line is shown in")

    def test_names_are_unique(self):
        names = [c["name"] for c in self.cases]
        self.assertEqual(len(names), len(set(names)))


class HeldKeys(unittest.TestCase):
    def setUp(self):
        self.en = generate.load("en")
        self.rules = served.load_held()
        with open(os.path.join(HERE, "served_ok.json"), encoding="utf-8") as f:
            self.ok = json.load(f)["keys"]

    def test_every_held_entry_names_english_keys(self):
        areas = {generate.area(k) for k in self.en}
        for name in self.rules["files"]:
            self.assertIn(name, areas, f"held.json holds {name}.json, which isn't a feature")
        for prefix in self.rules["prefixes"]:
            self.assertTrue(any(k.startswith(prefix) for k in self.en), f"held.json's prefix {prefix} holds no key")
        for key in self.rules["keys"]:
            self.assertIn(key, self.en, f"held.json holds {key}, which isn't a key")

    def test_lists_are_sorted_and_once(self):
        for name in ("files", "prefixes", "keys"):
            self.assertEqual(self.rules[name], sorted(set(self.rules[name])), f"held.json's {name}: sorted, each once")
        self.assertEqual(self.ok, sorted(set(self.ok)), "served_ok.json's keys: sorted, each once")

    def test_a_key_is_never_both_held_and_served_ok(self):
        for key in self.ok:
            self.assertIn(key, self.en, f"served_ok.json lists {key}, which isn't a key")
            self.assertFalse(served.held(key, self.rules), f"{key} is in held.json and served_ok.json")

    def test_the_consent_and_signature_lines_are_held(self):
        for key in ("onboarding.consent_tick", "extension.page_consent_title", "settings.delete_account.download_first",
                    "settings.devices.pair_yes", "chrome.release_allow", "needs_you.approve_once", "voice.call.line",
                    "taf.remove_body", "record.tool_refused_money",
                    "connect.v2.key_kept", "onboarding.kiff_terms"):
            self.assertTrue(served.held(key, self.rules), key)
        self.assertTrue(any(k.startswith("export.") for k in self.en) and all(served.held(k, self.rules) for k in self.en if k.startswith("export.")))
        self.assertFalse(served.held("common.try_again", self.rules))

    def test_the_money_and_data_lines_at_a_choice_are_held(self):
        for key in ("usage.solo_terms", "usage.solo_terms_trial", "usage.raise_limit.prompt", "voice.voice_becomes_text_device_not",
                    "voice.not_on_device", "watch.ask_text_only", "watch.voice_text_only", "watch.kept_to_send", "chrome.shot_kept",
                    "connect.v2.full_body", "connect.login_what", "door.pair_intro"):
            self.assertTrue(served.held(key, self.rules), key)


class SigningReasons(unittest.TestCase):
    """Every line either app passes as the title of a fingerprint, Face ID or passcode prompt is held (signed.py)."""

    def test_every_reason_both_apps_sign_under_is_held(self):
        open_keys, unknown = signed.unheld()
        self.assertEqual([], [f"{k} ({', '.join(w[:2])})" for k, w in open_keys], "a signing reason a served pack could reword: hold it in held.json")
        self.assertEqual([], [f"Words.{n} ({app})" for app, n, _ in unknown], "a signing reason that maps to no key")

    def test_the_scan_reads_each_apps_reasons(self):
        names = {"ios": signed.ios_names(), "android": signed.android_names()}
        found = {(app, names[app].get(n)) for app, n in signed.reasons()}
        for app, key in (("android", "taf.remove.prompt"), ("android", "taf.halt.resume_prompt"), ("android", "version.prompt.use"),
                         ("android", "door.api.new_key_reason"), ("android", "people.rename_group"), ("android", "chrome.switch_prompt"),
                         ("ios", "taf.remove.prompt"), ("ios", "door.api.new_key_reason"), ("ios", "door.slack.let_read"),
                         ("ios", "settings.time_zone.prompt"), ("ios", "people.rename_group"), ("ios", "coach.prompt.connect_tools"),
                         # One per route: an iOS assigned reason, an Android action wired by reference, a PromptReason.pick
                         # choice, and a helper on each app.
                         ("ios", "connect.picked.sign"), ("android", "door.api.revoke_reason"), ("ios", "connect.prompt.connect"),
                         ("android", "connect.clear_removed.title"), ("ios", "connect.clear_removed.title"),
                         ("android", "door.slack.reason")):
            self.assertIn((app, key), found)
        for key in signed.NOT_REASONS:
            self.assertIn(key, self.en_keys())

    def test_a_new_reason_that_isnt_held_fails(self):
        import tempfile
        with tempfile.TemporaryDirectory() as root:
            ios, android = os.path.join(root, "ios"), os.path.join(root, "android")
            os.makedirs(ios)
            os.makedirs(android)
            with open(os.path.join(ios, "A.swift"), "w", encoding="utf-8") as f:
                f.write('let der = try await signer.signApproval(bytes, reason: Words.Common.tryAgain)\n'
                        'let other = try await signer.sign(bytes, reason: Words.Common.notAKey)\n')
            with open(os.path.join(android, "A.kt"), "w", encoding="utf-8") as f:
                f.write("suspend fun retry(id: String, reason: String) = Unit\nscope.launch { actions.retry(id, Words.Common.ok) }\n")
            found = signed.reasons(ios_root=ios, android_root=android)
            self.assertIn(("ios", "Common.tryAgain"), found)
            self.assertIn(("android", "Common.ok"), found)
            open_keys, unknown = signed.unheld(found=found)
            self.assertEqual(["common.ok", "common.try_again"], [k for k, _ in open_keys])
            self.assertEqual([("ios", "Common.notAKey")], [(app, name) for app, name, _ in unknown])

    def test_a_reason_through_a_helper_or_confirm_grant_is_read(self):
        import tempfile
        with tempfile.TemporaryDirectory() as root:
            ios, android = os.path.join(root, "ios"), os.path.join(root, "android")
            os.makedirs(ios)
            os.makedirs(android)
            with open(os.path.join(ios, "A.swift"), "w", encoding="utf-8") as f:
                f.write("enum PlantWords {\n    static func title(_ n: Int) -> String { Words.Common.close }\n    static var other: String { Words.Common.back }\n}\n"
                        "let der = try await signer.signApproval(bytes, reason: PlantWords.title(2))\n")
            with open(os.path.join(android, "A.kt"), "w", encoding="utf-8") as f:
                f.write("object PlantWords {\n  fun title(n: Int): String =\n    Words.Common.done\n    val OTHER get() = Words.Common.back\n}\n"
                        "val sig = signer.sign(bytes, PlantWords.title(2))\nconfirmGrant(presence, Words.Common.cancel)\n")
            found = signed.reasons(ios_root=ios, android_root=android)
            self.assertEqual({("ios", "Common.close"), ("android", "Common.done"), ("android", "Common.cancel")}, set(found))

    def test_un_holding_a_reason_turns_the_check_red(self):
        found = signed.reasons()
        for key in ("door.slack.reason", "connect.clear_removed.title", "taf.remove.prompt"):
            rules = served.load_held()
            rules = dict(rules, keys=[k for k in rules["keys"] if k != key])
            self.assertIn(key, [k for k, _ in signed.unheld(found=found, rules=rules)[0]], key)

    @staticmethod
    def en_keys():
        return set(generate.load("en"))


class WhatAPullRequestMayChange(unittest.TestCase):
    RULES = {"files": ["approval"], "prefixes": ["settings.devices."], "keys": ["onboarding.consent_tick"]}
    BASE = {"home.title": "Home", "approval.sign": "Sign", "settings.devices.title": "Devices",
            "onboarding.consent_tick": "I agree"}

    def refused(self, head, ok=(), messages=""):
        return served_check.refusals(self.BASE, head, self.RULES, set(ok), messages)

    def test_nothing_changed_passes(self):
        self.assertEqual(self.refused(dict(self.BASE)), [])

    def test_a_changed_english_line_needs_its_same_meaning_line(self):
        head = {**self.BASE, "home.title": "Your home"}
        self.assertEqual(len(self.refused(head)), 1)
        self.assertIn("same-meaning: home.title", self.refused(head)[0])
        self.assertEqual(self.refused(head, messages="Fix the title\n\nsame-meaning: home.title\n"), [])
        self.assertEqual(self.refused(head, messages="same-meaning: other.key, home.title"), [])
        self.assertEqual(len(self.refused(head, messages="It says same-meaning: home.title mid-line")), 1)

    def test_a_held_line_changes_with_a_build(self):
        head = {**self.BASE, "approval.sign": "Sign it", "settings.devices.title": "Your devices",
                "onboarding.consent_tick": "I agree to both"}
        self.assertEqual(self.refused(head), [])

    def test_a_new_key_is_held_or_served_ok(self):
        head = {**self.BASE, "home.subtitle": "Today"}
        self.assertEqual(len(self.refused(head)), 1)
        self.assertIn("served_ok.json", self.refused(head)[0])
        self.assertEqual(self.refused(head, ok=["home.subtitle"]), [])
        self.assertEqual(self.refused({**self.BASE, "approval.new": "New", "settings.devices.new": "New"}), [])

    def test_a_removed_key_passes(self):
        head = dict(self.BASE)
        del head["home.title"]
        self.assertEqual(self.refused(head), [])


if __name__ == "__main__":
    unittest.main()
