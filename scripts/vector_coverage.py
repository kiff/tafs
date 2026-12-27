#!/usr/bin/env python3
"""Which client runs each shared vector and contract: the coverage table in docs/vector-coverage.md.

For each file in vectors/, contracts/ and contracts/flows/, and each client, it lists the test files that name it, read with `git grep` at
one commit per repository, so the table says what was read and where. A client whose tests name none shows "—"; where
that's by design, NOT_FOR says why and the cell shows "not for it". Anything else at "—" is a gap for that client's lane.

Usage:
  python3 scripts/vector_coverage.py                       # every repo at its origin/main, beside this one
  python3 scripts/vector_coverage.py --repo tafs-linux=../tafs-linux@2b93710 ...
  python3 scripts/vector_coverage.py > docs/vector-coverage.md

A repository that isn't there is named as not read, never counted as a gap.
"""
import argparse
import json
import pathlib
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent

# Each client: the repository it lives in, and where its tests are. iPhone, iPad and the Mac 13+ build share one app and
# one test target (docs/mac-app.md), so they are one column.
CLIENTS = [
    ("iPhone, iPad, Mac 13+", "tafs", ["ios/TafsTests", "ios/TafsUITests"]),
    ("macOS 12", "tafs-macos", ["Tests"]),
    ("Windows", "tafs-windows", ["tests"]),
    ("Linux", "tafs-linux", ["crates", "tests"]),
    ("Android", "tafs", ["android/app/src/test", "android/app/src/androidTest", "android/wear/src/test"]),
    ("Chrome", "tafs", ["chrome/test"]),
    ("tafs cloud", "tafs", ["runtime/test"]),
    ("planque", "planque", ["internal", "cmd"]),
    ("KIFF", "cloud", ["api", "web", "gateway", "contract"]),
]

# Files a client's tests name that aren't tests: none are counted.
NOT_TESTS = ("/testdata/", "/fixtures/")

# By design, a client never runs this file: (file, client) -> why, in the words of that client's maintainers.
_PAGE = "the page is read by the Chrome extension and planque's hosted browser, never by the app"
_RELAY = "the step transport between the extension and planque, which the app never sees"
_PHONE = "signed with the phone's approval key; this app signs none"
NOT_FOR: dict[tuple[str, str], str] = {
    **{(f, c): _PAGE for f in ("browser-acts.json", "browser-offer.json", "browser-read.json", "browser-search.json", "browser-sends.json", "consent-wall.json", "url-mask.json")
       for c in ("iPhone, iPad, Mac 13+", "macOS 12", "Windows", "Linux")},
    **{("chrome-relay.json", c): _RELAY for c in ("iPhone, iPad, Mac 13+", "macOS 12", "Windows", "Linux")},
    ("chrome-release.json", "iPhone, iPad, Mac 13+"): "the sealed sign-in release card is held off (no password goes through the extension), so the phone signs none",
    **{(f, c): _PHONE for f in ("chrome-grant.json", "chrome-pairing.json", "chrome-qr-pairing.json", "chrome-sensitive.json",
                                "chrome-release.json") for c in ("macOS 12", "Windows", "Linux")},
    **{("door-send-connect.json", c): "`send_connect` is " + _PHONE for c in ("macOS 12", "Windows", "Linux")},
    **{("passkey-registration.json", c): "this computer's key is registered through pairing's `credential_proof`, a different contract"
       for c in ("macOS 12", "Windows", "Linux")},
    ("door-draft-keys.json", "Linux"): "Linux drafts no API door: a door is only turned on or off, and nothing drafted is signed",
    **{(f, "tafs cloud"): "tafs cloud reads no page; the extension and planque's browser do, and tafs cloud only passes on "
       "planque's answer" for f in ("browser-acts.json", "browser-offer.json", "browser-read.json", "browser-search.json", "browser-sends.json", "consent-wall.json", "url-mask.json")},
    **{(f, "tafs cloud"): "signed and checked between the phone, the extension and planque; tafs cloud neither signs nor "
       "checks these bytes" for f in ("chrome-grant.json", "chrome-pairing.json", "chrome-qr-pairing.json", "chrome-relay.json",
                                      "chrome-release.json")},
    ("passkey-registration.json", "tafs cloud"): "between an app and KIFF; tafs cloud takes no part in registering a passkey",
    **{("asks-act.json", c): "a computer only sends an ask; the phone that approves draws and signs it, by this file"
       for c in ("macOS 12", "Windows", "Linux", "Chrome")},
    **{("asks-act.json", c): "which ask a phone draws: KIFF checks an ask against its own route list, and planque and tafs cloud "
       "take no part in drawing one" for c in ("planque", "tafs cloud", "KIFF")},
    **{("asks-ask.json", c): "a phone never asks: it draws and signs a computer's ask by asks-act.json" for c in ("Android",)},
    ("commerce-v1.json", "Android"): "Android draws no commerce screen: the screens drawn on the example data were never wired to a "
       "served answer and were deleted as unused",
    ("asks-ask.json", "Chrome"): "the extension is never a `phone` session: KIFF pairs no extension as one, so it sends no ask",
    **{("asks-ask.json", c): "what a computer sends: KIFF checks an ask against its own route list, and planque and tafs cloud "
       "take no part in sending one" for c in ("planque", "tafs cloud", "KIFF")},
    **{("coach-replay-refused.json", c): "what a Coach replay may never hold, read by tafs cloud's replay test and the agents "
       "service's replay check (the file's `about`); no app, planque or KIFF writes or checks a replay"
       for c in ("iPhone, iPad, Mac 13+", "macOS 12", "Windows", "Linux", "Android", "Chrome", "planque", "KIFF")},
}

