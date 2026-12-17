"""Chrome's half of the shared app strings (app/strings/<lang>/<area>.json): the extension's catalogs,
chrome/_locales/<folder>/messages.json, for the shipped languages.

- Every line of the extension's own area (`extension.json`) goes in under its name without the area:
  `extension.pair_title` is `pair_title`. So the extension's code names its lines as it always has, and a name it
  builds (`"step_refused_" + code`) still finds its line.
- A line the extension shares with the phones is the phones' own, under the extension's name for it (EXTENSION_KEYS), as
  the Wear OS watch's are (android.py's WEAR_KEYS). A fix to it is a fix to every app.
- A count is six lines, `<name>_zero` to `<name>_other`, the form `chrome/src/chatrow.js` picks with `Intl.PluralRules`. A
  form the language doesn't have reads as its "other".
- A value `{name}` is Chrome's `$NAME$`, numbered `$1`, `$2`… in English's order, so a language may put its values in any
  order. A literal `$` is written `$$`.
- English's notes for translators (`extension_notes.json`) go in as each line's `description`.
- The served words reader's map, `chrome/src/wordkeys.js`: each of the extension's names with its shared key, each count's
  own forms in each language (its catalog writes all six, a missing one as "other", so the forms can't be read back from
  it), and the held rules of `held.json`. tafs cloud serves lines by shared key (`GET /v1/app/words`), and the reader takes
  one only where `vectors/served-words.json` says it may.

Nobody edits those files by hand. `generate.py` calls `generated(source, lines, languages)` and writes what it returns.
The phones' and the desktops' own files leave the extension's area out (`ONLY_CHROME`).
"""

import json
import os
import re

import generate

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
LOCALES = os.path.join(REPO, "chrome", "_locales")
NOTES = os.path.join(HERE, "extension_notes.json")
HELD = os.path.join(HERE, "held.json")
# The served words reader's map (chrome/src/served.js): which shared key each of the extension's lines is, and what it may take.
READER = os.path.join(REPO, "chrome", "src", "wordkeys.js")

# The extension's own area: its lines are in no other app's files.
ONLY_CHROME = ("extension",)

# The phones' lines the extension shows as they are, by the extension's own name for each.
EXTENSION_KEYS = {
    "approve_on_phone": "commerce.approve_on_your_phone",
    "attach_remove": "chat.file.remove",
    "chat_copied": "common.copied",
    "chat_copy": "common.copy",
    "chat_copy_answer": "chat.answer.copy_label",
    "chat_copy_selected": "door.api.selected",
    "chat_duration_minutes": "work.duration.minutes",
    "chat_duration_seconds": "work.duration.seconds",
    "chat_edit_and_send": "chat.edit_and_send",
    "chat_more": "chat.answer.more",
    "chat_send_again": "chat.send_again",
    "chat_today": "calendar.today",
    "chat_work_not_made": "chat.work.not_made_read_first",
    "chat_worked": "chat.worked",
    "chat_yesterday": "chat.day.yesterday",
    "coach_archive": "coach.chats.archive",
    "coach_archived": "coach.chats.archived",
    "coach_new": "coach.new_conversation",
    "coach_previous": "coach.chats.previous",
    "coach_send": "common.send",
    "coach_title": "coach.title",
    "coach_unarchive": "coach.chats.put_back",
    "coach_untitled": "coach.chats.untitled",
    "connected": "connect.status.connected",
    "kiff_error_busy": "error.busy",
    "kiff_error_changed": "error.changed",
    "kiff_error_down": "error.down",
    "kiff_error_not_allowed": "error.not_allowed",
    "kiff_error_offline": "error.offline",
    "kiff_error_ours": "error.ours",
    "kiff_error_signed_out": "error.signed_out",
    "hand_declined": "common.not_now",
    "hand_done": "common.done",
    "hand_says": "needs_you.taf_says",
    "onboard_done": "common.done",
    "onboard_next": "common.next",
    "onboard_skip": "onboarding.skip",
    "onboard_whats_next": "common.whats_next",
    "page_consent_allow": "watch.sign_in_allow",
    "page_consent_not_now": "common.not_now",
    "pair_button": "chrome.confirm",
    "pair_profile": "chrome.profile_note",
    "pair_qr_cancel": "common.cancel",
    "pair_qr_new": "pair.new_code",
    "pair_qr_pair": "chrome.confirm",
    "pair_sending": "common.sending",
    "pause": "knob.pause",
    "report_already": "report.already",
    "report_answer_gone": "needs_you.answer_gone",
    "report_cancel": "common.cancel",
    "report_done": "common.done",
    "report_menu": "report.menu",
    "report_not_reached": "kiff.did_not_reach_kiff_try",
    "report_not_sent_why": "report.not_sent_why",
    "report_note_hint": "report.note_hint",
    "report_note_most": "report.note_most_characters",
    "report_person_reads": "report.person_kiff_reads_your_report",
    "report_reason_harmful": "report.reason.harmful",
    "report_reason_offensive": "report.reason.offensive",
    "report_reason_other": "report.reason.other",
    "report_reason_wrong": "report.reason.wrong",
    "report_send": "common.send",
    "report_thanks": "report.thanks",
    "report_what_wrong": "report.what_wrong",
    "resume": "knob.resume",
    "steer_held": "chat.held",
    "steer_reads_next": "chat.steer.taf_reads_next",
    "stop": "chat.stop",
    "taf_placeholder": "chat.message_taf",
    "unpair": "connect.v2.unpair_chrome",
    "unpair_not_done": "common.didnt_go_through",
    "unpair_what": "chrome.remove",
}

