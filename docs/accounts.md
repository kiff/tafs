# Accounts, people and plans

tafs keeps no accounts of its own. A person signs in with KIFF, and KIFF says who they
are, on which account, with which rights. People, groups, usage and billing are KIFF's;
the app shows what KIFF says, and each change is the person's own act, behind Face ID.

Code: in the app, `SignInView` (`SettingsView`, `AccountView`), `PeopleViews`,
`ShareViews` (`ShareTafSheet`, `OverviewView`), `UsageView`, `PlanViews`,
`DeleteAccountView`, `Services/Purchases.swift`, and the Signing in, People, Usage,
Plan & usage and Deleting the account sections of `AppModel`; `KIFFClient`. In tafs
cloud, `person`, `needTaf`, `managesTaf`, `deleteAccount`, `usageBalance`, `usageCredits` and
`tafCredits` in `handler.ts`, and `runtime/src/cloud/credits.ts`.

## Signing in

The apps sign in with KIFF's own sheet and the welcome's Terms tick (see [ios-app.md](ios-app.md), "The sign-in screen").
No app starts KIFF's device flow any more: the iPhone and iPad stopped with this change, and Android with tafs#3930.
How that flow worked, for what still reads it:

1. The phone asks KIFF for a code (`POST /v1/auth/device/start`) and sends its signing
   key with it.
2. It shows the code. The person approves it in KIFF on the web, signed in as
   themselves; the browser shows the key's fingerprint.
