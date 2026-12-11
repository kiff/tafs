"""Whether an app may show a served words line in place of its own (vectors/served-words.json).

The reference every app's words reader is checked against: tafs cloud serves the lines of `app/strings` for one language
(`GET /v1/app/words`), and an app takes a served line for a key only when all of these hold, else it keeps its own line
for that key alone:

- the key is in the app's build, and isn't held (`held.json`);
- the served line has the shape of the build's: a plain line for a plain line, and a count with exactly the build's
  plural forms;
- each form has the build's placeholders, token for token, modifier included (`{name}` and `{name|possessive}` differ),
  in any order;
- it has something to show: not empty, nor only white space and format characters;
- it has no control, format, direction or line-separator character the build's form doesn't have;
- it has no link or markup the build's form doesn't have: a markdown link, a tag, an entity;
- it has no web address, domain, e-mail address or phone number the build's form doesn't have.
"""
import json
import os
import re
import unicodedata

HERE = os.path.dirname(os.path.abspath(__file__))

PLACEHOLDER = re.compile(r"\{[^{}]*\}")
MARKUP = re.compile(r"\[[^\]]*\]\([^)]*\)|<\s*/?\s*[A-Za-z!][^>]*>?|&(?:[A-Za-z][A-Za-z0-9]*|#[0-9]+|#[xX][0-9A-Fa-f]+);")
EMAIL = re.compile(r"[^\s@<>()\[\]]+@[^\s@<>()\[\]]+\.[^\s@<>()\[\]]+")
URL = re.compile(r"(?:[A-Za-z][A-Za-z0-9+.-]*://|www\.)[^\s<>()\[\]]+", re.IGNORECASE)
DOMAIN = re.compile(r"(?<![\w@.-])(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,24}(?![\w@-])")
PHONE = re.compile(r"\+?\d(?:[\s().-]*\d){6,}")


def held(key, rules):
    """Whether a key is held: in a held file, under a held prefix, or held by name (`held.json`)."""
    return (key.split(".", 1)[0] in rules.get("files", []) or key.startswith(tuple(rules.get("prefixes", [])))
            or key in rules.get("keys", []))


def load_held(folder=HERE):
    with open(os.path.join(folder, "held.json"), encoding="utf-8") as f:
        return json.load(f)


def _hidden(text):
    """The characters a line holds that don't show as text: controls, format and direction characters, and the line
    and paragraph separators."""
    return {c for c in text if unicodedata.category(c) in ("Cc", "Cf", "Zl", "Zp")}


def _links(text):
    """What in a line could take a person somewhere: its markup, web addresses, e-mail addresses, domains and phone
    numbers, each as written (a phone's digits only)."""
    found = set(MARKUP.findall(text)) | set(URL.findall(text)) | set(EMAIL.findall(text))
    bare = EMAIL.sub(" ", URL.sub(" ", text))
    found |= {d.lower() for d in DOMAIN.findall(bare)}
    found |= {"tel:" + re.sub(r"\D", "", p) for p in PHONE.findall(bare)}
    return found


def _shows(text):
    return any(not c.isspace() and unicodedata.category(c) not in ("Cc", "Cf", "Zl", "Zp") for c in text)


def form_usable(built, served):
    """Whether one served form may stand for the build's same form."""
    if not isinstance(served, str) or not _shows(served):
        return False
    if sorted(PLACEHOLDER.findall(served)) != sorted(PLACEHOLDER.findall(built)):
        return False
    if not _hidden(served) <= _hidden(built):
        return False
    return _links(served) <= _links(built)


def usable(built, served, is_held=False):
    """Whether an app shows `served` for a key whose own line is `built` (None: the key isn't in its build)."""
    if built is None or is_held:
        return False
    if isinstance(built, dict):
        return (isinstance(served, dict) and set(served) == set(built)
                and all(form_usable(built[f], served[f]) for f in built))
    return isinstance(served, str) and form_usable(built, served)
