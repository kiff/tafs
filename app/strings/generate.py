#!/usr/bin/env python3
"""Writes the apps' words from the shared files here (see README.md).

  python3 app/strings/generate.py           write the generated files
  python3 app/strings/generate.py --check   fail if a generated file differs from what this writes

Generated for iPhone and iPad here: ios/Tafs/Localizable.xcstrings and
ios/Tafs/Design/Words.swift. Android's files are written by android.py, beside this file, when
it's there: it gives `generated(source, lines, languages) -> {path: text}`, as `ios` below does. The Chrome
extension's catalogs (chrome/_locales/) are written by chrome.py the same way.
Nobody edits a generated file by hand.
"""
import bisect
import json
import os
import re
import sys
import unicodedata

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
IOS_CATALOG = os.path.join(REPO, "ios", "Tafs", "Localizable.xcstrings")
IOS_SWIFT = os.path.join(REPO, "ios", "Tafs", "Design", "Words.swift")
IOS_AGES = os.path.join(REPO, "ios", "Tafs", "Design", "MinimumAge.swift")
# The code points of Unicode's strong right to left (bidi class R or AL), the table every app reads.
BIDI_R_AL = os.path.join(REPO, "contracts", "unicode", "bidi-r-al.json")
# What ends a paragraph, as the bidi algorithm has it (class B): the same set as DrawnLines.swift's `paragraphEnds`.
PARAGRAPH_ENDS = re.compile("[\n\r\x1c\x1d\x1e\x85\u2029]")

PLURAL_FORMS = ("zero", "one", "two", "few", "many", "other")
KEY = re.compile(r"^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$")
# A value: `{name}`; `{name|possessive}` for the name's possessive in the line's language; `{name|this}`
# for "this name" (`{name|This}` to open a sentence with it).
PLACEHOLDER = re.compile(r"\{([a-z][a-z0-9_]*)(?:\|(possessive|this|This))?\}")

# How a language makes a name's possessive, for `{name|possessive}`: a name ending in one of these
# letters takes the first suffix, any other the second ("Refunds'", "Rae's"; "Klaus'", "Raes").
# Only languages with such a rule are here; any other writes `{name}` and words the line around it
# ("la Carte de {taf}"). Both apps' generators read this one table.
POSSESSIVE = {"en": ("s", "'", "'s"), "de": ("sßxz", "'", "s")}

# How a language says "this name", for `{name|this}`: a name starting with one of these letters takes
# the first word, any other the second ("cet appareil", "ce Mac"). Only languages whose word for "this"
# changes with the name are here; any other writes its word in the line ("this {device}"). Both apps'
# generators read this one table, and the desktop apps keep the same rule (docs/languages.md).
# The table is right for the device kinds the apps name (Mac, PC, iPad, appareil, écran…): it takes every h as
# mute and y as a vowel, so a name a person typed ("héros", "yaourt") would need an exception list first.
THIS = {"fr": ("aeiouyhàâäéèêëîïôöùûüœæ", "cet ", "ce ")}
SWIFT_WORDS = {"default", "case", "class", "func", "let", "var", "in", "is", "as", "do", "for", "if", "else", "return",
               "self", "true", "false", "nil", "switch", "where", "while", "import", "init", "enum", "struct", "static",
               "protocol", "extension", "operator", "repeat", "throw", "throws", "try", "catch", "guard", "defer",
               "break", "continue", "internal", "private", "public", "open", "super", "Type", "Self", "Any"}


def area(key):
    """The feature a key belongs to: its first part (`drive.paused` is `drive`), and the file it's in."""
    return key.split(".", 1)[0]


def files_of(lang, folder=HERE):
    """A language's files, each with its lines as written: one per feature (`<lang>/<area>.json`), or, before
    the split, the language's one file (`<lang>.json`)."""
    split = os.path.join(folder, lang)
    old = os.path.join(folder, f"{lang}.json")
    if os.path.isdir(split) and os.path.exists(old):
        raise ValueError(f"{os.path.relpath(old, REPO)} is beside {lang}/: its words are in {lang}/ now, so remove it")
    if os.path.isdir(split):
        names = sorted(n for n in os.listdir(split) if n.endswith(".json"))
        paths = [os.path.join(split, n) for n in names]
    else:
        paths = [p for p in [os.path.join(folder, f"{lang}.json")] if os.path.exists(p)]
    out = {}
    for path in paths:
        with open(path, encoding="utf-8") as f:
            out[path] = json.load(f)
    return out


