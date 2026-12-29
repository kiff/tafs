# Maintaining tafs

## Repository controls

Verify these in GitHub settings; documentation files alone do not enforce them:

- Private vulnerability reporting, secret scanning, push protection, Dependabot
  alerts, and Dependabot security updates.
- A main-branch ruleset requiring pull requests, at least one independent
  approval, review of the latest changes, resolved review conversations, and
  the relevant CI checks. Restrict force pushes and branch deletion.
- Read-only default workflow token permissions. Give a job additional access
  only where needed; never expose secrets to untrusted pull-request code.

[GitHub's repository security guide](https://docs.github.com/en/code-security/getting-started/quickstart-for-securing-your-repository)
explains the settings. CODEOWNERS routes reviews; it does not replace a ruleset.
`.github/CODEOWNERS` asks `@kiff-qa` to review a change to the paths that sign, hold a key, pair
a device, check a receipt, release a build or deploy, and to the files that decide a merge. It is
their only code owner. The apps' lanes (`ios/`, `android/`, their two pages in `docs/`, and
`changes/`) have no default owner, so a pull request there waits only for the reviewers its author
asks. `scripts/test_codeowners.py` checks who each kind of path asks, and that every line still names a
file. Making `@kiff-qa`'s review required is a ruleset setting ("Require review from
Code Owners"); once it's on, a pull request authored as `kiff-qa` on those paths can't get its
code owner's approval, and merges only through an admin's bypass.
Dependabot opens update PRs; updates still require review and CI. Do not add
blanket auto-merge or workflow approval for external contributions.

## Before merging

Check the final diff, review state, and required CI. Resolve requested changes;
a change after approval may require another review. Check dependency and
workflow changes for changes in permissions or secret access. Keep unrelated
work out of the PR. A change to what a feature does, a route or a limit carries
its update to that feature's page in `docs/`.

A workflow step that pipes into `tee` runs with pipefail: its own `shell: bash`, its job's or
the workflow's `defaults.run.shell: bash`, or a `set -o pipefail` in its script. Without one, a
Linux step runs `bash -e`, the pipeline's status is `tee`'s, and a failed read, check or store
write shows green. `scripts/workflow_pipes.py` finds a step that does neither, and its test,
`scripts/test_workflow_pipes.py`, runs over every workflow with the scripts' own tests.