# A language's folder, as Chrome names its locales: an underscore before the region, and Portuguese always with its region.
# Serbian ships in Latin script, which is the only Serbian Chrome has; Traditional Chinese is Chrome's zh_TW.
FOLDERS = {"pt": "pt_PT", "pt-BR": "pt_BR", "sr-Latn": "sr", "zh-Hant": "zh_TW"}
# The line naming the catalog's own language (`catalog`): written by this script, not a shared line.
CATALOG_LANG = "catalog_lang"
# A name Chrome takes for a line: letters, digits and underscores. Chrome reads it ignoring case.
NAME = re.compile(r"^[A-Za-z0-9_]+$")


def folder(lang):
    return FOLDERS.get(lang, lang.replace("-", "_"))


def is_chromes(key):
    return generate.area(key) in ONLY_CHROME


def names(source):
    """Every line the extension carries, by its name there: its own area's, then EXTENSION_KEYS. A name made twice,
    even only by case, is refused, as is a shared key that isn't a phone line."""
    out = {}
    for key in source:
        if is_chromes(key):
            out[key.split(".", 1)[1]] = key
    # A key in EXTENSION_KEYS that isn't here is left out, as android.py leaves out a missing WEAR_KEYS line: the extension
    # then shows the line's name, and the strings tests check that every one is in app/strings/en/.
    for name, key in EXTENSION_KEYS.items():
        if key not in source:
            continue
        if is_chromes(key):
            raise ValueError(f"EXTENSION_KEYS: {name} names {key}, the extension's own line; name it {key.split('.', 1)[1]} there")
        if name in out:
            raise ValueError(f"EXTENSION_KEYS: {name} is also extension.{name}")
        if name == CATALOG_LANG:
            raise ValueError(f"EXTENSION_KEYS: {CATALOG_LANG} is the catalog's own language line")
        out[name] = key
    seen = {}
    for name, key in out.items():
        forms = [f"{name}_{f}" for f in generate.PLURAL_FORMS] if isinstance(source[key], dict) else [name]
        for n in forms:
            if not NAME.match(n):
                raise ValueError(f"{key}: Chrome names a line with letters, digits and underscores only, not {n}")
            if n.lower() in seen:
                raise ValueError(f"{key} and {seen[n.lower()]} are both {n} in Chrome, which ignores case")
            seen[n.lower()] = key
    return out


def message(text, order, key, lang):
    """One text as Chrome writes it: `{name}` as `$NAME$`, a literal `$` as `$$`."""
    def value(m):
        if m.group(2):
            raise ValueError(f"{lang} {key}: Chrome has no `|{m.group(2)}`; word the line around the name")
        return "$" + m.group(1).upper() + "$"
    out = text.replace("$", "$$")
    out = generate.PLACEHOLDER.sub(value, out)
    if re.search(r"[{}]", out):
        raise ValueError(f"{lang} {key} has a stray brace")
    return out