def load(lang, folder=HERE):
    """A language's lines, all its features together, by key. A key in another feature's file, or in two files,
    is refused: each feature's words live in one file, so two PRs on different features never touch the same one."""
    lines = {}
    for path, part in files_of(lang, folder).items():
        name = os.path.splitext(os.path.basename(path))[0]
        split = os.path.basename(os.path.dirname(path)) == lang
        for key, value in part.items():
            if split and area(key) != name:
                raise ValueError(f"{os.path.relpath(path, REPO)}: {key} belongs in {area(key)}.json")
            if key in lines:
                raise ValueError(f"{os.path.relpath(path, REPO)}: {key} is in two files")
            lines[key] = value
    return dict(sorted(lines.items()))


def save(lang, lines, folder=HERE):
    """Writes a language's lines, one file per feature, each sorted by key, as the files are kept."""
    split = os.path.join(folder, lang)
    os.makedirs(split, exist_ok=True)
    by_area = {}
    for key in sorted(lines):
        by_area.setdefault(area(key), {})[key] = lines[key]
    for name, part in by_area.items():
        with open(os.path.join(split, f"{name}.json"), "w", encoding="utf-8", newline="\n") as f:
            f.write(json.dumps(part, ensure_ascii=False, indent=2) + "\n")


def languages(folder=HERE):
    with open(os.path.join(folder, "languages.json"), encoding="utf-8") as f:
        return json.load(f)


def base_of(lang, folder=HERE):
    """A regional variant's base language (`languages.json`'s `variants`: "pt-BR" is "pt"), or the language itself."""
    return languages(folder).get("variants", {}).get(lang, lang)


def load_lines(folder=HERE):
    """Every language's lines, by language: each in `all`, and each regional variant (`variants`, "pt-BR": "pt") as its
    base's lines with its own on top. A variant holds only the lines that read differently there (`app/strings/pt-BR/`),
    so it never falls behind its base: a key it doesn't change reads as the base's."""
    langs = languages(folder)
    lines = {lang: load(lang, folder) for lang in langs["all"]}
    for variant, base in langs.get("variants", {}).items():
        lines[variant] = {**lines[base], **load(variant, folder)}
    return lines


def forms_of(line):
    """A line's texts: each plural form of a count, or the one text of a plain line."""
    return list(line.values()) if isinstance(line, dict) else [line]


def names_in(text):
    """A text's values by name, `{taf}` and `{taf|possessive}` alike, as they appear."""
    return [m.group(1) for m in PLACEHOLDER.finditer(text)]


def placeholders(line):
    """A line's placeholders, in the order they first appear."""
    seen = []
    for text in ([line["other"]] if isinstance(line, dict) and "other" in line else []) + forms_of(line):
        for name in names_in(text):
            if name not in seen:
                seen.append(name)
    return seen


def derived(key, source, lines=None):
    """The values a line carries after its own, each `(name, form)`: every `{name|possessive}`,
    `{name|this}` and `{name|This}` any language writes, English first, then the others, in the order
    they first appear. Every language is given them, in this order, whether or not its own words use them."""
    seen = []
    for line in [source.get(key)] + [lines[lang].get(key) for lang in sorted(lines or {})]:
        for text in forms_of(line) if line is not None else []:
            for m in PLACEHOLDER.finditer(text):
                if m.group(2) and (m.group(1), m.group(2)) not in seen:
                    seen.append((m.group(1), m.group(2)))
    return seen


def possessives(key, source, lines=None):
    """The names whose possessive a line carries after its own values (`derived`)."""
    return [name for name, form in derived(key, source, lines) if form == "possessive"]


def position(m, names, extra):
    """A placeholder's place among a line's values: its own (`names`), then the derived (`extra`)."""
    return len(names) + list(extra).index((m.group(1), m.group(2))) if m.group(2) else names.index(m.group(1))


