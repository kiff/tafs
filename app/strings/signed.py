"""The words a person signs under, read from both apps' code, and whether each is held.

A signing reason is the title of the fingerprint, Face ID or passcode prompt: the line a person
acts on with a signature. `held.json` keeps such lines with the build, so a served words pack never
rewords one. This reads every `Words.…` line the iPhone and iPad app and the Android app pass as a
reason, maps each to its key through the generated `Words` files, and lists any that isn't held.

What counts as passed as a reason:
- on a line that signs (`signApproval`, `signCritical`, `signer.sign`, `confirmGrant`, `changePeople`);
- after a `reason:` label (Swift), or as a `PromptReason.pick` choice;
- assigned to a `reason`, `prompt` or `what` that a signing call then takes;
- through a hand-written helper (`ConnectionWords.clearTitle(…)`), followed to the `Words` lines it returns;
- in a call to an Android function, or a wired action, that takes a `reason` or `prompt` parameter.

    python3 app/strings/signed.py      lists each reason's key and whether it's held
"""
import glob
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)
import served  # noqa: E402

IOS = os.path.join(REPO, "ios", "Tafs")
ANDROID = os.path.join(REPO, "android", "app", "src", "main", "kotlin")
IOS_WORDS = os.path.join(IOS, "Design", "Words.swift")
ANDROID_WORDS = os.path.join(ANDROID, "bot", "tafs", "app", "model", "Words.kt")

REF = re.compile(r"\bWords((?:\.[A-Za-z_]\w*)+)")
SIGNS = re.compile(r"\b(signApproval|signCritical|signer\.sign|confirmGrant|changePeople)\s*\(")
LABELLED = re.compile(r"\breason:\s*(?:PromptReason\.pick\()?\s*((?:[A-Z]\w+)?Words(?:\.[A-Za-z_]\w*)+)")
# A hand-written helper that returns a `Words` line (`ConnectionWords.clearTitle(…)`): followed to the lines it returns.
HELPER_REF = re.compile(r"\b([A-Z]\w+Words)\.([A-Za-z_]\w*)")
HELPER_OBJECT = re.compile(r"\s*(?:(?:private|internal|public|fileprivate)\s+)*(?:object|enum|struct)\s+([A-Z]\w+Words)\b")
MEMBER = re.compile(r"\s*(?:@\w+\s+)*(?:(?:private|internal|public|fileprivate|static|override|inline)\s+)*(?:fun|func|val|var|let)\s+`?(\w+)`?")
PICK = re.compile(r"PromptReason\.pick\(")
ASSIGNED = re.compile(r"\b(?:let|var|val)\s+(?:reason|prompt|what)\b[^=]*=\s*(?:PromptReason\.pick\()?")
# Read as a reason by the rules above, but never a prompt's title: each with why.
NOT_REASONS = {
    "coach.card_of": "CoachWords.answeredApproval's `what`: the chat's line for an answered approval, after the signature",
}

# An Android function whose parameter is a reason or a prompt: its callers pass the words a person signs under.
TAKES_REASON = re.compile(r"\bfun\s+(?:[\w.]+\.)?(\w+)\s*\([^)]*\b(?:reason|prompt)\s*:\s*String")
# An action wired to a function by reference (`reopen = model::reopenApiDoor`): a taker when the function is one.
WIRED_REF = re.compile(r"\b(\w+)\s*=\s*[\w.]*::(\w+)")
# An action a view calls, wired as a lambda that names its parameter a reason or a prompt (`newKey = { …, reason -> … }`).
WIRED_REASON = re.compile(r"\b(\w+)\s*=\s*\{\s*[\w\s,]*\b(?:reason|prompt)\b[\w\s,]*->")


def english_keys(folder=HERE):
    keys = set()
    for path in glob.glob(os.path.join(folder, "en", "*.json")):
        with open(path, encoding="utf-8") as f:
            keys.update(json.load(f))
    return keys


