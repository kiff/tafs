#!/usr/bin/env python3
"""Merges a pull request that needs no judgment (docs/maintaining.md, "Merging by itself").

A pull request merges by itself only when all of this holds:

  - it is open, not a draft, against main, from a branch of this repository;
  - its author is one of the listed accounts;
  - every file it touches is in one lane's paths (.github/automerge.json), or is the
    one changelog fragment named after its branch;
  - it touches no file a release starts from or runs (`release`: an Android app's build file,
    whose raised versionCode sends a build to Play on its merge; Gradle's own build files and
    wrapper; the Play scripts and the release's shell scripts, which run with its keys);
  - it carries no hold label, and merging isn't on hold for the repository;
  - two listed reviewers other than its author (`approvals`, each its own login) approved
    its latest commit after its first check suite started, and so did every reviewer it
    names: each one still asked to review, each one asked before whose request wasn't taken
    back, and each listed reviewer who reviewed it. Nobody has changes requested;
  - every check on its latest commit finished and passed, its lane's own tests among
    them when it touches the app's code, each named by its workflow and its job, and it
    can be merged.

Anything else waits for a maintainer, as before. `decide` is the whole rule and reads
nothing; `main` gathers what it needs with `gh` and merges what `decide` allows.

    python3 scripts/automerge.py [--dry-run] [--pr N]
"""
import argparse
import fnmatch
import json
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
CONFIG = os.path.join(os.path.dirname(HERE), ".github", "automerge.json")

PASSED = {"success", "skipped", "neutral"}


def fragment_name(branch, folder):
    """The one changelog fragment a branch may add (changes/README.md)."""
    return folder + branch.replace("/", "-") + ".md"


def lane_of(files, branch, config):
    """(lane, whether it touches the app's code, why not). The one lane every file is in."""
    if not files:
        return None, False, "it changes no file"
    own = fragment_name(branch, config["fragments"])
    lanes, code = set(), False
    for name in files:
        if name == own:
            continue
        # A file a merge to main can start a release from, or that a release runs with its keys: a maintainer's.
        if any(fnmatch.fnmatchcase(name, pattern) for pattern in config["release"]):
            return None, False, f"{name} can start or change a release"
        found = [(lane, p) for lane, paths in config["lanes"].items() for p in paths
                 if name == p or (p.endswith("/") and name.startswith(p))]
        if not found:
            return None, False, f"{name} is outside every lane that merges by itself"
        lanes.add(found[0][0])
        # A folder is the app's code; a single file named in the lane is its page in docs/.
        code = code or found[0][1].endswith("/")
    if not lanes:
        return None, False, "it changes only its changelog fragment"
    if len(lanes) > 1:
        return None, False, "it touches more than one lane: " + ", ".join(sorted(lanes))
    return lanes.pop(), code, ""


def named(pr, events, reviews, author, reviewers):
    """(who it waits for, why not). Every reviewer the pull request names, its author left out:
    each one asked to review now; each one asked before whose request wasn't taken back, since
    GitHub stops listing a reviewer as asked once they leave any review, a comment too; and each
    listed reviewer who reviewed it. A stranger's review names no one: anyone can leave one on a
    public repository. A team asked to review can't be read as people, so it waits."""
    if pr.get("requested_teams"):
        return None, "a team is asked to review it"
    who = {(u or {}).get("login") for u in pr.get("requested_reviewers") or []}
    for e in events:
        login = (e.get("requested_reviewer") or {}).get("login")
        if not login:
            continue
        if e.get("event") == "review_requested":
            who.add(login)
        elif e.get("event") == "review_request_removed":
            who.discard(login)
    who |= {(r.get("user") or {}).get("login") for r in reviews} & set(reviewers)
    who.discard(None)
    who.discard(author)
    return who, ""


