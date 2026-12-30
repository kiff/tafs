#!/usr/bin/env python3
"""Which fields of each contract every app that runs it reads: the readers table in docs/contract-readers.md.

docs/vector-coverage.md says which app's tests name a contract. This says, for each contract two or more apps run, which of
its fields one app's code names and another's doesn't. Such a field is a gap: one app draws or checks something the other
never reads. A gap that's by design is in NOT_READ, with why, in the words of that app's maintainers. A gap named when the
check began, and not closed yet, is in KNOWN (contract_readers_known.json). Anything else is new, and `--check` fails on it.

A field is named when the app's sources (not its tests or fixtures) hold it as a whole word, as written
(`relevant_now`), in camel case (`relevantNow`) or in Pascal case (`RelevantNow`). A key of a map isn't a field: the keys of a
map whose every key the same contract also holds as a string value (an action's name, `"used": {"stripe_refund": …}` beside
`"action": "stripe_refund"`), and any key under a map MAPS names, are never counted. A key that is also a value somewhere, among
ordinary sibling fields (`"given": false` beside `"given"` as a word), is a field. A test that names a field reads it for
no one: a field one app names only in its tests is a gap there, and makes no gap in another app.

Usage:
  python3 scripts/contract_readers.py                      # every repo at its origin/main, beside this one
  python3 scripts/contract_readers.py --repo tafs-linux=../tafs-linux@2b93710 ...
  python3 scripts/contract_readers.py > docs/contract-readers.md
  python3 scripts/contract_readers.py --check              # fails on a gap in neither NOT_READ nor KNOWN

A repository that isn't there is named as not read, and its app takes no part.
"""
import argparse
import json
import pathlib
import re
import subprocess
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import vector_coverage as vc  # noqa: E402

# Each app: its repository, and where its code is. The rows of vector_coverage.CLIENTS that are apps. Tests under these are left out (TEST).
APPS = {
    "iPhone, iPad, Mac 13+": ("tafs", ["ios"]),
    "macOS 12": ("tafs-macos", ["Sources"]),
    "Windows": ("tafs-windows", ["src"]),
    "Linux": ("tafs-linux", ["crates"]),
    "Android": ("tafs", ["android"]),
    "Chrome": ("tafs", ["chrome/src", "chrome/sidepanel"]),
}
CODE = (".swift", ".kt", ".ts", ".js", ".mjs", ".cs", ".rs", ".py")
SKIP = ("/node_modules/", "/build/", "/target/", "/bin/", "/obj/", "/.build/", "/shared/", "/.shared/") + vc.NOT_TESTS
# A test file: under a tests folder (`tests`, `Tests`, `test`, `androidTest`, `e2e`, or one named `…Tests`, such as `TafsTests`
# and `Tafs.Core.Tests`), or named as one (`…Test.kt`, `…Tests.swift`, `….test.js`, `…_test.rs`, `tests.rs`).
TEST_DIR = re.compile(r"^(tests?|Tests|androidTest|e2e|.*Tests)$")
TEST_FILE = re.compile(r"(Tests?\.(swift|kt|cs)|\.test\.(js|mjs|ts)|_test\.(rs|py)|^tests\.rs|^test_.*\.py)$")


def is_test(path: str) -> bool:
    """Whether a file is a test, by its folders or its name."""
    *dirs, name = path.split("/")
    return any(TEST_DIR.match(d) for d in dirs) or bool(TEST_FILE.search(name))

# Keys that are a contract's notes, not its answer.
NOTES = {"about", "_why", "source", "why_this_file"}
# A field's name: lower case, words joined by `_`, three characters or more. Anything else (a language, an id) is data.
FIELD = re.compile(r"[a-z][a-z0-9_]{2,}")
# Keys whose value is a map, keyed by data: none of its keys is a field.
MAPS = {"used", "words", "by_language", "per_action", "languages", "arguments"}

# By design, an app never reads this field of this contract: (contract, field, app) -> why.
IPHONE = "iPhone, iPad, Mac 13+"
NOT_READ: dict[tuple[str, str, str], str] = {
    **{("kiff-usage-plans.json", f, IPHONE): "Google Play's billing, never sold through Apple"
       for f in ("google_product", "google_replacement", "google_solo_product")},
    **{("taf-item.json", f, IPHONE): "a tool's input schema: the model calls the tool, the app never does"
       for f in ("create_item", "list_items", "update_item")},
    ("purchase.json", "enums", IPHONE): "the contract's own schema key, not part of the answer",
    ("purchase.json", "examples", IPHONE): "the contract's own schema key, not part of the answer",
    ("purchase.json", "seller", IPHONE): "the payment token's scope, made after the decision and never sent to a phone",
    ("purchase.json", "name_key", IPHONE): "tafs cloud's merchant matching: the phone draws the case's words, never this key",
    ("welcome.json", "first_card", "Chrome"): "approvals stay on the phone, and pairing is the first run: no first Card's page here",
}

