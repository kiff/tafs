"""Open planque's pull request for a merged Chrome release's builds line.

After a change to the extension's version merges, CI packs it twice, checks the zips are the same bytes, and runs this
with the line the packing printed. If planque's deploy/chrome-builds.txt doesn't list the line yet, a branch and a pull
request add it there, and that pull request keeps its Security read and two reviews: a release never lists itself, and
planque's own CI packs the same tafs commit again before the line can merge (planque's tools/chrome-builds-check.sh).

With no token (the PLANQUE_BUILDS_TOKEN secret unset), it prints the line and says why nothing was opened.
"""

import base64
import json
import os
import sys
import urllib.error
import urllib.request

REPO = "kiff/planque"
LIST = "deploy/chrome-builds.txt"


def api_with(token, base="https://api.github.com"):
    """A GitHub REST call with [token]: (method, path, body) -> (status, json or None)."""

    def call(method, path, body=None):
        req = urllib.request.Request(
            base + path,
            method=method,
            data=None if body is None else json.dumps(body).encode(),
            headers={
                "Authorization": f"Bearer {token}",
                "Accept": "application/vnd.github+json",
                "X-GitHub-Api-Version": "2022-11-28",
                "User-Agent": "tafs-chrome-builds",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                raw = r.read()
                return r.status, json.loads(raw) if raw else None
        except urllib.error.HTTPError as e:
            return e.code, None

    return call


def listed(text, line):
    """Whether [line] is one of the list's lines, as words (spacing aside)."""
    want = line.split()
    return any(l.split() == want for l in text.splitlines() if l.strip() and not l.lstrip().startswith("#"))


def body(line, version, commit):
    return f"""**Chrome {version} pairs and connects: its builds line.**

Opened by tafs's CI after the version change merged at kiff/tafs@{commit}. The extension was packed twice there, the two zips are the same bytes, and the packing printed this line:

`{line}`

planque's CI packs the same commit again (`tools/chrome-builds-check.sh`) before it can merge. A version is listed for the commit that first set it, so a change to the extension needs a new version.

**At 10,000 users:** one more build pairs; nothing else changes.

Docs: none (a builds line).

Graph: none (a builds line CI opened) → none
"""


def run(api, line, version, commit, out=print):
    """Open the pull request that lists [line], unless it's listed or its branch is already open. Returns an exit code."""
    status, got = api("GET", f"/repos/{REPO}/contents/{LIST}?ref=main")
    if status != 200 or not got:
        out(f"::error::planque's {LIST} couldn't be read (HTTP {status})")
        return 1
    text = base64.b64decode(got["content"]).decode()
    if listed(text, line):
        out(f"already listed in planque's {LIST}: {line}")
        return 0
    branch = f"chrome-builds-{version}"
    status, _ = api("GET", f"/repos/{REPO}/git/ref/heads/{branch}")
    if status == 200:
        out(f"planque's branch {branch} is already there: its pull request is open or was closed by hand")
        return 0
    status, main = api("GET", f"/repos/{REPO}/git/ref/heads/main")
    if status != 200 or not main:
        out(f"::error::planque's main couldn't be read (HTTP {status})")
        return 1
    status, _ = api("POST", f"/repos/{REPO}/git/refs", {"ref": f"refs/heads/{branch}", "sha": main["object"]["sha"]})
    if status != 201:
        out(f"::error::planque's branch {branch} couldn't be made (HTTP {status})")
        return 1
    new = text if text.endswith("\n") else text + "\n"
    new += line + "\n"
    status, _ = api(
        "PUT",
        f"/repos/{REPO}/contents/{LIST}",
        {
            "message": f"Fix: Chrome {version} pairs and connects (its builds line)",
            "content": base64.b64encode(new.encode()).decode(),
            "sha": got["sha"],
            "branch": branch,
        },
    )
    if status not in (200, 201):
        out(f"::error::the line couldn't be written to {branch} (HTTP {status})")
        return 1
    status, pr = api(
        "POST",
        f"/repos/{REPO}/pulls",
        {"title": f"Fix: Chrome {version} pairs and connects (its builds line)", "head": branch, "base": "main", "body": body(line, version, commit)},
    )
    if status != 201 or not pr:
        out(f"::error::the pull request couldn't be opened (HTTP {status})")
        return 1
    out(f"opened {pr.get('html_url')}: {line}")
    return 0


def main():
    line, version, commit = os.environ["LINE"].strip(), os.environ["VERSION"].strip(), os.environ["COMMIT"].strip()
    if len(line.split()) < 2 or line.split()[1] != version:
        print(f"::error::the builds line isn't version {version}'s: {line!r}")
        return 1
    token = os.environ.get("PLANQUE_BUILDS_TOKEN", "")
    if not token:
        print(f"::notice::no PLANQUE_BUILDS_TOKEN, so no planque pull request was opened. The line to list: {line}")
        return 0
    return run(api_with(token), line, version, commit)


if __name__ == "__main__":
    sys.exit(main())