# A flow file (contracts/flows/) says what every app does, with tafs cloud's part in it (each file's `about`): planque and
# KIFF play no part in one, and their side of each is in their own contracts.
FLOWS = "contracts/flows"
FLOW_NOT_FOR = {
    "planque": "a flow file says what every app does; planque plays no part in one, and its side is in its own contracts",
    "KIFF": "a flow file says what every app does; KIFF's answers in it are its own contracts, which it runs",
}

# A flow that a client has no step of: (flow file, client) -> why, as NOT_FOR is for vectors/ and contracts/.
FLOW_FILE_NOT_FOR: dict[tuple[str, str], str] = {
    ("approval.json", "Chrome"): "the extension approves nothing: approvals stay on the phone, and it signs no card",
    ("welcome.json", "Chrome"): "the extension shows no first-run welcome and never asks tafs cloud for one; its pairing is its first run",
}

# Where a repository pins the kiff/tafs commit it reads vectors/ and contracts/ at: a JSON file's "commit", or a file
# holding the commit alone. A file that isn't in kiff/tafs at that pin shows "not at its pin": the pin moves first.
PINS = {
    "tafs-macos": "shared.pin",
    "tafs-windows": "shared-pin.json",
    "tafs-linux": "shared-pin.json",
}

# A test that lists the files its client doesn't read yet names them without reading them: client -> (that test file, the
# line its list starts on). A file named only there shows "not yet" and is a gap.
NOT_YET_LISTS = {
    "macOS 12": ("Tests/contracts/ContractTests.swift", "let notYet = ["),
}


def is_test(path: str) -> bool:
    """Whether a path is a test file in its language's own naming."""
    name = path.rsplit("/", 1)[-1]
    if any(part in path for part in NOT_TESTS):
        return False
    return (
        name.endswith(("_test.go", ".test.ts", ".test.js", "Tests.swift", "Test.swift", "Test.kt", "Tests.kt", "Tests.cs"))
        or name.startswith("test_")
        or path.endswith(".rs")  # Rust's tests sit in the files they test (#[cfg(test)]): tests_naming keeps those with one
        or "/test/" in path
        or "/tests/" in path
        or "/Tests/" in path
    )


def tests_naming(repo: pathlib.Path, commit: str, paths: list[str], name: str, kind: str) -> list[str]:
    """The test files at commit, under paths, that name the file: as `name.json`; or, for a name with a hyphen (a fixture's
    name, not a word), as a whole quoted string without the extension in a test that also names the folder (`kind`) or
    calls a helper of its singular name (`contract("files-list", …)`), as one that adds ".json" itself does. A quoted name in a test that never names the folder is an address or a word."""

    def grep(*forms: str, where: list[str]) -> set[str]:
        args = [a for f in forms for a in ("-e", f)]
        out = subprocess.run(
            ["git", "-C", str(repo), "grep", "-l", "-F", *args, commit, "--", *where], capture_output=True, text=True
        )
        if out.returncode not in (0, 1):
            sys.exit(f"git grep in {repo}: {out.stderr.strip()}")
        return {line.split(":", 1)[1] for line in out.stdout.splitlines() if ":" in line}

    def text(path: str) -> str:
        out = subprocess.run(["git", "-C", str(repo), "show", f"{commit}:{path}"], capture_output=True, text=True)
        if out.returncode != 0:
            sys.exit(f"git show in {repo}: {out.stderr.strip()}")
        return out.stdout

    if kind == FLOWS:
        # Named with its folder (`flows/approval.json`), or by its name alone in a test that reads the folder itself
        # (`flow("rtl-lines.json")` beside `contracts/flows`). The name alone, anywhere else, is a contract of the same name
        # (contracts/welcome.json beside contracts/flows/welcome.json).
        found = grep(f"flows/{name}", where=paths) | (grep(name, where=paths) & grep(FLOWS, where=paths))
        return [f for f in sorted(found) if is_test(f)]
    # A test that names the file only as a shared flow (`flows/welcome.json`) runs the flow, not this file of the same
    # name: it doesn't count.
    found = {f for f in grep(name, where=paths) if name in text(f).replace(f"flows/{name}", "")}
    stem = name.removesuffix(".json")
    if "-" in stem:
        bare = grep(f'"{stem}"', f"'{stem}'", where=paths) - found
        if bare:
            found |= grep(kind, kind.removesuffix("s") + "(", where=sorted(bare))
    tests = [f for f in sorted(found) if is_test(f)]
    rust = [f for f in tests if f.endswith(".rs") and "/tests/" not in f and not f.startswith("tests/")]
    if rust:
        with_tests = grep("#[test]", "#[cfg(test)]", where=rust)
        tests = [f for f in tests if f not in rust or f in with_tests]
    return tests


