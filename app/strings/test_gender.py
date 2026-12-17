"""A line never guesses the person's gender (docs/languages.md): the forms that put "you" in one gender, by language,
which a line says another way. Run with python3 -m unittest discover -s app/strings"""
import glob
import json
import os
import re
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
# tafs cloud's served words, one TypeScript file per language: the same rule holds there.
RUNTIME = os.path.join(HERE, "..", "..", "runtime", "src", "cloud", "words")

# Each pattern is a singular form about "you" that marks one gender. The polite plural (Czech, Slovak, Lithuanian and
# the South Slavic languages) and Arabic's imperative address anyone, so they aren't here.
GUESSES = {
    "fr": [r"\b[Vv]ous êtes \w+é\b", r"\bne vous a pas reconnu\b"],
    "it": [r"\b[Ss]ei (pronto|connesso|disconnesso|uscito)\b"],
    "lv": [r"\b(esi|neesi|Neesi|būsi) \w+(ies|is|ts)\b", r"\b[Tt]u esi \w+(ies|is|ts)\b"],
    "ro": [r"\b(sunteți|Sunteți|ești|Ești|fiți|veți fi|să fii) \w+(at|it|ut)\b"],
    "mk": [r"\bси (потребен|најавен|одјавен|поврзан|подготвен)\b", r"\b(Одјавен|Поврзан|Најавен) си\b"],
    "ar": [r"أنت متصل", r"تكون مسجّل", r"^مسجّل الدخول", r"تكون متصلًا"],
    "ca": [r"\b([Ee]stàs|[Ee]staràs|[Ss]iguis) \w+(at|it|ut|ada|ida|uda)\b", r"\b[Bb]envingut\b"],
    # Polish: the past and conditional "you" forms end in -łeś/-łaś (and -łbyś/-łabyś) by gender.
    "pl": [r"\w+(łeś|łaś|łbyś|łabyś)\b", r"\bżebyś (był|była)\b", r"\b[Jj]esteś (zalogowan[ya]|połączon[ya]|gotow[ya]|pewien|pewna|pewny)\b"],
}


def lines(lang):
    """Every line of a language, by key, plural forms included."""
    out = {}
    for path in sorted(glob.glob(os.path.join(HERE, lang, "*.json"))):
        with open(path, encoding="utf-8") as f:
            for key, value in json.load(f).items():
                if isinstance(value, dict):
                    for form, text in value.items():
                        out[f"{key}.{form}"] = text
                else:
                    out[key] = value
    return out


def runtime_lines(lang):
    """tafs cloud's served words for a language, by line number: each source line, which holds one key's words."""
    with open(os.path.join(RUNTIME, f"{lang}.ts"), encoding="utf-8") as f:
        return {f"{lang}.ts:{n}": line.strip() for n, line in enumerate(f, 1)}


def guesses(lang, found):
    return [(key, text) for key, text in found.items()
            if isinstance(text, str) and any(re.search(p, text) for p in GUESSES[lang])]


class GenderGuessTest(unittest.TestCase):
    def test_no_line_puts_you_in_one_gender(self):
        for lang in GUESSES:
            with self.subTest(lang=lang):
                self.assertEqual(guesses(lang, lines(lang)), [])

    def test_no_served_word_puts_you_in_one_gender(self):
        for lang in GUESSES:
            with self.subTest(lang=lang):
                self.assertEqual(guesses(lang, runtime_lines(lang)), [])

    def test_every_language_with_a_guess_is_scanned(self):
        self.assertEqual(sorted(GUESSES), ["ar", "ca", "fr", "it", "lv", "mk", "pl", "ro"])

    def test_each_pattern_catches_the_form_it_names(self):
        planted = {
            "fr": "Vous êtes déconnecté.",
            "it": "Ora sei connesso.",
            "lv": "Tu esi izrakstījies.",
            "ro": "Nu sunteți conectat.",
            "mk": "Одјавен си.",
            "ar": "أنت متصل.",
            "ca": "Estàs connectat.",
            "pl": "Zasady, które zaakceptowałeś, nie mówią.",
        }
        more = {"ca": ["Estàs connectada.", "Estàs desconnectat."], "pl": ["Jesteś pewna?", "Gdzie jesteś zalogowana.", "Zalogowałaś się."]}
        for lang, texts in more.items():
            for text in texts:
                with self.subTest(lang=lang, text=text):
                    self.assertEqual(guesses(lang, {"planted": text}), [("planted", text)])
        for lang, text in planted.items():
            with self.subTest(lang=lang):
                self.assertEqual(guesses(lang, {"planted": text}), [("planted", text)])

    def test_the_forms_that_address_anyone_stay(self):
        kept = {
            "fr": "Votre session est fermée.",
            "lv": "Tu izrakstījies.",
            "ro": "V-ați deconectat.",
            "mk": "Се одјави.",
            "ar": "اختر خطة.",
            "ca": "Connexió establerta.",
            "pl": "Zasady zaakceptowane przez Ciebie nie mówią.",
        }
        for lang, text in kept.items():
            with self.subTest(lang=lang):
                self.assertEqual(guesses(lang, {"kept": text}), [])


if __name__ == "__main__":
    unittest.main()