# Gaps named when this check began and not closed yet (contract_readers_known.json): each is its app's maintainers' to read,
# or to move to NOT_READ with why. Closing one removes its row; the check fails on a row that's no longer a gap.
KNOWN_FILE = pathlib.Path(__file__).resolve().parent / "contract_readers_known.json"
KNOWN: dict[tuple[str, str, str], str] = {
    (r["contract"], r["field"], r["app"]): "named when the check began"
    for r in (json.loads(KNOWN_FILE.read_text()) if KNOWN_FILE.exists() else [])
}


def fields(contract: object) -> set[str]:
    """The field names a contract's JSON holds, at any depth: keys, minus notes, map keys, and keys that are data."""
    values: set[str] = set()

    def strings(o: object) -> None:
        if isinstance(o, dict):
            for v in o.values():
                strings(v)
        elif isinstance(o, list):
            for v in o:
                strings(v)
        elif isinstance(o, str):
            values.add(o)

    strings(contract)
    out: set[str] = set()

    def walk(o: object, in_map: bool) -> None:
        if isinstance(o, dict):
            keys = [k for k in o if k not in NOTES]
            # A map keyed by data: under a key MAPS names, or every key of it is a value elsewhere in the contract (an
            # action's name, beside "action": "stripe_refund"). One key that's also a value, among ordinary fields, is a field.
            data = in_map or (bool(keys) and all(k in values for k in keys))
            for k in keys:
                if not data and FIELD.fullmatch(k):
                    out.add(k)
                walk(o[k], k in MAPS)
        elif isinstance(o, list):
            for v in o:
                walk(v, False)

    walk(contract, False)
    return out


def forms(field: str) -> set[str]:
    """How code writes a field: as is, in camel case, in Pascal case."""
    parts = field.split("_")
    camel = parts[0] + "".join(p[:1].upper() + p[1:] for p in parts[1:])
    return {field, camel, camel[:1].upper() + camel[1:]}


def words(texts: list[str]) -> set[str]:
    """Every identifier-like word in an app's code."""
    out: set[str] = set()
    for t in texts:
        out.update(re.findall(r"[A-Za-z_][A-Za-z0-9_]*", t))
    return out


def gaps(contracts: dict[str, set[str]], readers: dict[str, list[str]], named: dict[str, set[str]]) -> list[tuple[str, str, str, list[str]]]:
    """Each (contract, field, app, apps that name it): a field some app that runs the contract names and this one doesn't."""
    out = []
    for name, fs in sorted(contracts.items()):
        apps = readers.get(name, [])
        if len(apps) < 2:
            continue
        for f in sorted(fs):
            have = [a for a in apps if forms(f) & named[a]]
            if not have:
                continue
            out.extend((name, f, a, have) for a in apps if a not in have)
    return out


def code_texts(repo: pathlib.Path, commit: str, paths: list[str]) -> list[str]:
    """The app's code files at commit, under paths, read in one pass."""
    ls = subprocess.run(["git", "-C", str(repo), "ls-tree", "-r", "--name-only", commit, "--", *paths],
                        capture_output=True, text=True, check=True).stdout.splitlines()
    files = [p for p in ls if p.endswith(CODE) and not any(s in "/" + p for s in SKIP) and not is_test(p)]
    if not files:
        return []
    batch = subprocess.run(["git", "-C", str(repo), "cat-file", "--batch"], input="".join(f"{commit}:{p}\n" for p in files).encode(),
                           capture_output=True, check=True).stdout
    out, at = [], 0
    for p in files:
        header_end = batch.index(b"\n", at)
        size = int(batch[at:header_end].split()[2])
        text = batch[header_end + 1:header_end + 1 + size].decode(errors="replace")
        at = header_end + 1 + size + 1
        out.append(without_tests(p, text))
    return out


