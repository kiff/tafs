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
import re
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


def left_by_a_stopped_run(compare, line):
    """Whether planque's compare of main with the branch shows only what a stopped run leaves: nothing yet, or this one line
    added to the list (with the list's last line given its newline). Anything else on the branch isn't CI's to open."""
    files = compare.get("files")
    if files is None:
        return False
    if not files:
        return True
    if len(files) != 1 or files[0].get("filename") != LIST or files[0].get("status") != "modified":
        return False
    patch = files[0].get("patch") or ""
    removed = [l[1:] for l in patch.splitlines() if l.startswith("-")]
    added = [l[1:] for l in patch.splitlines() if l.startswith("+")]
    if not added or added[-1].split() != line.split():
        return False
    return added[:-1] == removed and len(removed) <= 1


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
    """Open the pull request that lists [line], unless it's listed or its branch already has one. Returns an exit code."""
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
        # The branch is there: its pull request is open or was closed by hand, and nothing is opened again. With none, a
        # run stopped partway (the line not written, or the pull request not opened), and this one finishes it.
        status, prs = api("GET", f"/repos/{REPO}/pulls?head=kiff:{branch}&state=all")
        if status != 200 or prs is None:
            out(f"::error::planque's pull requests from {branch} couldn't be read (HTTP {status})")
            return 1
        if prs:
            out(f"planque's branch {branch} already has its pull request: {prs[0].get('html_url')}")
            return 0
        status, compare = api("GET", f"/repos/{REPO}/compare/main...{branch}")
        if status != 200 or compare is None:
            out(f"::error::planque's branch {branch} couldn't be compared with main (HTTP {status})")
            return 1
        if not left_by_a_stopped_run(compare, line):
            out(f"::error::planque's branch {branch} has no pull request and holds more than a stopped run leaves: "
                f"it isn't opened under CI's name. A person reads the branch, and deletes it for a run to start again")
            return 1
        out(f"planque's branch {branch} is there with no pull request: a run stopped partway, and this one finishes it")
        status, on = api("GET", f"/repos/{REPO}/contents/{LIST}?ref={branch}")
        if status != 200 or not on:
            out(f"::error::{LIST} on {branch} couldn't be read (HTTP {status})")
            return 1
        text, sha = base64.b64decode(on["content"]).decode(), on["sha"]
    elif status == 404:
        status, main = api("GET", f"/repos/{REPO}/git/ref/heads/main")
        if status != 200 or not main:
            out(f"::error::planque's main couldn't be read (HTTP {status})")
            return 1
        status, _ = api("POST", f"/repos/{REPO}/git/refs", {"ref": f"refs/heads/{branch}", "sha": main["object"]["sha"]})
        if status != 201:
            out(f"::error::planque's branch {branch} couldn't be made (HTTP {status})")
            return 1
        sha = got["sha"]
    else:
        out(f"::error::planque's branch {branch} couldn't be looked up (HTTP {status})")
        return 1
    if not listed(text, line):
        new = text if text.endswith("\n") else text + "\n"
        new += line + "\n"
        status, _ = api(
            "PUT",
            f"/repos/{REPO}/contents/{LIST}",
            {
                "message": f"Fix: Chrome {version} pairs and connects (its builds line)",
                "content": base64.b64encode(new.encode()).decode(),
                "sha": sha,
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
    # Chrome's own version form (one to four numbers), before it names a planque branch.
    if not re.fullmatch(r"[0-9]+(\.[0-9]+){0,3}", version):
        print(f"::error::not a Chrome version: {version!r}")
        return 1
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
