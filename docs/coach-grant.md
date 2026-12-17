# Coach's grant

What a person lets Coach do in one chat with it, held by tafs cloud and checked on every one of Coach's tool calls before
the tool runs (`runtime/src/cloud/grant.ts`). It's step 1 of "Coach as the one tool": modes chosen per job, a grant
rather than a skill. The cases every app reads are in [`vectors/coach-grant.json`](../vectors/coach-grant.json).

## What a grant says

`{mode, hands, tafs, ends_at}`, for one chat (kiff/agents' session), given by the person who is in it:

- **Mode:**
  - **Ask each step** (`ask`): Coach reads and proposes; the person does each step. Only reads and the app drive, whose
    every request is its own signed card (docs/drive.md). At most 60 minutes.
  - **Go, stamp the big ones** (`go`): one job, the tafs it names (1 to 10, each one the person manages): their versions,
    results, trials, tasks and doors. Nothing account-wide. At most 24 hours.
  - **Admin** (`admin`): account-wide (labels, missions, the business text, pausing and resuming, every taf), for the
    account's owner or an admin only: the account role (KIFF's `members.manage`) and managing every live taf, as KIFF's
    `GET /v1/me/access` answers it. A member's or an editor's is refused (403). At most 4 hours. It is a default only in what
    the app offers first: each chat still has its own signed, short grant.