def without_tests(path: str, text: str) -> str:
    """A Rust file's code before its test module (`#[cfg(test)]`, which Rust keeps at the end of a file)."""
    if path.endswith(".rs"):
        cut = re.search(r"^\s*#\[cfg\(test\)\]", text, re.M)
        if cut:
            return text[:cut.start()]
    return text


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--repo", action="append", default=[], help="NAME=DIR[@COMMIT], e.g. tafs-linux=../tafs-linux@2b93710")
    ap.add_argument("--check", action="store_true", help="fail on a gap in neither NOT_READ nor KNOWN")
    ap.add_argument("--known", action="store_true", help="print every gap found as contract_readers_known.json's rows")
    args = ap.parse_args()
    specs = dict(r.split("=", 1) for r in args.repo)
    repos = {name: vc.resolve(specs.get(name, ""), vc.ROOT if name == "tafs" else vc.ROOT.parent / name)
             for name in sorted({r for r, _ in APPS.values()})}
    tafs = repos["tafs"]
    if tafs is None:
        sys.exit("kiff/tafs isn't there: its contracts/ are the rows")
    apps = {a: v for a, v in APPS.items() if repos[v[0]]}
    tests = {c[0]: c[2] for c in vc.CLIENTS}

    listed = subprocess.run(["git", "-C", str(tafs[0]), "ls-tree", "--name-only", f"{tafs[1]}:contracts"],
                            capture_output=True, text=True, check=True).stdout.splitlines()
    contracts: dict[str, set[str]] = {}
    for f in sorted(n for n in listed if n.endswith(".json")):
        text = subprocess.run(["git", "-C", str(tafs[0]), "show", f"{tafs[1]}:contracts/{f}"], capture_output=True, text=True, check=True).stdout
        try:
            contracts[f] = fields(json.loads(text))
        except json.JSONDecodeError:
            continue
    readers = {f: [a for a, (r, _) in apps.items() if vc.tests_naming(*repos[r], tests[a], f, "contracts")] for f in contracts}
    named = {a: words(code_texts(*repos[r], paths)) for a, (r, paths) in apps.items()}
    found = gaps(contracts, readers, named)

    if args.known:
        rows = [{"contract": c, "field": f, "app": a} for c, f, a, _ in found if (c, f, a) not in NOT_READ]
        print(json.dumps(rows, indent=1))
        return 0
    new = [g for g in found if (g[0], g[1], g[2]) not in NOT_READ and (g[0], g[1], g[2]) not in KNOWN]
    if args.check:
        for c, f, a, have in new:
            print(f"contracts/{c} `{f}`: {', '.join(have)} name it; {a} doesn't. Read it there, or add a NOT_READ row with why.")
        # A row can only be judged stale with every app read: another app may be the one that names its field.
        every = len(apps) == len(APPS)
        stale = [k for k in {**NOT_READ, **KNOWN} if every and k not in {(g[0], g[1], g[2]) for g in found}]
        for c, f, a in stale:
            print(f"contracts/{c} `{f}` for {a} is listed, but {a} names it now (or no other app does): remove its row.")
        return 1 if new or stale else 0

    print("# Contract fields: which app that runs a contract reads each\n")
    print("Made by `scripts/contract_readers.py`; don't edit by hand. A row is a field of a contract that two or more apps run "
          "(docs/vector-coverage.md), which one of them names in its code and another doesn't. **not read** rows are by design "
          "(`NOT_READ` says why); **known** rows were named when the check began and are each app's maintainers' to read, or to mark not read "
          "(`contract_readers_known.json`); anything else is **new**.\n")
    print("**Read at:** " + ", ".join(f"kiff/{n} `{r[1]}`" if r else f"kiff/{n} not read" for n, r in repos.items()) + ".\n")
    print("| Contract | Field | Not named by | Named by | State |")
    print("| :- | :- | :- | :- | :- |")
    for c, f, a, have in found:
        k = (c, f, a)
        state = f"not read: {NOT_READ[k]}" if k in NOT_READ else f"known: {KNOWN[k]}" if k in KNOWN else "**new**"
        print(f"| `{c}` | `{f}` | {a} | {', '.join(have)} | {state} |")
    print()
    print("| App | New | Known | Not read |")
    print("| :- | -: | -: | -: |")
    for a in apps:
        mine = [(g[0], g[1], g[2]) for g in found if g[2] == a]
        print(f"| {a} | {sum(k not in NOT_READ and k not in KNOWN for k in mine)} | {sum(k in KNOWN for k in mine)} | "
              f"{sum(k in NOT_READ for k in mine)} |")
    return 0


if __name__ == "__main__":
    sys.exit(main())
