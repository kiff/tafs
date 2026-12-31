# A taf

A taf is an AI agent that does one job for the business. It runs on kiff/agents and
acts as one KIFF agent, which holds its Cards. This page covers what a taf is made of
and what the owner can do with one. Making and changing one is [coach.md](coach.md);
talking to one is [chat.md](chat.md).

Code: `runtime/src/jobs.ts`, `runtime/src/cloud/tafdef.ts`, `runtime/src/cloud/home.ts`,
`runtime/src/cloud/handler.ts` (`start`, `remove`, `view`, `notes`, `forget`, `callRefs`);
in the app, `TafDetailView`, `RecordView`, `HomeView`, `HomeSplitView` and the Runs,
Memory and Stopping sections of `AppModel`.

## Its job

A taf's job is its own, as Coach drafted it from the owner's words (kiff/tafs#476,
`ownJob` in `runtime/src/jobs.ts`): what it does in one line (`summary`), what each run is
asked to do (`kickoff`, the first instruction), how it works (`instructions`), and when it runs
(`cron`) with the read that lists its work, which each firing makes first (`check`), the one
date it's for (`once`), or that it works from its chat (`unscheduled`). Its record keeps them (`Taf.work`,
`summary`, `Taf.check`), under the job id `custom`, so its definition can be built again. Any job at all,
with whatever the account has connected, under a Card: nothing limits it to a template.