def not_yet(repo: pathlib.Path, commit: str, path: str, start: str) -> set[str]:
    """The files a test lists as not read yet: the quoted .json names from its list's first line to the line that closes it."""
    out = subprocess.run(["git", "-C", str(repo), "show", f"{commit}:{path}"], capture_output=True, text=True)
    if out.returncode != 0:
        return set()
    names: set[str] = set()
    inside = False
    for line in out.stdout.splitlines():
        if start in line:
            inside = True
        if inside:
            names.update(part.split('"', 1)[0] for part in line.split('"', 1)[1:2] if part.split('"', 1)[0].endswith(".json"))
            if line.strip() in ("]", "];"):
                break
    return names


def pin_of(repo: pathlib.Path, commit: str, path: str) -> str | None:
    """The kiff/tafs commit a repository pins, at its own commit; None when it pins none."""
    out = subprocess.run(["git", "-C", str(repo), "show", f"{commit}:{path}"], capture_output=True, text=True)
    if out.returncode != 0:
        return None
    text = out.stdout.strip()
    return json.loads(text)["commit"] if text.startswith("{") else text.split()[0]


def at_pin(pin: str, path: str) -> bool | None:
    """Whether kiff/tafs holds path at the pin; None when the pin isn't in this clone."""
    if subprocess.run(["git", "-C", str(ROOT), "cat-file", "-e", f"{pin}^{{commit}}"], capture_output=True).returncode:
        return None
    return subprocess.run(["git", "-C", str(ROOT), "cat-file", "-e", f"{pin}:{path}"], capture_output=True).returncode == 0


def resolve(spec: str, default_dir: pathlib.Path) -> tuple[pathlib.Path, str] | None:
    """A repository and the commit to read: DIR@COMMIT, or its origin/main; None when it isn't there."""
    where, _, commit = spec.partition("@")
    repo = pathlib.Path(where) if where else default_dir
    if not (repo / ".git").exists():
        return None
    commit = commit or "origin/main"
    sha = subprocess.run(["git", "-C", str(repo), "rev-parse", "--short=7", commit], capture_output=True, text=True)
    if sha.returncode != 0:
        sys.exit(f"{repo}: no commit {commit}")
    return repo, sha.stdout.strip()