- **Hands:** which of the four Coach may use in the chat: `app` (the tafs app and its setup tools), `web` (websites),
  `device` (other apps on the device: none of tafs cloud's tools yet) and `connections` (doors and sign-ins).
- **Ends:** at `ends_at`, on its own, or at Stop.

**A grant never reaches further than the person does.** Coach calls as its own KIFF agent, so KIFF never checks the
person's own per-taf access on Coach's calls: the grant carries that limit. An editor manages only the tafs they made, so
their Go names only those and they can't give Admin. KIFF not answering is no reach at all.

**No mode removes a stamp.** A Card, money, a first send to someone new, a delete, a new sign-in or a key, the store,
legal and owner changes, and an install stay KIFF's and planque's to refuse without the owner's signed answer, whatever
the grant says. A grant only narrows where Coach's calls reach. Coach can't give, widen or renew one: only the person's
signed request makes one, and a new one for the same chat replaces the old. Go's tafs are checked against the ones the
person manages when the grant is given; a taf they stop managing later stays in that grant until it ends.

## Where each tool reaches

Each tool is on one hand, at one scope (`TOOL_REACH`, and the vector's `tools`):

| Scope | Tools | Allowed in |
|---|---|---|
| read | `tafs_state`, `taf_run`, `taf_check`, `taf_estimate`, `taf_offering`, `web_read` (web) | every mode |
| drive | `app_look`, `app_act` | every mode (each request is a signed card) |
| job | `taf_task`, `run_stop`, `taf_results`, `taf_dial`, `version_try`, `version_install`, `taf_door_api` and `taf_phone_line` (connections) | Go, on its own tafs; Admin |
| account | `taf_pause`, `taf_resume`, `taf_labels`, `mission_create`, `mission`, `business_context` | Admin |

A tool on a hand the grant didn't give is refused in every mode. A tool placed nowhere is refused under any grant, so a
new tool must be placed before Coach can call it in a granted chat (the test checks every tool is placed).

## Each call

Before the tool runs, tafs cloud reads the chat's grant and decides, in this order: stopped; ended; placed nowhere; hand
not given; then read or drive (allowed), Ask each step (refused), Admin (allowed), account-wide under Go (refused), and
the job's own taf under Go (allowed, else refused). The taf a call names is resolved as the tool resolves it, by id or
name. A refusal is what Coach reads (`Refused by tafs: …. Nothing was done.`), with what the person can do; Coach never
asks for a wider grant itself.

A tool that isn't told its chat yet (only `tafs_state`, `taf_task` and the drive's are, today: kiff/agents' `SESSION_ARG`)
**never borrows a grant**, not the person's newest, not their narrowest. While the person holds any live grant in any chat,
or grants are on, such a call only reads or drives, and anything else is refused (`no_chat`); with neither, it works as
before. Telling every tool its chat re-asks no Card (the Cards grant by action name), but it changes each tool's schema, so
every account signs one connections batch again, and Eval's touched suites run after the deploy: it comes as its own step.

**Until the apps give grants** (`TAFS_COACH_GRANT=on`), a chat with no grant works as before. Once it's on, a chat with no
grant gets reads and the drive only. A grant that's there is always held to, flag or not.

## The step log

Every call checked against a grant (and, once the flag is on, every call) is a line in the step log of the taf it reached,
or the account's when it named none: `{at, tool, hand, mode, decision, outcome}`, where `decision` is `allowed` or why it
was refused, and `outcome` how an allowed call ended (`done`, `refused_by_tool`, `failed`, or `installed_unattended`
for a version Coach installed itself, [below](#install-line-b)). Never its arguments or its
answer, so there's nothing to mask. Coach can't write or change it: tafs cloud writes it. One record an hour per taf, so none
nears its size limit, kept 30 days; a read gives the newest 200 of the last 7 days, a day at a time.

## The routes

- `POST /v1/coach/grant {session, mode, hands, tafs?, minutes}`, signed with the approval key (KIFF-Device-Signature, or a
  computer's passkey assertion), with the person's AI consent: the chat's grant, in place of any before it. Only the
  person's own chat with Coach. Every key is checked and anything else refused, so what's signed is what's kept. 400 for a
  body the vector's `requests` refuse, 403 for Admin from someone who isn't the owner or an admin, or a Go taf they don't manage. Answers `{grant}`.
- `GET /v1/coach/grant?session=`: that chat's grant as it stands, with `ended`, or `null`.
- `POST /v1/coach/grant/stop {session}`: Stop, never refused and unsigned, as a drive's stop is. The grant ends now, on the
  server, and the chat's drive ends with it.
- `GET /v1/coach/grant/steps?taf=`: a taf's step log, for whoever manages the taf; the account's (`account`, the calls
  that named none) for the owner or an admin.

## Settings

A person's Coach settings are how their chats with Coach start: the mode, the hands and how long, which the app's grant
sheet starts from. They give Coach nothing. Each chat's grant is still the person's, signed with the approval key, and
only a grant lets Coach act. So the settings page on app.kiff.dev changes them with the person's own session, and they
never say more than a grant could (`runtime/src/cloud/coach-settings.ts`):

- **Until changed** (the owner's 14:16): Admin for whoever may give Admin (the owner or an admin who manages every live taf, as
  `reachOf` reads it from KIFF), Go for everyone else; the hands `app`, `web`
  and `connections` (`device` has no tool yet, so it's never on by default); 60 minutes.
- **A change** is checked as a grant's request is: a known mode, Admin only for whoever may give it (403 otherwise); known
  hands, at least one, each once; minutes from 1 to the mode's longest. Anything else in the body is refused (400).
- **Kept Admin** reads as the default once the person may no longer give Admin, never as kept.
- **The stamps** are listed, never kept: no setting or mode switches one off.

Routes, for the person, with their KIFF session:

- `GET /v1/coach/settings`: `{settings: {mode, hands, minutes}, changed, modes: [{id, max_minutes, allowed}], hands:
  [{id, tools}], stamps: [id]}`. Ids only: the page and the apps word them in the person's language.
- `PUT /v1/coach/settings {mode, hands, minutes}`: the same answer, with the new settings.

## Install line B

The owner's pick for installs, behind `TAFS_INSTALL_LINE_B` (on only when it is exactly `on`). Coach's `version_install`
installs a version itself, without the owner, only when every one of these holds. Each is read fresh on the server as the
service, and each fails closed (`unattendedInstall`, `install-line-b.ts`):

- **The chat's own grant reaches it:** Go with the taf in its job, or Admin, on the `app` hand. A grant from another
  chat never counts.
- **Nothing is under way:** a version is live, no switch is under way, and neither the taf nor the account is halted.
- **It changes only words, under Cards that hold every write:** its definition differs from the live one's only in
  `instructions`, with no setting of its own, and no Card draft at all (`window` included). Its Cards in force and the
  tools KIFF's gateway lists to it come from kiff/agents' `GET /agents/{id}/cards`, read with the agent's own KIFF key.
  For this rule a tool only reads when the gateway marks it read only **and** names its vendor tool from KIFF's record
  (`dev.kiff/vendor_tool`, kept and listed only for a relay's tool). That vendor name is then checked for a read that
  sends words out.
- **It last ran under the Cards in force:** a version KIFF recorded under Cards (from an earlier time it was live) must
  have recorded the same Cards, at the same revisions, as are in force now. Otherwise the owner's install restores those
  first (`/live`), so line B waits. A version with none recorded runs under the ones in force.
- **A trial of this version ended clean:** its last trial ended, ran at least one call, and refused none.
- **No Card in force pays or buys:** no line counts anything but calls, and no action moves money. A Card that can't be
  read counts as one that does.

When they all hold, the version goes live under the Cards in force at their revisions, and no Card changes. The version
it replaces is recorded under the same Cards first, if it had none recorded. Then each of the owner's phones gets a
quiet alert in its own language ("Refunds is on version 2", that only its instructions changed under the same Cards, and
that it can go back for 24 hours unless it or its Cards change first), opening the taf, with
`{event: "installed_unattended", taf, from, to, go_back, go_back_until, go_back_label}`; Android gets the same as data
(`from` and `to` as text). With no Go back kept, there's no alert promising one: a background push of
`{event, taf, from, to}` only. Coach's notes say it
installed it, and the step log says `installed_unattended`. Otherwise nothing changes, and Coach is answered
`waits_for_owner` with the first condition that failed (`not_granted`, `busy`, `change_unread`, `card_draft`, `widens`,
`cards_moved`, `no_clean_trial`, `money`, `money_unread`) and the usual "Open the taf in tafs to finish".

**Go back,** for 24 hours: `POST /v1/tafs/{id}/versions/{from}/go-back {token}`, with the push's `go_back` token. It's an
install like any other: an approving session, and signed unless a tap may install it. It works only for this taf, back
to the version this install replaced, while that install is still the latest and the Cards in force are still the
install's, at the same revisions, and once. It makes that version live under those Cards. Anything else is 409
`go_back_<why>` (`not_found`, `expired`, `other_taf`, `other_version`, `moved_on`, `cards_changed`, `used`), with
`words`, the line the app draws in the person's language ("Nothing went back. Install version 1 from Versions
instead."). Nothing switches, and only `used` means the token was spent. Version `from` live already is 409
`go_back_live_already`, also spending nothing: there's nothing to go back to. A `go_back_*` code means this Go back is
gone, so the app drops its way back; any other refusal (`no_tool`, a signature asked for, `cards_unread` as for `…/live`)
comes before the token is read and keeps it.

**Not yet:** the apps' Go back button (the alert opens the taf until then).
Coach's own Card still holds every `version_install` for the owner (`coach-version-install`, a count of 0, asks), so
line B acts only once that Card lets one through.

## Not yet

The apps' grant sheet (starting from the person's settings), Stop on the live view and the settings page on app.kiff.dev (step 2) read the vector; each app's
PR adds its test. planque's and KIFF's own tools (the hosted browser, sign-ins) check the grant once they read it from
here.
