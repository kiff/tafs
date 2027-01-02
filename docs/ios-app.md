# The app's code

tafs for iPhone and iPad is SwiftUI, iOS 16 and later. The project is generated:
`ios/project.yml` → `xcodegen generate` → `Tafs.xcodeproj`, which isn't committed. This
page is a map of the code; what each feature does is on its own page
([README.md](README.md)).

The same project builds the Mac app, with Mac Catalyst: [mac-app.md](mac-app.md).

## Targets

| Target | Sources | What it is |
|---|---|---|
| `Tafs` | `ios/Tafs`, `ios/Shared` | The app |
| `TafsWidgets` | `ios/TafsWidgets`, `ios/Shared` | The Live Activity for the first held call, on the lock screen and in the Dynamic Island (iOS 16.1). It carries nothing private, since it shows on a locked phone: "A taf needs you", how many more wait and the countdown (`HeldLockScreenView`). The taf, the amount, the payee and the reason stay in Needs you, and its words are the app's |
| `TafsNotify` | `ios/Notify` | The notification service extension: fills in a hold's alert from KIFF ([approvals.md](approvals.md#alerts-while-tafs-is-closed)) |
| `TafsTests` | `ios/TafsTests` | Unit tests |
| `TafsUITests` | `ios/TafsUITests` | UI tests |

## The folders of `ios/Tafs`