Three of the five jobs tafs began with are recipes now ([coach.md](coach.md#recipes)). Bill pay
and Access aren't: the apps they connect can't do their Card's work today (no payment app can pay,
and adding or removing people needs an admin connection most accounts can't make), so they're not
offered as recipes. All five stay as the starter jobs for the tafs that have one, each with its own instructions, kickoff
and default schedule:

| Job | What it does | Runs by default |
|---|---|---|
| Refunds | Answers refund requests and issues refunds and credits within the Card | every 30 minutes |
| Bill pay | Matches bills to purchase orders and pays approved bills within the Card | 09:00 on weekdays |
| Access | Grants and removes access for joiners and leavers within the Card | every hour |
| Deploys | Ships approved changes and rolls back failed ones within the Card | every 15 minutes |
| Chargebacks | Answers disputes with evidence, or accepts small ones, within the Card | every 4 hours |

Chargebacks sends a dispute's evidence to the bank with Stripe's `submit: true`. A call without it only saves the
evidence on the dispute, and the taf's report says a dispute's evidence was submitted only where its call carried
`submit: true` and came back done. Evidence saved, held for the owner or refused is said as that.

A job gives the taf its instructions, what each scheduled run is asked to do (its
kickoff) and, for a starter job, its default schedule. What the owner says about the work
when it is made goes into the taf's instructions too, as their notes (at most 2,000
characters).

A taf made by Coach for work its tools can't find on their own is **unscheduled**: it
has no schedule and no first run, and works from its chat. Pause, resume and Run now
answer 409 for it.

A taf for one date (`once`, a day and an hour in the person's place) works on that day at that hour, and never again. It
has no check, and nothing runs when it's made or started. Once its day is over, kiff/agents turns its schedule off, and it
reads as what it last did, never as paused, unless its person paused it.

**A new taf waits for its person's Start** (`waits` on its record), when the draft they signed carried KIFF's
`waits_for_start`. Until then:

- its schedules are off, whatever writes them (its dial, a version made live, a resume);
- Run now, pause, resume, a task from Coach and a phone number's claim are refused with why ("Bo hasn't started yet…");
- no hand-off, message, app event or pay starts a run. What its doors get is kept 48 hours, as while it's paused, and
  runs after Start;
- its own chat and its trials work: that's how it's tried. KIFF treats every call it makes as a trial, so nothing is
  sent, changed or paid, whatever tafs cloud does;
- Home, its page and the brief say it hasn't started, and never that it's paused.

[The Start card](chat.md#the-start-card) ends it. A taf made before this, or from a draft with no mark, works at once.

## Its definition

tafs cloud stores one agent definition per taf in kiff/agents
(`runtime/src/cloud/tafdef.ts`):

- **Model:** `claude-sonnet-5-5`, at medium effort, at standard output (Sonnet 5.5 has no fast
  output), at most 16,000 tokens a turn. Coach runs on `claude-opus-5-5`, at medium effort
  (`setupdef.ts`).
  The taf's model is the owner's choice of 5 Nov 2026, measured through kiff/agents' Eval. The
  model's short progress notes stream to the owner on the live line while it works
  (`thinking: "updates"`, docs/chat.md); its reasoning never does.
- **Instructions:** the shared tafs instructions, the job's, the owner's notes, how its
  notes work, that a run works from the items its check handed it (never paging the whole list
  again), how it makes a call under its Card (one request is one call, never split
  to stay under a limit; a money call that doesn't name its customer carries who it's
  for in a field the customer doesn't see, such as metadata, so the hold says it; a held call "waits for your approval", never "submitted", "sent" or "done", until KIFF says it ran, and a date or a day is named only when it was read; a tool its Card holds on every call, a total of 0 a day that asks the owner, is allowed: the taf makes the call and says the owner will be asked, never calling the total "spent"), and two sections of KIFF's `kiff` skill ("Rules that always apply" and
  "Handle a KIFF result"). The skill is vendored at one commit; moving it is in the
  [runtime page](runtime.md#the-runtime).
- **Tools:** only the company's tools, through KIFF's gateway (`mcp.kiff.dev`), and its
  memory. Its KIFF agent key is in Secrets Manager; the definition only names it.
- **Cost:** a cap per run, $2.00 unless set at start (1 to $10.00).
- **History:** the last 50 finished runs of a chat, and their messages up to 30,000
  tokens; what no longer fits is summarised once.
- **What's kept:** a tool's call and its result only until the run ends; the rest 30
  days. For each call through KIFF, the run also keeps KIFF's reference for the call and
  the value its Card scopes on (a payment's id, never a customer's details), 30 days.
  [data.md](data.md) has every item.

### What a taf says of what it found

Every taf's shared instructions (`runtime/src/jobs.ts`, `runtime/src/cloud/tafdef.ts`) hold these, so a taf set up or changed from now on has them, and
one already at work gets them at the Upgrade:
- **What it finds is true only of where it looked.** With a list, a count or "nothing new", it says in one clause where it
  looked and since when, and the place it left out where the app keeps the same things (junk mail, an archive). Where it
  looked is what its calls named, never what a tool says of itself; when they named no place, it says it searched, and
  names none.
- **What's asked by meaning is read, and not searched for.** "Which reviews sound unhappy" names nothing to search by, and
  a search for words finds only those words, in one language. The taf lists what's in the place and time asked about, reads
  each, and says how many it read. A thing asked for by its name is still searched for (`FIND_INSTRUCTIONS`,
  `runtime/src/cloud/tafdef.ts`).
- **Asked whether that's all,** it looks where it hasn't, as far as its Card lets it, and answers from that. It never says
  it's all of a place it didn't read.
- **What failed earlier is tried again** when the person asks again, and never refused from what the chat says. A call whose
  result is unknown stays as it is: it's never sent twice.

### The Upgrade

When main changes what a definition is built from, the **Upgrade** workflow
(`.github/workflows/upgrade.yml`) rewrites each running taf's definition, from its next run.
It never writes a taf's KIFF key or its Cards. It asks what holds now
(`.github/upgrade/gate.mjs`), and anything missing, or not known, writes nothing:

1. **What changes.** The build says which files a definition is made from
   (`sources.mjs`), with what prepares each taf's record and keeps a run to the accounts it
   names (`runtime/src/cloud/upgrade.ts`); that file and `runtime/skills` always count. A definition that reads anything
   else while it's built (the disk, the network, AWS, a setting of the server other than
   `PLANQUE_URL`, `KIFF_API_URL` and `KIFF_GATEWAY_URL`, the addresses only the test server sets) is refused by name, already on the pull request that causes it (`runtime.yml`).
2. **Since when.** The commit of the last run whose job `every account` is green.
3. **Was each change read.** Every pull request since then that touched one of those files
   has a review by the Security reader (`who.mjs`) that opens with "Security ✅ on <its merged head, in full>",
   not dismissed and not taken back since (`read.mjs`). A read at an earlier head of the pull request counts only where it
   carries to the merged head by the same test a merge's approvals are held to (`carry.mjs`): the pull request's own diff
   the same at both, and every commit after the read a merge of main that git made by itself, file by file. A merge with a
   change by hand, or any read that fails, carries nothing. One the reader wrote also needs
   two other logins' approvals of that head. A read that's missing is filed on the merged
   pull request.
4. **Do the servers run it.** The test server and production each name their commit
   (`tafs-commit`), and none of those files differs from this run's.

Every account asks for more, so it takes two runs, by hand:

- **The first**, with `test_accounts_only`, writes our five accounts, the ones the
  `UPGRADE_TEST_TENANTS` secret lists (comma-separated ids, never in the public log, which
  prints their count). Then it waits on the environment `a-look-first`. One of the two
  logins in `who.mjs`, never whoever started the run, tries one of the five and approves, with a
  link to the picture in the comment. The run ends there.
- **The second** takes `owner_go` (the owner's words in double quotes, then their day and
  time in Paris), `owner_go_commit` (the commit of main they were said about) and `look_run`
  (the first run's number). Only a login in the `OWNER_GO_ACTORS` variable may send them. It
  asks 1 to 4 again. The look must be approved on that run, the words must be from after it,
  and no definition's file may differ between either commit and this one. Then it writes
  every account.

A first run that was run again can't be the one looked at: start a new one. A dry run (the
default) says everything that's missing at once, and what would change. A run starts by hand
and in no other way, so nobody's Coach changes while somebody is trying it.

tafs cloud upgrades exactly the accounts the run names (`upgrade.tenants`). A list that
names none is refused, never read as every account.

**The way back.** A run with `back` puts the Coaches of the accounts in the `UPGRADE_BACK_TENANTS` secret back
to the one they had before, model, words and pages (`goBack` in `upgrade.ts`), and touches nobody else's and no
taf. The workflow asks for it by a request of its own (`go_back`), so a server from before it does nothing. A
run that names none is refused. Before a Coach's first write, the one it has is kept as its version 1 in
kiff/agents, so every account that an Upgrade wrote has one to go back to. It's a write like any other, so a run
that waits for its person goes on. A dry run says who would go back; one asked for twice leaves them back. It
holds until the next Upgrade that covers the account, which says how many had gone back. A Coach made new since
the deploy has none before it, and the run says so.

**Pass by pass.** One call of the function lasts 60 seconds, which is about a hundred written
tafs. So a call is one pass (`upgradePass`): it takes accounts and tafs in the order of their
ids, begins no taf in its last 15 seconds, and answers with where it stopped (`next`).
`write.sh` asks again from there until none is left, and its counts are the sum. A pass that's cut off
fails the run, and what it wrote stays: the run after it finds those current. A taf that's
switching versions keeps its definition until the switch ends, so it's counted as
`switching`, and a later Upgrade writes it.

**Which pages a Coach reads.** A deploy brings Coach's new pages to a server, and a Coach goes
on reading those its own definition names until an Upgrade. That's so on the test stack too,
which holds our own test accounts alone: there each deploy is followed by its Upgrade
(`upgrade-test` in `runtime.yml`), under a role of its own that may call the one function,
since what deploys never invokes. So a sentence is tried there once that job has ended.
`GET /v1/setup?pages=1` says which pages the account's Coach reads, each with the `version`
its definition names and the one that this server holds (`here`).

**Known limits.** The gate checks that the owner's words are quoted, when they were said, about
which commit, and which login sent them. It can't tell that the owner wrote them: that rests on
whoever holds a login in `OWNER_GO_ACTORS`. A yes signed on the owner's own phone, through KIFF,
would close that, and is what should take its place. It checks that the look links something,
never that it's a picture.

## Starting a taf

A taf starts from a KIFF agent draft that holds its Cards:

1. Coach drafts the taf and its Cards; the owner reads the Card and confirms it with
   Face ID or Touch ID ([coach.md](coach.md)). An editor's draft waits for an admin to
   confirm it in KIFF.
2. tafs cloud claims the name first, so two taps or a retry can't start two tafs.
3. It claims the agent's key from the confirmed draft, so the key never reaches the
   phone. A claim works once; the draft is kept on record (never the key), so a retry
   with the same draft resumes.
4. It stores the definition in kiff/agents and, for a scheduled taf, its schedule, in
   the time zone given, else the one the request comes from (`X-Time-Zone`). A taf Coach hands
   over has no person's request, so tafs cloud keeps the zone of the messages in its chat, and
   the hand-over's schedule runs in it, as Coach wrote its rules ("Fridays at 17:00, Paris
   time"). With none, it's the account's as KIFF last answered it, else UTC. Nothing moves it but
   the person ([accounts.md](accounts.md#the-accounts-time-zone)). A scheduled taf runs once at once; an unscheduled one waits for
   the owner, and one for a single date (`once`) for that day. A taf of its own on a schedule checks its work first (`check`): its schedule
   reads the work list without the model and wakes the AI only for what's new. Its first
   run is that schedule fired once, so the first check hands it the open queue; an empty
   queue starts no run, and the start still succeeds. Where its person is asked for each call of that read, its schedule has
   no check: each firing is a run, at most once an hour, and it asks there ([coach.md](coach.md)).

`POST /v1/tafs` ([api.md](api.md)) does all of it. A taf runs at most every 15 minutes.
Its name is at most 60 characters and unique on the account; a name Coach chose that's
taken becomes "Name 2", "Name 3"….

## The home list

`GET /v1/home` is the app's list: tafs only, newest first, each with its state, colour and Card summary
(`GET /v1/tafs` lists them in the same order). Colours are still handed out oldest first, so each taf keeps the one it
started with.
tafs cloud builds it from its records and KIFF's Cards and held calls, read with the owner's
session, so the app combines nothing (`runtime/src/cloud/home.ts`). It lists only what KIFF
says the person may use or oversee. An agent made through KIFF's API isn't a taf: it's
KIFF's, and KIFF shows it, never the tafs app.

**One Card per approval.** A draft KIFF confirms issues a KIFF Card for each tool, but the owner
approved one Card: `card.cards` shows them as one (its lines together, the first total and count
among them, the earliest end, and every KIFF Card it is in `ids`). The group is KIFF's
`draft_id` on each Card once KIFF sends it; until then, the Cards the taf's live version went
live under. A Card given later on its own (a held call's "allow from now on") stays its own.
`card.ids` still lists every KIFF Card, so revoking stops them all. `card.issued` says whether KIFF
lists any Card for the taf at all, revoked or ended included: a taf that never had one (a taf with
no app) and one whose Cards were all revoked both have no `ids` and `active: false`, and only
`issued` tells them apart, so an app draws no Card status for the first and "Revoked" for the second. Each taf also says
`last_change`, its newest version's time (a Card or a setting changes the version), else when
it was made. Its versions are read at most once a minute per taf.

**Relevant now.** Each taf says `relevant_now`, and `relevant_because` when it's `true`: the first
that holds of `held` (a call held for an answer), `step` (a step it handed its owner), `knock`
(someone knocked at one of its doors), `recent_run` (its last run was less than 24 hours ago) and
`recent_change` (its `last_change` was). The 24 hours are counted on tafs cloud's clock
(`RELEVANT_WINDOW_MS`, `home.ts`). A sidebar that lists only the tafs that matter now, as the
iPad's owner layout does, reads this flag; no app works the rule out on the device, so every app
lists the same tafs.

A taf whose setup stopped partway (Coach drafted it and its Card is signed, but the owner left
the chat before the taf was made) is listed in `setting_up`, by the name Coach gave it, never
its agent's id, and with no state, so never "Ready". For the person whose chat it was, its
`finish: {taf, session, words}`: "Finish setting up" opens Coach's chat where it stopped
(`GET /v1/tafs/{taf}/conversation/{session}`), and reading that chat makes the taf. Anyone else
sees the name alone. tafs cloud keeps that name, so once the chat's result has expired (a few
days) it still shows by it, without `finish`. `others` repeats these for apps from before
`setting_up`, which drew them there. What Coach's result says isn't proof: one is listed only
when the draft it names is one the setup submitted (kiff/agents' `GET /drafts/{id}`, the record
the hand-over claims), names that agent, and isn't claimed yet. A KIFF agent tafs didn't draft
is never listed, and nothing is when kiff/agents can't be asked.

A taf that's made at its yes, from the card that holds it whole ([approvals.md](approvals.md)), has
nothing for its person to finish. Until it's made its row says "It's being set up." to everybody who
sees it (`note`), beside its `discard` for the person who started it, and its chat no longer waits in
`coach_waiting`. Once KIFF tells that yes no more, a day later, the chat waits again and says why.

A Card can also be approved after the chat stopped showing its result: the chat ended first, or
its result was answered "never approved" 15 minutes in, and the Card went through later. No result
names that agent then, but kiff/agents still holds the setup's draft for it, unclaimed
(`GET /drafts?claimed=false`, each with its agent, Coach's name for it and who the setup ran
for). That is proof too: the agent is listed in `setting_up` by that name, with no `finish`, and
with `discard` for the person the setup ran for. Without a name it isn't listed, and a kiff/agents
without that route lists none from it. So a Card that acts is never left where no screen shows it.

Once neither proof is left (the chat moved on and the draft lapsed), the row shows by the name
tafs cloud kept alone, and no one is its starter on record. Anyone who may manage Cards on its
agent (`cards.manage`, and KIFF's `manage` for that agent) gets its `discard` then, so a row Home
shows always has a way off it. It's offered only when Coach's paused chats and the setup's drafts
were both read, so never during an outage of either. Such a row is listed only while one of its
Cards is in force or a call of it waits: an ended Card can't act, and keeps no row on Home.

A row with neither `finish` nor `discard` for the person reading carries `note`, tafs cloud's line
saying who can act on it: someone else is setting it up, or only someone who can manage its Cards
can discard it. The apps draw it under the name, and the row takes no tap. When its starter can't
be told (a read failed), there's no `note`.

A taf's Cards (`card.cards`) come live first, then active, and within each the one that has used
the most of its limit first (its money total or its calls, whichever is further along), then
KIFF's order: the Card in front is the one at work, never an unused one at 200 of 200 while
another is half used. The apps keep this order. A Card's calls total is its first count of calls with a limit above 0,
with that count's own line from KIFF: a count of 0 means every call asks first, which its rules already say, and is never
the face's total (it read "0 calls left today of 0" beside a tool allowed 10,000 a day). KIFF's safety ceiling, a count
KIFF marks with `origin` `guard`, is enforced like any count but is never the owner's: it isn't the face's calls or the
first rule's count, and KIFF says it in the Card's own line ("KIFF's safety ceiling: 10,000 calls a day."). A count with
no `origin`, or one this build doesn't know, is the owner's, so an enforced count is never hidden
([vectors/card-guard.json](../vectors/card-guard.json)).

Each taf's `job_summary` is what Coach said it does, one line in the owner's language, kept
from Coach's result (`summary`); a taf from before, or one Coach didn't make, shows its job's
fixed line. An improvement that changes what the taf does carries its own `summary`: tafs
cloud keeps it with that version and makes it the job line when the version goes live, and
going back to an earlier version brings that version's line back, the job's fixed line for
one that had none. Its `last_run` is its own
latest run, scheduled or from its chat, never a trial's. The list reads each taf's recent
runs once, for its last run, its last result and its work line.

<a id="its-last-result"></a>**Its last result.** On Home, each taf carries `last_result`: what came of its job the last
time it ran, on its hour or by hand. An app draws it from here and asks for no taf's runs one by one:

- `{session, at, status}`: the run's chat, when it started, and `idle` (done), `running` or `terminated` (it stopped).
- `line`: its report's first line that says something, with heading, quote and list marks off, in 200 characters at most.
  Left out while it runs, and where it wrote nothing.
- `error`: why it stopped, in the person's language, the same words as `GET /v1/tafs/{id}/runs`.
- A run that couldn't start (`session` empty) is shown only while no other has started. What somebody asked in the taf's
  chat, or at a door, is never its last result.
- **`null`: its job hasn't run yet. No `last_result` at all: it couldn't be read just now** (or tafs cloud is an older
  one), and an app says neither "nothing yet" nor a result.
- For a busy taf whose last twenty runs are all from its chat or its doors, kiff/agents says its job's newest run beside
  them (`last_job`).

A Card's totals carry KIFF's own `window` and its words, `window_words: {each, now}`, in the
person's language (`Accept-Language`, all eight: `window_words` in tafs cloud's words), which the
app shows as they are. English below; never English inside another language's line. Coach's
prompt, still in English, reads the English ones:

| `window` | `each` ("€300 …") | `now` ("€40 used …") |
|---|---|---|
| `calendar_day` | a day | today |
| `rolling_24h` | in any 24 hours | in the last 24 hours |
| `rolling_1h` | in any hour | in the last hour |
| `rolling_7d` | in any 7 days | in the last 7 days |
| `rolling_30d` (what a taf buys, alone) | in any 30 days | in the last 30 days |
| `lifetime` | in total | so far |

A window KIFF adds later is shown as it is sent, never as a day.

A taf's state (`stateOf`):

| State | When |
|---|---|
| waiting | a call of it is held for the owner |
| stopped | it has no active Card, though KIFF lists one for it (revoked or ended). A taf with no app, for which KIFF lists no Card at all, reads by its schedule (working or paused): it answers its doors and calls no tool (`stateOf` in `home.ts`) |
| paused | its schedule is off |
| working | otherwise, for a taf tafs cloud runs |
| idle | an agent with a Card that tafs doesn't run |

The list is ordered with the taf a call waits on first, then by when each was last used.
On Android a taf whose connection its vendor signed out waits on the owner too, first, its row
reading planque's words ([android-app.md](android-app.md#live-updates)). On
Android the order holds while the list is on screen (`ListOrder`): a refresh updates each row
in place and never moves one under the owner's finger, except that a taf newly waiting on the
owner goes to the top at once. The order is worked out again on a pull and when the app comes
back.
On an iPad, the app opens on the list's first taf until the owner picks another
(`HomeSplitView.opening`). A tap anywhere on a row picks it, and a tap on the taf
already open counts as a pick too. On an Android tablet, either way up, or any screen 720 dp
wide or more, the Tafs tab shows the list (360 dp, as iOS's sidebar) beside what's open, a taf, Coach
or a trial, and opens on the list's first taf the same way (`MainActivity`, `WIDE_DP`). Overview
is at the foot of the list (`OverviewView`), without who uses each taf yet. In landscape, a
taf's page has the second column where the chat keeps 430 dp beside it (`SideColumn`).
The order settles when the tafs change, when the app comes back, and once more when a
session first reads KIFF's record, so it doesn't move under the owner's finger. The last
list is remembered on the phone, in its order, and shown at the next launch before KIFF
answers, only for the same account: the taf used last leads it from the first frame.

The app shows the list in two parts: **Your tafs**, the ones the person manages, and
**Shared with you**, the ones shared with them to use (`AppModel.tafSections`). Which is
which is KIFF's access answer (`manage`); a taf whose answer hasn't come yet counts as
theirs. Someone with only shared tafs sees just "Shared with you".

## A taf's page

`TafDetailView` opens under a compact header, one row: back, the taf's avatar and name, and
its state. Its tabs come next, and the Card's one line under them. On Android, Share and the
Card line fold away while the page scrolls down and come back on the way up, so the chat has
the screen; the header doesn't list the taf's tools, which the Card tab says in KIFF's words.
It has up to four tabs:

- **Chat** (first, where the taf can chat): [chat.md](chat.md).
- **Activity:** its job, its memory, its runs (the next one, Run now, Pause), its
  latest report, the calls waiting on the owner, and its part of the Record.
- **Card:** its Cards as a stack, as KIFF lists them, each with what it allows, what it
  has used and what's left, and every limit of the front one. An amount KIFF gives no
  currency for says so ("30 000 left today of 30 000 · no currency"), never reading
  like money. When KIFF knows why (a tool the Card grants isn't connected), the total carries
  KIFF's `unit_words` ("Its currency comes from create_refund, which isn't connected.") and
  `unit_missing` (`{tools, connected}`), passed on as they are. The app shows the words under
  the total, then "Reconnect it in Coach." to whoever manages the taf. A Card scoped to an environment other than production says which; one
  that acts for real carries no label. Connections show only when there are some.
  A call the tool refused still counts toward the Card's totals until KIFF can confirm nothing
  moved: KIFF's `pending_text` on the total says how much, under the Card's limits and on a
  held call over that total (Android: `pendingLines`), from live, active Cards only: a test
  Card's totals aren't what the taf may do for real. The app writes no line of its own.
  What's left (`remaining`) and, for a calendar day, when it resets (`window_end`) are KIFF's too: tafs cloud
  passes them on each total and count beside a use KIFF read, and the apps draw them, never the limit minus the
  use, which reads below zero once a refused call's pending use passes the limit. A rolling or lifetime total has no reset.
  **How this is counted**, a row under the limits, opens its own screen: for each tool the
  Card covers with a profile the owner approved, KIFF's words for how it's counted, the same
  lines the owner approved, under the tool's title. tafs cloud passes KIFF's `counted`
  (`[{tool, lines}]`) on as the Card's `counted` (`[{tool, title, lines}]`), absent when KIFF
  has none, and the row shows only then.
  On iOS, `unit_words` shows under the Card's limits (`TafCard.unitWords`), and Reconnect
  it in Coach also needs Coach's permission, since it opens Coach on that taf
  (`TafDetailView.offersReconnect`).
  A limit says what happens past it, from each rule's `outside` in tafs cloud's list (the
  Card's `on_exceed` in KIFF). On a `hold` rule: "up to €40 each; more asks you first",
  "€300 in total a day, then it asks you", "20 calls a day, then it asks you", and a count
  of 0 is "Each call asks you first". A `refuse` rule reads "≤ €40 each · €300 a day ·
  20 calls a day". These are KIFF's own words for its Cards, the same on both apps.
  Below them: its connections ([coach.md](coach.md#connections)), Halt, its Usage, its
  Versions, Revoke and Remove for good.
- **Doors** (where the taf has them, and only for someone who manages it): [doors.md](doors.md).

On a wide screen in landscape, a second column beside the chat or activity shows what
waits for the owner and the Cards. Otherwise one line above shows the front Card and
opens the Card tab.

On Android the page is `views/TafDetailView.kt`, with the same tabs and parts
(`RunsPanel`, `RunReportPanel`, `MemoryPanel`), and no second column yet. Revoke asks KIFF
to revoke each of the taf's Cards (`POST /v1/me/mandates/{id}/revoke`, unsigned, since it
takes authority away) and shows the taf stopped only once KIFF has. Remove for good takes
one confirmation and a fingerprint, every time, before anything is undone. The confirmation
says what goes with it in tafs cloud's words, read as it opens (`GET /v1/tafs/{id}/removal`,
`words`: "GitHub goes with it. Stripe stays: Chargebacks uses it."; Android:
`AppModel.removalWords`). With none sent, or from a tafs cloud from before the route, it says
only that the taf goes. The dialog removes
the taf it named when it opened, by its id. It closes, removing nothing, if a refresh changes
Home's list under it, and its button takes a tap only once it has been up half a second
(`REMOVE_CONFIRM_DELAY_MS`). The approval key signs the DELETE itself (`kiff.request.v1` over
`DELETE /v1/tafs/{id}` and its empty body, sent as `KIFF-Device-Signature`); a phone with no
fingerprint set up can't remove a taf, even a debug build with no screen lock (`signCritical`).
Then the app revokes its Cards and asks tafs cloud to remove the rest. tafs cloud asks KIFF
whether this phone's approval key signed it. A removal left half way is finished on the next
refresh, from the home list's `removing`, unsigned: tafs cloud takes that only for a taf it lists
as removing. On a tablet with no taf picked, the pane beside the list stays on the taf being
removed, rather than following the list's first.

On iPhone and iPad, Remove for good signs the same DELETE with the approval key, behind Face ID
or Touch ID each time, as a drive's start is (`AppModel.removeTaf`): `kiff.request.v1` over
`DELETE /v1/tafs/{id}` and its empty body, in `KIFF-Device-Signature`, signed before its Cards
are revoked and its connections ended. Without that face or finger, nothing is revoked or sent.
A removal left half way is finished on the next refresh, unsigned, as on Android.

What the person can do on the page follows KIFF's access answer for that taf
(`AppModel.manages`): someone who doesn't manage it sees no Halt, Versions, Revoke,
Doors tab (on Android, none of Setup's changes), or line saying who it's shared with. For whoever manages it, that line has a
**Share** button with the system's share mark, beside who uses the taf. KIFF's default group, which KIFF
keeps as "Everyone", is named in the person's language wherever a group shows (`people.everyone_group`),
with its own sentences where a language inflects it ("Shared with everyone", `people.shared_with_everyone`;
"Everyone uses {taf}", `people.everyone_uses`); `Group.shownName` in both apps. It has everyone on the
account in it, so People offers no Add to it and no Remove from it. On its Cards, "Issued by" names who
issued them to someone who manages the taf, and the account's name to someone who only
uses it (`AppModel.issuer` on iOS, `AppState.issuer` on Android).

Under a Card's limits, **How this is counted** opens KIFF's words for how each covered tool's calls
are counted, as the owner approved them when connecting it (the Card's `counted:
[{tool, title, lines}]`). A tool KIFF says nothing for isn't listed, and a Card with none has no
row.

## Runs and reports

- **Run now** (`POST /v1/tafs/{id}/run`) runs a scheduled taf outside its schedule.
- **Runs** (`GET /v1/tafs/{id}/runs`) lists its recent job runs; a run's report is the
  agent's last answer. A run waiting on the owner counts as still running.
- Every scheduled run ends with a report, which shows in the taf's thread with the job's
  instruction above it as a small note (a "kickoff").

## Memory

A taf keeps notes in kiff/agents through its memory tool, shared by its runs and chats.
It reads them before it starts and writes down what it learns about the owner and their
customers. Notes shape how it works; they never change what its Card allows. They hold
lasting facts only, never a run's working state: no list cursors, page tokens, ids to
resume from, progress or scratch. Its check keeps where the work stands, and the owner
reads every note in What it remembers.

- `GET /v1/tafs/{id}/memory` shows the shared notes and the person's own, never another
  person's.
- Forgetting a note (`DELETE /v1/tafs/{id}/memory/{note}`) is final: kiff/agents keeps
  no versions. A person forgets their own notes (named `@…`); a shared note takes
  managing the taf.
- **A taf never says it kept a note it didn't write.** Every
  taf's definition carries a wording rule (`runtime/src/cloud/taf-wording.ts`): a
  message that says it noted, remembered or saved something to its notes is held,
  unless the same run made a memory write that went through. kiff/agents tells the agent why, and the agent
  writes the note or says something else. After kiff/agents' rewording limit, the
  sentence is replaced by the rule's own words, in that sentence's language ("I didn't
  save that. To keep it for every run, ask Coach to add it to my setup."). Patterns
  cover Coach's 8 languages. A folder, sheet, tab or id the job needs is its setup,
  never a note: a note written in a person's chat is kept for that person only, so a
  door or a schedule never reads it.

## The Record

The Record tab (`RecordView`) shows every call each taf made: how much, on what, who
decided and what the tool did. Reads fold into one line a day. Filters: All, Money
moved, Stopped, Waiting.

- Each entry opens KIFF's receipt for it (`GET /v1/receipts/{trace}` on KIFF), checked
  on the phone (`ReceiptCheck`): the signer recovered from the signature over the
  receipt's causal chain must be KIFF's. KIFF signs about 30 seconds after a decision,
  so a new entry can read "not signed yet".
- What a call acted on (a payment's id) comes from tafs cloud's call references
  (`GET /v1/tafs/{id}/calls`), checked against KIFF's signed hash of it.
- An answer the owner gave that KIFF hasn't recorded yet shows as answered until KIFF's
  record has it (`withDecisions`).

On Android the sheet is `views/ReceiptSheet.kt` and the check `kiff/ReceiptCheck.kt`, the
same digest, the same chain bytes as KIFF wrote them, and the same pinned signer as iOS.
Keccak-256 and the secp256k1 key recovery come from Bouncy Castle's lightweight API;
iOS's test receipt and vectors are Android's tests too. A verified receipt whose line
names another payment, amount or answer than the one KIFF signed doesn't check out
(`ReceiptSteps.mismatch`). Each line's payment comes from tafs cloud's call references,
read after each refresh and kept only where its hash is KIFF's (`KiffMapping.naming`).

## Pausing, revoking and removing

- **Pause / Resume** turns the taf's schedule off or on. It doesn't touch its Cards.
- **Revoke** a Card in KIFF to stop the taf's authority under it.
- **Halt** takes all its authority at once, in KIFF, kiff/agents and planque together
  ([approvals.md](approvals.md#halting)).
- **Remove** (`DELETE /v1/tafs/{id}`), after Face ID: the app revokes its Cards in KIFF
  first, so it can't act whatever happens next. Then kiff/agents withdraws its held
  calls and deletes its schedule, runs, chats and notes; then its key and its name go.
  Nothing else is deleted unless the first step worked, and a second remove finishes
  what the first left. Receipts stay in KIFF.