def possessive(name, lang):
    """A name's possessive by the language's rule (POSSESSIVE); the name as it is in a language
    with none. The apps' own functions are generated from the same table."""
    if lang not in POSSESSIVE or not name:
        return name
    ends, after, other = POSSESSIVE[lang]
    return name + (after if name[-1].lower() in ends else other)


def this(name, lang, capital=False):
    """"This name" by the language's rule (THIS): "ce Mac", "cet appareil"; the name as it is in a
    language with none. `capital` opens a sentence: "Cet appareil". The apps' own functions are
    generated from the same table."""
    if lang not in THIS or not name:
        return name
    starts, before, other = THIS[lang]
    word = before if name[0].lower() in starts else other
    return (word[:1].upper() + word[1:] if capital else word) + name


def swift_derived(name, form):
    """A derived value as Words.swift's accessors give it."""
    if form == "possessive":
        return f"Words.possessive({name})"
    return f"Words.demonstrative({name}{', capital: true' if form == 'This' else ''})"


def arguments(key, source):
    """A line's values in the order every language is given them: English's order. A count's
    `count` always comes first, whether or not its words show the number ("All of the Card",
    "All of the Cards"): it picks the form."""
    names = placeholders(source[key])
    if isinstance(source[key], dict):
        if "count" in names:
            names.remove("count")
        names.insert(0, "count")
    return names


def is_count(key, source, name):
    return name == "count" and isinstance(source[key], dict)


# ---------------------------------------------------------------- iPhone and iPad

# The catalog's own entry that says which plural form a number takes in the app's language:
# "%lld|one", "%lld|few"… Words.swift asks it, then reads the line's entry for that form.
IOS_PLURAL_KEY = "_plural"

# The catalog's own entry that names the language its lines are in ("en"), so Words.swift writes
# a number, and fills a line, in the language of the line itself. The device's region doesn't
# decide it, and neither does `Bundle.main.preferredLocalizations`: that can answer Spanish or
# French, the languages of Siri's phrases, while every screen is still in English.
IOS_LANGUAGE_KEY = "_language"
# A language the app formats with other than its own plain locale: Arabic, with Western digits and the Gregorian calendar, as
# its legal pages and its lines write figures (an "ar" locale would write Arabic-script digits, and "ar_SA" the Hijri calendar).
IOS_LOCALE = {"ar": "ar-u-ca-gregory-nu-latn"}

# The plural forms a language's whole numbers take (CLDR), beside "other".
PLURALS = {"en": ["one"], "de": ["one"], "nl": ["one"], "it": ["one"], "es": ["one"], "pt": ["one"], "fr": ["one"],
           "pl": ["one", "few", "many"], "ja": [], "ko": [], "et": ["one"], "el": ["one"], "lt": ["one", "few"], "lv": ["zero", "one"],
           "cs": ["one", "few"], "sk": ["one", "few"], "sl": ["one", "two", "few"], "hu": ["one"], "ro": ["one", "few"], "bg": ["one"], "hr": ["one", "few"], "tr": ["one"], "id": [], "vi": [], "th": [], "zh": [], "ar": ["zero", "one", "two", "few", "many"],
           # Batch 4. Hebrew's "many" left CLDR in 42: an older phone that still asks for it reads "other". Armenian and Bengali's
           # "one" is 0 and 1.
           "sr": ["one", "few"], "he": ["one", "two"], "sq": ["one"], "ka": ["one"], "hy": ["one"], "az": ["one"], "bn": ["one"],
           # Batch 5. Catalan's "many" is only for the compact form ("1 M"), never a whole count; Khmer and Lao have no plural.
           # Russian, Malay and Uzbek are ready for when they come.
           "ca": ["one"], "mk": ["one"], "mn": ["one"], "ne": ["one"], "km": [], "lo": [],
           # Batch 6. Turkmen has one and other.
           "tk": ["one"],
           # Batch 7. Hindi's "one" covers 0 and 1; Urdu has one and other.
           "hi": ["one"], "ur": ["one"],
           "ru": ["one", "few", "many"], "ms": [], "uz": ["one"]}