def approved(reviews, author, head, reviewers, named=(), need=2, since=None):
    """Whether `need` listed reviewers other than the author, each its own login, approved the
    latest commit, and every named reviewer did too, with no one asking for changes. Each
    reviewer's latest decision counts: an approval, changes requested, or a dismissal; a later
    comment changes none. An approval counts only when it came after `since`, when the latest
    commit's first check suite started; with no `since`, none does."""
    def counts(r):
        at = r.get("submitted_at") or ""
        return r["state"] == "APPROVED" and r.get("commit_id") == head and bool(since) and bool(at) and at >= since

    latest = {}
    for r in reviews:
        who = (r.get("user") or {}).get("login")
        if (who in reviewers or who in named) and who != author and r.get("state") in ("APPROVED", "CHANGES_REQUESTED", "DISMISSED"):
            latest[who] = r
    if any(r["state"] == "CHANGES_REQUESTED" for r in latest.values()):
        return False, "a reviewer asked for changes"
    have = sum(1 for w, r in latest.items() if w in reviewers and counts(r))
    if not have:
        return False, "no listed reviewer approved its latest commit after its checks started"
    if have < need:
        return False, f"{have} of the {need} listed reviewers it needs approved its latest commit"
    waiting = sorted(w for w in named if not (w in latest and counts(latest[w])))
    if waiting:
        return False, "it waits for " + ", ".join(waiting) + " to approve its latest commit"
    return True, ""


def checks_passed(checks, required=()):
    """Every check on the latest commit finished and passed, and each of `required` is
    among them and succeeded: the lane's own tests, which start later than the quick
    checks. A commit with only the quick ones green hasn't been tested yet. Each of
    `required` is "workflow/job": a job of that name in another workflow isn't it, and
    a skipped or missing one hasn't run."""
    if not checks:
        return False, "no check ran on its latest commit"
    for c in checks:
        if c.get("status") != "completed":
            return False, f"{c.get('name')} hasn't finished"
        if c.get("conclusion") not in PASSED:
            return False, f"{c.get('name')} ended as {c.get('conclusion')}"
    for name in required:
        workflow, _, job = name.partition("/")
        if not any(c.get("workflow") == workflow and c.get("name") == job and c.get("conclusion") == "success" for c in checks):
            return False, f"its lane's {name} hasn't run on its latest commit"
    return True, ""


def decide(pr, files, reviews, checks, config, hold="", events=None):
    """(merge, lane, why not). The whole rule, with nothing read from outside. `events` are the
    pull request's own (review requests among them); None is events that couldn't be read."""
    if hold:
        return False, None, f"merging is on hold: {hold}"
    if pr.get("state") != "open" or pr.get("draft"):
        return False, None, "it isn't open and ready for review"
    if (pr.get("base") or {}).get("ref") != "main":
        return False, None, "it isn't against main"
    head = pr.get("head") or {}
    if ((head.get("repo") or {}).get("full_name")) != ((pr.get("base") or {}).get("repo") or {}).get("full_name"):
        return False, None, "its branch is in another repository"
    author = (pr.get("user") or {}).get("login")
    if author not in config["authors"]:
        return False, None, f"{author} isn't a listed author"
    if any(l.get("name") == config["hold_label"] for l in pr.get("labels") or []):
        return False, None, f"it carries the {config['hold_label']} label"
    lane, code, why = lane_of(files, head.get("ref", ""), config)
    if not lane:
        return False, None, why
    if events is None:
        return False, lane, "its review requests couldn't be read"
    who, why = named(pr, events, reviews, author, config["reviewers"])
    if who is None:
        return False, lane, why
    # When the latest commit's checks first started: an approval before it was of an untested commit.
    started = sorted(c["suite_created_at"] for c in checks if c.get("suite_created_at"))
    ok, why = approved(reviews, author, head.get("sha"), config["reviewers"], who, config["approvals"], started[0] if started else None)
    if not ok:
        return False, lane, why
    ok, why = checks_passed(checks, config["required"][lane] if code else ())
    if not ok:
        return False, lane, why
    if pr.get("mergeable") is not True:
        return False, lane, "it can't be merged as it is (a conflict, or not worked out yet)"
    return True, lane, ""


# What follows talks to GitHub.

def gh(*args):
    out = subprocess.run(["gh", "api", *args], check=True, capture_output=True, text=True).stdout
    return json.loads(out) if out.strip() else None


def pages(path):
    out, page = [], 1
    while True:
        got = gh(f"{path}{'&' if '?' in path else '?'}per_page=100&page={page}")
        items = got
        if isinstance(got, dict):
            items = got["check_runs"] if "check_runs" in got else got["workflow_runs"]
        out += items
        if len(items) < 100:
            return out
        page += 1


def eval_running(repo, workflow):
    """Whether the evals are running, queued or waiting in the repository that runs them.
    Not knowing counts as running: nothing merges by itself on a guess."""
    try:
        for status in ("in_progress", "queued", "waiting", "requested", "pending"):
            if gh(f"repos/{repo}/actions/workflows/{workflow}/runs?status={status}&per_page=1").get("total_count"):
                return True
        return False
    except (subprocess.CalledProcessError, ValueError, AttributeError):
        return True


