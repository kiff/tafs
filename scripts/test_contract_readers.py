"""contract_readers.py: which fields count, how code names them, and what a gap is."""
import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import contract_readers as cr  # noqa: E402


class FieldsTest(unittest.TestCase):
    def test_keys_at_any_depth_are_fields(self):
        c = {"answer": {"tafs": [{"relevant_now": True, "card": {"usage_unknown": []}}]}}
        self.assertEqual(cr.fields(c), {"answer", "tafs", "relevant_now", "card", "usage_unknown"})

    def test_notes_are_not_fields(self):
        self.assertEqual(cr.fields({"about": "x", "_why": "y", "source": "z", "answer": {}}), {"answer"})

    def test_a_key_the_contract_also_holds_as_a_value_is_a_map_key(self):
        c = {"rules": [{"action": "stripe_refund"}], "spent_by_action": {"stripe_refund": {"spent": 1}}}
        self.assertNotIn("stripe_refund", cr.fields(c))
        self.assertIn("spent", cr.fields(c))

    def test_a_field_that_is_also_a_value_elsewhere_is_still_a_field(self):
        c = {"ai_consent": {"given": False, "line": "AI use: allowed"}, "states": ["given", "withdrawn"]}
        self.assertIn("given", cr.fields(c))
        self.assertIn("line", cr.fields(c))

    def test_a_map_is_data_only_when_every_key_is_a_value(self):
        c = {"rules": [{"action": "stripe_refund"}, {"action": "list_payments"}],
             "used": {"stripe_refund": 1, "list_payments": 2}, "spent": {"stripe_refund": 1, "total": 2}}
        self.assertNotIn("list_payments", cr.fields(c))
        self.assertIn("total", cr.fields(c))
        self.assertIn("stripe_refund", cr.fields(c))

    def test_keys_under_a_named_map_are_data(self):
        c = {"cases": [{"arguments": {"a_small": 1.5, "b_flag": True}, "lines": []}]}
        self.assertEqual(cr.fields(c), {"cases", "arguments", "lines"})

    def test_a_key_that_isnt_a_field_name_is_data(self):
        self.assertEqual(cr.fields({"words": {}, "pt-BR": {}, "Ab": 1, "id": 2, "acct_9": 3}), {"words", "acct_9"})


class FormsTest(unittest.TestCase):
    def test_snake_camel_and_pascal(self):
        self.assertEqual(cr.forms("holder_words"), {"holder_words", "holderWords", "HolderWords"})
        self.assertEqual(cr.forms("steering"), {"steering", "Steering"})

    def test_words_are_whole_identifiers(self):
        w = cr.words(["let holderWords = x.holder_wordsy; struct RelevantNow {}"])
        self.assertIn("holderWords", w)
        self.assertNotIn("holder_words", w)
        self.assertIn("RelevantNow", w)


class GapsTest(unittest.TestCase):
    named = {"A": {"steering", "relevantNow"}, "B": {"Steering"}, "C": set()}

    def test_a_field_one_reader_names_and_another_doesnt_is_a_gap(self):
        got = cr.gaps({"home.json": {"steering", "relevant_now"}}, {"home.json": ["A", "B"]}, self.named)
        self.assertEqual(got, [("home.json", "relevant_now", "B", ["A"])])

    def test_a_field_no_reader_names_is_no_gap(self):
        self.assertEqual(cr.gaps({"x.json": {"nobody_reads"}}, {"x.json": ["A", "B"]}, self.named), [])

    def test_an_app_that_doesnt_run_the_contract_is_never_a_gap(self):
        self.assertEqual(cr.gaps({"x.json": {"relevant_now"}}, {"x.json": ["A"]}, self.named), [])
        got = cr.gaps({"x.json": {"relevant_now"}}, {"x.json": ["A", "C"]}, self.named)
        self.assertEqual(got, [("x.json", "relevant_now", "C", ["A"])])


class TestsReadForNoOneTest(unittest.TestCase):
    def test_test_folders_and_test_files_are_left_out(self):
        for p in ["ios/TafsTests/CasesTests.swift", "android/app/src/test/kotlin/bot/X.kt",
                  "android/app/src/androidTest/kotlin/bot/X.kt", "tests/Tafs.Core.Tests/Kiff/AsksTests.cs",
                  "Tests/taf/mac/Thing.swift", "crates/tafs-core/tests/vectors.rs", "crates/tafs-core/src/asks/tests.rs",
                  "chrome/test/linkhost.test.js", "chrome/e2e/flow.mjs", "android/app/src/main/kotlin/bot/CaseTest.kt"]:
            self.assertTrue(cr.is_test(p), p)

    def test_sources_are_kept(self):
        for p in ["ios/Tafs/Services/TafsCloud+Cases.swift", "android/app/src/main/kotlin/bot/tafs/app/AppModel.kt",
                  "src/Tafs.Core/Kiff/Asks.cs", "Sources/taf/Contest.swift", "crates/tafs-core/src/asks.rs",
                  "chrome/src/linkhost.js", "crates/tafs-core/src/testing_words.rs"]:
            self.assertFalse(cr.is_test(p), p)

    def test_a_rust_files_test_module_is_cut(self):
        text = "fn draw(c: &Case) { c.since_line }\n\n#[cfg(test)]\nmod tests {\n    fn t() { start_language_line }\n}\n"
        kept = cr.without_tests("crates/tafs-core/src/cases.rs", text)
        self.assertIn("since_line", kept)
        self.assertNotIn("start_language_line", kept)
        self.assertEqual(cr.without_tests("ios/Tafs/Cases.swift", text), text)

    def test_a_field_only_a_test_names_makes_no_gap(self):
        named = {"A": cr.words([cr.without_tests("a.rs", "fn a() {}\n#[cfg(test)]\nmod t { drawn_from_relay }")]),
                 "B": cr.words(["let x = 1"])}
        self.assertEqual(cr.gaps({"x.json": {"drawn_from_relay"}}, {"x.json": ["A", "B"]}, named), [])


class KnownTest(unittest.TestCase):
    def test_every_known_row_names_a_contract_field_and_an_app(self):
        for c, f, a in cr.KNOWN:
            self.assertTrue((cr.vc.ROOT / "contracts" / c).exists(), c)
            self.assertIn(a, cr.APPS)
            self.assertRegex(f, cr.FIELD)

    def test_not_read_and_known_never_overlap(self):
        self.assertFalse(set(cr.NOT_READ) & set(cr.KNOWN))


if __name__ == "__main__":
    unittest.main()
