#!/usr/bin/env python3
"""
Whether a merge's own release run may commit to Play's internal track under managed publishing (docs/android-app.md,
"Releases to Play"). With managed publishing on, committing an edit sends every change saved in Play Console for review with
it, so a person checks the console holds nothing else first. That check is made before the release's merge, as a rule (a read
posted after it, while the run still builds, counts too: it's only fresher): a reader named in the PLAY_CONSOLE_READERS
repository variable comments on the release's pull request

  Play Console clear for versionCode 179

and the merge's run accepts it only when all of these hold; otherwise it commits nothing and says why, and a run by hand with
console_clear stays the way out:
  - the comment's author is a login PLAY_CONSOLE_READERS names (none named: no one);
  - its first line is exactly that sentence, for the versionCode this commit releases;
  - it wasn't edited after it was written;
  - it is no older than MAX_AGE when the release run reads it.

  console_read.py SHA VERSION_CODE    prints "yes" when the merged pull request of SHA holds such a read, or the reason it
                                      doesn't on stderr and nothing on stdout. Reads GITHUB_REPOSITORY, GITHUB_TOKEN and
                                      PLAY_CONSOLE_READERS.

Standard library only. Any error reading GitHub is a "no".
"""
import datetime
import json
import os
import re
import sys
import urllib.request

MAX_AGE = datetime.timedelta(hours=2)
SENTENCE = re.compile(r"Play Console clear for versionCode (\d+)")


def when(stamp: str) -> datetime.datetime:
    return datetime.datetime.fromisoformat(stamp.replace("Z", "+00:00"))


def readers(names: str) -> set:
    """The logins a PLAY_CONSOLE_READERS value names, split on commas and spaces."""
    return {n for n in re.split(r"[\s,]+", names.strip()) if n}


def decide(comments: list, allowed: set, code: int, now: datetime.datetime):
    """
    (True, the comment's author and time) for the newest comment that is a valid read for code, else (False, why). comments are
    GitHub's issue comments: {user: {login}, body, created_at, updated_at}.
    """
    if not allowed:
        return False, "PLAY_CONSOLE_READERS names no one, so no console read counts"
    why = f"no comment says \"Play Console clear for versionCode {code}\""
    for c in sorted(comments, key=lambda c: c.get("created_at", ""), reverse=True):
        first = (c.get("body") or "").strip().splitlines()[:1]
        m = SENTENCE.fullmatch(first[0].strip()) if first else None
        if not m:
            continue
        login = (c.get("user") or {}).get("login", "")
        made = when(c["created_at"])
        if int(m.group(1)) != code:
            why = f"the read by {login} is for versionCode {m.group(1)}, and this release is {code}"
            continue
        if login not in allowed:
            why = f"{login} isn't named in PLAY_CONSOLE_READERS"
            continue
        if c.get("updated_at") and c["updated_at"] != c["created_at"]:
            why = f"the read by {login} was edited after it was written"
            continue
        if now - made > MAX_AGE:
            why = f"the read by {login} ({c['created_at']}) is older than {int(MAX_AGE.total_seconds() // 3600)} hours"
            continue
        if made > now:
            why = f"the read by {login} is dated after now"
            continue
        return True, f"{login} at {c['created_at']}"
    return False, why


def get(url: str, token: str):
    req = urllib.request.Request(url, headers={"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json",
                                               "X-GitHub-Api-Version": "2022-11-28"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def lookup(sha: str, code: int, allowed: set, fetch, now: datetime.datetime):
    """
    (True, why) when SHA is exactly one pull request's merge into main and that pull request holds a valid read for code; else
    (False, why). fetch(path) is GitHub's answer for a path under the repository: `get`, or a test's.
    """
    try:
        pulls = [p for p in fetch(f"commits/{sha}/pulls") if p.get("merged_at") and (p.get("base") or {}).get("ref") == "main"]
        if len(pulls) != 1:
            return False, f"the commit {sha[:7]} isn't one merged pull request's ({len(pulls)} found), so no console read counts"
        pr = pulls[0]
        # Only comments written or edited inside the window (`since`, by updated_at): an older one can't count, and a long
        # pull request's first page of 100 would miss a recent read.
        since = (now - MAX_AGE).strftime("%Y-%m-%dT%H:%M:%SZ")
        comments = fetch(f"issues/{pr['number']}/comments?per_page=100&since={since}")
    except Exception as e:  # noqa: BLE001: any failure reading GitHub is a "no"
        return False, f"couldn't read the pull request's console read: {e}"
    ok, said = decide(comments, allowed, code, now)
    if ok:
        return True, f"the console read before the commit: {said} (#{pr['number']})"
    return False, f"#{pr['number']}: {said}"


def main(argv: list) -> int:
    if len(argv) != 3 or not argv[2].isdigit():
        print(__doc__, file=sys.stderr)
        return 2
    sha, code = argv[1], int(argv[2])
    repo, token = os.environ.get("GITHUB_REPOSITORY", ""), os.environ.get("GITHUB_TOKEN", "")
    allowed = readers(os.environ.get("PLAY_CONSOLE_READERS", ""))
    api = f"https://api.github.com/repos/{repo}"
    ok, said = lookup(sha, code, allowed, lambda path: get(f"{api}/{path}", token), datetime.datetime.now(datetime.timezone.utc))
    if ok:
        print(said, file=sys.stderr)
        print("yes")
    else:
        print(f"{said}; nothing is committed, and a run by hand with console_clear stays the way out", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