| Folder | What's in it |
|---|---|
| `App/` | `TafsApp` (the scene, and the bar's tabs: Account, Tafs, Needs you, Record), `AppModel`, `DoorsModel` |
| `KIFF/` | The clients: `KIFFClient` (KIFF's API), `TafsCloud` (+ `TafsCloud+Doors`), `PlanqueClient`; `KIFFMapping` (KIFF's records into the app's), `ReceiptCheck` and `Keccak` (receipts checked on the device), `JCS` (canonical JSON for what's signed), `Keychain`, `SigningTime` |
| `Model/` | The app's own types: `Models` (`Taf`, `Card`, `HeldCall`, `RecordEntry`…), `CardCheck` (sample mode only), `SentMessages`, `SetupComponent`, `SetupShape`, `QuestionAnswers` |
| `Services/` | Signing (`ApprovalSigner`, `Biometry`), alerts (`PushDelegate`, `HoldNotification`, `AlertAnswers`, `LockScreen`), `Purchases`, `Attachments`, `Dictation`, `HaltAllIntent`, `VendorSignIn`, `Routes`, `SampleStore`, `TafTemplates`, `ThisDevice` |
| `Views/` | One file per screen or feature: `HomeSplitView`, `HomeView`, `TafDetailView`, `TafChatView`, `WorkLog`, `SetupChatView`, `CoachMode`, `NeedsYouView`, `RecordView`, `UsageView`, `CreditsViews`, `PlanViews`, `PeopleViews`, `ShareViews`, `DoorsView`, `TrialViews`, `HaltScreen`… |
| `Design/` | `Theme` (colours, light and dark, the amber accent), `Components`, `MarkdownText`, `Scaled` (Dynamic Type), `Keyboard`, `Compat` (what iOS 16 lacks) |

## AppModel

`AppModel` (`App/AppModel.swift`) is the app's one `ObservableObject`, on the main
actor. It holds the tafs, the held calls, the Record, the chats and every state the
screens show, and does every call to KIFF, tafs cloud and planque. The views read it and
call its methods; they hold only their own view state.

- **Modes:** `signedOut`, `sample`, `kiff` ([README.md](README.md#two-modes)).
- **Sessions:** `accountGeneration` moves on with every sign-in and sign-out. Work started
  for one session checks it after each wait, so nothing of an earlier session lands in
  the next.
- **Sections**, marked `// MARK:` in the file: Reading, Signing in with KIFF, People,
  Alerts while tafs is closed, The remembered list, Sample mode, Starting a taf, Runs,
  The owner answers, Stopping, Halt, Plan & usage, Buying, raising the limit, and asking an
  admin, Deleting the account,
  Memory, Versions, Trying a version, Chat, Attachments, A taf's chat live, Doors and live
  updates, A taf's work, Connections, Setup, Coach mode.
- **Errors:** `lastError` is the "Not done" alert, only for something the person did
  that didn't go through. A refresh the app makes by itself never sets it (the 930 test).
  It sets `unreachable` instead: "Can't reach KIFF" when the network failed, "Couldn't
  load from KIFF" when KIFF answered with an error (`refreshWords`). That shows as one
  quiet line under the account's name with a link to status.kiff.dev (`UnreachableLine`).
  The app tries again by itself after 2 s, 10 s, 30 s, 60 s and 120 s (`retryWaits`),
  then waits for the next return to the app or a pull to refresh. The line goes once a
  refresh gets through.
- **Testing:** every client and the clock are injected (`init(signer:kiff:cloud:planque:…)`),
  and tests serve KIFF and tafs cloud from `StubProtocol`. A chat's stream can be given
  directly (`streamOpener`, `resumeOpener`).

## Live updates

A silent push from tafs cloud names what changed on the account (`change` and `taf_id`,
[approvals.md](approvals.md#live-updates)). `PushDelegate` hands it to `AppModel.liveChange`,
which reads that again with the phone's own session and takes nothing from the push:
- `taf`: the home list, and that taf's thread and work where they've been read;
- `halted` and `resumed`: the home list;
- `knock`: that taf's doors, and its thread where it's been read.

**Coach talks before its own Cards** (`TafsCloud.CoachStart.talksFirstStartable`): when tafs cloud's start says `talks_first`, Coach's first
start is its agent alone, a KIFF draft with no Card (`no_tools`), signed by the device key with no prompt (`AppModel.startCoachTalksFirst`),
so the box is there from the start, with no Face ID prompt. It goes only to a session that holds its approval key
(`AppModel.coachTalksFirst`): KIFF refuses every draft from a view-only session (`403 view_only`), so a phone with no Face ID or
Touch ID keeps the wall and Check again. Only that exact draft is sent this way: one request, `POST /v1/me/agent-drafts`, for
Coach's own agent, `no_tools: true` (a JSON `true`, never a `1`) and nothing else. Coach's tools and Cards come later, as one approval, and its
box stays open while they're to give (`tools.talks_first`). A phone that signed in with no Face ID or Touch ID gets its approval key on
Home's Check again once one is added (`registerLaterApprovalKey`), with no new sign-in.

**Coach's thread keeps the order it has drawn** (`SteadyOrder`, as Android's tafs#1233): what's on screen never moves
while Coach answers. Items drawn keep their places, new ones go after them in the thread's order, and an earlier page
goes before. The owner's message keeps its place when tafs cloud's copy replaces the one sent from this device
(another id and time, the same words). Another conversation, or the thread reopened, is drawn in its own order.

Every refresh and every push also reads planque's grants again: tafs cloud never sees them, so
this is how a connection its vendor signed out reaches the list. A change of a kind the app
doesn't know is ignored. While Coach's chat is open, its thread is read every 3 seconds (every second
while it works) for five minutes after the owner last wrote, and longer while an unanswered approval or
sign-in card's grant, or KIFF's draft of its Card, isn't read yet, for that card's first ten minutes
(`AppModel.cardWaitsOnItsGrant`): each read reads planque's grants and the card's draft again, so the card
doesn't stay on "Reading the request…". Approve waits for the draft. Until it's read the card says "Reading
KIFF's words for this connection…", and when KIFF refuses the read it says why (`coach.card_draft_not_read`,
KIFF's reason) with **Try again** (`AppModel.readCardDraft`), as on Android. A draft read before stays drawn.
**A draft is read only in KIFF's own words when its Card opens a category of call (irreversible, delete or money) or
limits an action to some values (`resources`: who a mail may go to)**, on a new Card, on the Card in force it revises,
or on one it retires. The app's own lines never word an opening or a scope, so `KIFFClient.draft` and `draftRaw` refuse
such a draft, if it isn't signed yet, when it comes without KIFF's `lines` (`CardWordsMissing`). The card or the version
then says "couldn't be read" with "KIFF's words for this Card are missing, so it can't be approved. Nothing was
approved." (`approval.card_words_missing`), before any Face ID, as Android and the Mac do. **Coach's own Cards**, which go
to KIFF from tafs cloud's body and are never read back through `draft(id:)`, get the same check before the Face ID
(`KIFFClient.cardsUnworded`): fewer Cards drawn with KIFF's lines than the body holds is never signed, nor a Card in
the body that opens or is scoped without KIFF's lines drawn for it, Card for Card. **KIFF's lines are drawn as the Card
in force draws them** (`DraftCard.kiffShown`, `KIFFMapping.visible`): no direction character (U+202A–U+202E,
U+2066–U+2069, U+200E, U+200F, U+061C), so a name in a line can't reorder how an amount beside it reads, any other
control character a space, and a line left blank dropped. Lines that are all blank count as none, so such a Card is
refused as unworded, never signed with nothing drawn.

Each taf has one `DoorsModel` (`AppModel.doors(for:)`), shared by Setup › Starts when and its chat,
so a door's knocks sit in the chat at their own times (`ChatItem.knock`). A paired sender's
message, kept from its knock, reads "Paired · Do it or Ignore this message", calmly, and sits
apart from strangers' knocks on the door's own screen. A door shows tafs cloud's words for itself
(`words`: `state`, `tap`, `settings`); the app's own lines stand in only where it sends none.

**An email door's answer settings** (`DoorAnswerSettings`, design/door-switches-apple-mockup): on an
email door that proves who writes, "Answers any proven address" (`proven_senders`) and "Sends its
replies by itself" (`replies: auto`), each a row of tafs cloud's title and line, its ⓘ sheet and its
switch, drawn only with its title, line and `on_prompt`. **Pair someone** has its own ⓘ beside it, tafs cloud's
`words.pair_sheet`, read whole or not at all, as on Android: a door without it draws no ⓘ. Turning either on is signed over the exact
`PATCH …/doors/{door}` (`TafsCloud.doorAnswersBody`, only the fields that change) behind Face ID or
Touch ID, in `on_prompt`'s words (`DoorsModel.setAnswers`, as the api door's acts); turning off is a
tap with the session. The switch shows the door tafs cloud last answered: a refusal or a cancel leaves
it, with tafs cloud's words.

**A connection its vendor signed out** (`needs_reconnect`): its taf waits on the owner at the
top of the home list, its row reading planque's `status_words` ("Signed out by Stripe · sign in
again"; `AppModel.signedOut`, `waitingOnOwner`). A taf newly waiting goes to the top at once;
otherwise the list holds its settled order. The taf's Card tab offers **Sign in again**
(`AppModel.reconnect`), and Coach's sign-in card says the same for such a grant. Either way it's
one approval, then the vendor's own page, and it's signed in only once planque answers
connected: "Checking the sign-in…" meanwhile (`connectStep`). When planque holds a fresh sign-in already (the account's Google sign-in, say), it answers the
approval `signed_in` with no link and a one-use `confirm` code: the phone confirms it with that code
(`PlanqueClient.confirm`), as it does a browser's, and goes by what planque answers, `listed` (the tools
step next) or `connected`. It's never a second sign-in, and unconfirmed planque would revoke it at
`confirm_by`. A `signed_in` with no code isn't taken as done.

**A new sign-in** (`reconnect: fresh`, planque's `connect-fresh`): the account can't be compared with the old one, and its
confirm connects every connection signed out on it again. The sheet reads the grant alone (`PlanqueClient.grantAlone`,
`fresh_moves`) and lists the others by their taf ("This sign-in also connects these again:"), with "tafs can't check that it's
the same one". Its yes carries `with_sha256`, this phone's own hash of the list it drew (`FreshMoves.sha256`, the shared cases in
`vectors/fresh-moves.json`), never planque's; a planque that serves no list gets none. A list that can't be read draws "Couldn't
read what to approve" and takes no yes. docs/api.md has the contract.

**A run's two lines in the chat** (`TafChatView`, `TafsCloud.ChatMessage.runLines`, `RunLine`): a taf's
message may carry tafs cloud's `delivered`, where the run's result went, and `counted`, what the run did,
counted from the record ("From the record: 5 done · 1 refused"). Each is drawn small and as written,
`delivered` above the taf's words and `counted` under them. A blank one is none, and with none sent
nothing is drawn: the phone counts nothing itself. Only a taf's message draws them.

**A run that ended without an answer** (`TafsCloud.RunFailed`, the thread's `failed: {run, code?, words}`: the
model unreachable or out of funds, `ai_unavailable`, or an uncoded `ERROR`) is a taf's chat's last line, in tafs cloud's
words, as Android's ([android-app.md](android-app.md)). A later read with none clears it; one with no words, or of another
shape, is no line, and a new chat with nothing in it shows none. It comes after everything else, held cards included,
and not while an answer streams or a new message is being sent. A run followed live here already ended with its own line
and Retry (`ChatState.ended`, `endedRun`), so the thread's line for that run isn't added too; another run's still is. `ChatTests` reads tafs cloud's own answer,
`contracts/conversation-failed.json`. Coach's chat draws it by the same rules (`SetupThread.failed`,
`AppModel.setupRunFailedLine`): last, after everything else; none while Coach's answer streams or a message is being sent,
and none in a new conversation; a run this chat followed live and saw fail (`setupEnded`, with Retry, and `setupEndedRun`)
isn't said twice. That run's own line (`setupFailedLine`) says tafs cloud's words for why, as a taf's chat does: the
stream's `end` words (a daily AI limit and when it goes on, `ai_limit_account` / `ai_limit_service`, or the provider), or
the thread's `failed` for that run, and the app's "This stopped part-way, before it finished." only when tafs cloud sent
none. The stream's `end` also carries `retry` (the thread's `failed.retry` rule, false for a daily limit until it
resets): false hides Try again at once, in Coach's chat and a taf's, before the thread is read; with none, the thread
decides. `SetupTests` reads the same contract.

**A connection that was refused** (`TafsCloud.ChatMessage.refusedLines`, `RefusedLines`): a taf's message
may carry tafs cloud's `refused` ([chat.md](chat.md)), the failed step's words, the server's reason ("Why:
…") and what to do next. They're drawn under the taf's words and under `counted`, never folded into its
steps, the first in the failure colour. A blank line is left out, and with none sent nothing is drawn.

**What a run used:** under a run's line, in the work and in Its runs, tafs cloud's `requests[].credits.words` as sent
("34 credits", or why it used none; `TafWork.Request.creditsLine`). A run KIFF hasn't counted has no line, and the phone
counts nothing.

**What a taf made:** between its Card unit requests and its work, the Activity of a taf on tafs cloud draws its
items (`GET /v1/tafs/{id}/items`, contracts/taf-item.json; `TafItemsPanel`, `AppModel.loadItems`,
`TafsCloud+Items.swift`), one generic card each, as the Mac's `TafItemsPanel`: its icon and kind, its state as a pill in
its tone, the title, the note, the headline and facts, the preview, the steps, the links, and the source line last. No
drawing is chosen by an item's kind or look (`TafItemsTests` reads the sources). Each value's `display` is drawn exactly
as served; tafs cloud's other words go through `KIFFMapping.visible`, as everywhere on the iPhone. Words the taf quoted
(`by: them`) are set apart by a bar, in italics. An icon or tone the contract doesn't name is `item` and `neutral`, a
preview of a type the app doesn't know is left out, and an action it doesn't know draws no button (none yet). A link
opens only over https to the host the item names, and what opens is the address as it was checked. **More**
(`common.more`) reads the next page while tafs cloud names one. A 404 is no items and nothing is drawn; any other failure
keeps what's drawn; an item missing its id, title, state or source line is left out, never the page.

**A taf's work:** the Activity tab of a taf on tafs cloud (`TafActivityList`, chosen by
`TafDetailView.pane`) shows the taf's Needs you items, then `GET /v1/tafs/{id}/work`
([reliability.md](reliability.md#the-tafs-view); `WorkPanel`, `AppModel.loadWork`): tafs
cloud's line, then its recent requests and skipped firings, newest first, in tafs cloud's words.
A request that needs the owner is amber, a failed one red, a skipped firing dim. A door reply
given up on offers **Send again** to whoever manages the taf (`AppModel.sendAgain`), and so does a
place of the taf's own that wasn't delivered (an action at a connected app, or a hand-off the
receiving taf didn't finish): each is sent again by its own place, the door's reply or the
delivery's `key` (`Delivery.sendPlace`). Then its
runs (`RunsPanel`): when it runs next, in tafs cloud's `next_run_words` ("Next run Mon 08:00", with
the day when it isn't today; the app's own time only from a tafs cloud that sends none), or that it
works from its chat, and **Run now**; then the runs it kept (`RetainedRuns`), which stand for its
latest run's report, with the firings that started no run among them by time (the first page's
`skipped`, a Run now whose check couldn't read among them, `RunsPage.rows`), dim. The home list says the next run the same way. A taf
whose `work.attention` is set says what went wrong last in place of its next run, and its row and
page drop the **Working** chip (`Taf.attention`). Its Cards keep tafs cloud's order (`Taf.shownCards`):
the one in front is the one that has used most of its limit. The Record shows an action's whole
title with its amount ("Save a dispute response · $800"), never the verb alone. When an app refused a
call, the line quotes the app's own reason only when it's a short plain sentence (`KIFFMapping.quotable`:
one line, 160 characters at most, not JSON, no email address). Otherwise it says only who refused it, so a
vendor's raw body never reaches anyone the taf is shared with; "Last failed" in Connect apps reuses that
line. What needs the owner
comes first, then what it made, then the work, then the runs (`TafActivityList.parts`). Under the health lines, the work shows its **oldest waiting case**
(`oldest_waiting.words`, tafs cloud's line, amber once `late`) and, for whoever manages the taf,
**Answer within** (`PromiseRow`): the promise as tafs cloud keeps it (`promise.hours`) or Not set,
and a menu of None, 1, 2, 4 or 8 hours, or 1, 2 or 7 days (whole days read as days, `PromiseRow.label`),
that sends the hours in `PUT /v1/tafs/{id}/promise` (`AppModel.setPromise`). The app keeps no copy; a promise that couldn't be set says why under the
work. The phones that answer its holds are told when a case waits longer; tafs cloud sends that
alert, and it opens the taf.

**A taf that isn't healthy** ([reliability.md](reliability.md#its-health); `HealthLines`,
`TafsCloud.Health`): skipped work is never healthy, so the phone says why and what fixes it.
- **Its page:** under the work's line, each of tafs cloud's `health.lines`, amber when at risk and
  red when failing, from the work read or else Home's. Under a line, the fixes tafs cloud decided
  for it (`health.fixes`):
  - **`coach`** opens Coach on this taf with `say` in its box, nothing sent
    (`AppModel.askCoachAbout`), for someone who may use Coach and manages the taf.
  - **`credits`** opens Plan & usage: "Add credits", or "Ask an admin for credits", as tafs cloud
    words it for who's reading.
  - Any other kind, or a fix with no words, is no button.
- **Home** (iPhone and iPad), in tafs cloud's order: an otherwise idle taf that isn't healthy
  shows the list's `work.line`, which then says its first reason, amber or red
  (`Taf.healthNow`). A taf that's halted, needs its owner, is working, retrying, waiting or
  paused says that, as before. A signed-out connection still comes first.
- **On its page,** an idle taf's work line is its first health line, so it's said once, with its
  colour and fix.
- **Healthy, or no health read,** draws nothing. A `health` that isn't one never fails the
  read it's on (`HealthTests`).

**Dictation** goes in at the box's insertion point, with what was after it kept after the words
heard (`Dictation.cursor`, from iOS 18, which says where the point is); before that, at the end.

## Launch arguments

Used by CI's screenshots and the UI tests (`Screenshots` in `AppModel.swift`); each runs
the app in sample mode.

| Argument | What it does |
|---|---|
| `-screenshots YES` | Sample mode with the screenshots' data |
| `-reduceMotion YES` | Moves as with Reduce Motion on (`Motion.reduced`, `Screenshots.reduceMotion`), and UIKit's own animations are off, so nothing animates on its own and the app goes idle between steps. Every UI test passes it (`TafsUITestCase.launch`): an endless animation kept the app busy, and XCTest waited a minute before each step |
| `-tab account \| tafs \| needs-you \| record` | Opens that tab |
| `-screen taf \| card \| setup \| starts \| results \| alerts \| chat \| new \| solo \| buy-credits` | Opens that screen (`starts` and `results`: Setup's screens with `Screenshots.setupKnob`; `alerts`: Account › Alerts, with `-tab account`) |
| `-screen usage \| connect-apps \| connect-app \| devices \| new-taf \| coach \| coach-chat` | The iPad reference set's screens over the sample (`ReferenceScreensTests`): `usage` and `connect-apps` select their sidebar item (`Screenshots.sidebarScreen`), and `connect-app` also opens the app with the most connections, each under its taf (`Samples/grants.json`, its agents mapped to the sample's tafs); `coach-chat` opens Coach on a sample conversation (`Samples/coach-chat.json`, read as tafs cloud's), drawn though the sample starts no Coach (`Screenshots.coachChat`); `devices`, with `-tab account`, pushes Devices in Account, with Add a device; `new-taf` opens + New's job gallery; `coach` opens Coach mode, empty. Connect apps and the gallery read tafs cloud's answers kept in `Samples/` (`SampleScreens`), and Devices three sample devices, only with `-screenshots YES` over the sample |
| `-screen calendar \| calendar-week` | Opens Calendar on today, in Day mode, or in Week mode on today's week (the Today pill already today): an iPad's whole-app sidebar selects its Calendar item, the phone opens it as Home's button does; over the sample it reads nothing from tafs cloud. CI's `languages` set shoots both, and the Overview (`-tab tafs`), on the 13-inch iPad in French, Portuguese, Korean and Japanese with `-signedIn YES` (`fr-ipad-calendar-week.png`…) |
| `-browser YES` | Browser batch 2's screens over the sample (`Screenshots.browser`): Connect apps' ways and saved sign-ins (`Samples/connect-apps-browser.json`; with `-tab account -screen connect-apps`, Connect apps pushed in Account), Needs you's sign-in cards (`Samples/sign-ins.json`), and a taf's setup with a cloud browser connection (`Samples/taf-setup-browser.json`, with `-screen setup`), the sample taken as managing the taf. `-browserSheet YES` also opens the connection no version uses. CI's `browser` set shoots the four, light and dark |
| `-landscape YES` | The iPad's window turned to landscape, for its screenshots |
| `-signedIn YES` | The iPad's sidebar laid out as for a signed-in account, its screens and Coach above the account, over the sample's tafs: a layout shot, nothing read from KIFF |
| `-pack <id>` | The Add credits screen with that pack alone |
| `-narrow YES` | Laid out at Slide Over's width on an iPad |
| `-sampleReplySeconds <s>` | The sample taf answers slowly enough for a UI test to see each part |
| `-listSettlesOnReturn YES` | The list opens on its first taf, and its last taf moves to the top each time the app comes back (`ListTapUITests`) |
| `-routeWalk YES` | A debug build only: the route walk's hook ([below](#the-app-maps-walk)) |

## Served words

tafs cloud serves the apps' words for each shipped language (`GET /v1/app/words?lang=`, docs/languages.md), so a words or
translation fix merged to `app/strings` reaches the iPhone and iPad at the next tafs cloud deploy, with no new build. The
rule is the shared one (`app/strings/served.py`, `vectors/served-words.json`), the same in every app:

- **When it asks:** when the app opens or comes back, at most once an hour per language (`ServedWordsStore.opened`), with
  the kept pack's `ETag` and no session, so it works before sign-in too. A language picked in Account asks for its own.
- **What it keeps:** one file per language in Application Support, written whole. A 304, no network, a refusal, a pack for
  another language or one that isn't a pack keep what the phone has; with none, the build's own lines stand.
- **When it shows:** a kept pack is laid over the catalog (`Words.served`) before the first screen is drawn, when the app
  comes back and after a language pick, never under a screen on show: a pack asked for now shows from the next return.
- **Which lines:** a served line stands for a key only where this build's own line allows it (`ServedOverlay.lines`, by
  `ServedWords`): the key is one of the build's plain lines (`words_values.json`'s `plain`, written by
  `app/strings/generate.py`), it isn't held (`held.json` as it was when the build was made), its placeholders are the
  build's token for token, and it adds no hidden or direction character, markup, address or phone number. A count keeps the
  build's plural forms.
- **Format:** a served line is written as the catalog writes it (`{name}` as `%1$@` by its place, `%` doubled in a line with
  values) and read back the same way; `ServedWordsTests` checks every shipped language's lines both ways.
- **Off** in a screenshots or UI test run (`Screenshots.enabled`): its screens read the build's own lines, and nothing is asked.
- The watch, the widgets and the notification extension read the build's catalog only.

## What the app says it is, and a sender it doesn't draw

- **`X-Tafs-App`:** every request to tafs cloud says the app and its build (`TafsCloud.app`, beside `X-Time-Zone`): `ios/<build>`
  on an iPhone or iPad, `maccatalyst/<build>` on the Mac App Store app built from this code, whose builds are numbered
  apart from the iPhone's and the native Mac app's (`macos`). The build is `CFBundleVersion`. tafs cloud offers Talk, and a
  call's turns in the chat, only from builds that read them (docs/voice.md). Never to KIFF or planque.
- **A sender it doesn't draw:** a thread's message from any sender but `owner`, `taf` and a call's `voice` (one tafs cloud
  adds later) is left out (`ChatMessage.Drawn`), never a failed read. A message of a known sender that doesn't read still
  fails the read. A taf's chat asks for a call's turns (`?spoken_turns=1`) and draws them, a spoken `owner` as `said` and
  the voice's as `voice` (docs/voice.md, "On iPhone and iPad").

## The taf layout and KIFF's words

- **The bar** (`TafsBar`, in `TafsApp`'s `RootView`): **Account · Tafs · Needs you · Record**,
  then **Coach**, a filled ink button that opens Coach mode, shown only when
  `signedIn && mode == .kiff && mayUseCoach`. Along the foot on a compact width, below the
  screens so a chat's field stays above it, and hidden while the app's own keyboard is up (not
  for a system alert's, such as "Sign in to Apple Account", or another app's beside it). Each tab is
  built the first time it's opened and then kept. Account is `SettingsView`; ⌘1–3 open Tafs,
  Needs you and Record, ⌘, Account, ⌘K Coach.
- **On an iPad's full width, one sidebar for the whole app** (`HomeSplitView(tab:coachAvailable:)`,
  the owner's layout), in place of a rail beside the Tafs tab's own sidebar:
  - **at the top,** the mascot and "tafs": the way to the tafs list (the Overview screen, every taf),
    which is what opens first;
  - **the app's screens as items:** Needs you (with its count), Record, Calendar, Usage (Plan &
    usage) and Connect apps, then the held calls. With Calendar an item, the Overview has no calendar
    button of its own (`calendarInSidebar`);
  - **only the tafs relevant now** (`AppModel.relevantNow`), and those being set up. The rest are
    in the list behind the mascot:
    - **tafs cloud decides** whenever Home sends `relevant_now` for a taf (kiff/tafs#1320), on its own
      clock, so every app lists the same tafs. Pausing a taf or changing where its results go keeps
      that flag until Home is read again;
    - **with no flag** (an older tafs cloud, or an agent tafs doesn't run), the app's rule: an item in
      Needs you (a held call, a step it handed over, a knock at its door), or a run or a change in
      the last 24 hours (`last_run`, `last_change`). A flag that isn't true or false counts as none;
  - **at its foot, always in sight:** Coach, then the account button, which says who is signed in
    and opens Account beside the sidebar.
  - **the detail pane is the app's cream, edge to edge,** at every width and in split view: the
    Overview's centred 980-point column stretches to the pane, and every list in it (Connect apps, an app's
    connections, a connection, what a Card counted) hides its grey for `screenBackground`;
  - **the Overview's table** shows who uses a taf under its name ("Support · 3 people") on up to two lines, the count held
    together (`OverviewView.peopleLine`): a medium window moves "1 persona" down whole, never "1 per…".
  - **the Overview's Needs you** lists the held calls, then, when Needs you counts more (a Coach chat,
    a step, "Did this happen?", Card units, as tafs cloud's `needs_you.count` does), one line in its
    words that opens Needs you (`OverviewView.showsRest`). So "Needs you · 3" beside "No tafs yet"
    still shows what waits.
  
  Each item opens its existing screen beside the sidebar (`HomeSelection`). The app's tab and the
  selection follow each other, so a notification, a drive or a shortcut that opens a tab opens its
  screen here, at launch too (a tab asked for before the sidebar drew opens its screen, not the tafs list); ⌘1
  from a screen goes back to the tafs list. Each item is in the drive's
  registry, as the rail's were. Account and Record are built again on each pick, not kept as the
  phone's tabs are. The iPhone keeps the bar.
- **Plan & usage** (`UsageView`, opened from Settings' Plan card and Home's plan line), with
  credits as the balance ([accounts.md](accounts.md#credits-and-plans)). Every line is tafs
  cloud's or KIFF's, as written; the app adds nothing but the order:
  - **The balance** (`BalancePanel`), from `GET /v1/usage/balance`: `words`, a bar at
    `meter_pct` (none when it's `null`), `detail`, the `warning`, then **Raise the limit** where
    `raise` is set, **Add credits** (`BuyCreditsView`) where `buy.packs` is, and Solo
    (`SoloView`) where `buy.solo` is, under **Choose a plan**. Once KIFF sells more than Solo
    (`AppModel.plansOffered`), that's one row per plan in KIFF's name and line (Solo · 500, Solo
    Plus · 3,000, Solo Max · 12,000 credits a month), each opening the page titled **Choose a
    plan**, so Plus and Max are never only behind a row called Solo. Under Solo's line (or under
    the rows), `buy.coach` says what Coach's help includes, tafs cloud's sentence as kiff.dev says it; none sent, or a
    blank one, no line. "Add credits" shows only once Solo runs. A 404 shows no balance, and a
    failed read keeps what was read with tafs cloud's words above it.
  - **The plan cards** (app 1.2, `PlanCards`, `AppModel.offering`): when KIFF's offering
    (`GET /v1/offering?channel=apple`, for the App Store account's country, `StorefrontCountry`) lists
    plans, Plan & usage draws them as cards itself under **Choose a plan**, in place of the rows above
    (no row opens a page of every plan), with what a purchase that didn't finish says, Restore purchases,
    and Terms and Privacy under them; the purchase page draws the same cards. On a phone, one at a time,
    switched with the plans' names at the top (on the purchase page also a swipe, with dots), opening on
    KIFF's featured plan; on Plan & usage the card is drawn at its full height, so only the page scrolls. On an iPad, side by side,
    the featured one outlined with the only filled button. Each card: name and badge, who it's for, the
    App Store's price with KIFF's "a month" line, KIFF's credits line with the bar to scale, the price
    per 1,000 credits worked out from the App Store's own price (rounded half up to the currency's minor
    unit), what's included, and **Choose {plan} · {price} a month** only where KIFF marks it `buy`
    (`AppModel.subscribe(_ item:)`); Current plan on the account's; KIFF's `scheduled_line` on a plan KIFF
    marks `scheduled` where a tap wouldn't buy (the App Store already holds the move at the renewal, a downgrade chosen
    in the period, so Choose would ask for the same change again; a mark with no visible line is any card, as Android's
    `cardSlot`); KIFF's billed-elsewhere line in the buttons' place when another store bills it; KIFF's renewal line under the cards. With no plans
    offered, or the offering unread, the page is as before.
  - **The packs** (`AppModel.offeredPacks`): the First month pack comes first, only where
    `buy.first_month` is set and `ready`, then the packs that can be bought again
    (`Store.offered(firstMonth:)`). Not ready, it isn't listed: never alone or greyed. KIFF
    lists it with no App Store product today, so iPhone and iPad don't show it yet.
  - **Who manages billing** is KIFF's `billing.manage` in the account's capabilities
    (`AppModel.managesBilling`), as on Android: they see members' open requests, with Raise the
    limit or Approve, and never **Ask an admin**; anyone else sees Ask an admin, or their own
    request waiting. Not KIFF's usage `can_add_tasks`, which it has sent as false since credits.
  - **Prices are the App Store's, read each time.** Every price shown is StoreKit's `displayPrice`; KIFF
    sends product ids only. Plan & usage reads them again each time it opens, and a change of the App
    Store's storefront (`Storefront.updates`) drops every price at once and reads them again, so a price
    from another storefront is never shown beside Apple's sheet (`Purchases.load`, `storefrontChanged`).
  - **After a purchase.** Solo's page closes and Plan & usage says "Solo is on…" (`billing.solo_on`) only
    once KIFF reads the plan as Solo after the purchase (`AppModel.subscribeSolo`), never on the App
    Store's "purchased" alone; pending, not recorded or cancelled keeps Solo's page with its message.
    Add credits says what credits buy (`billing.credits_buy`) above what packs are for, and each pack's
    whole row is its button, off until the App Store has priced it.
  - **Restore purchases** stays on Solo's screen and Add credits, as the App Store asks. A
    restore that finds nothing says "Nothing to restore.", never "Purchases restored."
    (`PurchaseOutcome.nothingToRestore`).
  - **Raise the limit** (`AppModel.raiseLimit`): Face ID, then KIFF's `PUT /v1/me/usage/limit`
    with `raise.from_cents`, signed by the device key, as Go on was. Then the balance is read
    again. If that read fails, only **Read it again** is offered, which signs nothing. A
    `limit_changed` refusal reads the balance again and offers the raise from the new limit;
    `limit_ceiling` says to contact KIFF. While the phone can't approve, `ApprovalGate` stands
    in the button's place.
  - **Credits** (`CreditsViews.swift`): the **Credits** panel (`CreditsPanel`), from
    `GET /v1/usage/credits` ([accounts.md](accounts.md#credits)): Last period · This period, the
    period's `words`, each taf's row, Coach's row when there is one, then `not_counted` and
    `note`. The last period is read again with each refresh once it has been read. A taf's row
    opens its runs (`TafCreditsView`, 50 a page with More runs), each with its time as a short
    time in the account's zone, as on Android, and a run opens its request
    (`KnobRequestDetail`) while `opens` is true. The row for tafs removed since doesn't open. A
    404 shows no panel, and a 503 shows tafs cloud's `words`. The panel is left out where the
    balance's `credits_panel` is false (no plan and no run lately); a tafs cloud without the
    flag shows it (`AppModel.showsCreditsPanel`).
  - **Who bills and requests** (`PlanViews.swift`), after the balance and before the credits,
    as on Android: from KIFF's usage read, which the app reads only for `plan`, `store`,
    `billing` and `requests`. Someone who manages billing answers a raise with **Raise the
    limit** and a pack by buying it for that request, or declines either, signed. Anyone else
    asks an admin (`AskAdminView`): for a raise on Company (KIFF's `team`), for a pack on Solo
    while packs are on sale, with the request lines both apps share.
  - **A taf's Usage row** (its Card tab, for those who manage it) opens its credits this period,
    its runs (`TafCreditsView`), as on Android.
  - **A Card in force reads in KIFF's own words** when tafs cloud sends them (`cards[].lines`, KIFF's mandates
    read): what it opens and its purchase rule ("Buys: asks you each time · up to €5 a purchase · …"), drawn as sent
    (`visible`, blank lines left out) in place of the app's words for its limits, as a draft's are on the signing
    screens. A draft's several Cards shown as one keep each Card's lines apart, and are drawn in KIFF's words only when
    every Card it shows (`ids`) has its own; else the app's words show them all, so no Card's limits are left out. Without
    them, the Card reads as before. All or nothing: a list with any entry that isn't text, or a field of another
    shape, is none (the app's words show), never the Card minus a line; the Card is still read.
  - **Settings' Plan card** (`PlanRow`) shows `plan_line` in `plan_tone`'s colour, and
    **Home** (`PlanLine`) shows `home_line` when it's set. Both are read with each refresh.
  - **A chat, Coach or Run now refused for credits** (409 `credits_used_up`, `limit_reached` or
    `no_plan`) shows tafs cloud's `words`, with no Retry, and the message stays in the composer.
  - **Run now that starts no run is no failure** (`runNowWords`): a taf that checks its work first
    answers `session: null` with tafs cloud's `words` (nothing new since the last run, or why its
    check ran nothing), shown as they are under Run now until the next one. The app writes no line
    of its own, and an older tafs cloud's bare `null` shows nothing.
  - **Gone:** the tasks, packs of tasks and counted tasks, AI use and Go on, and the plan's
    trial.
- **Record** (`RecordView`): signed in, a search box and Export receipts above the list
  ([The Record across tafs](#the-record-across-tafs)); chips for "All tafs" and each taf (its
  colour) above the type filter, combined with it. Each entry starts with its taf's dot and name; each day's header
  shows that day's spend (`RecordView.spent`, a sum per currency of the money moved).
- **A taf's tabs** (`TafDetailView`): **Chat · Activity · Card · Setup**. Activity: for whoever
  manages it, its doors' knocks first (`TafKnocksPanel`: Do it, Pair them, Ignore, as on Android),
  then the taf's Needs you items, its work and runs, then its record by day (`ActivityFilter`: All, Done, Held,
  Refused). Card: the Card, its limits, how they're counted, usage, Halt, Revoke (a view-only session gets "To revoke
  this Card, use a device that can approve." in its place, as Android 104; docs/approvals.md). Setup: The job
  (Improve in Coach), Starts when, Connected apps (`ConnectionsPanel`: **Choose actions**, through Coach, for one signed in with none chosen, then **Connect an app…**), Results go to, what it
  remembers, Versions, Pause (sample mode) and Remove for good. Remove's confirmation says what goes with the taf
  before Face ID: tafs cloud's words from `GET /v1/tafs/{id}/removal` ("GitHub goes with it. Stripe stays: Chargebacks
  uses it."), read when Remove is tapped and ending nothing (`AppModel.removalWords`). Without them, it says only
  what always goes.
  The removal leaves the taf's connections to tafs cloud, which ends them in every status as one of its steps: the
  phone sends no disconnect of its own and asks for one Face ID, the removal's. The result says "Its access to
  apps is removed." only when tafs cloud lists `connections` as removed, and names "access to apps" among the steps
  left when it lists it as failed (`AppModel.removalCards`, `removalStep`).
  **Face ID closed, or a face not recognised, is never silent** (`ApprovalReadiness.notDone`). Remove for good says
  "Not removed. Nothing changed." (`taf.remove.not_confirmed`, as Android), a taf's Discard "Not discarded. Nothing
  changed." (`setup.discard_not_confirmed`), and signing a device out or removing a passkey "Cancelled. Nothing
  changed." (`approval.cancelled`), where nothing is left waiting.
  A key that couldn't sign says why. Nothing is sent either way.
- **Setup › Starts when** (`StartsWhenView`, `TafSetupViews.swift`), from `GET …/knob`
  `wakes`: its schedule with − and + through the stop's `size.choices` (`adjustKnob`), Skip it /
  Run after (`setting.busy`), app events with **Approve** (`AppEventApprovalSheet`, the signed
  subscription at planque) or **Listening** and **Stop**, doors with **Edit** (`DoorsView.only`,
  one door's screen) and **Add a door…**, follow-ups with **Remove** (`DELETE …/follow-ups/{fid}`),
  and **Pause every start** (`POST …/pause`; a 502 reads "Not every start could be paused. Try
  again."). A change made here (`PUT …/knob`) waits as the taf's next version in `KnobPendingPanel`, made live with Face ID.
- **Setup › Results go to** (`ResultsGoToView`): Reply to the sender, Alert our phones and Email
  me change at once (`PUT …/results`, `setResultPlaces`), switched from the live taf's `results`, never
  a waiting version's (`ResultsGoToView.liveBuiltIns`); each connected app's place turns
  through its stop's other choice, as the next version (`PUT …/knob`). At least one of tafs' own places stays on,
  as tafs cloud requires (`PUT …/results` and `PUT …/knob` alike): the last one's switch is
  disabled, even while an app's place is on. Replies given up on show **Send again**, and a failed read of its work or Send again is said
  there (`workErrors`).
- **Account › Alerts** (`NotificationSettingsView`): two lock-screen examples, Alerts on this
  device (Turn on alerts while off), Sound (off and greyed while alerts are off, its choice
  kept), and What alerts you, read-only, drawn only with something in it; "A taf answered
  someone" lists tafs cloud's `phoneAlerts.answering.tafs`. Turn on alerts,
  here and in the offer of alerts, asks for notifications and no Face ID: KIFF's alert target is
  signed by the device key, which needs no prompt (`turnOnAlerts`, `AlertsTests`).
- **The AI-data consent** (`AIConsentView`, `TafsCloud+AIConsent.swift`; docs/accounts.md, "Your data and the AI"): a
  full screen with tafs cloud's words as sent (`GET /v1/me/ai-consent`: title, lines, Allow, Not now), and no line of
  the app's own. It comes up after sign-in while the person hasn't allowed it, and whenever tafs cloud refuses a
  model turn for want of it (403 `ai_consent_required`, from any route: read once in `TafsCloud.refusal`). **Allow**
  sends the version of the words on the screen (`POST {version}`); an older screen's yes is refused with the new
  words, which then show. **Not now** closes it and sends nothing; a refresh doesn't put it up again, a refused turn
  does. **Account** shows tafs cloud's "AI use: allowed" with **Withdraw** (`DELETE`), or the screen's title to open
  it. A tafs cloud without the route asks nothing.
  A screen missing its title, a line, Allow or Not now isn't drawn, as on Android. A message or a card's answer refused
  for want of it goes back where it was (the composer, with its files; the card, as chosen), with no Not sent row.
- **Account › Language:** the language tafs's lines are in, by its own name ("Français", "Polski",
  `AppLanguage.name`), so someone in a language they don't read still finds theirs, and **Change
  language**, which opens the app's own list (`LanguagePicker`), as on Android and on a Mac too. The device's
  language comes first ("This iPhone's language", `settings.language_device`), then the 8, each named in
  itself, and the one in use is marked. A tap applies it at once, with no relaunch: the lines are read from
  that language's catalog (`Words.bundle`, `AppLanguage.choose`), every screen draws again, and tafs cloud and
  KIFF are read again in it. It's kept for the next launch (`tafs.language`), and iOS's own Settings › tafs ›
  Language shows the same (`AppleLanguages`). The device's language clears both.
- **Account says who is signed in once** (`AccountLines`): the account's name, then "Signed in as" only when the
  email differs from it (a Solo account is named after its owner's email). The account's id is on the account's
  own screen only. People & groups' first line is the count alone for such an account.
- **Setup › Connected tools** (`ConnectedToolsRing`): one node per app (`ConnectedToolsRing.nodes`),
  the connection with actions in front; another sign-in to the same app is under Other
  connections in its sheet, with its own Disconnect. Starts when and Results go to are rows
  with a caret, no "Open" beside them (it read as their value).
- **Dark:** each `Theme` colour has a light and a dark value (`Color(light:dark:)`), the values
  the owner reviewed, the same as Android: background 141311, panel 1F1E1B, raised 2A2824, ink
  F2EFE9, soft A8A49C, dim 96918A, line F2EFE9 at 12%, amber FF8A1F, amberText F0A45A, ok 4CC38A,
  no FF8A73, blue and coach 7FA2FF. Text on an ink, Coach, green or red fill is `Theme.onFill`
  (white in light, 141311 in dark); text on the brand gradient stays white in both.
  `AccessibilityTests` checks contrast in both.
- **Checks:** `SetupUITests` covers the bar, Starts when (an event's filters before its
  approval) and Results go to, with `Screenshots.setupKnob`. CI's screenshots add Setup, its two
  screens, Account and Alerts, dark on iPhone and iPad, and the iPad in landscape (the iPhone
  is portrait only).
- **KIFF's words for a connection** (`ProfileWords`): a grant whose request carries a
  `kiff.profile.v1` shows KIFF's words for it, read with the person's session
  (`POST /v1/profiles/words?v=2`: `kiff.words.v2`, v1's lines less KIFF's bookkeeping; v1 or v2 is taken and
  signed as KIFF sent it, as on Android) and checked against the profile's digest and their own before
  they're shown, verbatim and in order. Approving signs both digests into planque's approve
  body (`kiff_profile`). The tests use KIFF's vectors in `TafsTests/ProfileVectors/`.
- **The Slack door** (`SlackDoorSheet`, from Add a door… in Setup › Starts when): the taf's Slack bot
  connections (planque's grants, connected, the taf's agent, marked `connector:composio:slackbot`,
  or `request.connector.toolkit` until the mark is there), then the channels it sees
  (`GET …/grants/{id}/channels`, from planque). Picking a channel asks Face ID once: planque
  subscribes it (`POST …/grants/{id}/triggers {account, slug, channels}`, device-signed; planque
  builds the subscription from the channels), then tafs cloud makes the door
  (`POST …/doors {app: "slack", grant, channel}`). The door keeps the subscription's id (`trigger`); if the door can't be made, the subscription
  is taken back. Removing it is the reverse: the signed `DELETE …/grants/{grant}/triggers/{trigger}`,
  then the door. If the phone cannot sign the subscription's removal, the door stays and the app asks the owner to reconnect first. Pairing asks for a Slack member ID.
- **Connect apps** (`ConnectAppsView`, from Account): `GET /v1/connect/apps`, searched as the
  owner types, in tafs cloud's order and words. Rows show only the app's catalog title;
  internal provider ids are not shown. "Not listed? Ask Coach" appears when `by_key`.
  A row's Connect button is as wide as its words, never the row: stretched across an iPad it read as a field.
  Connecting (`POST /v1/connect/apps/{entry}`) opens the approval as a sheet over the list,
  with KIFF's words: approve first, then sign in at the vendor, as for any connection. An
  API-key vendor takes its key in the sheet: planque gets the key in `Planque-Vendor-Key`, and
  the device signs only its SHA-256 with the grant's digest. Its list and open approval are cleared when the account changes; delayed replies from the previous account or a cancelled search are discarded.
  **Coach's approval card holds no field for a key** (`SetupApproval`): a secret typed in the chat reads as handing it
  to Coach. When planque says the connection is approved with its key and it isn't connected yet, the card's one button,
  "Give the key on a secure sheet", opens this same sheet full screen, outside the chat (`ConnectApprovalSheet`,
  `needsKey`). Once the key is given and its receipt closed, the card is approved as any other: tafs cloud reads the
  grant, connected, and answers Coach. The key never reaches tafs cloud or Coach.
  **An approved card folds to one line that says what was signed:** once KIFF took the signature for the card's draft
  (`AgentDraft.signed`: confirmed, or its key claimed since) and the draft holds tools, the line names the Card first,
  before Coach's title for the card and also when it reads "Already approved", and draws KIFF's own lines for the draft
  this phone read under it (`OutcomeLine.detail`), never the connection's words for its key. A card answered while
  its draft isn't signed keeps Coach's title and draws no lines. A tap opens the whole card again.
  **The key's sheet looks and acts protected** (`docs/secure-connection.md`). Its words are tafs cloud's, read by the
  grant (`GET /v1/connect/grants/{grant}/sheet`, `TafsCloud.ConnectionSheet`), with this phone's signed grants
  read (`Planque-Device-Signature`), as Connect apps is:
  - **The title:** the vendor's logo (tafs cloud's own, or none), a lock, the host, and tafs cloud's title.
  - **Three plain lines:** what it may do, that the key is sealed, and that it can be disconnected. The phone draws
    the words; a line's `kind` picks its icon. **"Read only" is checked against the grant the phone read from the
    connection server** (`SecureKey.saysTrue`): at least one tool, every one a read. A sheet that says it of any
    other grant shows "This request doesn't match what it shows", with nothing to paste or sign.
  - **The key is pasted, never typed.** The sheet has no text field. Apple's own paste button reads the clipboard only
    on that tap, so iOS asks nothing more. Only the key's last 4 characters are drawn (`SecureKey.last4`; none for a
    key shorter than 12), and the clipboard is emptied. Under the pasted key, tafs cloud's line for what to do next
    (`paste.next`, "Key pasted. Tap Connect") where it sends one.
  - **One legal line**, with its two links as tafs cloud sends them. A link that isn't https is words alone. It sits above
    Connect: what the tap agrees to is in sight before the tap.
  - **Connect**, behind Face ID, right under the pasted key, the Card when it signs both, and the legal line: never below the
    technical lines. The key goes to the connection server as before.
  - **Details**, collapsed: tafs cloud's technical lines, and the connection server's own text, which its digest covers.
    KIFF's words for a profile, and a digest that doesn't match, stay in sight above it.
  - **The receipt**, on the sheet: tafs cloud's line with the last 4, **Done**, and **Disconnect** (asked first, then
    Face ID). The key is forgotten as soon as it's given, and the last 4 when the sheet closes. Disconnecting there
    leaves Coach's card unapproved.
  When tafs cloud's words can't be read, the sheet draws the app's own lines as before, with the same paste button
  and no text field.
  **A question card answered in words, or taken back by Coach, closes** (`QuestionsCard`, `SetupThread.recorded`): served
  `wrote`, it folds to "You answered in your own words."; served `no_answer` with `taken_back`, to tafs cloud's own words for
  it ("Taken back by Coach"), or "Coach changed this request: see below" where it sends none, never as answered. Neither
  offers its choices beside the person's answer. One served `no_answer` with no mark stopped waiting, and folds to "It
  stopped waiting, with no answer.", as the other apps draw it. An approval card taken back or written past folds the same way (`SetupApproval`), never drawn live with Approve.
  **A waiting connect card is headed by tafs cloud's own title** ("Connect Stripe to Refunds"), drawn above planque's
  line in every waiting state, a draft or none: tafs cloud titles the card by the grant's own taf, where planque's line
  names the app alone. Coach's own words for the card are never drawn there; tafs cloud takes them away.
  **A later approval card whose connection is already connected** carries tafs cloud's mark (`connection: {done,
  words}`, `SetupComponent.Connection`): the card draws that line and the Card, never the connection's text again.
  **The direct connect of a connection already connected with no Card left to sign** (a sign-in card, Connect apps:
  `AppModel.connect`) approves nothing and says so (`coach.nothing_to_approve`, "Stripe is already connected. There's
  nothing new to approve, so nothing was approved."), and a sign-in card answers Coach `failed: …` with it, never
  "signed in", as tafs cloud answers an approval card and as on Android. No Face ID and no call to planque.
  **A taf's own Connect again** (`connect_again: {grant, app, title, words, done_words}` on its Setup page,
  `ConnectAgainPanel`, `AppModel.connectAgain`): when a connection's sign-in expired, the taf's Setup shows tafs
  cloud's words and its button first, for whoever manages it. The button signs that same connection in again
  (`reconnectApp`, planque's approve for `grant`), so the taf keeps its tools and Card, never a trip through every
  app; the taf is read again, and once planque says it's connected the taf shows `done_words`. Read leniently: one
  without its connection or words reads as none.
  **What the fingerprint covers** is tafs cloud's mark too (`signs: {card, words}`, `SetupComponent.Signs`), set from
  the same decision as the step it then asks, since the phone learns the step only after the tap. With `card: false`
  the Card is the one approved next: drawn under tafs cloud's words ("Its Card: you approve it next") with its lines
  dimmed, never under its own title as if signed now, and not drawn at all without words. An app's first sign-in has
  no draft yet; its card still draws tafs cloud's words when it sends them (`SetupApproval.cardNextWords`), so the
  owner knows a second approval follows, as on Android. With `card: true`, or no
  mark from an older tafs cloud, the card draws the Card as before, and tafs cloud's `words`, when it sends them (what
  the taf hands its result to, say), are drawn above the Card and outside it (`SetupApproval.cardNowWords`): plain text,
  cut at 160 characters, never one of KIFF's lines and never in what's signed. The mark comes on Setup's thread read with this
  phone's signed read of its connections (`Planque-Device-Signature`) and the steps it signs
  (`?can=tools_and_cards,key_and_cards,signs`, `AppModel.stepsSignedHere`); without the proof, the cards come unmarked.
  `signs` says this phone draws the mark, on the read and on Approve: only then is a held sign-in's first tools asked
  with their Card in one fingerprint; a phone without it keeps two steps.
  At Approve, the step tafs cloud asks must sign the Card as the mark said (`AppModel.stepMatchesMark`): a Card drawn
  as signed with only the connection asked, or drawn as next and asked now, is out of date. Nothing is signed, and the
  card is read again, as for `read_again`.
  **A refused approval or sign-in** never shows the settled `answer`'s why, which is written for Coach ("Show the rules
  again as a new notice…"). A refused approval's `words` are tafs cloud's line for the owner, in the owner's language,
  built when the thread is read from the owner's own note only (tafs#1640), so the card draws them whole
  (`SetupThread.Answer.refused`), as Android draws `words`. A refused sign-in says only that it didn't go through. A
  refusal the phone wrote itself keeps its words.
  **Whether Approve is a tap** is on the mark too (`signs.takes`, `"tap"` or `"fingerprint"`, docs/chat.md), read
  as `Signs.takes`. KIFF's approval-window words ("No fingerprint for the next 4 minutes") may go only on a `"tap"`
  card (`SetupComponent.windowWords`, as Android 1.27.9's `windowWordsFor`): never on one that takes the fingerprint
  or has no mark. The line under Approve (`SetupApproval.approveLine`) is KIFF's words on a `"tap"` card while this
  phone holds a window, hidden while the approval runs; anywhere else it names Face ID ("Approving asks for Face ID.").
  **The approval window** is Android's (docs/approvals.md): `KIFFClient.window`, `openWindow`, `readWindow` and
  `closeWindow` on `/v1/me/window`, and `AppModel.windowWords`. On an ask with `key: window`, one Face ID over the
  ask's message opens a window (the approval key signs `kiff.window.v1`, five minutes) unless one is held, and the
  step's calls go as a tap: planque's with `planque.request.v2` and KIFF's draft confirm with `kiff.request.v2`, the
  device key with the window's id (`PlanqueClient.window`, `KIFFClient.signsInWindow`, set for that step only). A
  `critical` ask, no hint, a card not marked `"tap"` (whose line names Face ID: a window held is never used for it, so
  Approve never approves without the Face ID it promised; the owner's emulator pass, 21 Nov), a session without the
  approval key, a drive, or a KIFF without the route (404) signs as before, with Face ID. **A connection approved outside Coach's step** (`AppModel.connect(grantID:)`: Connect apps, Connect
  again, an approval card's Connect) has no ask, so its own Face ID opens the window, as on Android (tafs#1272): a
  window held from before is closed first, planque's approve and confirm go as a tap for that call alone, KIFF's
  refusal of the open (other than 404 or 405) stops it with nothing sent to planque, and the connection's window is
  closed when it ends. If planque says the window ended and the new Face ID is refused, or KIFF opens no new window,
  it stops there: the refused call is never made again, and never without a window. Without the approval key, during a drive, or with a KIFF without windows, it signs `v1` as
  before. planque's `window_required` opens a new window behind Face ID and makes the call once more;
  KIFF's `critical_key_required` or `window_required` asks Face ID again and the approval key signs it
  (`windowReconfirm`). KIFF's words are read after each approval and on coming back; a window KIFF says isn't open
  is forgotten. It closes, device-signed, after 30 seconds in the background (on coming back, if iOS suspended the
  app first), at once when the screen locks (`protectedDataWillBecomeUnavailable`) and before a drive starts; it is
  dropped at sign-out and at a new sign-in (`ApprovalWindowTests`).
  **A sign-in wider than the job is said on the card**: when tafs cloud marks an approval or sign-in card `wider: {words}`
  (the app's sign-in can't be narrowed to the taf's tools), its words go above the card's buttons, in amber
  (`WiderLine`, `SetupComponent.widerWords`), as on Android. A mark of another shape, or blank, is no mark.
  **A sign-in card names its app**: the card's `service`, else the connection's app as Connect apps names it, else
  planque's vendor in people's words (`AppModel.signInApp`, `appName`): "Sign in at Gmail", and "Sign in at the
  vendor" only when no app is known, never a connection's status. When the connection takes no approval now
  (signed in already, or past approving), Sign in asks tafs cloud's approval route, which takes a sign-in card too
  (docs/api.md): tafs cloud answers Coach and the card shows its note in the person's words, never "This connection
  is listed." Where tafs cloud can't be asked, the app's line stands, as on Android 1.27.8.
  **The key and its Card under one Face ID** (`AppModel.approveKeyAndCard`, `RequestsTogether`), when the sheet is
  opened from Coach's card and that card carries the taf's Card as a draft:
  - The sheet draws **Its Card**: KIFF's own lines for the draft this phone read from KIFF.
  - On Connect, the phone tells tafs cloud it can sign the step (`can: ["key_and_cards"]`). tafs cloud asks for it
    only when it's on there; otherwise nothing is signed here and the key goes by itself, as before.
  - The phone checks the ask is this card's (`keyAndCardIsThisCards`): its grant and the digest shown, its draft and
    the version shown. Anything else is refused and nothing is signed.
  - It builds both requests in full with one `signed_at` (`PlanqueClient.prepareKey`, `KIFFClient.prepareConfirmDraft`),
    and the approval key signs once, over `kiff.requests.v1`, the account, the time and the two request messages'
    hashes, sorted.
  - It sends the key first, then the Card's confirm, each with `v3=` and `with=sha256:` naming the other's hash. The
    Card is confirmed only for a key that went in.
  - It reports what came of both, and tafs cloud checks them before Coach hears "approved". Closing the receipt then
    doesn't approve the card again.
  - If it doesn't finish, the card's note says why on the sheet, and the key is never given by itself after that.
  **Tools added to a connected app and the Card over them under one Face ID** (`AppModel.approveToolsAndCard`), from
  Approve on Coach's card when it carries the taf's Card as a draft:
  - The phone tells tafs cloud it can sign the step (`can: ["tools_and_cards"]`) only for a Card the card drew
    (`cardDrawn`): the draft read, with at least one of its Cards' lines (limits and all) on the card, at the version shown. tafs cloud
    asks for it only when it's on there and the app is already connected; otherwise it answers as before, a step
    at a time. Approve waits until a card's Card is read, so what's signed is on screen, and it stays there until
    the fingerprint.
  - The phone checks the ask is this card's (`toolsAndCardIsThisCards`): its grant, planque's approve body exactly as
    this phone builds it for the digest shown (with KIFF's words for its profile), its draft and the version shown.
    Anything else is refused and nothing is signed.
  - It builds planque's approve and KIFF's confirm in full with one `signed_at` (`PlanqueClient.prepareApprove`,
    `KIFFClient.prepareConfirmDraft`), and the approval key signs once, as for a key.
  - It sends the approve first, then the Card's confirm, each with `v3=` and `with=sha256:`. The Card is confirmed
    only once planque says the app is connected with the tools; a sign-in planque holds is confirmed first, as on
    any approval.
  - It reports what came of both, and tafs cloud answers "approved" only when the tools are in and the Card is
    issued. Tools in with a Card that didn't follow leave the card asking for the Card alone.
  - At Approve, a step the phone didn't offer on that tap (`can`) is never signed (`AppModel.stepWasOffered`), for
    `tools_and_cards` and `key_and_cards`.
- **What a grant's digest covers** (`PlanqueClient.digestCovers`): the phone recomputes planque's
  digest before it shows or signs a grant, and refuses one that doesn't match. Without `digest_v`,
  it covers the request alone (v1). With `digest_v: 2`, it covers `{"lang", "request", "text"}`, so
  the words the person reads (`text`, in their language) and that language are what's signed. An
  unknown version, or a v2 grant without its words or language, never matches. Each grant is checked
  against planque's entry at its own position in the list, never one found by id: a list where an id
  repeats, or of another length, matches nothing, so the phone never signs one request's digest under
  another shown in its place (as Android). Every request to
  planque carries the person's languages (`Accept-Language`), for the words it writes.
- **Did this happen?** (`DidThisHappenCard`, in Needs you): KIFF's money calls whose outcome
  it can't prove (`GET /v1/me/did-this-happen`), each answered No or "Yes, it did" behind
  Face ID, signed like an approval (`POST /v1/me/did-this-happen/{proposal}`). No gives the
  Card its room back; the first answer stands.
- **Who a taf is shared with** (`ShareLine`, under the taf's name): the groups and people KIFF lists for it, never the
  person reading it. A taf only they use reads "Not shared", and one they share names the others alone. "You" is the
  person KIFF marks so, or the one whose email is the account read's.
- **A message refused because of a halt** (`UnsentBubble`, in a taf's chat and in Coach's): tafs cloud's refusal says
  whether the whole account or the taf is halted (`halted`, kept on `AppModel.UnsentMessage`), never guessed from its
  words. The bubble shows tafs cloud's words and **Resume**, which opens that Halt screen: the account's, in Coach's
  chat too, or the taf's own. Resuming there is the person's act behind Face ID; the bubble resumes nothing by itself.
  Retry then sends the message.
- **Halt all's words** (`HaltScreen` with no taf): tafs cloud serves its ⓘ sheet (`sheet`) and, when mail or app events
  wait, Resume's line on what runs first (`held_line`) beside `halt` in `GET /v1/halt`, and the app reads both from there
  (`TafsCloud.HaltResponse`). The ⓘ is drawn only from a whole sheet, and the line only as served, under Resume; with
  neither, nothing is drawn, never the app's own words.
- **A held call's card** (`HeldCallCard`, in Needs you) has the decision on its face: KIFF's
  amount, the action, and the Card rule it crossed, from KIFF's record. The action leads (the design book's page 3):
  - With no amount, the summary is drawn at an action's size (`leadsWithMoney`), so an identifier never reads as supporting
    text. The taf's name, the summary and its context wrap however long they are, never shortened with an ellipsis.
  - KIFF's ask sits in its own amber band right above the answers, after Details, with "nothing is sent" right before the
    buttons. The card's one VoiceOver sentence already says the ask, so the band isn't read twice.
  - Only the eligible primary action takes the filled style. The other choices (next steps, Change, Refuse) sit side by
    side, and stack at the accessibility text sizes, so each stays in the card (`HeldMovesTests`). Under them, **The taf
  says**: what the call is on and the customer's reason, in the taf's own words, as KIFF keeps
  them with the hold (`taf_about`, a business reference such as "Order 1042"; `taf_reason`).
  - They may come from a customer's text, so each is one plain line, drawn verbatim
    (`KIFFMapping.tafWords`): no markup, no link, line breaks and control characters as spaces,
    cut at KIFF's 120 and 280 characters.
  - They never stand in for KIFF's amount, rule or action, and nothing is read from them.
  - The gateway's `kiff_about` and `kiff_reason` arguments aren't listed again under Details,
    where the ids stay (`TafSaysTests`).
  - Every other argument is written out in full under Details, never "…" (`KIFFMapping.details`): a plain one on
    its line, a list's items (1, 2, …) and an object's fields below its name, two spaces deeper each level, keys in
    code point order at every level, an empty string below the top as `""`, and a line break or control character
    as a space, so a held browser call's `steps` are what the owner reads before approving. Every app writes the
    same lines, from `contracts/held-arguments.json` (`ContractTests`).
  - The one argument left out is the one the amount line draws above (`KIFFMapping.amountKey`), and only while it carries
    exactly the figure drawn: a percent or a month count KIFF also lists as a parameter, such as a coupon's, is written,
    and so is an `Amount` beside an `amount`, or an amount of another value, since that's what goes to the vendor.
  - The arguments are read from KIFF's own bytes (`HeldArgumentsReader`, the Mac's reader), never through `Double`:
    a number is written from the text sent, every digit kept, with no exponent and no trailing zero after the point
    (`plainLiteral`). One whose plain form would pass 100 written digits is written as sent (`1e400`), so a taf's
    `1e999999999` is never a billion zeros. `JSONDecoder` reads the held list without them (`apart`): on iOS 16 it
    would refuse the whole list for one number out of `Double`'s range. A key sent twice shows the last, which is
    what runs.
- **Allow this from now on** (`HoldAllow`, `AllowSheetView`; `docs/allow-from-now-on.md`): a third answer on a held
  call's card, beside Approve once and Refuse, that changes the Card so calls like it go on their own.
  - **The button** is the app's own rule, from the held call KIFF sent, with no request (`AppModel.offersAllow`):
    the account's capabilities name `holds.allow` (the service says when the feature is live, and the app never
    guesses: no list, no button), the person manages Cards, the call isn't Coach's install, and every breach is one a Card change can lift
    (`per_action_exceeded`, `limit_reached`, `resource_not_on_card`). The held call keeps its agent and its
    breaches' outcomes for this (`HeldCall.agent`, `breachOutcomes`).
  - **The tap** posts `/v1/tafs/{id}/holds/{exception}/allow` (`{}`, or `{"round": true}` for "Round up to …"). The
    app never rounds. No offer, for a reason this app knows or not, shows tafs cloud's words with nothing to sign.
  - **The sheet** shows tafs cloud's change before and after, KIFF's own lines for each Card that changes, what it
    would have let go when tafs cloud says, and the switch "Let this one go out too".
  - **The phone reads KIFF's draft itself and signs only an exact match** (`HoldAllow.matches`): the draft is for
    the held call's agent (and made from this call, when KIFF says); it retires no Card and adds none; each changed
    Card is one the offer names and reads exactly as the Card in force with the one offered change made: a limit
    moved, in the offer's unit (and window, when it names one), or, for a `resource` change, exactly the scope's values
    in force plus the offered one. Every other term is compared (`HoldAllow.Terms`): each action's caps, scope, states
    and next steps; each total's window, measure and per-item parameter; what happens past a limit; who holds the Card;
    where it applies; when it starts and ends, compared as the instants the times name, so one written with another
    offset is the same. A text that can't be read as a time equals only the same text, never a time. A draft that sets how long a hold waits, or revokes, is refused. Anything else shows "This change isn't what was offered", with no
    sign button. A draft that couldn't be read shows the error alone.
  - **One Face ID** signs the version the phone read (`tafs.cards.v1`). With the switch on, the confirm names the
    held call and the version of it the person saw, so KIFF lets it go under the same signature. With it off, the
    Card changes and the call still waits. Rounding up keeps the person's switch.

### Connect apps

A connected app (“Connected ✓”) opens its connections (`AppConnectionsView`, `AppModel.connectionGroups`), in four parts:

- **A connected app always opens** its connections, never a tap that does nothing. A device that doesn't read the
  account's connections (planque doesn't list them to it, or a session without its key: `readsConnections`) says so
  there, in the shared words, instead of an empty list. A device needn't have set connected tools up itself to read
  them: an iPad signed in after the phone did reads them as Android does, since planque lists them to any device KIFF
  knows (`AppModel.planqueReads`), and its Chromes with them. A connection's approval still sets it up first, and so
  does each of planque's writes those lists draw a button for (Disconnect, a key's Sign in again, Change files, Clear
  removed, a Chrome's Remove and Switch: `setUpForWrite`), behind its own Face ID, so none does nothing.
- **Sign in again on a connection this device hasn't listed** reads the connections once; still without it, the sheet
  says why (the same words) and offers Close, never a blank sheet (`ConnectApprovalSheet.noGrantLine`).
- **So does an app this device holds a connection to that isn't connected** (`AppModel.opensConnections`), such as
  a sign-in whose card was declined (`listed`: signed in, not approved). Its row opens to that connection's
  Disconnect, and its Connect stays beside it. tafs cloud's `connected` keeps its meaning, since a `listed` grant
  gives no taf access. This is the same rule as Android's (tafs#1219).
- **One section per taf,** its name as the heading, holding each of the account's live grants for the app (not `disconnected` or `failed`). The tafs with a connection that needs the owner come first (a sign-in waiting, signed out, or a last call that failed), then the rest by name. A row shows the connection's name as the connection service gives it (`title`, such as “Gmail · Demo Shop”; `Grant.name`), else a direct sign-in's or a key's account, else the app's name. A managed app's `account` is the provider's id, kept only to be sent back with a door's trigger, and never drawn. Then the connection's status words, and “Also on Chargebacks' Card” when another taf's Card uses it. When the connection service draws its rows (`used_by`, `health`, `actions`; `Grant.rowFromPlanque`), each row is
  its name, "Used by" its tafs, and its health in its words, as sent; a tap opens `ConnectionDetailView`: the health,
  the tafs on it, and only the actions it offers that the app knows (`sign_in_again` by `approve` or `key`, `remove`,
  `remove_unfinished`). Remove is there, never beside the row, and asks once more in its words with `stops` before
  Face ID; a leftover gets only its own removal. Every request to the connection service sends `X-Time-Zone`, for
  the times in its words. Without those fields, the row is the app's own, as before.
- **On a row,** whoever manages the account's Cards has **Sign in again** and **Remove access**; or **Cancel** on a sign-in that never came back (“Cancel the sign-in to Stripe?”, “Keep waiting”); or **Cancel the request** on one nobody answered yet (`Grant.pendingRequest`: pending and holding no sign-in), since nothing was connected (`ConnectionFixWords.endWord`, the same rule on a taf's Connected apps). Remove access asks first, naming the one taf it ends (“Remove access to Stripe for Refunds?”, with Cancel). For a connection made with a key it says the key is deleted from tafs once no taf uses it (a key another taf's connection shares stays for that taf), never that anything is revoked at the vendor (`DisconnectWords.message(key:)`); for a sign-in it says where it's revoked. It also names any other taf whose Card draws on the connection's tools, which stops too (“Chargebacks stops too.”), and says other connections to the app stay. Face ID then asks the same words, and the device key signs the connection service's `DELETE` ([api.md](api.md#disconnecting-and-removed-tafs)). The list is read again after, even when planque's answer is lost (an error, a dropped connection), since planque may have ended it first; and a taf's connection sheet reads its Setup again after any removal and closes once its connection is gone, so nothing goes on saying Connected about a connection planque has ended (as Android 155). From Face ID until planque answered and the list was read again, the button and the app's row in Connect apps say "Removing access…" (`connect.disconnecting`, `AppModel.removingGrants`), in place of "Connected", as Android 105 does.
- **From removed tafs** comes between the tafs and Other connections. It holds the connections whose `request.agent` tafs cloud names in `removed_tafs`, and only those, each with the removed taf's name (the grant's `agent_name`). The app sends its signed grants read with the read (`connectApps(proof:)`). A connection a live taf's Card still uses says so (“Kept: Chargebacks' Card uses it”). **Clear these connections** shows only when at least one listed connection has an empty `used_by`, and ends exactly those: it asks first (“Clear 2 connections from removed tafs?”), then one Face ID, and the device key signs each disconnect. The line under them says how it went (“Cleared 1. Kept 1 for Chargebacks, whose Card uses it.”). With no `grants`, the section shows with no Clear. Which to keep is tafs cloud's word, never the phone's (`clearPlan`, `clearRemovedConnections`; the words are `ConnectionGroupWords`, the same as Android's). When tafs cloud couldn't read the removed tafs, it says so in `removed_tafs_note`, drawn as sent where the section would be (`connect.removed-unread`), so an empty list never reads as none.
- **Other connections** comes last: those whose taf the app can't name, each with the same row as the rest and nothing that acts on them all at once. A taf missing from this person's list may have been removed, but it may also be one they don't see, or an agent that isn't a taf, so nothing there says it was removed.

## A draft's new Cards

KIFF's draft has one Card per tool, so a new taf's approval drew "A new Card" three or five times for
what the owner approves as one. As on Android, `DraftCardsView` (in `Views/TafDetailView.swift`, used
by a version's sheet and a trial) draws the draft's new Cards (no `current`) as one panel, "A new
Card", with every new Card's lines under it, in the draft's order, where the first new Card
is (`DraftCardsView.shown`). **Each Card's lines stay together, and only a whole Card exactly like an
earlier one is shown once.** A single line is never dropped for being on an earlier Card: a Card's
total names no tool ("20 calls a day"), so two Cards with the same total each show it after their own
tool, and the owner never reads less than they sign. A Card the draft changes, or
keeps unchanged, keeps its own panel and place, and the Cards it removes follow, as before. Tests:
`VersionsTests.testADraftsNewCardsShowAsOneAndAChangedCardAlone`,
`VersionsTests.testANewCardsTotalIsShownForEachCardThatHasIt`.

**A version's sheet says what goes and what stays in KIFF's lines** (`VersionCardSheet`), as the Mac's, Android's and
Windows': when the draft carries KIFF's lines by category (`category_lines`), the sheet draws them as the approval card does
(`MayDoLinesView`), and each Card's own lines only where it carries none, with no struck-through panel for a Card it takes
away (read alone, that panel said a limit that went with the Card staying was gone, and what stayed as going). Install
takes no yes over a sheet whose Cards weren't read, that would draw nothing, that takes a Card away with none of KIFF's
lines, or whose one yes connects an app or a site without KIFF's own line for each connection (`category: "connection"`,
`AgentDraft.connectionsNamed`, as a computer's ask holds it), since each Card's own lines don't say what's connected
(`AgentDraft.versionInstallable`). A trial's sheets keep `DraftCardsView` as before. Tests: `VersionSheetLinesTests`.

## Home's line

Home's big line ("2 tafs working.") is tafs cloud's, as Android draws it: `GET /v1/home` sends
`headline: {words}` in the person's language, and the app draws `words` as sent
(`TafsCloud.Home.headline`, `AppModel.workingWords`, `headline` in `Views/HomeView.swift`).
tafs cloud counts the tafs at work; with none at work, the tafs ready to work from their chat
("1 taf ready."); else "0 tafs working.". A taf waiting on an app's event, or with something gone
wrong, counts as neither.
- **Read leniently:** a `headline` that isn't an object, or whose `words` aren't a non-blank
  string, is none, and Home still reads.
- **With none** (a tafs cloud from before it, or the list remembered from the last launch before
  Home is read), the app counts its own tafs working (`workingCount`, `home.working`), as before.
- Before the first list it still says "Loading your tafs…", and with the recipes listed it shows no line
  ([Home with no taf](#home-with-no-taf)).

**Needs you, one entrance** (the design book's page 1; `needsYouQueue` in `Views/HomeView.swift`): on the iPhone, while
a held call waits, the count ("2 need you.", `AppModel.needsYouWords`: tafs cloud's line when it sent one) leaves the big
line and leads an amber block under it, with a chevron. Below the count are up to two waiting jobs in Needs you's order,
each its taf and the action it asks, whole, never cut short. The whole block opens Needs you, and each taf's row below
keeps its own page. The deadline and the reason stay on the call's card, one tap away. With no held call the count
stays in the big line, and the block isn't drawn.

## Home with no taf

An account with no taf sees the jobs a taf can take on Home, where tafs cloud says so
(`GET /v1/recipes`, its `home`; [coach.md](coach.md)), as on Android
([android-app.md](android-app.md#home-with-no-taf)). Every word is tafs cloud's, in the person's
language: the app has none of its own for it.
- **The list** (`HomeRecipes`): `home.words` leads it, then "Say it in your own words"
  (`home.own_words`, its `title` and `line`) where tafs cloud sent it, then a chip per category
  to narrow it (picked again, every recipe shows), then each recipe led by its `headline`, the
  problem it ends, with its `line` under it. While it shows, Home's own "0 tafs working" line
  doesn't.
- **Say it in your own words** (`OwnWordsRow`, as + New's gallery draws it) opens Coach with
  nothing in its box, for someone who may use Coach. tafs cloud sends it only to someone who
  manages tafs. With no job listed it shows under Home's empty line, so there's always a way
  to Coach; Home has no "Connect an app" row any more.
- **Only when `home.shown`** is true and the sheet's `labels` came with it
  (`AppModel.homeListsRecipes`). Otherwise Home shows `home.words` alone, its empty line. A tafs
  cloud from before `home`, or recipes that couldn't be read, leave Home's own "No tafs yet."
- **On iPad** the sidebar is narrow for a headline, so the list takes the pane beside it while
  nothing is open, and the sidebar says `home.words`.
- **A recipe's sheet** (`RecipeSheet`): the headline, the line, `today` (what it costs today),
  then its Card in zones titled by `labels` (`allows`, `holds`, `never`), a zone with nothing
  left out (`Recipes.zones(of:)`), and one button, `labels.hand`. Someone who can't use Coach
  gets no button.
- **Hand it to Coach** (`AppModel.handRecipeToCoach`): a new Coach conversation with the
  recipe's `say` in the message box, to edit and send. Nothing is sent.
- **Words first.** On a phone where Coach isn't started, a handed recipe shows the message box
  with its words where the Start button would be, and Send starts Coach, then sends
  (`AppModel.submitSetup`). Start asks for Face ID once: the same unlock signs the phone's
  enrolment and Coach's draft. A Start that's cancelled sends nothing, and the words stay.
  A phone that can't approve yet gets no box: the intro keeps the words that say why
  (`ApprovalNotReady`), nothing is started or asked, and the handed words wait in the draft
  until it can. While Coach isn't started, that Send confirms: a drive's touch on it is
  refused (docs/drive.md).
- **When it's read:** with each refresh that finds no taf, as well as when Coach opens
  (`HomeRecipesTests`).

## A taf made with no plan

When the account has no plan, tafs cloud makes the taf Coach handed over and starts no run. Its
answer to the result carries `outcome.plan_needed.words` ("Choose a plan to start it.", in the
person's language), and the hand-over card says them under its own words, above the button that
opens the taf (`SetupThread.planNeeded`). Under them, **Choose a plan** (`usage.choose_plan`) opens
Plan & usage on its own screen (`usageRequested`), where a plan is chosen, as on Android. tafs cloud
sends only the words, no plan and no link, so the button names none. No words, or none that are
text, add nothing: no line and no button. A taf that waits for its person's Start has none of them:
the plan is asked for at the tap ([The Start card](chat.md#the-start-card)).

## Connect apps

The same rows as Android, from the same tafs cloud fields (`GET /v1/connect/apps`: `title`, `name` and `subtitle` when sent, `logo`, `state` or
`connected`, `method` (else `how`), and `line`, `whose` and `used_by` when sent; `ConnectRow`):
- **Yours first, then Discover:** connected apps (or ones to sign in again) under Yours, the rest under Discover,
  each in tafs cloud's order, with search. An app under Yours is never under Discover again in another catalog form
  (`ConnectRow.split`): Stripe connected through a managed provider's entry (`connector:composio:stripe`) leaves out
  its reviewed entry (`stripe@3`), matched by the entry's last part without its version, or by vendor, each folded
  as tafs cloud folds them (lower case, no spaces, dots, dashes or underscores).
- **No taf to connect for:** opened from Settings on an account where no taf can have an app, "Apps connect for a taf.
  Make one first…" heads Discover, where Connect needs a taf, and never Yours; with nothing under Discover it doesn't
  show (`ConnectRow.saysMakeATaf`).
- **On a phone, two lines:** the name, then tafs cloud's `line` as sent ("Sign in · Connected · Used by Refunds"). From a
  tafs cloud without it, the app says the same: how it connects ("Sign in" or "With a key"), whose it is (`whose`, as
  sent), where it stands, and which tafs use it ("Used by …", from `used_by`, or this phone's planque read). A ✓ for a connected app; else a compact Connect, as wide as its words.
- **On an iPad's full width, a table:** App, How it connects, Whose, Status, laid out by `ConnectColumns`, the same
  in the header and every row. The App column gets its room first (200 points at least), so names read whole in
  portrait and landscape: the other three are 150, 130 and 230 points while there's room, then give way together
  down to 96, 84 and 180. A name is one line, cut at its end only as a last resort, never broken inside a word.
- **The button beside or under (`BesideOrUnder`):** Connect, Sign in again or Ask Coach sits beside the words while they
  keep room to read (110 points in the table's Status column, 150 on a phone), else under them at the trailing edge. So
  a long label ("Volver a iniciar sesión", "Preguntar a Coach") never squeezes a status to a sliver or cuts an app's
  name, on a phone, an iPad or a Mac.
- **An app's name is tafs cloud's `name`, else its `title`** (`App.displayName`), with `subtitle` under it when sent,
  in a smaller, softer style on up to two lines: a reviewed entry reads as "GitHub", with "Issues: reads, and
  drafts from notes" under it; a managed app keeps its name ("Gmail") with nothing under it. Both are read
  leniently: blank or not words reads as none, so a tafs cloud before them, or a blank `name`, draws the `title` as
  sent. The app never cuts titles apart itself (`vendor` is planque's key, sometimes a slug such as `gmail`), and
  `title` and `vendor` still match an app across its catalog forms. The same name heads the app's own screen and
  stands in for a connection that has no name of its own.
- **A connected app opens its detail** (`AppConnectionsView`): what each connection can read and do, which taf it
  serves, and Disconnect. The whole row opens it, name, logo and second line included, not only its ✓.
  Its footer ("Removing access takes its tools from that taf only…") shows only when a connection there is one of
  the account's tafs' (`DisconnectWords.showsFooter`): with no taf, it applies to nothing.

## A taf whose setup stopped partway

Home lists tafs only. A Coach chat left before the hand-over leaves a draft with no taf: tafs cloud
lists it in `setting_up`, each by the name Coach gave it, and the app draws it among the tafs with no
state, so never "Ready" (`AppModel.settingUp`). With `setting_up` sent, `others` only repeats it for older
apps and isn't drawn, so no KIFF agent shows; from a tafs cloud before it, `others` is drawn as before.
The person whose Coach chat it was gets `finish: {taf, session, words}` (docs/tafs.md), and `discard: {words}`:
a Discard beside it (`DiscardSettingUpButton`) whose confirmation is all tafs cloud's words. Its yes revokes the
agent's Cards in KIFF (from `others`' repeat of it), then calls `POST /v1/home/setting-up/{kiff_agent}/discard`
signed as a removal is (the approval key over the POST and its empty body, behind Face ID), and Home is read again
(`AppModel.discardSettingUp`). The row says `words` ("Finish setting up") in amber in place of what it's
doing. A tap opens Coach on `session`, where it stopped (`AppModel.finishSetup`): reading that
chat is what makes the taf at tafs cloud, and the next Home read lists it with the tafs. Only
Coach's own chat (`taf` is Coach's), for someone who may use Coach (`canFinishSetup`); anything
else, or a `finish` with no chat or words, opens as any other agent's row, on iPhone and iPad.

## Every ready-made job, at any time

The jobs stay reachable after the first taf, from `GET /v1/recipes/gallery`, read with each
refresh (`AppModel.loadGallery`). tafs cloud decides what shows and in what order; the app draws
it, in tafs cloud's words.
- **+ New** (Home's +, the iPad sidebar's New taf) opens the gallery (`RecipeGallerySheet`):
  `words.title`, then "Say it in your own words" (`words.own_words`), which opens Coach with
  nothing in it, then `words.all` ("All jobs") over the chips and every job as on Home. A job opens the same sheet, with the
  gallery's `labels`. From a tafs cloud without the route (404), + New opens Coach as before.
- **The strip** (`RecipeStrip`): under the tafs list, `strip.title` and the jobs in `strip.ids`,
  in that order, only while `strip.shown`. tafs cloud leaves out jobs the account runs and puts
  first those whose apps are connected; the app picks nothing. On iPad it's a sidebar section.
  Under the jobs, one row opens every job to browse, in tafs cloud's words (`words.see_all`, or its
  heading `words.all` from a tafs cloud from before it; `Gallery.seeAll`): only when there are
  more jobs than the strip shows, on iPhone and iPad.
- **Explore jobs** (`ExploreRow`, a sidebar row on iPad): a row on Home in tafs cloud's words
  (`words.explore`), with or without tafs, and for someone who may not use Coach too. It opens the
  gallery to browse (`GalleryMode.browse`): the same chips and jobs under `words.explore`, without
  the own-words row, and nothing is created. A tafs cloud that sends no `words.explore` draws no
  row: the app has no words of its own for it.
- **A job's sheet** (`RecipeSheet`) is read only: the headline, what it costs today, its Card as
  does / asks / never, then `proved` (tafs cloud's line where a proof run passed) and `sample`
  (what it reported after that run, under `words.sample`), both drawn as sent and only when they
  are words. Its one button hands the job to Coach, for someone who may use it: "Try it with
  Coach" (`words.try`) while browsing, the sheet's `labels.hand` from + New. Nothing is set up
  until it's tapped.
- **App logos** (`AppMarks`): each job's apps by name, after the app's logo, and the same in
  Connect apps. A logo loads only from tafs cloud, by the path it sent: `/v1/logos/` and a key of
  32 lowercase hex, as on Android (`TafsCloud.logoURL`). An absolute URL or any other path loads
  nothing, so no one else sees the phone's address. With no logo, or one that doesn't load, the name alone.
- **A colour per category** (`RecipeTint`): tafs cloud's token, `#RRGGBB` for light and dark,
  on the chip and the card's edge. One the app can't read is no colour, never a guess
  (`RecipeGalleryTests`).

## A taf with no app, and its Cards

Coach's approval card for a taf with no app (it names KIFF's draft and no grant) is approved only on two sources: tafs
cloud's checked words, and this phone's own read of KIFF's draft, unsigned and at the words' version
(`SetupComponent.noAppApprovable`). That draft may hold no Card, or **Cards whose lines KIFF sent and this phone draws
whole** (`category_lines`, read whole or not at all as `AgentDraft.mayDo`: one line in a group the phone doesn't draw and
none is kept), as any Card it signs; a phone line's card is one. The lines are drawn on the card, under its title, and a
card with no text of tafs cloud's is approved only over them, and only when the draft holds Cards: with none, they sign
nothing. The draft's Cards are read whole for this
(`AgentDraft.rawCards`, kept by `KIFFClient.draft(id:)`), so a Card that didn't read is never taken for none. The phone
says it draws these with `no_app_cards` in the chat read's `can`; tafs cloud marks such a card signable only then. A card
that isn't approvable says which check refused in the diagnostics line, never a word of its Cards (`notDrawnWhy`).
Tests: `NoAppCardsTests`, on the no-app rows of the table every app reads (`vectors/cards-for-the-phone.json`, N1 to N7),
and `ApproveOfferedVectorTests`. tafs cloud's two item Cards, which no taf gets any more, are no longer a shape approved.

## Coach's tools

As on Android ([coach.md](coach.md#coachs-tools-step)). The phone builds none of it: the tools,
their addresses, Coach's Cards and the step's words are tafs cloud's.

- **The read** (`TafsCloud.setupRead`, `CoachTools.read`): `GET /v1/setup`'s `tools`, with each
  opening of Coach and after a Start. The `connect` batch and the `card` draft are kept as the
  bytes tafs cloud wrote.
- **The step** (`CoachToolsSheet`): a sheet at the end of a first Start, and on Coach's screen
  after installing a version with its Card while the tools are still to give
  (`coachToolsAsked`), with tafs cloud's title, intro, groups and ask. The install's Face ID
  gives none of them. Each tool and KIFF's words for the Cards are folded under `details`.
  It has **Give** and **Not now**.
- **The first start under one Face ID** (`TafsCloud.CoachStart`, `AppModel.startCoachTogether`): with no Coach yet,
  `GET /v1/setup` may carry `start`, the requests tafs cloud built for it. **Start** then opens the step with those
  words and KIFF's own words for Coach's Cards (the draft's `cards`, from KIFF's preview), and its one button
  starts Coach and gives its tools under the one Face ID Start asks: the batch for the
  gateway and Coach's draft with its Cards, each built in full with one `signed_at` and signed once, together, by
  the approval key (`kiff.requests.v1`, as a key and its Card are). The batch goes first, the draft once it answered,
  then tafs cloud claims the draft's key (`POST /v1/setup`). With every tool connected, `start` carries the draft
  alone and it goes signed as one request. A draft KIFF refuses after the batch went in is started again from the
  next read, which carries the draft alone, under a new Face ID. The phone signs only `POST /v1/connections/batch`
  on the gateway and `POST /v1/me/agent-drafts`, and only with KIFF's words for the Cards on the draft; anything else,
  or no `start`, starts Coach as before. Send, with words handed over before Coach exists, opens the same step and keeps
  the words in the composer.
- **Start's own screen** (`start.words`, `CoachStart.oneScreen`): where tafs cloud sends `start.words` `{lead, start,
  does}`, Coach's intro draws `lead`, then what's signed as Android draws it (`CoachToolsGiven(start: true)`): Coach's
  Cards in KIFF's words, then every group and tool folded under `details`, with no group lines up front. Then one
  button, `start`, with `does` under it. That one
  tap signs and starts, so no step opens after it and nothing signed is left unread. With words handed over, Send in
  the box below is that tap: it signs, starts Coach, then sends. Without a line or a button in `start.words`, or from
  a tafs cloud from before them, Start opens the step as above.
- **A Coach that exists, with tools and Cards missing** (`tools.requests`, `CoachTools.together`): `tools` may carry
  the pair a first start does, `connect` and `draft`, under `kiff.requests.v1`. Giving then signs both hashes once
  with the approval key, under the step's one Face ID, and sends the batch, then the draft
  (`AppModel.sendTogether`, shared with the first start). Coach exists, so nothing is claimed after it. KIFF's words
  for the Cards are drawn first (the pair's own when `card` didn't come). Without the pair, a key KIFF doesn't hold,
  or a draft without KIFF's words, it's the steps below.
- **Giving** (`AppModel.giveCoachTools`): one Face ID. Under it the phone signs and sends the
  batch to KIFF's gateway (`POST /v1/connections/batch`), then the Cards' draft to KIFF
  (`POST /v1/me/agent-drafts`), each as it came. `given` sends nothing. `taken` says
  which name a vendor's tool holds, and `unknown` asks to try again; neither asks or sends.
- **Only the step that was shown is signed.** Give reads `GET /v1/setup` again, and before any Face ID its
  batch, Cards' draft and pair must be byte for byte the ones the step showed (`AppModel.toolsBodies`). On any
  difference nothing is signed or sent: the step is drawn again from that read, with "What you're asked to
  approve changed since it was shown" (`version.out_of_date_card`), and the next Give signs exactly it. Cards that
  come only once the batch is in were never on the step, so they aren't given with it either: the step is drawn
  again with them, and the next Give gives them behind its own Face ID.
- **A batch that connected nothing is said, never redrawn silently.** If KIFF took the batch but tafs cloud's next read still
  asks for the very same batch (KIFF counted every tool as already there), Give says so: tafs cloud's
  `coach_tools_step.not_connected` when it sends it, else "Coach's tools weren't given." (`coach.tools_not_given`). A Card
  drafted once the batch is in is the normal next step, above. As on Android (tafs#1853). Test:
  `CoachToolsTests.testABatchThatConnectsNothingSaysSoInsteadOfRedrawingSilently`.
- **After Not now** (`CoachToolsRow`): one line above the conversation, tafs cloud's `row`, which
  opens the same step. It's never a panel there, so the message box keeps its room.
- **A phone that can't approve yet** reads why in the button's place (`ApprovalGate`), and
  gives nothing. The button confirms: a drive's touch on it is refused.
- **Nothing is given silently.** Before, the phone connected its own list of seven tools and
  drafted six Cards inside any step the person had just confirmed, and remembered that on the
  phone. That list, those Cards and that memory are gone. A held `version_install` of Coach's
  reads as an install once tafs cloud says the tools are given.

## A version's check moving onto a new connection

When a version's check reads a connection that's gone and its Card names the same read on another, tafs cloud names
where it moves (`check_moved: {tool, grant, words}`) at the switch and at the trial's Try. The phone shows `words` in
the Card sheet (`VersionCardSheet`) and in the trial's Install dialog, before Face ID, and carries `{tool, grant}` back
on `…/live` and `/trial/install`; tafs cloud compares it before it moves anything. A switch answer, or a versions read,
that names none keeps the one an earlier answer named for the same version (`AppModel.keepingCheck`). A version live
whose check couldn't be moved after its switch (`check_not_moved`; tafs cloud no longer answers it, since a version's
check now moves with its install or the install doesn't happen) shows tafs cloud's words in Versions with its
**Move the check** button, which sends the same read back to the live version (`moveCheck`). As on Android (tafs#2358).
The offer lasts only while its version is the live one: a read of the versions that shows another version live, or a
switch under way, drops it, so a button left on screen sends nothing. A refusal (409: `check_changed`, or
`check_not_live` when the version isn't live any more) says tafs cloud's words, drops the offer and reads the versions
again.
Tests: `CheckMoveTests`.

## Trying a version with no Card

A taf that works only from its doors has no live Card, and a version with no Card draft of its own has none to try under
(`contracts/taf-try-cardless.json`, docs/api.md). The phone asks Try with `?can=cardless`; tafs cloud then answers
`{draft: null, cardless: true, words}` in place of `no_cards`. A Try answer with no draft that doesn't say `cardless: true`
is one the phone can't read, never taken for a trial with no Card (`TafsCloud.trialTry`).

- **The Try sheet** (`TrialStartSheet`) shows tafs cloud's `words` in place of the app's lines about a Card of its own, and
  no Card panel. **Start trying** asks no Face ID, since there's nothing to confirm in KIFF, and opens the trial with
  `PUT …/trial {n}` and no `draft` key. tafs cloud works the case out again. A sheet that showed a Card never starts a
  trial with none, and one that showed none reads again when Try now names a Card: nothing is signed that wasn't shown.
- **The open trial** says `cardless: true` (or has an empty `draft`, `OpenTrial.isCardless`). Its guide is tafs cloud's
  `words`, and the chat's empty hint is `chat.empty_cardless`, never "It stays inside its Card".
- **A trial with a Card** has its own empty hint, `chat.empty_trial`: what its Card allows really happens, and a step
  that would ask you first isn't done and says so in the chat. A trial never waits on the owner, so it never shows the
  live taf's "shows here too" (`TafChatView.emptyLine(trial:taf:)`, `TrialTests.testTheEmptyChatSaysWhatATrialDoes`).
- **Install** is `…/live`'s rule for a version with no Card draft: the approval key signs the POST to `/trial/install`
  (`kiff.request.v1` over the method, the path and the exact body bytes, with the check's `{tool, grant}` when Try named
  one), behind Face ID, sent as `KIFF-Device-Signature`. tafs cloud asks KIFF whether this phone signed it, and ignores
  the signature when the change goes live on a plain tap. Its dialog says `version.install_body_cardless`. Backing out
  of Face ID sends nothing and leaves the trial open.
- **Go back** ends nothing in KIFF and only asks tafs cloud (`DELETE …/trial`). Its dialog says
  `version.go_back_body_cardless`.

As on Android. Tests: `TrialTests` (the contract, the decisions, the signed install).

## Back to the chat that asked

An approval made on Needs you, the lock screen or the watch goes back to the chat that asked, at the request (`design/approve-back-to-chat-mockup`):

- **A held call:** tafs cloud names the chat when the run goes on (`chat: {taf, session}` on `holds/{id}/continue`, only for this person's own chat with that taf). Only the held call's own taf's chat, or Coach's (`setup`), is opened (`AppModel.backTo`); another taf's chat never is. Extra room goes back too, and so does Allow this from now on when the call goes with it (its run goes on at once). Approved on the chat's own card or the taf's own page (`HeldCallCard(inChat: true)`), nothing moves. Refused, failed or with no chat named, Needs you stays.
- **A step a taf handed its owner:** Done on Needs you goes back to `your_steps[].session`. The row says "Asked in {taf}'s chat" when it names one. Skip, or Done on the taf's own page, stays.
- **The pill:** back in the chat, "{n} more need you" at its top while others wait. A tap opens Needs you.

## What this taf may do, by kind

Coach's setup approval draws, under KIFF's draft Card, each tool of the job grouped by the kind it signs (`design/coach-tool-kinds.md` §2): reads (always allowed), changes (on their own, for this job), can't be undone (asks you each time), deletes (closed) and money (asks you every time). A row is ? guessed when KIFF's `kind_floor` is below the tool's class, ✓ known only when KIFF serves `kind_known: true`, and unmarked otherwise; a tap on a mark says why. Hands-out tools sit under their class until KIFF marks them. Rows come from the drafted grants' `tool_class` (a grant with none isn't drawn), with `kind` and `kind_floor`, read leniently (`ToolKinds`). The kinds the person may pick run from `kind_floor` up, never into money; the sheet that changes one, and its signing, come with the change sheet's route.

A tool KIFF doesn't know (`kind_known: false`, its class irreversible only because unknown is closed) has its own lines, in every app language (`app/strings/<lang>/may_do.json`), for whichever app draws it first:

- **The mark:** "not known" (`may_do.kind.unknown`); the section's summary counts them (`may_do.kind.unknown_count`).
- **A tap on the mark:** where KIFF serves `kind_floor: read` (its app marks it read-only, the grant opens it and the Card counts its calls), `may_do.kind.unknown_why` ends "if it only reads, you can say so", and the sheet offers "It only reads" (`may_do.kind.say_reads`). Anywhere else, `may_do.kind.unknown_why_write` says only that it asks each time, and nothing is offered.
- **Where the pick can't be signed** (the Windows and Linux apps, from their own repos; never the phones or the iPad, which sign the pick): on a re-ask of Setup's reads, whose pick only the phone's approval key signs, that row's tap says `may_do.kind.unknown_why_phone`, which ends "you can say so when you approve on your phone or iPad", and nothing is offered there. The gate is the same: a row that wouldn't offer the pick anywhere says `unknown_why_write`.
- **The app's own description** sits under "How {app} describes it" (`may_do.kind.tool_says`), drawn apart as the app's words.
- **Picking "It only reads"** shows `may_do.kind.you_say_reads` before signing: it runs without asking within this Card's limits, a call that names an amount still asks, and a changed Card asks again. The row is then marked "you said it only reads" (`may_do.kind.you_said_reads`).
- **If KIFF refuses the pick** because it knows the tool, the row says `may_do.kind.kept`.

**On iPhone and iPad today** (`ToolKinds`, `ToolKindsSection`): a row is "not known" exactly where KIFF serves `kind_unknown: true`, on any floor, and the
section counts every such row, as KIFF and the desktops do. Only where KIFF also serves `kind_floor: read` above the class (the app
marks it read-only and the Card counts its calls) are its choices `read`, or its class's stricter kinds, never `write`. The choices
are KIFF's own `kind_choices` for the grant, as served (`ToolKinds.choices(served:)`): never worked out here, and none served offers
nothing:
a tap there says `unknown_why` and offers "It only reads", whose line shows before OK keeps the pick. On any other floor a tap says
`unknown_why_write`, with no button. The row then says "you said it only reads", with no ✓ (that's KIFF's mark), and stays under
its class, never under "Reads · always allowed", since the person's read runs on its own only within the Card's count. The pick is kept by the draft's version (`AppModel.kindPicks`), so a changed Card
asks again, and Cancel takes it back. "How {app} describes it" and `unknown_why_write` aren't drawn until KIFF serves the
description and a mark for which rows they fit.

**How each row runs is KIFF's served gate, never the kind alone** (`ToolKinds.rule`, `accessLines`, `unknownWhy`; kiff/cloud
`handlers/card_gate.go`). Each grant carries `gate` (none, closed, asks, limits, open, unknown), and with it `gate_when` (the values
an opening holds for, in KIFF's words), `gate_why: access` with `gate_else` (what the tool's other calls get), and `gate_limit: guard`
(the only count is KIFF's daily safety limit). The rows group by kind and by that served rule, so one heading never holds two rules.
Where only the calls that can give someone access are gated (`gate_why: access`) and KIFF says what the others get (`gate_else`), the
row is headed by those ordinary calls (`ToolKindRow.headGate`, `headKind`: let through as they come, they read as a change, or a read
for a read), and the access ask or refusal is the one line under it; where every call can give someone access, it stays headed by
that gate.
A grant with no gate, or one KIFF can't say yet, reads "not known" with `unknown_why_gate_missing` or `unknown_why_hands_out`; an
unknown tool's why follows its gate (`unknown_why`, `unknown_why_write`, `unknown_why_closed_write`). A signed kind below KIFF's floor
is drawn at its class. Every case of the shared `vectors/card-gate.json` is drawn as it says (`ToolKindsTests`), as on Android.
KIFF's own mark that the Card signs a tool a read the person said (`gate_from: person_read` beside a `limits` gate for every call)
reads "you said it only reads", with no why and nothing to pick, under the tool's class (`ToolKindRow.markedRead`). "It only reads"
is offered only where the kind on offer is above a read (`mayBeSaidToRead`), so a Card already signed a read isn't asked again.
With a pick, the card's lines are KIFF's preview of the draft with it (`AppModel.kindPreviews`), and so are the rows' gates
(`ToolKinds.rows`'s `preview`): each row's `gate`, `gate_why`, `gate_when`, `gate_else` and `gate_limit` are the preview's grant
for its action, so the rows say what the lines above them say. Its kind, floor, offer and KIFF's said-reads mark stay the draft's,
since a preview marks a pick `person_read` before anything is signed, and a pick said to only read takes its why from the draft's
gate (`ToolKindRow.draftGate`). The Mac and Android take the same rule.

**A re-ask of Setup's reads** (planque's `setup_reads_ask` on a connection already signed in: `Grant.reask`, read leniently,
never failing the grant). A Coach card with no draft, on a connected grant that holds one, draws Setup's read Card from
KIFF's preview, `GET /v1/me/setup-reads/preview?grant=…&tool=…` (every tool asked, sorted), read as a one-Card draft keyed
`reask:<grant>` at the re-ask's digest (`KIFFClient.setupReadsPreview`, `AppModel.loadReask`). So a new re-ask is a new key and
asks again. Its kinds section offers "It only reads" where KIFF does, and a pick reads the preview again with `kind=<tool>:read`.
Approve sends tafs cloud the re-ask's digest as the shown digest, with no draft. tafs cloud answers with a `connect` step over that
digest (`tafs.connect.v1|<tenant>|<grant>|<digest>`, key `critical`), checked as any connect step. The phone then sends planque's
approve itself (`PlanqueClient.approveReask`): `{digest}`, plus `kinds` and `kinds_said` from KIFF's preview for exactly those
picks, in sorted keys. It's signed by the approval key behind that Face ID as a `planque.request.v1`, with or without picks. A tap in a window
doesn't count for a re-ask, nor does the device's signing key, so a re-ask never takes the window tafs cloud may hint.
Nothing is signed for a re-ask whose Card wasn't read at that digest, a pick whose preview hasn't come, a session with no
approval key, or kinds with no `kinds_said`. A failed approve with picks reads the preview again.

**The pick, signed** (kiff/cloud k4 › the setup's one approval): a pick reads KIFF's preview of the draft with it
(`GET /v1/me/agent-drafts/{id}?kind=<action>:<kind>`, `KIFFClient.draft(id:kinds:)`), and the approval draws that preview's
lines, "You said…" included. Every setup confirm of that version (`connect`, `approveKeyAndCard`, `approveToolsAndCard`,
`makeAskedCall`) then sends `kinds` and each previewed Card's `kinds_said` beside `version` (`KIFFClient.ConfirmBody`, sorted
keys), in the body the approval key signs behind Face ID. With no pick, the confirm is the one it always was. A preview KIFF
refuses, or one for another version, drops the pick, never signs it unshown. A pick sent before its preview came goes with no
digest, and KIFF refuses it (`read_again`), never a confirm that drops the person's word. A confirm with picks that didn't go
through reads the preview again, so the next try signs KIFF's new lines.

## Held replies and writers it couldn't help

A taf's doors can hold something for the owner before anything goes to someone outside (docs/doors.md, "Answering
someone outside"). Both show on the taf's door page (`DoorsView`), before the knocks, only to
someone who manages the taf (Activity is the record, with no buttons: "Activity's record in sections" below), and every word is tafs cloud's: an item without its words isn't drawn.

- **A reply held for the owner** (`replies[]`, `HeldReplyCard`): tafs cloud's line, the subject, the exact text that
  would go (selectable), and **Send** and **Don't send**. Send first checks that the phone's own SHA-256 of the text
  drawn equals tafs cloud's `text_sha256`; if not, nothing is asked and the doors are read again. Then the approval key,
  behind Face ID or Touch ID with tafs cloud's `prompt` ("Send this reply to Ben (ben@partner.example)"), signs `{action: "send", text_sha256}`
  over `POST …/doors/replies/{run}`, so only that text goes. A reply that changed since (409 `reply_changed`) is read
  again and says why, in tafs cloud's words. Closing Face ID sends nothing. Don't send signs nothing.
- **A writer the taf couldn't answer** (`unanswered[]`, `UnansweredCard`): tafs cloud's line and the subject, no text.
  **Connect an app** only when tafs cloud sends it (`no_app`) and only to someone who manages the account's Cards; it
  opens Connect apps. **Add to the setup** only when tafs cloud sends it with `setup_text` (`needs_setup`): Coach on the
  taf with those words in the box, nothing sent on the tap. **Answer them yourself** opens a field; **Send** (the app's
  own word: tafs cloud sends none for it yet), behind Face ID with tafs cloud's prompt, signs `{action: "send", text,
  text_sha256}`: the text exactly as typed and the phone's own hash of it. Send stays off while the field is blank, and
  a refusal keeps the writer and says why. **Ignore** signs nothing.
- **Needs you** lists a taf with a held reply in the line tafs cloud wrote (Home's `doors[].reply_line`: the newest reply's, or
  how many where several wait), opening the
  taf's door page, where the reply is (its Setup, where its doors are listed, before its doors are read).

`DoorsModel.send`, `discard`, `answer`, `ignore`. As on Android. Tests: `HeldReplyTests`.

## Remove access says what stops

A connection the taf uses carries `removal: {words}` in the taf's setup (docs/api.md, "The taf's setup"): what the plain
**Remove access** stops, in tafs cloud's words, such as the installed version that uses it, or a Card waiting for the
owner that names its tools. The connection sheet's confirmation (`ConnectedAppSheet`) shows those words first, then the
usual line (`ConnectedApp.removalMessage`). Blank words, or another shape, read as none, and the row still reads. A row
offered as unused keeps its own confirmation and never shows `removal`. Nothing is refused: the owner reads what stops,
then decides, and the removal is unchanged. As on Android. Tests: `ConnectionRemovalTests`.

## Why an install didn't finish

A version switch under way shows "Installing version N" in Versions with **Finish** and **Cancel**
(`VersionsPanel.switchUnderWay`). Why the last Finish didn't go through (tafs cloud's or KIFF's words, such as a
scheduled check that reads a tool no connection reaches) sits right under those two buttons, not under the version
list, where it was often below the fold and a tap that changed nothing looked like it did nothing. It isn't drawn
while Finish is working, and the list's own error line shows only when no switch is under way, so the words never
appear twice (`VersionsPanel.errorPlacement`). As on Android. Tests: `SwitchErrorTests`.

## Deleting a conversation

The person's own Coach conversations can be deleted for good from Previous conversations and from Archived
(`SetupChatsList`, `ArchivedSetupChats` in `SetupChatView.swift`), on tafs cloud's `DELETE /v1/tafs/{id}/chats/{session}`
([api.md](api.md)). Archive still takes one out of the list and keeps it; Delete erases it.

- **Only in tafs cloud's words.** Each chats-list read (`GET …/chats` and `…/chats/archived`) sends
  `delete: {item, confirm_title, confirm_body, confirm_button, failed}` in the person's language. The app keeps the last
  complete set (`AppModel.chatDeleteWords`), so `failed` is on hand when the network isn't. It has no words of its own for
  this: until a read brings all five lines, Delete isn't offered.
- **Where:** a swipe on a conversation shows Archive (or Put back) and the delete item. That opens a question: the title,
  the conversation's name, what goes and what stays, then Delete and Cancel. Nothing is deleted before that yes.
- **What the app does with tafs cloud's answer** (`AppModel.deleteSetupChat`), deciding nothing itself:
  - **200:** it leaves both lists, and the one on screen gives way to a new conversation. Attachments opened from chats
    are a cache on the phone (`openedFiles`), so all of it goes, and no copy outlives "deleted for good".
  - **404** (never this person's, or already gone): it leaves the lists, with nothing said.
  - **409** (its run is working or waits on a card): it stays, with the refusal's own words.
  - **Anything else, the network included:** it stays, with `failed` from the last read.
- **The Apple Watch:** its kept Coach thread (`WatchThreads`, `"coach"`) can hold a phone conversation's turns: when the
  watch's own requests are switched off, its words go to Coach's current chat. So after every delete that goes through,
  the phone tells the watch to drop that kept copy (`WatchPush.forget`, `AppModel.forgetOnWatch`). The watch drops it at
  once, with a screen open or not (`PhoneLink`, `WatchThreads.drop`), and Coach's screen there forgets what it drew. It's
  only a cache, read again on the next visit. The watch's own conversations (watch requests) can't be deleted yet.
- **Not here yet:** a taf's own chat (iOS lists no past conversations for one). The route serves it once there's a list.
- Tests: `SetupTests.testDeletingAConversationForGood` (no words → no Delete, each answer above, the archived list, the
  opened copy removed, the watch told once per delete that went through), `WatchThreadsTests.testADeleteOnThePhoneDropsThatThreadAlone`.

## The Card step

Coach's first approval signs its Cards: what it may do and how much a day. Before that signature, Start's screen is the Card
step (tafs#2091's words, sent by tafs cloud in `start.words`, docs/coach.md). It's drawn only when every line of it came,
the button for this device's way of approving included (`CoachStart.cardStep(face:)`). Anything missing, and Start's
screen is as before.

- **What it shows** (`SetupChatView.cardStepScreen`, `CardStepList`):
  - the title, then what the approval allows, what always waits for the person, how it signs (a key kept on this device)
    and how to stop it (Halt);
  - the plain list: each group of Coach's tools, each tool with what it does and its limit a day;
  - under "Exactly what you sign", folded, Coach's Cards in KIFF's own words, as signed;
  - one button, the whole sentence for this phone's way, read when the step is drawn: "Approve with face" (Face ID) or
    "Approve with fingerprint" (Touch ID). A device with neither, or with it off for tafs, gets no button at all
    (`ApprovalGate` says what to set up instead), and Give signs and sends nothing (`giveCoachTools`): the approval key
    needs Face ID or Touch ID, never the passcode.
- **Shown = signed, failing closed** (`TafsCloud.CardStepCheck`). Each tool in the list carries what its Card signs: `tool`,
  `card`, `limit` and `asks`. These are compared with the draft the button signs (`requests[draft].body.cards`). Each signed
  Card is read on an allowlist:
  - its `id`;
  - `subject`, which must be the draft's own agent;
  - `domain`, which must be `gateway`;
  - `on_exceed`, `owner` or `refuse`, with a hold's `hold_expiry` only on `owner`;
  - grants that name an `action` and nothing else;
  - exactly one aggregate, a `count` a `calendar_day`, with a whole `limit`.

  Anything else is a mismatch: a per-call cap, extra room, a measure, another window, a second aggregate, an environment or
  resources, a Card or an action on one side only, a tool listed twice, or a limit or `asks` that differs. On a mismatch
  there's no button, and the step says it changed (`Words.Version.outOfDateCard`).
- **The tools batch signed with it** (`POST /v1/connections/batch`) is held to the step too (`CardStepCheck.batchMatches`).
  Each connection must be one of the step's tools (its `name` the tool's), connected as Coach's own control server at this
  app's tafs cloud: `url` and `audience` are both `/v1/mcp` on the address the app reads tafs cloud at (`AppModel.coachMCP`),
  with `control: true` and `mode: verify`. Its keys are only those tafs cloud writes, with `read_only` and `replace` only
  as true. Anything else, a tool twice, or an empty batch signs nothing. That holds at the first start (with the Cards'
  check) and at a later approval once tafs cloud marks the step's data (`CoachTools.batchSigns`).
- **Only what it showed is sent.** At the tap, before Face ID, the check runs again (`giveCoachTools`). After Face ID,
  `startSetup` reads the start again and sends it only if its requests are byte for byte the ones shown and their list still
  matches. Otherwise nothing is sent, and the step is drawn again from the new read.
- **No typing until it's approved.** On the Card step, the message box isn't drawn: words handed over wait in the draft, and
  tafs cloud's `locked` line (`card_step_locked`) stands in the box's place, or the app's own "Approve Coach's tools first,
  then you can write." (`coach.tools.write_after`, `SetupChatView.cardStepLockedLine`) when none came: the box never opens
  without a line. Once Coach exists, while its tools themselves are still to give (`tools.connect`), the box is one locked
  line in tafs cloud's words (the step's `row`, or "Coach's tools" when none came) that opens the step
  (`SetupChatView.lockedComposer`). That box stands in for the tools row above the chat, so the line is drawn once. When
  only Cards for tools Coach gained since are missing, typing stays open.
- **Later approvals of Coach's Cards** (the tools step, once Coach exists): the step lists every tool while the draft may
  carry only the missing Cards. tafs cloud marks the ones it carries (`in_draft`), and only those are compared with the
  draft, both ways, on the same allowlist (`CoachTools.draftSigns`). That check runs at Give, after the byte-for-byte
  re-read and before Face ID, and a mismatch signs nothing. Coach's Cards in KIFF's own words come first, unfolded, and the
  tools sit under the fold (`CoachToolsGiven.stepBody`). From a tafs cloud that doesn't mark them, KIFF's words are what's
  shown as signed, as before.
- Tests: `ContractTests.testTheCardStepReadsAsTafsCloudSendsItAndItsListIsWhatItSigns` (tafs cloud's own first-start answers, the pair and the draft alone, match on the allowlist), `CardStepTests`: the list matches the draft, a later approval compares only the tools `in_draft`, each change to a signed Card or to the list fails closed, and the
  Card step shows only when every line came.

## The calendar

The tafs' scheduled work still to come (kiff/tafs#534), opened from the sidebar's
Calendar item on an iPad's full width, from the calendar icon at the top right of the
Overview beside the Tafs tab's own sidebar (an iPad's narrower split; never beside the
whole app's sidebar, which already has Calendar, `OverviewView.showsCalendar`) and, on
the iPhone, beside + in the home's bar. `Views/CalendarView.swift` draws Day, Week and Month,
Week first, with Today, previous and next, and a date to pick. Today is a pill as wide as
its word in every language ("Aujourd'hui", "Hoje", "Vandaag"), on one line with room inside
its stroke; with today already shown a tap does nothing and its word stays readable, never
faded. On a phone the range
("9 – 15 Nov") has a line of its own above the buttons, so it's never cut. tafs cloud computes
every occurrence (`GET /v1/calendar`, docs/api.md): live schedules' firings in the
account's zone, follow-ups and runs' next tries, only for the tafs the person may
see, none for a paused taf. Each comes with its `day`, `time` and `minute` in that
zone, so the app places it and converts nothing. `Model/CalendarModel.swift`
(`CalendarMath`) only counts dates (Monday-first weeks, the month's six-week grid,
one read per grid), groups events by day and hour, and picks the layout: wide
(`CalendarLayout.of`: at least 700 points wide, on its side, a tablet's height),
with a month navigator at the upper left, the calendar beside it and the agenda
under them; compact otherwise, with a week strip and the selected day's
work under it. In Week the strip is exactly the seven days its heading names, sharing
the width at any width (`CalendarMath.stripDays`): an upright iPad showed "9 – 15 novembre"
over a strip from 9 to 21. In Day it scrolls the month's weeks. What it shows (`CalendarState`) is kept on `AppModel`, so a rotation
or a new layout keeps it, and cleared with the rest of an account's state. A tap
opens the taf. Read-only; no new dependency. Tests: `TafsTests/CalendarTests.swift`.

## The Record across tafs

Signed in, the Record tab also searches across the person's tafs, opens one case, and
exports receipts ([api.md](api.md): `GET /v1/record`, `/v1/record/cases/{about}`,
`/v1/record/receipts`; `Views/RecordSearchViews.swift`, `KIFF/TafsCloud+Record.swift`,
`AppModel.searchRecord`), the same reads and words as Android:

- **Search:** the box's placeholder is tafs cloud's `hint` ("Search by order, invoice, amount
  or action"), read once when the tab opens; the app's own line stands in until it comes.
  What's typed is searched 400 ms after the last key (`AppModel.recordQueryTyped`), so a word
  typed letter by letter is one search; the Search key searches at once. The results take the list's place: tafs cloud's `groups`, each
  call drawn as its taf's Activity draws it (`SourceActivityRow`, with its receipt and its own
  next step) under its taf's name, and **More** for `next_cursor`. A taf the phone doesn't
  list shows the call as tafs cloud words it, without a next step. A cursor tafs cloud refuses
  (409, a call made since) searches again. Nothing found shows `none_words`. Clearing the box
  shows the Record as before. Never by a customer's name: KIFF keeps none.
- **One case:** a call with an `about` ("Order 1042 ›") opens a sheet (`RecordCaseSheet`) with
  every call about the same thing, oldest first. The step that didn't go through is named
  first, in tafs cloud's words (`failed.words`), and its own next step on its row is the only
  retry, through the taf under its Card. The Record never sends anything again itself. A
  reference with a `/` (an invoice's "F-2026/001") goes escaped, as one segment.
- **Export receipts,** for someone who oversees or manages every taf (`AppModel.seesEveryTaf`;
  tafs cloud's 403 still decides): Last 7, 30 or 90 days, today among them, as the account's
  calendar days, inside tafs cloud's 92. Two files go to the share sheet: tafs cloud's answer
  byte for byte as JSON, so KIFF's receipts are exactly as issued, never re-encoded, and its
  CSV. They're written under the export folder, replaced at each export and removed at
  sign-out with the opened files. `missing` shows as a line ("2 calls have no receipt yet.").

Tests: `TafsTests/RecordSearchTests.swift`.

## Your brief (Missions, draft)

"Your brief" takes Needs you's place once there is one (Missions design v2.1 §7; `BriefView`,
`KIFF/TafsCloud+Brief.swift`). Until then, and for anyone tafs cloud doesn't send one to, Needs you is
exactly as today. In KIFF mode, tafs cloud's `GET /v1/brief?label=` is read with every refresh (sign-in,
back in the app, a pull) and with a brief's alert: its answer is the switch, and a 404, an error or a brief
with nothing in it keeps Needs you. The sample draws its own brief (`-brief YES`, `Brief.sample`).

- **Read leniently, in v2.1's names:** `decisions` (`question`, `answers` with `recommended`, `why`,
  `meanwhile`, `deadline`, `urgent`, `later`, `ref`), `more`, `done` (cases with `state` and
  `next_check`, `value`, `log`), `next_move`, `rest`, `coach_waiting`, `credits`, `labels` and the headings' `words`. A
  part the app can't read is left out, never the brief. A heading tafs cloud didn't send (or sent
  blank) is the shared catalog's, `brief.*` in `app/strings` ("Your brief", "Decisions", "Done since
  the last brief", "Next move", "Coach recommends", "Meanwhile:", "Evidence", "Urgent"), so no
  heading is ever blank; when it's sent, tafs cloud's words win.
- **Drawn as sent:** decisions first, each with its taf, Coach's recommendation and its why, what
  happens meanwhile, why it can't wait when it can't, and its answers (the recommended one filled, a
  decline in red, Later beside them). Under them, Coach's chats that wait for the person's answer
  (`coach_waiting`, sent only above 0 and never under a label), in tafs cloud's one line, which opens
  Needs you, where Home's Coach waiting list is (Open, Set aside, Set all aside); nothing is answered
  from the brief. Then one next move, then Done case by case (green once closed,
  amber while waiting), with its value and the mission's log. Then the rest in one line, which opens
  today's Needs you list. On an iPad's width, decisions beside Done, the next move under Done.
- **Label chips** (All, two labels, "+N"; `LabelChips`) filter the brief, as tafs cloud filters it.
  The same chips sit over the tafs list (Home on a phone, the Overview on an iPad) and filter it
  without changing its order. They're Home's (`labels`, `labels_words`, each taf's `labels`;
  `docs/labels.md` › What the apps get, in tafs cloud), drawn as sent: each label's count, an amber dot while
  `waiting` is above 0, and, filtered, Home's line becomes the label's `headline`. The list opens on All
  every time. Each taf's row carries its labels as small grey chips, two then "+1" (`TafLabels`). With
  no labelled taf none of it is sent, and the list is as today. The sample's labels are for screenshots
  only (`-brief YES`).
- **A recommendation is shown, never acted on.** An answer goes through the route its decision already
  has (`ref`: a held call, a step, a connection, a proposal); nothing is signed from the brief.
- **A taf whose scheduled check keeps failing** (`ref.kind: check`, tafs cloud's decision after two
  failed checks in a row): its answer, "Open the taf", opens that taf's page, found by tafs cloud's id
  (`ref.taf`): pushed on a phone, selected in the sidebar on a wide screen. A taf the app doesn't list
  opens Needs you.
- **The urgent alert** (the owner's mockup 3). Urgency is tafs cloud's call, never the app's. A
  decision it marks `urgent` is drawn with a red border and tafs cloud's word on its badge
  (`words.urgent`), its why it can't wait (`cant_wait`), and never a Later, whatever was sent. Its push
  is time-sensitive (tafs cloud's `interruption-level`; the app holds the entitlement already). A push
  whose `brief_kind` is `brief` or `urgent` opens the brief, unless it names where it opens (`open`), and with
  the app open the brief is read again. `-briefUrgent YES` adds the mockup's urgent decision to the
  sample's brief for screenshots.
- **A mission's log** (`MissionLogView`, `GET /v1/missions/{id}/log`): read only, newest first, by
  day; each entry's taf or Coach or You, its kind in colour and word, its evidence and value; a removed
  taf's entries greyed and marked "removed". Its title is "Log" and it says "Read only · newest
  first" under the mission's name, both the shared catalog's (`mission.*`).

## The rules Coach asks the owner to agree to

A rules notice (`type: "notice"`) carries every rule in its `text`, one per line, in the owner's language, as tafs cloud
words them (with `lines` or without), and the app draws that `text` under its title, as any notice. Its `rules` are data
for tafs cloud's own checks, never drawn. A notice shown again with other words (Coach redrafting the rules under the
same id) is drawn at its new time, right above the confirm that follows it, never left where the first one was
(`SetupThread.fold`, as Android), and a confirm shown again moves to its new time too, so it stays under the rules shown
with it. The confirm that agrees to it names it (`agrees: "<notice id>"`), and
**offers its Agree only under that notice** (`SetupThread.mayAgree`): the newest card with that id at or before the
confirm in the same conversation (the later in the thread, at the same time) must be the notice, with words. Coach can
show an id again, and tafs cloud judges against the newest notice, so an older one with words never stands in for a newer
one without. With no such notice (missing, empty, another conversation's, shown after it, or another kind of card under that
id), the confirm shows its question and its other options ("Change something"), never Agree, and `AppModel.answer` sends
no `agree` for it, so nothing is agreed blind and the owner can still get out of the card, as on the Mac.
An option whose value is `agree` is offered only that way (`SetupThread.mayOffer`), whether or not its confirm names a
notice: a confirm that offers `agree` with no `agrees` draws its other options and no Agree, and `AppModel.answer` sends no
`agree` for it. Whenever a confirm hides the Agree it offers (`SetupThread.hidesAgree`), it says so above the options that stay: "The rules didn't come through, so there's nothing to agree to yet." (`coach.rules_not_shown`), with **Try again**, which reads the thread again so an Agree appears under the notice once it arrives. tafs cloud counts an `agree` only under a rules notice shown before it; this is the second lock, the one the
owner sees.
As Android and the Mac. Test: `SetupTests.testAConfirmThatAgreesToRulesNeedsItsNoticeDrawnAbove`.

## Coach waiting

A Coach chat paused on a card its person answers (an approval, a sign-in, questions, a confirm), as
Home lists it ([api.md](api.md) › Coach waiting; `KIFF/TafsCloud+CoachWaiting.swift`,
`CoachWaitingCard` in `Views/NeedsYouView.swift`, `AppModel.openCoachWaiting`):

- **Where:** Needs you lists Home's `coach_waiting` after the steps, newest first, one per chat, in
  tafs cloud's words only: `words.line` ("Coach is waiting for your approval.") and `words.open`
  ("Open Coach"). Needs you never says nothing is waiting while one is listed, and Home's count is
  tafs cloud's `needs_you`, which has each once.
- **Not the chat on screen:** while Coach is open on a chat (`AppModel.coachChatOnScreen`: `setupChat`, or
  the thread's session), that chat's row isn't drawn and isn't counted (`coachWaiting` is Home's
  `coachWaitingListed` less it). Of tafs cloud's `needs_you` count only the rows hidden come off, never below
  0, and the line under the count is then the app's own count words, not tafs cloud's line that counts it.
  Closed, the row and its count are back as Home listed them. Open Coach takes the row and the badge
  together, in the same tap.
- **Read leniently:** one without its chat (`session`) or either line is left out, never Home with it.
- **The way in** opens Coach on that chat (`openSetupChat(session)`), where its card waits, on one tap. Someone who may not
  use Coach (`mayUseCoach`) sees the line alone, never a button that does nothing. The Set aside swipe is on
  the row's line alone, never over its buttons, so no drag recognizer sits around Open Coach.
- **At once:** when Coach's run pauses on a card while its chat is open (its stream's live line ends on
  `waiting_for_you`, or it ends `PAUSED`), the app reads Home once as that stream ends
  (`AppModel.stillWaitsOnYou`), so the row and the badge come while Coach is still open, not after it closes.
- **When the run ends:** a run that ends on its stream, however it ends (`COMPLETED`, `CANCELLED`,
  `ERROR`; `AppModel.readsHomeAtEnd`), reads Home once too, and so does a run seen ending on a read of the
  thread (at work at the last read, idle now, with no stream), or handed over. A row of that chat that
  waited on the person goes, with its badge, without waiting for the next read. A stream that drops with
  no end reads nothing.
- **The line's date** ("depuis le 14 nov.") is tafs cloud's, inside `words.line`; the app draws it as sent.

**Set aside** is "not now", never an approval: nothing is signed, and no Face ID. Only signed in (not the
sample), and only what tafs cloud offers: KIFF's holds, "Did this happen?" and steps never get it. As on
Android since 86 (`AppModel.setAsideCoach`, `CoachWaitingCard` and `SetAllAsideButton` in
`Views/NeedsYouView.swift`):

- **One chat:** a row whose `words.set_aside` tafs cloud sends can be swiped away either way (a mostly
  sideways drag past 96 points, beside the scroll), and has an outline button with the same words, and
  an accessibility action, so a swipe isn't the only way. Each calls
  `POST /v1/home/coach-waiting/{session}/set-aside`, with this phone's signed read of its connections
  (`Planque-Device-Signature`) when it has one, so tafs cloud can withdraw a connection that chat asked for.
  tafs cloud answers `{set_aside: [session], withdrawn}`.
- **Every chat:** with two or more rows and Home's `coach_waiting_clear`, its **Set all aside** sits above
  them. It asks once, in tafs cloud's words (`words.title` names the count, "End 2 waiting Coach chats?",
  then `text`, `yes` and `no`), then calls `POST /v1/home/coach-waiting/set-aside`, with no body.
- **One call per gesture:** the swipe asks only as it ends, once. A chat already being set aside
  (`settingAside`, marked before anything is awaited) sends nothing again until tafs cloud answers, nor does
  Set all aside meanwhile.
- **While tafs cloud answers:** a row being set aside isn't drawn, and the badge leaves it out (never below
  0), so a swipe that took never springs back looking untouched (as Android 94). Set all aside hides every
  row it covers the same way. A Home read meanwhile doesn't draw it again. A refusal brings the row back.
- **After:** the row stays gone once tafs cloud takes it, with a success tick, and Home is read again: the badge is
  tafs cloud's `needs_you` count as sent. A refusal brings the row back and says why in tafs cloud's words
  (`lastError`), with a warning tick.
- **Coach driving the app** can't set a chat aside: Set aside, Set all aside and its ask's yes carry the
  confirm mark ([drive.md](drive.md)), so a driven touch on either button is refused and nothing is sent
  (`DriveTests.testATouchOnSetAsideIsRefusedBeforeAnythingRuns`). The row that carries the swipe and its
  accessibility action is marked too, though the drive registers neither; its Open Coach is marked as not
  confirming.
- **Coach on a taf is only for its manager.** Coach opened on a taf's page takes that taf (Improve <taf>) only for
  someone who manages it (`AppModel.openCoach`), as every other way into Coach on a taf (`askCoachAbout`,
  `discussCardUnit`): tafs cloud takes improving a taf only from them. Anyone else gets Coach on no taf. A run's
  **Ask Coach** (A taf's work › a run) shows only for someone who may use Coach and manages the taf
  (`KnobRequestDetail.offersAskCoach`), as on Windows. So does Needs you's **Change the limit in Coach**, in both
  its places (`AppModel.mayImproveInCoach`): a limit is the taf's Card, and answering a held call doesn't make
  someone its manager.
- **The pencil** (New conversation) in Coach opened on a taf ("Improve <taf>") starts a plain Coach chat,
  on no taf (`newCoachConversation`), and so does New taf at the chat's top. It stays plain: Coach closed
  and opened again on the same taf's page doesn't go back to that taf's mode; another taf's page opens on
  that taf. On an empty chat about a taf it opens a plain one too: only an empty plain chat stays, where
  the pencil shows its top (`coachChatIsEmpty` is false while the chat improves a taf), as on Android.
- **A new conversation:** a chat set aside is never the one Coach goes on in. When it's the chat shown (or
  the latest one shown together), Coach starts a new conversation (`newSetupChat`), so a new job's first
  message asks for a new chat (`new_chat`) and never names the ended session. When Coach next picks its
  newest chat by itself and that's one set aside on this phone, it starts a new conversation instead. These
  are kept in memory only, never written to the phone (docs/data.md). Reopened from Previous conversations by the
  person, the chat opens as any other.
- **A new job after a hand-over:** every message to Coach says the app follows a new chat
  (`new_chat_after_handover: true`, [api.md](api.md) › `POST /v1/tafs/{id}/messages`). When tafs cloud
  starts one because the chat shown already handed a taf over, its answer, or the stream's `session` event,
  says `new_session: true` with another session, and Coach follows it (`followNewSetupChat`): the new chat
  is the one shown (`setupChat`), with the message just sent and the answer streaming into it, and the old
  chat stays under Previous conversations. The message shows once: it's matched to tafs cloud's copy by
  id, as any send. The same session, or no `new_session`, keeps the chat shown. Needs you's rows are tafs
  cloud's, by session, so they follow at the next Home read; this phone keeps no current-chat id of its own.
  Set aside's `words.done` ("You'll find it in Previous conversations.") isn't drawn yet.

Tests: `TafsTests/CoachWaitingTests.swift`; a run's end, `SetupTests.testACoachRunEndingReadsHome`; the
pencil, `VersionsTests.testThePencilInATafsCoachModeStartsAPlainChat` and
`VersionsTests.testThePencilOnAnEmptyChatAboutATafOpensAPlainOne`. One tap opening the chat is pinned
by the card's structure only; the tap itself needs a device.

## Your step

A step a taf may never take itself, prepared and handed to its owner ([api.md](api.md) › Your
step; `KIFF/TafsCloud+YourStep.swift`, `Views/YourStepCard.swift`, `AppModel.answerYourStep`):

- **Where:** Needs you lists Home's `your_steps` first, newest first, as Android does, each card
  naming its taf. A taf's page shows the step on the request that waits on it (its
  `your_step`), with Home's copy when Home has it. The card is tafs cloud's words only: `title`,
  what, why, and `done` and `skip`.
- **The vendor's page:** a button only when tafs cloud sent `link`, `link_host` and `words.open`,
  the link is https, and `link_host` is the link's own host. The host shows under the button,
  so the person sees where it goes. The app never decides from a URL it parsed itself, and a
  link without all of that shows no button. A taf's request carries no link.
- **The answer** goes to KIFF, never to tafs cloud. The hand-off is read first
  (`GET /v1/me/handoffs/{handoff}`) for the version the phone signs; one whose `status` isn't
  `waiting` isn't sent, and the shared words say it has ended. Then
  `POST /v1/me/handoffs/{handoff}/answer` with `done` or `skipped`, signed with the device key
  over `kiff.handoff.v1` (`KIFFClient.handoffMessage`, pinned by KIFF's vector), under Face ID
  or the passcode as a Refuse is, never the approval key, which signs only what grants
  authority. The prompt is tafs cloud's words: "Done · {what}". Only a person who answers the
  account's holds, with the session's device key, sees the buttons. A 409 means it was answered
  meanwhile, or it ended: it leaves Needs you. Answered here, it stays out of Needs
  you and its count while Home still lists it, until the run hears the answer.
- **Its notification** (`handoff` in the payload) opens Needs you on that step.

Tests: `TafsTests/YourStepTests.swift`.

## Pairing a computer

Account → Devices → **Add a device** pairs one of the person's computers, or a new phone or tablet
(§5.8, `isPhone`: `platform` `ios`, `ipados` or `android`), from this phone
(KIFF's pairing contract §5; `KIFF/Pairing.swift`, `PairComputerView`,
`AppModel.pairComputer`). The phone holds the approving half; the computer never pairs itself.

- **The camera's preview** follows how the screen is held, the four ways: on iOS 17 and later the
  system's rotation coordinator turns it (`AVCaptureDevice.RotationCoordinator`, a half turn included),
  and before, the screen's orientation does, set at each layout and after each rotation
  (`QRScannerController.previewAngle`). An iPad in landscape showed the computer turned 90° before.
  The Mac's preview is left as it was. The QR reads the same whatever the turn.
- **The scan:** the camera reads the computer's QR. `PairingRequest.read` checks it strictly before
  anything is shown or signed: `kiff.pair.v1`, no field KIFF doesn't take, `exp` not passed and at
  most 5 minutes ahead, a known `kind` and `platform`, a usable `name`, a 32-byte nonce, P-256 keys
  that differ, `approval_pub` exactly for `hello` and `enclave`, `key_store` only `software` (with it, whatever the kind, a `view` device: no approval key and no
  credential, the code over `pub` alone), and `credential` (the computer's own platform passkey, as Windows pairs with
  Windows Hello) only for `passkey`, exactly `{id, public_key}`, an id of at most 1023 bytes and a
  P-256 key that isn't the device key. The body sends it on as read. A code it won't pair is said in words, and the camera keeps reading.
- **Before the fingerprint:** what pairing gives by kind ("… will be able to approve your tafs'
  actions with Windows Hello"), or for a computer whose key is in software (`key_store: "software"`,
  which KIFF pairs view-only) "… will show your tafs and send approvals to this phone" in its place
  (`pair_gives_view`), "Only pair a computer you're
  using right now", and "Does your computer show XFI4MD?" with the check code (§5.2, base32 of
  sha256 over the keys' DER, a passkey's key in the approval key's place; the shared vector `H6SJNU` and `LTJFF6` is asserted literally).
- **Yes:** the approval key signs `POST /v1/me/pairings` (`kiff.request.v1` over the QR's fields),
  behind Face ID or Touch ID naming the computer, never inside a window. KIFF's code is said beside
  the one checked; if they differ, the person is told to sign the computer out if it isn't theirs.
  A refusal is KIFF's `words`, or the app's own line for its code where KIFF sent none.
- **After a yes, Devices follows it:** the computer finishes its own half after the phone's yes, so
  until KIFF lists a device it didn't before, the list is read again every 3 seconds, ten times at most
  (`AppModel.followPairedDevice`, as Android's tafs#1281). Devices is also read again when Add a device
  closes and whenever the app comes back to the front, so a device added meanwhile shows without
  closing Devices and opening it again.
- **Signing a device out:** the approval key signs `DELETE /v1/me/devices/{id}` too, since removing a
  device that holds an approval key or a passkey is an approval.
- **The account's passkeys** are listed under Devices, with Remove for the person's own (the approval key signs
  `DELETE /v1/me/passkeys/{id}`); a computer's own goes with its computer. **Removing the last passkey that can
  approve warns first:** "This is your only passkey that can approve. Without it, you need another device that can
  approve." (`settings.devices.passkey_remove_last`). Every passkey KIFF lists counts, a computer's own included, told apart by id (a computer's by its device),
  since they all approve (`AppModel.removesLastPasskey`, as on Windows). A read of the list that started before a
  Remove is dropped when it ends, so the removed passkey never comes back on screen.
- **A phone or tablet** takes `kind` `enclave` or `keystore` and always an approval key, with
  `device_kind` sent on as it came; whether a kind matches its platform is KIFF's check
  (`invalid_pairing`), as on Android. Its alert says what it gets whatever its biometric
  (`pair_gives_phone`), to add only one in hand now, and asks whether the new phone or tablet shows
  the code.
- **Coach** can't start or confirm a pairing: both controls carry the confirm mark.
- Its lines are tafs#1033's `settings.devices.pair*` keys, shared with Android.

## A computer's asks

A computer this phone added as `phone` (design/add-this-mac.md) approves nothing itself: it sends KIFF the exact request it would
send, and this phone decides. Needs you lists the open asks (`GET /v1/me/asks?for=me`, `AppModel.loadAsks`), and a
`computer_ask` push reads them again with the phone's own session, trusting nothing from the push. A read that fails is said on Needs you
(`needs_you.asks_unread`, `AppModel.asksUnread`) with Try again, never drawn as nothing asked; a read that answers clears it.

- **Which asks are drawn** (`Asks.act`, every case of the shared `vectors/asks-act.json` in `AsksTests`): a POST in plain https on
  port 443, with no user info, query or fragment, on the host of the one service that owns the route (KIFF's for a draft confirm, a
  new Card and extra room; tafs cloud's for a version's switch and live, and a trial's install). The path is read as
  written, never decoded, and its body must hash to the `body_sha256` KIFF stored. Anything else is no act.
- **What's shown before it's signed** (`AppModel.AskFrame`): a draft confirm shows its draft, when the body names only the drawn
  draft version. A taf with no app, its draft unsigned at that version with its Cards read and none (never null or absent, the
  shared table's N1 and N2, `vectors/cards-for-the-phone.json`), is titled `approval.no_app.title` and says
  `approval.no_app.text` in place of the Card's lines. A switch or live shows the version's note and its draft's Cards, when the body asks for nothing more. Any other
  act, or one whose frame can't be read, says it can't be approved here (`approval.ask_cant_approve_here`) and offers Decline only.
  A connection's approve is read by the ask's own digest (`PlanqueClient.grant(_:digest:)`, `GET …/grants?grant=&digest=`):
  planque answers in the words that digest is of, which are the computer's language when it reads planque in another. The
  phone works the digest out again over the words that came (`AppModel.askedGrant`), shows them as they are, never
  translated, and says so above them when they aren't in the phone's language (`approval.digest_lang`). A digest planque
  refuses (`404 digest_not_this`), or one that doesn't check here, is never drawn: the card says it couldn't be checked
  (`approval.digest_unchecked`), and offers Decline only. Its Approve reads the grant by that same digest again
  (`connect(…, ask:)`), never planque's list, which is in the phone's language, so what's signed is what was drawn.
  A new sign-in of a connection that signed out (`…/grants/{id}/connect-fresh`, `AskAct.planqueFresh`) carries the same body
  with `with_sha256`, the hash of the list of connections it brings back as the computer drew it. The phone reads the grant
  by the ask's own digest, as a connection's approve is read, so in the computer's language, and the list alone from the
  grant read alone (`PlanqueClient.grantAlone`), the one read that carries it. It draws the ask only for a grant planque
  signs in again fresh, its approve body byte for byte the ask's, and the list non-empty with this phone's own hash of it
  (`FreshMoves.sha256`) the ask's (`AppModel.freshAskFrame`); the card lists what it brings back as the phone's own sheet does. Its Approve is the
  phone's own new sign-in over that list (`connect(…, fresh: true, freshMoves:, ask:)`). Anything else is Decline only.
  "This comes from {device}." (`approval.asked_from_device`) names the computer by the person's own name for it.
- **Approving** (`AppModel.approveAsk`) sends the stored request byte for byte, behind Face ID or Touch ID, signed with the
  approval key (else the device key), never in an approval window, with the ask's id in `Kiff-Ask`: to KIFF for its routes
  (`KIFFClient.answerAsk`), to tafs cloud for a version's or a trial's (`TafsCloud.answerAsk`). **Declining** is
  `POST /v1/me/asks/{id}/decline`, signed by the device key behind Face ID, as on Android. A refused answer, approve or decline (most often an ask that changed or ended meanwhile), is said and the asks are read
  again, so a row that's gone doesn't stay.

## Pairing a Chrome

Account › **Chrome** (`ChromesView`) lists the Chromes paired to the account, with Unpair, and **Pair a Chrome**
(`PairChromeView`). The extension's side, and the contract all three sides build to, is
[chrome.md](chrome.md). The row shows only once planque offers Chromes: its `GET …/chromes` answering 404 leaves
`AppModel.chromes` nil, so planque's switch decides, never the app.

- **The phone shows the code.** `POST …/chromes/pairings` gives the lookup. The phone makes the 6-character secret
  itself (`ChromePairing.newSecret`) and never sends it. It shows `lookup-secret`, with "Pair only a Chrome on a computer
  you're at".
- **It shows a Chrome only once that Chrome's proof holds** under the secret (`ChromePairing.extensionProofHolds`). An
  offer that doesn't hold means another extension used the lookup: nothing is paired, and the sheet says so.
- **One prompt, naming the Chrome, signs the confirmation.** Only the approval key pairs a Chrome, since the extension
  later opens a sealed sign-in only on that key's release. A phone without one doesn't open a pairing, as on Android. It
  signs `tafs-chrome/pair/v1` over the pairing, the Chrome key's SHA-256, the name, this phone's key and its proof under
  the secret. The signature goes as raw `r‖s` (`ChromePairing.rawSignature`), and the extension checks it itself.
- **One signature for both acts** ("Your Chrome" 5, as Android's `confirmChromeOneTouch`). Where the extension's offer
  carries `one_touch` (a JSON true) and its `one_touch_proof` holds under the secret (`ChromePairing.oneTouchProofHolds`,
  `tafs-chrome/ext-one-touch/v1` over its key and KIFF offer, so planque can't turn it on), that one Face ID signs
  `kiff.requests.v1` once (`RequestsTogether`), over the SHA-256 of the pairing's bytes and of KIFF's `kiff.request.v1` for
  the extension's view-only device, with one `signed_at` (`AppModel.pairChromeOneTouch`). KIFF's `POST /v1/me/pairings` goes
  first, with `v3` and the pairing's hash as `with=`; then planque's confirm, with the same signature as `phone_sig` (raw
  `r‖s`) and `tenant`, `signed_at` and `kiff_request_sha256`, from which the extension rebuilds it. Otherwise (an older
  extension, or a flag whose proof doesn't hold) the same Face ID makes today's two signatures (`pairChromeTwice`), and the
  confirm carries none of the three.
- **Or Chrome shows the code** ([chrome.md](chrome.md), "Pairing by QR"). On the code sheet, **Type the code instead**
  (`chrome.qr.type`) takes the 25 characters Chrome's side panel shows (any case, with or without the dashes:
  `ChromePairing.QR.code(typed:)`). `AppModel.claimChromeQR` then does what Android's `claimChromeQr` does:
  - it reads the started Chrome, claiming nothing (`GET …/chromes/pairings/{lookup}/chrome`, signed), and checks its proof
    under the code's secret with the QR form, which binds the lookup (`ChromePairing.QR.extensionProofHolds`);
  - it claims with this phone's approval key and its QR proof over that Chrome's key (`POST …/claim`), and takes the claim
    only when its offer is the Chrome it read, byte for byte; anything else ends it (`DELETE …/chromes/pairings/{id}`).
  - **Claimed:** the match question ("Does it show K7Q2?", `chrome.qr.match`) with "A web page showing a code isn't your side
    panel". Nothing is offered for Face ID before it. **Yes, it does** (`chrome.qr.yes`) goes on to the same name, replace and
    confirm as the phone's own code, whose confirmation carries the QR form of this phone's proof
    (`ChromePairingInProgress.phoneProof`). **No** (`chrome.qr.no`) ends the pairing and says nothing was paired.
  - **Refused:** a code that isn't one, a code no Chrome shows now, and a proof that doesn't hold each have their own line,
    and nothing is claimed. A claim left unconfirmed when the sheet closes is ended then, not when it expires.
  - **No scanner yet:** scanning the QR needs the camera, and so a camera line in the privacy pages first. Typing works
    with no permission. Android scans with Google's scanner, which needs none.
- **Unpair** is signed by this phone, with no prompt, since it takes power away. The extension wipes itself at its
  next connect.
- **Approving a grant for the owner's own Chrome** (`browser.driver` = `extension` in the grant's request, read in
  `Grant.Request.browser`) sends `chrome_sites_sig` with the approve body: the approval key's signature over
  `tafs-chrome/sites/v1` of `{chrome_id, grant, sites}` (`ChromePairing.sitesSignature`), raw `r‖s`, made under the Face ID
  of that same approval, so it is one prompt. planque approves such a grant only with it, and the extension runs nothing
  outside those sites. Such an approval always takes Face ID: an approval window's tap never signs it. A grant that names
  no Chrome or no sites is refused before anything is signed. The sites are the grant's, whose digest the owner saw; the
  signature is added by the phone, never by tafs cloud.
- Its lines are `chrome.*`, shared with Android, which follows.
- **Tests:** `ChromePairingTests` (the shared vectors, a refused proof, raw `r‖s`, the sites signature over the vector's
  bytes, the refused cases, the approve body's field), and `PlanqueTests`' Chrome tests (the row only once planque offers
  it, an offer shown only on its proof, the confirmation's proof and signature verified; one-touch: one signature over both
  that KIFF and the extension both check, and today's two when the flag's proof doesn't hold). Pairing from Chrome's code:
  `ChromeQRPairingTests` (the shared QR vectors, a code read only from its own text, and a claimed pairing's QR proofs) and
  `PlanqueTests.testAQRPairingReadsClaimsAndCancelsSigned`.

### The sign-in screen

The welcome (`OnboardingView`, with `PairSignInView`, `ConnectedView`, `SignInArt`) is the one way in. Every word is a shared
key, and the drawings are shapes only, with no letter, number or word in them.

**A session KIFF no longer accepts shows sign-in, never an error.** When a refresh hears that the session has
ended, from KIFF (401) or from tafs cloud passing on KIFF's refusal (401, "KIFF did not accept this sign-in"),
whichever read says so first, the kept session is forgotten (`forgetSession`) and this screen shows, with
"Signed out of KIFF". That's the case of a session left by an older build. Anything but a 401 (an outage, a 5xx)
keeps the session and says it couldn't load, as before.

- **On an iPad or a Mac, two ways** (`OnboardingView.offersPhone`): **Continue**, KIFF's own sign-in in the system's
  sheet, and **Sign in with your phone**, the pairing QR (`sign_in.with_phone`, `sign_in.scan_with_tafs`).
- **On an iPhone, only Continue.** Any phone can open KIFF's own sign-in, so a phone never pairs.
- **Both take the Terms tick.** Continue trades its code with the ticked version (`AppModel.signInInApp`), and every
  pairing claim carries it: `claimPairing` takes it as required, and a claim with none (`pairingTermsVersion`, cleared
  when the pairing sheet closes) is never made. The tick is read after the Terms are, so a box unticked during that
  wait opens nothing.
- **Unticking ends every way in:** the pairing sheet closes and Continue's task is cancelled, which closes KIFF's
  sheet (`VendorSignIn`), so no code is traded. A session KIFF hands over just after is never kept: it's ended at KIFF
  with its own token (`AppModel.takeSession`).
- **The sample's Sign in with KIFF** (Settings) leaves the sample for the welcome. There is no other sign-in screen,
  and the old device-code sign-in (`/v1/auth/device/start`) is gone from this app.
- **Either way ends on the celebration** (`AppModel.justConnected`, shown over the home screen by the root view):
  the computer and the phone joined by a check, "You're connected. Let's build great things together.", and
  **Let's go** (`sign_in.connected`, `sign_in.connected_line`, `sign_in.lets_go`). Never in sample mode or the
  screenshots. **Nothing opens under it** (`RootView.celebrating`, as Android's): the AI-data consent waits until the
  celebration and its cards are gone, and the time-zone question until the consent is answered too. So the order is
  the celebration, the consent, then the zone. The zone is asked only when the phone's and the account's keep different
  times: GMT, UTC, Etc/UTC and Z are one (`AppModel.sameTime`), but only zones fixed by definition are joined, as Android's
  `ZoneId.normalized()`: Europe/London isn't GMT, and Asia/Tokyo isn't Asia/Seoul, though they share an offset today.
- **A phone with no Face ID or fingerprint** holds no approval key, so KIFF signs it in view-only. Its line says to add
  one (`approval.add_face_id_first`, `AppModel.noApprovalKeyHere`), not only to sign in again, which changes nothing until
  one is added. A view-only phone that holds a key keeps KIFF's line, and a Mac its own.

### Signing in with your phone

An iPad or a Mac gets approval authority the way a computer does (KIFF's pairing contract §5.8;
`KIFF/PairingOffer.swift`, `PairSignInView`, `AppModel.startPairingSignIn`/`finishPairingSignIn`):

- The device shows the `kiff.pair.v1` QR from the keys it already holds: `platform` `ios` or
  `ipados`, `kind` `enclave`, its approval key, and `device_kind` `iphone` or `ipad`. The Mac build
  sends `macos` and no `device_kind`, so it pairs as a computer through the same screen. The code
  lasts 4½ minutes, and an expired one is replaced by a new one.
- Under it: how to scan it from the phone (its Account, Devices and add button, in the app's own words) and the
  check code that phone will ask about.
- **The claim:** the device key signs `kiff.pair.claim.v1` (the nonce and the key's sha256) **with no prompt**
  (`signConfirmed`), as Android and Windows do, so the QR shows as soon as the screen opens and a renewed code asks
  nothing either. The proof is sent with `POST /v1/pair/claim` at least every 3 s until the phone approves. KIFF's
  session is then used as a sign-in's is. A device with no Secure Enclave holds no key, so it can't be paired and
  says to sign in with KIFF instead.
- Nothing is approved on this device: the phone approves, behind its own Face ID, after comparing the code.

**The phone's approve-pairing sheet** (`PairComputerView`) puts the check code first, since it, not the name, binds
the yes to the device in front of the person. Then "Add this device to your account. Only this device; nothing
else changes." (`settings.devices.pair_add_only`), the name as the device's own claim ("It calls itself …",
`settings.devices.pair_claims`), what pairing gives, and the one yes.

## Illustrations

The approved first-time and empty-state drawings: ten boards for the iPhone, iPad and Mac (two more are the
watches'). All ten are in `Design/Illustrations.swift`, drawn in code from shapes (no image file), in the theme's
colours for light and dark, with the brand's sweep (`Theme.brand`) as the mark, as `SignInArt` draws it. Each is drawn
on its board's grid and scaled to fit the width it's given, so a short screen gets a smaller drawing. The other
platforms port from this list.

**Rule 14: no text in a drawing.** Shapes only, never a letter, a number or a word, not even a symbol's: every
word stays the screen's own shared key. Every drawing is hidden from VoiceOver (`IllustrationsTests`).

| Board | View | Screen, and when |
| --- | --- | --- |
| 1. First run | `Illustration.firstRun` | The welcome (`OnboardingView`), in the mascot's place. |
| 2. No tafs yet | `Illustration.noTafs` | Home with no taf and no job listed, above the empty line (`HomeView`); the iPad's and the Mac's pane beside the sidebar, where it says there's no taf yet (`HomeSplitView`). |
| 3. Your brief, nothing to do | `Illustration.briefClear` | Your brief with no decision left (`BriefView`), where the decisions go. |
| 4. All halted | `Illustration.allHalted` | Halt all (`HaltScreen` with no taf), once every taf is halted. |
| 5. An app connected | `Illustration.appConnected` | The receipt once a key went in (`ConnectApprovalSheet`). A sign-in at the vendor closes the sheet, so it has no such moment. |
| 6. Needs you, nothing waiting | `Illustration.nothingWaiting` | Needs you with nothing waiting (`NeedsYouView`), above its words. |
| 7. Coach, no taf or one | `Illustration.coachFirst` | Coach's empty chat (`SetupChatView`), above "Ask anything about your tafs", while the account has no taf or one. |
| 8. New taf, small | `Illustration.newTaf` | Beside "Say it in your own words" in the new taf's gallery (`RecipeGallerySheet`). |
| 9. Coach starting | `Illustration.coachStarting` | Coach's start, before its first message (`SetupChatView`'s intro), at a regular width only. |
| 10. Overview | `Illustration.overview` | The Overview's header (`OverviewView`), at a regular width only. |

## A taf's question

As Android's (docs/chat.md › A taf's question): a taf that can't go on without a word or a choice from the person its run
acts for asks with kiff/agents' `ask_owner` card, and its run waits in its chat for a day at most. Every taf has it.

- **The thread keeps it** by its type (`TafsCloud.TafQuestionCard`, `ThreadCard.question`): a reader that keeps only the
  kinds it names would drop it, and the card would never draw.
- **In the taf's chat** (`TafQuestionCardView`): the taf's own words, then one button per choice with the taf's own label.
  A choice is `AppModel.answerTafQuestion`: the option's value to `POST /v1/tafs/{id}/components/{id}/answer`, with the
  question's own chat (`session`), and the run that goes on is followed again. With no choices, the reply typed in that
  chat answers it. Answered, it says how and offers nothing.
- **In Needs you** (`ReplyWaitingCard`): Home's `replies_waiting`, read leniently, only rows with their taf, run, chat and
  both of tafs cloud's lines, one per run. Open (`openReplyWaiting`) opens the taf's page on its chat; a taf this phone
  doesn't list opens nothing. The list empties at every sign-in and sign-out.

## A run's result in the taf's chat

A run that no person's chat, agent or door started (an app's event, its timetable, Run now) brings its result back to the
taf's chat as a card, never as a notification, as on Android, Linux and Windows (docs/chat.md, "A run's result"). tafs cloud serves
each run's card in `GET /v1/tafs/{id}/conversation`'s `results[]`, one per run, replaced in place by its id as the run goes on;
`vectors/taf-result.json` pins the shape (`TafResultTests`). An id read twice keeps one card, the later item in the earlier one's place,
as the Mac keeps them (`RunResult.unique`).

- **Read and checked** (`TafsCloud.TafResult`, `RunResult`, in `TafsCloud+Result.swift`): as Linux's `taf_result`, the result is
  checked again as tafs cloud checks it (`checkedResult`): its kind, each cap, and plain text only (every control, format or
  direction character out but line breaks, tabs and the joiners). One that doesn't check leaves the run's plain answer; an item the
  app can't read is left out, never the thread.
- **Where:** at the run's start among the chat's messages (`AppModel.ChatItem.result`), under where it came from in tafs cloud's
  words ("By Outlook · new email") and its time. While a result is still to come (working or waiting), the chat reads its thread
  again as it does for an answer (`resultToCome`, in `followChat`).
- **By state,** in the shared words: working, "Reading it…"; waiting on an app's event, `taf.state.waiting`; on the person,
  `chat.waiting_for_you`; done or stopped with no result, the plain answer ("…" when cut); stopped with nothing,
  `coach.stopped_part_way_before_finished`. A done run with neither shows no card.
- **By kind** (`ResultCardView`): a summary (its text, then its fields), a list (numbered), a table (its columns in full, then its
  rows, scrolled sideways), or a file (its short line, then the file's name and size, which opens the file in Files by its id). A
  kind the app doesn't know shows its title and short line.
- **▶ and "Want more?":** ▶ reads `spoken.short` with the device's own voice in the app's language, never the title; then a list's
  items one by one, or for a file "It's in the taf's chat as a file."; a table is its short line alone. "Want more?" shows only when
  the taf wrote `spoken.more`, and reads only it. Neither shows while the run is working, or where the device has no voice for
  the language; a new tap stops what was being read. Nothing read is acted on.
- **Plain text only:** every word may be a stranger's. Each is drawn with `Text(verbatim:)`: no link made, no Markdown, nothing
  it names loaded. The only thing a card opens is the file tafs cloud made.

## Tests and CI

- **Unit tests** (`TafsTests`) sit by feature: `ChatTests`, `WorkLogTests`,
  `ApprovalKeyTests`, `AttachmentsTests`, `DoorsTests`, `RecordFieldsTests`,
  `PurchasesTests`, and one file per device retest (`Retest755Tests`…), which pins what
  that test found.
- **UI tests** (`TafsUITests`): `ChatPinUITests` holds how a sent message, the work block
  and the answer sit in the chat ([chat.md](chat.md#the-sent-message-stays-on-top)).
  Every UI test class is a `TafsUITestCase`: its `launch(_:)` puts one interruption monitor in
  place that closes the simulator's own alerts, such as "Sign in to Apple Account", by their
  own button (Not Now, Cancel, Later or Close, else the last one), since XCTest's default
  handler can't and holds the test for minutes; then a tap on the status bar lets it run.
  `typeInto(_:text:)` types once the field has the keyboard, tapping it once more if the
  monitor took the first tap. Springboard itself is never queried: each check of its alerts
  took up to 31 s on a fresh CI simulator, over half the UI tests' time, so the monitor gets
  its turn before each tap instead (`TypeIntoUITests` pins that a field without the keyboard
  still fails before any typing). The screenshot sample, which every UI test launches,
  starts no App Store listener (`Purchases.startAtLaunch`), so a simulator with no Apple
  Account doesn't raise that alert from the app; a shipped app always listens, since only a
  launch argument turns the sample on.
- **CI** (`.github/workflows/ios.yml`) builds and tests, on a simulator, every pull request
  and push to main that changes what the app is built from (`ios/`, `app/strings/`, the
  workflow); a tafs cloud or Android change doesn't take a macOS runner. It builds once, then
  runs the unit tests on every such change; the iPhone's UI tests only when the screens
  (views, design, assets, `TafsApp.swift`) or the UI tests change; and the iPad's list tests
  only when the iPad's layout changes. When a pull request touches the screens,
  it takes a key set of screenshots, uploaded as the `screenshots` artifact. A `v*` tag, or a
  manual run on main started with `upload` on (it's off unless a release passes it; a run on any other branch never uploads), also uploads to TestFlight: Team at once, and the external Beta testers after
  Apple's review only when the run turns `external` on (a tag always does); a run that leaves it off still sets the build's "What to Test"
  (`ios/WhatToTest.txt`) for the Team, with nothing else touched (`WHAT_TO_TEST_ONLY` in `asc-beta.rb`). A manual run skips each kind of test main
  already passed at an earlier commit with nothing changed since that it tests (the app for
  the unit tests, the screens for the UI tests, the iPad's layout for the iPad's), so an
  upload can go straight to the archive; a tag runs everything. The upload is archived with the
  newest released Xcode 27 on the runner (the iOS 27 and watchOS 27 SDKs), not the image's
  default: a runner without one stops before signing, listing the Xcodes it has. The tests still
  run on the image's default Xcode.
- **The upload's profiles** (`ios/scripts/asc-profiles.rb`, through the App Store Connect API):
  `bot.tafs.app` with Push, Time Sensitive Notifications (turned on once in the developer
  portal, since the API can't) and Associated Domains, turned on by the script the first time,
  for `webcredentials:kiff.dev`. kiff.dev's `apple-app-site-association` lists
  `R54YWFRK4B.bot.tafs.app`, so the app's passkeys are kiff.dev's, at the origin KIFF accepts.
  A profile made before a capability was on is replaced. Only the upload signs: tests,
  screenshots and the Mac build don't.
- **Screenshot runs** are manual runs with `upload` off and `screenshots` set (`full`, `key`
  or `languages`; it's `none` by default). They wait for an empty queue: one stops at once,
  before it takes a macOS runner, while another manual or tag run is queued or running, so
  a release build never waits behind screenshots. Dispatch it again once that run is
  through.

```bash
cd ios && xcodegen generate
xcodebuild test -project Tafs.xcodeproj -scheme Tafs \
  -destination 'platform=iOS Simulator,name=iPhone 14 Pro'
```

### Looks: each line of a version's notes, on its own code

A version's notes say only what somebody saw on that version. On iPhone and iPad that's
seen by `.github/workflows/ios-looks.yml`, started by hand from main with the version's
commit and its number. It takes `ios/TafsUITests/LooksUITests.swift` from main, lays that
one file over the version's commit, builds it for a simulator and runs those tests alone.
Each test reaches one line of the notes and takes its picture, named `look-…`; a line no
test can reach comes out of the notes.

- **Sign-in.** The tests sign in through KIFF's own sign-in page, as a person does, with a
  test account's email and password. They're the `iphone-looks` environment's secrets,
  which only a dispatch from main reads, and which a reviewer approves each run. A CAPTCHA,
  an emailed code or any other check of a person stops the test; nothing goes round it. The
  tests run only where `LOOKS` is `1`, so the ordinary UI tests never run them.
- **Where the password can't stay.** The job runs on GitHub's hosted macOS runner, which is
  thrown away afterwards. XCUITest writes typed text into its result bundle, so the bundle
  is searched for the password (the search is proven on a planted copy first), is never
  uploaded, and is deleted in the job. The simulator is erased at the end.
- **What goes up.** Only the `look-` pictures, each of the one element its line is about (never a whole screen or one showing the account's email, name or address, since the artifact is public to anyone signed in to GitHub), kept one day, which the tests take after the signed-in
  screen, and a note of the version and commit they were taken on.

## What a refusal says

No raw reason reaches the person. tafs cloud's `words`, and its `error`, which it writes for the person in their
language, are shown as they are. KIFF's and planque's own reasons (an English line, a code, a vendor's words) never are:
`KIFFError.server` and `PlanqueError.server` say a plain line of the app's own by what happened (`PlainError`): signed
out (401), not allowed (403), changed meanwhile (409), busy (429), down (5xx), offline, or else "didn't understand each
other". planque's own `words` on a refusal (`PlanqueClient.refusal`), its line for the person in their language, come
first and are shown as they are: a sign-in to another account says so, never "changed meanwhile", which read as "try
again". A connect planque ended failed (409 `code: connect_failed`, planque#329) with no `words` reads as not working
on our side, never as its 409's "changed meanwhile": its `error` is the reason for Coach (`PlanqueClient.connectFailed`,
as Android's `ErrorWords.CONNECT_FAILED`). A vendor refusing planque's client (502 `code: vendor_refused_client`) is said in
planque's `error`, since it says whose it is ("… doesn't allow tafs to sign in yet"), when no `words` come
(`PlanqueClient.wordedCodes`, as Android's `ErrorWords.PLANQUE_WORDED`). KIFF's refusal of a new sign-in from where it isn't offered (403, `code: region_unsupported`) is
shown in KIFF's words too (`KIFFError.regionUnsupported`): its `message`, in the app's language, as the welcome and the
sign-in sheet's line, with nothing that says to try again. The raw reason stays in the error, for the code that acts on it (a refusal's code, a 409's reason) and for a
drive's diagnostics.

## Words and languages

The app's own lines are in the shared `app/strings/en/`, one file per feature, by key (`needs_you.approve_once` is in
`en/needs_you.json`), the same files Android reads; the servers' own lines stay theirs ([languages.md](languages.md)). `app/strings/generate.py`
writes `Localizable.xcstrings` and `Design/Words.swift`, a typed accessor per key (`Words.NeedsYou.approveOnce`,
`Words.Connect.Disconnect.title(vendor:)`), so a missing key or a wrong value doesn't compile. Nobody edits those
two files by hand: change the JSON and run the generator, and `--check` fails CI when they differ. A count picks
its plural form from the catalog's `_plural` entry, in the app's language; its number is always the first value,
written as that language writes it (1,000 in English). The catalog's `_language` entry names the language its lines
are in, and `Words` writes numbers in it, never in the device's region: an English line on a German-region iPhone
reads "1,000 runs", not "1.000 runs".
The notification extension compiles Model and KIFF, so it has `Words.swift` and the catalog too.

The app ships the eight languages `app/strings/languages.json` lists, and iOS picks the phone's (or the
language chosen for tafs in Settings or in Account › Language), else English. What the servers say comes in the same language: every request to
KIFF and tafs cloud carries `Accept-Language` with the lines' own language (`Words.locale`), then the phone's other
languages the app ships (`Words.languages`), at most four, then `en` (`KIFFClient.screenLanguages`). A language only
Siri's phrases are in never counts. The calendar's titles follow the language's order (`calendar.title.*`), and its
month view names the month on its own (`calendar.month_title.*`, the nominative in Polish). Halt all's Siri lines
are `halt_all.*`, and its phrases are in each language's `AppShortcuts.strings`. Apple reads an App Intent's
keys as its words and refuses a build whose title or description contains "siri" (90626), so no intent key or
phrase does, which `test_strings` checks. The iOS workflow's
`languages` screenshot set (a manual run with `"screenshots": "languages"`) takes the main screens in each language.

What stays in code, never in a language: JSON keys, codes and states compared with a server's, tool names, URL
schemes, what's sent to a server as data (the labels KIFF stores, a door's app and kind), every signed message,
the sample's templates and the knob's server-shaped sample, and the drive's lines only Coach reads. A screen
never reads an error's or a line's words to know what it is: a Record line the phone wrote carries `byYou`, and an
error the screen shows only for itself carries where it came from (`AppModel.fail(_:from:)`). The drive contract
tests read a `Words` accessor in the sources as the English it says (`DriveTests.readable`), so a confirming
control is still found by its words.

No English is left in the app's code outside that list: `app/strings/ios_literals.py` scans the sources literal by
literal, and the strings tests fail on any it finds that isn't kept by a rule or by name in `ios_kept.json`, with
the reason.

A line that differs by platform keeps a key of its own: the device's name (`{device}`, iPhone or iPad), Face ID and
Touch ID, the App Store and Apple ID, iOS's Settings paths. A few lines stay in code on purpose: the words the app
reads from KIFF's own answers (" · it didn't go through: "), and the sign-in's Terms line, whose markdown link
`Text` renders only from a literal.

The pages the app opens follow the lines' language (`KIFFClient.appLanguage`, the first of the languages the screens
resolved to), never the browser's:

- **tafs's own Terms and Privacy policy** (Sign-in, Account › Legal, Plan & usage): the pages Google's consent
  screen names (`Legal`), in the app's language where kiff.dev serves them: `kiff.dev/<lang>/tafs/terms` and
  `/<lang>/tafs/privacy` for de, es, fr, it, nl, pl and pt, and `kiff.dev/tafs/terms` and `/tafs/privacy` (never
  `/en/`) for English or any other language. Only a link that opens the English page from another language says so
  ("Terms (in English)", `settings.legal_in_english`, `Legal.label`). Before, they opened KIFF's pages
  (`/terms#tafs`, `/de/terms#tafs`).
- **KIFF's approval page**, for a sign-in and for approving again after Face ID changed: the link KIFF answers gets
  `lang=<language>`, and a link that already names one keeps it (`DeviceStart.inAppLanguage`).
- **A held call's page in KIFF**: `/needs-you/{id}?lang=<language>` (`KIFFClient.answerPage`).

## Haptics

One rule, as on Android (`Haptics`, `Design/Scaled.swift`):
- **A light tap on every button press,** played once in `DriveButton`, the style under `PrimaryButtonStyle`,
  `OutlineButtonStyle` and `.drivablePlain`. Every new button taps without wiring. A press and the action it
  starts tap once: a second tap within 150 ms is the same one. A drive's activation doesn't tap.
  The bar's tabs and the sidebar's foot are such buttons; Coach's own button, on the bar and in the
  sidebar, taps too (`Haptics.tap()`), as on Android 88.
- **A success tick** when an approval goes through (a held call approved, Coach's card approved) or a send
  does (to Coach or a taf).
- **A warning tick** when something the person just did is refused or fails (`lastError`, within 15 s of their own press,
  approval or send): also Coach's card when its approval fails (`AppModel.feel(approving:)`, a signature not given,
  tafs cloud's refusal or no answer) and a send kept unsent (`Delivery.feel`). One failure warns once, within a
  second. A background read that fails never buzzes.
- **A selection tick** (`Haptics.select`) when the person changes a taf's tab (Chat, Activity, Card, Setup)
  or picks another item in the iPad's sidebar; the same one again, or a change made for them, plays nothing.
- **A step tick** on dial and selector stops.
- The system's generators only (`UIImpactFeedbackGenerator`, `UINotificationFeedbackGenerator`,
  `UISelectionFeedbackGenerator`), so the phone's own System Haptics setting is followed too.
- **Set aside** and **Set all aside** tap as they're asked (a swipe too), then tick: success when tafs cloud
  sets the chat aside, a warning when it refuses (`AppModel.setAsideCoach`).
- **Settings › Haptics** turns all of it off on this device (`HapticsTests`).

## Conventions

- The phone decides nothing in KIFF mode: it shows what KIFF and tafs cloud say.
- What grants authority is signed by the approval key behind Face ID or Touch ID only, never
  the passcode; what takes it away is not ([approvals.md](approvals.md#how-an-answer-is-signed)).
- Words on screen are plain and short, and name things as the owner knows them: a tool by
  its connection's title, never its name in KIFF; a reason in words, never a code.
- A comment says why, often with the issue or device test it comes from
  ("the 845 test", `kiff/tafs#206`).

## Account and paged taf presentation

`ThemePreference` and the root's `preferredColorScheme` apply the saved
Light/Dark/System choice. Account contains the searchable cloud time-zone
picker and phone alert controls. Each alert-kind choice is sent to cloud;
Off removes this phone's registration. Time zone changes retain KIFF's signed
setup flow. The setup read sends this phone's zone (`X-Time-Zone`); when tafs
cloud set a new account's zone from it and answers `time_zone`, the account
takes it and no offer is asked.

`TafsCloud+Presentation` decodes the same DTOs used on Android. `SourcePages`
and `AppModel` cache pages and validators per taf and view, clearing on account
changes. `TafPresentationViews` draws server-defined Activity, runs, connected
apps and Workflow. The service supplies names, limits, mappings, counts and
summaries. Coach overlays the mounted screen with a right-edge transition;
Back restores the existing taf and tab. `WalletLayout` measures full Card
faces before stacking them. The API contracts and recent-run history bound
are in [api.md](api.md).

## How a taf uses websites (browser batch 2)

The iPhone draws browser batch 2 to frames 2a, 2b and 2c from tafs cloud's words only, as the Mac and Android do
([api.md](api.md), "How a taf uses websites: the two ways, and sign-in health"). `KIFF/BrowserWays.swift` holds the reads
and what's left out; `Views/BrowserWaysViews.swift` the screens; `App/AppModel+Browser.swift` the acts.

- **Connect apps** (`design/ipad-connect-apps-mockup`, owner-validated 12 Dec): one titled **Browsers** first
  (`connect.v2.browsers`, "Where your tafs browse."), then Yours. In it, the two ways (`ways`), each with its line, two
  facts and its status as a pill. The Chrome row carries its own button: **Pair a Chrome** (under the confirm mark)
  only where planque lists Chromes and tafs cloud sends `paired: false`, **Manage** once `paired: true`; both open
  Account › Chrome. Each saved sign-in (`saved_sign_ins`) sits once, set in under the cloud browser, the first 6 then
  "and {count} more": the site's tile, its health line with `used_by_words` on the same line in the health's tone, Why?
  behind ⓘ, and Sign in again, in the accent when the sign-in needs the owner.
- **Needs you:** Home's `sign_ins`, each a card with tafs cloud's eyebrow, title and line, Sign in again, then Later (soon)
  or Skip this run (stopped) beside Why?. Why? is drawn only with `why_title`; a `why` without it shows under the buttons.
  Later and Skip take the item off at once and bring it back, with tafs cloud's words, if refused.
- **A taf's setup:** `browsing` under the connections (the way, Coach's reason, and the other way's button, which opens
  Coach on the taf with tafs cloud's `ask` written in, for someone who manages the taf and may use Coach). Inside a
  connection's sheet: its way, each site's health, Sign in again, and, for one no version uses, tafs cloud's line and its
  Disconnect, which asks in tafs cloud's words and calls `disconnect-check` first; an `in_use` answer disconnects nothing
  and says why.
- **Sign in again** asks planque for its live view (`POST …/grants/{id}/sign-in`, `{}`, signed by the device key), fresh
  each time, and opens it in `SiteSignInSheet` only when it's on planque's own https origin. The web view keeps nothing
  (`.nonPersistent()`), follows nothing off planque's origin (redirects included), opens no window and downloads nothing;
  the app adds no script and no message handler. Closing it reads Home and Connect apps again.
- Every list is read item by item: one item that doesn't read is left out, never the rest, and a way this app doesn't know
  is never guessed. A tafs cloud without these fields draws as before.

**Watching a run** (`Views/RunWatchView.swift`, `App/AppModel+RunWatch.swift`): as planque's
watch is (`PLANQUE_WATCH`: the covered picture of the latest step, never a payment page, nothing kept). On a taf that uses the cloud browser, the connection on the taf's setup offers **Watch the run** to whoever
manages the taf. It opens a view-only sheet with the
covered picture of the page the run's latest step ended on, refreshed every 1.5 s while it's open, and the step's words. The picture is drawn only while the app is in front and the screen isn't captured: in the app switcher's snapshot, or while the screen is recorded, mirrored or on AirPlay, a plain cover takes its place, so nothing of the page is kept (`RunWatchView.showsPicture`).
- **planque decides what's shown** (kiff/planque `internal/planque/watch.go`): only with the account's AI consent covering
  pictures, asked at every poll; only while a watch link is open; never a page that takes a payment; every password, card
  and code field and every other site's frame covered by the worker; nothing kept, the worker holds the latest picture in
  memory for the call. It's off unless planque runs with `PLANQUE_WATCH=on`.
- **The link:** `POST …/grants/{id}/watch`, signed with this phone's key, answers a one-time link good for 15 minutes; asking
  again ends the one before. Only planque's own `/browser/watch/{token}` is read.
- **The poll:** `GET {link}/frame` is a JPEG of at most 300 KB with the step in `Watch-Step`, or `{held}` (with why:
  a payment page, no consent for pictures, the worker's reason), `{idle}` or `{ended}`; three failed polls in a row say so,
  with Try again. Any other answer is never shown (`RunWatchTests`).
- **Android** has the same screen, off behind the same switch ([android-app.md](android-app.md), "Watching a run"). The
  desktop ports haven't started ([parity.md](parity.md)).

## The app map's walk

`RouteWalkUITests` opens every route of the app map (`app/routes.json`) in the sample on an
iPhone, and writes what happened as the map, `app/map/ios.json`:
`{generated_by, mode: "sample", routes: [{route, opened, title_shown, refused_because?}]}`,
sorted by route. `opened` is what `AppModel.open(route:)` answered; `title_shown`, whether the
route's English title (`app/strings/en`) was then on screen (a refused route shows nothing new,
so it's false); `refused_because`, for a refused route, what it needs (`manages` or a
capability) when the person hasn't it, else `signed-in`: a screen only someone signed in to
KIFF opens. `{taf}` is the sample's first taf.

- **How it drives the app.** It launches once, with `-screenshots YES -tab tafs -routeWalk YES`.
  The hook (`ios/Tafs/App/RouteWalk.swift`) is a small window above the app and its sheets, at
  the right edge halfway down (XCUITest can't tap over the status bar): the test types each path
  into its field, a `DriveField` like every other, and the hook clears every request, builds the screens
  again from the start (no push, no sheet, the launch's tab), then opens the path and writes
  `path|opened` or `path|refused:why` on its label. The hook is in debug builds only (`#if
  DEBUG`; a release build's `routeWalk()` is the view itself), and only with the argument.
- **When it fails.** A route that opens and doesn't show its title; and a map that differs from
  `app/map/ios.json`. The walk prints its map between `----- BEGIN app/map/ios.json -----` and
  `----- END app/map/ios.json -----`, and attaches it to the result as `ios.json`: when the
  change is meant, that is the new file
  (`sed -n '/BEGIN app\/map/,/END app\/map/p' log | sed '1d;$d' > app/map/ios.json`).
- **In CI** it runs with the iPhone's UI tests, and beside the unit tests, in the same run,
  when what it reads changes (`ios/Tafs/App/`, the walk, `app/routes.json`, `app/map/`).

## Chrome step pictures

`ChromeShotView` shows the picture a paired Chrome kept just before a taf's step acted (kept 30 days by planque, which keeps none while its switch is off). It reads `GET /v1/accounts/{tenant}/chromes/screenshots/{step}` through `PlanqueClient.chromeScreenshot(step:)`, signed by the device as the Chromes list is, and shows the bytes only if they are WebP, at most 120 KB, and hash to the `sha256` planque sent (`ChromeScreenshot.read`). A 404 reads "No picture is kept for this step"; anything else that goes wrong reads "The picture couldn't be loaded". A call's receipt (`ReceiptView`, from the Record) lists the pictures kept for it: `PlanqueClient.chromeShots(op:)` asks `GET /v1/accounts/{tenant}/chromes/screenshots?op=<proposal_id>` (device-signed, the query covered), which answers the step ids and times (oldest first, the newest 20, none past 30 days, no bytes). Each picture is a "See the page before this step" button that opens the viewer, which then reads that step's bytes. A call that was not a Chrome step, a failed list, or planque keeping none shows nothing: `AppModel.chromeShots` answers `[]` on any failure.

**Which browser took it.** planque's list marks a picture the cloud browser took with `hosted: true` (absent on a paired Chrome's). `ChromeShotRef.readList` keeps it, and anything but `true` reads as the person's own Chrome, never dropping the picture. The receipt's row and the sheet then say "In the cloud browser" (`chrome.shot_from_cloud`, `ChromeShotRef.mark`); a paired Chrome's picture has no line. Test: `ChromeScreenshotTests.testTheCloudBrowsersPicturesAreMarkedAndAChromesAreNot`.

## A held sign-in fill: Refuse only, until the release card

A held Chrome step whose `browser` block carries `sealed_fill` (or a plain `fill`) is a sign-in fill. Allowing it takes a
release signed by the phone's approval key (docs/chrome.md, "never an allowing answer without its release"), and iPhone
and iPad don't draw the release card yet. So such a hold offers **no Approve once, no Extra room and no "Allow this from
now on"**, only Refuse, with `chrome.release_unreadable` ("This app doesn't allow filling a saved sign-in, so this step
can't be allowed. You can still refuse it."). `CardException.BrowserBlock` reads the fill apart from the step card, so a fill is known even when its card
can't be drawn, and a block of the wrong shape never fails the hold. KIFF's `can_approve_once` doesn't override it
(`KIFFMapping.held`; `HoldAllow.allowable`, the one rule behind Allow, its sheet's open and confirm; `AppModel.answer`, which signs no allowing answer for a fill whoever asks). A `browser` block that isn't an object counts as a fill: never allowed on a guess. Before sign-in fills are turned on, the server refuses an allow without a release too, from any client. Tests: `BrowserStepCardTests.testASignInFillOffersNoApproveOnceUntilTheReleaseCardExists`,
`AllowFromNowOnTests.testAHeldCallKeepsItsAgentAndItsBreaches`,
`ApprovalKeyTests.testASignInFillIsNeverApprovedOrGivenExtraRoomOnlyRefused`.

## Account › Sign-in: the email-code setting

Account › Sign-in shows `GET /v1/me/sign-in`: whether the person signs in with a code sent by email, and whether KIFF can send
codes (`available`). It is off for everyone until they turn it on, and there is no code screen in the app: the code is typed
on KIFF's page. **Turn off** goes straight from the app (`PUT /v1/me/sign-in {"email_code": false}`); KIFF emails the person
about the change. **Turn on** opens KIFF's own `/dashboard/sign-in` in the private sheet, because turning it on needs a recent
sign-in, which a device session never passes; the setting is read again when the sheet closes. When KIFF can't send codes
(`available` false) the row says so and offers nothing.

How signing in keeps a taf's actions checked ("Every action a taf takes goes through KIFF…") sits in this section, under the
setting, and, in the sample, beside **Sign in with KIFF**: an explanation beside its action, never a section of its own.
**How tafs works** is one entry of its own, below.

## One centred column on a wide window

On the iPad and the Mac, every page is one column, centred in the window, at most its width in `PageWidth`
(`Design/Components.swift`), with its text and rows aligned left inside it, as every app does (docs/parity.md, "One layout on
every app"):

- **720 points, reading pages:** Account (and the KIFF account's page), Devices, People, Alerts, Chrome, Needs you, Connect apps,
  Plan & usage;
- **980, list pages:** the Overview, sharing a taf, an app's connections;
- **640, the recipe gallery** (and Home's recipes with no taf yet);
- **1100, the Brief;** **1180, Calendar.**

Each page takes its width through `pageColumn(_:)`, before its `screenBackground()`, so the cream still reaches both edges. On a
window narrower than the width nothing changes, so the iPhone is as it was. No page sets one of these numbers itself
(`HomeSidebarTests.testEveryPageIsACentredColumnOfItsNamedWidth`).

## Store status: a read-only look at App Store Connect

`.github/workflows/store-status.yml` (by hand, and twice a day at 06:17 and 17:17 UTC) says where the App Store stands without
anyone signing in to App Store Connect: for iPhone and iPad and for macOS, the newest two App Store versions with Apple's review
state (`WAITING_FOR_REVIEW`, `IN_REVIEW`, `READY_FOR_SALE`, `REJECTED`, …) and the build each is made of, once one is chosen
(`(build N)`, from `GET /v1/appStoreVersions/{id}/build`; a number of another shape isn't printed), whether Apple has asked for something (a rejected
version), and the latest TestFlight builds with their processing, internal and external states. It's `ios/scripts/asc-status.rb`,
tested against canned answers (`test_asc_status.rb`, in `ios.yml`'s tests).
A state is read from Apple's `appStoreState`, and from `appVersionState`, which takes its place, once an answer carries that one
alone (`ios/scripts/asc_state.rb`, for the store release below too). The newer field can't say that a version was removed from sale.

- **Read only:** it calls only `GET`; it uploads, marks and submits nothing, and has no way to.
- **Prints only versions, build numbers and states:** no id, key, token, email or account detail, because the repository and
  its Actions logs are public. The result is in the run's log and its summary.
- **The key** is the `apple-release` environment's `ASC_KEY_ID`, `ASC_ISSUER_ID` and `ASC_KEY_P8`, which a run from `main` can read
  (the scheduled and manual runs both are). It is written to the runner's temporary folder and removed at the end.
- **For kiff.dev's download pages:** `asc-status.rb --json` prints only, for the iPhone and iPad app and the Mac App Store's,
  whether a version is `READY_FOR_SALE` and which, and in `next` the newest version where that's another one, with what it
  waits for: `in_review`, `approved` (it waits for our release), `refused` or `unknown`. `store-state.yml` writes it into `stores.json` with Play's
  ([android-app.md](android-app.md)), so the pages say what's on sale without anyone typing it.

## Store release: releasing or submitting without App Store Connect

`.github/workflows/store-release.yml` (by hand only, from `main` only, on the owner's explicit yes for that version and action)
does the two steps that otherwise need someone signed in to App Store Connect. It's `ios/scripts/asc-release.rb`, tested against
canned answers (`test_asc_release.rb`, in `ios.yml`'s tests).

- **`prepare`:** makes the version with `releaseType: MANUAL` from the start (or takes one still `PREPARE_FOR_SUBMISSION`),
  attaches the TestFlight build named by its number (`VALID` only), and sets What's New in each locale from
  `ios/store/whats-new/<version>/<locale>.txt` (App Store Connect's locale codes), then reads all three back. It writes no new
  localization: a What's New file for a locale the version has no localization for is left unset, and the log and the run's
  summary name it (adding a language to the listing is `listing`, a step of its own). A version with none of the files'
  locales stops it before any What's New is set. Screenshots are `screenshots`, a step of its own.
- **`screenshots`:** replaces the version's screenshots in each locale named in `locales` (required), from
  `ios/store/screenshots/<version>/<locale>/<device>/NN.png` in file order: `iphone` (6.9", `APP_IPHONE_67`) and `ipad`
  (13", `APP_IPAD_PRO_3GEN_129`) for `IOS`, `mac` (`APP_DESKTOP`) for `MAC_OS`. Only the platform's own folders are read, so a
  Mac run leaves `iphone/` and `ipad/` beside it alone. `devices` (`iphone,ipad` or `mac`) replaces only those; each must have
  its folder in every locale. The version must be `PREPARE_FOR_SUBMISSION`.
  Every file is checked first: a PNG of a size its display type takes (portrait or landscape), one to ten a set, and every
  locale on the version. Anything wrong stops the run before any write. Then each set's old screenshots are deleted, and each
  file is reserved, uploaded to the address App Store Connect gives (no API token goes there) and committed with its MD5. The
  set is put in file order. Once every set is uploaded, they're read back together, so a slow App Store Connect never leaves
  one half replaced: each one's count, every screenshot `COMPLETE`, in file order (a `FAILED` one stops the run). It writes
  nothing else.
- **`release`:** a version Apple approved and manual release held (`PENDING_DEVELOPER_RELEASE`) goes live. Any other state stops
  with the state, and nothing is sent.
- **`listing`:** writes the store listing for every locale folder under `ios/store/listing/<locale>/` (`name.txt` and
  `subtitle.txt` to the app info's localization; `description.txt`, `keywords.txt` and `promotional_text.txt` to the version's,
  with What's New from `ios/store/whats-new/<version>/<locale>.txt`). A locale App Store Connect doesn't have yet is created.
  Every field is checked against App Store Connect's limit (30, 30, 4,000, 100 UTF-8 bytes for keywords, 170) before any is
  written, and every folder must be an App Store Connect locale (`locales` narrows the run to some); an absent file
  leaves that field as it is, an empty one is refused. The version must still be `PREPARE_FOR_SUBMISSION`; every field is
  read back, and nothing is submitted. The app info is one for the whole app (iPhone, iPad and the Mac App Store build), so
  while another version is in review it isn't open to edit: `listing` then stops before writing anything and names the app
  infos' states.
- **Every mode checks before its first write (the preflight), reads only, and names every gap at once:**
  - `submit`: each version language's description, keywords and support URL, and What's New on any version after 1.0;
    each app info language's name and privacy policy URL; the primary language's screenshots for each device the
    platform needs (iPhone 6.9" and iPad 13", or the Mac), all `COMPLETE`; the age rating answered; App Review's contact,
    and the demo account when one is needed; the build's export compliance; then each new product's version
    (`new_products`). The run stops with "would be refused, preflight: …" and calls Apple for nothing.
  - `listing` / `version-listing`: every field's limit and https, and en-US's URLs to copy. `screenshots`: each file's
    size and count, and each language on the version. `prepare`: a valid build and What's New. `release`: the held state.
- **The support and privacy policy URLs:** App Review refuses a version whose any language lacks a support URL (on the
  version's localization) or a privacy policy URL (on the app info's). `listing` gives every language, those it writes and
  those App Store Connect already has, its own `support_url.txt` / `privacy_policy_url.txt` from
  `ios/store/listing/<locale>/` when there's one, else en-US's, read from App Store Connect, and reads them all back.
  `version-listing` gives the support URL only, since the app info is locked. Each must be `https`, and with no `https`
  value in en-US nothing is written. `submit` reads both before any write and names every language still missing one.
- **`version-listing`:** the same, for that case: only the version's fields (description, keywords, promotional text, What's
  New). Name and subtitle are left as they are, and so is any locale the app isn't named in yet, since App Store Connect
  takes a version's text only in a locale the app has a name in. The log says each one held. Run `listing` once the app
  info is open again.
- **New products go in with their version:** `submit` takes `products`, the product ids of new subscriptions and new
  credit packs. App Store Connect keeps a product's metadata on a **version** of it, and a new product's version reads
  `PREPARE_FOR_SUBMISSION` until it's added to a review submission (Apple's "Managing In-App Purchases"). The product's own
  `state` field is the deprecated one: it reads `MISSING_METADATA` for a complete new product, so it neither passes nor fails
  one. Each product named must have:
  - its latest version `PREPARE_FOR_SUBMISSION`;
  - on that version, localizations, each with a name and a description;
  - a review screenshot `COMPLETE` (on the product, not the version);
  - a price (for a pack, a price schedule that holds one);
  - availability in at least one territory;
  - for a subscription, its group's localizations.

  Any read that fails or answers something else stops the run before anything is written. So does a product whose latest
  version is ready but isn't named. Each named version then goes in as a review submission item (`inAppPurchaseVersion`,
  `subscriptionVersion`) in the one submission with the app version. The deprecated `inAppPurchaseSubmissions` and
  `subscriptionSubmissions` are never called. After the submit, the run fails unless each named version reads back
  `WAITING_FOR_REVIEW` or `IN_REVIEW`. If a run stopped after adding items and before submitting, a re-run naming the
  same products takes the open submission as it is (those versions read `READY_FOR_REVIEW`) and adds only what's missing.
  The open submission's items are read with `include=appStoreVersion,inAppPurchaseVersion,subscriptionVersion`, since App
  Store Connect sends an item's target only when it's named there. An item whose target doesn't come back counts as another
  item and stops the run.
- **`withdraw` puts a newer build in place of a version waiting for review,** as Remove from Review and a rename do in the
  console, with no web sign-in. App Store Connect keeps one open version per platform. It takes `version` (the one in review)
  and `rename_to` (the one it becomes, later than it, not yet made), and writes nothing unless the version is
  `WAITING_FOR_REVIEW` and the one submission waiting for review holds it alone. It then cancels that submission, reads the
  version back until it's `DEVELOPER_REJECTED` (12 reads at most), renames it and reads the name back. `prepare` and
  `submit` take a `DEVELOPER_REJECTED` version as they take a new one, so `prepare` with the new build and `submit` follow.
  The cancel can't be undone: the version waits at the back of App Review's queue once it's submitted again.
- **`submit`:** a staged version (`PREPARE_FOR_SUBMISSION`, with a build) gets `releaseType: MANUAL`, read back before anything
  else (a version that doesn't read MANUAL is never submitted), then goes into a new review submission, or the open one
  if it holds nothing, or this version alone; an open one holding anything else stops the run, since it would go to review too.
- **The version is typed twice** (`version` and `confirm`). A mismatch stops the run before the key is written. `mode` and
  `platform` are choices, `version` must read like `1.0.1`, and every input reaches a script through the environment only.
- **The same key, rules and output as Store status:** `apple-release`'s key, written with mode 0600 and always removed;
  `permissions: contents: read`; only versions, build numbers and states printed. `store-status.yml` reads the result back.
- The macOS app is the same app record as the iPhone's and iPad's (universal purchase), so its versions are the `MAC_OS` ones.

## Help: Chrome and the emailed code, in How tafs works

Two short sections in How tafs works (the screen Account and Home open, `HowTafsWorksView`), words in `help.json` in every language: **Chrome** ("tafs can work in your Chrome": what it does, only on the sites you allow, in its own tabs; where Account › Chrome lists each Chrome and what it is used for; unpairing ends its connections), shown only where planque offers Chrome (`model.chromes != nil`); and **Sign in with an emailed code** (turn it on in Account › Sign-in; KIFF emails a code that works once for 10 minutes; never give it to anyone), shown only where KIFF can send codes (`codeSignIn.available`). The screens are named with the app's own titles (`{account}`, `{chrome}`, `{sign_in}`, `{needs_you}`), so each language writes them as the app does. The app says nothing about what the person can't use.

## Account › Chrome: what each Chrome is used for

"Your Chrome" ([chrome.md](chrome.md)): under each paired Chrome, Account › Chrome says which sites its connections are used for
("Used for wikipedia.org"), and Unpair says what it ends before it asks ("Unpairing ends the connections that use it: …. They
come back only when you connect them again."). The connections are the ones planque lists on each Chrome
(`GET …/chromes`, `connections: [{grant, name, sites}]`: not ended, not failed, only those that Chrome drives), drawn as sent
(`ChromeConnections`); the app keeps no rule of its own. A planque that doesn't list them yet leaves the line out. The replace pick at pairing, and a connection's Chrome on the taf's page, follow
planque#365's route and the extension's own pairing bytes.

## A connection's Chrome, and moving it

"Your Chrome" 2 and 4 ([chrome.md](chrome.md)): a browser connection's page (`ConnectionDetailView`, the connection that runs in the owner's own
Chrome) says which Chrome it runs in ("In Work Mac · Chrome 131", as planque names it, `request.browser.chrome_name`) and, where the
owner manages the connection, planque offers the move (its row's `use_another_chrome` action, `how: "chrome"`: planque asks the same rule its
`PUT …/chrome` applies, so the app keeps no status list) and another Chrome is paired, offers **Use another Chrome** in planque's words.
Choosing one signs the connection's sites for that Chrome with the approval key under one Face ID (`ChromePairing.switchBytes`:
`tafs-chrome/sites/v1` over `{chrome_id, grant, sites}`), **only if this phone's own signature already verifies those sites for the Chrome
it uses now** (`ChromeSwitch.signedSites`, as a re-pairing checks before it carries): a planque that widened the list gets no signature,
and a connection carried here from an earlier Chrome has none of its own to move. Then `PUT …/grants/{grant}/chrome {chrome_id,
chrome_sites_sig}` (`PlanqueClient.switchChrome`) moves it; its sites and Card stay, and the extension runs nothing whose sites aren't
signed for it. The Chromes and the connection are read again after it goes through.

## Repeated reads slow down and spread

Where a screen repeats a server read (`PollPace`; docs/scale.md): a **taf's chat follows a run to its end** as Android does
(docs/chat.md, "A run Android follows to its end"; `followChat`): with no stream, while the taf is at work or owes an answer, every
2.5 s for the first minute, 5 s to the third, 10 s to the sixth, then 15 s, for about 31 minutes (`PollPace.followDelay`, `chatFollowLimit`),
then not again until the owner writes; a run at work that nothing here follows is picked back up by its stream (`resumeChat`); with a
stream open, the thread is still read every 30 s (`chatStreamCheck`), and once tafs cloud says nothing is at work and the live answer has
stood more than 15 s, it goes and the quiet stream is closed (`dropStaleLive`); **Setup's chat** reads at 1 s (3 s idle) for ten reads, then 2, 4 and at most 8 times
that, and a card still waiting on its grant keeps the read going at the base pace (`PollPace.setupWait`); **People** reads on open and on pull-to-refresh, then every minute while it
changes and slower (up to five minutes) while the answers are the same, and **not while the app isn't in front**. Every wait is up to a fifth shorter, never
longer, so phones that started together don't read together. **Coming back to the app reads a chat's or Setup's thread once, at once** (not after the next slowed-down wait). A stream or a push, where there is one, is what tells a screen of a change; this is only the fallback.

## Pairing a Chrome that replaces one

"Your Chrome" 1 ([chrome.md](chrome.md)): on the offered Chrome's screen a pick says which paired Chrome this one replaces, or "A new Chrome (replaces none)". It starts on the Chrome with the offer's `profile_id` (an id the extension keeps for its Chrome profile and planque relays as a hint), else on the one paired Chrome of the same browser and system, else on none (`ChromeReplace.preselect`; two alike is never a guess). Choosing one shows what moves ("Moves to this Chrome: wikipedia.org"), the connections that end with the old Chrome, and that the old Chrome is unpaired once this one is paired. The confirm sends `replaces` and `carried` (`[{grant, sites}]`, at most 50), and the same fingerprint signs `carried` inside the pairing the extension checks (`ChromePairing.signedBytes`, tafs#1754), so planque can't change the list; with nothing chosen, nothing moves and the pairing is as before. **A connection moves only if the phone's own key verifies its sites:** planque's grant read gives each extension connection's `chrome_sites_sig` (the phone's signature over `{chrome_id, grant, sites}` made at approval) and `chrome_sites_carried` (planque#369), and `ChromeReplace.carried` carries a connection only when `ChromePairing.sitesSignatureHolds` accepts the signature for the Chrome being replaced (never what planque says of the sites). A connection with no verifying signature, or one carried here from an earlier Chrome (empty signature), ends with the old Chrome, as unpairing does, and the screen says so. The Chromes and the connections are read again just before the confirm, and **it signs only what the owner was shown** (`confirmChrome(…, shown:)`, the list the sheet drew): if a connection ended or the old Chrome went meanwhile, nothing is signed or sent and the sheet says "What moves to this Chrome changed, so nothing was paired. Check it and pair again." (`chrome.replace_changed`) over the new list; a read that failed signs nothing either, with its own line (`chrome.not_loaded`). The same as Android's `confirmChrome`. Test: `PlanqueTests.testARePairingSignsOnlyWhatTheOwnerWasShownReadAgainJustBefore`.

**A connection carried before moves again** ("Your Chrome" 1, planque's `paired_with`): a connection a re-pairing carried keeps no `chrome_sites_sig` of its own (the grant says
which Chrome holds it, `chrome_sites_carried`). The Chrome's `paired_with` (the pairing body and `phone_sig`, as this phone signed them) vouches for it, and a later re-pairing carries
it only when `ChromePairing.pairingVouches` holds with this phone's own approval key: the body names the same key; it names the connection with exactly the connection's sites; the
signature holds, alone (`tafs-chrome/pair/v1`) or beside KIFF's request (`kiff.requests.v1`, never paired with itself); and, once planque lists the Chrome's key (`key_sha256`),
the body was made for it. Until it does, that last check is skipped, as on Android. Anything else ends with the old Chrome, as before.

## A version that installs on a tap

Installing a version with no Card to confirm used to ask Face ID every time, for a version that only changed words too. The phone signed `tafs.version.v1` locally, and nothing ever checked it. Now it follows the switch's `change` (docs/api.md):

- **`confirm: tap` on a kind that widens nothing** (`words`, or `narrow`) shows what the version changes before anything goes live: `version.tap_words` (or `version.tap_narrow`) and the version's own note, under "Install version N?", with **Install** and **Cancel** (`AppModel.TapInstall`, an alert at the app's root). There's no Face ID. Install sends `…/live` unsigned, and tafs cloud works the tap out again there, refusing the install if it no longer holds. Cancel drops the switch, as backing out of Face ID did.
- **Anything else** asks Face ID or Touch ID once: a `tap` on `widen`, a kind the phone doesn't know, `fingerprint`, or no `change` at all, as an older tafs cloud sends. The approval key then signs the POST that makes it live (`kiff.request.v1` over the method, the path and exactly the body that goes out, `TafsCloud.liveRequest`), sent as `KIFF-Device-Signature`, as a removal is. tafs cloud asks KIFF whether this phone signed it.
- **A version with a Card draft** is unchanged: the owner reads the Card, and Face ID confirms it in KIFF.
- **`change` is read leniently:** a kind or confirm missing or of another type reads as `widen` and `fingerprint`, so an answer the phone can't read never installs on a tap.
- **Tests** (`VersionsTests`):
  - a words-only version installs on a tap, with nothing signed and the message shown;
  - Cancel drops the switch;
  - every other `change` signs the POST;
  - the lenient read;
  - the signed request carries the check, and a signed install sends exactly the bytes it signed (JSONEncoder doesn't promise the same key order twice, so the body is never encoded again).

## The event at install

A version that wakes on an app event still waiting for its yes gets it subscribed under the install's own Face ID, so its card
on the dial asks nothing more (docs/doors.md, "An app event at install"), as on Android.

- **Which event** (`AppModel.eventToCarry`): only on an install with no Card draft that isn't a tap, where the approval key signs
  the POST anyway. The version's dial must have one app event whose approval is `needed`, its stop a well-formed `trg_event_<n>`,
  heard through this taf's own connected grant with an account. Only an event the version brings or changes is carried: one the
  live dial already wakes on, the same through the same connection with the same filters, keeps its own card, since a Face ID
  never signs what the change's card didn't show. None, more than one, or a dial that can't be read: the install goes as before.
- **One Face ID for both** (`signLive(carrying:)`): the install (`kiff.request.v1`) and planque's subscribe (`planque.request.v1`)
  are built with one `signed_at`, and the approval key signs both hashes once (`kiff.requests.v1`). The POST carries
  `event: {trigger, grant, subscribe}` with planque's body as its UTF-8 text, the bytes hashed, under `KIFF-Device-Signature`
  (`v3`, with the subscribe's hash), `Planque-Subscribe-Signature` (with the install's hash and this device) and planque's read
  proof. The phone doesn't call planque: tafs cloud forwards the subscription as signed.
- **Refused:** a 400 or 409 `event_…` or `one_pair_per_install` made nothing, so the install is asked once more on its own, and
  the event waits on its own card. Any other refusal says so, and nothing is sent again.
- **The answer:** `event: {trigger, subscribed}` is read only with a non-blank trigger and a real boolean (`LiveAnswer.event`).
- **Tests** (`InstallEventTests`): which event is carried, each case; the body and its bytes; planque's two headers; the refusal codes; the answer.

## Account › Brand: changing the kit

Account › Brand › Change (`BrandEditView`) keeps who the mail is from apart from how it looks: one section holds the sender's
name, signature and company lines, the next the logo and the two colours, then each language's footer and the links. Each
field draws tafs cloud's help line under it when `words.help` gives one for its key.

- **A colour** is its hex, as tafs cloud keeps and signs it, with the system colour picker beside it on the same value.
  Picking writes `#rrggbb` into the field (sRGB, lowercase, no opacity; `BrandEditView.hex`), so what's checked and signed
  is always the hex drawn. A colour outside sRGB (Display P3) is clamped to sRGB. A hex that isn't one shows the picker on
  black until a colour is picked or typed.
- **Where each part shows:** under each field, tafs cloud's `words.where` line (the sender name, the signature, the
  company lines, the footer, each colour, the logo) and, under each link, `words.where.slots`.
- **Named links** (a kit's shape 2, [contract](../contracts/brand-kit-v2.json)): the website, privacy policy, terms and
  support page, each an `https://` field with the URL keyboard; the support email, with the email keyboard; and one other
  link, by its label and URL. A slot is sent only when something's typed in it; half an other link is sent as typed, for
  tafs cloud to refuse in its words.
  - **The check** signs only when `hosts_ascii` is exactly the slots' own hosts, once each, in tafs cloud's order: each
    page's https host and the support email's domain (ASCII only; `Brand.emailDomain`). A slot this app doesn't know is
    never signed.
  - **The sign sheet** lists every signed slot by its name and value, the other link by its signed label.
  - **A kit signed in the earlier form** (shape 1, free links) is drawn as signed, with tafs cloud's `reshape` line above
    it; Change starts with no links, since they have no slot, and the sign sheet shows exactly what the new form signs.
  - **A kit in a form this app doesn't know**, or whose slot names another host than its value's own, is unread: never
    drawn half.
- **The preview** (`POST /v1/brand/preview`): the draft drawn as the real mail, read again about a second after the last
  change, under tafs cloud's `preview.title` and `preview.note`. `MailPreviewView` draws tafs cloud's HTML with JavaScript
  off, a content rule list blocking every URL but `data:` (compiled before anything loads), and a navigation delegate that
  lets through only its own load and cancels every link, form and redirect. A draft tafs cloud refuses shows its words
  where the preview was.
- **Signing** is unchanged: the sheet draws tafs cloud's `signed_form`, never the fields as typed, and Approve shows only for
  a check the phone rebuilt (`BrandCheck.signable`).

## CarPlay

`CarPlay/CarScene.swift`, `Services/CarLines.swift` (`design/carplay-mockup`, the owner's answers of 13 Dec). The car lists
the app only once the CarPlay "Voice Based Conversation" capability is in the iPhone app's profile. Not on the Mac.

- **Your tafs**, the first screen: the tafs this phone talked to lately (`CarLately`, ids only, four at most), then the
  others, each with its state; a halted or stopped taf isn't listed. Pins stay on the watch, so the car doesn't show them.
  A tap starts that taf's call. It reads Talk's state from tafs cloud first when nothing on the phone has (the car can open
  the app), and a tap that can't start always says why on the car's screen, never nothing: the call's own error; "It didn't
  reach the server" when Talk's state can't be read; Talk off for the account (`car.talk_off`); voice consent still to give
  on the phone (`car.allow_voice_first`); a taf with no tafs cloud id (`car.cant_take_calls`). A car call takes a voice
  call's mode with no loudspeaker override, so the car's microphone and speakers carry it, asks for the car's own input by
  name (`CarAudio`, else Bluetooth hands-free), and lowers other audio while it runs, back at its end. The microphone's tap
  is made again on every route change. The `mic` message says the input (`in_port`) and the route changes (`route_changes`).
- **Needs you:** each held call as its taf and the kind of what it asks (`CarLines.kind`, `car.kind_*`), never its words,
  an amount or a name. A tap says to approve it on the phone once parked (`car.approve_on_phone`): nothing is approved in
  the car or by voice.
- **The call's screen, iOS 26.4 and later** (design/carplay-redesign-mockup, frames 1 and 2): Apple's voice control screen
  (`CPVoiceControlTemplate`), made once per call with one state for each moment (`CarCallScreen.all`): connecting, listening,
  thinking, speaking and muted, each with the mascot, the call's own state words and at most the template's two buttons
  (`CPVoiceControlState.actionButtons`). Listening has Mute and End, speaking has Stop and End, muted has Unmute and End, and
  End is always on the right. The car switches to the call's state as it changes (`CarCallScreen.shown`). Frame 2's status
  line ("Reading", "Working") waits on tafs cloud's `status` message, so until then the screen says the call's own state,
  never a guessed one. Before iOS 26.4, the information screen below.
- **A taf needs you, while driving** (frame 3, `CarNeedsYou`): a hold that comes while the car is connected is said once,
  on the car's screen and aloud (`car.approve_on_phone`: the taf and the kind, never an amount or payee), with "Remind me
  after the drive" and "Not now". Not over a call or another alert: one at a time, soonest first, and only the hold said is marked
  said (`CarNeedsYou.step`), so a second one, or one that came during a call, is said when the alert closes or the call ends. Neither button answers it: nothing is approved in the
  car. Remind me keeps the hold, and when CarPlay disconnects the phone shows a reminder for each one still held, titled
  `alert.needs_you` (no taf): to approve it on the phone, or, past `expires_at`, `needs_you.expired_line`.
- **Needs you on the car's dashboard, iOS 18 and later** (frame 5): the held Live Activity's small family
  (`onCarDashboard()`: `supplementalActivityFamilies([.small])` on iOS 18, as an opaque result that differs by
  `#available`, since `WidgetBundleBuilder` takes no `if`), drawn from the same fail-closed state as the lock
  screen: "Needs you" and the countdown to `expires_at`, never a taf, a kind or an app. The car isn't a private screen
  (passengers, a parked or shared car), and the car starts no activity of its own (`CarDashboardTests`).
- **The call** is today's call (`VoiceCalls.talk` with `VoiceCar`), on tafs's own information screen: Now (the call's
  state, or Muted), Doing (the taf's state), that it can be asked to stop or move on and that goodbye ends the call, and
  Stop, Mute and End, End on the right. Speech doesn't cut the voice off in the car (docs/voice.md), so Stop is the sure way
  to stop it mid-sentence. A car call
  opens with the phone's own screen away (`VoiceCalls.car`), since the car's screen is where the person sees it.
- **One unlock per drive:** the phone must have been unlocked once since it connected to the car (protected data at the
  connect, or `protectedDataDidBecomeAvailable` after it). Without it the car says `car.unlock_once` and asks for no
  ticket; the start sends `car: true` with `car_unlocked`, and tafs cloud refuses a car call without the unlock
  (`car_locked`, docs/voice.md).
- The car can connect before the phone's window (the phone in a pocket): its lists fill once `TafsApp` sets
  `CarScene.model`.

## Activity's record in sections

For whoever manages a taf, its Activity starts with its record, as on Android (tafs#3576): tafs cloud's sections, its
cases then senders its door doesn't know (`GET /v1/tafs/{id}/activity/sections/{cases | unknown}`, by the taf's tafs
cloud id), each under tafs cloud's title and grouped by the served `day_title`, with each row's `time`
(`RecordSectionsView`, `TafsCloud.ActivitySection`).

- **No buttons.** A row opens where its item is: a case's thread on Activity (Back returns to the record), or the
  door's page, where Do it, Pair and Ignore are, in a sheet. A case waiting on the person carries tafs cloud's `link`
  ("Answer in Refunds's chat"), which opens the taf's chat.
- **20 rows a page**, each section with its own cursor, the next read as the section's end comes into view: one read at a
  time for each, each row once across pages (`ActivitySection.join`: its newest read wins), and a `next` that's a cursor
  already read ends that section's paging. A failed page says so in the section with Try again.
- **Every word is tafs cloud's**, drawn without direction characters; a row that doesn't read is left out, never the
  section.
- **Where tafs cloud serves no sections yet** (either answers 404), Activity draws the door's case list as before,
  button-free. Held replies, unanswered writers and knocks are on the door page with their buttons, and the knocks are
  in the chat at their times, so Activity no longer draws them.