def _nested(path, opener, key_of):
    """`Words.A.b` → key, from a generated Words file whose members nest by indentation."""
    names, stack = {}, []
    with open(path, encoding="utf-8") as f:
        for line in f:
            indent = len(line) - len(line.lstrip(" "))
            while stack and stack[-1][0] >= indent:
                stack.pop()
            opened = opener.match(line)
            if opened:
                stack.append((indent, opened.group(1)))
                continue
            member = re.match(r"\s*(?:static\s+)?(?:val|var|fun|func)\s+`?(\w+)`?", line)
            key = key_of(line)
            if member and key:
                names[".".join([s for _, s in stack][1:] + [member.group(1)])] = key
    return names


def ios_names(path=IOS_WORDS):
    return _nested(path, re.compile(r"\s*enum\s+(\w+)\s*\{"),
                   lambda line: (re.search(r'Words\.(?:line|count)\("([^"]+)"', line) or [None, None])[1])


def android_names(path=ANDROID_WORDS, keys=None):
    by_resource = {k.replace(".", "_"): k for k in (keys if keys is not None else english_keys())}
    def key_of(line):
        found = re.search(r"R\.(?:string|plurals)\.(\w+)", line)
        return by_resource.get(found.group(1)) if found else None
    return _nested(path, re.compile(r"\s*object\s+(\w+)\s*\{"), key_of)


def _sources(root, ext, generated):
    for path in sorted(glob.glob(os.path.join(root, "**", "*" + ext), recursive=True)):
        if os.path.abspath(path) != os.path.abspath(generated):
            yield path


def helpers(root, ext, generated):
    """Each hand-written helper member (`ConnectionWords.clearTitle`) → the `Words` names and helpers its body reads."""
    found = {}
    for path in _sources(root, ext, generated):
        with open(path, encoding="utf-8") as f:
            lines = f.read().split("\n")
        objects, member = [], None
        for line in lines:
            if not line.strip():
                continue
            indent = len(line) - len(line.lstrip(" "))
            while objects and objects[-1][0] >= indent and not line.strip().startswith(("}", ")")):
                objects.pop()
            inside = member and (indent > member[0] or indent == member[0] and line.strip().startswith(("}", ")")))
            # An expression body (`= …`) ends at the next declaration; a block body at its closing brace.
            if inside and not (member[2] <= 0 and MEMBER.match(line)):
                found[member[1]].append(line)
                member = (member[0], member[1], member[2] + line.count("{") - line.count("}"))
                continue
            member = None
            opened = HELPER_OBJECT.match(line)
            if opened:
                objects.append((indent, opened.group(1)))
                continue
            declared = MEMBER.match(line)
            if objects and declared and indent > objects[-1][0]:
                name = f"{objects[-1][1]}.{declared.group(1)}"
                found.setdefault(name, []).append(line[declared.end():])
                # A body goes on past this line only when the line leaves something open.
                tail = line.split("//")[0].rstrip()
                still_open = line.count("{") > line.count("}") or line.count("(") > line.count(")") or tail.endswith(("=", "->", ",", "?", ":"))
                member = (indent, name, line.count("{") - line.count("}")) if still_open else None
    return {name: "\n".join(body) for name, body in found.items()}


def _expand(text, helper_bodies, seen=None):
    """The generated `Words` names in a piece of code, through any helper it calls."""
    seen = set() if seen is None else seen
    names = [m.group(1)[1:] for m in REF.finditer(text)]
    for m in HELPER_REF.finditer(text):
        helper = f"{m.group(1)}.{m.group(2)}"
        if helper in helper_bodies and helper not in seen:
            seen.add(helper)
            names += _expand(helper_bodies[helper], helper_bodies, seen)
    return names


_HELPERS = {}


def _refs(text):
    return _expand(text, _HELPERS)


