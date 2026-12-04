"""The App Store listing text under ios/store/ fits App Store Connect's limits, so a `listing` or `prepare`
dispatch never half-writes a version. Apple counts the keywords in UTF-8 bytes (a kana or Hangul character is
3) and every other field in characters."""

import os
import unittest

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "ios", "store")
LISTING = os.path.join(ROOT, "listing")
WHATS_NEW = os.path.join(ROOT, "whats-new")
LIMITS = {"name.txt": 30, "subtitle.txt": 30, "promotional_text.txt": 170, "description.txt": 4000,
          "support_url.txt": 255, "privacy_policy_url.txt": 255}
KEYWORD_BYTES = 100
FIELDS = set(LIMITS) | {"keywords.txt"}


def read(path):
    with open(path, encoding="utf-8") as f:
        return f.read().rstrip("\n")


def locales(folder):
    return sorted(d for d in os.listdir(folder) if os.path.isdir(os.path.join(folder, d)))


class Listing(unittest.TestCase):
    def test_every_field_fits_and_none_is_empty(self):
        self.assertTrue(locales(LISTING))
        for loc in locales(LISTING):
            names = set(os.listdir(os.path.join(LISTING, loc)))
            self.assertFalse(names - FIELDS, f"{loc}: unknown field files {sorted(names - FIELDS)}")
            for name in names:
                text = read(os.path.join(LISTING, loc, name))
                with self.subTest(locale=loc, field=name):
                    self.assertTrue(text.strip(), "empty: an absent file leaves the field as it is, an empty one is refused")
                    if name == "keywords.txt":
                        self.assertLessEqual(len(text.encode("utf-8")), KEYWORD_BYTES)
                        self.assertNotIn(", ", text)
                        self.assertNotIn("\n", text)
                    else:
                        self.assertLessEqual(len(text), LIMITS[name])
                    if name in ("name.txt", "subtitle.txt"):
                        self.assertNotIn("\n", text)

    def test_every_listing_locale_has_the_versions_whats_new(self):
        for version in locales(WHATS_NEW):
            have = {f[:-4] for f in os.listdir(os.path.join(WHATS_NEW, version)) if f.endswith(".txt")}
            for loc in locales(LISTING):
                self.assertIn(loc, have, f"{loc} has a listing but no What's New for {version}")
            for loc in have:
                text = read(os.path.join(WHATS_NEW, version, loc + ".txt"))
                with self.subTest(version=version, locale=loc):
                    self.assertTrue(text.strip())
                    self.assertLessEqual(len(text), 4000)


if __name__ == "__main__":
    unittest.main()