def ios_text(text, key, source, owned=()):
    """A line in the catalog's form: each placeholder by its position, so a language may reorder
    them. Every value is text, a count's number too, as the app writes it. A name's possessive or
    "this name" (`owned`, from `derived`) comes after the line's own values. A line with no values is
    never formatted (`Words.line` returns it as it is), so its `%` stays as it is."""
    names = arguments(key, source)
    if not names:
        return text
    text = text.replace("%", "%%")

    return PLACEHOLDER.sub(lambda m: f"%{position(m, names, owned) + 1}$@", text)


def ios_form_key(key, form):
    """A count's entry for one plural form."""
    return f"{key}|{form}"


def ios_catalog(source, shipped, lines):
    def unit(value):
        return {"stringUnit": {"state": "translated", "value": value}}

    strings = {}
    for key in sorted(source):
        owned = derived(key, source, lines)
        if isinstance(source[key], dict):
            # A count: one entry for each plural form any shipped language has.
            for form in PLURAL_FORMS:
                localizations = {lang: unit(ios_text(lines[lang][key][form], key, source, owned)) for lang in shipped
                                 if isinstance(lines[lang].get(key), dict) and form in lines[lang][key]}
                if localizations:
                    strings[ios_form_key(key, form)] = {"extractionState": "manual", "localizations": localizations}
            continue
        localizations = {lang: unit(ios_text(lines[lang][key], key, source, owned)) for lang in shipped if key in lines[lang]}
        strings[key] = {"extractionState": "manual", "localizations": localizations}
    # Which form a number takes, in each shipped language's own rules.
    strings[IOS_PLURAL_KEY] = {"extractionState": "manual", "localizations": {
        lang: {"variations": {"plural": {form: unit(f"%lld|{form}") for form in PLURALS[lang.split("-")[0]] + ["other"]}}} for lang in shipped}}
    # The language each language's lines are in: its own tag.
    strings[IOS_LANGUAGE_KEY] = {"extractionState": "manual", "localizations": {lang: unit(lang) for lang in shipped}}
    catalog = {"sourceLanguage": "en", "strings": strings, "version": "1.0"}
    return json.dumps(catalog, ensure_ascii=False, indent=2, sort_keys=True) + "\n"


def camel(part, upper=False):
    words = part.split("_")
    out = (words[0].capitalize() if upper else words[0]) + "".join(w.capitalize() for w in words[1:])
    return f"`{out}`" if out in SWIFT_WORDS else out


def ages(folder=HERE):
    """The minimum age to use the apps, by country (`ages.json`): `default`, and a
    country (ISO 3166-1, upper case) whose law asks for more. The welcome's age line says the person's."""
    with open(os.path.join(folder, "ages.json"), encoding="utf-8") as f:
        return json.load(f)


def ios_ages(table):
    """MinimumAge.swift: the table as Swift, so the welcome reads the person's country's age."""
    rows = ", ".join(f'"{country}": {age}' for country, age in sorted(table.items()) if country != "default")
    return "\n".join([
        "// Generated by app/strings/generate.py from app/strings/ages.json. Don't edit by hand.",
        "",
        "/// The minimum age to use the app, by country (ISO 3166-1): `ages.json`. Any other country,",
        "/// or none known, is `standard`.",
        "enum MinimumAge {",
        f"    static let standard = {table['default']}",
        f"    static let byCountry: [String: Int] = [{rows}]",
        "",
        "    /// The age for a country code as `Locale.Region` gives it (\"IN\"), or `standard`.",
        "    static func of(_ country: String?) -> Int {",
        "        guard let country else { return standard }",
        "        return byCountry[country.uppercased()] ?? standard",
        "    }",
        "}",
        "",
    ])


def strong_right_to_left(path=BIDI_R_AL):
    """Unicode's strong right-to-left code points (bidi class R or AL), as inclusive (first, last) ranges."""
    with open(path, encoding="utf-8") as f:
        return [tuple(r) for r in json.load(f)["ranges"]]


