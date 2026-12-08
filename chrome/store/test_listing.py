"""The store listing's site lines say the owner's list: python3 -m unittest chrome/store/test_listing.py"""
import io, os, sys, unittest
from contextlib import redirect_stdout

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import check

LISTING = os.path.join(os.path.dirname(os.path.abspath(__file__)), "listing")


def lines(code):
    with open(os.path.join(LISTING, code + ".md"), encoding="utf-8") as f:
        return f.read().split("\n")


def site_lines(code):
    """The blocked-sites bullet and the Coach bullet."""
    text = lines(code)
    return text[20], text[22]


class SiteLines(unittest.TestCase):
    def test_every_listing_passes_the_checks(self):
        with redirect_stdout(io.StringIO()) as out:
            self.assertEqual(check.main(), 0, out.getvalue())

    def test_english_names_the_owners_list(self):
        blocked, coach = site_lines("en")
        self.assertTrue(blocked.startswith("• tafs also blocks"), blocked)
        for words in ("finance sites", "investment, crypto and wallets", "adult or pirated", "password managers"):
            self.assertIn(words, blocked)
        for words in ("finance, adult or piracy", "password managers"):
            self.assertIn(words, coach)
        for line in (blocked, coach):
            for gone in ("health", "government", "mail or"):
                self.assertNotIn(gone, line)

    def test_every_language_says_it_in_its_own_words(self):
        en = site_lines("en")
        for code in check.shipped():
            if code == "en":
                continue
            blocked, coach = site_lines(code)
            self.assertTrue(blocked.startswith("• ") and coach.startswith("• "), code)
            self.assertIn("PayPal", blocked, code)
            self.assertNotEqual(blocked, en[0], code)
            self.assertNotEqual(coach, en[1], code)


if __name__ == "__main__":
    unittest.main()
