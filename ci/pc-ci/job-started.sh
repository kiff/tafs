#!/bin/bash
# pc-ci's job-started hook (ACTIONS_RUNNER_HOOK_JOB_STARTED, set in the runner's root-owned .env): the second lock after
# the repository-level registration. A job runs only when all of these hold, else it fails before its first step:
#  - the repository is kiff/tafs;
#  - the workflow is android.yml, and the job is its `test` or `release-build` job (the UI shards and every release job
#    stay on GitHub's runners);
#  - it's a pull request whose head branch is in kiff/tafs itself: never a fork, and never a push, not even to main,
#    since main's caches feed the release jobs and must never be written here;
#  - no part of it is Dependabot's: not its actor, not what triggered it, not the pull request's author (a new library
#    nobody has read yet runs on GitHub's runners, never here).
# Root-owned and read-only to ci, like the runner's own files. This file is the reviewed copy; the PC's
# /opt/pc-ci/job-started.sh is installed from it by hand (docs/android-app.md, "The PC runner").
set -euo pipefail
refuse() { echo "pc-ci refuses this job: $*" >&2; exit 1; }

[ "${GITHUB_REPOSITORY:-}" = "kiff/tafs" ] || refuse "repository ${GITHUB_REPOSITORY:-unset}"
case "${GITHUB_WORKFLOW_REF:-}" in
  kiff/tafs/.github/workflows/android.yml@*) ;;
  *) refuse "workflow ${GITHUB_WORKFLOW_REF:-unset}" ;;
esac
case "${GITHUB_JOB:-}" in
  test|release-build) ;;
  *) refuse "job ${GITHUB_JOB:-unset}" ;;
esac
for who in "${GITHUB_ACTOR:-}" "${GITHUB_TRIGGERING_ACTOR:-}"; do
  [ "$who" != "dependabot[bot]" ] || refuse "a job Dependabot started"
done
case "${GITHUB_EVENT_NAME:-}" in
  pull_request)
    [ -r "${GITHUB_EVENT_PATH:-}" ] || refuse "no event file"
    head=$(jq -r '.pull_request.head.repo.full_name // empty' "$GITHUB_EVENT_PATH")
    [ "$head" = "kiff/tafs" ] || refuse "a pull request from ${head:-an unknown repository}"
    author=$(jq -r '.pull_request.user.login // empty' "$GITHUB_EVENT_PATH")
    [ -n "$author" ] && [ "$author" != "dependabot[bot]" ] || refuse "a pull request by ${author:-an unknown author}"
    ;;
  *) refuse "event ${GITHUB_EVENT_NAME:-unset}" ;;
esac
echo "pc-ci: ${GITHUB_EVENT_NAME} ${GITHUB_REF:-} job ${GITHUB_JOB} accepted"