def opens_left_to_right(text, ranges):
    """Whether a paragraph of [text] that holds a right-to-left character opens on a value or a left-to-right letter
    (`{taf} بانتظارك`, `Gmail: …`), so that where it's drawn it could read left to right. The direction marks never
    decide, as in DrawnLines.swift. This only says which lines go through a drawn twin: the mark itself is the shared
    rule's (contracts/flows/rtl-lines.json), added at draw time."""
    starts = [first for first, _ in ranges]

    def right_to_left(c):
        v = ord(c)
        if v in (0x200E, 0x200F, 0x061C):
            return False
        i = bisect.bisect_right(starts, v) - 1
        return i >= 0 and v <= ranges[i][1]

    for paragraph in PARAGRAPH_ENDS.split(text):
        if not any(right_to_left(c) for c in paragraph):
            continue
        i = 0
        while i < len(paragraph):
            if PLACEHOLDER.match(paragraph, i):
                return True
            c = paragraph[i]
            if right_to_left(c):
                break
            if unicodedata.bidirectional(c) == "L":
                return True
            i += 1
    return False


def drawn_keys(lines, shipped, ranges=None):
    """The keys whose line, in some shipped language, has a right-to-left paragraph that opens on a value or on
    Latin words: the ones a screen draws through `Words.Drawn`. A line still written as English's is left out,
    since it has no right-to-left letter to mark."""
    ranges = ranges if ranges is not None else strong_right_to_left()
    english = lines.get("en", {})
    out = set()
    for lang in shipped:
        for key, line in lines.get(lang, {}).items():
            if key in english and line != english[key] and any(opens_left_to_right(t, ranges) for t in forms_of(line)):
                out.add(key)
    return sorted(out)