def cell(files: list[str], why: str | None, listed_in: str | None = None) -> str:
    if listed_in and [f.rsplit("/", 1)[-1] for f in files] == [listed_in]:
        return f"not yet (`{listed_in}`)"
    if files:
        return "<br>".join(f"`{f.rsplit('/', 1)[-1]}`" for f in files)
    return f"not for it: {why}" if why else "—"


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--repo", action="append", default=[], help="NAME=DIR[@COMMIT], e.g. tafs-linux=../tafs-linux@2b93710")
    args = ap.parse_args()
    specs = dict(r.split("=", 1) for r in args.repo)
    repos: dict[str, tuple[pathlib.Path, str] | None] = {}
    for name in sorted({c[1] for c in CLIENTS}):
        default = ROOT if name == "tafs" else ROOT.parent / name
        repos[name] = resolve(specs.get(name, ""), default)

    waiting = {
        client: (path.rsplit("/", 1)[-1], not_yet(*repos[repo_name], path, start))
        for client, repo_name, _ in CLIENTS
        if client in NOT_YET_LISTS and repos[repo_name]
        for path, start in [NOT_YET_LISTS[client]]
    }
    tafs = repos["tafs"]
    if tafs is None:
        sys.exit("kiff/tafs isn't there: its vectors/ and contracts/ are the rows")

    def listed(kind: str) -> list[str]:
        out = subprocess.run(["git", "-C", str(tafs[0]), "ls-tree", "--name-only", f"{tafs[1]}:{kind}"],
                             capture_output=True, text=True, check=True)
        return sorted(n for n in out.stdout.splitlines() if n.endswith(".json"))

    rows = {kind: listed(kind) for kind in ("vectors", "contracts", FLOWS)}
    print("# Shared vectors and contracts: which client runs each\n")
    print("Made by `scripts/vector_coverage.py`; don't edit by hand. The rows are kiff/tafs's files at the commit named below, and "
          "each cell names the test files that read the file, at its repository's commit named below. \"—\" means no test there names it: the client's lane says whether that's a gap or "
          "**not for it** (then `NOT_FOR` in the script says why, and the cell shows it). \"not yet\" means the only test naming "
          "it is the client's own list of files it doesn't read yet (`NOT_YET_LISTS`): a gap the lane has named. A file is named "
          "as `name.json`, or, when its name has a hyphen, as the quoted name alone in a test that names its folder or calls `contract(`/`vector(`. \"not at its pin\" means the file is newer "
          "than the kiff/tafs commit that client's repository pins, so its pin moves first. A test that walks a whole folder "
          "without naming a file isn't counted, so its file shows \"—\" here. A flow file (`contracts/flows/`) is named with "
          "its folder (`flows/approval.json`), or by its name in a test that names `contracts/flows`; it says what every app does, "
          "so planque and KIFF are not for it.\n")
    pins = {name: pin_of(*r, PINS[name]) for name, r in repos.items() if r and name in PINS}

    def read_at(name: str, r: tuple[pathlib.Path, str] | None) -> str:
        if not r:
            return f"kiff/{name} not read"
        return f"kiff/{name} `{r[1]}`" + (f" (pins kiff/tafs `{pins[name][:7]}`)" if pins.get(name) else "")

    print("**Read at:** " + ", ".join(read_at(name, r) for name, r in repos.items()) + ".\n")
    gaps: dict[str, int] = {c[0]: 0 for c in CLIENTS}
    for kind, files in rows.items():
        print(f"## {kind}/\n")
        print("| File | " + " | ".join(c[0] for c in CLIENTS) + " |")
        print("| :- |" + " :- |" * len(CLIENTS))
        for f in files:
            cells = []
            for client, repo_name, paths in CLIENTS:
                r = repos[repo_name]
                if r is None:
                    cells.append("not read")
                    continue
                pin = pins.get(repo_name)
                if pin and at_pin(pin, f"{kind}/{f}") is False:
                    gaps[client] += 1
                    cells.append("not at its pin")
                    continue
                found = tests_naming(r[0], r[1], paths, f, kind)
                why = (FLOW_NOT_FOR.get(client) or FLOW_FILE_NOT_FOR.get((f, client))) if kind == FLOWS else NOT_FOR.get((f, client))
                listed = waiting.get(client)
                # A not-yet list names a flow file with its folder; its bare name there is the contract of that name.
                listed_in = listed[0] if listed and (f"flows/{f}" if kind == FLOWS else f) in listed[1] else None
                c = cell(found, why, listed_in)
                if (not found and not why) or c.startswith("not yet"):
                    gaps[client] += 1
                cells.append(c)
            print(f"| `{f}` | " + " | ".join(cells) + " |")
        print()
    print("## Files with no test, by client\n")
    print("| Client | — |")
    print("| :- | -: |")
    for client, n in gaps.items():
        print(f"| {client} | {n} |")
    print()
    print("## Pin drift\n")
    print("What changed in kiff/tafs's `vectors/` and `contracts/` between each pin and the kiff/tafs commit named above: "
          "a file listed here is tested at its pinned bytes, not at kiff/tafs's, until the pin moves.\n")
    print("| Repository | Pins | Commits behind | Shared files changed since |")
    print("| :- | :- | -: | :- |")
    for name, pin in sorted(pins.items()):
        if not pin:
            continue
        if at_pin(pin, "vectors") is None:
            print(f"| kiff/{name} | `{pin[:7]}` | not in this clone | — |")
            continue
        behind = subprocess.run(["git", "-C", str(tafs[0]), "rev-list", "--count", f"{pin}..{tafs[1]}"],
                                capture_output=True, text=True, check=True).stdout.strip()
        changed = subprocess.run(["git", "-C", str(tafs[0]), "diff", "--name-status", pin, tafs[1], "--", "vectors/", "contracts/"],
                                 capture_output=True, text=True, check=True).stdout.splitlines()
        files = [f"`{line.split(chr(9))[-1]}` ({ {'A': 'new', 'M': 'changed', 'D': 'removed'}.get(line[0], line[0]) })"
                 for line in changed if line.split(chr(9))[-1].endswith(".json")]
        print(f"| kiff/{name} | `{pin[:7]}` | {behind} | " + ("<br>".join(files) or "none") + " |")
    return 0


if __name__ == "__main__":
    sys.exit(main())
