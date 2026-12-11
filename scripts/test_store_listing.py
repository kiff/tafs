"""The App Store listing text under ios/store/ fits App Store Connect's limits, so a `listing` or `prepare`
dispatch never half-writes a version. Apple counts the keywords in UTF-8 bytes (a kana or Hangul character is
3) and every other field in characters."""

import os
import re
import unittest

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "ios", "store")
LISTING = os.path.join(ROOT, "listing")
WHATS_NEW = os.path.join(ROOT, "whats-new")
LIMITS = {"name.txt": 30, "subtitle.txt": 30, "promotional_text.txt": 170, "description.txt": 4000,
          "support_url.txt": 255, "privacy_policy_url.txt": 255}
KEYWORD_BYTES = 100
# One What's New folder serves every platform a version ships on (iPhone, iPad and the Mac's `prepare` all read
# whats-new/<version>/), so its lines name no single device: "your device", never a phone, an iPhone, an iPad or a Mac.
# The words for a phone in each App Store locale, then the device names. A Latin word is bounded by Latin letters only,
# since a kana or Hangul letter counts as a word character for \b and would hide "iPad" in a Japanese line.
ONE_DEVICE = re.compile(
    r"(?i)(?<![a-zà-ɏ])(?:i?phone|smartphone|ipad|mac|t[eé]l[eé]phone|t[eé]l[eèé]f[oó]n[a-zà-ɏ]*|telefoon|celular|telem[oó]vel"
    r"|ponsel)(?![a-zà-ɏ])"
    r"|điện thoại|โทรศัพท์|スマートフォン|スマホ|手機|휴대전화|휴대폰|هاتف|טלפון|फ़ोन|फोन")
# Versions already submitted as they are written here: the folder stays what App Store Connect holds.
SUBMITTED_NAMING_A_PHONE = {"1.3"}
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

    def test_a_whats_new_names_no_single_device(self):
        for version in locales(WHATS_NEW):
            if version in SUBMITTED_NAMING_A_PHONE:
                continue
            for name in sorted(os.listdir(os.path.join(WHATS_NEW, version))):
                if not name.endswith(".txt"):
                    continue
                with self.subTest(version=version, locale=name[:-4]):
                    self.assertEqual(ONE_DEVICE.findall(read(os.path.join(WHATS_NEW, version, name))), [])

    def test_the_one_device_words_catch_each_locales_phone(self):
        # Every locale's word for the phone in 1.3's time-zone line, as submitted, is caught.
        folder = os.path.join(WHATS_NEW, "1.3")
        for name in sorted(os.listdir(folder)):
            with self.subTest(locale=name[:-4]):
                self.assertTrue(ONE_DEVICE.search(read(os.path.join(folder, name))))


if __name__ == "__main__":
    unittest.main()