def ios_swift(source, lines=None, shipped=("en",)):
    """A typed accessor for each key, nested by the key's parts: Words.NeedsYou.approveOnce. It
    takes a name as it is, and gives the catalog its possessive too where a line wants it."""
    tree = {}
    for key in sorted(source):
        node = tree
        parts = key.split(".")
        for part in parts[:-1]:
            node = node.setdefault(part, {})
        node[parts[-1]] = key

    out = ["// Generated by app/strings/generate.py from app/strings/en/. Don't edit: change the",
           "// shared files and run the generator (docs/languages.md, app/strings/README.md).",
           "import Foundation",
           "",
           "/// The app's own words, each by its shared key, in the app's language.",
           "enum Words {"]

    def emit(node, depth, wrap=lambda body: body, only=None):
        pad = "    " * depth
        for name in sorted(node):
            value = node[name]
            if isinstance(value, dict):
                if only is not None and not any(k in only for k in leaves(value)):
                    continue
                out.append(f"{pad}enum {camel(name, upper=True)} {{")
                emit(value, depth + 1, wrap, only)
                out.append(f"{pad}}}")
                continue
            key = value
            if only is not None and key not in only:
                continue
            english = source[key]["other"] if isinstance(source[key], dict) else source[key]
            # One comment line: a line's own line breaks are written as \n.
            out.append(f"{pad}/// {english}".replace("\n", "\\n"))
            names = arguments(key, source)
            if not names:
                out.append(f'{pad}static var {camel(name)}: String {{ {wrap(f"Words.line({chr(34)}{key}{chr(34)})")} }}')
                continue
            params = ", ".join(f"{camel(n)}: {'Int' if is_count(key, source, n) else 'String'}" for n in names)
            owned = "".join(f", {swift_derived(camel(n), form)}" for n, form in derived(key, source, lines))
            if isinstance(source[key], dict):
                rest = "".join(f", {camel(n)}" for n in names[1:]) + owned
                body = wrap(f'Words.count("{key}", count{rest})')
            else:
                args = ", ".join(camel(n) for n in names) + owned
                body = wrap(f'Words.line("{key}", {args})')
            out.append(f"{pad}static func {camel(name)}({params}) -> String {{ {body} }}")

    def leaves(node):
        for value in node.values():
            yield from (leaves(value) if isinstance(value, dict) else [value])

    emit(tree, 1)
    drawn = set(drawn_keys(lines, shipped)) if lines else set()
    if drawn:
        out += ["",
                "    /// The lines that, in a right-to-left language, can open on a value or on Latin words (`{taf} بانتظارك`),",
                "    /// as a screen draws them: the same line, with `drawn`'s mark for the app's language added. A screen draws",
                "    /// these through here; whatever is copied, sent or compared takes the bare line above, which never carries a",
                "    /// mark (docs/languages.md). Which keys are here is the generator's `drawn_keys`.",
                "    enum Drawn {"]
        emit(tree, 2, wrap=lambda body: f"Words.drawn({body})", only=drawn)
        out += ["    }",
                "",
                "    /// Whether the app's language is written right to left: the direction every scene, window and sheet takes",
                "    /// (`AppLanguage.turn`), read from the catalog's own language entry.",
                f"    static var isRightToLeft: Bool {{ Locale.Language(identifier: bundle.localizedString(forKey: \"{IOS_LANGUAGE_KEY}\", value: \"en\", table: nil)).characterDirection == .rightToLeft }}",
                "",
                "    /// [line] as the app's language draws it: `drawn` with the app's direction.",
                "    static func drawn(_ line: String) -> String { drawn(line, rightToLeft: isRightToLeft) }"]
    out += ["",
            "    /// A line by its key, with its values.",
            "    static func line(_ key: String, _ values: String...) -> String {",
            "        filled(key, values)",
            "    }",
            "",
            "    /// A count's line: the plural form its number takes in the app's language, else `other`.",
            "    /// The number is the line's first value, written as the app's language writes it.",
            "    static func count(_ key: String, _ count: Int, _ values: String...) -> String {",
            "        let form = \"\\(key)|\\(pluralForm(count))\"",
            "        let known = bundle.localizedString(forKey: form, value: nil, table: nil) != form",
            "        return filled(known ? form : \"\\(key)|other\", [number(count)] + values)",
            "    }",
            "",
            "    /// The languages the app's screens are written in, as `languages.json` ships them: what it",
            "    /// asks the servers for, never a language only Siri's phrases are in.",
            "    static let languages = [" + ", ".join(f'"{lang}"' for lang in shipped) + "]",
            "",
            "    /// The catalog the lines are read from: the system's pick for the app, or the language picked",
            "    /// in the app (`AppLanguage.choose`), so a pick applies at once, with no relaunch.",
            "    nonisolated(unsafe) static var bundle = Bundle.main",
            "",
            "    /// The language the app's lines are in, as the catalog names it, never the device's region.",
            f"    static var locale: Locale {{ locale(for: bundle.localizedString(forKey: \"{IOS_LANGUAGE_KEY}\", value: \"en\", table: nil)) }}",
            "",
            "    /// The locales the app formats with where a language's own writes figures or dates the lines don't (Arabic: Western",
            "    /// digits, the Gregorian calendar). Any other language is its own code.",
            f"    static let localeIdentifiers: [String: String] = [{", ".join(f'\"{k}\": \"{v}\"' for k, v in sorted(IOS_LOCALE.items()))}]",
            "",
            "    /// The locale a language code is formatted with.",
            "    static func locale(for code: String) -> Locale { Locale(identifier: localeIdentifiers[code] ?? code) }",
            "",
            "    /// A count's number as the app's language writes it: 1,000, 1.000, 1 000.",
            "    static func number(_ n: Int) -> String {",
            "        let formatter = NumberFormatter()",
            "        formatter.numberStyle = .decimal",
            "        formatter.locale = locale",
            "        return formatter.string(from: NSNumber(value: n)) ?? String(n)",
            "    }",
            "",
            "    /// Names joined as the lines' language joins them: \"Refunds and Bills\", \"A, B, and C\".",
            "    static func list(_ names: [String]) -> String {",
            "        let formatter = ListFormatter()",
            "        formatter.locale = locale",
            "        return formatter.string(from: names) ?? names.joined(separator: \", \")",
            "    }",
            "",
            "    /// A number's ordinal as the lines' language writes it: 21st, 21., 21e.",
            "    static func ordinal(_ n: Int) -> String { ordinal(n, locale: locale) }",
            "",
            "    /// `ordinal` in `locale`. Turkmen, Urdu, Hindi, Bengali and Mongolian are written here, from CLDR's ordinal classes, since",
            "    /// the system's ICU has no ordinal for some of them (English \"6th\" instead) and Hindi's is masculine, while the Card's",
            "    /// line is about a call (feminine). Every other language is the system's. The digits are the language's own, as numbers are.",
            "    static func ordinal(_ n: Int, locale: Locale) -> String {",
            "        let digits = NumberFormatter()",
            "        digits.numberStyle = .none",
            "        digits.locale = locale",
            "        let d = digits.string(from: NSNumber(value: n)) ?? String(n)",
            "        switch locale.language.languageCode?.identifier ?? \"en\" {",
            "        case \"tk\": return d + ([6, 9].contains(abs(n) % 10) || n == 10 ? \"-njy\" : \"-nji\")",
            "        case \"ur\": return d + \"ویں\"",
            "        case \"hi\":",
            "            switch n {",
            "            case 0: return d",
            "            case 1: return d + \"ली\"",
            "            case 2, 3: return d + \"री\"",
            "            case 4: return d + \"थी\"",
            "            case 6: return d + \"ठी\"",
            "            default: return d + \"वीं\"",
            "            }",
            "        case \"bn\":",
            "            switch n {",
            "            case 1, 5, 7, 8, 9, 10: return d + \"ম\"",
            "            case 2, 3: return d + \"য়\"",
            "            case 4: return d + \"র্থ\"",
            "            case 6: return d + \"ষ্ঠ\"",
            "            default: return d + \"তম\"",
            "            }",
            "        case \"mn\": return d + \"-р\"",
            "        default:",
            "            let formatter = NumberFormatter()",
            "            formatter.numberStyle = .ordinal",
            "            formatter.locale = locale",
            "            return formatter.string(from: NSNumber(value: n)) ?? String(n)",
            "        }",
            "    }",
            "",
            "    /// A name's possessive in the lines' language (app/strings/generate.py, POSSESSIVE): \"Refunds'\",",
            "    /// \"Rae's\". A language with no rule keeps the name: its lines word around it.",
            "    static func possessive(_ name: String) -> String {",
            "        guard let last = name.lowercased().last else { return name }",
            "        switch locale.language.languageCode?.identifier ?? \"en\" {"]
    for lang, (ends, after, other) in POSSESSIVE.items():
        out.append(f'        case "{lang}": return name + ("{ends}".contains(last) ? "{after}" : "{other}")')
    out += ["        default: return name",
            "        }",
            "    }",
            "",
            "    /// \"This name\" in the lines' language (app/strings/generate.py, THIS): \"ce Mac\", \"cet appareil\";",
            "    /// `capital` opens a sentence. A language with no rule keeps the name: its lines write their own word.",
            "    static func demonstrative(_ name: String, capital: Bool = false) -> String {",
            "        guard let first = name.lowercased().first else { return name }",
            "        let word: String",
            "        switch locale.language.languageCode?.identifier ?? \"en\" {"]
    for lang, (starts, before, other) in THIS.items():
        out.append(f'        case "{lang}": word = "{starts}".contains(first) ? "{before}" : "{other}"')
    out += ["        default: return name",
            "        }",
            "        return (capital ? word.prefix(1).uppercased() + word.dropFirst() : word) + name",
            "    }",
            "",
            "    /// The plural form a number takes in the app's language: one, few, many, other…",
            "    static func pluralForm(_ count: Int) -> String {",
            f"        let format = bundle.localizedString(forKey: \"{IOS_PLURAL_KEY}\", value: nil, table: nil)",
            "        let picked = String(format: format, locale: locale, count)",
            "        return picked.split(separator: \"|\").last.map(String.init) ?? \"other\"",
            "    }",
            "",
            "    private static func filled(_ key: String, _ values: [String]) -> String {",
            "        let format = bundle.localizedString(forKey: key, value: nil, table: nil)",
            "        return values.isEmpty ? format : String(format: format, locale: locale, arguments: isolated(values, in: locale))",
            "    }",
            "",
            "    /// In a right-to-left language each value is set apart (U+2068 FIRST STRONG ISOLATE … U+2069 POP DIRECTIONAL",
            "    /// ISOLATE), so a taf's or person's name in Latin letters takes its own direction without turning the sentence",
            "    /// around it. Left to right, values are as they are. Inside the isolate a value carries no direction character of",
            "    /// its own, so none can close it early, whoever calls.",
            "    static func isolated(_ values: [String], in locale: Locale) -> [String] {",
            "        guard Locale.characterDirection(forLanguage: locale.language.languageCode?.identifier ?? locale.identifier) == .rightToLeft else { return values }",
            "        return values.map { \"\\u{2068}\\(withoutDirection($0))\\u{2069}\" }",
            "    }",
            "",
            "    /// The text with U+202A–U+202E, U+2066–U+2069, U+200E, U+200F and U+061C taken out, and nothing else changed.",
            "    static func withoutDirection(_ text: String) -> String {",
            "        String(String.UnicodeScalarView(text.unicodeScalars.filter { s in",
            "            !((0x202A...0x202E).contains(s.value) || (0x2066...0x2069).contains(s.value) || [0x200E, 0x200F, 0x061C].contains(s.value))",
            "        }))",
            "    }",
            "}",
            ""]
    return "\n".join(out)