# What a failed or unreadable answer from GitHub raises: the request itself, or an answer
# that isn't the JSON or the shape expected.
UNREAD = (subprocess.CalledProcessError, ValueError, KeyError, TypeError, AttributeError)


def status_of(err):
    """What GitHub answered a failed request with, as `gh` reports it: "HTTP 409", else "failed"."""
    found = re.search(r"HTTP (\d{3})", getattr(err, "stderr", None) or "")
    return f"HTTP {found.group(1)}" if found else "failed"


def read(repo, n):
    """What `decide` needs of one pull request: itself, its files, its reviews, its events (who
    was asked to review, and whose request was taken back), and the checks on its latest commit,
    each with its workflow's name and when that workflow's check suite was made."""
    pr = gh(f"repos/{repo}/pulls/{n}")
    changed = pages(f"repos/{repo}/pulls/{n}/files")
    # A renamed file leaves a place too: its old name counts.
    files = [f["filename"] for f in changed] + [f["previous_filename"] for f in changed if f.get("previous_filename")]
    reviews = pages(f"repos/{repo}/pulls/{n}/reviews")
    events = pages(f"repos/{repo}/issues/{n}/events")
    checks = pages(f"repos/{repo}/commits/{pr['head']['sha']}/check-runs")
    runs = {r["check_suite_id"]: r for r in pages(f"repos/{repo}/actions/runs?head_sha={pr['head']['sha']}")}
    for c in checks:
        run = runs.get((c.get("check_suite") or {}).get("id"))
        if run:
            c["workflow"], c["suite_created_at"] = run["name"], run["created_at"]
    return pr, files, reviews, events, checks


def main(argv):
    p = argparse.ArgumentParser()
    p.add_argument("--dry-run", action="store_true")
    p.add_argument("--pr", type=int)
    args = p.parse_args(argv)
    with open(CONFIG, encoding="utf-8") as f:
        config = json.load(f)
    repo = os.environ["GITHUB_REPOSITORY"]
    hold = os.environ.get("AUTOMERGE_HOLD", "").strip()
    # Run by hand to see what would merge, the switch isn't needed: nothing is merged.
    if not hold and not args.dry_run and os.environ.get("AUTOMERGE", "").strip() != "on":
        hold = "it isn't switched on for this repository"
    eval_repo, eval_workflow = os.environ.get("EVAL_REPO", "").strip(), os.environ.get("EVAL_WORKFLOW", "").strip()
    if not hold and eval_repo and eval_workflow and eval_running(eval_repo, eval_workflow):
        hold = "the evals are running, or couldn't be read"
    numbers = [args.pr] if args.pr else [pr["number"] for pr in pages(f"repos/{repo}/pulls?state=open&base=main")]
    unread = unmerged = 0
    for n in numbers:
        # One pull request that can't be read is skipped, and the pass goes on to the others: a
        # single failed request never keeps the rest from merging. It is read again next run.
        try:
            pr, files, reviews, events, checks = read(repo, n)
        except UNREAD:
            print(f"#{n}: couldn't be read, skipped")
            unread += 1
            continue
        ok, lane, why = decide(pr, files, reviews, checks, config, hold, events)
        if not ok:
            print(f"#{n}: waits for a maintainer: {why}")
            continue
        if args.dry_run:
            print(f"#{n}: would merge ({lane})")
            continue
        # The latest commit is named, so a push that lands meanwhile stops the merge. GitHub then
        # refuses it (409), as it does one that can't be merged after all (405): that pull request
        # is skipped too, and the ones after it still get their turn.
        try:
            gh("-X", "PUT", f"repos/{repo}/pulls/{n}/merge", "-f", "merge_method=squash", "-f", f"sha={pr['head']['sha']}",
               "-f", f"commit_title={pr['title']} (#{n})")
        except UNREAD as err:
            print(f"#{n}: couldn't be merged, skipped ({status_of(err)})")
            unmerged += 1
            continue
        print(f"#{n}: merged ({lane})")
    # Every pull request failed on a request to GitHub: that is GitHub or the token, and the run
    # says so by failing. One that only waits for a maintainer is no failure.
    return 1 if numbers and unread + unmerged == len(numbers) else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
