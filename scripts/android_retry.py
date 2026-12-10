"""One automatic re-run of an Android pull request run that went red for want of a runner or an emulator, never for a test.

A run is re-run (its failed jobs only, once) when every job that didn't pass carries one of these signatures:

  no_runner             the job never got a runner: no runner name and no step started. GitHub's hosted capacity ran
                        out and the job was cancelled or failed "not acquired".
  emulator_not_started  the step "UI tests on an emulator" failed before the emulator booted: its log has no
                        "Emulator booted." line and Gradle never started the connected tests (the system image didn't
                        install, or the boot timed out).
  follows_shards        the "ui" gate, red only on its step "Every shard of the UI tests passed", when a shard it waits
                        for carries one of the two signatures above. It decides nothing of its own.

Anything else (a test that failed, "There were failing tests", a build error, a step that ran and broke) is a real red
and isn't touched. Only a pull request run's first attempt is ever re-run: never a push, a tag, a dispatch or a release,
never twice, and never a run a newer commit on the pull request has replaced. The workflow (android-retry.yml) runs
main's copy of this file; it never checks out or runs a pull request's code.
"""
import json
import os
import subprocess
import sys

RED = {"failure", "cancelled", "timed_out", "startup_failure"}
EMULATOR_STEP = "UI tests on an emulator"
GATE_JOB = "ui"
GATE_STEP = "Every shard of the UI tests passed"
BOOTED = "Emulator booted."
TESTS_STARTED = "> Task :app:connected"


def failed_steps(job):
    return [s.get("name") for s in job.get("steps") or [] if s.get("conclusion") == "failure"]


def signature(job, log):
    """The capacity signature this red job carries on its own (no_runner, emulator_not_started), or None."""
    if job.get("conclusion") not in RED:
        return None
    started = [s for s in job.get("steps") or [] if s.get("status") != "queued" and s.get("conclusion") not in (None, "skipped")]
    if not (job.get("runner_name") or "").strip() and not started:
        return "no_runner"
    if failed_steps(job) == [EMULATOR_STEP] and log and BOOTED not in log and TESTS_STARTED not in log:
        return "emulator_not_started"
    return None


def decide(run, jobs, logs, pr_head):
    """(rerun, why): whether to re-run the run's failed jobs, and the reason either way."""
    if run.get("event") != "pull_request":
        return False, "not a pull request run"
    if run.get("run_attempt", 1) != 1:
        return False, "already re-run once"
    if run.get("conclusion") not in RED:
        return False, f"the run is {run.get('conclusion')}"
    if not pr_head or pr_head != run.get("head_sha"):
        return False, "a newer commit replaced this run"
    red = [j for j in jobs if j.get("conclusion") in RED]
    if not red:
        return False, "no red job"
    found = {}
    for j in red:
        if j.get("name") == GATE_JOB and failed_steps(j) == [GATE_STEP]:
            continue
        found[j["name"]] = signature(j, logs.get(j["id"], ""))
    real = sorted(name for name, sig in found.items() if sig is None)
    if real:
        return False, "a real red: " + ", ".join(real)
    gates = [j for j in red if j.get("name") == GATE_JOB and failed_steps(j) == [GATE_STEP]]
    if gates and not any(name.startswith("ui shard") for name in found):
        return False, "a real red: ui (no shard of its was the runner's)"
    if not found:
        return False, "a real red: ui"
    for g in gates:
        found[g["name"]] = "follows_shards"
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
        if job.get("conclusion") in RED and (job.get("runner_name") or "").strip() and failed_steps(job) == [EMULATOR_STEP]:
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