For approval, account/session, Card, or Record changes, verify what the owner
sees against what the server accepts and what the vendor actually did. For
agent instructions, preserve [the Upgrade](tafs.md#the-upgrade)'s gate;
a green unit test is not a completed rollout.

## Merging by itself

A pull request that needs no judgment merges by itself, so an app's change doesn't wait on a
maintainer (`.github/workflows/automerge.yml`, `scripts/automerge.py`). This isn't blanket
auto-merge: every condition below must hold, and anything else waits for a maintainer, as before.

- **It's open, ready for review, against main, from a branch of this repository,** and its author
  is a listed account (`.github/automerge.json`). A fork's pull request never merges by itself.
- **Every file it touches is in one lane's paths:** `ios/` and `docs/ios-app.md`, or `android/` and
  `docs/android-app.md`. Its own changelog fragment may come with it. One file anywhere else
  (tafs cloud, the shared strings, a workflow, a contract in `docs/`, this rule itself) and it waits.
- **It touches no file a release starts from or runs** (`release` in `.github/automerge.json`). A
  merge to main that raises an Android form's `versionCode` sends a build to Play's internal track
  with no reviewer to wait on (`.github/workflows/android.yml`, the `version` and `release` jobs), so
  each form's `build.gradle.kts` is listed. So is what the release runs while it holds the upload key
  and Play's access: Gradle's own build files and wrapper (`android/*.gradle.kts`,
  `gradle.properties`, `gradle/`, `gradlew*`), the Play scripts (`android/play/`) and Android's shell
  scripts. The tests check that every build file that sets a `versionCode`, every form the `version`
  job compares, and every Play script the release jobs run is listed.
- **Two listed reviewers other than its author approved its latest commit, after its checks
  started, and so did every reviewer it names,** with nobody asking for changes. The two are two
  logins (`approvals` in `.github/automerge.json`): one login approving twice is one approval. An
  approval counts only when it came at or after the first check suite on that commit was made (the
  earliest of its workflows' suites), so an approval of a commit no check had started on is no
  approval; one with no time, or a commit with no workflow's suite, counts none. The ones it names are each reviewer still asked, each
  one asked before whose request wasn't taken back (GitHub stops listing a reviewer as asked once
  they leave any review, a comment too, so the pull request's events are read), and each listed
  reviewer who reviewed it; their approvals are held to the same time. A stranger's review names no one, since anyone can leave one on a public
  repository. A team asked to review, or events that can't be read, and it waits. A push after the
  approvals needs new ones. Authors and reviewers are listed by GitHub login, so "other than its
  author" means another login.
- **Every check on its latest commit finished and passed,** and GitHub says it can be merged. When
  it touches an app's code, that app's own tests must be among them and have succeeded (`required`
  in `.github/automerge.json`, each as workflow/job: `iOS/test` and `iOS/ui-tests`;
  `Android/test` and `Android/ui`). A job of the same name in another workflow (Chrome's, tafs
  cloud's and Android's are all `test`) isn't the one required. They start later than the quick
  checks, so a commit with only those green hasn't been tested yet, and waits. A required job that
  was skipped or isn't there hasn't run: an iOS change whose screens' tests were skipped waits for
  a maintainer, as one whose tests never started does.
- **Nothing holds it:** the `hold-merge` label on the pull request (a maintainer holding a pull
  request puts it on, and takes it off when the hold ends: the rule reads no other list), or the repository's
  `AUTOMERGE_HOLD` variable set to any words (a release being cut, an eval running). With
  `AUTOMERGE_EVAL_REPO` and `AUTOMERGE_EVAL_WORKFLOW` set, nothing merges while that workflow is
  running or queued there. If it can't be read, that counts as running.

**It is switched off, and stays off.** Maintainers merge these pull requests with their own tooling,
which applies every condition here and more, so a second way to merge would only be one that checks
less. The rule and its tests are kept so the workflow could be turned back on; that is a maintainer's
decision, made in the open, never a change that merges by itself. It's off until the repository's
`AUTOMERGE` variable is `on`, and the workflow is disabled as well. The workflow runs main's copy of the
rule every ten minutes and when a check workflow finishes, never a pull request's copy, and it never
checks out a pull request's code. The merge is a squash, made as the organization's `kiff-automerge`
app (its client id in the `AUTOMERGE_APP_CLIENT_ID` variable, its private key in the
`AUTOMERGE_APP_KEY` secret), with a token that lasts one run and reaches only this repository. A
personal token in `AUTOMERGE_TOKEN` is the fallback while the app isn't set. It isn't the workflow's
own token, because a merge made with that starts no workflow on main, so main's tests wouldn't run on
it. Run by hand, it only says what would merge and why the rest waits.

A pull request that can't be read in a run (a request to GitHub failed, or its answer wasn't what
was expected) is skipped with "couldn't be read, skipped", and the run goes on to the others. So is
one whose merge GitHub refuses (its branch moved meanwhile, or it can't be merged after all), with
"couldn't be merged, skipped" and GitHub's status. Each is tried again on the next run. The run
fails only when every pull request in it failed one of these ways.

Adding a lane, an author or a reviewer is a change to `.github/automerge.json`, which never merges by
itself. The rule's tests break each condition in turn (`scripts/test_automerge.py`).

## Before a release

1. Resolve release-blocking findings or document the evidence that rules them out.
   Set the repository's `AUTOMERGE_HOLD` variable while the release is cut: every merge into
   `ios/` starts a run on main, and the archive shouldn't wait behind one. Clear it after.
2. Fold the pull requests' entries in (`python3 scripts/changelog.py fold
   --release "<version>"`, [changes/README.md](../changes/README.md)), then
   review the release's entries in CHANGELOG.md; include behavior,
   compatibility changes, migration or dependency order, and disclosed
   security fixes.
3. Tag and describe the exact reviewed commit when making a versioned release.
   Keep build, source version, and deployed revision traceable. Do not label
   unverified work as shipped.
4. Verify the resulting artifact and deployment using authorized test accounts.
   Do not close a rollout issue solely because a PR merged.

Use [SECURITY.md](../SECURITY.md) for private reports and coordinated disclosure.

## Actions caches

GitHub keeps 10 GB of a repository's Actions caches, then evicts the least
used, and every run gets slower. Two things keep them small:

- **Android's Gradle cache is saved on main only**, after the action's own
  clean-up of stale entries: by `test`, `release-build` and the two `ui-shard`
  jobs in `.github/workflows/android.yml`. Pull requests only ever read. The
  action keeps the Gradle home per job, so a job that never saves restores
  nothing of another's: `ui` was read-only from 14 Nov to 2 Dec, restored only
  that day's entry, whose dependencies were long gone, and fetched every plugin
  and library on each run (rate limits and missing plugins failed it).
  Dependencies are stored by content and saved only when they change. The
  `release` jobs, run by hand from main, stay read-only.
- **`.github/workflows/caches.yml`** runs `scripts/caches.py` weekly. It
  deletes each cache that a newer one of the same family on the same branch
  supersedes, and the caches of pull requests that are no longer open, and it
  logs the caches' count and size before and after. Run it by hand with
  `dry_run` on to see what would go; deleting is safe, since a run that needs
  a cache saves it again.

## Request logs

tafs cloud logs one line per request (`logRequest` in `handler.ts`): `{event: "request", method,
route, status, ms}`, with every id in the route masked as `:id`. It never logs a body, a token, a
query or an id. A check such as "did the phone register for alerts" is read from these lines in the
function's CloudWatch logs.

The scheduled tick (every 5 minutes) logs one line per sweep (`tick.ts`): `{event: "sweep", name,
accounts, ms}`, and `failed: true` when the sweep threw, which ends that tick. `name` is the
sweep's (`deletions`, `late`, `briefs`, …) and `accounts` how many accounts with tafs that sweep
was given: the tick reads them once, leaves out an account whose deletion is accepted, and an
account the deletions sweep erased is not given to the sweeps after it. The 5-minute rule sends one
event per group (`tick-1` … `tick-5`, `GROUPS` in `tick.ts`), each its own invocation, so each
group has the whole timeout; `{"sweep":"deletions"}` runs every sweep in one, as before.

A halt set or lifted through tafs cloud (Halt all, a taf's Halt, Resume, a reported payment) logs one line with the
account's kind and no id (`haltwatch.ts`): `{event: "halt_set" | "halt_lifted", account: "review" | "test" | "customer",
scope: "account" | "taf", via: "halt" | "resume" | "report"}`. The review accounts are `TAFS_VOICE_REVIEW`'s and the test
accounts `TAFS_TEST_TENANTS`'s. The `review_halts` sweep logs `{event: "review_account_halted", scope, hours}` for a review
account, or one of its tafs, halted an hour or more, once a tick, and `{event: "review_halt_unread"}` when it can't read
one. The ops desk's alarm counts `review_account_halted` (and `review_halt_unread`), so a review account left halted is seen
within the hour: `infra/review-halt-alarm.sh` puts a metric filter on tafs cloud's log group for each, by the event's
name, and an alarm at one or more in an hour on the ops alert topic. A person runs it once with the account's own
credentials (`--dry-run` says what it would put); the Infra workflow's role has no CloudWatch or SNS reach.

A turn of Coach's that tafs cloud begins by itself, once a task or a watch request's taf has ended, and that kiff/agents
refuses, logs `{event: "coach_turn_refused", turn: "go_on" | "watch", status, code}`, with no account, person or words in
it. The person loses nothing kept (the line waits for their next message, or the watch gets tafs cloud's own plain line), so
nobody would write to us: the same script puts its alarm. An account out of credits, or a halt, is no fault and logs none.

The record of a use from Brazil ([data.md](data.md)) has two alarms from the same script, since its law asks for the record and
no person would see it missing: `{event: "access_record_failed", error}`, a use that wasn't kept, and `{event:
"front_door_left_out", header}`, a call that the front door passed on without saying where it came from.

The groups run side by side, so **no two groups write the same items**. What each sweep writes, read from its code and its
helpers' (a new sweep goes in the group of any sweep that writes what it does):

| Group | Sweep | What it writes |
| :- | :- | :- |
| `tick-1` | deletions | the account's deletion record; its items, erased; its index id; halts it at kiff/agents |
| `tick-1` | handovers | Coach's hand-over items; a taf's entry, when a hand-over makes its new version |
| `tick-1` | installs | its own list of installs under way; for one that stopped partway: the taf's entry, its schedules and its switch at kiff/agents |
| `tick-1` | replies | a door's reply items |
| `tick-1` | live_doors | a phone door's mode, back to voicemail, and its words at chutchut (cleared or served again); its own list of live doors |
| `tick-1` | deliveries | a run's delivery records |
| `tick-1` | open_items | the expiry (only) of a taf's items that aren't done, and of its items index; its own mark per account |
| `tick-1` | senders | once for each account, a taf's entry and its live definition's disclosure lines; the account's kept names, removed; its own mark when every account is passed |
| `tick-2` | failing | its own notice keys (once per schedule); phones' alerts |
| `tick-2` | health | its own health keys per schedule; phones' alerts |
| `tick-2` | api_gone | a removed api door's requests, their idempotency answers and runs' refs, its queue, running mark and day indexes, deleted; its own list of removed doors |
| `tick-2` | review_halts | nothing: it reads the store review accounts' halts at kiff/agents and logs `review_account_halted` for one an hour old or more |
| `tick-3` | late | its own notice keys; phones' alerts |
| `tick-3` | your_steps | its own notice keys; phones' alerts |
| `tick-3` | pays | its own claim keys (an interim, a bought and a final line per pay, "bought said", "settled", and each taf's open pays); starts a no-tools turn at kiff/agents; phones' alerts |
| `tick-4` | held | a door's held messages (`replayHeld`) |
| `tick-4` | consent | a taf's consent pause, its schedules at kiff/agents, its events; a door's held messages (`replayHeld`), after a resume |
| `tick-5` | stale_coach | Coach's kept run ends; ends Coach's runs at kiff/agents |
| `tick-5` | mission_log | the mission log's delivered marks |
| `tick-5` | briefs | its own notice keys (once per brief); phones' alerts |

`held` and `consent` both replay held door messages, so they share `tick-4`. `open_items` lifts the expiry of the items
`deletions` erases, so it shares `tick-1`. It logs one line a tick, `{"event":"open_items","passed","lifted","failed"}`:
the accounts it passed, the records it lifted and the accounts whose pass threw, never which. A `failed` above 0 tick
after tick is an account whose old open items can still go at their old date. The sweep can go 60 days after it's live, when no record kept the old way is left. If the change is rolled back and
deployed again within those 60 days, an account already marked isn't passed again, so an open item written under the
rolled-back code would go at its 30 days: rename the mark's key (`tenant#items-lifted`) in that deploy so every account
is passed again. `senders` takes an address, or KIFF's label for an account nobody named, out of who a taf writes for: one pass over
every account, then one read a tick. A pass logs `{"event":"senders","mended","failed"}`, counts alone, and one with a
`failed` above 0 passes again with the next tick; it can go once a pass had none. `handovers`, `installs` and `senders` write a taf's entry, so they share `tick-1`. The hourly
check of the account index is claimed before its scan, so of the groups starting together one scans and the others read
the index alone. A tick that grows toward the function's timeout shows which sweep grew; one that stops
partway shows where. It never logs an account, a taf or an error's words.

Each of Coach's tool calls adds one line (`called` in `coach.ts`): `{event: "coach_tool", tool,
outcome, taf?}`. `outcome` is `done`, `done_with_error`, `refused_by_tool`, `refused` (no permit, or
not the account's Coach), `repeat` (a retried operation's kept answer), `busy` or `failed`. `taf` is
the taf's own id, and only when the call named the taf by its id. It never logs the call's arguments
or answer, a name, an address or a vendor's id.