3. The phone polls (`POST /v1/auth/device/token`) until the code is approved or expires.
   It keeps polling through a dropped connection or a KIFF error, since iOS closes the
   app's sockets while the person is in the browser, and asks again at once when the app
   comes back.
   - **Android has no device flow.** It signs in only through the welcome's in-app sign-in, with the
     terms the person ticked ([onboarding.md](onboarding.md#android)): the sample's "Sign in with
     KIFF" goes back to the welcome, and a code an older version kept is deleted at start.
4. The session is kept in the Keychain. It names the account and holds the phone's key,
   so KIFF accepts the phone's answers only with that key's signature. The approval key
   is registered next ([approvals.md](approvals.md#how-an-answer-is-signed)).

Each way out asks first: Sign out and Sign in again open a confirmation,
so a stray tap never ends the session (Android `ConfirmSignOut`, iOS `SignOutWay`). Signing out (`POST /v1/auth/device/logout`) or switching account clears everything of the
earlier session on the phone, including files opened from a chat. The session ends at KIFF
first: when KIFF doesn't confirm, the phone stays signed in and says so ("Not signed out at
KIFF yet…"), so a device shown as signed out never holds a session KIFF still accepts.
Its alerts are unregistered just before the logout (the call needs the session) and
registered again at once when KIFF doesn't end it, so a device still signed in keeps them.
An unregister that fails is tried twice more, 1 s and then 2 s later. A token tafs cloud
doesn't hold is answered `{"removed": false}`, which counts as done, since nothing is left on;
any error, a 401 included, is a failed try. If every try fails, sign-out stops before KIFF is asked,
so the session is still there, and asks: "This {device} may still get this account's alerts",
why, then **Try again**, **Sign out anyway** (which skips the take-back and ends the session)
or Cancel (`alert.still_on_after_sign_out.*`, `alert.sign_out_anyway`; iOS
`AppModel.takeBackPush`, `alertsStillOn`, `askingAlertsStillOn`). It's never dropped silently. A
session KIFF already ended (a 401, or the account deleted) is cleared on the phone at once. Work still running for
the old session is dropped when it finishes (`accountGeneration`).

The phone remembers that alerts were enabled for this account. Signing back in restores
its token without another unlock when that consent is saved, or when cloud confirms this
phone is already enrolled for the same person/account. A different account does not inherit
that consent. If alerts cannot be restored, the sign-in offers them in one line, **Get an
alert when a taf needs you**, with Turn on and Not now; a previous account's declined offer
does not suppress it.

**The session ends at KIFF first.** Sign out and Sign in again ask KIFF to
end the session before anything changes on the phone, so a phone that shows signed out
never holds a session KIFF still accepts. If KIFF doesn't confirm, the phone stays signed
in and says "Not signed out at KIFF yet. Try again, or sign this phone out from another
device's Devices." It keeps trying by itself: after 2, 10, 30 and 60 seconds, then every 2
minutes, until KIFF ends the session (Android: `AppModel.signOutAtKiff`). The phone's alerts are
unregistered with tafs cloud just before KIFF is asked, since that needs the live session,
and registered again at once if KIFF didn't end it: a phone still signed in keeps its alerts.

**Devices**, in Settings (`DevicesView`): the devices signed in as this person on the
account (`GET /v1/me/devices`), each with when it was last used, and "This device" on
this one. Each is called what KIFF names it in the app's language (`display_name`), drawn
from what the device is (`kind`: iPhone, iPad, Android phone or tablet), never the name the
app sent at sign-in in whatever language it had then; that name shows only for a device
of another kind, or from a KIFF that sends no `display_name`. The apps send the `kind` when
they sign in. **Sign out** on another device removes it (`DELETE /v1/me/devices/{id}`): it
no longer approves, and its sign-ins on the account end at once. Removing a device that
holds an approval key or a passkey is itself an approval, so the phone's approval key signs
the request, behind Face ID or a fingerprint naming the device, and never inside an approval
window (KIFF's pairing contract). On iOS, the approval key signs it whatever the device is. This device signs out with **Sign out of KIFF**.

## Your data and the AI

tafs uses Anthropic's Claude to run Coach and the tafs. Before anything a person writes reaches the model,
they allow it on one screen, in their language, that names Anthropic, says that Coach and the tafs are AI agents
whose words are generated by AI and can be wrong (and that a taf's message outside the company says so), says what's sent (what they write to
Coach and their tafs, the files they attach, what their connected apps return to Coach for the reads they approve
and to a taf while it works, and what's on their screen while Coach helps them in the app), what
never is (the passwords and keys their connected apps use, their fingerprint), and that Anthropic keeps it up
to 30 days ([data.md](data.md)). The screen asks for **Allow**, or **Not now**.

- **Each person's own.** tafs cloud keeps the answer per person on the account (`runtime/src/cloud/consent.ts`),
  with when it was given and the version of the words. A teammate's yes doesn't cover anyone else's words.
- **Not signed.** It grants no authority, so it asks for no fingerprint.
- **Nothing before it.** Until it's given, every route by which a person starts a model turn or lets one go on
  refuses with 403 `ai_consent_required`, `words` saying what to do and the screen's own words in `consent`, so the app
  shows the screen there and then.
  Nothing is sent to kiff/agents. That's a chat message, streamed or not, an answer to a card, a steer, Run now,
  a trial and its messages, Improve, "Not sure, help me check", an approval card's ask and report, a held call's
  continue, and a Coach drive's start, results and resume. A drive's pause and stop are never refused.
  `runtime/test/consent_triggers.test.ts` checks each against a fake that records every turn.
- **Asked again when it changes.** `AI_CONSENT_VERSION` goes up when what's sent, or to whom, changes in
  substance; a yes from an old screen is refused (409). A translation fix keeps the version.
- **Version 3, pictures of websites.** Version 3 adds pictures of websites a taf or Coach opens, and says what's
  never pictured. A yes at 2 still counts, so no taf pauses: the answer's `given_version` is "2", `words` are the
  lines that yes agreed to, and `upgrade {whats_new, lines}` shows what's new once, with Allow (moves the yes to 3)
  and Not now (keeps it at 2). Only a yes at 3 allows pictures (`allowsPictures`).
- **Version 4, the text and pictures of websites.** Version 4's line on what's sent names the text of websites a taf
  or Coach opens, beside their pictures: the text was read under 3 too, so nothing more is sent. A yes at 3 still
  counts and still allows pictures; it is shown its own lines and `ai_consent_whats_new_v3` ("Said more clearly…")
  once. A yes at 2 is shown version 2's lines and the pictures what's-new, which now ends by
  saying the AI already reads the text of those websites.
- **Not now on what's new is kept per person.** `POST /v1/me/ai-consent/upgrade-seen {version}` keeps the person's
  Not now for the current version on its own key beside their consent record (never in it, so it can't race a yes or a withdrawal, and never moves the record's expiry), so `upgrade` isn't served
  again on any device; the yes at its earlier version still counts. A version other than the current one is refused
  (409), so an old screen's Not now never hides a newer what's new; with no yes still given, or one already at the
  current version, nothing is kept. Allow is still the only way to move the yes. The apps keep no Not now of their own.
- **Version 5, Coach's approved reads.** Version 5's line on what's sent names what connected apps return to Coach
  for the reads the person approves, beside what they return to a taf while it works. Each such read was already
  asked for on its own, with the app and the read named, so nothing more is sent. A yes at 4 still counts and still
  allows pictures. It is shown its own lines and `ai_consent_whats_new_v4` ("Said more clearly…") once, with Allow
  (moves the yes to 5) and Not now (keeps it at 4). A yes at 2 or 3 is shown its own what's-new, then version 5's.
- **What's new, drawn by the app.** Android draws a served `upgrade` once: at launch, over a yes tafs cloud still
  counts, the sheet shows `whats_new`, then the upgrade's `lines`, with Allow (sends the current `version`) and Not now
  (no yes is sent; the yes stays, and the app sends `POST /v1/me/ai-consent/upgrade-seen {version}`, so tafs cloud
  keeps it for the person and serves no `upgrade` for that version again; not kept, it shows once more at the next
  launch). An `upgrade` missing its what's new or lines isn't drawn. iPhone, iPad, Mac, Windows and Linux follow; until then they show the yes as
  given, as tafs cloud expects of an app that doesn't draw it.
- **The account's picture yes.** The first yes at 3 from someone who manages its tafs is kept beside the account's
  first yes (`accountPicturesYes`). It counts while that person's yes is at 3 and they're on the account; otherwise
  the next yes at 3 a manager gives takes its place. Its holder is among the people a manager's read checks against
  the account's (at most every 10 minutes), even one who consents for no taf, so one who leaves stops it. A browser
  connection that sends pictures (`look` on its grant in
  planque's hosted browser, `shots` in the owner's Chrome, whose screenshots the AI may also see) is approved only
  while it holds. Otherwise Approve answers `failed: …` with `look_not_consented`, and nothing is signed. planque
  pictures only under a signed grant that carries one, behind its own switch.
- **planque reads it too** (`GET /v1/planque/pictures/{tenant}`, [api.md](api.md)), because consent's "Not now"
  must leave the owner's Chrome working without screenshots. planque reads it before it words a grant in the owner's
  Chrome, and sets `shots` only when it holds, so a Not-now account gets the no-screenshots words and a connection that
  works. It reads it again before each step that would picture, so a Withdraw stops the next one on a grant already
  approved. The answer is `{pictures}` alone. It opens only with planque's own key (tafs cloud's secret part
  `planque_pictures`, one key or two while planque moves to a new one), which no other route takes. No key set is 503
  and a wrong one 401, and planque reads both, and anything it can't read, as no.
  **Moving to a new key:** tafs cloud reads its secret once per container, so a key added to the part counts only once
  tafs cloud has restarted (a deploy, or its containers recycling). Add the new key beside the old one, restart tafs cloud,
  move planque to it, and only then drop the old one from the part.
- **Withdraw** in Account: from then on, nothing they write reaches the model until they allow it again. A run
  already going finishes its current turn.
- **Kept, never deleted.** A withdrawal marks the record (`withdrawn_at`) and keeps it. A new yes keeps each
  earlier one with when it was withdrawn (the newest 50), so tafs cloud can show who allowed what, for which
  version, and from when to when.
- **Runs with no person in the moment** (a schedule's firing, a door's message, an app's event, a held one
  released, a hand-off, a retry, a task Coach hands a taf, a run going on after KIFF's alert) take one person's
  consent per taf (`runtime/src/cloud/consent.ts`; whose is the rule below, in one function, `tafConsentOf`):
  - **Whose:** the taf's maker, recorded when it's made. A taf from before takes the account's first yes from
    someone who manages its tafs (`cards.manage`). Someone who manages it can take it over with their own
    consent (`POST /v1/tafs/{id}/ai-consent`).
  - **Without it** (no one's on record, or that person's isn't given: withdrawn, or to older words), the run
    starts nothing, and tafs cloud pauses the taf: its schedules are switched off, the one start it can't gate,
    and the taf says why (`consent_paused {why, words}`). Nothing is halted or cancelled: a person's own chat,
    steer and Run now go on, on their own consent. Coach is never paused: its runs come from a person's routes. A door's message or an app's event waits, as for
    credits, and is said unanswered after 48 hours. A hand-off and a retry wait for their sweep; a run waiting
    after KIFF's alert stays paused; Coach is told the taf is paused.
  - **Someone who leaves:** a person KIFF no longer lists as active on the account (removed or suspended)
    consents for no one. KIFF says nothing when someone leaves, and the sweep has no session, so a manager's read
    of Home checks the consenting people against KIFF's list (`GET /v1/tenant/members`), at most every 10 minutes
    per account. Their tafs are paused (`left`) until someone who manages tafs takes them over; someone back on the
    account is cleared.
  - **Back:** a yes, or a take-over, resumes the taf at once, and what waited starts. The consent sweep does the
    same for every account, once at each deploy (`infra/aws.sh`, `{"sweep":"consent"}`) and every 5 minutes after, so a withdrawal or new words pause a taf whose schedule would
    otherwise fire. A yes never turns on the schedule of a taf its owner paused, and the owner's resume is refused
    (409) while the consent is missing. An app's event answering a run that waits on it is gated too: refused,
    the event is kept, as when nothing waits yet.
- **The words are tafs cloud's** (`ai_consent_*` in `runtime/src/cloud/words/`); the apps draw them as sent.

Routes: `GET`, `POST {version}` and `DELETE /v1/me/ai-consent` ([api.md](api.md#the-account)).

## Roles and what a person may do

KIFF gives each person a role on the account, and a set of capabilities that the app
and tafs cloud check:

| Capability | What it allows in tafs |
|---|---|
| `cards.manage` | Start, change, pause and remove tafs; give a Card extra room |
| `holds.answer` | Answer held calls, get alerts for them, continue a paused run |
| `members.manage` | Make and change groups; use Coach, by default |
| `billing.manage` | Add tasks, and answer members' requests for them |
| `account.delete` | Delete the account |

What a person may do with each taf is KIFF's answer too (`GET /v1/me/access`): **use**
it, **oversee** it, or **manage** it. The app lists only the tafs a person may use or
oversee, and shows controls only where they manage the taf. An editor manages only the
tafs they made, which the role alone can't say, so tafs cloud asks KIFF for that taf
(`needTaf`). Only someone who manages a taf sees its doors' conversations and knocks.

The app offers only what the person's capabilities allow (`AppModel.allows`): no answer
buttons on a held call without `holds.answer` ([approvals.md](approvals.md#answering)),
and no **Delete account** without `account.delete`. An account from before roles, which
KIFF sends with no capabilities, keeps everything.

**Which account:** the account's name is always in sight: beside Settings on an iPad and
beside the mascot on an iPhone (`AppModel.accountLabel`). Someone on more than one
account signs out from Account, then signs in to the account they want. There is one
account on this phone at a time; sessions for several accounts are not kept side by side.
Account's Version shows the build and version, such as **25 (1.0)**.

Chats are each person's own. Nobody else on the account reads them, not an admin and not
the account's owner.

## People, groups and sharing

**People and groups**, in Settings (`PeopleGroupsView`): the account's groups, each with
its people and the tafs it uses. A group's manager sees the group's work on those tafs;
its members use them. Making a group, renaming it, adding or removing someone, and
making them its manager are each signed behind Face ID. Adding someone, or changing their
role, gives them the group's tafs, so the approval key signs it, as sharing a taf; taking
someone out, and the group itself, are the current key's.

**Share** on a taf's page (`ShareTafSheet`), for whoever manages it, is two steps: who
uses it (a group, or one person), then what that means for them, then one Face ID for
all of it.

**Overview** (`OverviewView`) is today across the tafs the person uses or oversees: what
needs them, and a line per taf with what it does now, its Card as its page says it, and its
last result. Who uses the taf shows only to whoever manages it. A last run that started and then stopped on an error shows
tafs cloud's reason as its last result (its report has no words), on Android, Windows and Linux; never only when it ran.

## Credits and plans

**Credits are the account's balance.** Each run uses the AI it used, in whole credits, and the
plan says how many credits the account has. There are no tasks, no AI bound with its Go on, and
no free trial: an account pays from its first day, and before a plan starts nothing that uses credits
runs. Plans and billing are KIFF's. tafs cloud writes every line the apps show about them
(`runtime/src/cloud/credits.ts`), and the apps draw the words as they are.

### Credits

**What a run uses:** the AI it used, in whole credits, rounded up once per run. KIFF works
them out from what kiff/agents records for the run, so every screen gives the same number. A run
counts once, when it ends, in the period it ends in, so a run that waits on an approval counts
when it ends. A run that used no AI (refused before it began) isn't listed.

**What isn't counted:**
- Coach, as far as it's included: enough to set up about 4 new jobs a month (`coach`). Past it, Coach's runs count, and
  show as their own row;
- a trial of a new version, which sends nothing (`trial`);
- a run that failed on our side: it couldn't start, or kiff/agents or the model failed it
  (`failed`). A run carried on after it stopped on our side counts once: what the stopped
  attempt used isn't counted.

A call KIFF refused, or one held and then refused, doesn't change its run's credits: the run's
AI was used.

**The reads** (tafs cloud), every line in tafs cloud's words. The period's days are its first and
last as KIFF bounds it (UTC): the start's date, and the day before the end's date. The apps draw
the words as they are and derive nothing from the numbers but their order. `GET /v1/usage/credits`
is the period:

```json
{
  "period": { "start": "2026-11-01T00:00:00Z", "end": "2026-12-01T00:00:00Z", "current": true },
  "credits": 1240,
  "runs": 61,
  "words": "This period: 1,240 credits used · ends on 30 Nov",
  "tafs": [
    { "taf": "taf-3f9a1c0b7d2e4a6f8b91", "credits": 820, "runs": 41, "words": "Refunds · 820 credits · 41 runs",
      "pace": "At this pace, about 1,300 this month" },
    { "taf": "taf-0b7c2e9d4a1f6e3b8c50", "credits": 374, "runs": 18, "words": "Chargebacks · 374 credits · 18 runs" }
  ],
  "coach": { "credits": 46, "runs": 2, "words": "Coach, past what's included · 46 credits · 2 runs" },
  "not_counted": {
    "runs": 12,
    "words": "Not counted: 12 runs",
    "lines": [
      { "why": "coach", "runs": 7, "words": "Coach, included · 7 runs" },
      { "why": "trial", "runs": 3, "words": "Trials of a new version · 3 runs" },
      { "why": "failed", "runs": 2, "words": "Failed on our side · 2 runs" }
    ]
  },
  "note": "Each run counts once, when it ends, in whole credits."
}
```

The period before reads "Last period: 980 credits used · 1 Oct to 31 Oct", and one with nothing
used "This period: no credits used yet · ends on 30 Nov". `GET /v1/usage/credits/tafs/{id}` is one
taf's runs, newest first:

```json
{
  "period": { "start": "2026-11-01T00:00:00Z", "end": "2026-12-01T00:00:00Z", "current": true },
  "taf": "taf-3f9a1c0b7d2e4a6f8b91",
  "credits": 820,
  "runs": 41,
  "words": "Refunds · 820 credits · 41 runs this period",
  "items": [
    { "run": "4f0c2a9e…", "at": "2026-11-07T08:00:41Z", "credits": 6, "counted": true, "why": null,
      "words": "Its schedule · 6 credits", "opens": true },
    { "run": "b71d03c5…", "at": "2026-11-06T17:12:09Z", "credits": 15, "counted": true, "why": null,
      "words": "From its chat · 15 credits", "opens": true },
    { "run": "0a9e77d1…", "at": "2026-11-05T10:31:55Z", "credits": 0, "counted": false, "why": "trial",
      "words": "A trial of a new version · not counted", "opens": false }
  ],
  "next": "MjAyNi0xMS0wNVQxMDozMTo1NVp8MGE5ZTc3ZDE"
}
```

**A taf's pace:** in this period's view, a taf's row gets a second line, `pace` ("At this pace,
about 1,300 this month"), once its own counted runs cover 7 days: its credits as KIFF counts them
over the last 30 days (or since it started), × 30 / the days they cover, rounded. It's read from
KIFF's runs for that taf with the person's session, the same computation as a taf's estimate
([api.md](api.md#a-tafs-estimate)), and left out when they can't be read within a second and a
half, so the panel never waits on it. The period before has none. Neither app draws it yet: both
follow, drawing it under the row as given; until then the key is ignored.

`taf` is the taf's id, as `GET /v1/tafs` gives it (`taf-` and 20 hex digits, which is its id on
kiff/agents too), never the name of its agent in KIFF. `run` is the run's id on kiff/agents, the
one its request opens by. Where a run came from is said as the request view says it: "Its
schedule", "From its chat", "By email", "Handed by Coach", "Retried by tafs", "After a purchase",
"Run now". "Run now" is only for a run nothing else names.

**The Credits panel** in Plan & usage, below the balance: the period's `words`, each taf's row,
Coach's row when there is one, then `not_counted` and `note`. **Last period** and **This period**
switch between the two at the top of the panel (a segmented picker on iPhone and iPad, a link on
Android), above the Export rows, which name periods too. The period's numbers are the account's, but a taf the person doesn't use or
oversee isn't named: it goes on the one row with `taf: null`, "Other tafs" (or "Removed tafs" when
that's all it holds), which doesn't open. A taf's list holds the person's own runs, and everyone's
on a taf they manage. A taf's row opens its runs (the second read), 50 at a time with **More
runs**, and a run's row opens its request while `opens` is true; otherwise it doesn't open. A 404
from a tafs cloud from before credits shows no panel, and a 503 shows tafs cloud's `words`. On
Android, `CreditsPanel` and `CreditsRunsSheet` (`readCredits`, `openTafCredits`, `moreTafCredits`
and `openCreditsRun` in `AppModel`); on iPhone and iPad, `CreditsViews.swift`
([ios-app.md](ios-app.md)).

**Settled since the first version:**
- **Runs are the unit** of a taf's row and its list, since a run is what credits count.
- **Every run's row carries its `run`**, a chat's included, and opens its request (what it did,
  step by step, with its Record entries) while kiff/agents keeps it.
- **`previous` is the only other period.** A list of periods can come with billing.

### The balance

**The plans,** each KIFF's:
- **Solo**, one person, billed by Apple or Google: the plan's included credits for the period, then
  the credits in its packs, which never expire. When both are used, the tafs wait for the next
  period, or for a pack.
- **Company**, seats billed by KIFF (KIFF's `team`): each seat's included credits, pooled for the
  period, then credits beyond them on the period's invoice, up to the account's **spend limit**.
  At the limit, the tafs wait until someone who manages billing raises it.
- **An agreement**, a plan arranged with KIFF (KIFF's `company`), and **internal**: no limit.
- **Prices:** [kiff.dev/tafs](https://kiff.dev/tafs) and [kiff.dev/pricing](https://kiff.dev/pricing).
  The apps show the store's own price for what they sell. There's no free trial on any plan.
- **No plan:** no taf runs. A person can sign in, look around, and ask Coach what tafs do. Coach
  answers within a small allowance per account, which KIFF pays for, and has none of its tools, so
  it sets nothing up ([Under the hood](#under-the-hood)).

**While the tafs wait:**
- **No new run starts:** a chat, Run now, a schedule's firing, a follow-up a taf set for itself,
  an app's event, a door's message, or Coach past what's included. A chat and Run now answer with
  words that say why.
- **A run already going finishes,** and what it uses counts as any run's does. On Company it goes
  on the invoice past the limit. On Solo it isn't charged past the balance: KIFF records it as free
  overshoot, so the period's numbers still add up.
- **For up to a minute** after the balance is used, a run can still start, since kiff/agents keeps
  KIFF's answer that long ([Under the hood](#under-the-hood)). That and the runs already going are
  the only ways past the balance.
- **A schedule's firing starts no run** (`skipped_credits`). What its check found waits for the
  next firing that runs, as after a run that failed before its first turn. It isn't a failure, so
  the schedule's `failing` doesn't move, and no "keeps failing" alert is sent.
- **A follow-up a taf set for itself** that comes due meanwhile doesn't run, and won't try again.
  Its taf's screen says so, and the people who answer its holds are told, as for a follow-up that
  couldn't start.
- **A door's message, or an app's event,** is kept for 48 hours, the door's replay window, and runs
  when the tafs go on, oldest first. The door sends nothing by itself meanwhile: no words go out in
  the business's name. One still waiting after 48 hours doesn't run, and the taf's screen says it
  went unanswered (`runtime/src/cloud/doors/hold.ts`):
  - **Kept:** a key's message refused for credits (kiff/agents' 409 `credits_used_up`,
    `limit_reached` or `no_plan`) answers its door's webhook `{"outcome": "held"}`, and an app's
    event answers 202 `{"outcome": "held"}`. Each is kept on its own, under its taf's list, in the
    order it came; an event delivered again is kept once. One that comes while any of its taf's
    wait goes behind them, even once the tafs go on. A refusal for anything else is the
    provider's to send again, as before.
  - **Run:** the sweep, and each new arrival, tries the account's kept items oldest first, across
    its tafs, until kiff/agents refuses for credits again. Each runs as it would have: a message in
    its sender's chat, answered by its door once the run ends; an event as its wake's run. One
    whose door closed, whose sender was unpaired, or whose event is no longer approved meanwhile
    is dropped, unsaid: the owner chose that.
  - **Unanswered after 48 hours:** its door's stop on the taf's dial (`GET /v1/tafs/{id}/knob`),
    or its event's, adds "· 1 message went unanswered while your tafs waited for credits"
    ("2 messages", "1 event"…) for 7 days, in tafs cloud's words, so no app change. The people who
    answer the taf's holds are told once, by push, titled with the taf's name and collapsed by taf:
    "A message by email from Ben went unanswered: your tafs waited for credits.", "An event from
    HubSpot · new deal went unanswered: …", or, for several at once, "1 message and 2 events went
    unanswered: …". It opens the taf.
  - **While halted:** a message or event that comes while its taf, or the whole account, is halted
    (kiff/agents' 409 `halted`) is kept the same way, never left to the provider's retries, and runs
    once the halt is resumed, oldest first; a halt is never counted as a try. A proven sender who
    isn't paired runs too, while the door still answers any proven sender. One still waiting after
    48 hours is said unanswered as a halt, never as credits: "· 1 message went unanswered while
    halted" on the dial, and "A message by email from Ben went unanswered while halted." by push
    (the taf's halt read when it's said).
  - **Also unanswered:** one kiff/agents refuses 3 times for anything but credits or a halt (a 4xx),
    so it doesn't hold its taf's later ones for two days; a server error isn't counted. And one past the
    200 a taf keeps: told once an hour for the taf, not once a message.
- **Coach within what's included doesn't wait** while a plan runs. Past it, Coach waits as the tafs do.

**Warnings,** each once a period, by push to the people who manage billing (`billing.manage`) and
in Plan & usage: at 80% and at 100%. On Solo that's of the period's included credits and packs, on
Company of the spend limit.
- **The push's tap** opens Plan & usage (`open: "usage"`).
- **Its one action** depends on the account's kind, which KIFF sends as the warning's third reason
  (`reasons: [pct, why, kind]`, why being `""` at 80%):
  - on Solo, "Add a pack" (category `credits_pack`, `action_open: "packs"`);
  - on Company, "Raise the limit" (category `credits_limit`, `action_open: "limit"`).
- **What the phone does:** iPhone registers each category with its action, in its own words.
  Android reads `action_open` from the data message, and draws the button with `action_label`, the
  action's words in the person's language (`push_action_pack`, `push_action_limit`). No label, no
  button.
- **It only opens the screen:** nothing is bought or raised from the alert, and it carries no amount
  or price. That happens on the screen, as above.
- **A kind KIFF doesn't send, or one tafs doesn't know,** offers the tap only.

### The export

Plan & usage's "Export" downloads the period's credits as a spreadsheet file (`GET /v1/usage/credits.csv`), for whoever
manages billing:
- **Rows:** one per day and taf, in the account's time zone: the date, the taf's name and id, its credits and runs.
  Coach's runs are a row of their own. As on the screen, a taf is named only to someone who uses or oversees it: a
  day's runs on any other taf are one "Other tafs" row with no id, and those on tafs removed since are "Removed tafs".
- **The same figures the screen shows:** counted runs only.
- **Nothing more:** no run's content, inputs or customers, and nobody who started a run. KIFF keeps members' emails, not
  names, so there's no member column.
- **Periods:** this one or the one before, as on the screen.
- **Who sees it:** `GET /v1/usage/credits` carries `export: {label, periods: [{period: "current" | "previous", label}]}`
  only for someone the export answers (`billing.manage`), in their language. The apps draw a row per period from it,
  so nobody else sees a button the route would refuse.
- **Safe to open:** a name that a spreadsheet would read as a formula is written as text.

**Raising the spend limit** (Company): KIFF's `PUT /v1/me/usage/limit` with
`{"raise": true, "from_cents": …}`, where `from_cents` is the limit it raises from, as the balance
read gave it (`raise.from_cents`).
- **Who:** someone who manages billing. KIFF checks `billing.manage` itself: `raise` in the read
  is only what the app offers.
- **Signed** by the phone's device key (`KIFF-Device-Signature`), behind Face ID or a fingerprint,
  as Go on was. The signature covers the account and the body, so it names the limit it raises
  from. A replayed signature is refused. So is a raise from a limit that has changed meanwhile
  (409 `limit_changed`), so two admins at once, or a stale screen, add one step, not two.
- **One step** each time, KIFF's: the size of the plan's default limit. The limit stays for the
  periods after, until it's lowered (on kiff.dev, with company billing). From the phone it goes up
  to 10 steps above the default. Past that, KIFF refuses (409 `limit_ceiling`), and the words say
  to contact KIFF.
- It answers the new limit (`{"limit_cents": …}`), and the tafs go on at once. Anyone else is told
  that an admin of the account can raise it, by role, never by email.
- **A refused raise** answers `{error, message}`, plus `limit_cents`, the limit now, on a 409:
  `error` is the code (`limit_changed`, `limit_ceiling`, `no_spend_limit`), and `message` is KIFF's
  words, which the app shows as they are.

**Asking an admin.** Someone who can't raise the limit or buy a pack asks an admin, with a reason,
through KIFF's requests, which keep their routes (`/v1/me/pack-requests`):
- **On Company, for a raise:** `{"kind": "raise", "reason": …}`, with no `pack`.
- **On Solo, for a pack,** as before: `{"pack": …, "reason": …}`, where a missing `kind` means
  `pack`. That's someone without `billing.manage`, such as an approver, who takes no seat.
- **Each request comes back with its `kind`,** and a raise's has no `pack`.
- **The answers:** the admins are alerted. A raise answers every open request for one, and a pack
  bought for a request answers it. An admin can decline one with a note, signed, as before. The
  person who asked can take theirs back.

### The balance read

`GET /v1/usage/balance` (tafs cloud) is the balance now, in tafs cloud's words, for Plan & usage,
Settings' Plan card and Home. The words carry the account's own figures, such as credits left and
the spend limit, which the samples here leave out:

```json
{
  "balance": {
    "state": "warning",
    "why": null,
    "meter_pct": 80,
    "words": "Company · 4 seats · 80% of the spend limit used",
    "detail": "The plan's included credits are used. Beyond them, credits go on this period's invoice.",
    "warning": "80% of the spend limit is used. At the limit, your tafs wait until an admin raises it.",
    "raise": { "words": "Raise the spend limit by one step", "from_cents": 12345, "currency": "EUR" },
    "buy": null
  },
  "plan_line": "Company · 4 seats · 80% of the spend limit used",
  "plan_tone": "warning",
  "home_line": "80% of the spend limit is used"
}
```

- `state` is `ok`, `warning` (from 80%; on Solo, 80% of the plan's own credits this period) or `waiting`. While it's `waiting`, `why` is
  `credits_used_up` (Solo: the period's credits and the packs), `limit_reached` (Company: the spend
  limit) or `no_plan`. Otherwise it's `null`.
- `meter_pct` is how much is used, 0 to 100, for a bar. On Solo, it's of the plan's own included
  credits this period, never with the packs, so the bar and "{pct} of this period's credits are used" agree with the
  line beside them. On Company, it's of the included credits until they're used, then of the spend
  limit. It's `null` where nothing bounds it: an agreement, internal, or no plan.
- `words` is the balance's line, and `detail` its second line, or `null`. On Solo, `words` names the
  plan bought, untranslated (Solo, Solo Plus or Solo Max by KIFF's `tier`, or "Your plan" when KIFF
  gives none this knows), with that plan's own credits left this period: KIFF's `left` minus
  `packs_left`. `detail` is the packs' credits on their own, "{credits} in packs, which never
  expire", and any credits a run used past the balance, which aren't charged. `plan_line` names the
  same plan and credits. On Company, it's what comes after the included credits: up to the spend limit, on this
  period's invoice.
- `warning` is `null` below 80%. From 80%, and while waiting, it says what happens next and who can
  change it. On Solo with packs held, it says the packs carry the tafs on after the plan's credits
  (`cr_solo_warn_have_packs`), never that they wait or that a pack would.
- `raise` is `{words, from_cents, currency}` only for someone who may raise the spend limit (Company,
  `billing.manage`), else `null`. `from_cents` is the limit now, which the raise sends back, in `currency`'s
  smallest unit; `currency` is ISO 4217, the one tafs cloud words every amount in. An app that shows the limit
  now formats `from_cents` in `currency` with its own formatter, in the app's language: never a currency it
  assumes, and never words of tafs cloud's for that figure. The decimals are ISO 4217's, from the apps' shared
  table `vectors/currency-digits.json` (2 unless ISO says 0, 3 or 4; tafs cloud's `buying.ts` agrees on every
  code), never the platform's display digits, which for some currencies (IQD in Android's CLDR data) have fewer
  places than ISO. A code the table gives no digits (XAU, XDR, XTS and the like) or doesn't list shows no limit;
  a listed code a phone's own currency data lacks (XCG, ZWG on an older Android) shows as the amount and its code.
- `buy` is `null`, or `{solo, packs, tiers, first_month, coach}`: what the app may offer this person
  (`billing.manage`) in the store. `solo` is set on an account with no plan billed, and `packs`
  while Solo runs. The products and their store ids come from KIFF's usage read (`store`).
  - `tiers` is KIFF's `can_buy.tiers`, passed through as it is: Solo Plus and Solo Max may be
    bought from no plan, or changed to in the store that bills the plan. KIFF sets it while
    `solo_tiers` is on, on no plan or Solo, for someone who manages billing. Whether a store-billed
    plan can be changed in the app is KIFF's per-row `change` and replacement mode, which it sends
    only while that store's `tier_changes_*` switch is on. Anything but KIFF's `true`, or a KIFF
    from before tiers, is `false`; the tiers alone still make `buy` an offer.
    [contracts/tafs-balance-buy-tiers.json](../contracts/tafs-balance-buy-tiers.json) pins it.
  - `first_month` is the First month pack, which an account buys once. It's offered only while
    Solo runs, among the packs, as `{ready: true, words: null}`. It's `null` otherwise: before a
    plan (a pack can't be bought then, and a lone pack with no button only read as an upsell),
    once bought, or when KIFF lists none. Its row is the entry of KIFF's `store.packs[]` marked
    `once`, which KIFF drops once the account has bought it. (`ready` false with `words` came
    from tafs cloud before 10 Nov 2026; apps still read it as before.)
  - `coach` says what Solo gives, in the person's language, for the app to show under the Solo
    offer: "Solo gives you 500 credits every month for your tafs' runs; a quiet check uses none,
    and they don't carry over to the next month. Coach is included: enough to set up about 4 new
    jobs a month. Past that, Coach's help uses your credits. Packs are only for when a month runs
    out, and they never expire." The credits are KIFF's own figure (`soloIncluded`): a Solo
    account's `included`, or, before a plan, where KIFF says 0, KIFF's catalog figure
    (`SOLO_INCLUDED_CREDITS`, 500, KIFF's `meter.SoloIncludedCredits`), so the offer never reads
    "0 credits". About 4 jobs is Coach's included set-up as kiff.dev/tafs and /pricing say it
    (`COACH_JOBS_A_MONTH`); a test holds every language to it. Both apps draw the line as sent, so
    a change to it needs no build.
  - On a larger tier of Solo, `coach` names it (`coachLine`, from KIFF's balance `tier`): "Solo Plus
    gives you 3,000 credits every month…" (`cr_buy_coach_tier`), with the plan's name the same in
    every language. On a Solo account whose tier KIFF doesn't give, or gives as one tafs cloud
    doesn't know, it says "Your plan gives you…" (`cr_buy_coach_plan`), so a larger tier is never
    called Solo. Before a plan, on another kind, and on Solo's own month it's Solo's line, as above.
- `credits_panel` is whether Plan & usage shows the Credits panel. It's false only with no plan
  and no run this period or the last, the two periods the panel shows: an account just made has
  nothing there. If last period can't be read, it's true. An app that predates the flag shows
  the panel.
- `plan_line` is Settings' Plan card, such as "Solo · 83% of this period's credits used",
  "Company · 4 seats · 62% of the included credits used", "Company · waiting: the spend limit is
  reached", or "No plan · choose one to start". `plan_tone` is `ok`, `warning` or `waiting`, for
  its colour.
- `home_line` is Home's one line about the plan, or `null` when the plan doesn't need the person:
  it's set from 80%, while waiting, and with no plan.
- It's the same on every refresh, whichever period the Credits panel shows. A 503 with `words` says
  KIFF can't be read, as the credits reads do. A 404 from a tafs cloud from before this shows no
  balance, and the Credits panel stays.

**Waiting, in words** (samples):
- Solo: "Your tafs are waiting: this period's credits are used, and none are left in packs. A pack
  lets them go on, or they go on when the period starts again on 1 Dec." It never says "your packs" to someone who may
  never have bought one: KIFF's balance can't tell.
- Company, to someone who may raise it: "Your tafs are waiting: the spend limit is reached. Raise it
  to let them go on, or they go on when the period starts again on 1 Dec."
- Company, to anyone else: "Your tafs are waiting: the spend limit is reached. An admin of this
  account can raise it."
- No plan: "Choose a plan to start your tafs."

**A run that waits:** a chat, or Run now, answers 409, before any stream opens, with
`{error, code, words}`. `code` is `credits_used_up`, `limit_reached` or `no_plan`, and `words` is as
above. The app shows the words. Builds from before this show `words` as for any refusal.

A message to Coach can also answer `making_paused`: the day's ceiling for making tafs, which KIFF pays for. It's
neither credits nor a plan, so its words name none, only the hour it goes on ([api.md](api.md)).

### In the apps

- **Plan & usage** opens on the balance: `words`, `detail`, a bar at `meter_pct` (none when it's
  `null`), the `warning`, then **Raise the limit** where `raise` is set, and Solo or packs where
  `buy` says. The Credits panel follows, where `credits_panel` is true.
- **Raise the limit** asks once, then the device key signs KIFF's request, with `raise.from_cents`,
  behind Face ID or a fingerprint, as Go on did. While the phone can't approve, its state stands in
  the button's place ([approvals.md](approvals.md#set-up-approvals-on-this-device)).
  - After it, the balance is read again, with the button busy until then.
  - If that read fails, the screen says "Your tafs can go on. This period's credits couldn't be
    read since." and offers **Read it again**, which signs nothing. No other raise is offered until
    the balance has been read.
  - A `limit_changed` refusal reads the balance again too, and offers the raise from the new limit.
  - **The limit now** shows above the button, "The spend limit is €1,200 now." (`usage.raise_limit.from`), formatted by the
    app in its own language from `from_cents` in `raise.currency`, at that currency's own decimals (2 for EUR, 0 for JPY).
    With no `currency` (a tafs cloud from before it), or one the shared table gives no digits or doesn't list, there's no
    line, never an assumed currency or digits (Android: `BalanceRaise.limitNow`, checked against the table by
    `Iso4217VectorTest`).
  - **No line, no Raise** (Android; Windows and Linux already): without the limit now drawn, "The limit can't be raised from
    here right now." (`card.limit_can_not_raised_right`) stands in the button's place, on Plan & usage and on a request for
    a raise, and nothing is signed: the raise names only a limit the screen showed (`BalanceRaise.signedFrom`). A request
    for a raise draws the limit now beside its Raise too.
- **Settings' Plan card** shows `plan_line` in `plan_tone`'s colour, and opens Plan & usage.
  **Home** shows `home_line` when it's set. Both are read with each refresh.
- **A chat or Run now refused** for credits shows its `words`, with no button, except a chat
  refused for `no_plan` (Coach's included). On Android, its `words` stay as a prompt above the box,
  with **Choose a plan** (Plan & usage; from Coach, Coach closes on the way) and **Not now**, until
  the person taps either, which puts it away, or sends again (kiff/tafs#2190). The owner's words go back in the box, as for
  every credits refusal. The words are tafs cloud's; the app adds only the two buttons, and names no plan: Solo's line
  stays under Solo in Plan & usage, beside Plus and Max. iOS does the same (`PlanPrompt`, `AppModel.planPrompt`, `setupPlanPrompt`), in a taf's chat and Coach's.
- **Asking an admin** stays where it was (`AskAdminView` on iPhone and iPad, `TaskRequests` on
  Android): for a raise on Company, and for a pack on Solo. An admin answers a request for a raise
  with the raise, and one for a pack by buying it for that request. Decline stays signed (on
  Android, `tafs.decline-request.v1|{tenant}|{request}`). The request's lines are the apps' own,
  the same on both:
  - "You asked an admin to raise the spend limit." or "You asked an admin for a pack.";
  - "An admin raised the spend limit." or "An admin added a pack.";
  - "An admin declined: {note}";
  - "Your request ended with the period."
- **KIFF's usage read** (`GET /v1/me/usage`): the apps read only `store`, `billing`, `requests`
  and `period` from it now.
  - `store.packs[]` gain `credits`, and requests gain `kind`.
  - Every other field stays through phase 2, inert, so builds already installed decode it: `tasks`
    counts nothing and has no limit, the trial's fields say no trial runs, and Go on changes
    nothing.
  - tafs cloud's `GET /v1/usage/ai` keeps answering, inert: nothing used, never waiting, and no Go
    on.
  - These go in a later cleanup, once phase 2's apps are out on both stores.
- **Gone from the apps,** outright: the tasks parts (the tasks, packs of tasks, and the tasks the
  tafs counted), AI use and Go on, and the trial's screens and words. Phase 2's builds ship after
  the server side, when the tasks count nothing.
- **The same on both apps:**
  1. A failed refresh shows tafs cloud's `words`, never silence.
  2. A run's time is a short time, as Android shows it.
  3. The last period is read again on each refresh, never kept for good.
  4. Sample mode shows credits on both apps: it's the demo.

**Buying in the app** (`Purchases`), through the App Store and Google Play only:
- **Solo**, a monthly subscription, offered where `buy.solo` is set. Its screen shows the store's
  price and every term: the period, that it renews until cancelled, how to cancel, and the Terms
  and Privacy Policy.
- **Packs of credits**, which never expire, offered where `buy.packs` is set, which is only while
  Solo runs. Both apps sell them, through Google Play or the App Store.
- **The First month pack**, bought once per account, shown first among the packs where
  `buy.first_month` is set, which is only while Solo runs. It's on Google Play only: KIFF lists it
  with no App Store product, so iPhone and iPad don't show it.
- **The products and their store ids** come from KIFF's usage read (`store`), with each pack's
  `credits`.
- **Each purchase goes to KIFF** for this account (Apple's signed transaction, or Google's purchase
  token) before the store is told it's done. KIFF checks it with Apple or Google, and counts each
  transaction once, so a replayed receipt adds nothing. One KIFF didn't record before the app
  closed is sent at the next launch. **Restore** brings back the store account's purchases.
- **Manage** opens the store's own subscriptions page. The app never links to buying outside the
  store. An account moved from Solo to Company is billed by KIFF. The app says when the Solo bought
  in a store still renews, and offers to cancel it there.
- **Solo Plus and Solo Max** (`store.plans`, `store.plans_words`,
  [contracts/kiff-usage-plans.json](../contracts/kiff-usage-plans.json)): Plan & usage lists KIFF's
  plans only when KIFF sends more than Solo and marks exactly one as the account's (`current`), so
  nothing shows while the `solo_tiers` switch is off.
  - Each plan is drawn in KIFF's `name` and `line`, with the current one marked as KIFF marks it,
    and KIFF's `no_rollover` line below. The app never decides the plan.
  - **iPhone and iPad buy a plan first-hand, from no plan.** Where Solo is offered, tafs cloud's
    balance offers the tiers (`buy.tiers`, KIFF's `can_buy.tiers`, only its own `true`) and KIFF
    sells more than Solo (it lists its plans, marks none as the account's, and names an App Store
    product for each: `Store.offered`, `AppModel.plansOffered`), Solo's screen offers each plan in
    KIFF's name and line, at the App Store's price, with its own button and its terms naming the
    plan (`billing.plan_subscription_one_charged_your`); the purchase is recorded as Solo's is. Plus
    and Max are in Solo's subscription group, so an account already on a plan changes it on Apple's
    own page: on a plan the App Store bills, someone who manages billing gets **Manage**, Apple's own
    Subscriptions page, where a change between plans Apple sells beside Solo is made. KIFF's
    `change_note` is drawn beside each other plan there, and only there.
  - **Android buys Solo Plus and Solo Max through Google Play** (`AppModel.buyPlan`, `planBuyable`,
    the one rule the rows and the purchase both follow). A plan's row is its button, with Play's
    price, Play's terms (as under Solo's button) and the Terms of Use and Privacy Policy links, only
    while the balance offers the tiers (`buy.tiers`), to someone who manages billing, for a product
    Play lists now. The product is always the row's own `google_product`, bought for the account's
    `app_account_token` and sent to KIFF before Play is told, as every purchase.
    - **From no plan** KIFF lists the plans with none marked (`UsageStore.choices`): Plus and Max
      are bought first-hand. Solo stays Solo's own button, above.
    - **On a plan Google Play bills,** a change replaces the current subscription with
      `setOldPurchaseToken`, in KIFF's `google_replacement` read one to one (`Replacement.mode`):
      `charge_full_price` (a new paid period now) or `deferred` (at the next renewal). Any other
      word, or none, offers no change: never a default mode. The old token is the one Play lists
      for the current plan's product **and this account** (`obfuscatedAccountId`), never another
      KIFF account's on the same Google account; when Play lists none, the row says Play couldn't
      tell and nothing is bought.
    - **A deferred change** buys nothing now: the row shows KIFF's `change_note` and KIFF hears of
      it from Play. `current` stays KIFF's, read again after every purchase.
    - **Manage** stays: Play's own subscriptions page, and KIFF's `change_note` beside each other
      plan there (`changesPlanHere`). Someone who doesn't manage billing sees the list with no
      control. A row that doesn't read is left out, never the store, and KIFF's words go through
      `visible`. Tests: `PlansTest`, `TierBuyTest`.
  - KIFF sends `billed_elsewhere` for every plan a store bills, whichever app reads it, so neither
    phone draws it on a plan its own store bills: there, whoever manages billing gets **Manage** in
    its place (the App Store on iPhone and iPad, Google Play on Android), and nobody else is shown a
    line naming the app they're in. A plan the other store bills shows KIFF's `billed_elsewhere` and
    no control. The Mac shows the plans with no control at all.

### Under the hood

- **KIFF keeps the balance:**
  - each plan's included credits per seat;
  - the packs in credits, and what each run draws from them;
  - the period's credits, from each run's row;
  - Solo's free overshoot;
  - the spend limit, with its raises.

  Its credits read (`GET /v1/me/usage/credits`) gains the balance's figures, which tafs cloud puts
  in words. It alerts at the warnings, as it alerts for a held call.
- **KIFF answers before every run:** `GET /v1/me/credits/allowance`, with the agent's own key (a
  taf's, or Setup's for Coach). It answers `{"allowed": true}`, or `{"allowed": false, "why": …}`
  with `credits_used_up`, `limit_reached` or `no_plan`.
  - Setup's key gets Coach's rules.
  - On an account with no plan, Setup's runs are allowed within the no-plan allowance, once per
    account, which KIFF pays for. Past it, the answer is `no_plan`.
- **kiff/agents asks before every new run,** whatever started it, and refuses one that waits with
  the reason as its `code` (409).
  - **It keeps an allowed answer for up to a minute per account,** so a chat doesn't wait on KIFF
    each time. A refusal isn't kept, so a raise or a pack lets the tafs go on at once.
  - **A refusal is final for that start:** a firing is `skipped_credits`, and isn't tried again.
  - **When KIFF doesn't answer,** the start fails, as with any KIFF outage. The scheduler tries a
    firing again, up to 3 times within the hour, and a check's items wait for the next firing that
    runs. A chat answers 502.
- **tafs cloud reads the balance** with the person's session, and writes the words. It sends no AI
  bound with a chat any more.
- **Coach with no plan can set a taf up, and nothing works for real:** KIFF's gateway lets Coach's own connecting and
  drafting calls through, inside the free setup amount, and refuses every other call of an account with no plan
  (`plan_not_started`), reads included, before it reaches a tool. The plan is asked for at Start
  ([chat.md](chat.md#the-start-card)).
- **On the deploy:**
  - an account with no plan today (on a trial, or with none) has no plan, so its tafs wait;
  - our own test accounts get an internal agreement first;
  - Solo, Company, agreements and internal keep their plans, counted in credits;
  - packs of tasks aren't carried over.
- **Gone:**
  - kiff/agents' AI bound and its `ai_fair_use` refusal, and the bound tafs cloud sent with each
    chat;
  - KIFF's tasks: the refusal of a call past them, and packs of tasks;
  - the trial;
  - the old reads above, after their cleanup.

## The account's time zone

Every time the app shows is in the account's time zone (`AccountTime`), and a Card's day
ends at the account's midnight. When the device's zone differs, the app offers it once:
"Use Europe/Paris for times in tafs?". Yes sets it in KIFF with a signed call
(`PUT /v1/me/time-zone`, one Face ID). Not now is remembered for that zone and account.

**It never moves a taf's hours.** "Every evening at 8" is kept with the place it was said in:
the zone of the person's own message to Coach (`X-Time-Zone`), kept with that chat, then on the
taf's schedule (`time_zone`), which goes by it in winter and summer. A read never writes it, nor
does a change of this setting; the person changes the hours with Coach or under Starts when. The
hour is said with its place wherever it's agreed: "Every day at 20:00 · Central European Time".
With no zone from the app, or one tafs cloud doesn't know, it's the account's.

After KIFF confirms a chosen zone, the phone still calls `POST /v1/account/time-zone`, is answered,
then refreshes times and drops its cached Activity/run pages. Card names the account's zone.
tafs cloud never signs the person's KIFF change.

## Deleting the account

**Delete account** is shown only to someone whose role has `account.delete`. It is in
Settings → the account, set apart from everyday actions
(`DeleteAccountView`, App Store Review Guideline 5.1.1(v)). It says what goes, then,
behind Face ID:

1. tafs cloud erases what it and kiff/agents keep for the account
   (`POST /v1/account/delete`): every taf as removing it does, Coach included, then
   kiff/agents' account, then its own records.
2. The phone erases the account in planque, then in KIFF (`POST /v1/me/delete`), each
   signed, KIFF last.
3. The app signs out.

A step that fails stops the rest and says which; asking again goes on from there, since
every step is safe to repeat.

**From one signed intent.** The phone signs `tafs.delete-account.v2` once, with its approval
key (the tenant, the device, when it was made, when it expires, at most 10 minutes later, and a
nonce), and sends it to `POST /v1/account/delete` `{intent, signature}`. KIFF checks the
signature itself and accepts the deletion first, with the person's session, deleting nothing yet;
from KIFF's accept on, the account can't be used. planque then accepts on KIFF's word, in its
finish step. tafs cloud then erases its own, then planque's, then KIFF's, and
keeps the intent until all three are done: what fails is tried again every 5 minutes (backing
off to 6 hours) with no phone. There is no undo. [data.md](data.md#deleting-the-account-185) lists what
each step deletes.