def _call_refs(line, pattern):
    """The `Words` names inside each call's parentheses on a line: to the matching `)`, else the line's end."""
    names = []
    for call in pattern.finditer(line):
        depth, end = 0, len(line)
        for i in range(call.end() - 1, len(line)):
            depth += {"(": 1, ")": -1}.get(line[i], 0)
            if depth == 0:
                end = i
                break
        names += _refs(line[call.end():end])
    return names


def reasons(ios_root=IOS, android_root=ANDROID, ios_words=IOS_WORDS, android_words=ANDROID_WORDS):
    """Every `Words` name passed as a signing reason: {(app, name): [file:line, …]}."""
    found = {}
    ios_helpers = helpers(ios_root, ".swift", ios_words)
    android_helpers = helpers(android_root, ".kt", android_words)

    def add(app, names, where):
        for name in names:
            found.setdefault((app, name), []).append(where)

    _HELPERS.clear()
    _HELPERS.update(ios_helpers)
    for path in _sources(ios_root, ".swift", ios_words):
        with open(path, encoding="utf-8") as f:
            for n, line in enumerate(f, 1):
                where = f"{os.path.relpath(path, REPO)}:{n}"
                add("ios", _call_refs(line, SIGNS) + _call_refs(line, PICK), where)
                if ASSIGNED.search(line):
                    add("ios", _refs(line[ASSIGNED.search(line).end():]), where)
                add("ios", [n for m in LABELLED.finditer(line) for n in _refs(m.group(1))], where)

    _HELPERS.clear()
    _HELPERS.update(android_helpers)
    android_files = list(_sources(android_root, ".kt", android_words))
    takers = set()
    for path in android_files:
        with open(path, encoding="utf-8") as f:
            text = f.read()
            takers.update(TAKES_REASON.findall(text))
            takers.update(WIRED_REASON.findall(text))
    for path in android_files:
        with open(path, encoding="utf-8") as f:
            takers.update(name for name, target in WIRED_REF.findall(f.read()) if target in takers)
    calls = re.compile(r"(?:\.|\b)(" + "|".join(sorted(map(re.escape, takers))) + r")\s*\(") if takers else None
    for path in android_files:
        with open(path, encoding="utf-8") as f:
            for n, line in enumerate(f, 1):
                where = f"{os.path.relpath(path, REPO)}:{n}"
                if re.match(r"\s*(?:private\s+|internal\s+)?(?:suspend\s+)?fun\b", line):
                    continue
                add("android", _call_refs(line, SIGNS) + (_call_refs(line, calls) if calls else []), where)
                if ASSIGNED.search(line):
                    add("android", _refs(line[ASSIGNED.search(line).end():]), where)
    return found


def unheld(folder=HERE, found=None, rules=None):
    """The reasons whose key isn't held, and the names that map to no key: ([(key, wheres)], [(app, name, wheres)])."""
    keys = english_keys(folder)
    rules = served.load_held(folder) if rules is None else rules
    maps = {"ios": ios_names(), "android": android_names(keys=keys)}
    open_keys, unknown = {}, []
    for (app, name), wheres in sorted((reasons() if found is None else found).items()):
        key = maps[app].get(name)
        if key is None:
            # A group (`Words.Taf`), an argument helper, or a hand-written helper that isn't a line.
            if any(n.startswith(name + ".") for n in maps[app]) or name[:1].islower():
                continue
            unknown.append((app, name, wheres))
        elif not served.held(key, rules) and key not in NOT_REASONS:
            open_keys.setdefault(key, []).extend(wheres)
    return sorted(open_keys.items()), unknown


def main():
    open_keys, unknown = unheld()
    for key, wheres in open_keys:
        print(f"{key}: not held ({', '.join(wheres[:3])})")
    for app, name, wheres in unknown:
        print(f"Words.{name} ({app}): no key ({', '.join(wheres[:3])})")
    return 1 if open_keys or unknown else 0


if __name__ == "__main__":
    sys.exit(main())