def entry(text, order, key, lang, note):
    out = {"message": message(text, order, key, lang)}
    if note:
        out["description"] = note
    used = [n for n in order if "$" + n.upper() + "$" in out["message"]]
    if used:
        out["placeholders"] = {n: {"content": f"${order.index(n) + 1}"} for n in used}
    return out


def catalog(lang, lines, source, notes):
    """One language's messages.json."""
    out = {}
    for name, key in sorted(names(source).items()):
        order = generate.placeholders(source[key])
        line = lines[lang].get(key, source[key])
        note = notes.get(name) if lang == "en" else None
        if isinstance(source[key], dict):
            for form in generate.PLURAL_FORMS:
                text = line.get(form, line["other"])
                out[f"{name}_{form}"] = entry(text, order, key, lang, note)
        else:
            out[name] = entry(line, order, key, lang, note)
    # The language the lines are in, as its tag. Chrome serves English for a language the extension doesn't ship, so the panel
    # and the bar take their language and direction from the catalog served, not from Chrome's interface language.
    out[CATALOG_LANG] = {"message": lang}
    if lang == "en":
        out[CATALOG_LANG]["description"] = "The language of these lines, as a language tag. Generated from the folder; not translated."
    rows = [f"  {json.dumps(name, ensure_ascii=False)}: {inline(out[name])}" for name in sorted(out)]
    return "{\n" + ",\n".join(rows) + "\n}\n"


def inline(value):
    """A line's entry on one line, as the catalogs have always been kept: `{ "message": "…", "placeholders": { … } }`."""
    if isinstance(value, dict):
        return "{ " + ", ".join(f"{json.dumps(k, ensure_ascii=False)}: {inline(v)}" for k, v in value.items()) + " }"
    return json.dumps(value, ensure_ascii=False)


def reader(source, lines, languages, held):
    """chrome/src/wordkeys.js: the served words reader's map, for the shipped languages."""
    keys = names(source)
    counts = {}
    for lang in languages["shipped"]:
        mine = {name: [f for f in generate.PLURAL_FORMS if f in lines[lang].get(key, source[key])]
                for name, key in sorted(keys.items()) if isinstance(source[key], dict)}
        if mine:
            counts[lang] = mine
    rules = {part: sorted(held.get(part, [])) for part in ("files", "prefixes", "keys")}

    def js(value):
        return json.dumps(value, ensure_ascii=False, sort_keys=True, indent=2)

    rows = [
        "// Generated by app/strings/chrome.py: nobody edits it by hand (`python3 app/strings/generate.py --check` fails on a",
        "// difference). The served words reader's map (served.js): tafs cloud serves lines by their shared key",
        "// (GET /v1/app/words), and the extension names each line its own way (its catalogs, _locales/<folder>/messages.json).",
        "",
        "/** Each of the extension's lines by its name there, with its shared key (a count by its name before `_zero` … `_other`). */",
        "export const KEYS = Object.freeze(" + js(keys) + ");",
        "",
        "/** Each count's own forms in each shipped language: its catalog writes all six, a form the language lacks as \"other\". */",
        "export const COUNT_FORMS = Object.freeze(" + js(counts) + ");",
        "",
        "/** Each shipped language's catalog folder, as Chrome names its locales (_locales/<folder>/messages.json). */",
        "export const FOLDERS = Object.freeze(" + js({lang: folder(lang) for lang in languages["shipped"]}) + ");",
        "",
        "/** The lines no pack may change (held.json): every key of these features, under these prefixes, and these keys. */",
        "export const HELD = Object.freeze(" + js(rules) + ");",
    ]
    return "\n".join(rows) + "\n"


def generated(source, lines, languages):
    """generate.py's hook: the extension's catalog for each shipped language, and the served words reader's map, by
    absolute path."""
    if not names(source):
        return {}
    notes = {}
    if os.path.exists(NOTES):
        with open(NOTES, encoding="utf-8") as f:
            notes = json.load(f)
    with open(HELD, encoding="utf-8") as f:
        held = json.load(f)
    out = {os.path.join(LOCALES, folder(lang), "messages.json"): catalog(lang, lines, source, notes)
           for lang in languages["shipped"]}
    out[READER] = reader(source, lines, languages, held)
    return out