# ---------------------------------------------------------------- the files

def generated(folder=HERE, preview=()):
    """Every generated file: its path and what it holds. `preview`: languages in `all` but not shipped yet, written
    into the iOS catalog for a screenshot run only (ios.yml's `preview` set), never committed; a key they lack reads
    in English, as the catalog falls back. Android's files aren't written then."""
    langs = languages(folder)
    source = load("en", folder)
    lines = load_lines(folder)
    previewed = [lang for lang in preview if lang in langs["all"] and lang not in langs["shipped"]]
    shipped = langs["shipped"] + previewed
    # A previewed language's missing lines are English in its own catalog: a key without a line of its own would
    # otherwise show as the key itself ("record.title"), since the app reads the language's own table.
    for lang in previewed:
        lines[lang] = {**source, **lines[lang]}
    # The Chrome extension's own lines (chrome.py's ONLY_CHROME) are in its catalogs only, never in a phone's files.
    chrome = None if preview else emitter("chrome")
    apps = phone_lines(source, chrome)
    every = {lang: phone_lines(lang_lines, chrome) for lang, lang_lines in lines.items()}
    files = {IOS_CATALOG: ios_catalog(apps, shipped, every), IOS_SWIFT: ios_swift(apps, every, shipped),
             IOS_AGES: ios_ages(ages(folder))}
    android = None if preview else emitter("android")
    if android:
        files.update(android.generated(apps, every, langs))
    if chrome:
        files.update(chrome.generated(source, lines, langs))
    return files


