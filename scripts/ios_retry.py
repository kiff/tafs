"""One automatic re-run of an iOS pull request run that went red for want of a Mac, never for a test.

A run is re-run (its failed jobs only, once) when every job that didn't pass carries one of two signatures:

  no_runner      the job never got a runner: no runner name and no step started. GitHub's hosted macOS capacity ran
                 out and the job was cancelled or failed "not acquired".
  app_not_launch the simulator never started the app: its log says "Timed out while launching application via
                 Xcode" (or "Failed to launch") and no test assertion failed.

Anything else (a test that failed, a build error, a step that ran and broke) is a real red and isn't touched. Only a
pull request run's first attempt is ever re-run: never a push, a tag, a dispatch or a release, never twice, and never a
run a newer commit on the pull request has replaced. The workflow (ios-retry.yml) runs main's copy of this file; it
never checks out or runs a pull request's code.
"""
import json
import os
import re
import subprocess
import sys

LAUNCH = re.compile(r"Timed out while launching application via Xcode|Failed to launch <XCUIApplicationImpl")
# An XCTest error line that isn't the launch failure: a test that ran and failed.
ASSERTION = re.compile(r"error: -\[[^\]]+\] : (?!Failed to launch)")
RED = {"failure", "cancelled", "timed_out", "startup_failure"}


def signature(job, log):
    """The capacity signature this red job carries, or None when it's a real red."""
    if job.get("conclusion") not in RED:
        return None
    started = [s for s in job.get("steps") or [] if s.get("status") != "queued" and s.get("conclusion") not in (None, "skipped")]
    if not (job.get("runner_name") or "").strip() and not started:
        return "no_runner"
    if log and LAUNCH.search(log) and not ASSERTION.search(log):
        return "app_not_launch"
    return None


def decide(run, jobs, logs, pr_head):
    """(rerun, why): whether to re-run the run's failed jobs, and the reason either way."""
    if run.get("event") != "pull_request":
        return False, "not a pull request run"
    if run.get("run_attempt", 1) != 1:
        return False, "already re-run once"
    if run.get("conclusion") not in RED:
        return False, f"the run is {run.get('conclusion')}"
    if pr_head != run.get("head_sha"):
        return False, "a newer commit replaced this run"
    red = [j for j in jobs if j.get("conclusion") in RED]
    if not red:
        return False, "no red job"
    found = {j["name"]: signature(j, logs.get(j["id"], "")) for j in red}
    real = sorted(name for name, sig in found.items() if sig is None)
    if real:
        return False, "a real red: " + ", ".join(real)
    return True, "; ".join(f"{name}: {sig}" for name, sig in sorted(found.items()))


def gh(*args):
    return subprocess.run(["gh", "api", *args], check=True, capture_output=True, text=True).stdout


def main():
    repo, run_id = os.environ["REPO"], os.environ["RUN_ID"]
    run = json.loads(gh(f"repos/{repo}/actions/runs/{run_id}"))
    jobs = json.loads(gh(f"repos/{repo}/actions/runs/{run_id}/jobs?per_page=100"))["jobs"]
    prs = run.get("pull_requests") or []
    pr_head = json.loads(gh(f"repos/{repo}/pulls/{prs[0]['number']}"))["head"]["sha"] if prs else None
    logs = {}
    for job in jobs:
        if job.get("conclusion") in RED and (job.get("runner_name") or "").strip():
            try:
                logs[job["id"]] = gh(f"repos/{repo}/actions/jobs/{job['id']}/logs")
            except subprocess.CalledProcessError:
                logs[job["id"]] = ""
    rerun, why = decide(run, jobs, logs, pr_head)
    print(("re-running the failed jobs: " if rerun else "no re-run: ") + why)
    if rerun and os.environ.get("DRY_RUN") != "1":
        gh("-X", "POST", f"repos/{repo}/actions/runs/{run_id}/rerun-failed-jobs")
    return 0


if __name__ == "__main__":
    sys.exit(main())
