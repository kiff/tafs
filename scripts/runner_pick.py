"""Which runner a job goes to: one of ours while one is free, else GitHub's.

Our own runners are few and take one job at a time: the cloud Macs (a `cloud-mac-<hex>` or `release-<hex>` label per
job, one job per host) and the PC (`pc-ci`). GitHub's runners are many. A job that asks for ours waits for it even
while GitHub's sit free, so on 18 Dec ten iOS jobs and eight Android ones queued behind three machines. This counts
the jobs already queued or running on a pool, across the workflows that use it. The next job stays on our runner only
while none of the pool's jobs is waiting and one of its machines is free; else it goes to GitHub's runner at once, so
no queue builds up behind our machines. A job handed to one of ours waits for it even after the hand-off starts, so a
queued job always counts as waiting.

A failed read keeps the job on our runner, the routing before this, so an API hiccup never moves work by surprise.

  python3 scripts/runner_pick.py <pool> <slots> [--jobs N] <workflow file>...
      prints "own" or "github" on stdout, and why on stderr. Needs GH_TOKEN (actions: read) and GITHUB_REPOSITORY;
      GITHUB_RUN_ID (this run) is left out of the count. With --jobs N, places N jobs of this run at once: N lines, in
      order, each counting the ones before it as queued where they were placed, so N jobs read in the same second
      never all land on one free machine.
"""
import json
import os
import re
import subprocess
import sys

ACTIVE = {"queued", "in_progress", "waiting", "pending", "requested"}


def asks(job, pool):
    """Whether this job runs on (or waits for) the pool."""
    labels = job.get("labels") or []
    if pool == "cloud-mac":
        # A CI job's one-time label, or a release job's; the UI runner (cloud-mac-ui-<hex>) is a host of its own.
        return any((l.startswith("cloud-mac-") and not l.startswith("cloud-mac-ui-")) or l.startswith("release-")
                   for l in labels)
    return pool in labels


def busy(jobs, pool):
    return sum(1 for j in jobs if j.get("status") in ACTIVE and asks(j, pool))


def waiting(jobs, pool):
    return sum(1 for j in jobs if j.get("status") in ACTIVE - {"in_progress"} and asks(j, pool))


def github_waiting(jobs, pool):
    """GitHub's own queue for the same kind of machine: for cloud-mac, jobs queued on a macos-* label. GitHub caps how
    many macOS jobs an organization runs at once, so its queue can be the longer one."""
    if pool != "cloud-mac":
        return None
    return sum(1 for j in jobs if j.get("status") in ACTIVE - {"in_progress"}
               and any(l.startswith("macos-") for l in (j.get("labels") or [])))


def decide(jobs, pool, slots):
    """(where, why): "own" while none of the pool's jobs waits and fewer than `slots` are queued or running; else
    whichever queue is shorter: ours while it holds fewer waiting jobs than GitHub's own queue for that machine (a job
    handed to one of our hosts shows as queued through GitHub's hand-off, so ours is never empty while hosts work); a
    tie goes to GitHub, whose free runner starts at once, else "github"."""
    n, w = busy(jobs, pool), waiting(jobs, pool)
    if w == 0 and n < slots:
        return "own", f"{pool}: {n} of {slots} busy, none waiting"
    g = github_waiting(jobs, pool)
    if g is not None and w < g:
        return "own", f"{pool}: {n} of {slots} busy, {w} waiting; GitHub's queue is {g}, so ours (shorter)"
    return "github", f"{pool}: {n} of {slots} busy, {w} waiting" + (f"; GitHub's queue is {g}" if g is not None else "") + ", so GitHub's runner"


def decide_many(jobs, pool, slots, n):
    """N decisions for N jobs of one run, in order: each one placed counts where it went, so the next sees it. On
    ours, a job placed while a machine is free takes it (running), else it waits (queued); on GitHub's, it's queued."""
    jobs, out = list(jobs), []
    for _ in range(n):
        where, why = decide(jobs, pool, slots)
        out.append((where, why))
        if where == "own":
            jobs.append({"status": "in_progress" if busy(jobs, pool) < slots else "queued", "labels": ["cloud-mac-placed" if pool == "cloud-mac" else pool]})
        else:
            jobs.append({"status": "queued", "labels": ["macos-26"]})
    return out


def gh(path):
    out = subprocess.run(["gh", "api", path], check=True, capture_output=True, text=True, timeout=60).stdout
    return json.loads(out)


def jobs_now(repo, workflows, this_run):
    jobs = []
    for wf in workflows:
        for status in ("queued", "in_progress"):
            for run in gh(f"repos/{repo}/actions/workflows/{wf}/runs?status={status}&per_page=30")["workflow_runs"]:
                if str(run["id"]) == this_run:
                    continue
                jobs += gh(f"repos/{repo}/actions/runs/{run['id']}/jobs?filter=latest&per_page=100")["jobs"]
    return jobs


def main(argv):
    usage = "usage: runner_pick.py <pool> <slots> [--jobs N] <workflow file>..."

    def small(v):  # ASCII digits only, at most two: never "²" or a huge number int() refuses
        return re.fullmatch(r"[0-9]{1,2}", v) is not None
    if len(argv) < 4 or not small(argv[2]):
        sys.exit(usage)
    pool, slots, rest, n = argv[1], int(argv[2]), argv[3:], 1
    if rest[0] == "--jobs":
        if len(rest) < 3 or not small(rest[1]) or not 1 <= int(rest[1]) <= 10:
            sys.exit(usage + " (N from 1 to 10)")
        n, rest = int(rest[1]), rest[2:]
    try:
        jobs = jobs_now(os.environ["GITHUB_REPOSITORY"], rest, os.environ.get("GITHUB_RUN_ID", ""))
    except Exception as e:  # noqa: BLE001 - any failed read keeps today's routing
        print("\n".join(["own"] * n))
        print(f"{pool}: couldn't read the queue ({type(e).__name__}), so our runner, as before", file=sys.stderr)
        return
    for where, why in decide_many(jobs, pool, slots, n):
        print(where)
        print(why, file=sys.stderr)


if __name__ == "__main__":
    main(sys.argv)