def phone_lines(lines, chrome):
    """A language's lines without the Chrome extension's own area: the phones' and the watches' files never carry them."""
    if not chrome:
        return lines
    return {key: line for key, line in lines.items() if not chrome.is_chromes(key)}


def emitter(name):
    """Another app's emitter beside this file (android.py, chrome.py), once it's there."""
    if not os.path.exists(os.path.join(HERE, f"{name}.py")):
        return None
    if HERE not in sys.path:
        sys.path.insert(0, HERE)
    return __import__(name)


def resource_name(key):
    """A key as both apps' tools can name it: its dots as underscores. Two keys must never make
    the same name."""
    return key.replace(".", "_")


def main(argv):
    check = "--check" in argv
    # `--preview ko`: a screenshot run's catalog with an unshipped language in it (never with --check, never committed).
    preview = argv[argv.index("--preview") + 1].split(",") if "--preview" in argv else []
    if preview and check:
        print("--preview writes a screenshot run's catalog; it can't be checked")
        return 2
    unknown = [lang for lang in preview if lang not in languages()["all"]]
    if unknown:
        print("--preview takes languages from languages.json's all:", *unknown)
        return 2
    stale = []
    for path, text in generated(preview=preview).items():
        current = None
        if os.path.exists(path):
            with open(path, encoding="utf-8") as f:
                current = f.read()
        if current == text:
            continue
        if check:
            stale.append(os.path.relpath(path, REPO))
        else:
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, "w", encoding="utf-8") as f:
                f.write(text)
            print("wrote", os.path.relpath(path, REPO))
    if stale:
        print("Out of date, run python3 app/strings/generate.py:", *stale, sep="\n  ")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
