# The Android app's code

tafs for Android phones and tablets is Kotlin and Jetpack Compose, Android 11 (API 30) and
later. It uses KIFF, tafs cloud and planque exactly as the iPhone app does: the same public
routes, every answer signed on the phone, KIFF deciding every action. It is only the
screen: the backends give its names, words, limits and rules. This page is a map of the
code; what each feature does is on its own page ([README.md](README.md)), with a line
where Android differs.

It asks for the microphone only to dictate, at the first tap of the mic, and doesn't need
one to install (`uses-feature android.hardware.microphone required="false"`): a phone or
tablet without one installs tafs, and its mic says it can't dictate there.

## Coach's screen

Drawn by `CoachScreenTest` from synthetic data, at phone size: the compact header with the plan
in tafs cloud's one line, the plan opened, the conversations menu, and the live line thinking,
working and waiting for you ([coach.md](coach.md), [chat.md](chat.md#the-answer-as-it-comes)).
Coach's bar is the iPad's (`CoachHeader`), from Coach's first screen: Back in a capsule at the start
(with ⤢ in a tablet's panel), "Coach" centred, and, once Coach has started, new conversation and ⋯
(the earlier conversations) in one capsule at the end, in Coach's own blue (`Theme.coach`, the
iPad's).
**A run that ended without an answer** (the thread's `failed: {run, code?, words}`: the model unreachable or out of funds,
`ai_unavailable`, or an uncoded `ERROR`) is the chat's last line, in tafs cloud's words, as Coach's or the taf's
(`AppState.chatFailed`, `RunFailedTest`). A later read with none clears it. A `failed` of another shape, or with no words, is no
line. Before it, a turn refused after an approval read as "Waiting for you", then as nothing. A new chat, with nothing in it yet,
shows none. One refused line per run: a run
followed live already ends with its own line, with Retry (`ChatEnd.Failed`, which keeps the stream's run), so the thread's line
for that same run isn't added; another run's still is. `contracts/conversation-failed.json`, tafs cloud's own answer, is read in
the same test. iOS draws it by the same rules in a taf's chat (`TafsCloud.RunFailed`, `AppModel.chatItems`) and in Coach's (`AppModel.setupRunFailedLine`).
**Try again under that line** only when tafs cloud says so: `failed.retry` is `true` (nothing the run did had an effect,
tafs cloud's rule, never the app's), the code is one of those it sends (`ai_unavailable`, `no_credits`,
`ai_consent_required`, `timeout`, `failed`, and the AI limits `ai_limit_account` and `ai_limit_service`, whose `retry` is
false until the limit resets), and the run's own message (`<run>.in`, the person's, as plain words with no files
and not a card's answer) is in the chat. Its label is tafs cloud's `retry_label`; with none, the app's Retry. Pressed, the
message goes again as a new message, once: the button goes for that run (`AppState.failedRetry`, `AppModel.retryFailed`). Not
while the chat is sending or at work. Without `retry`, or for a code it doesn't know, the line is words only. The same rule as
Chrome's side panel (0.2.22); iOS follows.
**A run followed live** that ends `ERROR` offers Retry under its line unless the stream's `end` says `retry: false` (an AI limit
until it resets: `StreamEvent.End.retry`, `ChatEnd.Failed.retryable`), so a tap never meets the same limit again. An `end` with no
`retry` (a tafs cloud before it) keeps Retry, as iOS reads it (`ChatStreamTest`).

<p>
  <img src="screenshots/android/coach-card.png" width="180" alt="Coach: the header, the plan line, an answered approval and the rules card">
  <img src="screenshots/android/coach-plan-open.png" width="180" alt="Coach: the plan opened to its six steps">
  <img src="screenshots/android/coach-menu.png" width="180" alt="Coach: the menu with New conversation and Previous conversations">
</p>
<p>
  <img src="screenshots/android/coach-live-thinking.png" width="180" alt="The live line: Thinking">
  <img src="screenshots/android/coach-live-working.png" width="180" alt="The live line: Drafting the Card">
  <img src="screenshots/android/coach-live-waiting.png" width="180" alt="The live line: Waiting for you">
</p>

Where Coach's screen is 600 dp wide or more (a tablet, beside the sidebar or with it folded
away), Coach's conversation has "Taking shape" beside it, as on an iPad (`SetupShapePanel`, from `AppState.setupShape`): what Coach
has made so far, read only from what the app already holds. The taf's name once it's handed over,
else the plan's title; the plan's steps, each done, needing you, at work, to do, failed or skipped
(with no plan, what Coach asked of the person and where each stands); the tools its cards connect,
each connected (with what the taf calls through it), signed in, waiting for you, or not connected
in planque's words for its state (`status_words`), never planque's `reason`, which is English, for the log; and the Card KIFF drafted, dashed until it's confirmed. Before anything, one
line says what will show there. Nothing is fetched, signed or sent from it, and the cards to answer
stay in the conversation; beside it, the plan's line above the thread steps aside, since the panel
shows it (`SetupShapeTest`). An approval card Coach took back and asks again with a new one (tafs cloud's settled `asked again`
or `rules first`) is a step set aside there, never a failed one, and no longer the card that waits: nobody's press failed
(`SetupShape.approvalFromStored`, `CardState.AskedAgain`, as iOS's `askedAgain`; `SetupShapeTest`, `ApprovalAnswerTest`).

**Nothing on screen moves while you watch.** A chat screen keeps the order it has already drawn
(`Chat.steady`, one `Chat.Shown` per open chat): a turn that streams, a card that comes with it, and the thread read again
when the turn ends leave what's shown where it is. Something new to the screen goes in at its own time among what's
shown; older than all of it (an earlier page), before it. It never goes just above a message you sent that's still on its
way, even your first: Coach's answer, and a card that comes while Coach answers, go after it. Your message,
once tafs cloud has it under its own id, takes the place of the one you sent. Opened again, the thread is in its own order, a card after what Coach wrote with it
(`CoachWords.items`). Before, a card that came while Coach answered could show above your message, then jump twice as
Coach's words came in and the turn ended; and on Android 181, every line new to the screen went to its end, so an earlier
line could draw under a later one (`ChatSteadyTest`).

A taf's page, under its compact header: the sample's Refunds; a chat opening at its newest, with a
stranger's knock and a paired sender's message at their times; and the page folded as the chat
scrolls (the last two drawn by `TafPageScreenTest`, from synthetic data):

<p>
  <img src="screenshots/android/taf-page.png" width="180" alt="A taf's page: one header row, the tabs and the Card's line, then the chat">
  <img src="screenshots/android/taf-chat-newest.png" width="180" alt="A chat opening at its newest message, with a knock and a paired message above it">
  <img src="screenshots/android/taf-page-folded.png" width="180" alt="The page folded: the Card's line gone, the header and tabs kept">
</p>

**The way back to the newest** (the round arrow at the bottom of a chat) shows once you've read back up and the chat no longer
follows what arrives. It never sits over a card that waits for your answer, such as a held call or one of Coach's cards with
Approve: while such a card reaches into the arrow's place at the bottom of the chat, the arrow waits, and it comes back once
the card has scrolled out from under it (`Chat.overCard`, `ArrowOverCardTest`, drawn at 360 × 800 dp). On 166 it covered
"Approve with your fingerprint" on a 360 dp-wide phone. iOS draws the same arrow and follows.

## Home with no taf

An account with no taf sees the jobs a taf can take on Home, where tafs cloud says so
(`GET /v1/recipes`, its `home`; [coach.md](coach.md)). Every word is tafs cloud's, in the
person's language.
- **The list** (`HomeRecipes`): `home.words` leads it, then a chip per category to narrow it
  (picked again, every recipe shows), then each recipe led by its `headline`, the problem it
  removes, with its `line` under it.
- **Only when `home.shown`** is true, which tafs cloud sets only with no taf, suggestions on, and
  someone who can set a taf up with Coach. Home then leads with the jobs, with no count above them
  ("0 tafs working", "Nothing needs you"), since a new account has nothing there yet. Otherwise Home shows `home.words` alone, its empty line.
  A tafs cloud from before `home` leaves Home's own "No tafs yet." as it was.
- **A recipe's sheet** (`RecipeSheet`): the headline, the line, `today` (what it costs today),
  then its Card in three zones titled by `labels` (`allows`, `holds`, `never`), a zone with
  nothing left out, and one button, `labels.hand`. The button opens a new Coach conversation
  with the recipe's `say` in the message box, to edit and send, as a recipe tap in Coach does
  (`AppModel.handRecipeToCoach`). Someone who can't use Coach gets no button.
- **When it's read:** the recipes are read with each refresh that finds no taf, as well as when
  Coach opens (`RecipesTest`, `HomeRecipesTest`).

**Every job, also once a taf runs** (`GET /v1/recipes/gallery`, read with each refresh;
[coach.md](coach.md#the-gallery)). tafs cloud decides what shows; the app draws it.
- **+ New** at the top of Tafs (Home no longer repeats the tagline: it is in Settings, About), in tafs cloud's `words.title` (the app's "New taf"
  while it sends none), opens the gallery (`GallerySheet`): its title, "Say it in your own words"
  (`own_words`), which opens Coach on a new, empty conversation (`AppModel.openCoachEmpty`), then
  `words.all`, a chip per category, and every job. Only for someone who may use Coach. A tafs cloud
  without the route shows no + New.
- **Explore jobs**, a row under the headline (`words.explore`), opens the same gallery to browse:
  every job to read, with nothing created. It shows with or without a taf, and for someone who
  can't use Coach too, but only when tafs cloud sends `words.explore`: it leaves them out while
  Home already lists every job, and the app draws no row of its own words (as on iPhone and
  iPad). While browsing, the gallery is titled Explore jobs and offers no "own words".
- **The strip** under the tafs list (`JobStrip`) draws `strip.ids` in their order, under
  `strip.title`, while `strip.shown`. An id the gallery doesn't list is left out. When the gallery
  holds more jobs than the strip shows, a last row, **See all jobs** (`words.see_all`), opens it
  to browse, as Explore jobs does. The strip offers jobs to hand to Coach, so it shows only to
  someone who may use Coach; someone who can't has Explore jobs, which opens the same gallery.
- **A job** (`JobRow`, also on Home with no taf) leads with its headline, then its line, then its
  apps, each with its logo. Its category's colour is its edge, and its chip's; the colour is tafs
  cloud's token for the theme on screen (`CategoryColor`), and without one the app's own colours
  show. A tap opens the same sheet as on Home, with the gallery's `labels`.
- **A job's sheet** (`RecipeSheet`) creates nothing. It shows the headline, the line, what it
  costs today, where it was proved (`proved`, "Proved on a test help desk."), its apps with
  their logos, its Card as does / asks / never, and what it reported after that proof run
  (`sample`, under `words.sample`), then how it goes, step by step (`guide`, under the gallery's `words.guide`: each
  step's title and its Do, You see and If lines, each led by `words.guide_do`, `guide_see` or
  `guide_if`; a line that didn't come isn't drawn, and without the heading the section isn't
  either, `GalleryWords.guideOf`). A job with no proof run has none of these. Its one action hands
  it to Coach: "Try it with Coach" (`words.try`) when opened while browsing, else `labels.hand`,
  and only for someone who may use Coach.
- **The words** are tafs cloud's; the app's own (`HomeWords`) stand in only while it sends none.
- **Logos** (`LogoStore`, `AppWithLogo`) load only tafs cloud's own `/v1/logos/{key}` paths, with no
  session: any other value, a URL included, draws the name alone, so no request ever leaves for a
  third party. They're kept in memory and on disk for a week, as tafs cloud's `max-age` says. A logo is decoded through
  `itemBitmap`: its header first, then read down to at most 2,048 pixels a side, so a small file can't claim a huge picture
  (from Android 1.85; the signed brand logo the same way).
  Connect apps shows an app's logo in place of its initial when tafs cloud sends one
  (`GalleryTest`, `GalleryScreenTest`).

## Labels

Missions v2.1 §3: Coach-managed chips on the flat tafs list. The app only filters by
them; tafs cloud lists them, counts them and words the filtered headline.

- **What Home sends** ([labels.md](labels.md), "What the apps get"): `labels: [{id, name, color, count, waiting,
  headline: {words}}]`, each taf's `labels: [id]` (0 to 3; missing reads as none), and `labels_words: {all}` (`HomeLabel`,
  `HomeLabelsWords`). `waiting` counts the label's tafs that wait; `color` is one of Explore's category tokens.
- **The filter row** (`LabelRow`), under the headline on a phone and over the Overview's table on a tablet: All with the listed tafs' count, then each label with its count and an
  amber dot when one of its tafs waits. Two labels show, then "+N" for the rest, which opens the row out; a chosen label further
  on stays in sight (`shownLabels`). No labels, no row.
- **It opens on All every time** the list opens (`HomeView` remembers the choice only while it's on screen). A label that went
  with a refresh falls back to All (`chosenLabel`).
- **Filtered:** the list shows that label's tafs (`onLabel`), and the headline is tafs cloud's line for it ("2 tafs working ·
  Money"), else the label's name (`labelHeadline`). The tafs still being set up and the other agents aren't shown.
- **On each row:** its labels by name, at most three, under its line (`LabelTags`).
- **"All"** is tafs cloud's word (`labels_words.all`), else the app's (`home.labels_all`).
- **A mission's row** (§3, a draft until tafs cloud sends it): filtered to a label that is a mission's (`labels[].mission:
  {id, name, goal}`), the list shows its goal in the person's words and **Log** (`MissionRow`).

## A taf's row

Each taf on Home (and the setting-up rows, and the sample tafs on the first run) leads with the mascot, as the voice design's
"Home, ten tafs" draws it (`design/Components.kt`, `TafFace`): its face is the taf's state as tafs cloud names it, Working
while it runs, Needs you while it waits, else Idle (`design/Mascot.kt`, `mascotFace`, the one Talk uses), bare and filling
its frame, as the validated frame draws it on every app: no tile, panel or line behind it. The taf's doors' rim, drawn only
while a door is open, goes around it. It never moves in a list: the open chat's Talk and the call are the mascots that move.
Talk shows the Calling still, floating over the chat ([voice.md](voice.md)); no Success bounce is drawn anywhere. Other screens (Needs you, the brief, a taf's page, the
tablet's side list) keep the coloured initial (`TafAvatar`). `HomeFaceScreenshots` checks each face and draws the rows in light
and dark into `docs/screenshots/android/home/` with `-PhomeScreenshots`. iPhone and iPad follow in their own change.

## Shared with you

Home lists the person's own tafs first, then the tafs being set up, then, under **Shared with you**
(`home.shared_you`), the tafs shared with them to use but not to manage, as on iPhone and iPad (kiff/tafs#306). A taf is
shared when KIFF's access answer for it says use without manage (`AppState.sharedWithMe`). Until KIFF has answered for a
taf, it stays among the person's own; it moves under Shared with you only once that answer says so. Home splits its ordered,
filtered list with one function (`AppState.sections`), so both lists keep the list's order (waiting first, then the one used
most recently), and a label filters both. The sample has nothing shared
(`SharedUseTest`).

## A mission's log

Missions v2.1 §6, a draft until tafs cloud's log route and its words land: **Log** opens `GET /v1/missions/{id}/log` over the
tafs list (`MissionLogView`), read only, newest first, a page at a time (`before`), More for the next.

- **Each entry**, drawn as tafs cloud words it (`MissionLogItem`): who wrote it (a taf by name; the lead and the person by
  tafs cloud's words), its kind in tafs cloud's words (`kind_words`), coloured by kind (delivered green, handed blue, stuck
  amber, decided ink, a note grey), its sentence, what it refers to (tafs cloud's words for each, else its kind: "run",
  "hold") and its value ("€4,120 sorted"). The time is the phone's own ("14 Nov, 07:10").
- **A removed taf's entries stay**, greyed and marked `mission.removed`, so the history is whole.
- **Nothing in it acts:** it reads only. An entry with no words isn't drawn, and a page read twice shows once
  (`MissionLogs.drawn`, `MissionLogTest`).
- **Ask Coach** under the title, for whoever may use Coach: Coach opens with the mission's name in the message box, and
  nothing is sent (`AppModel.askCoachAboutMission`). Your brief's Evidence opens this same view.

## Your brief

Missions v2.1 §7 (a draft until tafs cloud serves `GET /v1/brief`), as on iPhone and iPad: "Your brief" takes Needs you's place
once there is one (`BriefTab`, `views/BriefView.kt`; `kiff/Brief.kt`). Until then, and for anyone tafs cloud sends none to,
the Needs you tab is exactly as today. The switch is the route itself: a 404, a failure, another shape, or a brief with no
decision, nothing done and no next move is no brief (`AppModel.loadBrief`, read with every refresh).

- **Read leniently, in v2.1's names** (`Brief.parse`): `decisions` (`question`, `answers` with `recommended` and `decline`,
  `why`, `meanwhile`, `deadline_words` (drawn; `deadline`, a time, never is), `urgent`, `later: {words}`, `now_why`, `note`, `ref: {kind, id, taf}`), `more`, `done`
  (cases with `state` and `next_check`, `value`, `log`), `next_move`, `rest`, `credits: {words}`, `labels` and the headings'
  `words`. Field by field: a part the app can't read is left out, never the brief; unknown fields are ignored.
- **Drawn as sent:** the tab is named tafs cloud's `words.title` ("Your brief"), else Needs you. Decisions first, each with its
  taf, Coach's recommendation and its why (no why, and the answers show as equals), what happens meanwhile, why it can't wait
  when it can't, and its answers (the recommended one filled, a decline in red, Later beside them). Then one next move (Start
  opens Coach with it in the message box; nothing is sent), then Done case by case (green once closed, amber while waiting),
  with its value and Evidence, which opens the mission's log. On a wide screen, decisions beside Done, the next move under
  Done. Every heading is tafs cloud's; the app's own (`brief.*`) only stand in where it sent none.
- **Label chips** (`LabelRow`, as on the tafs list, All with no count) filter the brief: `GET /v1/brief?label=`, as tafs
  cloud filters it. A chosen chip tapped again is All.
- **An answer is never given from the brief** (`BriefRoutes.destination`). A tap opens where the decision's own signed answer
  is given, over the brief with a way back: a held call (`ref.kind: hold`) on its own card in Needs you (`HeldCallCard`), with
  **no answer chosen**, so the person approves there, with the fingerprint asked there and a fresh signature; a step
  (`step`) on its own panel; a taf whose scheduled check couldn't read (`check`, "Open the taf") the taf's page on the tafs tab,
  by tafs cloud's id in `ref.taf`, where the owner sees why; a connection to sign in again (`connection`, "Sign in again") Connect
  apps, and that app's own sign-in there when tafs cloud names its entry (`ref.entry`; [Sign in again](#sign-in-again));
  anything else (a proposal, no id) Needs you's list. The answer tapped isn't part of
  the destination; the brief's code signs and sends nothing (`BriefTest`). Answered there, the card goes back to the brief.
- **Coach's chats that wait on you** (`coach_waiting`, `{count, words}`) are one line under the decisions, in tafs cloud's words
  ("17 Coach chats wait for your answer."), opening Needs you, where each waits with Open and Set aside. It's Needs you's `coach`
  part, so the brief's numbers add up to the badge; drawn only when tafs cloud sends a count above 0 with its words
  (`theCoachChatsThatWaitAreReadOnlyWhenThereAreSome`), as iOS does.
- **Needs you stays reachable.** The rest line (`rest`) opens today's Needs you list; whenever Needs you holds something the brief
  doesn't show, that count shows there too, with the same link, even when tafs cloud sent no `rest`
  (`AppState.briefNeedsYouLine`). It's matched by item, never by count: held calls by KIFF's id and steps by their hand-off
  against the brief's `ref`, so a brief showing as many decisions as Needs you holds, but different ones, still shows the line. A held call's alert opens Needs you's list over the brief.
- **The tab opens on the page it will show, and only the person moves it** (`bellPage`, `NeedsYouPageTest`). The brief is read
  after the list, so until it's read, or tried (`AppModel.briefRead`, a refresh that failed counts as tried), the tab says
  `common.loading` under a computer's asks, and draws neither page. Then it opens on the brief, or on Needs you's list, and keeps
  that page while it's open: a brief read once the list is in front doesn't cover it, and the tab stays named Needs you
  (`tabTitle`'s kept page). A held call's alert, before any brief is read, keeps the list. Leaving the tab, or tapping it again,
  lets it choose anew. A kept brief whose last decision was answered gives way to the list.
- **Needs you's list says "Nothing is waiting" only once it's read** (`needsYouRead`, from `listLoaded` and `listUnread`): until
  this account's first read ends it says `common.loading`; a first read that failed says `home.couldnt_load_from_kiff`, with
  Try again, which reads again. As iPhone and iPad's `NotRead`, in the same words.
- **Needs you says when its last read failed** (`NEEDS_YOU_READ_FAILED`, `NeedsYouReadFailedTest`): a refresh fails whole when
  tafs cloud's Home or KIFF's held list fails, and keeps what was drawn; Needs you then says so under its title, in the words
  the Tafs tab says it in ("Can't reach KIFF" or "Couldn't load from KIFF"), with Try again, above the rows of the read before,
  never those rows as if now. Which of the two reads failed, its error's class and how long it took go to the device's log under
  `tafs.refresh` (`timedRead`), numbers only.
- **Needs you in tafs cloud's one order** (`needs_you_order` on Home, `NeedsYouRef`, `inNeedsYouOrder`, `NeedsYouOrderTest`):
  every row that waits (a step, a phone line, a sign-in to renew, a Coach chat, a currency request, a held call, a step in the
  hosted browser or a held send, a saved sign-in, a refusal, a taf's question, a held reply) is one list, drawn where the order
  names it by its list and its id there, newest first as tafs cloud made it; the app sorts nothing. A row with a name the order
  doesn't hold yet came after Home was read, so it's the newest and stands first, as Windows draws it; a row with no name in it,
  a knock, follows the rest; with no order sent, the rows draw as before. A part of the order that doesn't read is
  left out alone. A saved sign-in is named by tafs cloud's `id`. A computer's asks stay first, above the list.
- **Later** (`POST /v1/brief/decisions/{id}/later`) moves a card to the next brief only once tafs cloud took it; refused, the
  card stays and the alert says why. Never on an urgent decision, whatever was sent (`Decision.laterShown`, and the model
  refuses it too).
- **Urgent** is tafs cloud's call: a red border, its word on the badge (`words.urgent`), its `now_why`, no Later. An alert
  with `brief_kind` (`brief`: "Your 08:00 brief is ready.", or `urgent`: one that came at once, a held call's with
  `decision: hold:<id>`) opens where its `open` says (`brief` opens the brief, a held call's Needs you), sounds as its
  channel does (below; on Android 8 and later the channel, not `level`, decides: an urgent alert interrupts even when sent
  `level: quiet`), and with the app open reads the brief again; one brief's alert replaces the last. An earlier draft's
  `kind: brief|urgent` reads the same. **Channels** (`AlertChannel`), each set apart in the phone's settings: a held call
  stays on Needs you's, interrupting, even when tafs cloud marks it urgent, so the settings an owner gave it hold (Android
  never carries a channel's settings over); an urgent alert that isn't a held call goes on **Urgent**, interrupting, with
  Needs you's sound; Your brief's on **Briefs**, with the phone's notification sound but no pop-up (`IMPORTANCE_DEFAULT`, since
  Android 126: the first, quiet `briefs` channel is deleted and replaced by `brief`, since Android never raises a channel's
  importance); anything else quiet on Other alerts.
- **A mission's log:** Done's Evidence opens the same `MissionLogView` the tafs list's mission row opens (A mission's log,
  above), by the log id Done carries (`log`) under the mission's name. Ask Coach there opens Coach with the mission's name in
  the message box; nothing is sent.
- **The sample's brief** (`SampleBrief`, stand-ins for tafs cloud's words, in each language from app/strings' `sample.brief.*`
  and the brief's own headings) shows only for the store's screenshots: a debug
  build opened with `--ez screenshots true --ez brief true` (and `--es briefLabel money`, `--ez briefUrgent true`), with its
  mission's log as one page (`SampleBrief.log`, `AppModel.missionLog`). Its missions are Parcels (the label `money`), Leads
  (`clients`) and Support. The sample walk keeps Needs you, and has no log.

## Choose a plan, Get tafs ready and the alerts screen (1.2)

The owner's approved 1.2 screens, drawn from KIFF's and tafs cloud's reads; the app decides no plan, price, step or tax.

**Choose a plan** (`PlanCards`), on its own screen (`PlansScreen`), where KIFF's offering (`GET /v1/offering?channel=google`,
`contracts/kiff-offering-*.json`, `KiffClient.offering`) lists plans and the person manages billing; otherwise the plan
rows as before (`PlansPanel`), and anyone else reads Plan & usage's own lines (who bills, Ask an admin) and no card.
  Only whoever manages billing gets the buy panel too (packs, and Solo where KIFF lists no plans): KIFF credits a Google
  purchase only for them, so anyone else's would be charged by Google and refused by KIFF. Where KIFF lists plans, Solo
  is chosen from the cards, never from the old Start Solo button (`PlanScreenTest`).
- **Plan & usage keeps one job:** the balance, one **Change plan** row (on one of KIFF's plans) or **Choose a plan** row
  (on none, or before the offering is read: `planRowLabel`), the packs, who bills and the credits used. The row shows from
  the usage answer, as on iOS (`plansRow`): KIFF's balance offers a plan (`solo`) or a change of plan (`tiers`), the store
  is read, and the person manages billing. It opens the plans screen, titled **Choose a plan**, and its back returns to
  Plan & usage. A "Choose a plan" from Coach, a taf's chat or Get tafs ready opens the plans screen straight away
  (`UsageSheet`'s `startOnPlans`).
- **With no cards to draw** (`PlansUnread`, as iOS's): KIFF's `words.none` where its offering lists no plan; why the read
  failed, with **Read again** (`PlanAndReady.offeringError`); or a spinner before the first read ends. A refresh that
  failed over plans already read says so above them and keeps them, with Choose waiting for Read again, as on iOS
  (the kept plans may be stale). Never an older plan page.
- **One column of full-width cards**, a single list, as on the iPhone and iPad: each card shows its name and who it's
  for, then Play's price for this person with its period, then its slot, then its lines. There's no bar, no badge, no
  outline, no price per credits and no "Cancel anytime".
  - **The price** is drawn only with a period: KIFF's `words.per_month` where it's sent, else Play's own period for the
    product (`cardPrice`).
  - **The slot** is one per card, never empty (`cardSlot`, `CardSlot`):
    - **Current plan** on the account's plan;
    - KIFF's item `scheduled_line` on a plan KIFF marks `scheduled`: the store already holds the account's move to it at the
      renewal (a downgrade chosen in the period), so there's no Choose, which would ask for the same change again. The line
      is read as drawn (`scheduledLine`: direction characters out, as every KIFF line); a mark with no line, or a line that
      would show nothing, is drawn as any other card (vectors/plan-cards.json's `scheduled`; Android 1.84);
    - **Choose** where a tap would buy (`Offering.buyable`) and Play priced it with its period, else the app's
      not-priced line;
    - on any other card, KIFF's `words.billed_elsewhere` where another store bills the plan and KIFF sent it, else "Not
      available here right now".
  - **The lines:** a card says "Everything in {plan before}, plus:" and lists only what that plan lacks, when the plan
    before has lines and a `line` and only its credits line is missing here (`builds`). Otherwise it lists all of them.
- **Under the cards, once:** each plan a Choose would buy with Play's price, period, renewal and how to cancel
  (`UsageWords.soloTerms`, led by "Free for {trial}, then …" where Play lists a trial), and KIFF's renewal line. Then each
  purchase's note, KIFF's no-rollover line, Restore purchases where there's something to send again, and the Terms of
  Use and Privacy Policy.
- **Every Google Play case of the shared plan cards vector** (`vectors/plan-cards.json`) runs in `PlanCardsVectorTest`:
  each card's slot, its price and period, and its "Everything in" heading.
- Nothing on sale shows `words.none`.
- Choose buys through Play (`AppModel.buyOffered`). An item replaces a plan (`Offering.replaces`) when it names a
  `change`, when Play bills the account's plan (`billed_by: google`), or when a plan is current. It then replaces Play's
  own subscription in KIFF's `google_replacement` mode, using Play's token for the current plan's product on this
  account. With no current plan listed (KIFF leaves out a plan whose sale is switched off), no token, or a mode this app
  doesn't know, nothing is bought ("Google Play couldn't be read."), never a second subscription beside the first
  (`OfferBuyTest`). Every Google Play case of the shared buy vector (`vectors/offering-buy.json`) runs in
  `OfferingBuyVectorTest`: what each card draws and what a tap buys through Play. With the cards shown, Solo is chosen
  there and the buy panel keeps the packs.
- **After a plan bought there** (`design/purchase-confirm-mockup`, frames 2 and 3; `PurchaseConfirmViews.kt`):
  - Play done, held (Pending), or changing at the renewal with KIFF's line for it (`change_note`): Choose a plan closes, and a
    sheet over Plan & usage confirms it (`AppModel.purchaseConfirm`, kept outside `AppState`). A change at the renewal with no
    line from KIFF keeps today's lines.
  - While KIFF's offering doesn't yet mark the bought plan `current`, it shows "Almost there" and Google Play's line. Once KIFF
    has the plan it turns in place into a tick, "You're on {plan}" with KIFF's name for it, KIFF's credits line for it, "They
    start today." and Done. Never a price. The app decides nothing: KIFF's `current` is the only thing it reads.
  - The wait reads KIFF's offering alone, after 2, 3, 5, 8, 13 and 21 seconds: 6 reads in 52 seconds (`AppModel.CONFIRM_WAITS_MS`;
    the buy has just read it). A failed read counts, and says nothing on Choose a plan. Plan & usage is read in full once, when
    the plan turns current or the reads run out, and every full read while the sheet shows can turn it into frame 2.
  - When the reads run out and KIFF still doesn't mark the plan `current`, the sheet keeps "Almost there", drops the spinner, and
    says KIFF has the purchase but hasn't added the plan yet, with the support address (`billing.not_added_play`). **Try again**
    starts the 6 reads over (`AppModel.checkPurchaseAgain`); frame 2 follows if KIFF has the plan by then. It never offers
    Restore purchases: the sheet waits only after KIFF answered the purchase, which acknowledges a subscription, and Restore
    sends only what Play holds unacknowledged.
  - A purchase Play still holds, or a change at the renewal, says so in its own words and isn't read again.
  - Done, or closing Plan & usage, closes the sheet and opens nothing else: not Coach, not Coach's tools. Solo keeps "Solo is
    on" on the buy panel, set when KIFF reads it and its balance says so, not on Done.
  - Signed out or another account while Play's sheet is open: Play's answer opens nothing.
  - Not recorded, not added, cancelled or failed keep today's lines, with Choose a plan open. A pack keeps its note.
  - Tests: `OfferBuyTest` (what the buy leaves, what the wait reads, and Try again) and `PurchaseConfirmScreenshot` (both frames,
    and frame 3 once the reads run out).
- The app sends Play's billing country (`BillingClient.getBillingConfigAsync`, two capitals only) as `?country=`, for
  KIFF's words alone; it never changes what's sold or charged.

**Get tafs ready** (`ReadyChecklist`), at the top of Home, from tafs cloud's `GET /v1/ready` (`contracts/tafs-ready*.json`).
- "N of 5 done" with a bar, then each required step (plan, alerts, app, job, card) with why and one button, and the
  optional ones (Chrome, the computer, the watch) behind Show. A step is ticked only where tafs cloud says `done`;
  `unknown` (a source tafs cloud couldn't read) is to do, an id this app doesn't know is left out, and an id listed twice is drawn and counted once, the first listed (`Ready.shown`), as on the other apps. The answer is read step by step (`Ready.read`): a step that isn't an object with a string id is left out on its own, and an answer with no checklist to read (no `steps`, or `steps` that aren't a list) is a failed read, as the vector's reference walk and the desktops have it, so Home keeps what it showed. `ReadyVectorTest` walks every case of `vectors/ready-read.json`.
- It leaves Home once every required step is done, or when Hide is tapped: hidden on this phone for this account
  (`AppModel.hideReady`), other devices keep theirs.
- The buttons open Plan & usage, the alerts screen, Connect apps, Coach (empty), Needs you, Your Chrome, Devices and
  Settings.

**The alerts screen** (`AlertsIntro`), before Android's own prompt, from the alerts step while Android doesn't show
this app's notifications yet: why alerts matter, three things they bring, no marketing, then **Turn on alerts** (the same
steps as Settings' switch) or **Not now**. With notifications already allowed, the step turns alerts on at once.

KIFF's offering and tafs cloud's steps live in their own state flow (`AppModel.planAndReady`), beside `AppState`, which
is at the JVM's 255 constructor slots. Tests: `OfferingReadyTest`, `PlanCardsTest`, `PlanCardsVectorTest`, `PlanScreenTest`,
`ReadyChecklistTest`, `AlertsIntroTest`.

## Building and testing

```bash
cd android
./gradlew :app:testDebugUnitTest      # the unit tests, against fake KIFF, tafs cloud, planque and Google Play
./gradlew :app:assembleDebug           # a debug build
./gradlew :app:connectedDebugAndroidTest   # the UI tests, on a running emulator or phone
./gradlew :app:assembleRelease && play/check_release_starts.sh app/build/outputs/apk/release/app-release-unsigned.apk
                                           # the minified release build starts and stays up
```

Gradle needs a JDK 17 or later; Android Studio's own (`jbr`) does. The build uses the
Android Gradle plugin 9.5 on Gradle 9.6.0, which the wrapper fetches and checks against its
checksum; Android Studio needs to support that plugin version to open the project. On Windows,
`gradlew.bat`. CI (`.github/workflows/android.yml`) runs the unit tests and the debug
builds on every pull request that touches `android/`, and the UI tests on emulators, in two shards side by side
(`ui-shard`, AndroidJUnitRunner's `numShards`/`shardIndex`), with one `ui` check that passes only when both did. A pull
request that changes only words (`app/strings/` and what the generator writes from it: each `values*/strings.xml`,
`locales_config.xml`, the two `Words.kt`), Play's store text and images, or files Android isn't built from, starts neither
the shards nor `release-build` (the `changes` job, which first runs its own tests, `scripts/test_android_changes.py`; the
UI tests' `app/map/` counts as built): the unit tests still run,
and main's run after the merge runs everything. A failed `changes` runs them all. A shard
that fails keeps its report and each test's logcat as `android-ui-test-results-<shard>`. A pull request's run that went red
only for want of a runner or an emulator is re-run once, its failed jobs only (`android-retry.yml`, the rule in
`scripts/android_retry.py` with its tests): a job that never got a runner, or a shard whose emulator never booted (no
"Emulator booted." and no connected tests started), with the `ui` gate that only reports those shards. A failing test, a
build error or any other red is left as it is, and a push, a dispatch, a second attempt or a run a newer commit replaced
is never re-run. Beside them,
`release-build` makes the unsigned release build and checks it keeps the watch's link, and the `release-start`
job takes the release APK that job built (minified by R8, the one artifact), signs it with the debug key, installs it on
its own emulator and starts it (`play/check_release_starts.sh`), and fails if the app's process dies or the crash log names
it: a debug build doesn't run R8, so only this catches code R8 removed that the app reaches by reflection at start (Android
144 closed at every launch that way). A release goes to Play only after it passed. `release-start` runs whenever `release-build` passed (`!cancelled()` and its result), on a push to main and on a pull request alike: `pc-pick`, before `release-build`, is skipped on every push and while `PC_CI` is off, and a job with no status check in its `if` is skipped when any job before it was. Both emulator jobs boot from a cached AVD
snapshot (`avd-34-google_apis-x86_64-v1`), made once on a miss. The UI
tests run in a debug-only `TestHostActivity` (`createStableComposeRule`), which takes configuration
changes in place: on a just-booted emulator the system settles after the first test starts, and an
ordinary activity recreated then would drop the test's screen ("No compose hierarchies found").

**The PC runner (`pc-ci`).** With the repository variable `PC_CI` set to `on`, the `release-build` job runs on a self-hosted runner, labelled `pc-ci`, only for a pull request from a branch of this repository that a person opened. `test` runs beside it on GitHub's runner, always: with both on one runner taking one job at a time, pull requests queued behind each other (about 100 Android runs a day, about 20 minutes each there). `release-build` is unsigned and reads the same one secret as `test`, and its APK goes up as a run artifact for `release-start`, which stays on GitHub's runners. A
push to main never runs there: main's caches (Gradle's, and the emulator's image), which `release` and `release-start`
restore, are written only on GitHub's runners. A fork's pull request, Dependabot's (a new library nobody has read yet), a
run by hand, every release job and every other workflow stay on GitHub's own runners too. `PC_CI` off, or unset, puts every job back
on GitHub's runners with nothing else changed.

**Only while the PC is free.** A first job, `pc-pick`, counts the `pc-ci` jobs already queued or running
(`scripts/runner_pick.py`, main's copy, with a read-only token). While there are `PC_CI_SLOTS` of them (1 when unset), the
next `release-build` goes to GitHub's `ubuntu-latest` instead of queuing behind the PC. A failed or slow read keeps
the PC.

The runner takes one job at a time and never keeps anything between jobs:
- **Registered on this repository only**, never on the organisation, with updates off (it's updated by hand).
- **A second lock:** its job-started hook fails the job before its first step unless it's this repository's `android.yml`,
  job `test` or `release-build`, on a pull request whose head is in this repository, never a push, and never one Dependabot
  opened or triggered. The reviewed copy is `ci/pc-ci/job-started.sh`, with its cases in `ci/pc-ci/test.sh` (run before
  installing). The PC's root-owned `/opt/pc-ci/job-started.sh` is installed from it by hand, with a Record line.
- **A fresh home per job:** a copy-on-write layer over a read-only Android SDK (platform 37.0, build-tools 37.0.0, the
  emulator and the API 34 `google_apis` x86_64 image). The layer is deleted after the job, with every process the job
  started. The next job doesn't start while one of them is alive or the old home is still mounted.
- **Its own network:** the job reaches the internet and nothing on the machine or its network, through a namespace of
  its own whose private, link-local and loopback ranges are dropped.
- **No privileges:** its own user, no sudo, no cron, `/dev/kvm` only among devices. The runner's files, its settings and
  the hook are read-only to the job. That's why the "Enable KVM" step runs on GitHub's runners only.
- **Why the UI shards stay on GitHub's runners:** the emulator doesn't start there. On the PC, with the same emulator
  (37.3.10), image and flags as the shards, QEMU exits with code 1 as soon as it starts when it runs as the runner's user
  with KVM. It runs as that user without KVM (`-accel off`), and as root with KVM. It fails the same inside or outside the
  job's network namespace, and with 1,024 or 65,536 open files. That user is in the `kvm` group and can read and write
  `/dev/kvm`, so the cause isn't found yet. The emulator wrapper hides QEMU's own error, which is where to look next.
  Until then `ui-shard` runs on `ubuntu-latest` whatever `PC_CI` says. The hook takes `test` and `release-build` only, and
  only `release-build` is sent there now.
- **Its Gradle cache starts cold:** a pull request's jobs there restored no Gradle home ("no match found"), so a job
  builds from nothing (`test` took about 8 minutes there for the unit tests and debug builds, against 0.5–5 on GitHub's
  runners, which is one reason it moved back). Why the
  key doesn't match main's entry is the other open question.
- **What a job there can read:** the `test` job's one secret, `GOOGLE_SERVICES_JSON` (Firebase's client settings,
  the same values every APK carries in its resources), and the runner's own credentials. So the job could keep a rogue
  listener for `pc-ci` jobs. If anything about it looks wrong, delete the runner in the repository's settings and set
  `PC_CI` off: both take effect at once.
- **What that means for its results:** the boundary is who can push a branch to this repository. A pull request from one
  can change what `test` runs and keep the job's name (the hook checks the job, not its steps), and a listener it left
  could take another pull request's jobs and report them green. So a `pc-ci` result is only as trusted as the least
  trusted person with write access, and nothing it writes reaches main: its caches stay in its pull request's scope, and
  the emulator's cache is keyed per runner kind (`avd-34-…-${{ runner.environment }}`).

The application id is `dev.kiff.tafs`; the Kotlin packages are `bot.tafs.app`.

**Alerts** need Firebase's settings, `android/app/google-services.json`, which is never
committed: CI writes it from the repository secret `GOOGLE_SERVICES_JSON`. A build without
it has alerts off and says so in Settings.

**Versions** (`android/app/build.gradle.kts`): `versionCode` goes up by one with every build,
and `versionName` is what the store shows: `1.x` for a release with new features, `1.x.y` for
one with fixes only. Every Android batch pull request says its `versionName`. The app went public
at 1.0 (versionCode 40), and 1.1 (43) is its first feature release since. The Wear OS watch shares the package
and counts in its own band, from 400,000,001 (docs/watch-wear.md, Versions).

**Releases** are signed bundles for Google Play, built by `android.yml`'s release job by hand from main
with `release` on, or on a merge to main that raises `versionCode` (the `version` job compares it with the commit
before), once `test` and `ui` passed, in the `android-release` environment. No reviewer is required: an
internal release goes out on that merge, with CI, the reviews and the internal track as its
guardrails. **A run by hand only tests unless it asks:** `release` is off by default, and the release jobs run only on
`refs/heads/main`, so a run started to test a branch or a pull request never builds a bundle or reaches Play. Promoting a release beyond internal (Play review) is the owner's, in Play. **A promote to production
is a staged rollout by default**: Play's staged rollout for a share of users (10% to start), raised in steps while
Android vitals' crash and ANR rates hold, and halted in Play when they don't (a halt stops new installs; anyone who has
it keeps it until the next version). A rollout to everyone at once is the exception, said with the promote. Play
status shows the share while a rollout is under way or halted.

**One Play edit at a time.** On Play, a newer edit for the app makes an edit still open expire (on 30 Nov a status read cut
159's upload: "This edit has expired"). The phone's release and the watch's share one concurrency group (`play-edits`, never
cancelling a running one). Play status isn't in it, since a group keeps one waiting job and a third would cancel a waiting
release. Instead it steps aside: while an Android run that can upload (a push to main or a run by hand) is queued or running,
it opens no edit and says so, and the next run reads.

**To Play's internal track, with no upload by hand.** Once the repository variable
`PLAY_UPLOAD` is `on`, the release job sends the signed bundle to Play's **internal** track
(`android/play/play_internal.py`): one edit, the bundle, the internal track's release
(`completed`, this bundle alone, with its notes), committed **without sending anything for review**
(`changesNotSentForReview=true`): on 20 Nov a plain commit, with managed publishing off, sent every change pending in the
console for review and restarted production's. Play's managed publishing is on since then, and with it on Play refuses that
parameter (400, "Changes are sent for review automatically. The query parameter changesNotSentForReview must not be set.",
21 Nov). A plain commit then sends every change saved in the console for review with the release (on 29 Nov, 155's
upload sent a saved production change for 154), so on those words the script commits nothing and says why, **unless a
person checked Publishing overview's "Changes not yet submitted for review" holds nothing but this release**
(`PLAY_CONSOLE_CLEAR=yes`). That check is made one of two ways:
  - **Before the release's merge (the usual way, from 179).** A login the `PLAY_CONSOLE_READERS` repository variable
    names comments on the release's pull request, first line exactly `Play Console clear for versionCode N`. The merge's
    own run reads it (`android/play/console_read.py`) and commits when the comment is for the `versionCode` this commit
    releases, wasn't edited, and is under 2 hours old. Anything else, or no reader named, commits nothing and says why.
    The phone's `release` and the watch's `wear-release` both read it (`play/test_release_jobs.py`); the watch's counts a read
    for the phone's `versionCode` or its own, so a pull request that raises both commits both halves on the one read.
    No run by hand follows: the merge's run builds, tests and commits once, about 15 minutes from the merge. Only the one
    pull request whose merge into main the commit is counts: none or two, or an unmerged one, count no read. A read posted
    after the merge, while the run still builds, counts too, being only fresher. A reader is a login, and a login can be
    shared, so the read proves the login that posted it, as `console_clear` does on a run by hand.
  - **By hand,** a run started with `console_clear` ticked, as before: the way out when the merge's run committed
    nothing.

  Then the edit is committed plainly (`commit`). Every test runs before either: the release job needs the unit and UI
  tests of the same run. A release is one pull request: the batch carries its `versionCode`, `versionName` and Play
  notes, so it is reviewed once. The internal release has reached testers without Publish when committed (146 on
25 Nov, 149 on 27 Nov, seen on a tester's phone). Any other refusal commits nothing. While a production review is in
flight, no internal upload runs until the review ends (row 44's 0.4.4-timing waited for 128). **Before merging a pull
request that raises either `versionCode`**, Play Console's Publishing overview must list nothing saved and not yet sent for
review: with managed publishing on, the plain commit sends every saved change for review with the release (on 22 Nov,
132's commit sent a saved country expansion along with it). Managed publishing holds only the publishing, and Publish then
sends every change that is ready, production's too, so whoever presses it checks that list first. It never touches production,
closed or open testing, or a rollout: the track is fixed in the script, and its tests check
it. It signs in with Google's workload identity federation (`google-github-actions/auth`,
`PLAY_WIF_PROVIDER` and `PLAY_SERVICE_ACCOUNT`), a token for the Play Developer API that lasts
the run: no key file, and no secret holds a key. A bundle Play reads as another `versionCode`
than the build's commits nothing.
- **Release notes** live in the repository, one folder per `versionCode`:
  `android/play/release-notes/<versionCode>/<locale>.txt`, for en-US, de-DE, fr-FR, es-ES,
  it-IT, pt-PT, nl-NL, pl-PL, since 130 ko-KR, and since 132 es-419 and pt-BR (`play_internal.py`'s `LOCALES`); from 186, every language the store listing has, the folders under `android/play/listing/` (`NOTES_LOCALES`, with en-AU, en-CA, ja-JP and zh-TW too, and a test that holds the two equal; no British English page, which the store keeps out until a UK representative is named); the watch keeps `LOCALES`. Each note is at most 500 characters. A pull request that raises
  `versionCode` adds that folder; `test` checks it (`play_internal.py --check`) and fails a
  version with none, as the upload refuses one (Android 1.29.5; before, `test` passed without them).
- **Where tafs stands on Play, read only** (`.github/workflows/play-status.yml`, by hand and at 06:17 and 17:17 UTC, beside
  the App Store's `store-status.yml`): `android/play/play_status.py` opens an edit, reads every track and the store
  listing's entries, and deletes the edit unsaved, so nothing is uploaded, changed or sent for review, and managed
  publishing never sees it. It prints one line per release (track, release name, status, a staged rollout's share of
  users, version codes), then `listing: N languages: …` with each listing language's code (`en-US`, `es-419`), then one
  `subscription:` line per subscription's base plan (product and base plan id, state, in how many countries it's offered
  to new subscribers, and whether new countries get it too), to the run's summary, and nothing else: no ids, tokens,
  countries' names, prices or listing text. The subscriptions are read outside the edit (`GET /subscriptions`); a refusal
  there is one line, and the rest still prints.
  Under the tracks it adds a `review:` line for **each production release** (the phone's and `wear:production`), with Play's
  own state of it: a release sent for review, or approved and waiting for us to publish it, reads `completed` in Play's
  tracks API, the same as a live one, so "completed" there never means live on its own. Wear 0.4.0 read `completed` on `wear:production` from 22 to 26 Nov while it was in review,
  and Google rejected it.
  It can make only those seven calls (open, read tracks, read listings, read production's countries, delete, list subscriptions, list a production track's releases), by their exact shape, and the file never names Play's save call: the job checks that
  with a grep before any token exists, and `test_play_status.py` checks it too. Same workload identity as the uploads.
- **What kiff.dev's download pages say of Play, as data** (`.github/workflows/store-state.yml`, hourly, after each Android
  run and by hand): `play_status.py --store` reads each production track's releases with Play's own lifecycle state
  (`GET /tracks/{production,wear:production}/releases`, no edit), so only a `PUBLISHED` release makes the phone or the watch
  "on Google Play" (the newest by version code when several are); in review, approved and not yet published, or not approved never does. Such a newer release stands beside it as `next`,
  its version and one of `in_review`, `approved` (it waits for our Publish), `refused` or `unknown`; a draft says nothing. Production's country count comes
  from one edit, deleted unsaved, and isn't read while an Android run that can upload is under way (the last count is kept).
  `--states` prints each production release's name and lifecycle state alone. The workflow joins this with the App Store's
  (`asc-status.rb --json`) in `scripts/store_state.py` and attaches `stores.json` to the fixed prerelease `store-state`, which
  the site reads every 10 minutes; a store whose read fails keeps what it said and when.
- **Prices on Play, as exact amounts** (`.github/workflows/play-prices.yml`, by hand from main only): Play Console charms
  every price it saves to .99 (US $9.95 became $9.99, France €21.80 became €21.99), and tafs' prices never end in .99, so
  `android/play/play_prices.py` sets prices through Play's Developer API, which takes an exact amount (units and nanos). It
  never calls `convertRegionPrices` (which charms) or `migratePrices` (which moves subscribers): a new price is for new
  subscribers and buyers only, and a subscriber keeps the price they pay. The job checks both names are absent with a grep
  before any token exists, and runs `test_play_prices.py`. Its three modes:
  - **plan** reads every product in `android/play/bands.json` (each band's countries and each product's price per band)
    and writes, as the run's `prices-plan` artifact, the table that moves each band to its new price. A country's new price
    is its price on Play today × (the band's new price ÷ the band's base country's price on Play today); the base country is
    the band's first country Play prices in the band's currency (France for A-EU, the United States for A). It's rounded
    down, to whole units for a currency without cents or a whole price of 100 or more, else to the cent, and a price that
    would end in 98 or 99 ends in 95 instead. A country in no band keeps its own price on Play, with only its ending fixed
    (`fix_ending`: a 98 or 99 ending becomes 95). Those rows are in the table too,
    printed apart as "no band". A product Play doesn't have yet is listed and skipped. For each one-time product
    Play has, it also prints the product's shape (its regions version, its listings' language codes and its field names,
    never a listing's text) and each purchase option's state (`DRAFT`, `ACTIVE`, `INACTIVE`), the number of countries it's
    priced in and its other fields. Nothing is written to Play.
  - **dry-run** reads each product in `android/play/prices.json` (the reviewed table) and prints each cell's price today
    and the table's.
  - **apply** writes the table's cells, then reads each product back. A cell that doesn't read back exactly as the table
    says (a charm included) fails the run, and it stops before the next product. It runs in its own environment,
    `play-prices`, which its reviewer approves only with a written go-ahead for that run; plan and dry-run read in
    `android-release`, as the Play status read does. `play-prices` needs the same Play variables and a workload identity
    binding that admits it.
  The table is checked before any call: a price that isn't a plain amount above zero, ends in 98 or 99, sets a cell twice, or
  names a field it doesn't know is refused. Then every product is read before anything is written, and a cell the product
  doesn't already have (a country it isn't offered in), a currency other than the one Play holds there, or a base plan or
  purchase option it doesn't have refuses the whole run, so nothing is written. Only the table's cells change; every other
  country, base plan and purchase option goes back as Play gave it. A subscription's read names no regions version, so an
  apply writes it under the newest version the run's one-time products carry (`2026/01` on 4 Dec; `PLAY_REGIONS_VERSION`
  overrides it, and a table of subscriptions only needs it set, else nothing is written). A fixed `2022/02` made Play refuse
  the write once its prices followed the newer list (Argentina in ARS). A one-time product is written under its own. Play's two paths for a one-time
  product differ by case: it's read at `oneTimeProducts/{id}` and written at `onetimeproducts/{id}`, and the script makes
  only those calls (a read at the lower-case path answered 404 for packs Play has). Prices on Play are public, so the
  cells are printed. The table in the repository (`prices.json`) is the plan of 4 Dec from main: 547 cells, every banded
  country Play prices for Solo, Solo Plus, Solo Max and the 500 and 1,500 packs, at `bands.json`'s prices. A country in
  no band isn't in it, so it keeps its price on Play. Its check (`test_play_prices.py`) loads it as an apply does, so
  no price ends in 98 or 99 (`bad_ending`), and holds each band's base country at the band price.
- **New packs on Play** (`android/play/play_packs.py`, the same workflow's `packs-plan` and `packs-create` modes, from main
  only): it creates the credit packs Play doesn't have yet, listed in `android/play/new_packs.json`, each made like the
  pack named in its `like` (today the 1,500).
  - **What a new pack copies:** that pack's purchase option id, buy option, tax and compliance settings, and the countries
    it's sold in, with their availability.
  - **What it has of its own:** its listing (`new_packs.json`, title ≤55 and description ≤200 characters) and its prices.
    A country's price is the template's price there today × (the new pack's price in `bands.json` ÷ the template's price
    in the band's base country today). The base country gets the band price exactly. A country in no band takes the
    template's own local price there × (the new pack's band A price ÷ the template's band A price, both in `bands.json`:
    the ladder's own step), rounded down, with its ending fixed (`fix_ending`). It's marked `no_band` and printed apart.
    **No price ends in 98 or 99** (`bad_ending`: the last two digits, cents or whole, any size): such an ending becomes 95
    (29.99 → 29.95, 3,699 → 3,695, 99.00 → 95), and both tables' checks refuse one.
  - **packs-plan** reads the template and checks each new pack isn't on Play. It writes the table that would create them
    as the run's `packs-plan` artifact and prints its digest. Nothing is written to Play. The table is reviewed as
    `android/play/new_packs_table.json` in its own pull request. The table in the repository is the packs-plan of 4 Dec from
    main (digest `5582c5cc76091784`): the 1,000, 3,000 and 12,000, each in 174 countries. `test_play_packs.py` checks it as
    `--create` does and holds its listings to `new_packs.json`.
  - **packs-create** takes that digest and runs in `play-prices`.
    1. It checks the table: prices are plain amounts above zero and none ends in 98 or 99.
    2. It refuses the whole run if any pack is already on Play. It creates only and never changes an existing product.
    3. It creates each pack, inactive (`PATCH …/onetimeproducts/{id}?allowMissing=true`), and reads it back. Any cell that
       isn't exactly the table's price, currency or availability stops the run, with nothing on sale.
    4. Only once every pack reads back right does it activate them (`purchaseOptions:batchUpdateStates`) and read each
       state back as `ACTIVE`.
  - Its only calls are those three, by their exact shape. KIFF lists a new pack on Google only once its sold switch is on,
    after Play's read-back shows it active.
- **The Wear OS watch** has its own release job (`wear-release`), track (`wear:internal`) and variable (`WEAR_UPLOAD`),
  signed with the same upload key (docs/watch-wear.md, Versions). A run by hand builds the phone's bundle unless its
  `form` is `wear`.

**A release proves it's signed** before anything reaches Play: CI reads `jarsigner -verify`'s own "jar verified." (it
exits 0 on an unsigned bundle too) and prints the signer certificate's SHA-256 in the run log, for the phone's bundle and the
watch's. The temporary keystore is removed however the step ends. Neither bundle is kept as a run artifact: the repository
is public, so Play holds the only copy.
The upload key is never in the repository or a session: `android/make-upload-key.sh` made
it once into the secrets store, and `android/release.sh` builds with it. CI's release jobs read it from the GitHub secret
`ANDROID_UPLOAD_KEY` (the same JSON: `keystore` in base64, `store_password`, `key_password`, `alias`), which only the
`android-release` environment's jobs see. Until that secret is set, they read Secrets Manager's copy through the release
role, as before. Each run's log says which ("The upload key: from GitHub"). The app has no native
code of its own. Its only native libraries are two small ones that AndroidX ships already
stripped (`libandroidx.graphics.path.so` for Compose, `libdatastore_shared_counter.so` for
DataStore), with no symbol table or debug sections, so there are no native symbols to put in the
bundle. `ndk.debugSymbolLevel` stays set, so any native code added later sends its symbols. Play's
"no debug symbols" notice is about those two libraries, and it can't be cleared from this build.

**Plan & usage** (`UsageViews`) opens on tafs cloud's balance (`GET /v1/usage/balance`,
[accounts.md](accounts.md)), every line in its words: the balance and its second line, a bar at
`meter_pct`, the warning, and **Raise the limit** where `raise` is set (`BalancePanel`). Then buying,
who bills the plan, asking an admin, and the Credits panel, which is left out where the balance's
`credits_panel` is false (no plan and no run lately; a tafs cloud without the flag shows it). Settings' Plan card shows `plan_line` in
`plan_tone`'s colour, and Home shows `home_line` when it's set (`planColor`); both are read with each
refresh (`AppModel.refreshPlan`). A 404 from a tafs cloud from before the balance shows none, and a
failed read shows tafs cloud's `words` above what was read before.
- **Raise the limit** (`AppModel.raiseLimit`) asks once, then the device key signs KIFF's
  `PUT /v1/me/usage/limit` with `{"raise": true, "from_cents"}` (`KiffClient.raiseLimit`, a
  setup-signed path). The button stays busy until the balance is read again; a read that fails
  says "Your tafs can go on. This period's credits couldn't be read since." with **Read it again**,
  which signs nothing, and no raise until it's read. A `limit_changed` refusal reads the balance
  again and offers the raise from the new limit, and says so; `limit_ceiling` shows KIFF's words, or
  that KIFF raises it further. An admin's open request for a raise has Raise the limit on it too.
- **A chat or Run now refused for credits** (409 `credits_used_up`, `limit_reached` or `no_plan`)
  shows tafs cloud's words as they are (`AppModel.creditsRefusal`). A chat's words go back in the box,
  with no Not sent row and no Retry, as with `held_full`: sending again changes nothing until the tafs
  go on, and the words say how.
- **Asking an admin** (`TaskRequests`): on Company for a raise (`kind: "raise"`), on Solo for a pack.
  Someone who manages billing (`billing.manage`) sees the open requests: a raise is answered by Raise
  the limit, a pack by buying it, and either can be declined, signed. The request's lines are the
  ones the doc gives both apps (`UsageWords.asked`, `lastAnswer`).
- **A taf's Usage row,** on its Card tab, opens its own credits this period: its runs, each opening
  its request (`CreditsRunsSheet`).
- **The sample** shows a balance and credits (`SampleCredits`), the same as iPhone's.

**Buying through Google Play** is on (`res/values/flags.xml`'s `play_billing`). Plan & usage offers
Solo and packs of credits, which never expire, at Play's prices, where the balance's `buy` offers
them to this person, and only once KIFF's usage names their Play products and the account's token.
KIFF records each purchase before Play is told it's done, and Restore purchases sends again what
wasn't. The panel's title is **Choose a plan** while Solo is offered (`buy.solo`), and **Add
credits** once it runs. Under "Solo", one line says what it gives, as iOS's Solo row does
(`billing.tafs_kiff_one_person_every`: "For one person: 500 credits a month, Coach included."). Under Solo's terms, the balance's `buy.coach` says what Coach's help
includes, tafs cloud's sentence as kiff.dev says it; none sent, no line. Above the packs, while
packs are offered and Play lists at least one, a line says what they're for, as iOS's Add credits
does (`packsExplainer`, `billing.pack_adds_credits_once_never`): "Packs are for when a month's
credits run out. A pack adds credits once, and they never expire. Each month's credits are used
first, then the packs'.", after a line on what credits buy (`billing.credits_buy`). **Each pack's
whole row is its button** (`packRowTag`), not only its price. **After Solo goes through**, once
KIFF records it and Plan & usage reads again, the panel says "Solo is on: 500 credits every month
for your tafs' runs, Coach included." (`billing.solo_on`, `PurchaseNote.SOLO_ON`), only when the
balance read again offers packs and no longer Solo, which KIFF does only on Solo. Pending, not
recorded or cancelled keep their own words (`PurchasesTest`, `PlanBuyPanelTest`).
- **Restore purchases** shows only while Play knows a purchase not finished yet, or couldn't say, or
  after one KIFF didn't record (`AppState.restoreShown`, read with Play's offers). Launch and sign-in
  already send what's unfinished, so an account that bought nothing has no Restore. A restore that
  finds nothing says "Nothing to restore.", never "Purchases restored." (`PurchaseOutcome.NothingToRestore`).
  A Play read that fails (either kind, subscriptions or packs) is said as Play couldn't be read, never as nothing to
  restore (`PlayBillingStore.held`). Each purchase's kind comes from the query that found it, so a cold Restore never
  treats a subscription as a pack.
- **A purchase made for another tafs account** on this Google account (KIFF answers `403 not_this_account`) says so
  ("This purchase belongs to another tafs account…") and is **never finished here**: a pack isn't consumed on a phone
  signed in to another account. A pack is acknowledged only (`StorePurchase.keep`), so Play doesn't refund it after three days
  unacknowledged, and stays owned, where that account's Restore and KIFF can still find it (a failed acknowledgement is
  tried again on the next Restore). A subscription is never acknowledged here (`PlayBillingStore.acknowledgesWhenKept`):
  KIFF acknowledges one when it grants it, and one it can't grant is left for Play to refund rather than renew,
  so a lost Play notice can't leave it paid and uncredited (`PurchasesTest.anotherAccountsPurchaseIsNeverFinishedHere`).
  While it's held, this Google account can't buy that same pack again (Play says it's already owned).
- **The First month pack** (`bot.tafs.credits.firstmonth`, KIFF's pack with `"once": true`) shows
  first among the packs, where the balance's `buy.first_month` is set and `ready`, its price its
  button (`UsageStore.firstMonthPack`, `repeatPacks`). Not ready, it isn't shown: never alone or
  greyed. tafs cloud offers it only once Solo runs, and KIFF leaves it out once the account has
  bought it (`PlayOffersTest`).
- **Play's offers are read again** each time Usage shows, after every purchase and restore, and
  just before Play's sheet opens (`Purchases.load`, `PlayBillingStore.purchase`), never kept
  from an earlier read. Solo has no free trial; the trial's words show only if Play ever lists a
  free-trial offer for the Google account, and the words follow Play: "Free for {trial}, then
  {price} a month", or "{price} a month". When Play can't be reached for that read (no network, its service down), the
  purchase says "Couldn't reach Google Play. Try again.", never that Play doesn't sell it
  (`PlayBillingStore.unreachable`).
- **When Play lists none of what's offered,** the panel says why above Restore purchases, rather
  than standing empty (`Purchases.buyNote`): "Couldn't reach Google Play. Try again." when Play
  couldn't be read, else "Google Play can't sell on this phone, so nothing can be bought here."
  That's Play billing off for this app on this phone (`BILLING_UNAVAILABLE`, such as a build Play
  didn't install), or nothing listed for this Google account. Nothing is said before Play is asked,
  or once it lists one of them.
- **How a purchase or restore went** shows under what was tapped (Start Solo, the pack, Restore
  purchases), read out by TalkBack (`PurchaseNote`). A purchase KIFF hasn't recorded yet offers
  Restore purchases right there (`PurchaseOutcome.offersRestore`).
- **A purchase Play doesn't confirm is said, never read as a cancel.** Play can answer OK with no purchase of the product
  in its answer, or one in a state it doesn't name (`PlayBillingStore.answeredOk`, `PlayStore.Bought.unconfirmed`). Then
  what Play holds unfinished of that product goes to KIFF, as a purchase Play says is owned already does. With none held,
  or Play not saying, the line is "Google Play didn't confirm this purchase. If you were charged, tap Restore purchases."
  (`billing.play_didnt_confirm`, `PurchaseOutcome.NotConfirmed`), with Restore purchases beside it. Only Play's cancel
  stays quiet (`PurchasesTest`, `PlayAnswerTest`).
- **A test purchase** (KIFF's `403 test_purchase`, which comes only from Play's own record of a licence tester's purchase)
  is finished with nothing added, and its line names what was bought: "This was a test purchase, so your plan didn't
  change. You weren't charged." for a plan (`billing.test_purchase_plan`, `StorePurchase.subscription`), and "This was a
  test purchase, so no credits were added. You weren't charged." for a pack (`billing.test_purchase_credits`). No other
  refusal or failure says "You weren't charged."

**Home's first line** is tafs cloud's `headline` ("2 tafs working.", or "1 taf ready." for a new taf with no
schedule, [api.md](api.md)); the app counts nothing for it (Android 1.27.6). A tafs cloud from before `headline`
leaves the app's own count of the tafs at work.

**Home, the design book's page 2** ("Make the light theme easier to scan", `HomeView.kt`):
- **Needs you, one entrance** (`NeedsYouQueue`, as the iPhone's): while a held call waits, Home's amber block leads with the
  count (`needsYouWords`) and a caret that points the way reading goes (`Caret(forward())`), then up to two waiting jobs in
  Needs you's order (`homeQueue`), each its taf and the action it asks, whole, never cut short. The whole block opens Needs
  you; the reason and the deadline are on the call's card, one tap away. While it shows, the headline drops the count, so
  it's said once; with no held call the count is back in the headline.
- **Each taf's row** has one text edge: an 18 dp inset, a 38 dp face (`TAF_ROW_FACE`) and a 12 dp gap. Its state sits at the
  row's end while the name and line fit beside it, else under them (`BesideOrUnder`, `stateBeside`), so a longer
  translation stacks instead of either being cut. The usage line keeps its meter and figures: Home gets no usage sentence
  from tafs cloud, and the book's own rule is to keep them then.

**Needs you's count** (Home's line and the tab's badge) is tafs cloud's (`needs_you`: its count and
words, covering held calls, "Did this happen?" calls, currency requests and tafs with a knock). When
tafs cloud leaves it out (it couldn't read all of it), the app counts what it has (`needsYouCount`). It shows as soon as
Home answers, before KIFF's held calls and activity come back (`refreshNow`), so a row answered or set aside and
the count it was in drop together. The app never subtracts from tafs cloud's count itself. **A taf's fill and click that KIFF refused because it's closed on its Card** (Home's `refusals`, contract `contracts/home-refusals.json`) is a card of its own, as design/refusal-actions-mockup's frame 4 draws it (`RefusalPanel`): Needs you above it, then tafs cloud's `words.title`, `words.body` and `words.add`, every word tafs cloud's. Its one button opens Coach on that taf with `ask.message` written in its box (`askCoachAbout`), for the owner to send: Coach drafts the Card's change and the owner signs it there; the card changes nothing itself. One with another kind or action, or without the words or ask its button needs, is left out, and so is a repeat of an id (`EachRefusal`). The list is kept apart from `AppState` (`AppModel.refusals`), set with each Home read and emptied when the account changes, so another session's cards are never shown. There's no Not now yet: tafs cloud sends no word or route for one, and a card hidden only on the phone would leave tafs cloud's count saying something waits. A refusal, or a cloud sign-in, alone still keeps Needs you from saying nothing waits (`RefusalCardsTest`, `RefusalCardScreenshot`; [screenshot](screenshots/android/refusal-card.png)). **A taf with a knock** at one of its doors is listed too, as on iOS: its name and how many knocks wait (`needs_you.knocks`), from Home's `doors[].knocks`, and the row opens the taf on Activity, where the knock is answered (`KnockedRow`).
Android shows each alert on the lock screen as it comes, with no count of its own there. Locked, the phone, and any watch it bridges alerts to, show only **A taf needs you** (`alert.needs_you`): every alert is private, with that as its public version (`Alert.Show.locked`), so an amount, a merchant or a person's name waits for the unlock, as iOS's hidden previews do (`LockedAlertTest`). **A held call's time left** (B10, design/hold-you-cant-miss-mockup): a held call's alert (one that opens Needs you, not a brief or urgent card) carries KIFF's answer-by time as tafs cloud sends it (`expires_at`), and its notification counts down to it with Android's own chronometer (`setUsesChronometer` with `setChronometerCountDown`, `setWhen` at that time), the same on the locked version, which still says only **A taf needs you** (`Alert.Show.countsDownTo`, `HoldCountdownTest`). The phone sets no time of its own: an alert with no `expires_at` has no countdown. At that time the notification goes, as before (`setTimeoutAfter`); saying that the call ran out waits for tafs cloud's own alert. An app's
sheet with no saved workflow says so once, under a Workflow line of its own (`workflow_words`).

**A held purchase** (a hold with `purchase`) draws KIFF's words for its case instead, and is answered with Approve once, from its own card only, or Refuse; every answer signs the case's line. See [purchases.md](purchases.md).

**A held money call's amount is KIFF's own** (`moves` on the held call, `HeldMoves`): with `read: true`, the large figure is
KIFF's `text` ("€20.00"), and a screen reader says it as "Amount: €20.00" (`needs_you.moves`). With `read: false` (KIFF couldn't
read an amount in a currency), "KIFF couldn't read the amount." stands in its place (`needs_you.moves_unread`), never a figure
worked out on the phone, with KIFF's reason as before.
With no `moves`, absent or JSON `null` (a call that isn't money, or an older KIFF), the card is as below. A `moves` that's there
reads only in KIFF's shape (`read`, then `minor`, `currency` as three capitals, `scale` and `text`); in any other shape it reads
as KIFF couldn't read it, so the card says so and never draws the figure worked out from the parameters. Its text loses
direction characters, as every line the person signs from.
The same `moves` on a held money call's decision in Your brief (tafs cloud copies KIFF's, `Brief.Decision.moves`) is drawn
under the question, above its answers, as "Amount: €20.00" (`DecisionMoves`), or KIFF's unread line; no other decision has one.

**A held call's card** (`HeldCallCard`) has KIFF's face: the amount in its declared unit, the
action as KIFF titles it, and the Card rule it crossed in KIFF's words (`reason_text`). The action leads (the design
book's page 3, as the iPhone's and the computers' cards):
- With no amount (KIFF's, its "couldn't read the amount" line, or the proposed one: `leadsWithMoney`), the summary is
  drawn at an action's size, 22 bold, so an identifier never reads as supporting text.
- KIFF's ask is no badge up in the face. It sits in its own amber band (14 medium, full width) after Details, right above
  "nothing is sent" and the answers (`heldAsk`, tag `held-ask`), and is read there in the card's order. A purchase keeps
  its ask in the band too, in its own words (`purchase.words.reason`), since `PurchaseFace` doesn't draw it. Beside a held
  mail the ask is one line, the mail itself being drawn under the face. Coach's install has none.
- Its answers (the design book's page 4, "Read the amount and payee together"):
  - Approve once names the method this phone will really ask: your fingerprint only when the fingerprint service says one
    is set up (`Biometry.of`, `USE_FINGERPRINT`); face unlock only when it answered "none" and the phone has a face sensor;
    otherwise, when it gives no answer or the strong method is neither, no method (`approveOnceWords`, from
    `Biometry.approvingMethod`). Every other sentence that names the method ("Resume with …") then says "your face or
    fingerprint" (`approval.biometry.face_or_fingerprint`), true when the service gives no answer. A phone whose strong method is known to be neither, such as an iris, also reads it, until a neutral line names that case. It's never named from the sensor alone, never the screen lock,
    which never approves, and never an assumed fingerprint: with no method known, the button says plain "Approve once".
    Install and Extra room do the same (`installWords`, `extraRoomWords`). `ApprovalGate` is unchanged; with no strong
    biometric enrolled it draws what to do in the button's place.
  - While an answer is on its way, the primary button says "Sending…" (`common.sending`) and every choice waits. What came
    of it is tafs cloud's; the card never shows a success of its own.
  - The other choices (next steps, Change, Refuse) sit side by side, and stack one per line, each the card's width, from
    1.3× text (`choicesStack`), so none is cut short and Refuse stays in the card.

One KIFF writes on several lines (a per-send ask: what it sends, to whom, the subject, the message) is drawn
whole in the band, each line as KIFF wrote it (`HeldCall.reasonLines`, `KiffMapping.visibleLines`: only the line
feed is kept, a CR LF or a lone CR is one, every other control and direction mark goes as anywhere else, and KIFF's
spaces stay as sent). The line and paragraph separators (U+2028, U+2029) are a break on the card and a space on one line
(`KiffMapping.visible` makes them a space everywhere a line from KIFF is drawn). A reason that shows nothing once drawn
(only spaces, controls, direction marks and the characters that draw nothing, the iPhone's set: U+00AD, U+180E,
U+200B–U+200D, U+2060–U+2064, U+FEFF, U+206A–U+206F and the tags U+E0000–U+E007F; `KiffMapping.shows`)
is none: the outcome's words, and Refuse only. One of those characters inside real words is drawn as sent. Home's row, the watch and the Record
keep the reason on one line. With no words of KIFF's (none, blank, or only direction marks and control characters once
drawn), the reason is KIFF's outcome in the shared words, and the call is Refuse only. The table every app reads,
`vectors/held-shown.json`, holds each case: KIFF's words, none, invisible ones, line breaks kept (CR LF and a lone CR too), spaces as sent, separators as breaks on the card, words that show nothing as none, and which breach decides
the words (`HeldShownVectorTest`). Under it,
when KIFF kept the taf's words with the call, **The taf says** (`needs_you.taf_says`) shows them
under their own heading:
- `taf_about`, what the call is on, as a business reference ("Order 1042");
- `taf_reason`, the customer's reason ("Arrived broken, photo attached").

These come from text a customer wrote, so they're drawn as plain text, one paragraph each, with
control characters and line breaks made spaces, and format characters (bidi overrides, zero-width
marks) dropped so nothing can reorder or hide words (`KiffMapping.tafSays`). They're capped at what
KIFF keeps, 120 and 280 code points, so an emoji is never cut in half. A link or markup shows only as words. They never stand in for KIFF's amount,
rule or action. The gateway's own arguments (`kiff_operation_id`, `kiff_about`, `kiff_reason`)
aren't repeated under Details, where the call's ids stay. A KIFF that keeps neither shows the card
as before. Details writes every other argument out in full, never "…", but the one the amount line draws with its
unit (named as that parameter, else the first that differs from it in case alone, and only while it carries exactly that figure as a whole number; one that carries another, the figure the vendor gets, is written by either name: an `Amount` beside an `amount` is written); one KIFF also lists in `parameters` is written too, so a percent or a month count never shows nowhere: a plain one on its line, a list's items (1, 2, …)
and an object's fields below its name, two spaces deeper each level; items in the order sent, fields sorted by key at
every level. A nested empty string shows as `""`, a number exactly as sent (an integer past 2^53 too), and a line break in
a value becomes a space, so a value can't draw a step of its own. A held browser call's `steps`
(each fill, its field and value, each click) are what the owner reads before approving (`KiffMapping.details`). Every app
writes the same lines, from the cases in `contracts/held-arguments.json`.

**A Card asked to take another currency** (KIFF's `card_unit` exception, as tafs cloud draws it in
`card_unit_exceptions`): one panel (`CardUnitExceptionPanel`) with tafs cloud's title, words and
history, in Needs you (and its count) and at the top of the taf's Setup; Activity, the record, doesn't draw it. It is
never a held call and never offers Approve once.
Its Coach button opens a new conversation on the taf with tafs cloud's proposal written in, not
sent (`discussCardUnit`); Dismiss reads KIFF's exception again and, only while it's still that
taf's open request, signs KIFF's ordinary refusal against its current version (`dismissCardUnit`). A
dismissed one leaves at once, from Home, Setup and Activity's cached pages, and a page or Setup read
already on its way doesn't bring it back, whether it lands as a page, a 304, a failure or a cancel
(`dismissedCardUnits`). Activity draws the newest page's requests, and its notice when KIFF's
couldn't be read (`card_unit_exceptions_notice`).

**Alerts after signing out.** Signing out turns this phone's alerts off and remembers whether
they were on for that account (`ALERTS_WERE_ON`). Signing in to the same account again registers
this phone again, with no new confirmation, while the account's alerts still reach tafs cloud;
otherwise the app says once that they're off, with **Turn on**. Another account doesn't get them.
Signing out also takes every tafs notification still in the shade away (`PushPlatform.clearShown`), since a held call's
alert names its taf and what it asks.

**Halt and Resume say what happened on the Halt screen** (`haltError`): a halt or resume that
didn't go through says why there, and the screen never calls a connection by its service's name.
Its button says what's under way, "Halting…" or "Resuming…", even once the screen has turned to
the other button.
While it halts, the screen reads the halt again after half a second, a second, then every 2
seconds, for about two minutes (`HALT_POLLS_MS`), and the home list is read beside it rather than
before it, so Halted shows as soon as tafs cloud says so.
Home's row for halting every taf shows with tafs to halt, or whenever the account isn't running
(`showsAccountHalt`). With no taf, the home list carries no account halt, so each refresh reads
`GET /v1/halt` on its own: an account halted with no taf left can still be resumed from Home.
**A message refused for a halt** (`code: "halted"`, with tafs cloud's `halted`: `account` or
`taf`) keeps that on its Not sent row (`Unsent.halted`), and the halt is read at once. While it
holds, the row offers **Resume** behind the fingerprint, the halt row's own resume, in place of a
Retry that can't work. A resume that didn't go says why under it. Resumed, Retry is back
(`AppState.unsentWaitsOnHalt`).
**Resume all reads each halted taf again** (`resumeHalt(null)`): once KIFF and tafs cloud have both taken the
account's resume, every taf still drawn as not running is read again from tafs cloud (`refreshHalt`), so a taf halted only
because the account was isn't still drawn halted after a resume every service took.

**Run now that finds nothing new is no failure** (`runNowQuiet`): a taf that checks first answers
`session: null` with `outcome: "quiet"` and tafs cloud's `words`, shown as they are under Run now until
the next one. The app writes no line of its own, and an older tafs cloud's bare `null` shows nothing.

**Tafs tapped again goes back to the list** (`tappedAgainGoesToStart`): from a taf's screen, the
trial, the calendar or Coach, the bar's Tafs closes it, as a phone's tab bar does. Another tab is
a place of its own.
Resume's confirmation is bounded: unanswered after 10 seconds, the fingerprint check is
cancelled, the prompt with it, so a late answer sends nothing, and the screen says "The fingerprint
check timed out. Try again." (`RESUME_CONFIRM_MS`). Android can't tell whether its prompt is on
screen, so the wait itself is what's bounded, and only for Resume. The page about the yes
("Your fingerprint is your yes"), shown before a fingerprint until its person has read it, is
asked before those 10 seconds start (`ApprovalSigning.beforePrompt`), so reading it never runs
them out; leaving it resumes nothing and says "Cancelled. Nothing changed."

**One account per phone, and signing out asks first.** Account ends with **Sign out**: another
account is signing out, then signing in with it. Sign out, and Sign in again on the line shown
when the phone can't approve, each open a confirmation (`ConfirmSignOut`), so one stray tap
never ends the session. Because they ask first, Sign out and Delete account… take the first tap even while
Account's list still settles after a fling (`tappingWhileSettling`); Compose otherwise spends that tap stopping
the scroll, so a fling down to Sign out needed a second tap. Every other row keeps that platform rule, and clearing
the sample, which acts at once, does too. Account › About › Version names the build, e.g. "1.0 (26)"
(`versionWords`).

**Signing out takes this phone's alerts back first** (`AppModel.signOutAtKiff`, the shared flow
`contracts/flows/sign-out.json`, as iPhone and iPad). tafs cloud is told while the session still holds, tried again after
1 s and 2 s. If the alerts still can't be taken back, KIFF isn't asked: a question says this phone may still get the
account's alerts and why, with Try again, Sign out anyway and Cancel (`AlertsStillOnAfterSignOut`, from Sign out and from
Sign in again alike). Sign out anyway asks KIFF whatever the alerts; Cancel leaves the phone signed in. When KIFF doesn't
end the session, the alerts are registered again at once and the phone keeps trying, each try taking them back first.
`SignOutFlowTest` runs every case of the flow.

The status and navigation bars follow the app's own Light/Dark/System choice from the first
frame (`enableEdgeToEdge` with the saved choice in `MainActivity`), and `TafsTheme` keeps their
icons dark on the light ground and light on the dark one when the choice changes.

## The packages of `bot.tafs.app`

| Package | What's in it |
|---|---|
| (root) | `MainActivity` (the bar: Account, Tafs, Needs you, Record, Coach; on a tablet, `TabletSidebar` with what it chose beside it), `TafsApplication` (the clients, the keys, alerts, Google Play, and the app's one `AppModel`, which the screen and the watch's relay share) |
| `app/` | `AppModel` (the one view model: state, and everything the screens ask of the backends), `SampleStore` |
| `kiff/` | The clients: `KiffClient` (KIFF's API), `TafsCloud`, `Planque`, `Transport`; `KiffMapping` (KIFF's records into the app's), `Stream` (a chat's streamed events), `ReceiptCheck` (receipts checked on the phone), `Jcs`, `SigningTime`, `SecretStore`, the wire types (`Wire`, `Usage`, `Coach`, `Doors`, `Versions`) |
| `model/` | The app's own types and words: `Models` (`Taf`, `Card`, `HeldCall`, `RecordEntry`…), `Chat`, `Attachments`, `CardCheck` (the sample only), and one `…Words` object per feature, for words the backends don't send yet |
| `signing/` | `KeystoreKeys` (the signing key and the approval key, in the Keystore), `DeviceSigner`, `BiometricAuthenticator` |
| `push/` | Alerts through Firebase Cloud Messaging: `TafsMessagingService`, `AndroidPush`, `Alerts` |
| `watch/` | The Wear OS watch's requests: `WearRelayService` and `WatchRelay` (docs/watch-wear.md); and tafs cloud's pushes for it, `watch_ask`, `watch_inbox` and `taf_chat` (for a taf chat the watch opened, `WatchChats`), which `TafsMessagingService` hands to an expedited WorkManager job (`WatchResultsWork`) that reads the ask or the Inbox's marks and keeps it for the watch as a Data Layer item (`WatchResults`; docs/watch-wear.md, Delivery). They read the app's one model, which `TafsApplication` owns: it lasts while the process does, so backing out of the app and opening it again comes back to what the screen held, where it used to start afresh. Every reply and kept item carries the sign-in's random account mark (`AppModel.watchMark`, made at sign-in, dropped at sign-out); at sign-out `WatchSignedOut` takes back what was kept for the watch and puts `kept/signed-out`, so the watch forgets the account even out of reach (docs/watch-wear.md, "One account's data never shows under another's") |
| `billing/` | `Purchases` and `PlayBillingStore`: Google Play, behind the flag |
| `files/` | `PhotoPrep`: a photo redrawn as a JPEG, with no metadata |
| `voice/` | `Dictation` and `DeviceSpeech`: dictation, recognised on the phone |
| `views/` | One file per screen or feature: `HomeView`, `TafDetailView`, `TafChatView`, `CoachViews`, `CoachChats`, `NeedsYouView`, `RecordView`, `ReceiptSheet`, `UsageViews`, `TaskRequestViews`, `SettingsView`, `PeopleViews`, `ShareViews`, `DevicesView`, `DoorViews`, `SetupViews`, `EventApproval`, `VersionViews`, `HaltViews`, `AttachViews`, `MicButton`… |
| `design/` | `Theme` (colours, the amber accent, type), `Components`, `MarkdownText` |

## The Record

The Record tab lists every call the person's tafs made, by day (`RecordView`). Signed in, it also
searches across their tafs, opens one case, and exports receipts
([api.md](api.md): `GET /v1/record`, `/v1/record/cases/{about}`, `/v1/record/receipts`;
`RecordSearchViews.kt`, `AppModel.searchRecord`):

- **Search:** the box's placeholder is tafs cloud's `hint` ("Search by order, invoice, amount or
  action"), read once when the tab opens; the app's own line stands in until it comes. It searches as
  the person types, 400 ms after the last key (`RECORD_SEARCH_PAUSE_MS`), and at once on the
  keyboard's Search; only the answer for what's in the box is shown. The results take the list's place: tafs cloud's `groups`, each call drawn as
  its taf's Activity draws it (`SourceActivityRow`, with its receipt and its own next step) under
  its taf's name, and **More** for `next_cursor`. A cursor tafs cloud refuses (409, a call made
  since) searches again. Nothing found shows `none_words`. Clearing the box shows the Record as
  before. Never by a customer's name: KIFF keeps none.
- **One case:** a call with an `about` ("Order 1042 ›") opens a sheet with every call about the
  same thing, oldest first. The step that didn't go through is named first, in tafs cloud's words
  (`failed.words`), and its own next step on its row is the only retry, through the taf under its
  Card. The Record never sends anything again itself.
- **Export receipts,** for someone who oversees or manages every taf (`AppState.seesEveryTaf`;
  tafs cloud's 403 still decides): Last 7, 30 or 90 days, inside tafs cloud's 92, counted in the
  account's zone as tafs cloud counts them, not the phone's. Two files go to
  the share sheet (`shareReceipts`): tafs cloud's answer byte for byte as JSON, so KIFF's receipts
  are exactly as issued, never re-encoded, and its CSV. They live only in the app's cache and are
  replaced at each export. `missing` shows as a line ("2 calls have no receipt yet.").
- **What the app answered:** a call the app refused, or one that couldn't be sent, says so in the
  app's own line, which names the app ("Gmail refused it, and it still counts toward today's
  limits"). When KIFF says no Card total kept it (`tool_outcome.counted: false`: the vendor refused, nothing was done, and the
  Card counts what's done), the line says it doesn't count ("Gmail refused it. Nothing was done, and it doesn't count toward
  today's limits", `record.tool_refused_not_counted`, as iOS). A call with money or an amount keeps its own line, and an older KIFF
  that doesn't send the field keeps today's. KIFF's `tool_outcome.message` carries the app's answer through, so it's quoted after
  that line only when it's a short, plain, one-line reason (`KiffMapping.quotable`: 160 characters
  at most, no JSON, no address). An app's raw answer can hold the connected account's address, a
  file's name or a request id, and the Record, and the "Last failed" line Connect apps and a taf's
  page build from it, are seen by everyone who can see the taf. KIFF sending a typed reason instead
  is [needs-from-kiff.md §10](needs-from-kiff.md).

## Words and languages

**Long languages read whole on a main button.** `PrimaryButton`'s words take up to two lines before anything is cut
(`PRIMARY_BUTTON_LINES`), so French's "Approuver une fois avec votre empreinte digitale" reads whole on a 360 dp phone
rather than "…digit…"; a short action stays one line, at the same height (`PrimaryButtonTest`).

**Account › Language** shows the lines' language named in itself ("Français", `AppLanguage.name`), as the resources
resolved it, and **Change language**, which opens the app's own list: "This phone's language" first, then the 8, each
named in itself, in the order of the languages table. The current choice is marked; a tap applies it at once and closes the
list (`AppLocale`). On Android 13+ the choice is the phone's per-app language for tafs (`LocaleManager`, the same one
Settings › Apps › tafs › Language changes, which offers the 8 because the manifest declares the generated `locales_config`):
Android keeps it and recreates the screen in it, and "This phone's language" clears it. Some phones keep the per-app
language without recreating the screen or making the app's contexts in it (an OPPO on Android 15 drew English after an
Arabic pick), so the app covers both: a moment after the pick, a screen still in the old language is recreated by the app
(where Android already did, that screen is gone and nothing happens twice), and every context is made in the per-app
language as it starts when Android hasn't (`AppLocale.wrap`, `stale`). tafs cloud's lines on screen (Home's headline, Needs
you) are read again in the new language as the screen is made in it (`AppModel.screenLanguage`), so they never stay in the
old one. On Android 11 and 12, which have
no per-app language, the app keeps the choice in its own preferences, makes the application's and the screen's contexts
in it as they start (`attachBaseContext`), and recreates the screen after a change. A choice kept on 12 is handed to the
per-app language once the phone moves to 13. Either way the words are installed again at once, so lines drawn outside the
screen change too, and every request's `Accept-Language` follows. The session and what's open stay: the model lives in
`TafsApplication`, not the screen, and the Account sheet stays open.

**Brazilian Portuguese (pt-BR)** ships beside pt as a regional variant: its lines are pt's with Brazil's own on top
(`app/strings/pt-BR/`), generated into `values-pt-rBR`, so a phone set to Brazil reads them and one set to Portugal, or any
other Portuguese, reads pt's. The list names it "Português (Brasil)", after "Português", and keeps it as itself
(`AppLocale.known`: "pt-BR" stays, "pt-PT" is "pt", "de-DE" is "de"). Only the app's own lines are regional: KIFF's
pages and kiff.dev's open in its language (`Res.pageLanguage`, "pt"): the Terms and Privacy links, the sign-in and the
held call's page. `Accept-Language` sends the variant, then its language ("pt-BR, pt;q=0.9, en;q=0.8"), so tafs cloud and
planque answer in pt today and can tell Brazil apart once they have its words.

**Numbers and money** follow the app's language too (`Res.locale`, from the lines' `words_language`), never the phone's
region: an English app on a German phone writes "€2,000", a French one "2 000 €". An amount keeps its own currency and
symbol, and is never converted (`Money.figure`, `MoneyFormatTest`). Amounts in KIFF's or tafs cloud's own words are
shown as they come.

Every line the app writes itself is in the shared `app/strings/en/`, one file per feature, by key
(`needs_you.approve_once` is in `en/needs_you.json`), the same files iPhone and iPad read; the servers' own lines stay theirs. `app/strings/android.py` writes, from it,
`res/values/strings.xml` (counts as `<plurals>`), `res/xml/locales_config.xml` and `model/Words.kt`, a typed accessor per
key (`Words.NeedsYou.approveOnce`, `Words.Taf.worksUnderCards(count = n)`), so a missing key or a wrong value doesn't
compile. Nobody edits those three files by hand: change the JSON and run the generator, and `--check` fails CI when they
differ. Code reads a line only through `Words`, which asks `Res`: the app's resources in the language Android resolved for
tafs, set in `TafsApplication` and again by each screen as it's created (`AndroidWords.of`), from the screen's own
configuration. A screen's configuration carries the language picked for tafs alone (Settings › Apps › tafs › Language,
from `locales_config`), which can differ from the phone's; the application's context can keep the one the process
started with. Before 1.1.2, a German app once showed Home's count in English, and a language picked while tafs waited in
the background didn't reach its own words (`AppLanguageTest`). Errors that are objects (`KiffError`, `PlanqueError`) read their words when shown, so they
follow the language. Unit tests run on the JVM without Android's resources: there `Res` reads the generated English
`strings.xml` itself (`XmlWords`, named by a test service file), so every test still checks the exact English words.

**Served words.** tafs cloud serves `app/strings`' lines for each shipped language (`GET /v1/app/words?lang=`,
[api.md](api.md); app/strings/README.md, "Served words"), so a words or translation fix reaches the app at tafs cloud's
next deploy, with no build. The phone keeps, per language in `filesDir/words`, the pack as tafs cloud sent it with its
`ETag`, and the lines that passed this build's checks (usually a handful: the ones that differ from the build), stamped
with the build's version code. A cold start shows those checked lines before any screen, a small read on the main thread
with no parse of the pack (`TafsApplication.servedWordsQuick`, `ServedWordsStore.quick`); a new build takes none of another
build's, and checks the pack again first. Each time the app opens or comes back (`MainActivity.onStart`), off the main
thread and one at a time per language, the kept pack is checked again if it changed, and tafs cloud is asked with the
`ETag`, with no session, before sign-in too, at most once an hour whether the last ask was answered or not
(`TafsApplication.servedWordsOpened`, `ServedWordsStore.opened`). A new pack is kept, checked and made ready; a 304, no
network, a refusal, a pack for another language or one that isn't a pack keep what the phone has, and with none the build's
own lines stand. What's ready is shown from the next screen made in that language, as it's created and before it draws
(`ServedSource.apply`): a screen on show never changes words under the person, so a fix reaches the screen after the next
one is made (a cold start, the app opened again after its screen was closed, a rotation, a language pick); coming back to a
screen still open keeps its words.

The check is the app's own, not tafs cloud's: it compares each served line with the line this build carries (its
placeholders, its held keys, its resources), which only the app has. tafs cloud leaves the held keys out of every pack too,
and every app runs the same rule from `vectors/served-words.json`, with `app/strings/served.py` as its reference.

A served line stands for a key only where this build's own line allows it (`ServedOverlay.lines`, by `ServedWords`, the
rule every app shares through `vectors/served-words.json`): the key is one of this build's plain lines and isn't held, and
the served line has the build's placeholders token for token and adds no hidden character, markup, address or phone
number. What the build knows comes from `res/raw/words_values.json`, which app/strings/android.py writes with the rest:
each formatted line's values in its resource's order (so `{name}` becomes `%1$s` and back, and a formatted line's `%` is
doubled), the held keys as `app/strings/held.json` said when the build was made, and every plain line's key. Only those
keys can take a served line, never another string resource (the app's name, the lines' language, a library's). A count's
plural forms keep the build's: Android can't list a plural resource's forms to check a served one against. The lines are
laid over every words source the app installs (at start, each screen, a language pick) by `ServedSource`, which shows them
only to a source in the pack's language: after a language pick, that language's build lines stand until its own pack is
made ready, and shown from the screen after. `ServedOverlayTest` reads every shipped language's resources back as app/strings writes them, and
writes each line back as its resource, exactly.

What stays in code, never in a language: JSON keys, codes and states compared with a server's, tool names, file names,
what's sent to a server as data, and every signed message (`tafs.connect.v1|…`, `tafs.cards.v1|…`, an answer's wire name).
The one signature over words, a people change (`tafs.people.v1|…`), is a fingerprint check on the phone whose result isn't
sent. Lines only Coach reads (the screen's description in a drive) stay English. The terms and the voice for each language
are in [languages.md](languages.md).

No English is left in the app's code outside that list: `app/strings/android_literals.py` scans the Kotlin literal by
literal, as `ios_literals.py` does for iOS, so words beside a comparison or a `when` branch are still caught. What stays is
kept by a rule there or by name in `app/strings/android_kept.json`, with the reason, and the strings tests fail on anything
else. The Strings workflow runs on every change to `android/app/src/main/kotlin`.

A line that names the device says what it is (`{device}`): "phone", or "tablet" where the screen's smallest width is 600 dp
or more, as Android's `sw600dp` does (`ThisDevice`, set in `TafsApplication`). Both words are lines of their own
(`device.phone`, `device.tablet`), so each language says them. The device name the phone sends KIFF at sign-in reads "tafs
on Android phone" (`settings.devices.this_device_name`), with its `kind` (`android_phone` or `android_tablet`, `ThisDevice`);
Devices shows KIFF's `display_name`, drawn from the kind in the app's language, and that name only without one.

The Terms and Privacy policy links (Settings, Sign-in, Plan & usage) open tafs's own pages, `kiff.dev/tafs/terms` and
`kiff.dev/tafs/privacy`, the ones Google's consent screen names (`Legal`, Android 1.27.8). kiff.dev serves them in every
language the app ships, so each link opens the page in the lines' language (`kiff.dev/de/tafs/terms`, `Legal.SERVED`), with
no "(in English)". A language kiff.dev doesn't serve them in opens English, the unprefixed page, and the Settings and Plan &
usage links say so ("Terms (in English)", `settings.legal_in_english`), as kiff.dev does. The English text is the one that
binds, and each translation says so at its top. Before, the links opened KIFF's pages (`/terms#tafs`), then English only.

The chat shows the owner's own answer line as it is by a flag on the line (`RecordEntry.byYou`, set where the phone
records the answer and kept when KIFF's outcome matches), never by matching its words, so it holds in every language.
KIFF's line for a held call reads "approved by you, done" only when KIFF says the reader answered it (`answer.you`), and
"approved, done" otherwise.

## Live updates

A silent push from tafs cloud names what changed on the account (`kind: background` with
`change` and `taf_id`, [approvals.md](approvals.md)), and the app reads that again with its own
session (`AppModel.changed`, `readChange`). Nothing is shown and nothing is taken from the push:
- `taf`: the home list, and that taf's thread where it's been read;
- `halted` and `resumed`: the home list;
- `knock`: that taf's doors, and its thread where it's been read.

Every refresh and every push also reads planque's grants again: tafs cloud never sees them, so
this is how a connection its vendor signed out reaches the list.

**A refresh runs to the end, whoever asked for it** (`AppModel.refresh`): a screen that goes away
meanwhile never cancels it, and neither does a sign-in's screen, which leaves as soon as the phone
is signed in (`finishSignIn` loads the account the same way: the list, the approval key, alerts and
purchases). Before 1.1.1, a cancelled first refresh left Home on "Loading your tafs…" until a pull,
and could leave a new phone without its approval key or alerts (`SignInTest`, `RefreshTest`). A
sign-out or another sign-in on the way is told by the account's generation, as before.

**A connection its vendor signed out** (`needs_reconnect`): its taf waits on the owner in the
home list, at the top with the held calls, its row reading planque's `status_words` ("Signed out
by Stripe · sign in again"; `AppState.signedOut`, `waitingOnOwner`). Before planque sends its words, the app's own are the
plain "Signed out · sign in again" (`connect.status.signed_out_plain`), true whoever signed it out: "by {vendor}" isn't, when
planque signed it out because the connection whose sign-in it used was removed (`reused_sign_in_gone`). Who did it is planque's
to say, in `status_words`. On the taf's Card tab its
connection says the same, with **Sign in again**: one approval, then the vendor's own page
(`AppModel.reconnect`), and "Connected" only once planque answers connected.

**The Card tab** asks KIFF what the taf may do by all its Cards in force (`GET /v1/me/agents/{agent}/card-lines?include=use`,
`CardInForce`) and draws it as it came, in this order: the job and what starts it; one band with what asks its person first and what's
left of each limit, a meter only where KIFF read the use; what goes ahead, four lines and the rest behind "N more"; then, small, what
it can't, its accounts and who issued it; and "Change it with Coach". The band is calm where KIFF says that nothing asks
(`asks_none`), with KIFF's own stop small under it, and where the lines couldn't be read it holds KIFF's reason alone. The app works
out none of these sentences: one that KIFF didn't send isn't drawn. A failed read later keeps the lines and drops what was left.
A line KIFF marks `folded` (its own stop beside a limit of its person's) leaves the band and the lists and stands, word for word,
under Details at the foot, closed until opened (`CardInForce.details`), unless every line is folded, as on the card before the yes.
A first read that fails, KIFF down or no network, is said in the shared words, "couldn't load from KIFF" with Try again, above
the Cards this phone keeps (`CardInForce.failed`, `CardInForceUnread`): never the Cards alone, as if KIFF had nothing to say.
From 640 dp the band and the list stand side by side. Where KIFF has no such answer (one from before or none for this person,
404 or 403, no Card, a line this build doesn't know), and for a revoked taf, the tab is the Card and its lines as below.

**A Card in force in KIFF's own words** (tafs cloud's `CardView.lines`, from KIFF's mandates read): the Card tab draws the
front Card's limits from KIFF's lines when it sends them, as its owner signed it: what it opens and its purchase rule
("Buys: asks you each time · up to €5.00 a purchase · …"). They're drawn as sent (`KiffCardLines`), each line `visible`, in
place of the app's words for its limits (`CardLines`). Several Cards shown as one (`cards[].lines`) keep a block per Card,
never merged, so a limit each Card holds reads on each, and only when `ids` is there and its Cards are exactly `cards`' ids;
a top-level `lines` is read only for a single Card (no `ids`). It's all or nothing, so no Card is drawn with fewer limits than
it has: any line that isn't text makes its whole list absent, and any Card of `cards` that doesn't read, or has no id or no
line left once direction characters are out, makes the group's. Blank lines are left out. Without KIFF's lines, the page is as before (`TafCard.kiffBlocks`, `KiffCardLinesTest`). As the iPhone
(tafs#2473) and the Mac do.

A change of a kind the app doesn't know is ignored; coming back to the app reads everything
again. Opening a chat no longer reads it on a timer: a run at work is followed on its stream, and
the timer is left only where nothing else tells the phone (a trial's chat, a run whose stream
can't open or dropped, and a run that goes on after its stream ended at a pause: Coach's, once
tafs cloud answers its result, which the timer follows until Coach's closing words show).

A door shows tafs cloud's words for itself (`words`: `state`, `tap`, `settings`) as they come; the
app's own lines stand in only where tafs cloud sends none.

**What a run did, counted from the record.** A taf's message may carry tafs cloud's `counted`
("From the record: 5 done · 1 waiting for you · 2 refused"), on a run's last message. Android
draws it under the taf's words, small and as written (`ChatMessage.counted`); a blank one is none.
The phone counts nothing itself, and with no `counted` no line is drawn. A message with both draws
`delivered` above the words and `counted` under them.

**A connection that was refused.** A taf's message may carry tafs cloud's `refused` ([chat.md](chat.md)):
the failed step's words ("Coach couldn't connect Shippo yet"), the server's reason ("Why: …") and what to
do next. Android draws them under the taf's words, never folded into its steps, the first in the failure
colour (`ChatMessage.refused`, `RefusedLines`). A blank line is left out, and with none sent nothing is
drawn: the phone decides nothing about the connection.

## A taf's items

Between its Card unit requests and its work, the Activity of a taf on tafs cloud draws what it made and keeps up to date: its
items (`GET /v1/tafs/{id}/items`, contracts/taf-item.json; `TafItemsPanel`, `AppModel.loadItems`, `kiff/TafItem.kt`), one
one card each, in the order tafs cloud serves them (the apps never sort). **The card is laid out by the fields an item
fills, never by its kind** (`design/typed-items-mockup`, frames 2 and 3, the owner's yes on 10 Dec), as on the iPhone,
iPad, Mac, Windows and Linux. In order:

- its icon on a tile in its tone, its kind, and its state as a pill in its tone;
- the title, then the state's note;
- a picture preview (a file's first page) right there, at full width;
- the headline, its label small over its `display` drawn large;
- any other preview (a quote, a table) at full width;
- the steps folded into a bar, one segment per step in its tone, with `steps_line` and the step tafs cloud marks `current`
  ("2 of 3 done · Delivered"); none is named when tafs cloud marks none;
- the facts tafs cloud marks `card` (the first four), in two columns, each its label over its `display`. While tafs cloud
  marks none, every fact, as before;
- the links, then the source line, last and small.

An item whose tone is `waiting_on_you` is outlined in amber. **Tapping a card opens the whole item** in a sheet
(`ItemOpened`): every step with its time (a done one ticked), every fact, its links and its source. Nothing is read for it:
it's the item already served.

**In the chat, the items an answer read** (`read_items` on the run's last taf message, [chat.md](chat.md)) sit as rows right
under its words (frame 4, `ItemReadRow`): the icon, the title, and at the end the state while the item is under way or
waiting, else its headline, else its state. A tap opens the whole item. An item the app can't read is left out, never the
message.

`ItemCardScreenshots` draws frames 2 to 4 in light and dark into `docs/screenshots/android/items/` with
`-PitemScreenshots`, and plants a card without each field (the headline, the preview, the steps, the facts, the note, the
links): that part goes and the rest stays.

No drawing is chosen by an item's kind or look (`TafItemsTest` reads the sources). Each value's `display`, and a step's
`at_display`, is drawn exactly as served, the marks tafs cloud put inside it kept. tafs cloud's other words go through
`KiffMapping.visible`. Words the taf quoted (`by: them`) are set apart by a bar, in italics, wherever the card draws them.

The fallbacks:
- An icon the contract doesn't name is drawn as `item`, a tone it doesn't name as `neutral`.
- A preview of a type the app doesn't know is left out; a picture is its `alt` until its bytes are read.
- A picture is read in two steps (`TafsCloud.itemPicture`, `ItemPicture`). Its `src` is asked of tafs cloud, with the
  session, only when it is tafs cloud's own preview route as the apps' shared vector says (`vectors/item-preview.json`:
  `/v1/tafs/{taf}/items/{item}/preview`, the ids within their letters and lengths, the item's id decoded never `.` or `..`
  and holding no slash, backslash, `?`, `#` or control character). The link it answers is then read bare: https to a named
  host with no user info, no sign-in or cookie, no redirect, and at most 10 MiB, what a delivered file may weigh, checked
  from the answer's length and again while reading. It's decoded off the main thread, at most 2,048 pixels a side. Anything
  else leaves the `alt`.
- A product search's preview (`type: "products"`, the purchase companion's picks) is drawn as its picks, the ranked ones by
  rank and then the late finds, with its `how` under them. Each pick is its own rounded card, as design/product-cards-mockup
  frame 2 draws it: the rank in the viewer's language (`commerce.rank`; a late find has none), the title in plain bold
  (the shop is named under it, so no quotation bar), the price as the shop's `display`
  ("from …" when `from` is set), the shop, and the earlier price only where the shop states one in the price's own currency
  (`commerce.price_was`). The thumbnail isn't drawn yet. A pick the contract doesn't allow (no product, title, price,
  currency or shop; a `rank` outside 1 to 8; both a rank and `late`, or neither; a rank already drawn) is left out, as the
  other apps leave it out. At most 12 are read (the contract's `maxItems`). A preview without its `how`, or with none left,
  is drawn as nothing. No pick has a buy button: buying starts with the taf's offer.
- An action the app doesn't know draws no button. None are known yet: tafs cloud serves none, and a case's Do it comes
  with the first producer that serves one, with its route.

The icons are the app's own stroke drawables (`ic_item_*`, and the existing bell, calendar, chart, doc, person, photo and
stack).

**A link opens only as checked** (`TafItem.opened`): https, no port and no user info, to exactly the host the item names
(case aside). What opens is the address rebuilt from those checked parts. Anything else is drawn as its words alone, and a
string `java.net.URI` doesn't parse (a backslash, a space, a tab) never opens.

**More** (`common.more`) reads the next page while tafs cloud names one, never by a count. An item already drawn that
comes back on it is left out, so no id is drawn twice. One read runs at a time. The Activity reads the first page once as it opens (`TafActivityList`), never the panel itself: it's a lazy item, and scrolling it away and back must not read page 1 again over the pages More read.

Reading is lenient:
- A 404 is no items, and nothing is drawn.
- Any other failure keeps what's drawn.
- An item missing its id, title, state or source line is left out, never the page.
- A fact, step, link or action that doesn't read is left out of its list.

The items are kept in their own flow, not `AppState`, and cleared when the session changes.

## A taf's work

**Its row's line** is tafs cloud's: the next run as `next_run_words` ("Next run Mon 08:00", with its day when it isn't
today; the app's own format only where an older tafs cloud sends none, and after a pause or resume until Home is read
again), and, when its work's summary has `attention` (a failed check, an unhealthy taf, a run stopped at a cap or failed),
that summary's `line` in place of "Working" (`KiffMapping.taf`). A taf that's on (`state` `working`) is drawn as Working only
while its work's `status` is `working`, a run open; on with none open, its face is idle and its line is the work's `line` as
served ("Next run Thu 19:00"), or the app's own Ready where none is served. A tafs cloud that sends no work is read as before. The same words are its next run in Setup's schedule and
in Activity's runs panel (`RunsPanel`). Its Cards keep tafs cloud's order, which puts first the
one that has used the most of its limit; the app sorts none (`Taf.shownCards`). **Its runs** show the first page's
`skipped` firings in their place by time (`Chat.runRows`), so a Run now whose check couldn't read shows there. While its
first page is read it shows a spinner, and read with none it says "Nothing yet" (the app's words: tafs cloud sends no line for
an empty list). A change of the account's time zone drops what was read, and Its runs (and its All runs sheet) read again in
the new zone, never left empty or loading (`ItsRunsReadingTest`).

The Activity tab of a taf on tafs cloud (`TafActivityList`) is its record (the support taf's frames, frame 5): what
happened, with no buttons. For whoever manages it, it's drawn to take tafs cloud's sections (`RecordSections`): its cases,
then senders its door doesn't know, each under tafs cloud's title and grouped by the served day, 20 rows a page, the next
read as a section's end comes into view under one quiet "Loading…" row (one read at a time; each row once, as its newest
read has it, `ActivitySection.join`; a failed read says why with Try again). A section stops paging, with no loader,
when its next cursor is one it has already read a page for (sent back as given, or come round again), so it never shows
Loading forever or reads without end; a page with no rows draws nothing, its loader included (`RecordPagingTest`). The app reads
`GET /v1/tafs/{id}/activity/sections/{cases | unknown}` by the taf's tafs cloud id, with each section's own cursor
(`AppModel.loadActivitySection`, `ActivitySectionReadTest`); a 404 is no section, so the case list below stays the record
until tafs cloud serves them. A row is
its title (a case's handle, else its subject), the subject beside a handle, its state as a chip (`line`), where it came
from (`source_line`) and its time; a tap opens its case or its door (`ActivityRecordScreenshot` draws it in English and
Arabic). A case waiting on the person carries the one link tafs cloud words ("Answer in Refunds's
chat"), which opens the taf's chat. Where tafs cloud serves no sections yet (404), the case list is the record
(`CaseListAsRecord`): each case's card as below, without its buttons. An open case is its own screen on Activity
(`CaseScreen`): Back, then its thread, where every action tafs cloud serves on it is (Send, Edit, Reply myself, Close,
Archive, Keep, Do it, Pair). Nothing on Activity answers anything: a held call is answered in Needs you and in the chat,
a currency request in Needs you and Setup, and a knock, a held reply or a writer it couldn't answer at the door, in
Setup. Then Activity shows what it made, where its work stands and its runs, as below (`ActivityRecordTest`).

The taf's doors in Setup show, for whoever manages it, what waits at them first (`KnocksPanel`: strangers' knocks with
Do it, Pair them and Ignore, then paired senders), so a knock Needs you counts opens there (Needs you's row and a door's
knock alert open the taf on Setup). Before the knocks, **a reply the taf wrote to someone outside and tafs cloud held for the owner** (`HeldReplyCard`): tafs cloud's line, the subject, the exact text that would go, and **Send** and **Don't send**, every word tafs cloud's (`replies[].words`). Send is the approval key behind the fingerprint, whose prompt is tafs cloud's ("Send this reply to Ben (ben@partner.example)"), signed over `{action: "send", text_sha256}`, the phone's own SHA-256 of the text drawn, which must equal tafs cloud's `text_sha256` before the fingerprint is even asked (else nothing is asked, and the reply is read again), so only that text goes; a reply that changed since (409 `reply_changed`) is read again and says so in tafs cloud's words. Don't send signs nothing. A reply from a tafs cloud that sends no words isn't drawn. Needs you lists the taf with the newest reply's line (Home's `doors[].reply_line`), opening it on Activity (`AppModel.sendHeldReply`, `discardHeldReply`). After them, **a writer the taf couldn't answer** (`unanswered[]`, `UnansweredCard`): tafs cloud's line and the subject, no text, since nothing was drafted. **Connect an app** shows only when tafs cloud sends it (`no_app`), and only to someone who manages the account's Cards (KIFF's `cards.manage`); it opens the account's Connect apps. **Add to the setup** shows only when tafs cloud sends it with `setup_text`
(`needs_setup`: a folder or a sheet, never a missing app), and only to someone who may ask Coach about the taf; it opens the
taf's Improve in Coach with `setup_text` in the message box (`AppModel.askCoachAbout`), for the owner to read and send.
Nothing is sent on the tap. **Answer them yourself** opens a field for the owner's own words, and **Send** (the app's own word: tafs cloud sends none for it yet), behind the fingerprint with tafs cloud's prompt, signs `{action: "send", text, text_sha256}`: the text exactly as typed and the phone's SHA-256 of it. **Ignore** signs nothing. A refusal (an answer too long, say) keeps the writer and says why; one from a tafs cloud that sends no words isn't drawn (`AppModel.answerUnanswered`, `ignoreUnanswered`). Then come its held calls, then where its
work stands, then its runs (the same order on iOS: what needs the owner first), from `GET /v1/tafs/{id}/work` ([reliability.md](reliability.md#the-tafs-view);
`WorkPanel`, `AppModel.loadWork`): tafs cloud's
summary line, then its recent requests and skipped firings, newest first, each in tafs cloud's
words (`Chat.workRows`). A request that needs the owner is amber, a failed one red; a skipped
firing ("Skipped the 9:00 run: the last one was still working", `skipped[]`) isn't a failure, so
it's dim. A delivery given up on after its tries shows **Send again** to whoever manages the taf
(`AppModel.sendAgain`), by its own place (`WorkDelivery.sendPlace`): a door reply sends once more;
a place of the taf's own (an app's action, another taf) goes by its `key`, retried as the taf's
task. It signs nothing, and the work is read again after. One still not delivered offers **Ask
Coach** (`open_coach`): a new conversation about the taf with tafs cloud's `coach_words` in the
message box, sent only by the owner (`askCoachAbout`). **Coach on a taf is only for whoever may use Coach and manages
it** (`AppState.mayAskCoachAbout`), as on the iPad: this Ask Coach, a health line's fix that asks Coach, the request sheet's
Ask Coach, Needs you's "Change the limit in Coach" (changing a limit is changing the taf's Card), and the bar's Coach on the
taf's page (`openCoachOn`), which for anyone else opens Coach as it was, never on the taf. The request sheet's **Try the reply now**
is the door reply's alone. A `taf` live update reads it again where the page has.

**A taf's door tools and their Cards** (`send_connect`, docs/doors.md, "Connecting them"; `SendConnectStep` under the doors in
Setup › Starts when): while the taf has an open email door and its two door tools or their Cards aren't given yet, tafs cloud's
step is drawn in its own words (title, why, what any other address does) with a line for each tool to connect, or each Card in
KIFF's own lines. With door_answer's Card in the step, tafs cloud's `rule` ("Answers to these addresses, up to {count} a day, go
without asking; any other send asks you") is drawn in place of what any other address does, its `{count}` filled with that Card's
own daily count (`DoorSendConnect.anyOtherLine`, `DoorSendCheck.answerLimit`). With no rule, no Card to read it from (the batch
step), no slot or a count that doesn't read, the other line is drawn as before: the app never says a count it can't read. One button, **Approve with your fingerprint** (the app's own words: tafs cloud sends none for it yet), gives it
(`AppModel.giveDoorTools`). The step is read again first, and one that changed since it was drawn is drawn again with nothing
signed. Then:
- **the batch** is held to the step's words (`DoorSendCheck.connectOk`, against the shared `vectors/door-send-connect.json`):
  only this taf's `door_answer_<taf>`/`door_send_<taf>`, in verify mode at **this app's own** tafs cloud's `/v1/doors/mcp`,
  `op` and `to`, and no other key. It stays the phone's own check until KIFF's batch preview names the connections back.
- **the Cards** are what KIFF says they are, never tafs cloud's words: each time the doors are read, the phone asks KIFF to
  preview the draft's exact bytes (their own canonical JSON, `POST /v1/me/agent-drafts/preview`) and checks the answer
  (`AppModel.checkStepDraft`, `SignCheck.draft`: the same agent, the same digests, every Card worded). The step draws KIFF's
  lines from that answer and nothing else, and offers Approve only on a check that passed. Before signing, the check is made
  again and must equal the one drawn, and the draft goes as exactly those bytes (`submitDraftAsChecked`).

Anything else is refused with nothing signed. The batch goes to KIFF's gateway signed (`connectBatch`), and the Cards' draft is
submitted behind its own fingerprint, whose prompt is the step's title (`SignCheckTest`, `DoorSendConnectTest`).

**Its health** ([reliability.md](reliability.md#its-health); `HealthLines`, `TafWork.health`)
shows under the summary line. An idle taf's summary line is its first reason, and health's first
line is that reason followed by what to do, so the summary line is left out when it begins health's
first line (`TafHealth.repeats`, as on iOS). Health shows: each of tafs cloud's `health.lines`, amber when `at_risk` and red
when `failing`. Skipped work is never healthy, so a check that found work too big for one run,
or a time that waited for credits, shows here and among the skipped firings (`why: too_large`,
`credits`, in tafs cloud's words). Under a line with a fix (`health.fixes[].line`), its button
shows in tafs cloud's `words`:
- `coach` opens a new Coach conversation about the taf with `say` in the message box, sent only
  by the owner (`askCoachAbout`). It isn't shown to someone who can't use Coach.
- `credits` opens Plan & usage. The words say "Add credits", or "Ask an admin for credits" for
  someone without `billing.manage`.

A kind the app doesn't know draws no button, and its line still shows. The app works out no
level and no fix. A healthy taf with no lines shows nothing. On Home, tafs cloud orders what a
taf's row says: its work's `line` carries health's first reason only while `work.status` is
`idle`, since halted, needs you, retrying, working, waiting on an app and paused come first. While
idle and at risk or failing, the row shows that line amber or red (`HomeTaf.health`,
`Taf.nowHealth`). Otherwise it reads as before, untinted.

**Its oldest waiting case** ([reliability.md](reliability.md#its-oldest-waiting-case);
`TafWork.oldestWaiting`) shows under its health, in tafs cloud's `words` ("Oldest case waiting
5 h, past the 4 h you set"): amber once it's `late`, soft otherwise, and nothing while no case
waits. For whoever manages the taf, **Answer within** (`PromiseRow`) shows its `promise` as tafs
cloud keeps it, or Not set. Its menu offers Not set, 1, 2, 4 or 8 hours, or 1, 2 or 7 days (whole days read as
days, `promiseWords`; they're still 24, 48 and 168 hours), and sends
`PUT /v1/tafs/{id}/promise {hours | null}` (`AppModel.setPromise`), then reads the work again.
tafs cloud checks the range, and a refusal says why on the panel. tafs cloud sends the late alert,
which opens the taf. The app keeps no copy of the promise and works out nothing from it.

**What a run used.** Under a run's line, in the work panel and in Its runs, the run's
`credits.words`, as tafs cloud reads them from KIFF's usage record ("34 credits", or why it used
none), drawn as sent (`WorkRequest.credits`). A run KIFF hasn't counted yet has no `credits`, and no
line: the phone counts nothing.

## When something doesn't go through

**A held call answered elsewhere.** When KIFF refuses an answer with a conflict (409: answered on another device, or its hold
ended), the app says KIFF's reason as before and reads Your brief again at once (`AppModel.answer`, `loadBrief`), so a decision
tafs cloud no longer lists leaves it now, not at the next full refresh. Any other refusal doesn't read it again.

**A held call answered here.** An answer KIFF took, yes or no, takes that call's decision off Your brief at once, before anything
is drawn again, and the brief is read again with the refresh after it. tafs cloud's brief can still list it for a moment, so it
stays off every read that lists it, and is forgotten once a read leaves it out (`AppModel.briefAnswered`, `AnswerKiffTest`). An
answer that didn't go through leaves the card where it was.

**A held reply, set aside from Needs you.** Its row (`KnockedRow`) shows tafs cloud's Set aside (`reply_set_aside`) under the
line when Home's door light carries it with the reply's run (`reply_run`); both, or no button. It posts
`{action: "set_aside"}` to the reply (`TafsCloud.setAsideHeldReply`, no signature: nothing is sent), and Home is read again.
One that doesn't go is said under the row in the person's words (`AppModel.setAsideErrors`, `ErrorWords`), and the reply
stays held; the next try clears it.
The reply stays in the doors list to send or answer later (docs/doors.md).

One KIFF refusal is shown in KIFF's own words: a new sign-in from where KIFF isn't offered (403, `code:
region_unsupported`, `ErrorWords.KIFF_WORDED`). Its `message` says so in the app's language (the request's
`Accept-Language`); the welcome's Continue and the sign-in sheet show it as sent, never "not allowed" or "didn't
work". Nothing on the app's side changes it, so nothing says to try again.

The owner reads the app's own words for what happened and what, if anything, they can do
(`ErrorWords`): offline, try again online; signed out, sign in; not allowed by their
role; changed in the meantime; too many tries, wait a minute; down on our side, nothing to
do but try later; anything else, nothing to do on their side. KIFF's and planque's error text
never reaches the screen: every KIFF and planque refusal says one of these lines by its status, and its
raw reason stays in the error for the code that acts on it (including an approval window's refusal,
whose `detail` or `error` is the app's own line now). tafs cloud writes its `words`, else its `error`,
for the person, so those are shown as sent; one that isn't is fixed in tafs cloud. The one planque line
shown as planque says it is a vendor refusing planque's client (`vendor_refused_client`), since it says
whose it is. iPhone and iPad do the same. A connect planque ended failed (409 `connect_failed`, planque#329) reads as
not working on our side, never as its 409's "It changed in the meantime": its reason is for Coach
(`ErrorWords.CONNECT_FAILED`; iOS too). "Try again" is said only where trying again can help. The app's own
failures (signing, signing in, a file that didn't upload) keep their words (`OwnWords`).
Coach still hears the server's reason for an approval that failed, as the card's answer,
so it can say what went wrong and ask again. The person never reads it: a connection planque has
failed or disconnected says planque's words for its state, in their language, else "Not connected",
on the card, in Taking shape and in the line under the card (`SetupShapeTest`, `CoachStartTest`).
iPhone and iPad say the same; there the card's answer carries those words.

## Wide screens

On a tablet, or any window wider than a page needs, each page is **one column, centred, capped by its kind**, as on every
app (docs/parity.md, "One layout on every app"). The caps are named in one place, `design/PageWidth.kt`:

- `PageWidth.Reading`, 720 dp: Account, Devices, People, Needs you, Connect apps, Plan & usage, a taf's chat, and any other
  sheet unless it says otherwise;
- `PageWidth.List`, 980 dp: the Overview, your tafs (the home list), sharing;
- `PageWidth.Gallery`, 640 dp: the recipe gallery;
- `PageWidth.Brief`, 1100 dp: your brief, which the Needs you tab draws when it's on (`BriefView.kt`, `BriefTab`); a held
  call or a step opened from it is a reading page, 720;
- `PageWidth.Calendar`, 1180 dp.

`Modifier.pageColumn(max)` centres the column, then caps it; text and rows inside stay aligned to the start, and a window
narrower than the cap is unchanged. **Every sheet takes its cap through `DriveSheet(maxWidth = …)`**, as a sheet of its own
(`sheetMaxWidth`) and beside a tablet's sidebar, where it draws in place. A cap written after a column fills the window does
nothing, which is how the Overview and the Calendar used to sit capped at the left. `PageWidthTest` fails on a page that
sets its own number. Alerts are a section of Account, not a page of their own.

## The bar

Five places under every screen: **Account** · **Tafs** · **Needs you** · **Record** · **Coach**.
Account opens Settings and Coach opens Coach; the three between are tabs, and Needs you keeps
its count. Coach is a filled button (ink, with the ground's colour as its label), shown only to
someone KIFF lets use Coach, so the bar has four places otherwise. The one exception is the store's
screenshots: a debug build opened with `adb shell am start -n dev.kiff.tafs/bot.tafs.app.MainActivity --ez screenshots true`
shows Coach in the sample, and it opens on what Coach is, as a new account first sees it (`AppState.screenshots`). A real
sample session never offers it. Home's header keeps the account's name; Settings and Coach are no
longer there.

**Tablets** (and a large phone on its side, from `WIDE_DP`) have one sidebar for the whole app in
the bar's place, as the iPad's (`TabletSidebar`, from `HomeSplitView`); the phone keeps its bar:
- **At the top,** the fold button, which hides the sidebar so what's open takes the width (a handle
  brings it back), then the app's mark, the mascot and "tafs", which opens the **Overview**.
- **The app's screens:** Needs you with its count, Record, and on a KIFF account Calendar, Plan &
  usage and Connect apps. Then **Halt all**, with where it stands when it isn't running.
- **NEEDS YOU:** each held call, opening its taf. **YOUR TAFS:** each taf with its line under its
  name, in the colour Home's row gives it (`tafLineTone`), then those being set up; **SHARED WITH
  YOU** and other agents apart. Then Explore jobs, where tafs cloud sends its words.
- **At the foot,** always in sight: Start a new taf (a KIFF account, for whoever may use Coach), KIFF
  out of reach, the plan's line, a lost approval key and a newer build, as Home says them; the
  sample's "Play the next sample actions"; **Coach** (ink, 44 high, with its sparkle); and
  **Account**, with the account's name.

What the sidebar chooses opens beside it, its row highlighted (`Beside`): Needs you, Record, the
Calendar, a taf, and, as on the iPad, Account, Plan & usage, Connect apps and Halt all, which a phone
opens as sheets. Those four are drawn in place by `DriveSheet` where `LocalSheetBeside` is set,
without their Done, and Back or another row closes them; what they open in turn is a sheet again.

**Coach on a tablet** is a panel, as the iPad's (`CoachPanel`): it slides in from the trailing edge
over the whole app, which stays in view, dimmed a little, and a tap on that closes it. It opens at
a third of the screen, or the width last chosen on this device; its leading edge drags it wider, up
to the whole screen, and back, never narrower than a third, and past that it closes. ⤢ in Coach's
bar takes the whole screen and back. What's beside the sidebar keeps its highlight under it. It opens on the
Overview, today across the tafs, as the iPad's whole-app sidebar does; with no taf yet, Home's jobs
and its line. Its tafs are those tafs cloud says are relevant now (`relevant_now` on `GET /v1/home`: a held call,
a step, a knock, a run or a change in the last day), as the iPad's; every taf is on the Overview,
behind the mark. From a tafs cloud that doesn't say yet, every taf. Home's label chips sit over the
Overview's table on a tablet, as on the iPad, and filter it; filtered to a mission's label, its row
and Log are there too. Under each taf the person manages, the Overview says who uses it, as the iPad's: "Support · 3 people",
its groups' and people's names from KIFF's shares, then everyone counted once across them, or "Not shared"
(`PeopleWords.usedBy`). Up to two lines, the count held together by no-break spaces (`peopleLine`), so a medium window
moves "1 persona" down whole, never "1 per…". A taf whose shares aren't read yet has no line. `TabletSidebarTest` holds
this at the iPad's size and a phone's.

The tablet's screens at the iPad's size (1366 × 1024 dp), over the sample, to set beside the iPad's
reference files, are drawn on the JVM by `TabletScreenshots` into `docs/screenshots/android/tablet/`
when asked (`./gradlew :app:testDebugUnitTest --tests '*TabletScreenshots*' -PtabletScreenshots`):

<p>
  <img src="screenshots/android/tablet/overview.png" width="320" alt="A tablet: the sidebar, and the Overview it opens on">
  <img src="screenshots/android/tablet/needs-you.png" width="320" alt="Needs you beside the sidebar, its row highlighted">
  <img src="screenshots/android/tablet/taf.png" width="320" alt="A taf chosen in the sidebar, highlighted there, its page beside it">
</p>

**TalkBack and the largest text.** Every control says what it is: `tapping` makes a tappable a
button unless its caller says it's a tab or one of a few choices, and the app's two buttons
(`PrimaryButton`, `OutlineButton`) are buttons. A taf's tabs and the calendar's modes (`Segmented`),
Record's filters, Home's label chips and job categories, and Activity's pills are tabs, the one shown selected. The theme and
Setup's two answers are radio buttons; Coach's answers are radio buttons, or boxes where several may be
picked, each saying whether it's picked. Coach's panel needs no drag: its edge is a button whose tap
switches between a third and the whole screen, as ⤢ does. A sent message's menu (Send again, Change it
first, Copy) opens on a long press, and on TalkBack's (double-tap and hold), with no tap offered that
would do nothing. At Android's largest font size (200 %) nothing is cut off: rows that end in "…" read
whole to TalkBack, and a Card's face keeps its shape at the usual size but grows taller, with its stack,
rather than lose its last line, who issued it and until when. `TabletAccessibilityTest` holds this,
walking the tablet's screens at 200 % for any control without a role or a name.

<p>
  <img src="screenshots/android/tablet/taf-chat-largest-text.png" width="320" alt="A taf's chat at 200 % text, its Card beside it whole, down to who issued it and until when">
</p>
A new taf starts in Coach, signed in. The sample has no form for one: under its list it says
"Sample data. The Card is checked on this phone. Signed in with KIFF, KIFF decides, and a new taf
starts in Coach." (`HomeWords.SAMPLE_FOOT`). Coach from a taf's page is that taf's conversation: the one
already open about it, else a new one about it; from anywhere else, the conversation open as
it was (`AppModel.openCoachOn`). Leaving a conversation stops following it on this phone (work it
accepted goes on at tafs cloud), and a read of it that lands later doesn't replace the one shown.

**Record** filters by taf too: All tafs, then a chip per taf with its colour, combined with the
kind filter. Each entry starts with its taf's colour and name, and each day says what its money
moved came to, by unit, in the app's words, as the iPad's: "Today · 17 Nov · €640 spent", or "€120 +
$30 spent" across units (`spentOn`, `record.day_spent`), counting its folded reads too.

## The taf's screen

Its head, as the iPad's: its avatar and its name (20, bold) with its state; under them, for whoever
manages it on KIFF, its live version ("Version 2 · live ›", read as the page opens, "Versions" until
then), which opens Versions, then who it's shared with and Share. Both fold away as the page scrolls
down. `TafHeadTest` holds the version line.

Four tabs, each with one job (`TafDetailView`). It opens on Chat, except from a door's knock alert
(tafs cloud's `knock`, `AlertPayload.opensActivity`), which opens it on Activity, where knocks are
answered:
- **Chat:** talking to it.
- **Activity:** what it did and what waits for you. Its holds and its doors' knocks first (Do it,
  Pair them, Ignore), then its runs, where its work stands (each request opens step by step) and
  its last run, then its Record by day: All, Done, Held, Refused (`ActivityRecord`). Signed in, tafs
  cloud's filters are bordered pills as on the iPad, amber for the one chosen and soft for the rest,
  and each group's title is small and quiet (`ActivityFilterPill`).
- **The Card bar** (`CardBar`, on the taf's main tab) is the Cards in one line: a small Card in the taf's colour **with the Card's
  mark on it** (`ic_card`, never an empty coloured block: the owner's phone, 19 Nov), the front Card's balance and its name, each
  on up to two lines, as iOS's (`aCardBarsSmallCardHasItsMark`). A tap opens the Card tab.
  The line under it names the Card only when the line above is what's left, and is left out when nothing else is in it, so a
  Card with no figure never reads its name twice (`aCardBarSaysTheCardsNameOnce`, iOS's `testACardBarSaysTheCardsNameOnce`).
  What's left is KIFF's own figure, `remaining` on each total and calls count as tafs cloud's Home passes it on, never the limit
  minus what's used; with none (use not read), the face shows the limit and "use unavailable". Only a card the app builds itself
  with no KIFF behind it (the sample, a draft, an older tafs cloud's lines: `TafCard.merged`) works out its own.
  What's left reads as one line in the language's own order (`TafCard.heroLine`): with a calls total, `card.calls_left_line`
  ("180 calls left today of 200"; Korean puts the count last), else the figure then its words. TalkBack reads the Card the same way.
- **Card:** only what's on its Card: the clock its times are in, above it, then the Card, its limits and how they're counted, then, in the
  iPad's order, Halt, Changes to how it runs, Usage and, last, Revoke. A view-only session (`approvalViewOnly`) gets "To revoke this Card, use a device
  that can approve." in Revoke's place ([approvals.md](approvals.md)); the sample keeps its own Revoke.
  A revoked Card's face says **Revoked** and nothing more in its corner, and shows no "left today", since nothing uses it
  (`TafCardFace`, `RevokedCardFaceTest`); a Card in use keeps its end date or "No end date", and what's left.

Who it's shared with (`PeopleWords.sharedWith`) leaves out the person reading: the one KIFF marks
`you` in its people list, or the one whose email is the account read's, as on iOS. Their own share is
never named, and a taf shared with no one else reads "Not shared".
- **Setup** (`SetupTab`): how it runs, in sections.
  - **The job**, with Improve in Coach.
  - **Starts when**, one line per start in tafs cloud's words, opening its sheet
    (`StartsWhenSheet`; beside a tablet's sidebar, its own screen in the page's place, with a round
    Back and its title in the bar, as the iPad pushes it, and so does Results go to: `SetupFrame`,
    `SetupPage`): its schedule (the line, "Next run at 13:00 · Europe/Paris", − and + from
    its `size`, each choice's `setting` sent as it is), and **If it is still working when the next
    start comes: Skip it / Run after** (`busy`, sent in the knob's `setting`); its app events, each
    with its filter in words, **Approve** while it waits for the owner (the signed approval, below)
    and Listening once approved; its doors, each with **Edit** (the door's own screen, which reads the taf's doors again as it
    opens, so an API key's last use and today's requests are tafs cloud's as they are now) then **Add
    a door…**; the follow-ups it set itself, each with **Remove**; and **Pause every start** (off
    when `can_pause` is false; a 502 says "Not every start could be paused. Try again."), with its ⓘ where tafs cloud serves
    one (below).
  - **Connected apps**, read from planque: each connection, **Choose actions** for one signed in
    with none chosen yet (Coach), then **Connect an app…**.
  - **Results go to**, the places on, opening its sheet (`ResultsSheet`): tafs' own places (Reply
    to the sender, Alert our phones, Email me), each a switch sent through `PUT …/results`; each
    place in a connected app by its name, a switch from its own on/off choice; **Add a place from
    a connected app…** (Coach). The last place on can't be turned off. A delivery given up on shows
    under **Not sent**, with the place's name for one of the taf's own, and **Send again** by its place.
  - **What it remembers**, **Versions**, Pause (in the sample) and **Remove for good**. Remove for good reads tafs cloud's
    words before its confirmation opens; meanwhile the button takes no second tap and reads as disabled (Android 1.27.11).
    The fingerprint comes first: with the prompt closed, nothing is removed and the screen says so, "Not removed. Nothing
    changed." (`taf.remove.not_confirmed`); before, the button came back with no word. A finger not recognized says "Try
    again, or sign in again if your fingerprints changed." ([Signing](#signing)).

A change to the dial's setting (a size, Skip it / Run after, a place in an app) makes the taf's
next version: "DRAFT · Vn · NOT LIVE" and **Make N changes live** show in the sheet while it waits
(tafs cloud's `pending`), the usual version switch. While a switch is under way, Versions shows **Installing version N**
with **Finish** and **Cancel** (`SwitchUnderWay`); why the last Finish didn't finish (tafs cloud's or KIFF's words) sits
right under those buttons, not under the version list, so a tap that changed nothing never looks like it did nothing.
With no switch, a version error sits at the top of the sheet, above the versions (`versions-error`), with the
trial's error and **Stop it and install** under it. A **Cancel** that tafs cloud answers with `words` (a switch it
cancelled because the version couldn't go live; `card_kept` when the Card confirmed for it stays) shows those words
there after the versions are read again, so a Cancel never looks like it quietly did nothing (Android 155; iPhone and iPad follow).
When a version's check reads a connection that's gone and its Card names the same read on a new one, tafs cloud's
switch (and Try) says where the check moves, `check_moved` `{tool, grant, words}`. Versions shows its `words` ("Check: List
client invoices") under the Card before **Install this version** (`check-moved`), and the trial's install dialog shows them
before its confirmation (`trial-check-moved`). The install carries `{tool, grant}` back as `check` with `…/live` or
`/trial/install`, and tafs cloud moves the check only to that read. The app keeps the first answer for that version, because
its own Install asks for the switch again. It forgets it on Cancel, on Go back, and once the version is live. Any other shape
reads as none, and the install carries nothing (Android 155; iPhone, iPad and Mac follow).
**A version its person said no to** (`GET …/versions` marks it `declined: true`, with `declined_words`) is listed with
those words in place of **Try it** and **Install this version** (`version-declined-N`); from a tafs cloud that sends the mark
and no words it says "Declined". Before, it kept both buttons, and the no was said only when one was pressed (Android 1.111.0).
**The trial's install dialog draws the Card its yes signs:** it reads the
trial's draft from KIFF as it opens (`trialDraft`) and draws its lines under "Its Card", and its Install button stands only
once they're drawn ("This trial's Card couldn't be read." in its place otherwise). The install signs that version alone: a draft
that changed since, or one never shown, isn't signed, the trial says it changed, and the version KIFF has now is drawn at the
next Install (`installTrial(taf, shown)`, as Start trying does; Windows does the same).
**A version with no Card draft goes live signed:** Install sends `POST …/versions/{n}/live` with `KIFF-Device-Signature`, which is
`kiff.request.v1` over the request and its exact body, signed by the approval key behind the screen lock, as a removal is.
tafs cloud asks KIFF whether this phone signed it, and refuses an unsigned one. Backed out of the prompt,
nothing is sent and the switch it began is dropped. A version whose Card KIFF has confirmed already still asks only the owner's
presence. Coach's held install with no Card signs its held call and then this request, two fingerprints, since the approval
key signs one message per fingerprint (iPhone and iPad sign the answer as confirmed after one Face ID).
**After any install, the account is read again** (`AppModel.install`, `refresh`), with a Card or without: a version can change
when its taf runs, so Home shows the new version's next run and state at once, as iPhone and iPad do.
**A version a plain tap installs** (the switch's `change`, docs/api.md): when tafs cloud's answer says `confirm: tap` for a
`words` or `narrow` change, the app shows what it changes (`version.tap_words`, or `version.tap_narrow`) and the version's note,
with **Install** and **Cancel**, and no fingerprint (`AppModel.askTapInstall`, `VersionChange.installsOnTap`). Install sends
`…/live` unsigned; Cancel, or the dialog dismissed, drops the switch. Only tafs cloud's `change` makes a tap: a `tap` on `widen`,
a kind the app doesn't know, a `change` it can't read, or none, asks for the fingerprint and signs, as above. tafs cloud works
the change out again at `…/live`. If it moved meanwhile (a Card revoked, say) and tafs cloud answers 403 `signature_required`,
the app asks the fingerprint once and sends the install once more, signed; backed out, nothing more is sent and the switch is
dropped. The same holds for a switch whose Card KIFF confirmed already: its fingerprint is only presence and `…/live` goes
unsigned, so where tafs cloud finds no Card to go by and answers `signature_required`, the install is sent once more, signed by
the approval key (`VersionsTest`). It never sends it again unsigned, and any other refusal is said as for any install; tafs
cloud's own words show for `signature_required`, `critical_key_required`, `window_required` and `view_only` (`ErrorWords.CLOUD_WORDED`). A
card's report that tafs cloud refuses with `window_required` (the approval window ended before the report) says so on the
card, the setup thread is read again, and nothing is signed or sent again: the owner taps Approve again, as
`contracts/flows/approval.json` says (`PlanqueTest`). Signing out or switching accounts
answers an open tap with Cancel. Coach's held install, and a
version whose Card KIFF still has to confirm, keep their fingerprints. **A view-only session** (KIFF's `approval_mode: view`)
installs nothing, on a tap or signed: Versions offers it no Install and says `approval.view_only` instead, and the model begins
no switch, makes no version live and installs no trial for it (`useVersion`, `prepareSwitch`, `installTrial`). tafs cloud
refuses it too, which is the gate that holds. As iPhone and iPad (`installsOnTap`); the Mac, Windows
and Linux follow.
**A version tried with no Card** (a taf that works only from its doors, `contracts/taf-try-cardless.json`): the app asks Try
with `?can=cardless`. When tafs cloud answers `draft: null, cardless: true`, the Try sheet shows tafs cloud's `words`, in
place of the app's lines about a Card of its own. **Start trying** asks no fingerprint, since there's nothing to confirm in
KIFF, and opens the trial with `PUT …/trial {n}` and no draft. On a trial that says `cardless: true`:
- its opening guide is tafs cloud's `words`;
- **Install** is signed as `/live` is for a version with no Card draft: the approval key, behind the screen lock, over the `POST …/trial/install` request and its exact body, in `KIFF-Device-Signature`;
- **Go back** ends nothing in KIFF and only asks tafs cloud.

The install and go-back dialogs, and the trial chat's empty hint, say no Card (`version.install_body_cardless`, `version.go_back_body_cardless`, `chat.empty_cardless`). A Try
answer with no draft that isn't `cardless` reads as one the app can't read, and nothing opens (the next Android release;
iPhone and iPad, and the Mac, follow).

**A trial's empty chat never says the live taf's line.** With a Card of its own, it says `chat.empty_trial`: the steps
its Card allows really happen, and a step that would ask you first isn't done and says so in the chat. A trial never
waits on the owner, so it doesn't say that an approval "shows here too". With no Card, it says `chat.empty_cardless`.
Which one is shown comes from the open trial's `cardless`, as tafs cloud serves it (`TafChatView`, `TrialEmptyLineTest`;
iPhone and iPad alike, `TafChatView.emptyLine`, `TrialTests.testTheEmptyChatSaysWhatATrialDoes`).
**A check that couldn't move** (tafs cloud no longer answers this: a version's check moves with its install, or the install doesn't happen)**:** if the version went live but the schedule's write failed, `…/live` or `/trial/install`
answers `check_not_moved: {words, retry: {label, check: {tool, grant}}}`. Versions then shows tafs cloud's `words` at the
top of the sheet (`check-not-moved`), with a button named by its `label` (`move-check`, "Move the check")
(`AppState.checksNotMoved`, `AppModel.moveCheck`). The button sends `{tool, grant}` back as `check` to the live version's
`…/live`, which runs only the move and switches nothing (`TafsCloud.retryCheckMove`). The answer decides what's next:
- `check_moved`, or nothing to move: the line and the button go;
- `check_not_moved` again: they stay;
- a 409 (`check_changed`, what it would read changed): the button goes, the versions are read again, and tafs cloud's
  words show there;
- any other failure: the button stays, with the reason.

A `check_not_moved` missing a part, or in another shape, reads as none (as on the iPhone). The button is for the live version only: once a read of the versions shows its version isn't live (another device made another one live) or a switch is under way, it goes, so a stale tap never asks an older version to go live again.

**A draft's Cards** (`DraftCardsView`, in Coach's approval card and in Versions): its new Cards show as one
panel, **A new Card** (KIFF's draft has one Card per tool, which read as five Cards to approve). Each Card's lines stay
together, and only a whole Card exactly like an earlier one shows once: a line is never dropped for being on an earlier
Card, since a total names no tool ("20 calls a day"), so two Cards with the same total each show it after their own tool
and the owner never reads less than they sign (`draftCardsShown`). A Card the draft changes keeps its own panel, now then after (Android 1.27.6;
iPhone and iPad follow). What a version takes away and what stays as before are KIFF's own lines among the others
("No longer: …", "As before: …"): the app draws no Card of its own as removed, and never strikes a line through, since
a read that stays would read as gone (Android 207; `CardLinesDrawnTest`).
So a version that takes a Card away and of whose lines not one was read (`AgentDraft.takesAwayUnsaid`) is refused
where the draft is read (`KiffClient`), in Coach's chat and in Versions alike: "This needs a newer tafs. Open it on another device, or update
the app." Which lines doesn't matter: KIFF never serves a change it can't say whole, and one that moves a sum retires a Card
and says it by its new lines. A sheet that would draw nothing (`drawsNothing`: no Card with a line, no line served) gives no
yes either, the try's, the Install question's and Versions' alike (`drawable`; `VersionTakesAwayTest`).
Nor does a draft that connects an app without one of KIFF's `connection` lines for each connection (`AgentDraft.connectsUnworded`,
in `drawable` and in Coach's card's `signable`): KIFF serves no such draft, but where this build can't read the lines it served (a
group it doesn't know), the Cards' own lines are drawn in their place, and they don't say what the yes connects. The try, the
Install question, Versions and Coach's card then say "This needs a newer tafs. Open it on another device, or update the app." and
give no yes, as Needs you does for a computer's ask (`AsksModelTest`).

**An app's event** (`kind: app_event`) waits for the owner while its `approval` is `needed`:
Approve opens its filters, as tafs cloud gives them, and **Approve with your fingerprint**
approves exactly those (`AppModel.approveKnobEvent`, `EventApprovalSheet`). The live dial is read
again first, and anything changed (version, connection, event or filters, compared in their
canonical form) stops it there. The owner confirms with the approval key over
`tafs.event.v1|tenant|taf|version|trigger|grant|event|sha256(filters)`. planque subscribes the
event with `{account, slug, config}`, signed by this device (`PlanqueClient.subscribeEvent`), and
tafs cloud records planque's id for that version (`POST …/knob/subscriptions {trigger,
subscription, version}`). Whether it's approved is only tafs cloud's answer. A subscription made
but not recorded is kept for this account, so approving again records it, with no second
confirmation or subscription. A refusal is said in planque's or tafs cloud's words.

**The event at install** (docs/doors.md, "An app event at install"): a version with no Card draft whose dial (`GET …/knob?version=n`)
has exactly one app event still `needed`, heard through this taf's own connection with an account, carries it in the install's
one fingerprint (`AppModel.eventToCarry`, `liveWithEvent`). It carries only an event this version brings or changes: one the live
version's dial already wakes on, the same through the same connection with the same filters, is a line the change's card needn't
draw. A fingerprint never signs what its card didn't show, so that one keeps its own card, and so does any event when the live
dial can't be read. The phone builds planque's subscribe body (`{account, slug, config}`,
`PlanqueClient.subscribeEventBody`) and the install's body with `event: {trigger, grant, subscribe}`, one `signed_at` for both, and
the approval key signs `kiff.requests.v1` over the two messages' hashes once. It sends `KIFF-Device-Signature` (`v3`, `with=` planque's
hash), `Planque-Subscribe-Signature` (`v3`, `with=` the install's hash, this device's id) and planque's read proof. tafs cloud checks
the pair and forwards the subscription as signed. Its answer's `event: {trigger, subscribed}` is read (`EventAtInstall`), and a
subscribed event's card asks nothing more. None, or more than one, or a connection that isn't this taf's: the install goes as
before and the event asks on its own card. A pair tafs cloud refuses (400 or 409 `event_…`, `one_pair_per_install`) made nothing,
so the install is asked once more on its own. Any other refusal is said, and nothing is sent again (`PlanqueTest`, "One yes for a
version and the one app event it wakes on"). The iPhone and iPad follow in their own batch.

Every word on Setup's rows is tafs cloud's (each start's `words`, each place's `name`), except
the section titles and tafs' own three places, which are the app's (`SetupWords`).

**A request, step by step** (`RequestSheet`): a request's row in Activity opens it
(`GET /v1/tafs/{id}/requests/{run}`). It shows the request's line, where it came from, and what
happened, each step marked done, failed, not made, waiting or next, every line and time as tafs
cloud wrote it. A run waiting for an app's event (the slow-tools design) says what it waits for in
the connection's words, tafs cloud's `waiting_for`; the step tafs cloud marks `waits_on: "app"` is
drawn as not needing the owner, never in the amber of a hold (`RequestWords.waitsOnApp`). On the
home list, a taf whose work is `waiting_on_app` reads as its work's line, not "Waiting for you" nor
its next run, and a home state the app doesn't know reads as that line too (`KiffMapping`).
**Try the reply now** sends a reply given up on again, for whoever manages the
taf, and **Ask Coach** opens a conversation about the taf.

<p>
  <img src="screenshots/android/home-bar.png" width="160" alt="Home in the sample, with the bar: Account, Tafs, Needs you, Record">
  <img src="screenshots/android/taf-setup.png" width="160" alt="A taf's Setup: the job, Starts when, Connect an app, Results go to">
  <img src="screenshots/android/taf-starts-when.png" width="160" alt="Starts when: its schedule with how often, Skip it or Run after, an app event to approve, a door, a follow-up, Pause every start">
  <img src="screenshots/android/taf-results-dark.png" width="160" alt="Results go to, in dark: reply to the sender, alert our phones, email me, a place in Notion">
  <img src="screenshots/android/taf-activity-dark.png" width="160" alt="A taf's Activity, in dark: All, Done, Held, Refused, by day">
  <img src="screenshots/android/record-by-taf-dark.png" width="160" alt="The Record by taf, in dark: a chip per taf, each entry starting with its taf">
</p>

## A switch's ⓘ sheet

Five switches carry an ⓘ, drawn only when tafs cloud serves its sheet whole (docs/doors.md): an email door's **Answers any
proven address** and **Sends its replies by itself** (`words.proven_senders.sheet`, `words.replies.sheet`), beside each
title; **Pair someone** (`words.pair_sheet`), beside its button; **Pause every start** (the knob's `pause_sheet`), beside
its button and only where Pause applies; and **Halt all** (`GET /v1/halt`'s `sheet`), beside the Halt screen's title, the
account's halt only.

- The ⓘ is `ic_info` at 44dp, named for a screen reader by the sheet's title (`SheetInfo`). It opens the sheet
  (`SettingSheetDialog`): the title, then each section's heading and text in tafs cloud's words, scrolled when long, and
  **Done**.
- A sheet is whole with a title and at least one section, each an object with a heading and a text, none blank
  (`SettingSheet.read`). Anything else is none and draws no ⓘ. Each sheet is read apart from the rest of its answer
  (a raw `JsonElement`), so a broken one never stops the door, the knob or the halt from reading. A language tafs cloud
  has no sheet words for gets none, never English in its place, and the app adds no words of its own.
- Beside Halt all's **Resume**, the account's `held_line` says what runs first once it's resumed ("2 messages that came
  in run first, oldest first"), only when tafs cloud sends one. Halt all's words are kept apart from AppState, at its
  size limit (`AppModel.haltWords`, read with the account's halt in `refreshHalt`), and cleared with the account.

## A phone door's greeting

A phone door's own greeting, what every caller hears first (docs/doors.md), is a panel under the door's settings
(`DoorGreetingPanel`), drawn only on a phone door and only with tafs cloud's whole words for it (`words.greeting`:
`title`, `line`, `hint`, `fixed_line`, `on_prompt` and the `languages` a greeting can be set in today, each with its
`name` and its own `fixed_line`; `GreetingText.read`). A language tafs cloud has no sheet words for gets no panel, never
English in its place, and the app adds no words of its own but **Save**.

- The field takes the opening, one line of at most 300 characters; the languages are tafs cloud's, the one set (or the
  first) picked. Under them, tafs cloud's own line for the language picked, drawn as it is: callers hear it after the
  opening, and nobody edits it here.
- **Save** shows once the opening or its language changed. It signs `PATCH /v1/tafs/{id}/doors/{door}` with
  `{"greeting": {"opening", "language"}}`, those exact bytes, behind the fingerprint in tafs cloud's `on_prompt` words
  (`AppModel.setDoorGreeting`); a closed prompt sends nothing. The door tafs cloud answers replaces the one shown; a
  refusal (no brand name, a language not offered yet) is shown in tafs cloud's words, and the greeting stays as it was.
- An opening with `<`, `>`, `&`, `{` or `}` (which tafs cloud refuses) is never sent: Save stays off
  (`greetingHasMarkup`), with tafs cloud's `markup` words under the field when it serves them, and nothing of the app's own
  when it doesn't.
- While a greeting is set, tafs cloud's `clear` words go back to the line's own greeting with `{"greeting": null}`, a tap,
  never signed (`clearDoorGreeting`). Without those words there's no such button. `DoorGreetingTest` and
  `DoorGreetingPanelTest` cover both.

## Allow this from now on

A held call's third answer ([allow-from-now-on.md](allow-from-now-on.md)): change the Card so calls
like this one go on their own.

- **The button** shows only once KIFF's `GET /v1/me` lists the `holds.allow` capability, which it
  sends once its `allow-draft` answers (`AppState.allowLive`; never assumed when missing). Then
  it follows KIFF's own answer on the held call, with no request (`AppState.offersAllow`): someone who
  manages Cards, on a held call KIFF marks `allowable` and whose every field read
  (`KiffMapping.held`). The app keeps no rule of its own for which holds a Card change can lift.
- **Coach's install** (`KiffMapping.install`, a held `version_install` of Coach's own agent) keeps KIFF's title
  ("Install a version") but isn't drawn as a call: no Details (its `n` and `taf` arguments) and no reason badge,
  since installing is asked every time by design, never something outside the Card. Its Install button says the rest.
  Any held `version_install` that isn't Coach's readable install (its `taf` or `n` doesn't read, Coach's agent isn't known yet, or another agent holds it) is listed with Refuse only (`needs_you.held_unreadable`), never as an ordinary
  call that Approve once could answer, which would tell Coach "approved" for a version that isn't live.
  Installing that version from anywhere else (the dial's card in a chat, Versions) answers it too (`AppModel.coachHeldInstall`),
  so it leaves Needs you and Coach doesn't ask again for a version that's live. With a Card, the Card's confirm names it and
  the one fingerprint covers both. With no Card, or a KIFF that doesn't take it with the confirm, it's approved once the
  version is live, behind a fingerprint of its own (as iOS asks after a plain-tap install). It's matched on KIFF's record of
  the call, its `taf` (tafs cloud's id) and `n` exactly, never a name, and one read only in part stays, Refuse only.
- **A tap** opens the sheet (`AllowSheet`) and posts tafs cloud's `…/holds/{exception}/allow`,
  which makes the draft. A `none` shows tafs cloud's words, with nothing to sign.
- **The sheet** shows tafs cloud's change, before and after, and KIFF's own lines for each Card that
  changes, read from KIFF's draft by the phone. Under them: what it would have done, the held
  call's switch (on by default; off, the Card changes and the call still waits), and **Round up to
  {amount}** only when the offer names `round` (the app never rounds).
- **The device signs what the person saw** (`HoldAllow.matches`): the draft is the held call's
  agent's (and, when KIFF names `from_hold`, made from this held call), retires no Card and adds
  none. Each Card it changes is one the offer names and reads exactly as that Card in force with the
  offered limit moved from `before` to `after` in the offer's unit: a per-call cap on the held
  call's action (`per_action`), or a total or count in its own window, the offer's `window` when it
  names one (`total`, `count`). A `resource` change is the held action's scope on the offer's
  `parameter` with exactly its `value` added. Every other term is the same, compared as KIFF compares
  two Cards:
  - each action, its caps, the `entity_states` and `resources` it's limited to, and its `next_steps`;
  - each total, its window (none named is `calendar_day`), its `measure` (none named is `attempts`
    for a count, `effects` for a sum), and its `per`;
  - `on_exceed`, and `valid_from` and `valid_until`, compared as instants;
  - the Card's holders (`subjects`; none named on a revision keeps the Card's, unless `subject`
    names another first holder), its `domain` and `environment` as written (without case), its
    `location` and `hold_expiry` (none, or `keep`, keeps the Card's; a duration it can't read never
    matches). A Card with `revoked_at`, in the draft or in force, never matches.

  KIFF's lines and a grant's title are words, not terms. A Card marked unchanged must read as in
  force too. Anything else, or a kind the contract doesn't name: "This change isn't what was
  offered", and no sign button. A draft that couldn't be read shows the error alone.
- **Round up** asks tafs cloud for the rounded draft and keeps the person's switch. An answer that
  comes back after its sheet closed changes nothing.
- **One signature:** the draft's confirm, behind the approval key, with the held call
  (`hold: {id, accounting_version}`) when the switch is on, so KIFF lets it go under the same
  signature. Then Needs you is read again.

## Connect again on the taf

When a connection's sign-in expired, tafs cloud puts the taf's own **Connect again** at the top of its
Setup page (`connect_again: {grant, app, title, words, done_words}`, [api.md](api.md); read leniently: a
shape this build doesn't know, or one with no connection or no button, is none). A panel
(`ConnectAgainPanel`, `views/TafPresentationViews.kt`) shows tafs cloud's `words`, and, for someone who
manages the taf, its `title` as the button. The tap signs that same connection in again
(`AppModel.connectAgain`, the path of Connect apps' Sign in again: planque's approve, the provider's
sign-in, planque's confirm), so the taf keeps its tools and its Card, with no list and no picking an app.
Once planque says it's connected, tafs cloud's `done_words` ("Gmail is connected again. Mail can use
it.") show on the taf, and its Setup page is read again. A sign-in that didn't go through says so under
the button, and Connect again stays. That line never names the connection's status: "The sign-in at Gmail didn't
finish, so nothing was connected. Try signing in again.", or "Gmail didn't open a sign-in page…", tafs cloud's own
wording for its card (Android 1.27.5; iPhone and iPad the same). The app decides nothing about whether it's needed. iPhone and iPad
do the same.

## A card this app can't draw

A card in a chat of a kind this app doesn't know (`SetupComponent.KINDS`) is no longer left out: it may wait on the person, as
an install to approve did on a build that drew nothing for it. It's kept in the thread (`TafsCloud.shown`) and, while
unanswered, drawn as a panel (`UnknownCard`): "This needs a newer tafs. Open it on another device, or update the app."
(`coach_card_other_device`), and, when the card carries `expires`, "answer by" its time (`needs_you_answer_by`, in the
account's clock). Once answered it's left out.

**"Answer by" names its day when it isn't today** (`answerByWords`, `model/AccountTime.kt`), wherever it's drawn: a held
call's line on Home, the overview and the tablet's sidebar, and this panel. On the account's today it's the time alone
("Answer by 14:05"). On any other day, in the account's zone, it's the platform's pattern for the language with the device's
clock style (`getBestDateTimePattern`, skeleton `EEEdMMM` with `Hm` or `hm`, and `y` when it falls in another year): "Answer by Sat, Dec 19, 14:05" in English,
"sam. 19 déc., 14:05" in French. A hold or a card can wait for days, and the time alone read as today's. No words of the app's
change. A card that doesn't read at all (no id, not an object) is still left out, and
the thread still reads.

## Coach's rules and the Agree

A rules notice (`type: notice`) is drawn with its title and its `text`, which holds every rule with where it's kept. Where tafs
cloud serves KIFF's rows (`cards`, or a `lines_error`), the `text` is only the lead-in, and KIFF's `card_title` (left out under a
`lines_error`), each rule's `title` and KIFF's lines for its Cards are drawn under it (`NoticeRows`). Its `lines` are data for
tafs cloud's checks and are never drawn. tafs cloud
serves a rules notice as Coach's sentence alone, with no rules, rows or lines on it: what each tool may do is KIFF's lines, on
the approval. Whether a confirm offers Agree is tafs cloud's answer, served on the confirm as `agreeable`, and it's always
`false`: the approval is the one yes. The app draws that answer and never works it out. With no answer (a tafs cloud
from before it serves `agreeable`), only a confirm that agrees to no rules and offers no `agree` is offered. Otherwise it
draws no Agree, so nothing is agreed to unseen, and says why under its question. Under rules drawn above it (`agreedNotice`):
"These rules can't be agreed to yet." (`coach.rules_not_agreeable`); under rules this phone didn't draw: "The rules didn't
come through, so there's nothing to agree to yet." (`coach.rules_not_shown`). In Coach's chat a **Try again** under it reads the thread again
(`rereadThread`, `AppModel.retryCards`), so Agree shows once tafs cloud takes it; a taf's own chat has no such read and
no Try again. A confirm tafs cloud takes, or one that offers no Agree, says nothing of missing rules. A notice Coach shows again under the same id with
other words is drawn at its new time, right above its confirm, and a question or confirm shown again later is a new showing
at its new time with the server's answer for it (`CoachWords.fold`, as the iPhone and the Mac draw them); kept at the first
one's time, the new rules were drawn far above and the confirm stood alone (30 Nov). With its rules missing, a confirm
offers no Agree but keeps "Change something", which agrees to nothing. Tests: `RulesNoticeTest`.

## A proposed phone line

When Coach proposes a phone line, tafs cloud adds its own card to Coach's chat (`phone_line`), and Home lists the line in
Needs you (`phone_lines`) while it waits, counted once. Android draws both from tafs cloud's words alone (`title`, `line`,
`open`, through `KiffMapping.visible`): no words, no card (`SetupComponent.phoneLine`, `HomePhoneLine.drawable`). The button
opens the `route` tafs cloud names (`taf/<id>/setup/starts-when`, the doors step with the notice, Connect, the Card and "Get
this number") through `AppModel.open`, so the app writes no rule of its own for where it goes, and Coach closes only once it
opened. Once the line is claimed or its offer lapsed, the card comes answered, with tafs cloud's words and no button. Only
the last four digits are ever shown. An app before this skips the card type (`SetupComponent.KINDS`).

A line is drawn only with its taf, and its row is keyed by its taf, its last four digits and its route (`HomePhoneLine.key`),
with one row per key, so two lines tafs cloud lists can never share a row.

## No internet

As `docs/chat.md` says ("No internet"), drawn on Android this way:

- **Whether the phone is online** is its default network's word (`TafsApplication.watchNetwork`, a
  `ConnectivityManager` callback, with `ACCESS_NETWORK_STATE`), given to the model as
  `AppModel.networkChanged`. It's a flow of its own (`offline`), beside the state.
- **A message sent with no internet** (`sendChat`) waits as an `AppModel.Waiting`, in memory, in
  the conversation it was written in, with the tray's files that went up already; one too long
  says so and comes back, as a send would. Back online, `sendWaiting` sends each once, in order,
  under its own message id, to the conversation it was written in, on screen or not: one in a Coach
  conversation that isn't the one open now goes to its own (`sendWaitingElsewhere`), into its
  session, as the new conversation it was to start, or to the latest, and nothing of it shows in
  the one open. One refused is a Not sent row in its own conversation, as any is. One the internet
  dropped again before it was answered waits on, first, under the same id (`waitOn`). One whose
  Coach couldn't start goes back to its own box. Don't send
  (`dontSend`) puts its words back in its box, ahead of what's there, and its files in the tray.
  Signing out, or another account, drops what waits (`NoInternetTest`).
- **On screen** (`TafChatView`): `OfflineLine` above the box, and `WaitingWords` for each one that
  waits in this conversation, with Don't send. `ApprovalGate`, which every approval is drawn in,
  draws its approval dimmed and taking no touch while offline, with the line under it
  (`LocalOffline`, `APPROVE_OFFLINE`). Settings' sign-out and Sign in again say that a waiting
  message won't be sent, with "Stay signed in" first (`ConfirmSignOut`, `NoInternetViewTest`).
- **A change of language** recreates the screen and keeps the model, so what waits stays, and goes
  in the new language: nothing is asked.

## Sign in again

A connection a taf uses that needs its owner to sign in again (planque's `needs_reconnect`) is one of Your brief's urgent
decisions (`connection`), and Needs you lists it too: Home is read with `can=reconnect` (beside `phone_line`, `HOME_CAN`),
and tafs cloud then lists `reconnects` ([api.md](api.md), Home), one per taf and app, counted in `needs_you`. Each row
(`ReconnectPanel`, `views/NeedsYouView.kt`) is tafs cloud's words alone (`title`, `line`, `sign_in`, the brief's own), drawn
only whole, with its taf (`HomeReconnect.drawable`), one per id; the sample has none.

**Sign in again**, from the row or from the brief, is `AppModel.signInAgainOnConnectApps`: Connect apps opens at once, and the
very connection tafs cloud names for the taf (`grant`, on the brief's `ref` and on the row) is signed in again there, as that
connection's own **Sign in again** on its app's sheet does (`startReconnect`: the approval sheet, which names its taf, over
Connect apps). It's never looked for on the app's row, which names one connection however many of the app's are signed out:
on 28 December two tafs on one account were signed out of Stripe, the row named the other one, and the brief's button did
nothing. planque's grants are read afresh for the tap, never a list kept from earlier, at most 15 seconds
(`SIGN_IN_AGAIN_WAIT_MS`), and it starts only while planque says that very connection needs signing in again
(`needs_reconnect`), so Sign in again never starts a new connection or another taf's. **No tap ends on nothing:**
- planque says it's signed in again already: that app's connections open, and its row says so
  (`coach.nothing_to_approve`, "Stripe is already connected. There's nothing new to approve, so nothing was approved.");
- no connection named, planque doesn't list it as that app's, or its read failed or was slow: that app's connections open
  (`AppModel.connectionsToOpen`, as soon as Connect apps lists the app), the signed-out ones first, each with its own
  **Sign in again**, and the sheet says why when it can't list them;
- no app named at all, or the sample: Connect apps opens as it is.

A second tap replaces the wait, and closing Connect apps ends it (`endConnectAppsSignIn`), so nothing opens later over another
screen. Nothing is answered, signed or sent from the brief or Needs you: the sheet asks for the approval as Connect apps always
does (`ReconnectTest`).

## Coach waiting

A Coach chat paused on a card its person answers (an approval, a sign-in, questions) is in **Needs
you** ([api.md](api.md#coach-waiting)): Home's `coach_waiting`, after the steps, each a panel
(`CoachWaitingPanel`, `views/YourStepViews.kt`) with tafs cloud's line ("Coach is waiting for your
approval.") and its **Open Coach** button, which opens Coach on that chat (`AppModel.openWaitingCoach`),
where the card is answered; someone who can't use Coach reads the line alone. tafs cloud counts each in `needs_you`, so Home never says "Nothing needs
you." while Coach waits. The app decides nothing about it; a row with no chat or no line isn't drawn.
Home is read when a chat's stream ends, and when it closes with no end line after its last live line said
`waiting_for_you` (`AppModel.stillWaitsOnYou`), so the row and the badge come while Coach's chat is still open
(Android 1.27.6, as iPhone and iPad). Home is read again too when a Coach card is answered and when a row is opened, so
a row whose chat was answered or ended goes once tafs cloud says so. The tab's badge leaves out the chat that's on
screen (`needsYouBadge`): only the app knows what's on screen, so that's the app's; the count is tafs cloud's.

**Set aside** is "not now", never an approval, and only signed in (not the sample). After it, Needs you says where the chat
went, in tafs cloud's words (`words.done`: "Set aside. You'll find it in Previous conversations."), until Coach opens
(Android 1.27.7). A chat set aside is no longer the one
Coach shows: Coach starts a new conversation, so a new job never goes on in the ended session (Android 1.27.1). Opening
Coach with no chat chosen skips a chat tafs cloud marks `set_aside` (set aside on any device, or before a relaunch): the
newest of the rest, or a new conversation when every one was set aside. **Ask Coach** in Connect apps always starts a new
conversation (Android 1.27.3); on an app's row it writes "Help me connect {app} for a taf." in the box, nothing sent
(`askCoachToConnect`, `connect.apps.ask_coach_first_message`), and the sheet says once above the rows why apps connect through
Coach (`connect.apps.why_through_coach`). Set aside, its swipe and Set all aside carry the confirm mark: Coach driving the app never
sets a chat aside (docs/drive.md, Android 1.27.4). One request goes per chat at a
time (Android 1.26.1): a swipe fires once per gesture, and a chat already being set aside isn't asked again until
tafs cloud answers.
- **One chat:** a row whose `words.set_aside` tafs cloud sends can be swiped away either way, and has
  a button with the same words, so a swipe isn't the only way. Either one calls
  `POST /v1/home/coach-waiting/{session}/set-aside` (`AppModel.setAsideCoach`), with the signed read
  of this phone's connections, so tafs cloud can withdraw a connection that chat asked for.
- **Every chat:** with two or more rows and Home's `coach_waiting_clear`, its **Set all aside** sits
  above them. It asks once, in tafs cloud's words (the title names the count), then calls
  `POST /v1/home/coach-waiting/set-aside`.
- **After:** the row goes once tafs cloud answers, and Home is read again for its count. A refusal
  says why (`ErrorWords`) and keeps the rows. A row being set aside isn't drawn while tafs cloud is asked
  (`coachWaitingShown`), so one full swipe takes on the first try; a refusal brings it back (Android 1.27.6).

iPhone and iPad do the same ([ios-app.md](ios-app.md#coach-waiting)).

## Your step

A step a taf may never take itself, such as approving a bank transfer, is handed to its owner
([api.md](api.md#your-step)). Signed in, Home's `your_steps` come first in **Needs you**, newest
first, each a panel (`YourStepPanel`, `views/YourStepViews.kt`) in tafs cloud's words: its title and
the taf's name, what to do, and why. Needs you counts each once, as tafs cloud does.

- **Open in {vendor}** shows only for an https `link` whose own host is tafs cloud's `link_host`,
  with `words.open` (`YourStep.open`, as iOS's `openLink`). It opens the browser on that link, and
  the host shows under the button, so the line names where it really goes. A link with no host apart,
  another host, or plain http shows the words with no button, as does one tafs cloud left out.
- **Done** and **Skip it** are for those who answer holds (`canAnswerHolds`). Each reads the hand-off
  from KIFF (`GET /v1/me/handoffs/{id}`) for its version, signs KIFF's `kiff.handoff.v1` (tenant,
  hand-off, `done` or `skipped`, version, signed_at) with the **device key** (the signing key KIFF
  binds to the session), after the screen lock, as a refusal is signed. It's never the approval key
  and never needs a fingerprint, since answering grants nothing. It then sends it to KIFF
  (`POST /v1/me/handoffs/{id}/answer`, `AppModel.answerYourStep`). KIFF tells the taf's run. The
  prompt reads tafs cloud's words: "Done · {what}".
- **A step KIFF no longer waits on** (answered elsewhere, or past its week) isn't signed: the app
  says so and drops it. A refusal from KIFF keeps the step and says why.
- **Its alerts** open the taf. A step's alert is tagged by its hand-off, so its reminder replaces its
  first alert and no other, once tafs cloud passes `handoff` on to Android.
- **The vector:** `YourStepTest` pins KIFF's `kiff.handoff.v1` message and its sha256, and checks
  KIFF's vector signature verifies with the key derived from its seed, and for no other answer,
  hand-off, account or version.
- **Where it was asked:** when tafs cloud names the chat (`your_steps[].session`, read leniently: only
  text counts), the panel says "Asked in {taf}'s chat", and **Done** goes back there (next section).
  Skip stays on Needs you.

## Back to the chat that asked

An approval made on **Needs you** opens the chat that asked, at the request
(`design/approve-back-to-chat-mockup`), as the iPhone and the Mac do:

- **A held call:** tafs cloud names the chat when the run goes on (`chat: {taf, session}` on
  `holds/{id}/continue`, read leniently into `AskingChat`: missing, empty or of another shape is
  none). Only the held call's own taf's chat, or Coach's (`setup`), opens (`AppModel.backTo`);
  another taf's chat never does. **Approve once** and **Extra room** go back; a refusal, a failure, or
  no chat named stays on Needs you. Approved on the chat's own card, nothing moves: only Needs you
  and the brief's holds pass `back = true` to `AppModel.answer`.
- **A step:** **Done** goes back to the chat it was asked in, when tafs cloud named one.
- **Where it opens:** a taf's page on its chat (the `chat:` destination, `AlertPayload.chat`), or
  Coach on that chat for someone who may use Coach. A taf this phone doesn't list opens nothing.
- **"{n} more need you"** (`MoreNeedYouPill`): at that chat's top, once, while others wait. A tap
  opens Needs you; it goes when tapped or when the chat closes. Its count is a `StateFlow` beside
  `AppState`, which is at its size limit.
- **Tests:** `BackToChatTest`: the chat opened, a refusal, the chat's own card, another taf's chat
  and four shapes of none, Done and Skip, `backTo`, and the step's `session`.

## What this taf may do, as lines

When KIFF serves a draft with `category_lines` (design/card-lines.md; kiff/cloud's `reference-agent-drafts`; a top-level
`lines` is no longer read, as KIFF no longer sends it), every place that shows
the draft draws those in place of its Cards' own lines (`DraftCardsView`, `DraftLinesView`): the groups in a fixed order,
Goes ahead, Asks you first, Hands to you, Can't (the shared `may_do.*` words), a group with no line left out, and each line in
KIFF's words. **It's the owner's shorter card** (`DraftLine.layout`, as the iPhone's `layout()`): on top, each line KIFF doesn't
mark `folded`, and a line that buys term by term (its `terms`, read only where their words joined with " · " are the line's),
its folded terms left out; under Details, on the same card before the yes and closed until opened, every folded line and term
word for word, then the names of the categories drawn on top, once each and none of what it can't do (`card.category.<id>`,
`CardLineWords`). Only `fills_in` folds among a line's terms: a figure, a total, a way to pay, the shops, the address, whom
the order names and what asks stay on top whatever KIFF marks. Were every line folded, none is; a line whose every term folds
is drawn whole. A mark or terms of another shape are none, and the line stays on top whole. Nothing signed is left out. Each line's words (and its door) lose their direction characters as
they're read (`KiffMapping.visible`, as every signing screen reads KIFF's lines), so a served line can't reorder an amount or a
payee. The lines are read all or nothing (`DraftLines`): a line in a group this build doesn't know, with no words (or none
left once direction characters are out), or not an object, and the draft is drawn from its Cards as before, never with a line
(a Can't) missing. With lines, Coach's approval draws no row per tool under them (`AgentDraft.asksToolKinds` gates every
`ToolKindsSection`). The groups stay in every view: a folded or signed approval draws each group's heading over its lines
(`DraftLinesFolded`), and Setup's shape, the Card the fingerprint signs, reads them group by group, each under its heading
(`AgentDraft.readLines`), so a Can't line never reads as a permission. The approval signs the draft's version as before; the lines are part of it, so the
app adds nothing to what's signed.

## What this taf may do, by kind

Coach's setup approval draws, under KIFF's drafted Card, each tool of the job grouped by the kind it signs
(`design/coach-tool-kinds.md` §2; `ToolKindsSection`, `model/ToolKinds.kt`): reads (always allowed) and changes (on their
own, for this job). Each row says what KIFF does with its calls on its Card, as KIFF serves it on the grant (`gate`, from
kiff/cloud `handlers/card_gate.go`), never worked out on the phone and never from its kind alone (`ToolKinds.rule`): `none`
draws the kind's own rule (reads, changes); `closed` **closed**; `asks` **asks you every time** for money, **asks you each
time** otherwise; `limits` **open, within the Card's limits**, or `opened_guard_limit` when its only count is KIFF's own daily
safety limit (`gate_limit: guard`); `open` `opened_no_limit`. With `gate_when`, KIFF's own words for the values an opening holds
for, the rule sits inside `rule_when` ("when {when}: {rule}; otherwise closed"). With `gate_why: access` and a `gate_else`, the
row is headed by what the tool's other calls get, in their own group (a tool whose other calls go as they come, `gate_else:
none`, reads as a change, whatever its class), and the one line under it says the calls that can give someone access ask
(`access_asks`) or are closed (`access_closed`): a new sheet reads "changes", with its one ask beneath (`ToolKinds.headGate`,
`headKind`, `accessLines`). Two tools headed alike whose access calls differ, one asking and one closed, are two groups, each with its own line: the row's own gate is in the group's key (`ToolKinds.groups`, `ToolKindsTest`), so the card a person signs never draws one tool's line for the other. When every call can give someone access, `access_every` alone. Under a gate KIFF can't say yet, or
one this app doesn't know, the row reads not known and only the other calls' line is drawn (`access_else`), never a softer one. A `gate_why` other than `access` says the gate
covers only some calls in a way not drawn here, so the row reads not known. A gate
KIFF can't say yet (`unknown`), or none served, or one of a value or shape this app doesn't know, or `none` on a kind
stricter than a change (a signed kind below KIFF's floor drawn at its class), reads **? not known**, never a
softer line, and says why (`unknown_why_hands_out`, `unknown_why_gate_missing`); a tool KIFF doesn't know says why by its gate
(`unknown_why`, `unknown_why_write`, `unknown_why_closed_write`). Every app draws the same, from the shared
`vectors/card-gate.json`, which `ToolKindsTest` reads case by case. A heading never holds two rules: rows group by kind and by
everything KIFF serves for them, so a refund that asks and a lookup that's closed are two headings (the Refunds desk's Card of
14 Dec drew both as "asks you every time", and KIFF refused the lookup). **After a pick, the rows' gates follow the picked
read** (`ToolKinds.withGatesOf`): once KIFF's Cards are read for exactly the person's current picks, the sheet draws that read's
lines above the rows, so each row's `gate`, `gate_when`, `gate_why`, `gate_else` and `gate_limit` come from that read's grant for
the same action, never from the unpicked one. The kind, its choices and the signed "you said it only reads" stay as drafted, so
a pick can be changed or taken back. On 14 Dec a tool KIFF doesn't know, picked "It only reads", showed the picked lines beside the
unpicked **closed**, while KIFF served `unknown` for that pick (`ToolKindsTest.afterAPickEachRowsGateIsThePickedReadsNeverTheUnpickedOnes`).
Rows come from the drafted grants' `tool_class`, `kind`, `kind_floor` and `kind_known`, read leniently (text only; a
grant with no class isn't drawn). The kinds a row offers are KIFF's `kind_choices` for the grant, in its order
(`ToolKinds.choices`), never worked out here: with none served, or one with a kind the app doesn't know, the row offers no
change. A row is **? guessed** when `kind_floor` is below its class, **✓ known** only when KIFF
sends `kind_known: true`, and unmarked otherwise; a tool KIFF marks `kind_unknown` reads **? not known**, saying "{app} marks
it as read-only: if it only reads, you can say so" only on a read floor whose drafted kind is above a read
(`ToolKindRow.mayBeSaidToRead`) on a card that may still change, and "it asks you each time" otherwise, a confirmed
draft's card included; a tap on a mark says why. A Card that already signs
the tool a read offers no "It only reads" pick, since saying it again would change nothing: its why is the change's, and
the read choice is drawn as "Reads". **Already signed "only reads":** where KIFF serves `gate_from: person_read` beside a
`limits` gate for every call (no `gate_why`), the row says **you said it only reads** in place of "not known", with no
why and nothing to pick or take back (`ToolKindRow.saidReads`). It sits under its class, never under Reads: KIFF
classes the tool by its class, and only the person's word makes it count as a read. It's read from that mark alone, never from `kind` and
`kind_from`: with no mark, or a mark beside any other gate or a value this app doesn't know, the row is drawn as its gate
says (`ToolKindsTest.kiffsSaidReadsMarkIsDrawnOnlyBesideALimitsGateForEveryCall`,
`itOnlyReadsIsOfferedOnlyWhereTheDraftedKindIsAboveARead`). A signed `kind` below `kind_floor`, which KIFF refuses, is drawn
at the tool's class. The kinds a person may pick run from
`kind_floor` up, never into money; on a read floor (a tool KIFF doesn't know that its app marks read-only), "it only
reads" or the tool's own class and stricter, never a change, which KIFF refuses there. **The change sheet** (no
switch: on since Android 190): a tap on a row that may change shows its kinds, the drafted one marked. A read-floor row (a tool KIFF
doesn't know whose app marks it read-only) starts open while it's unpicked on a card that may still change, so its why and
"It only reads" show before any tap, with the drafted kind still chosen until the person picks; a tap closes it
(`ReadPickOpenTest`). A pick stays in the row's drafted
group with "you changed it" or "you said it only reads" (no ✓, never under "Reads · always allowed"), and "? {n} tools KIFF
doesn't know" sits at the top. Each pick reads the draft again with the picks written in (`KiffClient.draftPicked`,
`?kind=<action>:<kind>`), and the approval draws KIFF's Cards from that read, its "You said…" lines included, under the line
"KIFF doesn't know {tool}. You're saying it only reads…" for each such pick. The setup confirm carries `kinds` and each Card's
`kinds_said` from that read, under the same fingerprint (`AppModel.kindsToConfirm`); with picks but no read for exactly them,
or a read without the digests, it refuses before the fingerprint and asks to read the Card again. A pick the draft as read now
doesn't serve (its grant's `kind_choices` no longer lists it, though the id and version are the same) is refused too, as on the
computers (`servedPicks`): that pick and its preview are dropped, so the card draws what's offered now and nothing is signed
unshown. Picks are kept by draft id and version, so a changed Card asks again, and go at sign-out. `ToolKindsTest` and
`KindConfirmTest` pin it.

**Setup's reads asked again** (planque's re-ask on a connection already signed in, `Grant.setupReadsAsk`: every Setup read on it,
in KIFF's names, and the digest the owner signs). Coach's approval for that connected grant, with no draft, draws Setup's read
Card from KIFF's `GET /v1/me/setup-reads/preview?grant=…&tool=…` (`KiffClient.setupReadsPreview`, `AppModel.loadReask`), read as
a one-Card draft keyed `reask:<grant>@<digest>`, so a new re-ask asks again, and the same kinds section and change sheet as a
draft: "It only reads" only where KIFF's answer gives a tool `kind_floor: read` above its class. A pick reads the preview again
with `kind=<tool>:read`. The card's Approve asks tafs cloud as any approval card does, with `shown_digest` the re-ask's digest
and no draft; tafs cloud answers its `connect` step at that digest (`tafs.connect.v1|<tenant>|<grant>|<digest>`, planque's body
`{digest}`), which the phone checks as it checks every step (`AppModel.approveCoach`). Before anything is signed, the phone refuses
when Setup's read Card isn't read at that digest or a pick has no preview read for exactly it. It then sends planque's
`POST …/grants/{grant}/approve` itself, with `{"digest", "kinds"?, "kinds_said"?}` and nothing else (`PlanqueClient.approveReask`),
signed as a `planque.request.v1` by the approval key behind its own fingerprint (`signCritical`, the message built inside it: no
demo signature on a debug phone with no lock),
with or without picks, whatever key tafs cloud's hint names: never the device's signing key, never a tap inside a window.
Connect apps reaches the same through `AppModel.connect`. planque sends the body on to KIFF, which alone judges the kinds; a
refusal reads "{app} is connected: the reads Coach makes while it sets up weren't approved again." `SetupReadsReaskTest`,
`SetupReadsReaskModelTest` and `PlanqueTest`'s re-ask cases pin it.

## A taf's question

A taf that can't go on without a word or a choice from the person its run acts for asks with kiff/agents'
`ask_owner` card, and its run waits on it in its chat for a day at most ([chat.md](chat.md#a-tafs-question)). Every
taf has it. The app decides nothing about it.

- **In the taf's chat:** `ask_owner` is a card kind the thread keeps (`SetupComponent.KINDS`; a kind left out never reaches
  the chat), and one of the taf's own (`isTafCard`, `ASK_OWNER`), drawn by `AskOwnerCard`
  (`views/CoachViews.kt`): the taf's own words, then one button per choice, each the taf's own label. A choice
  answers it through the card answer route with the question's own chat (`AppModel.answerCard`, its `session`), so
  kiff/agents takes it only from there. With no choices it's the question alone: a message typed in that chat is the
  answer. Answered, it shows the answer and no buttons. It's words, never an approval: nothing is signed.
- **In Needs you:** Home's `replies_waiting` (docs/api.md, A taf's question), newest first, one per run, each a panel
  (`ReplyWaitingPanel`, `views/NeedsYouView.kt`) with tafs cloud's `words.line` and `words.open`. Open opens the taf
  on Chat (`openChat`), whatever section its screen kept from the last visit. A row with no taf, run, chat or words is left out, and a second for the same run too
  (`EachReplyWaiting`). A question alone still waits on the person, so Needs you never says nothing does.
- **Its own state:** the list is a `StateFlow` of its own (`AppModel.repliesWaiting`), as `refusals` is, since AppState
  is at the JVM's class-size limit. It's set with each Home read and emptied on a sign-out or an account switch.
- **Tests:** `TafQuestionTest` (Home's rows and the ones left out, a row with no taf among them; a sign-out and an account
  switch empty them; which cards a taf's chat draws), `ChatKiffTest` (a choice goes to the taf's route with the question's
  own chat, never Coach's and never as a message) and `TafQuestionCardTest` (a choice answers as `ask_owner`; an answered card has no buttons; a question with no
  choices; the Needs-you row, its Open, and no "nothing waits" while it's there) and `TafQuestionOpensChatTest` (Open lands
  on Chat after the screen was left on Activity). Each guard has a planted fault its
  test catches: `ask_owner` left out of `isTafCard`; a row with no chat kept; a choice sent as a `confirm`; the empty
  line drawn beside a question; a sign-out, or an account switch, that keeps the last account's rows; the taf id dropped from the row filter; a choice
  sent without its chat; `ask_owner` left out of the kinds the thread keeps; an `openChat` that leaves the section kept.

## A question that ran out

As drawn in `design/a-question-that-ran-out-mockup` (the owner's yes of 29 December). Home is asked with `can=ran_out`
(`HOME_CAN`), and its `ran_out` list ([api.md](api.md#ran-out)) is kept apart from AppState (`AppModel.ranOut`), set with each
Home read and emptied on a sign-out or an account switch. With `ran_out_unread` what was shown stays. Each row is read on its own
(`EachRanOut`): one with no id, taf, title or either time is left out, never the rest, and one per hold.

- **Where it's drawn:** in its taf's chat only (`RanOutCard`, `views/TafChatView.kt`), never in Needs you, and counted nowhere:
  "Not answered in time", its title with KIFF's amount, the taf's words for what it was for, "Nothing was paid." for a call that
  moved money or else "Nothing was done.", when it was asked and when it ran out.
- **Do it now** (`…/holds/{hold}/again`) has the taf start again with that one piece of work and ask anew, and the chat is read
  again; **Leave it** (`…/leave`). Neither is signed and neither answers the old question. Either takes it away; so does
  `ran_out_over`. Any other refusal is said on its card, in tafs cloud's words.
- **Tests:** `RanOutTest` (tafs cloud's `contracts/home-ran-out.json` read whole; a row that isn't whole left out alone; the
  card's lines and both buttons; Leave it's route; `ran_out_over` and another refusal; unread keeps what was shown) and
  `RefreshTest` (Home asks with `ran_out`).

## A newer version

When Play's track has a newer tafs, Home says so in one line under the account's name, with one button
(`push/AppUpdates.kt`, Play's flexible in-app update): **Update** opens Play's own confirmation and downloads it in the
background, the line says it's downloading, then **Restart** installs it and opens tafs again. Play is asked each
time the app comes to the front; it decides what's newer and installs it, and the app decides no version. A build Play
didn't install (a debug build, an emulator without Play) is never offered one. **Restart** shows only while Play says the
update is still there (`UPDATE_AVAILABLE`, or one already under way, with the download finished): a "downloaded" left over
from an update Play no longer has offers nothing. When Restart can't install (nothing downloaded, Play's -7, or Play already
up to date), the line follows Play's answer again, so it never stays on a Restart that does nothing. Test it on the internal
track: install an older build from the track, publish a newer one, open tafs.

## Alerts

In Account (Settings), **Alerts** shows how each kind looks on the lock screen (a hold, with
sound; an answer, silent), each marked **Example** so no one looks for that taf, then **Alerts on this phone**, **Sound** (for a hold or a halt only)
and the line under them. **What alerts you** is read only, at the levels `push/Alerts.kt` uses: a
taf needs you and every taf halted, with sound, always; a taf answered someone, silent, for the
tafs whose results include our phones (`Taf.results` has `app`; "N tafs ›" lists them); a reply
wasn't sent, silent. Whatever the kind, a locked phone or watch shows only **A taf needs you** until it's unlocked; the examples here are what it shows unlocked.

**A credits warning's button** (tafs#2793): the warning at 80% and 100% of a period's credits opens Plan & usage as before,
and, when tafs cloud sends `action_open` (`packs` on Solo, `limit` on Company) with `action_label` in the person's language, it
gets that one button: **Add a pack** opens Plan & usage with its packs brought into view, **Raise the limit** opens it at the
top, where Raise the limit is. Nothing is bought or raised from the notification; buying and raising ask as they always do. No
label, a place the app doesn't know, or an alert that doesn't open Plan & usage: no button (`Alert.Action`,
`AlertPayload.usageAt`; `CreditsActionExportTest`).

**Plan & usage's export** (tafs#2793): under Credits, tafs cloud's `export` from `GET /v1/usage/credits` draws its heading and a
row per period (this one, the one before), in its words. tafs cloud sends it only to whoever manages billing, so no one else sees
a row it would refuse. A tap asks `GET /v1/usage/credits.csv?period=…` with the person's session and offers the file through the
share sheet (FileProvider, the app's cache, replaced each time). The file keeps tafs cloud's name only when it reads as
`tafs-credits-<day>.csv`, never as a path; a body that isn't `text/csv` is never shared, and a refusal is said under the rows in
tafs cloud's words (`AppModel.exportCredits`; `CreditsActionExportTest`, `CreditsExportRowsTest`). iPhone and iPad follow.

**Turning alerts on** (`AppModel.turnOnAlerts`) asks for the phone's notification permission, then points the account's KIFF
alert target at tafs cloud: a setup call signed with this phone's device key, never the approval key, so there's no
fingerprint (Android 1.27.2; before, one signed a message nothing sent or checked). As on iPhone and iPad.

**KIFF's alert target without phone alerts** (`AppModel.keepKiffAlerts`, as iPhone's `keepKIFFAlerts`): after a step the owner
has just confirmed (Coach's Start, a connection's Cards, tools or a key with their Cards, an approval card's Cards, a version's
Card at install), the app asks tafs cloud whether it keeps KIFF's alert target (`GET /v1/alerts`). Kept, or an answer that can't
be read, does nothing; none kept registers one (the same setup call, device key, no prompt) and hands it to tafs cloud
(`POST /v1/alerts`), so a paused run hears the owner's answer even when no phone turned alerts on. Best effort: it never fails
the step it follows, not even when this phone can't keep the hand-off (it still goes to tafs cloud), and what doesn't finish is
done at the next one.

**When Android no longer asks** (the permission was declined before), Turn on alerts shows **Turn on alerts for tafs**: why it
matters ("…so approvals and answers reach you, on this phone and on your watch. Your watch gets its updates either way.") and
**Open notification settings**, which opens Android's notification settings for tafs itself
(`ACTION_APP_NOTIFICATION_SETTINGS`), or Not now. Back in the app (`onResume`, `AppModel.recheckAlerts`), notifications allowed
now turn alerts on with no other tap ("Alerts are on."); still off, it says so once ("Alerts are still off."). Before Android
146 it was a bare "Not done · Allow notifications for tafs in Settings, then try again.", and the owner had to hunt for the
switch (`AlertsPromptTest`).

**"Your watch is using tafs"**, once per phone (`tafs.watch-alerts-offered`): the first time a watch uses tafs on a phone whose
notifications are off, the same way to Settings, or Not now. It never shows again on that phone. The watch's own updates don't
depend on it: a phone that serves a watch takes its background pushes with alerts off ([watch-wear.md](watch-wear.md), Delivery).

## Haptics

The same rule as on iPhone and iPad (`design/Haptics.kt`):

- **A light tap on every button press,** from the shared buttons (`PrimaryButton`, `OutlineButton`), so every new button
  gets it. Also on the bottom bar (Account and each tab) and every row of a tablet's sidebar, Coach's button, a segment changed in a segmented control
  (a taf's Chat, Activity, Card and Setup), a Coach chat swiped aside, and Set all aside (Android 1.27.0). Home's calendar
  icon and everything tapped in the calendar (days, weeks, the chevrons, Choose a date, a taf's slot) tap too, through
  `Modifier.tapping`, the shared tappable for anything that isn't a button (Android 1.27.6). Since Android 1.27.7 every
  tappable does: rows, chips, links and the halt chip, and a unit test fails on a raw `clickable` outside the design
  components (`HapticsTapTest`).
- **A success tick** when a send goes through (`deliverChat`), a held call's answer goes through (`answer`), tafs cloud
  approves Coach's approval card, or a Coach chat is set aside (`setAsideCoach`).
- **A warning tick** when one of those is refused or fails. Only the outcome of something the person did, never a background
  read.
- **A step tick** on a selector's stops: the theme picker and the jobs' category chips.
- **Settings › Haptics** turns all of it off, on this phone (`tafs.display`, `haptics`). It's on until turned off.
- **The phone's own touch setting decides.** On Android 13+, each kind plays as a predefined effect marked as touch
  (`USAGE_TOUCH`, `VIBRATE`, a normal permission): the phone's touch intensity decides, and off there is still off. Some
  phones keep the standard touch feedback switch off and use a slider of their own (ColorOS), and Android 15 reports the
  platform's feedback (`performHapticFeedback`) as played even when that switch drops it, so it's used only before 13 or
  with no vibrator (Android 1.27.4). The first time a launch's feedback plays nothing at all, that's written to the
  diagnostics, so "nothing vibrates" can be told apart from a tap the app never asked for.

## Dark

The app follows the phone's dark setting (`TafsTheme`, `Theme.dark`): every colour in `Theme` has
its dark value, the owner-reviewed warm near-black (background `141311`, panels `1F1E1B` and
`2A2824`, ink `F2EFE9`) with brighter green, amber and red, each 4.5:1 or more on the dark
surfaces. Text on a status fill uses the panel's colour, so it stays readable either way; taf
colours and the Card keep white text.

**Edge to edge, without deprecated calls.** The app draws behind the status and navigation bars
on every Android version, and the bars' icons follow the app's own Light, Dark or System from the
first frame (`MainActivity`, then `TafsTheme`). It doesn't use androidx.activity's
`enableEdgeToEdge`, which calls the window's bar colours (`setStatusBarColor`,
`setNavigationBarColor`) and the short-edges cutout mode, all deprecated from Android 15 and
flagged by Google Play. Below Android 15, the theme makes the bars transparent and uses the cutout
area (`values/themes.xml`, `values-v31`). From Android 15, which draws edge to edge on its own,
the theme sets no bar colours (`values-v35`). `EdgeToEdgeSourceTest` fails if the app's code calls
any of them again; `EdgeToEdgeTest` checks that the app draws behind the bars, with the icons'
shade per theme.

<p>
  <img src="screenshots/android/edge-to-edge-light.png" width="180" alt="Home in light, drawn behind the status and navigation bars, with dark icons">
  <img src="screenshots/android/edge-to-edge-dark.png" width="180" alt="Home in dark, drawn behind the bars, with light icons">
</p>

## Connect apps

Settings › **Connect apps** (`ConnectAppsSheet`), as [coach.md](coach.md#connect-apps) says.

**It opens at full height** from the first frame, saying "Loading…" where the list goes until tafs cloud's list is read,
never as a small sheet that grows once the list comes (Android 1.27.11).

**One row per app** (tafs cloud's `app`, `route` and `routes`, docs/api.md › Connect apps): when planque lists two routes
to one app, our own registered app and the managed sign-in, tafs cloud sends one row, whose fields are the chosen route's, so
Connect starts that route. The phone keeps one row per app across pages: **Show more** merges a later page's row for an app into
the earlier one, as the iPhone does: the earlier row stays when it's the account's own and the later one isn't, else the later
one takes its place, and the row keeps every route both pages listed (`mergedConnectApps`), so a connection made by the
route page 2 doesn't show is still listed under it. Apps new to the list go under it; a row from a tafs cloud before it is kept by its
`entry`. A row's connections are those of any of its routes, by entry or grant (`connectionsOf`), so a connection made through
the route not chosen is still listed, and can be disconnected.

**The ways' state** (docs/api.md, "The two ways"): when tafs cloud says the cloud browser isn't offered on the account
(`available: false`), its card draws tafs cloud's `words.reason` where Connect would be; when no Chrome is paired
(`paired: false`), the Chrome card reads "Pair a Chrome" and opens Account › Chrome, only where the account offers Chromes (planque lists them; `pairChromeIfOffered`), as the iPhone does. That card carries the confirm mark, since
pairing is the person's own touch. When tafs cloud leaves `paired` out (it couldn't read the pairing, or it's a tafs cloud
before it), the card offers pairing only where planque's own list was read and holds no Chrome (planque keeps the pairings, so
that's no guess); with a Chrome in the list, or no list, it offers none. When planque's list couldn't be read, the Chrome card
says why (`chromesError`, "Your Chromes couldn't be read: …") with Try again, which opens Account › Chrome to read it again, and
Settings keeps its Chrome row, so the card is never left with nothing to say (as the Mac's, `b-da-chrome-card-dead-end`). A
planque that doesn't offer Chromes (404) clears that why. With neither field sent, the cards are as before.

**The list, as on iPhone and iPad** (Android 1.20.3):
- **Yours, then Discover.** The account's own apps (connected, signed in, or to sign in again) come first under **Yours**,
  with **Connected ✓**. The rest of the catalog follows under **Discover**. Within each list, tafs cloud's order is kept.
- **Each row has two lines:** the app's name, then tafs cloud's `line` as sent ("Sign in · Connected · Used by Refunds").
  The name is tafs cloud's `name` ("GitHub"), with its `subtitle` under it when sent ("Issues: reads, and drafts from
  notes"); a tafs cloud from before `name` leaves `title` (`ConnectApps.App.displayName`, Android 1.27.7, as iPhone and iPad).
  - Without `line`, the same shared words are put together here: how it connects (`method`, else `how`: **Sign in** or
    **With a key**), `whose` as sent, where it stands (**Connected**, or **Sign in again**), and, for an app that's
    yours, **Used by** the tafs that use it, as a list in the app's language. iPhone and iPad put it together the same way.
  - "Used by" is tafs cloud's `used_by` when sent, else this phone's own read of its connections, by taf (`usedBy`).
- **The trailing button is compact:** **Connect**, or for one signed in, **Signed in · choose its actions**.
  **An app to sign in again has one thing to tap, its row** (28 Dec, with two tafs signed out of Stripe): its
  **Sign in again** says what it needs and is no button of its own, and the row opens its connections, those that need their
  person first, each with its own **Sign in again** that names its taf (`ConnectAppsSignInAgainTest`). tafs cloud's row names
  one connection however many are signed out, so a button on the row couldn't know which. Nothing starts from the row, and
  **Connect for another taf** waits until the app is signed in again.
  With no taf yet, an app to connect offers **Ask Coach** instead, which opens Coach, where a taf is made; "Make a taf first"
  sits above Discover only, never above Yours (Android 1.27.1).
  A connected app opens its connections, each with Disconnect, from anywhere on its row (Android 1.27.1; before, only its
  "Connected" label). So does an app tafs cloud doesn't mark connected whose connection the phone holds, such as a sign-in
  kept after its card was declined (`listed`): it gives no taf any access and the app stays where tafs cloud puts it, but
  only that sheet can end it (`opensConnections`). The note on what removing access takes shows only when a taf uses one of them. Its tap always answers (Android 1.26.1): with none of its
  connections on this phone, planque's connections are read again first (`refreshConnections`), and if there are still
  none, the sheet says why: the read's failure (`connectionsError`, kept in words and written to the diagnostics), or
  that connecting isn't set up from this phone. A sheet emptied by removing its app's last connection closes instead,
  never "The apps couldn't be read." over a list that's simply empty now; a failed read still says why (Android 1.27.6).

**An app's connections, as planque describes them** (Android 1.25.0, planque's `title`, `used_by`,
`health` and `actions` on each grant; `Grant.health`, `Grant.actions`, read leniently). A connected app
opens its connections, under each taf's name:
- **Each row** is planque's `title` ("Gmail · name@example.com"), then **Used by** its `used_by`, then its
  `health.words` ("Gmail's sign-in expired on 14 Nov"), amber when not `ok`. No id, and no button beside
  it (`DescribedConnectionRow`).
- **A tap opens its detail first:** its health, which of the owner's Chromes it runs in for one there ("In Work Mac",
  `chrome.held_in` with planque's `chrome_name`, `connectionChromeLine`; nothing for planque's hosted browser or any other
  connection, as iOS), the tafs that depend on it, then only the `actions`
  planque sent, in its order: `approve` is Sign in again on itself (`reconnect`), `key` a new key, and
  `delete` the signed removal, and `chrome` ("Use another Chrome", planque's `use_another_chrome`, "Your Chrome" 2): the
  account's other paired Chromes by name (`chromesToMoveTo`). One tapped moves the connection: the sites this phone signed for
  it on its Chrome now, checked with its approval key (`ChromePairing.signedSites`, never planque's list as given), are signed
  for the new Chrome behind one fingerprint naming it (`chrome.switch_prompt`), and `PUT …/grants/{id}/chrome` sends that
  signature (`AppModel.switchChrome`). A list planque widened, a signature for another Chrome or grant, or a connection carried from
  an earlier Chrome (no signature of its own), signs nothing: the line is "{Move this connection to name} didn't go through"
  with the request-mismatch words (`common.didnt_go_through`, `PlanqueError.DigestMismatch`), and nothing is sent. planque offers the action only where it would move it, so the app keeps no status rule. An action whose `how` this build doesn't know isn't drawn, so a leftover
  shows only planque's **Remove unfinished connection**, never Sign in again.
- **A removal asks once more,** with planque's `stops` ("Unanswered customer emails will stop using
  Gmail."), and only then the fingerprint. Remove is never beside a row.
- Every request to planque says the person's time zone (`X-Time-Zone`), so the times in its words are
  theirs.
- A planque from before it sends no `actions`, and the row is the app's own, as below, until it does. A row needs
  both `health.words` and `actions` to be planque's (`Grant.rowFromPlanque`, as iPhone and iPad read it, Android
  1.30.1): a request nobody answered, sent with no health, is the app's own row with its **Cancel**.
- **planque's refusals in its own words:** any refusal that carries planque's `words` (a sign-in again
  to another account than the connection's, say) shows those words as sent (`PlanqueError.Server.words`,
  `ErrorWords.of`), never a line of the app's over them. "It changed in the meantime" is kept for a
  409 with no words. planque's `error` stays the reason, for the code.

tafs cloud's list, searched as the owner types, and **Connect** opens the approval as a sheet
over the list (`ConnectApprovalSheet`). **Which taf is this for?** is asked first, even with one taf
(`connectFor`, Android 1.30.1; before, the only taf was taken without asking), in a dialog over the list wherever
Connect was tapped, as on iPhone and iPad. `AppModel.startConnectApp` starts nothing without a taf named.
It lists only the tafs tafs cloud's `needed_by` names for that app (`tafsFor`, matched by tafs cloud id, Android 1.31.0), still
asked with one; an app no taf needs reads **Ask Coach** in place of Connect. A tafs cloud before `needed_by` lists every taf the
person manages. The start sends a fresh `Planque-Device-Signature`, as the list's read does, so tafs cloud decides `needed_by`
the same way; its `409 not_needed` shows tafs cloud's words (`ErrorWords.CLOUD_WORDED`), never "It changed". A connection tafs
cloud lists as `misplaced` (made under a taf that doesn't use the app) is drawn as the app's own row, saying "Made for ‹taf›,
which doesn't use ‹app›.", with its Cancel or Disconnect.
**An app whose key goes with the owner's own login** at the vendor (tafs cloud's `login: true`, Zendesk's: the key acts as that
person) asks for it once the taf is chosen, before anything starts: "Your ‹app› login", what it's for, one email field
(`connect.login_*`), and Continue, enabled once something is typed. The start sends it as `login`, trimmed, and only for such
an app. Whether it's a well-formed address is tafs cloud's to say: its `400 login_invalid` reads "Enter one email address,
with no spaces." on the list, and nothing starts. The key sheet follows as for any app taking a key (`ConnectAppsSheetTest`,
`ConnectAppsTest`).
While the vendor's page is open, planque is read again on Coach's card schedule, so a sign-in finished there ends the
wait; back on the sheet with no link, **Open … again** opens the same page, and **Not now** ends the wait at once, so
the next Connect isn't refused as another approval in progress (Android 1.30.1). When a sign-in
comes back, what happened is said at once, over the list: "Notion is signed in for Refunds. Next,
Coach chooses its actions and you approve them.", with **Choose its actions**, which opens the
taf's Coach (or "… is connected" when it's done). A row tafs cloud sends as signed in
(`signed_in`, or `listed`) reads **Signed in · choose its actions** in place of Connect, and
opens the same Coach. A row is the app's title alone, never the provider's id
for it. Only the newest search's answer is shown: an earlier read that comes back late (the
first, unfiltered one) is dropped. An app that signs in at the vendor is approved, then
signed in. An app that takes an API key (`needs_key`) takes it on the same sheet, as on iPhone
and iPad: a password field, and **Give the key with your fingerprint**, which signs the same
confirmation as an approval and sends the key to planque once (`AppModel.giveKey`,
`PlanqueClient.giveKey`, the key in `Planque-Vendor-Key`, its SHA-256 in the signed body). The
key lives only in the open sheet's field, and nothing on the phone keeps it.
**Coach's approval card never takes a key** (`openCardKeySheet`): the chat isn't a place for a
secret. While the grant takes a key (planque's `api_key`) and isn't connected, the card has one
button, **Give the key on a secure sheet**, which opens this same key sheet full screen, outside the
chat. The sheet says where the key goes (`connect.key_goes_to`: this phone, then the connection
server, which sends it only to the vendor's host: `Grant.keyHost`, the server without its scheme or
path, never the vendor's name; and never Coach), and that the clipboard is
cleared after a paste: more than one character at once is a paste, and the clipboard is cleared
then. Given there (`AppModel.approveCoachWithKey`), the key goes as above, then the card is answered
as any approval: tafs cloud finds the app connected, and Coach goes on or asks for its Cards. A key
that didn't go answers nothing, and says why on the sheet.

**The secure connection sheet** ([secure-connection.md](secure-connection.md)). When the key
sheet opens, the phone reads tafs cloud's `GET /v1/connect/grants/{grant}/sheet` with its signed
grants read (`Planque-Device-Signature`), once per grant (`AppModel.loadSecureSheet`,
`TafsCloud.connectSheet`), and draws only its words (`SecureKeyContent`):
- the title, with the vendor's logo and a lock;
- the three plain lines. A `reads_only` line is checked against the grant this phone signs: at least
  one tool, and every one `read_only` (`SecureSheetWords.firstLineHolds`). Otherwise the mismatch
  line shows, with nothing to sign;
- **Paste the key**, a button, never a typing field, so no keyboard opens. The pasted key is
  trimmed, the clipboard is cleared at once, and only its last 4 show ("Key …ab12"), then tafs
  cloud's line for what to do next (`paste.next`, "Key pasted. Tap Connect"; none from a tafs
  cloud from before it);
- the legal line, its `{terms}` and `{privacy}` links opening in the browser (https only);
- the button, right under the pasted key and the legal line, which gives the key as above;
- **Details**, collapsed: the technical lines, then the connection server's own words and KIFF's
  words for the profile.

Once the key went, the sheet shows the receipt with the last 4 (from a key of 12 characters or
more, as on iOS) and **Remove access** (`AppState.keyReceipt`), until it closes; nothing keeps the last
4 after that. **Remove access** asks first, naming the taf it ends, in Connect apps' own words. Without
the sheet's words (an older tafs cloud, an error), the sheet stays as above. The sheet sits above
the keyboard and scrolls. An approval card that tafs cloud marks `connection: {done: true, words}`
draws only those words and Its Card, never the connection's text again.

**What a card's fingerprint signs** (`signs`, docs/secure-connection.md): Coach's thread is read with this
phone's planque read proof (the device's key, no prompt) and `?can=tools_and_cards,key_and_cards,signs`, so tafs
cloud marks each waiting approval card with `signs: {card, words?}` (read leniently: any other shape is no mark).
- `card: true`: Its Card, KIFF's own lines, stays on screen until the fingerprint, connected or not, and
  Approve waits until KIFF's draft is read, and so does every approval card that names a draft, whatever its mark
  (`AppModel.approveWaits`): on 26 Dec a key's card, which waited for nothing, stood with its Approve before its
  person's two figures were drawn. While the card waits, its draft is read again, read before or not (as planque's
  grants are, `CARD_GRANT_READ_DELAYS`: 3 s apart for a minute, then 10 s, ten minutes in all; then every two minutes
  for as long as it waits, `CARD_WAITING_READ_MS`, as on the iPhone). KIFF writes a new taf's draft twice, seconds
  apart, so a card drawn from the first writing is replaced by what KIFF holds now, and Approve signs the version drawn
  (`draft?.version`). Where the lines on the screen change, Approve is held for three seconds and the card says that it
  changed (`AppModel.draftsChanged`, `CARD_CHANGED_HOLD_MS`), so nobody signs lines they saw for less than a moment
  (`AppModel.draftsCardsWaitOn`, `CoachStartTest`). A read KIFF refused or didn't answer says so on
  the card in KIFF's reason, with **Try again** (`AppModel.loadDraft`, `AppState.draftErrors`,
  `coach.card_draft_not_read`). It used to stay on "Reading KIFF's words…".
  A Card is drawn only in KIFF's lines (cardwords, in the reader's language), which word its limits, an opening ("May do
  what can't be undone") and a scope. The app never words a Card itself (`DraftCard.lines` is KIFF's alone), so a draft
  with a Card that has terms (grants or totals) and no line of KIFF's (a new Card, the terms in force it revises, or a
  Card it retires) is refused when it's
  read, on every path that draws a Card before a confirmation (Coach's setup, a version, a trial): "KIFF's words for
  this Card are missing, so it can't be approved. Nothing was approved." (`KiffClient.draft`/`draftRaw`,
  `AgentDraft.opensUnworded`, `approval.card_words_missing`; `VersionsTest`, `PlanqueTest`). A draft signed already is
  read as it is. A version whose Card opens a category, with KIFF's lines, is drawn and signed like any other.
- `card: false`: the Card's lines, dimmed, under tafs cloud's `words` ("Its Card: you approve it next"), never
  under its own title as if signed now; with no `words`, not drawn.

**KIFF's words for a connection's profile** (`POST /v1/profiles/words`) are what a card shows above Approve, which waits
for them. They're asked in the language the app's lines are in (`Res.language`, `&lang=`; none for English), then by the
language alone and then with none when KIFF has no words in it (400), and signed with the language the answer's words
carry (`ProfileWords.lang`, `words_lang`), never the one asked for (`KiffClient.profileWords`, `ProfileWordsLangTest`). Each card reads its own grant's words, by the card's grant id, kept only while their `profile_sha256` is that
grant's profile digest (`AppState.profileWordsFor`). They're read when Coach's thread is (`readApprovals`), every waiting
card's at once, and again when a card is drawn, each time in the model's own scope (`AppModel.readProfileWords`), once
per grant and profile. A card's own read used to be lost when the card was drawn again (two cards arriving in the same
second, Coach's thread read while its run streams), and it said "Reading KIFF's words…" with Approve greyed until the
card left the screen and came back (`ProfileWordsCardsTest`). While a waiting card's words are missing and KIFF gave no
reason, they're read again on the same delays as a draft (`AppModel.profilesCardsWaitOn`, `CoachStartTest`): on 26 Dec a
card said "Reading KIFF's words for this connection…" for minutes, until the chat was opened again.
- No mark (a tafs cloud from before it): as before, Its Card once the grant is connected.

**A sign-in wider than the job** (`wider: {words}`, docs/chat.md): when planque couldn't narrow an app's sign-in to
what the taf uses, tafs cloud marks the waiting approval or sign-in card, and its words ("Composio connects your Google
Sheets account. Google Sheets may ask for broader access than this job needs, …") are drawn above the card's buttons, in amber (`SetupComponent.wider`,
`WiderLine`). Read leniently: a mark of another shape is no mark.
The approve flow asks with `signs` in `can` too, only from a card that carries the mark: a card read without
it (no read proof, or tafs cloud's read timed out) never says it draws what it signs. Once the ask is back, and before any signature, a step
that disagrees with the mark is never signed (`AppModel.stepMatchesMark`): `card: true` takes only
`cards`, `key_and_cards` or `tools_and_cards`, and `card: false` only another step. On a mismatch the card says
"What you're asked to approve changed since it was shown. Nothing was approved. Read it again, then approve." and the thread
is read again. No mark: any step.
iPhone and iPad draw it the same way.

**A taf with no app** (docs/chat.md, tafs cloud's `markNoApp`): a taf with no app has an approval card with KIFF's draft
and no grant (`AppModel.isNoAppCard`). There's no connection to draw, so the card draws **only tafs cloud's checked words**
(`AppModel.noAppWords`, `NoAppApproval`): its `title` ("Set up {taf}") and `text` ("No app is connected and it has no Card,
so it can't act in any app or move money…"), each through `KiffMapping.visible`. They count only with tafs cloud's mark that
the fingerprint signs the draft (`signs.card == true`, not `takes: "none"`) and the `draft_version` that read was at; any
title or text the card came with is never drawn, and the card's own title isn't drawn above them. **Both checks, neither alone:** Approve also needs KIFF's draft as this phone read it, the card's own, unsigned and at the words' `draft_version`, holding no Card, or Cards whose lines KIFF sent whole (`category_lines`, every one in a group this build draws) and no Card with terms and no words of KIFF's (`AppModel.noAppApprovable`, `noAppDraft`). Those Cards are drawn in KIFF's lines under the words (`DraftCardsView`), as any Card's, and so is a computer's ask for such a draft on Needs you. A card with no `text` of its own, such as a phone line's (tafs cloud's `markPhoneLine`, docs/doors.md), is approved only when its draft holds Cards and their lines: with no Card and no text, nothing would say what it sets up. The chat read names `no_app_cards` in its `can`, so tafs cloud marks such a card for this phone (`NoAppLinesTest`). The item Cards' rule is gone: tafs cloud no longer makes them, and a taf keeps its list with none. The shared table (`vectors/approve-offered.json`) gains its rows for Cards with lines when the iPhone follows. Until the draft is read the card says so, and a draft that disagrees reads as out of date, with no Approve. **No words, no Approve:**
without all three, the card offers Decline only, says "Reading what it asks for…", and a minute on, that it couldn't be read,
with Try again (`cardsWaiting` keeps such a card until its words come; `approveCoach` refuses it too, before any prompt).
**tafs cloud's text beside KIFF's Cards** is never approved: the text is what tafs cloud says of a draft with no Card ("it has no Card, so it
can't move money"), and beside Cards it isn't so. The card draws neither the text nor the Cards, says it couldn't be read, with
Try again (`approval.no-app-text-beside-cards`), and the diagnostics line names it `text_beside_cards` (`NoAppLinesTest`,
`NoAppCardTest`; in the phones' next versions). tafs cloud sends one or the other, never both.
**A card tafs cloud read and marked as nothing to sign** (`signs` sent with `card: false`, and no checked words: a draft with no
grant, which tafs cloud can't vouch for as "no app", such as a Card's approval that should have named its connection) says so
at once, in `signs.words` when tafs cloud sends them, else that it couldn't be read, with Try again and Decline, never
"Reading…" for a minute (`AppModel.unsignableNoAppCard`, `NoAppCardTest`). Try again reads Coach's chat again, so the card draws
once tafs cloud names its grant.
The app never treats a missing grant as "no app". Approve sends `{draft, shown_draft, session}` with **no `grant` key**,
`shown_draft` being the words' `draft_version`, nothing in `can`, and signs only a `cards` step for that draft
(`tafs.cards.v1`, `expectedApprovalMessage`); any other step is refused before a prompt. As the iPhone (tafs#2539) does.

**One fingerprint for a key and its Card** (`kiff.requests.v1`, docs/secure-connection.md). From
Coach's card with a Card's draft, on a phone with an approval key, the key sheet's button asks tafs
cloud for the step with `can: ["key_and_cards"]` (`AppModel.approveCoachWithKey`). When tafs cloud
answers `key_and_cards`:
- the phone checks the ask as for each step alone: the card's grant at the digest shown, its draft
  at the version shown, `scheme` `kiff.requests.v1`, and no message of tafs cloud's
  (`expectedApprovalMessage`);
- it builds both requests itself, with one `signed_at`: planque's key request
  (`PlanqueClient.keyMessage`) and KIFF's draft confirm (`KiffClient.confirmMessage`);
- it signs `kiff.requests.v1`, the account, the time and both messages' SHA-256 sorted, once, with
  the approval key, behind the fingerprint (`AppModel.keyAndCards`);
- it sends each request with that signature and the other's hash (`v3=…,with=sha256:…`): the key to
  planque, in its header alone, then, only once planque says `connected`, the confirm to KIFF;
- it reports what came of them, as for any step. A key that went in with a Card that didn't is said
  by tafs cloud, and Coach's next card asks for the Card alone.

Answered with the two steps instead (tafs cloud's step off, or a card it won't join), the phone signs
nothing for that answer and gives the key, then approves the Card, as before.

**One fingerprint for a connection's tools and its Card** (`tools_and_cards`, Android 1.22). The
same, for an app signed in to, not given a key: from Coach's card with a Card's draft, on a phone with
an approval key, Approve asks tafs cloud with `can: ["tools_and_cards"]`. When tafs cloud answers that
step (only while the connection waits for its added tools), the phone
checks the ask as for `key_and_cards`, then builds planque's approve, with the body exactly as tafs
cloud built it (`PlanqueClient.approveMessage`), and KIFF's draft confirm with one `signed_at`, signs
both hashes once (`AppModel.toolsAndCards`) and sends the approve, then, only once planque says
`connected`, the confirm. Any other answer is the steps as before. The phone doesn't check the draft's
tools against the connection: a Card can span several of the agent's connections, and KIFF refuses a
draft over tools that aren't declared.

**The Cards tafs cloud built** (`built_cards`, `built_combined`, docs/secure-connection.md): KIFF writes every Card, and this
app signs KIFF's own draft only. Approve's `can` never names either step, and there is no screen for them. An ask for
`built_cards`, or a combined step whose Card half isn't Coach's draft at the version shown (`kiff`), is not this card's
(`AppModel.expectedApprovalMessage`): nothing is signed.

A browser connection's sheet (on a taf's Setup) offers tafs cloud's `site_sign_in` action, to
whoever manages the taf: its `title` ("Sign in to a site") and its line. A tap asks planque, signed
by the device's key with no fingerprint (it grants nothing), for the live sign-in view
(`AppModel.openSiteSignIn`, `PlanqueClient.siteSignIn`, `POST …/grants/{id}/sign-in`). The view
opens only when its URL is on planque's own https origin (scheme, host and port), in a full-screen web view
(`SiteSignInScreen`) under planque's `words`, with **Close** and nothing else. The web view runs the
page's scripts and follows no link off that origin, and closing it clears its cookies (it is the app's only web view). A refusal (a view already open, the connection
not connected) is said on the connection in planque's words. Closing leaves the view to lapse.

An app tafs cloud sends as `needs_setup` (kiff/planque#87) shows tafs cloud's `words` under its
title ("Needs setting up first. Ask tafs to enable it.") and has no Connect: nothing on its row
can be tapped. On a taf's Setup, a connection's sheet shows tafs cloud's `custody_words` under its
status line, the one line on who keeps its sign-in; with none sent, nothing shows. Above it,
`account_words` says which account the connection works in and in which mode ("Demo Shop ·
Live"), as tafs cloud sends it; with none sent, nothing shows.

A connected app opens its connections by taf (`byTaf`), as on iPhone and iPad
([ios-app.md](ios-app.md#connect-apps)): one section per taf, those that need the owner first,
the same rows with **Sign in again**, **Remove access** and **Cancel**, then **From removed tafs**
with **Clear these connections** on tafs cloud's `used_by` (`AppModel.clearRemovedConnections`),
one fingerprint for them all, and **Other connections** last. When tafs cloud couldn't read the removed
tafs, its `removed_tafs_note` is drawn as sent where **From removed tafs** would be (`removedUnreadNote`).

**Ending access, in plain words** (`ConnectionWords.endButton`). A connected app's row says
**Remove access**, and asks first, naming the taf it ends. For a key, the confirmation says the key
is deleted from tafs once no taf uses it, since a key another taf's connection shares stays for that
taf; only a sign-in says it's revoked at the vendor. What never connected is
cancelled instead: a request not answered yet (`Grant.pendingRequest`: pending, holding no sign-in, and not connected by
this phone since) says **Cancel the request**,
and a sign-in that never came back says **Cancel**, each with its own question. Once access is
removed, Connect apps is read again at once (`AppModel.disconnect`), so it no longer says
Connected until it's reopened. While the removal is on its way, from the fingerprint until planque
answered and the list was read again (`AppState.disconnecting`), the app's row says **Removing
access…** in place of Connected, and so does that connection's button, as on iPhone and iPad. No
other removal starts meanwhile (Android 1.29.4). The list is read again even when planque's answer is lost (an error or a
dropped connection), since planque may have ended it first; and a taf's connection sheet reads the Setup again after any
removal, closing once the connection is gone, so neither goes on saying Connected about a connection planque has ended.


**What the phone signs.** Before it shows or signs a grant, the phone recomputes its digest from
what planque sent and refuses one that doesn't match (`PlanqueClient.digestCovers`,
`Grant.digestMatches`). Without `digest_v`, the digest covers the request alone (v1). With
`digest_v: 2`, it covers `{"lang", "request", "text"}`, so the words the person reads (`text`, in
their language) and that language are what's signed. An unknown version, or a v2 grant without its
words or its language, never matches. `digest_v` is the number 2; a `"2"` in quotes or `null` is an unknown version, as on
iPhone and in planque. `GrantDigestVectorTest` holds Android to the shared `vectors/grant-digest.json`. Every request to planque carries the person's language
(`Accept-Language`, as tafs cloud gets it), for the words planque writes. Nothing changes on screen
until planque issues v2 grants; iOS checks the same. Each grant is checked against its own entry in
planque's answer, by its place in the list, never by looking its id up (`PlanqueClient.pairedRaws`):
with two entries under one id, the second, shown as its own request, would have been checked against
the first's bytes. An id that repeats, or an entry under another id, matches nothing, so nothing is
signed (Android 1.29.4). A mismatch writes one logcat line (tag `TafsPlanque`)
for each digest: which way it failed (a list of another length, an id repeated, not in the list as
sent, no request, a version or v2 words the app can't cover, or the hash differs; `unpairedCause`
tells the first three apart from Android 1.29.5), the grant's status and `digest_v`, never its id, digest
or words (`PlanqueClient.mismatchCause`, `mismatchLine`, Android 1.29.4).

**One grant at a time.** Each entry in planque's list is read on its own (`PlanqueClient.grants`). A `null` where the app
keeps a default reads as that default, as on the iPhone and the Mac: a request with no tools yet ("see what it offers") comes
with `tools` and `agent` as `null`, and its card stays (`grantJson`). An entry with no id, or a value of the wrong kind, is
left out alone, and the others still draw and sign. Before,
one such entry failed the whole read, and every approval card waited, as on the iPad. Entries keep their places, unread ones
included, so each grant is still checked against its own entry. The left-out ones write one logcat line, their count alone
(`unreadableLine`). An answer that isn't a list of grants is still no read at all.

## Signing

Two keys in the Android Keystore, in StrongBox where the phone has it
([approvals.md](approvals.md#how-an-answer-is-signed)). The **signing key** signs what
reads or takes authority away. The **approval key** signs what grants it, once per
fingerprint, through the prompt; a new fingerprint turns it off, and the phone asks for a
new sign-in. Whether the phone can approve is read each time the app comes back
(`approvalReadiness`), and while it can't, each approval's button gives way to the state and what
to do ([approvals.md](approvals.md#set-up-approvals-on-this-device)). A debug build on a phone with no screen lock signs without asking, as the iOS
Simulator does; a release never does.

**The prompt says why before it asks.** Under the title (the step's own words), Coach's prompts (Start Coach, Give Coach its
Card, Connect your apps) carry `coach.prompt.why`, "Coach can act only within what you approve.", as the system prompt's
description (`promptDescription`, `PromptDescriptionTest`). Any other approval keeps its title alone. Words only: when the
prompt is asked and the approval key it unlocks are unchanged.

**A prompt that didn't sign** says what happened, and nothing is sent. `BiometricAuthenticator` reads how the prompt ended:
Cancel, back, or the system closing it (`ERROR_USER_CANCELED`, `ERROR_NEGATIVE_BUTTON`, `ERROR_CANCELED`) is a closed
prompt (`PromptClosed`); a lockout, a timeout or a sensor error is not. `AppModel.notSigned` then says:
- **A closed prompt, where nothing is waiting on it** (Start Coach, a Card, a door, a version, Halt's Resume, signing a
  device out, removing a passkey, and the rest): "Cancelled. Nothing changed." (`approval.cancelled`), the key every app
  shares.
- **A closed prompt, where the request still waits** (Approve or Refuse on a held call, Your step's Done and Skip, dismissing
  a Card unit request): "Cancelled, so nothing was approved. The request is kept: approve again when you're ready."
  (`approval.cancelled_nothing_approved_request_kept`).
- **Remove for good and Discard** keep their own lines, "Not removed. Nothing changed." and "Not discarded. Nothing changed."
- **A finger not recognized** (the prompt ended without a match, the approval key still good): "Try again, or sign in again if
  your fingerprints changed." (`approval.not_recognized`). Before, a closed prompt said this too, or nothing.
- **A Coach approval card's fingerprint asked inside its call** (a Card's confirm, signed by the approval key as KIFF takes it,
  or a confirm after a vendor's sign-in): one that didn't happen (closed, timed out, not recognized) is a `SignerException` out
  of `makeAskedCall`, never a `failed` result. `approveCoach` puts the line above on the card and reports nothing to tafs cloud,
  so the approval still waits and Coach never hears a failure it could tell as a refusal; Approve again asks for a fresh
  fingerprint. Only Decline answers an approval card no.

**The approval window ends after about five minutes of no use** (KIFF's `POST /v1/me/window/{id}/renew`). Every touch and key reaches
`MainActivity.onUserInteraction` before the app takes it; while a window is held, `AppModel.usedApp` has KIFF slide it five
minutes from now, at most once every 30 seconds (`WINDOW_RENEW_EVERY`), as the iPhone and Windows pace it. The renewal is an
empty body signed by the device key (`KiffClient.renewWindow`). The window KIFF answers is held, with its words for the next tap;
one KIFF no longer holds open for this session (409 `window_required`, 404 `no_such_window`, or a 200 that answers it closed or
names another window) is forgotten, so the next approval asks for the fingerprint. KIFF counts its five minutes from the last
renewal, and renewals are paced, so the window can end up to 30 seconds before five minutes of no use. Offline or a 503 changes nothing: the window ends at KIFF's own time. With no window, a touch sends
nothing. Turning the screen off still closes it (`closeWindow`); leaving the app doesn't, and KIFF's idle clock ends it then.

**planque's routine calls go in an approval window, or under the approval key** (planque's `routineRoutes`, refused with
the device key alone once `PLANQUE_WINDOW_REQUIRED` is on). They are:
- a Chrome's pairing (open, claim, confirm) and a connection's switch to another Chrome;
- Sign in again, a handed step's view and Not now, and Watch the run;
- a door's subscriptions (a Slack door, an approved event);
- Give a key;
- the account's erase;
- the enrolment, at Coach's first start (below).

Each goes through `AppModel.routineInWindow`, as the iPhone's `routineInWindow`:
- Inside a step that holds its own window (connecting, Coach's approval), the call goes in it.
- A window held at KIFF is used. Else one fingerprint, the approval key's, in the step's words, opens one for that call, and
  it's closed right after.
- Where no window can be held (a drive, a KIFF without windows), the approval key signs that one call, behind its own
  fingerprint.
- With no approval key on this phone, the call goes as before, and planque decides: with the switch on it refuses, and the
  app says so.
- A window that ended before planque read the call gets one more fingerprint, one new window, and the call once more.

A step with a prompt of its own (a Slack door, an approved event, Give a key) passes it in (`ownYes`). Only this call's own
window, or the approval key, both asked in the step's words, stand in for it. A window another step holds, a step's window,
or no approval key asks the step's own prompt, as before windows. Which one it is gets decided under one lock with the call,
so no other call's window can come between the two. The window, or the approval key, goes with that call alone (`PlanqueCall`,
in the call's coroutine context), never on `PlanqueClient`. A planque call made beside it signs as it would have.

Android's approval key asks for each signature (Keystore, per use), where the iPhone's one Face ID covers the step and its
window. So the fingerprints per step are:
- **1** for Slack door, approved event, Give a key, Sign in again, a handed step, Watch the run, open a Chrome pairing, and
  Delete account. The window's fingerprint is the step's yes, and the step's own prompt is skipped then. Where a window is
  already held, the step's own prompt is that one. Delete opens its window first, as the person's yes, before anything is
  erased.
- **2** for switching a connection to another Chrome, and for re-pairing a Chrome: the step's own signature, which the
  extension checks, then the call's window.
- **3** for a Chrome's pairing by QR or by its page: opening it, the pairing's own signature, and the confirm's window. One
  more where the extension takes its KIFF device by a separate signature.

**The enrolment** (`enrolForCoach`, at Coach's first start) goes as before, on the device key, and only when planque refuses it
with `window_required` does it go once more, in a window `routineInWindow` opens (`enrolInWindowIfAsked`). It goes again
whole: a new account's two calls (with no key, then with the minted one) both ride that one window, so it's one fingerprint,
never one per call. Coach's first start
signs KIFF's tools and Cards together under one approval-key fingerprint, and Android's key gives one signature per prompt, so
the window is a second fingerprint: it comes only once planque requires the window, and turning that on for Android is the
owner's to decide. The connector key is minted once and kept (`minted`), so the sequence that goes again in the window hands over the same key, never a second one. It stays kept for the account until planque takes it (`unheldConnectorKey`): a Start that stopped after the mint (its
window's fingerprint dismissed, planque not answering) hands the same key over on the next Start instead of minting another,
since a phone can't revoke one and each would stay live in KIFF. A key planque refuses itself (a 400: KIFF didn't take it, or it
isn't this account's connector) is dropped, so the next Start mints a new one. Any other refusal (its window, a signature,
a `409 enrolment_changed`) is about the call and keeps it, and a kept key goes with the session at sign-out. A phone with no approval key here
can't open a window: planque's `window_required` reads "Set a screen lock on this phone to approve" (or, where KIFF keeps the
session view-only, "Sign in again on this phone to approve…"), once, with nothing tried again.

`PlanqueTest.everyRoutinePlanqueCallIsInAWindowOrUnderTheApprovalKey` scans the app's code for each routine call, and fails
on one outside `routineInWindow`, or a step that holds its own window or signs with the approval key; the enrolment's
`enrolSteps` counts only while it runs as `enrolInWindowIfAsked { enrolSteps() }`.

**What the prompt says** is the last thing read before signing. Connecting an app names the app and
the taf as the person knows them (`ConnectionWords.connectPrompt`, `giveKeyPrompt`): tafs cloud's
Connect apps title for that connection, else planque's vendor name, and the taf's name, else the
name planque keeps (`agent_name`). It never shows an agent id or a server's slug. With no name for
the taf, it names the app alone ("Connect Stripe").

**kiff.dev's passkeys.** kiff.dev vouches for the app: `https://kiff.dev/.well-known/assetlinks.json`
names `dev.kiff.tafs` (the applicationId, not the Kotlin namespace) with Play App Signing's
certificate SHA-256, for `delegate_permission/common.get_login_creds` only (Google's Digital Asset
Links API answers `linked: true`, 15 Nov). So a passkey the app makes or uses through Android's
Credential Manager has kiff.dev as its relying party, and KIFF takes its origin
(`android:apk-key-hash:…`). Unlike iOS's `webcredentials:kiff.dev`, Android needs nothing in the
manifest: the Credential Manager reads the file. Only a build Play signed matches; a debug build,
or one signed with the upload key, isn't linked and can't use kiff.dev's passkeys.

## Passkeys on this phone

Account → Devices → **Passkeys** lists the account's passkeys as KIFF lists them (`GET /v1/me/passkeys`), and
**Add a passkey on this phone** makes one (Android 1.30.0). With a passkey on this phone, a computer that approves with
a passkey (Linux, macOS 12) approves through it: the computer shows a QR code, and the phone's passkey provider
answers it. That part is Android's own, with nothing in the app.

- **Making it** (`AppModel.addPasskey`, `makePasskey`): Android's Credential Manager (`androidx.credentials`, with
  `credentials-play-services-auth` for Android 11 to 13) makes it from WebAuthn's creation options
  (`PasskeyRegistration.createOptions`):
  - rp `kiff.dev`;
  - the person's subject as `user.id` (base64url of its UTF-8) and their email as `user.name`, both read from the
    account's members, where KIFF marks the person `you`;
  - ES256 only, user verification required, `residentKey: preferred`, attestation `none`.
  - The challenge is base64url(SHA-256) of `kiff.passkey.register.v1\n<tenant>\n<subject>\n<issued_at>`, with
    `issued_at` to the second in UTC (`PasskeyRegistration.issuedAt`), which KIFF takes within 10 minutes.
  - Android draws its own sheet and asks for the screen lock. Putting it away sends nothing.
  - **Owners and admins only, read first:** KIFF takes a passkey only from an account's owners and admins. The person's
    role, from the same members list, is read before Android is asked for anything, so a member's tap leaves no passkey on
    the phone for KIFF to refuse, and a member isn't offered Add (`PasskeyRegistration.mayAdd`, `AppState.passkeyMayAdd`).
    KIFF still decides.
- **Registering it** (`KiffClient.registerPasskey`): `POST /v1/me/passkeys` with `{name, issued_at, client_data_json,
  attestation_object}`, the creation's response as it came (`PasskeyRegistration.registerBody`). KIFF reads the
  credential from it; the phone parses nothing.
  - **The earlier body's fields** (`credential_id`, `public_key`) are never sent too: KIFF refuses both kinds at once.
  - **The name** is the phone's model, trimmed as KIFF trims (a no-break space and U+0085 too), 1 to 64 code points with
    no control character inside, or "Android phone" for one KIFF would refuse. It's never cut
    (`PasskeyRegistration.validName`).
  - **The signature:** the approval key, behind a fingerprint that says "Add a passkey on this phone to your account",
    never inside an approval window. A session KIFF holds no approval key for adds none, and Android isn't asked: a
    stolen session would add its own.
  - **KIFF's answers:** KIFF decides, and `403 admins_only` says only owners and admins can add one.
    `409 passkey_registered` (the same passkey again, KIFF's code in `error`) reads as added. `400` with reason
    `issued_at` says it took too long, to try again.
  - **Made but not added:** once Android has made the passkey, putting the fingerprint away or any other refusal says
    it's on this phone but not on the account, and where to remove it (`settings.devices.passkey_not_registered`).
  - **A debug build is refused:** Credential Manager names the app by its signing certificate
    (`android:apk-key-hash:…`), and KIFF takes only Play App Signing's (`400 registration_invalid`, reason `origin`).
    So adding one is tested from a build Play installed (the internal track).
- **Removing one** (`KiffClient.removePasskey`): `DELETE /v1/me/passkeys/{id}`, signed by the approval key behind a
  fingerprint that names it, as a device's removal is. A computer's own passkey has no id (it goes with its device,
  `device_id`), so it says "Goes with its computer", with no Remove. **Removing the last passkey that can approve
  warns first:** "This is your only passkey that can approve. Without it, you need another device that can approve."
  (`settings.devices.passkey_remove_last`, `Passkey.removesLast`). Every passkey KIFF lists counts, a computer's own
  included, as on Windows and iOS. A read of the list that started before a removal is dropped when it ends, so the
  removed passkey never comes back.
- **Tests:** `PasskeyRegistrationTest` reads `vectors/passkey-registration.json`, the vector the iPhone and iPad's
  tests read too, so the apps can't drift. `PasskeyAddTest` covers the model: the fingerprint, the body, the 409, the
  sheet put away, no approval key, KIFF's refusals, and a computer's own passkey.

## Pairing a computer

Account → Devices → **Add a device** gives a computer, or a new phone or tablet, approval authority on the account, as
KIFF's pairing contract sets out. Only a phone KIFF holds an approval key for can
pair one; without it, Devices says approving needs a new sign-in and sends nothing.

1. **The scan.** Google's code scanner (`play-services-code-scanner`) reads the QR in its own
   screen, so the app asks for no camera permission; the manifest has Play services fetch it as
   the app installs (`app/PairScan.kt`). Closing the scanner does nothing.
2. **The QR** is read by `kiff/Pairing.kt` (`PairQr.read`): `kiff.pair.v1`, a device key, a
   name, a nonce, an expiry, a `kind` of `hello`, `enclave` or `passkey`, and keys that decode as base64url. Anything else, a web address
   say, says "That QR code isn't a computer asking to be paired." Whether the fields are within
   KIFF's bounds, the keys P-256, or the expiry still ahead, is KIFF's to say.
3. **The check code** is the first 6 characters of base32(sha256(device key ‖ approval key)),
   RFC 4648 with no padding. A computer's own platform passkey (Windows Hello, §2.6), which a
   `kind: "passkey"` QR carries as `credential {id, public_key}`, takes the approval key's place,
   so the code covers the passkey the pairing registers; with neither, or for a computer whose device
   key is in software (`key_store: "software"`), the device key alone. The alert's title is
   "Add a device", naming no device (`pairTitle`), and its first line is the code to compare, "Does your computer show {code}?": the name
   is only what the other device says it is, so the code is what binds the yes to the device in front of
   the person (`pairLines`). Then, as on iOS, "Add this device to your account. Only this device; nothing else changes."
   and "It calls itself {name}.", the name as the device's own claim. Then it says what yes gives ("{name} will be able to approve your tafs' actions
   with Windows Hello" for `hello` or a Windows computer's own passkey, Touch ID for `enclave`, a
   passkey for any other `passkey`), for a computer whose QR
   says `key_store: "software"`, which never approves, "{name} will show your tafs and send approvals
   to this phone." in place of what it would approve with,
   and "Only pair a computer you're using right now.", with **Yes, pair it** or
   Cancel. A page showing its own QR shows another code; the code protects only if the person
   knows what yes gives.
4. **The approval.** On yes, `POST /v1/me/pairings` carries the QR's fields as they came
   (`credential` included),
   signed by the approval key behind a fingerprint that reads "Pair {name}: it can approve actions".
   The route grants authority (`KiffClient.grantsAuthority`), so it is never signed inside an
   approval window, which never covers a pairing.
5. **KIFF's answer.** `201 {pairing: {id, code, expires}}`: Devices shows "{name} is paired. It
   showed {code}.", and reads the list again. The computer finishes its own half after the yes, so
   until KIFF lists a device it didn't before, the list is read again every 3 seconds, ten times at
   most (`AppModel.followPairedDevice`). Devices is also read again whenever it comes back on screen
   (Google's scanner, another app, the phone locked), so a device added meanwhile shows without
   closing it. When KIFF's code isn't the one the person checked,
   it says so instead, and to sign the computer out if it isn't theirs. In the list the computer has Sign out
   like any other device. A refusal says what didn't go through, in KIFF's `words` when it sends
   them; until then, the app words its codes: `pairing_expired`, `pairing_used`,
   `key_registered` and `invalid_pairing` each say to show a new code or that the computer is
   paired already, and `approval_key_required` that approving needs a new sign-in.

**Signing a device out** (Devices → Sign out on another device) is signed too. Removing a
device that holds an approval key or a passkey takes an approval at KIFF (KIFF's pairing
contract), and the phone can't tell which devices do, so `DELETE /v1/me/devices/{id}` is always
signed by the approval key, behind one fingerprint that names the device ("Sign {device} out of
your account"), never inside an approval window. A session KIFF holds no approval key for confirms
on the phone and signs with the device key; KIFF decides, and its `approval_key_required` says
approving needs a new sign-in. A view-only session (`view_only`) is told "To sign another device out, use a device
that can approve.", the line every app shares (`settings.devices.signout_needs_approver`). This phone signs itself out with Sign out, unchanged.

**Where it's held.** The QR being asked about, the line that says what came of it, and whether a
scan or a pairing is under way are the model's (`AppState.pairAsking`, `pairLine`, `pairBusy`), and
the scan, the alert's Yes and the pairing run in the model's scope (`AppModel.addDevice`,
`confirmPairing`, `cancelPairing`). The sheet only draws them: torn down and rebuilt as Google's
scanner or the fingerprint closes, it still shows the line and the alert. On Android 100 they were
the sheet's own, and a phone showed "That QR code isn't a computer asking to be paired." for a
moment, then nothing. The line stays until Devices closes.

**The sheet** opens at full height from the first frame, as Connect apps does, and Done goes back to
Account, where Devices was opened.

Both controls carry the confirm mark: Coach never pairs a computer ([drive.md](drive.md)).
Tests: `PairingTest` (a fixed check-code vector worked out outside the app, which every
implementation of §5.2 must give literally: the P-256 keys of private keys 1 and 2 give `H6SJNU`,
the first alone `LTJFF6`; RFC 4648's base32 vectors; what is read, the signed
request, the window, each refusal) and `PairComputerTest` (the sheet).

### A computer's asks

A paired computer can ask this phone for what only an approval key gives ([design/add-this-mac.md](../design/add-this-mac.md)).
The Needs you tab draws each open ask first, whatever the tab shows: tafs cloud's brief or Needs you's list. `ComputerAsks`
(in `views/NeedsYouView.kt`, around `BriefTab` in `MainActivity`) makes them once and hands them to that screen as the first
thing in its own scroll, above its title, so a card drawn whole, Approve and Decline last, scrolls into reach with the screen
(`ComputerAsksTest`). Once tafs cloud sent a brief the tab was the brief alone, and only Needs you's list drew the asks: on a
test phone the ask was read, ran out twice, and nothing on the tab showed it. The line that they couldn't be read and a yes
that didn't go through come with them, and the list doesn't say nothing waits while they stand. The tab reads them again
when it's opened, when the app comes back, on a pull of the brief or the list, on a push, and every half minute while
tafs is in front (`AppModel.lookForAsksWhileInFront`, run while the screen is resumed, never in the background), so a
request shows with nothing pressed, and one that came while a read failed comes back by itself. The asks are read from KIFF's `GET /v1/me/asks?for=me&says=who_asks` with every refresh, and again when a push says
`change: "computer_ask"`, each time with its frame (`AppModel.loadAsks`). A read that fails is never taken for nothing
asked: the list stays as last read, Needs you says "Requests from your computers couldn't be read. Nothing they ask goes ahead without your approval." with Try again
(`AppModel.asksUnread`), and the screen doesn't say nothing waits. The log keeps each read's outcome under `tafs.asks`:
how many are open and how many are ready to draw (a frame was made for them, not that the screen shows them), or the failed read's status, never an ask's content; and each ask drawn with no frame, by its act's kind and the step that said no (`no_act`, `planque_not_ready`, `grant_not_read`, `grant_not_waiting`, `digest_differs`, `body_differs`, `profile_words_unread`, …).

- **Where it stands, and what it says** (kiff/tafs#4040's lines, the iPhone's too): an open ask is first on the Needs you tab, above the brief or every older card, since it runs out in minutes; while one waits, Home's first line names the computer, "Work Mac is waiting for your approval." (`approval.ask_waiting_home`, `HOME_ASK_WAITING`), and a tap opens Needs you. An ask for a Card says whose it is under its title, "For Leave requests." (`approval.ask_for_taf`, `askTafName`): the taf its draft's agent is, as this phone lists it, and nothing when the phone doesn't list it. Decline asks for the fingerprint with its own words on the sheet, "Declines the request from Work Mac. Nothing is approved." (`approval.ask_decline_sheet`), never Approve's (`HomeAskWaitingTest`, `AskPanelTest`).
- **A computer no phone paired** (signed in through the browser): the phone says it shows who asks (`says=who_asks`),
  so KIFF may ask it. Such an ask carries `unpaired: {since}`, and in place of "This comes from {device}." it says
  "Asked from a computer signed in to your account, and not paired with this phone." with "{computer} · signed in since
  {time}", KIFF's own record (`AskFrom`). Under Decline, **This wasn't me** is the signed decline with `{"reason":"not_me"}`;
  KIFF's `signed_out` is said as "Declined, and that computer is signed out.", else "Declined, but that computer is still
  signed in. Sign it out in Devices.", on a line of its own (`AppModel.askOutcome`, `ASK_OUTCOME`), never as a failure: the
  first in the soft colour, the second in amber, since it still needs its person in Devices. The next answer to an ask takes it
  away. It's never offered, nor sent, for a computer this phone paired (`AppModel.declineAsk`).
  Tests: `AsksModelTest` (the read says who asks; This wasn't me signed, signed out or not; never for a paired computer; a
  plain Decline sends no reason).
- **What's drawn** (`Asks.act`, `vectors/asks-act.json`): only a `POST` on the host the phone already uses for that act, whose
  body matches its `body_sha256`. On KIFF: a Card's confirm, a new Card, or extra room. On tafs cloud: a version's switch or
  live, or a trial's install. On KIFF's gateway: Coach's tools step (`POST /v1/connections/batch`), only when every
  connection is `control: true` and no key is named twice anywhere (`Asks.batchAskable`, as KIFF's `BatchAskable` reads it).
  A draft's submit (`POST /v1/me/agent-drafts`) is never drawn, on any host: a computer submits it and asks for its confirm. Each is titled in the words the phone already shows for that act, with "This comes
  from {device}." under it (`askTitle`, `AskPanel`). Anything else, or a taf this phone doesn't know, says it can't be
  approved here ("This request can't be approved here. You can decline it."), and offers only Decline.
- **What's signed is drawn first** ("The phone signs what it shows"): under the title, each act shows the frame the phone
  already has for it, read when the asks load (`AppModel.askFrame`, `AskFrame`). A new Card shows KIFF's own lines for the
  stored body (`POST /v1/me/mandates/preview`, which issues nothing). A drafted Card's confirm shows the draft read by its id,
  as the version sheet does (`DraftCardsView`), headed by KIFF's own title for it (`card_title`, in the reader's words,
  naming its taf, `draftAskTitle`), whether this phone lists that taf or not: the phone's "A new Card" stands there only when
  KIFF sends no title. **A draft KIFF heads by no taf's name is Decline alone** (`AgentDraft.namesTaf`): KIFF keeps the name
  it heads a card by as the draft's `label`, and with none draws "The taf's Card", so a confirm for such a draft has no frame
  here, however whole its Cards are. It's read from KIFF's field, never from the title's words. A draft that connects an app (its `connections`) is drawn only with as many of KIFF's `connection`
  lines as it has connections (`AgentDraft.connectsUnworded`): with fewer, or no lines at all, it says it can't be approved
  here and offers only Decline, since a yes that connects an app is given only on a card that names it. A taf with no app's confirm (`AskFrame.NoApp`) is drawn when KIFF's draft
  was read holding no Card, unsigned, at the version the ask names, by the same draft check as the phone's own no-app card
  (`AppModel.noAppDraft`, the rows of `vectors/approve-offered.json`); its Cards unread (null or absent) is never none, so
  no frame. It's titled "Set up a taf with no app", with the phone's own line under it ("No app is connected and it has no
  Card, so it can't act in any app or move money. Approve to set it up.", `approval.no_app.text`), since a computer's ask brings no card of tafs cloud's to take words
  from; Approve sends the stored confirm, as for any draft. **A version's switch or live is asked of tafs cloud first** (`POST /v1/tafs/{id}/versions/{n}/ready`, by this phone's
  own session, `TafsCloud.versionReady`), and drawn by what it answers. Where it says `together`, and KIFF serves the draft it
  names open at the `version` it names, with Cards to read and a job that can be drawn, that draft is drawn whole under the
  note, and **Approve signs both with one fingerprint** (`kiff.requests.v1`, `TafsCloud.answerAskTogether`): the switch as the
  computer asked it, and KIFF's confirm of that draft at that version, each half naming the other's hash, KIFF's beside the
  switch (`KIFF-Confirm-Signature`). The confirm hashed is the one tafs cloud writes (`TafsCloud.confirmBody`, with
  `after_with`), from the draft as drawn when Approve was pressed. A draft that isn't signed with it (not `together`, another
  version, or going live) isn't drawn: the note stands with "This version's Card comes next, with what it allows, for a yes
  of its own." (`AskFrame.Version.cardNext`), and the yes signs the version alone. The note itself is drawn as KIFF's lines
  are: marks that turn text are taken out, and a note of such marks alone is no note; with no `draft` the taf's Cards in force stay, so each of them is drawn under "Unchanged" in KIFF's own lines, read
  here from `GET /v1/me/mandates`, each of the taf's agent's Cards that KIFF says is `active` (`KiffClient.cardLinesInForce`): one that ended by its date, or that KIFF says nothing of, isn't drawn as what stays; a refusal (a version whose
  Card has ended, say) draws tafs cloud's `words` under "can't be approved here". A `ready` that wasn't read is no frame.
  **It's approved here only with what it signs drawn whole** (`versionAskDrawable`): its draft `drawable` and not
  `takesAwayUnsaid`, or a note above a Card that comes next, or, with no draft, every Card in force drawn with KIFF's lines. Anything else offers only Decline, and
  `approveAsk` sends nothing for it. One with neither a note nor anything to draw has no frame. **What the taf is
  for stands on all three** (a new Card's, a taf with no app's, a version's): it's signed with the draft, so the job KIFF
  keeps with it is drawn, quoted, over what the ask shows wherever the ask's own title doesn't hold it word for word
  (`askJobLine`, `AskJob`). KIFF's title names the taf ("Thursday discount emails' Card") and isn't taken to say its job.
  A draft with no job (Coach sends none yet) draws none. A draft whose job can't be shown here (`AgentDraft.jobUnshown`) is never approved here: it says it can't be
  approved here and offers only Decline, as Coach's own card does (`askFrameDraft`). Coach's tools
  step is drawn from this phone's own start, never from the ask (`AppModel.coachToolsAsked`): only while Coach isn't set
  up, the start signs the batch and the draft together and passes its own checks, and the asked batch is the very JSON of
  the start's own. Its frame is KIFF's own lines for the start's draft (`SignCheck`). Approve runs this phone's own Coach
  start under one fingerprint, sending the asked batch's stored bytes with `Kiff-Ask` (so KIFF closes the ask), then the
  draft. Once Coach exists, the same ask is drawn from tafs cloud's tools step (`GET /v1/setup`'s `tools`) as this phone's
  own Give gives it (`AppModel.coachToolsAskedAfter`): only a step to give with both its batch and its Cards' draft, passing
  the phone's own checks, and the asked batch the very JSON of the step's. Its frame is the step's Cards in KIFF's words;
  Approve runs `giveCoachTools`, sending the asked batch's stored bytes with `Kiff-Ask`, then the draft under its own
  approval. A batch alone, with no Cards to give, has no frame: Decline only. Extra room and a trial have no frame here yet, and an ask whose frame
  couldn't be read is drawn the same way: Decline only, and `approveAsk` sends nothing for it. **A yes a server refused**
  (KIFF's or tafs cloud's answer, not a dropped network or a cancelled fingerprint) takes that ask's Approve away: its frame
  is dropped, the reason stands above the list, and later reads of the same open ask draw it with Decline alone
  (`AppModel.askRefused`). Only a new request brings a yes back (`VersionAskOnNeedsYouTest`). **An answer a server took**,
  Approve or Decline, takes the request off Needs you at once, frame and all, before anything is read again: the read after it
  may fail, or still list it for a moment, and it stays off until a read leaves it out (`AppModel.askAnswered`). The stored body is what's
  signed, so a frame is drawn only when it asks for nothing more (`Asks.bodyFields`): a confirm names only the drawn draft's
  `version` (no `as` or `hold`), and a switch or going live carries no `stop_blocking`, `redraft` or `check`.
- **Approve** sends the stored request itself: its body byte for byte, signed with the approval key behind the fingerprint,
  never in an approval window, with the ask's id in `Kiff-Ask` (`KiffClient.answerAsk`, `TafsCloud.answerAsk`). A new Card
  and extra room are signed by the approval key wherever they come from.
- **Decline** is `POST /v1/me/asks/{id}/decline`, signed the same way. Both read the list again, and a failure shows in
  the app's words above the rows.

- **A held call's Approve once** (the owner's P1, [design/2026-12-15-computer-asks-phone.md](../design/2026-12-15-computer-asks-phone.md)):
  a computer that can't sign asks for `POST /v1/me/card-exceptions/{id}/approve-once` on KIFF's host with **no body at all**;
  any body, `{}`, `null` or a space included, is no such ask (`AskAct.ApproveOnce`). Its frame names KIFF's held call
  (`AskFrame.Held`), drawn from Needs you's own list, this phone's read of KIFF's record, never the computer's: "This comes
  from {device}." first, then the call's taf, amount, summary, context, mail or KIFF's reason, browser step, the taf's line
  and Details (`HeldAskFace`). The computer's name is the Devices list's, cleaned and capped at 64 (`askComputer`). It's drawn
  only for a call still held, approvable once, read whole, not expired and answerable here (`heldAskable`); a purchase, a
  sealed fill and Coach's install are approved only from their own card, so their ask offers Decline only. **Approve** is Needs
  you's own answer (`answer`), its `kiff.answer.v1` signature over KIFF's record behind the fingerprint, with the ask's id in
  `Kiff-Ask` (`KiffClient.approveOnce`), so KIFF closes the ask; Needs you's own Approve names no ask.
- **A computer KIFF stopped from asking** (KIFF's ask pause: three of its asks in an hour declined, expired or cancelled):
  Devices reads KIFF's `ask_paused` on each device (`GET /v1/me/devices`, a JSON `true` only; `Device.askPaused`). Such a row,
  never this phone's own, says so in KIFF's sense (`approval.ask_paused_row`) and offers **Let this computer ask again**
  (`approval.let_ask_again`). The tap signs `POST /v1/me/devices/{id}/lift-ask-pause` with `{}` with the approval key
  behind the fingerprint, never an approval window (`KiffClient.liftAskPause`, `AppModel.liftAskPause`). It's offered only
  signed in to KIFF with this phone's key: elsewhere the row has no button (`RootView` passes the action only there, as Add a
  device). One at a time per computer: while one is on its way the button is dimmed and a second tap, or call, sends nothing and
  asks for no second fingerprint. Once KIFF takes it, Devices is read again. If KIFF refuses, Devices is read
  first, then the refusal is said above the rows. A fingerprint not given sends nothing and says so. KIFF decides whether
  the pause lifts; the app only draws its `ask_paused`.
- **A new sign-in at planque** (`connect-fresh`): a computer asks for `POST /v1/accounts/{tenant}/grants/{id}/connect-fresh`
  on planque's own host, with the approve's body below and `with_sha256`, the hash of the list of connections that sign-in
  brings back as the computer drew it (`AskAct.PlanqueGrant` with `fresh`, `Asks.grantFreshAskable`). The phone says it draws
  them (`says=connect_fresh` on its read of the asks), so KIFF asks it for them. Drawn only for a grant signed out
  (`needs_reconnect`) or that planque marks to sign in afresh, and only where this phone's own read of the grant alone
  (`GET …/grants/{id}`, `fresh_moves`) hashes, by `vectors/fresh-moves.json`, to the ask's `with_sha256`, its body then the ask's
  byte for byte (`PlanqueClient.askedFreshBody`). The frame lists those connections by their tafs (`FreshMovesLines`, as the
  phone's own sheet does). The yes signs planque's connect-fresh with this phone's own hash, never the ask's
  (`AppModel.freshListSigned`, `PlanqueClient.approveAsked`). A list that can't be read, or that hashes otherwise, isn't drawn.
- **The yes over the account a new sign-in landed on** (`connect-landed`): a computer asks for
  `POST /v1/accounts/{tenant}/grants/{id}/connect-landed` on planque's own host, with the approve's body and `landed_sha256`,
  the hash of the account, its mode and the connections it brings back as the computer drew them (`AskAct.PlanqueGrant` with
  `landed`, `Asks.grantLandedAskable`): hashes only, never the account's name or login. The phone says it draws them
  (`says=connect_landed`), so KIFF asks it for them. It reads the grant alone (`GET …/grants/{id}`, `fresh_landed`) and draws
  the ask only where its own hash of that read (`LandedAccount.yesSha256`, by `vectors/fresh-landed.json`) makes the ask's body
  byte for byte (`PlanqueClient.askedLandedBody`). The frame names the account and draws what the yes signs (`LandedLines`, as
  the phone's own sheet does), all from this phone's read, never the computer's. The yes signs planque's connect-landed with
  this phone's own hash, behind the approval key, naming the ask (`AppModel.sendLanded`, as the phone's own yes). With no frame
  the card says why above Decline (`AppModel.askWhy`): it couldn't be checked (the sign-in couldn't be read), the account or the
  connections changed (what the computer drew isn't what this phone reads), or it waited too long (past planque's `until`).
- **A connection's approve at planque**: a computer asks for `POST /v1/accounts/{tenant}/grants/{id}/approve` on planque's own
  host, with a body that is exactly its own JCS bytes and hashes only: `digest` (64 lower-case hex) and, for a grant with a
  profile, `kiff_profile` with its `profile_sha256` alone, and no other field (`AskAct.PlanqueGrant`,
  `Asks.grantApproveAskable`, as KIFF's `GrantApproveAskable` takes it). KIFF's words for a profile are never in an ask: a
  computer can't know them in the phone's language. Its frame is this phone's own
  read of planque on its own account (`AskFrame.Grant`), by the ask's own digest (`PlanqueClient.grant(id, digest)`,
  `GET …/grants?grant=&digest=`, kiff/planque#1010): planque answers in the words that digest is of, which are the computer's
  language when it reads planque in another. Drawn only for a request nobody answered yet (`pending`), whose digest this phone
  works out again over the words that came (`AppModel.askedGrant`), and only while this phone's own approve body is the ask's
  byte for byte (`PlanqueClient.askedApproveBody`). Those words are shown as they are, never translated, and said to be in
  their language when it isn't the phone's (`approval.digest_lang`, `askOtherLanguage`). A digest planque refuses (`404
  digest_not_this`), or one that doesn't check here, is never drawn: the card says it couldn't be checked
  (`approval.digest_unchecked`, `AppModel.askUnchecked`) and offers Decline only. A grant with a profile is drawn with KIFF's words for exactly that profile, in this
  phone's language, as the connection's own card draws them (`ProfileWordsLines`); with those words unread, its ask offers
  Decline only. A grant that uses the owner's own Chrome is never asked: its approve carries this phone's signature over its
  sites. **Approve** goes through the connection's own approval (`AppModel.connect` with the ask), which reads the grant again
  by the digest drawn, never planque's list, so an ask drawn in French is signed in French: the approval key signs this
  phone's own full approve body (the digest, and KIFF's words for a profile as shown) behind its fingerprint, in JCS bytes,
  with the ask's id in `Kiff-Ask`, never inside an approval window (`PlanqueClient.approveAsked`). KIFF closes the ask only
  when the signed digest and profile hash are the ask's. An ask that no longer matches says it can't be approved here
  (`approval.ask_cant_approve_here`). The vendor's sign-in follows here as it does for this phone's own Connect. Where
  planque then holds that sign-in on the account it landed on (`fresh_landed`), the landing is this phone's, since this
  phone ran the sign-in and confirmed it: it answers with its own sheet and yes, as its own Connect does (`AppModel.landedYes`,
  `LandedAccountSheet`), and that yes names no ask, since KIFF closed the computer's at the approve. "Not this account" sends
  nothing. The computer holds nothing of it. A computer's own landed ask is the bullet above. The generic
  path never sends it to KIFF or tafs cloud (`AskAct.onPlanque`). The same on the iPhone (`AskAct.planqueGrant`).
- **The visible alert** (frame A1): tafs cloud's alert naming `computer_ask` (the ask's id) shows tafs cloud's words, which
  name no item, and opens Needs you, where the ask is drawn first. It's tagged `ask:{id}`, so an `answered` push naming the same
  `computer_ask` clears that alert and no other (`AlertPayload.parse`). The background `change: "computer_ask"` reads the asks
  again, as before.

Tests: `AsksTest` (the drawn and never-drawn vectors, the stored bytes and headers on both hosts), `AsksModelTest`
(the push, Approve, Decline, and an act with no screen never sent), `AskApproveOnceTest` (the no-body rule, the routes never
asked, the drawn held call and its answer naming the ask, a hold this phone doesn't hold never sent) and
`ComputerAskAlertTest` (the alert's tag and its clear), and `PlanqueAskTest` (a connection's ask drawn from this phone's
read and signed by the approval key naming the ask with no window; another body, a grant no longer pending, another
account's: no frame, nothing sent; a computer's approve whose sign-in lands: this phone's own sheet and yes, naming no ask,
with "Not this account", a hold that ran out and a hash that isn't this phone's; a computer's own landed ask never opening that sheet).

## How a taf uses websites, and sign-in health

Browser batch 2 on Android (contract: [api.md](api.md), "How a taf uses websites: the two ways, and sign-in health"). Every
word is tafs cloud's; the app works out nothing: not which way, not "soon", not whether a run waits.

- **Connect apps** draws both ways at the account level (`ways[]`, `WayCard`): each way's title and line, its two facts and
  its state on the account ("2 sign-ins saved"), with an icon for each way and the state as a pill, above the apps while the
  search is empty. From Android 1.84 they sit in a **Browsers** section (`BrowsersSection`, design/connect-apps-mockup), under
  its heading and line ("Where your tafs browse."), in tafs cloud's order. The cloud browser's saved sign-ins sit under the
  cloud way, set in; with no cloud way sent they come after the ways, and with neither there's no heading. The saved sign-ins
  are one panel (`saved_sign_ins[]`, `SavedSignIns`), one
  compact row each (`SavedSignInRow`): the site's initials, the site, its health line (amber when it needs the owner soon, red
  when it stopped working) followed by tafs cloud's `used_by_words` ("used by Month end and Payroll"), and its `why` behind
  an ⓘ. "used by …" wraps as one piece. A tafs cloud that sends no `used_by_words` gets the `used_by` names listed under
  the line. The row's action is in the accent only when the health needs the owner (soon or stopped), quiet otherwise. Whenever tafs cloud sends the row's `sign_in` action, the row offers it, whatever the
  health, so a saved sign-in can be refreshed without removing the connection (as on the Mac). It opens planque's live
  sign-in view for that connection (`AppModel.openSiteSignIn`). A way or a saved sign-in that can't be read, or has no
  words, is left out.
- **Needs you** lists Home's `sign_ins[]` (`SignInPanel`): `sign_in_soon` with Sign in again and Later, and `sign_in_stopped`
  (a run waits) with Sign in again and Skip this run, each in tafs cloud's words under its `eyebrow` ("Sign-in · needs you
  soon", red when stopped). Later or Skip this run sits beside **Why?** (`why_title`), which shows the `why`; an item with a
  `why` but no `why_title` shows the `why` under the buttons. Later is
  `POST /v1/needs-you/sign-in/{grant}/{site}/later` and Skip this run `POST /v1/tafs/{id}/held-sign-in/skip`, each read again
  after (`AppModel.signInLater`, `skipHeldRun`). An item of a kind this build doesn't know, or without what its buttons need
  (its site, its words, and for Skip this run the taf whose run it skips), isn't drawn. Each row is its kind, connection,
  site and taf together (`SignInItem.key`), so two tafs held on one site are two rows; the same item sent twice is one.
  Each counts in the app's own count when tafs cloud sends none.
- **The taf's setup** (`GET /v1/tafs/{id}/setup`): a browser connection's sheet shows its way (`way_words`, and a `chrome`
  connection's `chrome_name`) and each site of a `cloud` connection with its health line (`connections[].sites[]`,
  `ConnectedSiteRow`), in amber with its `why` when it needs the owner. Signing in again is the connection's own Sign in
  again, as before. Under the workflow, `browsing` (`BrowsingSection`) shows the way's title and line and Coach's reason
  (`why`). Its `switch` button, shown only to someone who may ask Coach about the taf, opens Coach on the taf with `ask`
  written in for the owner to send (`AppModel.askCoachAbout`). Nothing is sent, and the app changes no way itself: a new way
  is a new grant and Card, approved as any Card change. A site without its name is left out; a health without its line, a
  browsing without its way's title, or a switch without its button or ask isn't drawn, and the rest of the setup still
  reads.
- **A route a site refused** ([api.md](api.md), "A route a site refused has no switch"): when `browsing` carries `refused`,
  `BrowsingSection` draws its `words` as sent (`taf-browsing-refused`) and its sites, in the switch's place, and offers no
  button. A `refused` in any shape but null takes the switch away, even one sent beside it, and even one with no words to
  draw (`LenientBrowsing`). A site that isn't text or is blank is left out, and direction marks are taken out of the rest.
  As the iPhone and the Mac do.
- **Watching a run** (`views/RunWatchViews.kt`, as the iPhone's `RunWatchView`): **on since Android
  182**, on the owner's yes, with no switch; iPhone and iPad follow (their `RunWatch.on` is still off). The sheet is a secure window, and so
  is the activity behind it while it's open (`FLAG_SECURE`): the watched page is never in the recents snapshot, a
  screenshot or a shared screen. A `cloud` connection's sheet on the taf's
  setup offers **Watch the run** (`taf.site.watch`) on KIFF to whoever manages the taf (`RunWatch.offered`). It opens a
  view-only sheet with the covered picture of the page the run's latest step ended on, polled every 1.5 s while it's open,
  and the step's words as planque sends them. planque decides what's shown (consent, payment pages, covered fields, its
  `PLANQUE_WATCH` switch), as [ios-app.md](ios-app.md) says under "Watching a run".
  - **The link:** `POST grants/{id}/watch`, signed with this phone's key (`PlanqueClient.startRunWatch`). Only planque's own
    `/browser/watch/{token}` is read: its scheme, host and port, no query and no fragment (`ownsRunWatchLink`); any other
    link reads as ended and is never asked.
  - **The poll:** `GET {link}/frame`, unsigned and never cached (`runWatchFrame`, read by `RunWatchFrame.read`). A JPEG of at
    most 300 KB with its step in `Watch-Step` (base64) and its time in `Watch-At`, or `{held}` (a payment page says so in
    its own line), `{idle}` or `{ended}`, and a 404 is ended. A picture that isn't a JPEG, or any other answer, is never
    shown; one over 300 KB reads as held. A frame is decoded only once its header fits the step picture's bounds (`shotBitmap`:
    4096 wide, 8000 tall, 64 MB decoded, from Android 1.85). Three failed polls in a row say so, with Try again; ended offers Watch again,
    which asks for a new link (`RunWatchTest`, `PictureDecodeSourceTest`).

## Help: Chrome and the emailed code (Android follows)

The words are in (`Words.Help`, from `help.json` in every language); Android's How tafs works does not draw the two sections yet. They follow iOS's rule: Chrome once planque lists Chromes, the emailed code once KIFF says it is available. Until then nothing calls `Words.Help`.

## Pairing a Chrome

Account › **Chrome** (`ChromesSheet`, `ChromesView.kt`) lists the Chromes paired to the account, with Unpair, and **Pair a
Chrome**, as iOS's `ChromesView`. The extension's side, and the contract all three sides build to, is [chrome.md](chrome.md).
The row shows only once planque offers Chromes: its `GET …/chromes` answering 404 leaves `AppState.chromes` null, so planque's
switch decides, never the app. Account reads it when it opens (`AppModel.refreshChromes`). Account reads them when it opens; one opened before planque is ready (the first seconds after launch) reads nothing, so the first grants read that makes planque ready reads them too (`refreshConnections`, `ChromesTest.theRowShowsOnceReadyEvenWhenAccountOpenedBeforePlanqueWas`).

- **A connection no version uses** ([api.md](api.md), "A connection no version uses"): when the taf's setup gives a row
  `unused: {words, remove, confirm: {title, body}}` (only to someone who manages the taf), its sheet shows `words` under the
  status line, and its Disconnect button takes `remove` and asks `confirm`, all in tafs cloud's words. At the tap the app first
  calls `POST /v1/tafs/{id}/connections/{grant}/disconnect-check` with this phone's signed grants read
  (`AppModel.disconnectUnused`). Still unused, it's the usual Disconnect (the fingerprint, planque's signed end). In use now (409
  `in_use`), nothing is disconnected: tafs cloud's words say why, and the setup is read again. A row without every one of those
  words is drawn as before. The app works out nothing about what uses a connection.
- **What removing a connection stops** ([api.md](api.md), "The taf's setup"): when the setup gives a connected row the taf
  uses `removal: {words}` (the live version that stops, a Card waiting for the owner that names its tools), the plain **Remove
  access** confirmation shows those words before its usual line, above the button (`ConnectionRemovalText`,
  `connection-removal-words`). Nothing is refused: the owner reads what stops, then decides. No `removal`, blank words or
  another shape draws the confirmation as before, and an unused row keeps its own words (Android 156; iPhone and iPad follow).
- **Or the phone scans the Chrome's code** ([chrome.md](chrome.md), "Pairing by QR"). **Scan the code in Chrome**
  (`CHROME_QR_SCAN`) opens Google's code scanner (`scanPairingQr`), so the app asks for no camera permission, and **Type the
  code instead** (`CHROME_QR_TYPE`) takes the 25 characters the side panel shows (also offered, with "The code scanner didn't
  open", when no scanner opens). Either goes to `AppModel.claimChromeQr`. It reads the started Chrome, checks its proof
  under the code's secret, claims with this phone's proof, and takes the claim only when it answers the Chrome that was read.
  The sheet only draws the answer:
  - **Claimed:** the match question ("Open the tafs side panel in your Chrome. Does it show K7Q2?", `CHROME_QR_MATCH`),
    with "A web page showing a code isn't your side panel." Nothing is offered for a fingerprint before it.
    - **Yes, it does** (`CHROME_QR_YES`) goes on to the same name, replace and confirm as a typed code's offer.
    - **No** (`CHROME_QR_NO`) ends the pairing on planque (`cancelChromeQr`) and says nothing was paired.
  - **Refused:** a code no Chrome shows now, a proof that doesn't hold, and a code that isn't one each have their own line,
    and nothing is claimed.
  - **Closing the sheet** with a claimed code not yet confirmed (at the match question, or after Yes) ends it on planque
    (`abandonChromeQr`, in the model's scope), rather than leaving its code held until it expires.
  - The typed code and the match question are kept off screenshots, as the phone's code is. Tests:
    `ChromeQrSheetTest` (the screen) and `ChromesTest` (the claim). The iPhone follows.
- **The phone shows the code.** `POST …/chromes/pairings` gives the lookup. The phone makes the 17-character secret itself (about 83 bits, so the proof planque keeps under it can't be tried offline), shown in groups of four (`K7QF-29XM-DPQR-STVW-XYZ2-3`)
  (`ChromePairing.newSecret`, `SecureRandom`) and never sends it. It shows `lookup-secret` with "Pair only a Chrome on a computer
  you're at", and while it does both the sheet's own window (`DriveSheet(secure = true)`) and the activity's are secure, so no screenshot, recents thumbnail or shared screen shows it (`ChromeSecureSheetTest`).
  `ChromePairingInProgress` leaves the secret out of its `toString`.
- **The code can be selected, and Copy copies it** (`CHROME_CODE_COPY`): the code is typed on another device, so it's carried there
  on the clipboard (the owner's ask, 22 Nov). It's copied as a key is (`copyKeyForAMinute`, label `tafs.chrome.code`): marked
  sensitive (Android 13 and later, so the system's preview never shows it) and taken off the clipboard after a minute if the
  clipboard still holds it, never the person's next copy (`ApiDoorScreensTest.aCopiedChromePairingCodeIsSensitiveAndGoneAfterItsMinute`).
- **It shows a Chrome only once that Chrome's proof holds** under the secret (`ChromePairing.extensionProofHolds`, compared in
  constant time), over its key and its KIFF device's offer (`kiff_offer`, empty when it sent none), so planque can swap
  neither. That offer must be KIFF's `kiff.pair.v1` for a `chrome` `extension` in `software`, with no approval key
  (`PairQr.readChromeExtension`, as iOS's `PairingRequest.read`); any other is refused. The sheet reads the pairing every 2 seconds. An offer that doesn't hold means another extension used the
  lookup: nothing is paired, and the sheet says so (`chrome.refused`). So does a pairing planque marks `contested` (more than
  one Chrome tried the code, so it's spent). An expired pairing says `chrome.expired`.
- **One fingerprint, naming the Chrome, signs the confirmation** with the **approval key** only (`signCritical`):
  `tafs-chrome/pair/v1` over the pairing, the Chrome key's SHA-256, the name, this phone's approval key and its proof under the
  secret. The Keystore's DER signature goes as raw `r‖s` (`ChromePairing.rawSignature`), and the extension checks it itself.
  - **A phone without an approval key can't pair.** Unlike iOS, Android's other key signs with no prompt the Keystore enforces,
    so it could never stand for the owner's presence when a sealed value is released. Pairing says so instead of starting.
- **Its view-only KIFF device is paired before planque hears the confirmation** (`POST /v1/me/pairings` with the offer's
  fields, signed by the approval key, as Add a device pairs a computer), so a Chrome is never confirmed without its device.
  Where the extension checks one-touch (`one_touch`, its `one_touch_proof` holding under the secret), **one fingerprint signs
  both** under one `kiff.requests.v1` signature (`AppModel.confirmChromeOneTouch`), as iOS does behind one Face ID. An older
  extension gets a second fingerprint for the device. KIFF's refusal, in its own words, confirms nothing.
- **Re-pairing replaces, never adds** (docs/chrome.md "Your Chrome" 1). When Chromes are already paired, the offer shows
  **Replaces** (`chrome.replace_title`): each paired Chrome, and "A new Chrome (replaces none)". The pick starts on the Chrome
  with the offer's `profile_id`; else (a reinstalled extension has a new id) the one paired Chrome on the same browser and system; else
  none, never a guess between two (`ChromePairing.replacedBy`, as iOS's `ChromeReplace.preselect`). With a Chrome picked:
  - "Moves to this Chrome: {sites}" lists what moves. That is only each connection planque lists live on the old Chrome whose
    `chrome_sites_sig` (this phone's own signature at approval) verifies with this phone's approval key for that Chrome
    (`ChromePairing.carriedFrom`, `AppModel.chromeMoves`), at most 50. Never planque's sites as given. Another key's, another
    Chrome's, wider sites, one not listed live, one carried before (no signature of its own): none move.
  - A connection carried here by an earlier re-pairing has no signature of its own. It moves again only as the pairing that
    carried it vouches (planque#373's `paired_with`, `ChromePairing.pairingVouches`):
    - that pairing's `phone_key` is this phone's approval key;
    - its signature holds over the extension's pairing bytes, alone (`tafs-chrome/pair/v1`) or in the one-touch form
      (`kiff.requests.v1` beside KIFF's request, never beside itself);
    - it names the connection with exactly its sites.

    planque also checks that the pairing was made for that Chrome's key. The Chromes list doesn't carry the key's hash, so the
    phone can't.
  - "{name} is unpaired once this one is paired." The connections that don't move end with it, as Unpair does.
  - Just before the fingerprint, the Chromes and connections are read again, as iOS does, and the list is checked again. It
    signs only if that's the list the owner was shown. If a connection ended or the old Chrome went meanwhile, nothing is
    signed: the sheet says "What moves to this Chrome changed, so nothing was paired. Check it and pair again."
    (`chrome.replace_changed`) over the new list. A read that fails signs nothing either, with its own line (`ChromesTest.aRePairingSignsOnlyWhatTheOwnerWasShownReadAgainJustBefore`).
    The pick keeps its start (same profile, else the one alike) until the owner taps a row, so a Chromes list that arrives
    after the offer still starts on the right one. The check runs once per change, not on every redraw.
  - The confirm sends `replaces` to planque, and `carried: [{grant, sites}]` goes inside the signed pairing body the extension
    checks, so planque can't change it. With "A new Chrome" picked, it's a first pairing, as before.
- **Each Chrome says what it's used for** ("Your Chrome" 4): "Used for {sites}" (`chrome.used_for`), the sites of the
  `connections` planque lists on it (`Chrome.connections`, `chromeSites`). planque decides which are live (asked for or
  approved, not ended or failed), so the app keeps no status rule of its own. A planque that doesn't list them shows nothing.
- **Unpair** is signed by this phone, with no prompt, since it takes power away. Its question says what it ends, from the same
  list: "Unpairing ends the connections that use it: {sites}…" (`chrome.unpair_ends`). The extension wipes itself at its next
  connect.
- **Approving a grant for the owner's own Chrome** (`browser.driver` = `extension` in the grant's request, read in
  `GrantRequest.browser`) sends `chrome_sites_sig` with the approve body: the approval key's signature over
  `tafs-chrome/sites/v1` of `{chrome_id, grant, sites}` (`ChromePairing.sitesSignature`), raw `r‖s`, signed behind that
  approval's one fingerprint (`signCritical`, so a debug phone with no lock gets no demo signature). planque approves such a
  grant only with it, and the extension runs nothing outside those sites. Such an approval never rides an approval window:
  it opens none and taps none, in Coach's step and in Connect again alike, and the app never offers `tools_and_cards` for
  it, since Android's approval key signs once per fingerprint. A grant that names no Chrome or no sites is refused before
  anything is signed; in Coach's step the sites are signed only when the grant held, the one shown and the ask's body share
  one digest. The signature is added by the phone, never by tafs cloud.
- **The bytes:** `ChromePairing.sitesBytes` and `sensitiveBytes`
  build `tafs-chrome/sites/v1` over `{chrome_id, grant, sites}` and `tafs-chrome/sensitive/v1` over `{chrome_id, grant, site}`,
  as iOS's. `ChromePairing.isSensitive` marks the sites the extension blocks unless the owner allows them by name: the
  extension's list and label pattern, with the host read as its `hostOf` reads it (lower case, an ideographic full stop as a
  dot, no trailing dot). `ChromePairingTest` checks all three against vectors/chrome-grant.json and chrome-sensitive.json.
- Its lines are `chrome.*`, shared with iOS.
- **Tests:** `ChromePairingTest` (the shared vector with and without `kiff_offer`, a refused proof, the KIFF offer read only
  as a Chrome extension in software, raw `r‖s` verified as P1363, the sites signature over vectors/chrome-grant.json's bytes,
  and its refused cases), `ConnectWindowTest` (a grant for the owner's Chrome: one fingerprint, no window, `chrome_sites_sig`
  verified with the approval key; with no sites, nothing signed or approved) and `ChromesTest`:
  - the row only once planque offers Chromes;
  - an offer shown only on its proof, and the secret never in a request;
  - one fingerprint naming the Chrome, and the approval key's `r‖s` verifying where the device key's doesn't;
  - a closed prompt sends nothing;
  - an offer whose KIFF device could approve, or whose proof leaves it out, is refused;
  - the KIFF device paired by the approval key before planque's confirm, and KIFF's refusal confirming nothing;
  - Unpair with no prompt.

  `ChromePairingTest` also checks the re-pair: what's carried (only this phone's verified signature for the old Chrome),
  the pick's start (same profile id, else the one alike, never two), and the carried connections inside the signed bytes
  (the vector's `signed_bytes_with_carried`).

### Sealed fill: not on Android

The phone's half of a sealed sign-in fill (the release card, its two fingerprints, the seal, the release's bytes and the phone's
own saved sign-ins under Account) was built behind a switch that never came on, and is deleted. A held step
that fills a sign-in value in the person's Chrome is still read as one (`HeldCall.needsRelease`, from the block as sent: a
`release_fields`, `sealed_fill` or `fill` that isn't null, or a block that isn't an object), drawn as any step with
"releaseUnreadable"'s line, and only Refuse is offered. No way of answering on the phone allows one: Approve once, an answer
signed elsewhere, extra room and "Allow this from now on" are refused (`SealedFillCardTest`).

### A held step in Chrome

A step a taf takes in the owner's Chrome that KIFF holds is a hold like any other, drawn in Needs you with KIFF's amount, action
and reason. KIFF keeps planque's words for the page on the hold (`browser` on the held call: docs/chrome.md, "The phone
approval card"), and the card draws them under KIFF's own lines, never in their place (`BrowserStepBlock`, as iOS's):

- the site large, the full origin small, as sent (an internationalised domain stays in its xn-- form), and which
  Chrome ("In Work Mac", `chrome.held_in`);
- under "On the page" (`chrome.held_page`): the element's own label as planque read it ("Click “Place order”") first,
  then the page's title and an excerpt of at most 600 characters, masked by planque. **The label is the page's words, so
  it never becomes the card's summary**: that stays KIFF's, the tool's, as for any hold (`aHostileLabelNeverBecomesTheSummary`);
- under "In the basket" (`chrome.held_basket`), a checkout's lines, one each and at most 20 ("2 × Blue pen · 3.00"); the total is KIFF's
  amount, at the top.

Each piece is plain text, one paragraph, with no character that reorders or hides words (`KiffMapping.browserStep`, as the
taf's own line). A block with no site or no action draws nothing. With no block (until KIFF carries it, or any other hold),
the card is as it was. KIFF adds the block's digest to what the phone signs for the hold, so the words approved are the words
shown. Tests: `BrowserStepCardTest`.

**The picture before a step** (`ChromeShotSheet`, as iOS's `ChromeShotView`; docs/chrome.md, "Screenshots of a run's acts").
The page as the Chrome showed it just before a taf's step acted, read from planque's owner route (`GET
/v1/accounts/{tenant}/chromes/screenshots/{step}`, signed by this device as the Chromes list is; `AppModel.chromeScreenshot`).
The bytes are shown only when they're the kind planque says (a Chrome's WebP; from Android 1.84, a hosted browser's step,
`hosted: true` with `type: "image/jpeg"`, as JPEG bytes, and neither taken for the other), at most 120 KB, and hash to the
`sha256` planque sent, and its pixels are decoded only once its header says it fits: no wider than 4096, no taller than 8000, and its pixels within 64 MB decoded (four bytes each), as Windows' and Linux's readers bound it, so a small file can't claim a huge picture (`shotFits` and `shotBitmap`, Android 1.84; the 64 MB cap from 1.85)
(`ChromeScreenshot.read`), and only when it is the step asked for. Under the picture: when it was taken, and "Kept for 30 days, then deleted." A 404 reads "No
picture is kept for this step" (none taken, past its 30 days, or planque's switch off). Anything else, including a picture
that doesn't check out or planque not ready to be asked, reads "The picture couldn't be loaded", never as a picture.

**Which browser took it.** planque's list marks a picture the cloud browser took with `hosted: true` (absent on a paired
Chrome's). `ChromeShotRef.hosted` reads only `true` as the cloud browser's, and a mark that doesn't read never drops the
picture. The receipt's row and `ChromeShotSheet` then say "In the cloud browser" (`chrome.shot_from_cloud`, `shotMark`);
a paired Chrome's picture has no line. Test: `ChromeScreenshotTest.theCloudBrowsersPicturesAreMarkedAndAChromesAreNot`.

A Record line's receipt (`ReceiptSheet`) opens it: the receipt asks planque for the pictures kept for the line's operation,
KIFF's `proposal_id` (`GET /v1/accounts/{tenant}/chromes/screenshots?op=…`, device-signed with the query covered;
`AppModel.chromeShots`), which answers step ids and times, oldest first, at most 20, without bytes. One **See the page before
this step** per picture, each opening the sheet for its step. None listed, a planque without the route (404), a read that
fails, or signed out and the sample: no link, and the receipt is as it was. planque lists none while its switch is off, so
no receipt shows a link today. Tests: `ChromeScreenshotTest`.

## Signing in with your other phone

A new tablet can be added from a phone that's already signed in, with no browser:
the sign-in sheet's **Sign in with your other phone** (KIFF's pairing contract for phones; the
approving side is [Pairing a computer](#pairing-a-computer)). A phone isn't offered it: it always
signs in with KIFF itself, so being added from another phone is only for a tablet, as on the iPad
(`offersPairSignIn`, from `ThisDevice.tablet`). It opens from the welcome's **Sign in with your phone**, under Continue
and after the same tick, and shows the phone way only: its QR from the start and "Scan with tafs" (`SignInSheet`). KIFF's
own way is the welcome's Continue; there is no device-code sign-in, so every sign-in carries the ticked terms version. A
token that lands just as the person leaves is ended at KIFF with its own bearer and never kept (`AppModel.takeSession`). Signed in either way, the sheet shows
**You're connected.**, "Let's build great things together." and **Let's go**, under the mascot (no words in the
image), before it closes onto the app (`SignedInCelebration`). Let's go is then the one way on: the sheet's Cancel is gone.
It turns to "You're connected." the moment the session is taken (`AppState.mode` becomes `kiff`), as Home draws under it;
the account's own reads (its tafs, AI consent, the approval key, alerts) go on behind it, never before it. It still shows
on every sign-in: once per account waits on tafs cloud's field.

1. **The offer** (`kiff/Pairing.kt`, `PairOffer.make`): the same `kiff.pair.v1` QR as a computer, with
   `platform: "android"`, `kind: "keystore"`, `device_kind` (`android_phone` or `android_tablet`),
   both of this phone's keys, a fresh 32-byte nonce and an expiry 4 minutes 30 seconds ahead, under
   the contract's 5. The approval key is required, so a phone with no strong biometric can't be
   paired: it says "This phone can't hold a key, so it can't be paired. Sign in with KIFF instead."
2. **The screen** (`views/PairSignInView.kt`) draws the QR itself (zxing's encoder, error correction
   M, dark on white), says how to scan it from the other phone ("Account → Devices → Add a device"),
   and shows the 6-character code the other phone asks about, then "Waiting for your other phone…".
   Cancel goes back to the welcome, where Continue is KIFF's own sign-in.
3. **The claim** (`AppModel.finishPairSignIn`): `POST /v1/pair/claim` with no session, every 3
   seconds or more, with the nonce, the device key and a proof: the device key's signature over
   `kiff.pair.claim.v1`, the nonce and sha256 of the key in hex, made once with no prompt. KIFF
   answers pending, slow down or expired as the device sign-in does. Once the other phone
   approves, its answer is used like any sign-in's (`useSession`), and the approval key's check
   after a sign-in confirms KIFF holds this phone's key.
4. **An offer that runs out** is replaced by a new one, which says "That code expired, so here's a
   new one."; anything else KIFF refuses (`invalid_proof`, say) stops with Try again.

Tests: `PairSignInTest` (the shared check-code vector, the claim message, the QR read by the
approving side's own reader, the drawn QR decoded back, the claim's proof verified, the 3-second
pace, expiry, a refused proof, a phone with no approval key) and `PairSignInViewTest` (the screen).

## The calendar

As iOS's (`docs/ios-app.md`, "The calendar"): the tafs' scheduled work still to
come (kiff/tafs#534), opened from the sidebar's Calendar on a tablet (the Overview then
draws no calendar button of its own, as the iPad's) and from the home's header on a phone.
`views/CalendarView.kt` draws Day, Week and Month, Week first; `model/Calendar.kt`
(`CalendarMath`, `CalendarLayout`, `CalendarState`) counts dates, groups and picks
the layout exactly as iOS's does, and the titles are the same words. Every
occurrence, with its `day`, `time` and `minute` in the account's zone, is tafs
cloud's (`TafsCloud.calendar`, `GET /v1/calendar`); the app converts no zone. What
it shows is kept in `AppState`, so a rotation keeps it, and a new account starts
afresh. A tap opens the taf. Read-only; no new dependency. On a phone the week strip scrolls the
selected day to near its middle, so it's never cut off at an edge when seven days don't fit (`stripScrollIndex`), and
each hour's label is in Latin figures read left to right in every language (`hourLabel`), as the header's date is; in
Arabic the hour used to come out in Arabic-Indic figures beside a Latin ":00" and read "00:١٨". Tests:
`CalendarTest.kt`, `CalendarLabelsTest.kt`.

## Files

What the account's tafs make in their runs (a report, a sheet, a document), kept 30 days from the run for everyone on the
account, as mockup v2.1 draws it. It reads tafs cloud's Files routes. **On since Android 125
(1.41.0)**, on the owner's yes of 19 Nov; its switch (`FilesFeature`) was removed on 21 Nov, so `MainActivity` always makes the
model. Where `LocalFiles` is null (a preview, a test), Account, a taf's page and its chat draw nothing of it
(`withNoModelNothingOfFilesIsDrawn`).

- **The store** (`FilesStore`) is tafs cloud's four routes and nothing else (docs/api.md, contracts/files-*.json): `list`
  (`GET /v1/files?taf=&run=&chat=`, paged by the last id read, `?after=`, with `next`, newest first), `file`
  (`GET /v1/files/{id}`, with its preview: a text file's first 4 KB as plain text),
  `download` (`GET /v1/files/{id}/download`, a 60 s link this phone fetches with `fetch`, never gives out) and `delete`
  (`DELETE /v1/files/{id}`, for anyone on the account, gone for everyone). A file (`KeptFile`) carries its name, media type,
  size, when it was made and when it goes, its taf (by id, and `taf_name` as named at delivery), its run and its chat.
  **`TafsCloudFilesStore`** is the real one (`AppModel.filesStore`, in `MainActivity`): `TafsCloud.files`, `file`,
  `fileDownload` and `deleteFile`. A file already gone answers Delete as gone. The short link's bytes are read by
  `TafsCloud.signedBytes`, over HTTPS only and with no token of the person's, since the link is signed for its one object. A file
  whose times can't be read is left out of the list, never drawn with guessed ones. `StubFilesStore` holds four sample files of
  the sample tafs (Late parcels, Support replies, Lead follow-up: CSV, Markdown and plain text) in memory, for the screens' tests.
- **The model** (`FilesModel`) reads every page, keeps the list, the view (All, By taf, By run), the taf chip, the file open,
  and Delete's question. A failed read keeps what was shown, with `ErrorWords`' line.
- **Shown cleaned** (`FileNames`): a name without its path (what follows the last `/` or `\`) and without control or
  direction characters (U+202A–U+202E, U+2066–U+2069, U+200E, U+200F, U+061C), its id where nothing's left; a preview the same,
  keeping its lines and tabs. The preview is drawn as plain text only, never Markdown or HTML. A file's type is its name's
  extension, else its media type ("CSV").
- **The entries:** Account's "Files" row under People & apps (a KIFF account), "4 files · kept 30 days" or "None yet · kept 30 days"
  (`files.account_row`, `files.none_yet`); **a taf's one way into its files, first on its header's line, "Files · Version 5 ·
  live"** (`TafFilesEntry`: the owner's test of 125, 19 Nov, and the mockup's option A, as iOS's): "Files" in the page's ink with
  its count when it has files kept now, at least 48 dp like the version beside it (now 48 dp too), said to TalkBack as "Files, 2
  files from its runs", and there with none yet too, opening its files By run (the Card tab's Files row is gone); and in a taf's chat, under the last answer of each chat
  session, a chip per file of that chat (its name, type and size) and the date they're kept until. A chip opens the file on its
  own: closing it goes back to the chat.
- **The list:** All (newest first, by day, in the account's zone), By taf (each taf and its count) and By run (each run, its taf
  and time); "All tafs" and a chip per taf narrow it. Each row: the file, its taf, its size as the phone writes one, and when it
  goes, counted to the account's midnight: "goes today" (or past), "goes tomorrow", "goes in N days" (`Goes`). Then
  `files.kept_line`; with no file, `files.empty`.
- **A file:** its preview (cut at 4 KB, tafs cloud's `preview_truncated`, it says `files.preview_start` under it, so a start never
  passes for the whole file), **Download** and **Share**, then Made by (`taf_name`), In the run, Type, Size, Who sees it
  (Everyone on this account) and Goes away ("{date} (30 days after its run)"), See it in the chat (its taf's page) and **Delete
  now** apart at the end. Download writes the bytes into the phone's Downloads through MediaStore (no permission from Android
  10), then "Saved to this device". Share writes the bytes as a file into the app's cache (`kept-files/`) and offers it through
  the share sheet by the app's FileProvider: the file itself, never a link. That copy is cleared on sign-out, with opened files
  and exports (`KeptFilesTest`). Delete now is asked first ("Delete "{name}" now?"
  and what it means), then sent, and the file is off the list with "Deleted for everyone".
- **A tablet** (600 dp or more for Files, beside the sidebar from `WIDE_DP`): the list and the file side by side, "Pick a file
  to see it here." until one is. On a phone it's a sheet, and the file takes the list's place, with Back.
- **Left out:** the mockup's counts over the list (files, total size, going this week) and the run's result line on By run,
  which have no words or data yet; "Also sent to", which v1 drops; drawing a PDF or an image preview (the 60 s link isn't
  fetched yet).
- Tests: `TafsCloudFilesStoreTest` (tafs cloud's contract answers read as the app reads them, the query and paging, the short
  link read with no bearer and over HTTPS only, Delete, a file gone), `FilesModelTest` (the stub's filters and pages, the groups, the days left at the account's midnight, names and
  previews cleaned, Delete asked first and gone for everyone), `FilesScreensTest` (the switch off, the entries, the list's
  views, a file, Delete's question, the tablet's two panes).

## Deleting a conversation

The person's own Coach conversations can be deleted for good from Previous conversations (`PreviousConversations`,
`CoachChats.kt`), on tafs cloud's `DELETE /v1/tafs/{id}/chats/{session}` (docs/api.md). Archiving still takes one out of the
list and keeps it; deleting is the way to erase it.

- **Where:** a long press on a conversation asks about it by name, Archive (or, under Archived, Put back), and under that the
  delete item. It opens a second question, again by name: the title, what goes and what stays, Delete and Cancel. Nothing is
  deleted before that second yes.
- **The words are tafs cloud's,** in the person's language: each chats-list read (`GET …/chats` and `…/chats/archived`) sends
  `delete: {item, confirm_title, confirm_body, confirm_button, failed}`, kept in `AppState.coachDeleteWords` from the last read
  that sent them, so `failed` is on hand when the network isn't. Any word tafs cloud doesn't send (an older cloud) is the app's
  English stand-in (`DeleteChatWords`, listed in `app/strings/android_kept.json`); there are no keys of the app's own for them.
- **What the app does with tafs cloud's answer** (`AppModel.deleteCoachChat`), deciding nothing itself:
  - **200:** the conversation leaves both lists. The one on screen gives way to a new conversation, so its thread leaves the
    phone and the watch's kept copy of Coach's chat is put empty (`WatchChats.changed`: a chat the watch was given that has left
    the phone is put empty, once). Files opened from it are cleared from the phone's cache too (`openedFiles`, only a cache, so
    all of it goes), so no copy outlives "deleted for good".
  - **404** (never this person's, a job's thread, or already gone): it leaves the lists, with nothing said.
  - **409** (its run is working or waits on a card): it stays, and the refusal's own `error` is shown; the stand-in only if it
    has none.
  - **Anything else, the network included:** it stays, with tafs cloud's `failed` line from the last read, or the stand-in.
- **Not here yet:** a taf's own chat has no list of conversations on Android to delete from; the route serves it once there is
  one. Chrome follows on its own.
- Tests: `CoachConversationsTest` (each answer above, tafs cloud's words and each stand-in, the opened files' cache cleared only on a delete that went through), `WatchKeptPhoneTest` (the watch's
  copy put empty once), and `CoachChatsMenuTest` on a device (asked again by name in tafs cloud's words, Cancel deletes
  nothing).

## From your watch (W11)

The watch's Coach conversations on the phone, one a day, read only, as the iPhone's are (docs/watch-app.md, W11). **On since
Android 124 (1.40.0)**, on the owner's rule of 19 Nov that a finished, reviewed feature goes on at once; tafs cloud's routes are
live (tafs#1463). Its switch (`WatchDaysFeature`) was removed on 21 Nov, so `MainActivity` always provides the store; tafs cloud's
own switch still decides (a 404 draws nothing). Where `LocalWatchDays` is null (a preview, a test), Coach's Previous conversations
draws nothing of it and asks nothing (`withNoStoreNothingOfTheWatchIsDrawn`).

- **The store** (`WatchDaysStore`) is tafs cloud's two routes and nothing else, with the session, under the same switch as
  `GET /v1/watch/asks`: `days` (`GET /v1/watch/days`: the days, newest first, each `date` and `count`, and `today`, the
  account's day) and `day` (`GET /v1/watch/days/{yyyy-mm-dd}`: its `turns`, oldest first). A 404 (`watch_off`) is the switch
  off: null, nothing drawn. **`TafsCloudWatchDaysStore`** is the real one (`AppModel.watchDaysStore`): `TafsCloud.watchDays`
  and `watchDay`. Each day and turn is read on its own (`WatchDaysWire`): one that can't be read is left out, never the list,
  and a date or a time that can't be read is never guessed. `StubWatchDaysStore` holds sample days of the sample tafs (Late
  parcels, Support replies, Lead follow-up) as tafs cloud's JSON, read the same way, for the tests.
- **The section:** in Previous conversations, under the chats and above Archived, "From your watch"
  (`coach.chats.from_your_watch`) and a row per day in tafs cloud's order: its title and how many requests, as a number. A
  day's title is "Today" (`calendar.today`) when it is the account's today as tafs cloud gives it, else the phone's own today
  where tafs cloud gives none, so a person in another zone than the account's sees it on the right day; any other day is the
  platform's weekday, day and month in the app's language (`getBestDateTimePattern`, "EEEEdMMMM"). No section, and never an
  error, when tafs cloud's switch is off, it has no day, or the read fails.
- **A day** opens in the sheet's place, with Back (`coach.chats.back`) and Done: its turns in tafs cloud's order. Each is
  "⌚ Sent from your watch" (`coach.chats.sent_from_your_watch`) and when (the platform's short time, in the account's zone),
  the person's words (`said`), then the taf that took it, by name, and its `line`, else tafs cloud's `words` for the state,
  whatever the state: the app never words a state of its own. A turn with `reply_to` is drawn indented under the one before
  it. A read that fails says "The conversation couldn't be loaded: {why}" (`coach.conversation_not_loaded`, with `ErrorWords`'
  line) and Try again.
- **Read only, kept nowhere:** no box and no send on a day (a reply goes on in a Coach chat); the days and turns are read
  when shown and held only while on screen. Leaving a day cancels its read, so a late answer is never drawn.
- Tests: `WatchDaysTest` (the switch off, tafs cloud's switch off, no days and a failed read, the days and their counts, the
  account's Today a day behind the phone, a day's turns, line else words, an unknown state, a reply indented, no reply control,
  a failed day and Try again, both answers read with and without their optional parts, 404 as off).

## Illustrations

The owner's approved boards 1–10, drawn as shapes in `design/Illustrations.kt`, never image files, and with **no letter,
number or word** in any drawing (rule 14). Every word on those screens stays the screen's own. Each drawing is hidden from
TalkBack, keeps its board's proportions, and is scaled to the room it gets (`Illustrated`, about 180 dp tall at most on a
phone), so a short screen gets a smaller drawing rather than a scroll. Cards are `Theme.panel` and the marks are the theme's
amber and the brand's sweep, so light and dark both read. The boards are placed as iOS places them (docs/ios-app.md,
Illustrations):

| Board | Drawing | Where | Shown when |
|---|---|---|---|
| 1 First run | `FirstRunArt` | `OnboardingView` | always on the welcome, in place of the mascot |
| 2 No tafs yet | `NoTafsArt` | `HomeView` | no taf, and no job listed |
| 3 Brief, nothing to decide | `BriefClearArt` | `BriefView`'s decisions | the brief has no decisions |
| 4 All halted | `AllHaltedArt` | `HaltSheet` | Halt all, once every taf reads halted |
| 5 An app connected | `AppConnectedArt` | `SecureKeySheet`'s receipt | after a key is given |
| 6 Needs you, nothing waiting | `NeedsYouClearArt` | `NeedsYouView` | nothing waiting, above its line |
| 7 Coach, nothing or one taf | `CoachStartArt` | `CoachIntro`; Coach's start; an empty conversation | not improving a taf, with at most one taf |
| 8 New taf, small | `NewTafArt` | `HomeRecipes`, beside Say it in your own words | in the gallery's create mode |
| 9 Coach starting (tablet) | `CoachLoadingArt` | Coach's start, before it has started | a wide screen only |
| 10 Overview (tablet) | `OverviewArt` | `OverviewView`, under its title | the tablet's Overview |

`IllustrationsTest` draws each in light and dark (written with `-PphoneScreenshots` for a look beside its board), and
`IllustrationPlacementTest` checks that each screen draws its board and that the drawings hold no text, string or image.

## The mascot

`design/Mascot.kt` draws the mascot in one of its five states (Idle, Calling, Working, Needs you, Success), each state's
still from `docs/brand/mascot/` (copied byte for byte into `res/drawable-nodpi/mascot_<state>.png`). How it moves is tafs
cloud's: Home's `look.mascot_motion` (docs/api.md), kept as the last read said and `simple` before the first (`AppModel.mascotMotion`, a flow of its own), and any value
this build doesn't know is `simple`. `simple` and `rich` both move the body, as `vectors/mascot-motion.json`'s
`body.drawn_under` says; with the device's animations off (Remove animations) it's always the state's full still, followed
live.

The body's motion (`design/MascotBody.kt`, `vectors/mascot-motion.json` `body`): each state's body still, from
`docs/brand/mascot/body/` (copied byte for byte into `res/drawable-nodpi/mascot_body_<state>.png`), is moved, scaled and
turned about its pivot every frame, as a function of the time since the state began. Idle breathes three times (9.6 s) and
Success jumps once (2 s), only on a change to it, never on appear; then each shows the state's full still. Both are timed
from the change, as the iPhone times them, so one that began and ended while the app was away shows its still on the return. Calling bobs,
Working wiggles and Needs you hops while the state lasts. Around the body, as before: two cyan rings for Calling (d across
at scale 1, from 0.9 to 1.25, stroke max(1, d / 60)), six turning violet dots for Working, and an amber glow for Needs you
(1.1 × d, a radial gradient solid to 0.55 of its radius, never a blur). `MascotBodyTest` checks every pinned sample and the
stills against the file; `MascotMotionTest` checks the rings', dots' and glow's numbers. It moves only while the app is
resumed (off screen, in the background or locked it rests on its still). Screen readers skip it. Talk's button and the call
screen draw it moving (`VoiceViews`); Home's rows draw the state's still.

## Right to left

The app is laid out right to left in a right-to-left language (`supportsRtl`), for Arabic and Hebrew as the global launch adds
them. Compose mirrors the layout itself: the tablet's sidebar is on the right, rows read from the right, and a switch's on is
on the left.
- **Every drawable that points a way mirrors itself** (`android:autoMirrored="true"`: the calendar's previous and next, the
  tablet sidebar's fold), **except Back.** A row's chevron isn't a drawable: it's a text caret (next point), since the mirrored
  drawable after a taf's version line still pointed right on one Arabic phone (178, an OPPO, also after a fresh start), where
  every text caret pointed left. Back (`ic_back`: Calendar's way back to Tafs, Coach's close, a
  taf's page, Setup, the mission log) points left in every language, so going back reads as sliding the page away to the
  left, right to left too. `RtlTest` keeps the rules: Back is the one directional drawable
  without the mirror, and no Material arrow isn't `Icons.AutoMirrored`.
- **No direction character from a server reaches an approval** (`KiffMapping.visible`): U+202A–U+202E, U+2066–U+2069,
  U+200E/U+200F and U+061C are taken out of what KIFF, a vendor, a taf or tafs cloud sends, wherever it's drawn beside an
  amount or an answer: a held call's summary, reason and Details (payee, IBAN…), the record's entries, a Card's title and
  rule labels, KIFF's lines on every signing screen (a draft's Cards, Coach's Cards, versions to allow: `DraftCard.kiffShown`, as
  the Card in force's `shownLines`; lines left blank by that are none, so a Card that opens something is refused unworded),
  a connection's health line and its Why? (Connect apps, a site's row), a notification's title and body, and the watch's Needs you; and every line `KiffMapping` builds from a server
  value: a vendor's quoted message, a tool's or vendor's name in words, and a taf's name, job and status lines. So a payee name can't make an amount or an IBAN
  beside it look reordered. Any other control character is a space; right-to-left letters stay (as iOS's #1547).
- **A notification reads in the language's direction** (`push/directed`): the phone draws its title and text with no
  paragraph direction of the app's, so in a right-to-left language each that holds a right-to-left letter (bidi class R or
  AL, read from the shared table contracts/unicode/bidi-r-al.json, copied in `push/BidiRAl.kt`, never the phone's own Unicode
  data, which is older on older Androids; `BidiRAlTableTest` checks the copy and every code point) starts with a right-to-left
  mark (U+200F), put back after tafs cloud's own direction characters are taken out. A line
  that starts with a name, a figure or "taf" then still reads right to left, as tafs cloud does for an iPhone's alert
  (`inDirectionFor`); a line with no such letter, such as a taf's English name alone ("Refunds!"), stays as it is. It goes
  paragraph by paragraph: a body with a newline, or any other paragraph separator (bidi class B), marks each paragraph by its
  own letters, so an English first line and an Arabic second line in `bigText` each read their way. `RtlLinesFlowTest` runs
  the shared cases (contracts/flows/rtl-lines.json) against it; their `open` cases aren't decided yet.
- **A value inside a right-to-left line is set apart** (`Res.isolated`): in Arabic, Hebrew and the other right-to-left
  languages, each text value `Res.s` and `Res.p` fill in is wrapped in U+2068 … U+2069 with its own direction characters
  taken out, so a Latin name or an amount keeps its direction without turning the sentence (as iOS's #1557). Left to
  right, values are as passed. The rule is `watchlink`'s `Bidi`, so the watch fills its lines the same way
  (docs/watch-wear.md). A count (`%d`) is written in the line's language's digits, as `String.format` does: Arabic-Indic
  in Arabic (٣ for 3). An amount or a code, sent as text, stays as sent. **What the app copies** (`Res.clip`: a key, an address, a receipt, a sign-in link, a
  message, an answer) carries no direction character.
- **Every line follows the one right-to-left rule** (`design/Text`, in `design/DirectedText.kt`; every screen imports it, not
  Material's `Text`): on a screen whose language reads right to left, each paragraph of a line (split at bidi class B) reads
  right to left when it holds a right-to-left letter (bidi class R or AL, the same yes or no as a notification's mark), and is
  read as written when it holds none. So "1 taf يعمل." and "Open a page: يفتح صفحات على aemet.es." read right to left with
  their parts in order, and "Refunds!" alone stays left to right. A line laid out at its start sits on the screen's side, every
  paragraph of it, whichever way each reads (the flow's `align`): a site typed as an answer sits at the right in Arabic, as an
  Arabic answer does. A centred or justified line is its view's own. On a left-to-right screen each paragraph reads in its own
  letters' direction (`TextDirection.Content`, as Android's own text does) and sits at the left. Nothing in the line changes:
  the direction is a `ParagraphStyle` over each paragraph, not a mark, so what's selected or copied is what was sent.
  `DirectedTextTest` runs the shared cases (contracts/flows/rtl-lines.json) through it, `RtlCardLinesTest` measures where a
  Coach card's lines and a two-paragraph line sit on screen, and `RtlHomeLinesTest` lays out Home's two lines.
- **A closed disclosure points along the line** (`disclosure`, `Directions.disclosure`): bidi doesn't mirror a text arrow, so
  the "worked" line, Coach's details, a key's details and how a Card counts draw "▸" left to right and "◂" right to left, as
  the right-to-left languages' own words do; open, it's "▾". `RtlTest` refuses a "▸" written in a view.
- **A row's chevron points towards the line's end** (`forward`, `Directions.forward`/`back`): "›" left to right, "‹" right to
  left, for every row and line that opens something (Files, a brief's evidence, a record's case, Home's jobs, a taf's version
  line and its Card line) and the split view's fold handle, written as the plain glyph and chosen from the screen's direction
  as it's drawn, so it turns when the language changes on an open page (`TafHeadTest`). After words on the same line Android draws it as written. Alone in its own
  text it would be laid out in the screen's direction and drawn mirrored (177's "‹" on Home's rows showed as "›" on an Arabic
  phone), so a lone caret goes through `Caret`, which lays it out left to right. No direction marks: on the emulator a "‹"
  between left-to-right marks, or in an isolate, was drawn as "›" after Arabic words (a probe of 15 forms). A way back
  written as text ("‹ Brief", `goBack`) points left in every language, as Back does; an arrow to the next thing (`arrow`) is
  "→" left to right and "←" right to left. `RtlTest` refuses a caret or an arrow written in a view's string and a lone caret
  outside `Caret`. The shared words keep their carets as written ("3 tafs ›", "Account › Devices", "‹ Back"); in a
  right-to-left language `Res.s`/`Res.p` make every one "‹", pointing left (`Res.chevrons`), never in a value set into them.
- **Account's rows read in the screen's direction** (`Action`, `Value`): a row that is a Latin name alone ("Chrome") starts at
  the start of a right-to-left list, and a short value ("متوقف") never breaks mid-word beside a long label: the label wraps.
- **What's drawn, slid or dragged by hand mirrors too** (`design/Directions`): Compose mirrors a layout, but not a
  `drawBehind`'s coordinates, a slide's pixels or a drag's delta, which are always from the left. So a job's colour edge is
  on the start side, the Card's ring at the top end corner, and Coach comes in from the end edge (the left, in right to
  left), on a phone as a screen and on a tablet as the panel, whose handle widens it when dragged towards the start.
  `RtlTest` checks each rule and refuses a slide or a drag fixed to the right.
- **The pictures:** `RtlScreenshots` draws sign-in, the tafs, a taf's chat, Account, Files and Devices right to left, on a
  tablet's 1280 × 800 dp window, into `docs/screenshots/android/rtl/` (`-PrtlScreenshots`). With the app's English, so what
  moves is the layout. Each test checks it was laid out right to left.

## Any screen

tafs runs in any orientation, on phones held upright and on devices that are only ever landscape (a Chromebook's or a
desktop's window, a tablet docked sideways), **since Android 129 (1.41.4)**. No activity is locked to an orientation, libraries'
included, and the manifest names both screen orientations as features not required (`android.hardware.screen.portrait`,
`android.hardware.screen.landscape`, `required="false"`), so Play never reads tafs as needing a portrait screen.
- **ML Kit's code scanner** (Pairing a computer) brings an invisible delegate activity,
  `GmsBarcodeScanningDelegateActivity`, that ML Kit locks to portrait so a rotation can't recreate it mid-scan. Android 128's
  pre-launch check flagged it (a required portrait screen, implied). The app's manifest replaces that lock with
  `screenOrientation="unspecified"` and handles the rotation itself (`configChanges` orientation and sizes), so the delegate
  is never recreated and nothing is locked. The scanner's own screen is Google's, full screen in either orientation.
- **Tested** by `AnyOrientationTest`, which reads the merged manifest through the package manager: no activity locked to
  one orientation (ML Kit's delegate included, and named, so it can't fall out of the read), and neither screen feature
  required. Taking the override out fails it.
- **Shown** by `LandscapeOnlyScreenshots`, 1280 × 800 dp landscape, into `docs/screenshots/android/landscape/` when asked
  (`-PlandscapeScreenshots`): sign-in, the tafs, a taf's chat, Account, Files in two panes and Devices (where the scanner
  opens). A screen that stops drawing there fails the test either way. Portrait phones are as `PhoneStoreScreenshots`
  draws them, unchanged.

## Store screenshots

The phone's Play screenshots (`PhoneStoreScreenshots`, a unit test) are the app's real screens over the sample, drawn on the
JVM with Robolectric and Roborazzi in each of the 8 languages, as the watch's are (docs/watch-wear.md). Each screen is reached
by tapping, as the person would, and nothing is drawn over it. They're 1080 × 1918 px, an S23's width (384 × 682 dp at 450 dpi), about 9:16,
since Play refuses a phone screenshot whose long side is more than twice its short one. Eight per language, written as opaque RGB PNGs since Play takes no alpha (`opaqueForPlay`), into
`android/play/phone-screenshots/<locale>/`:

1. **Your brief** (`showBriefForScreenshots`), in Needs you's place.
2. **The tafs list**, with the held call that needs you on top.
3. **Needs you**, each held call with its Card's reason.
4. **Coach at work** (`CoachScreen`): its plan, a connection approved and the rules to agree to, in the sample's stand-ins
   for tafs cloud's words (`sample.coach.*`). The thread is scrolled to its first line before the capture, so the person's
   ask shows whole under the step header in every language.
5. **Signing in** (`5-sign-in`): the welcome with its terms ticked, so Continue is on. The committed images are Android
   204's own (made again on 23 Dec from its commit, the version Play serves); uploading them is the owner's call.
6. **You're connected.**
7. **The Record** (`7-record`): what each taf did and what was held, in the sample's words.
8. **Connect apps** (`8-connect-apps`): the account's own apps, each with the tafs that use it, then apps to connect. The sample
   has no Connect apps of its own, so this one is tafs cloud's answer in that language (`contracts/connect-apps-sample/<lang>.json`,
   written by tafs cloud's tests) drawn by the real sheet: its words are tafs cloud's, never the phone's, and a language with no
   file fails the test rather than drawing another language's words. The apps on it are ones tafs connects, by their own names.

The sample runs on the phone's own clock, so its held calls are waiting rather than expired (each waits a day, as a new Card's question does), and the phone's fingerprint is set
up for approvals and named in its language (`LocalBiometry`, as `MainActivity` provides it). The first-run card's picture of Needs you names it through `Biometry.approvingWith`: never the screen lock, which never approves, so a phone with no strong biometric reads "Approve once with your fingerprint" there. The sample's templates (`TafTemplates`) read their words each time, so each language draws its own. Its five jobs are
Support replies, Late parcels, Lead follow-up, Access and Deploys (app/strings' `sample.support.*`, `sample.parcels.*`,
`sample.leads.*`, since 18 Nov in place of Refunds, Bill pay and Chargebacks): their Cards count calls, ask the owner first
(a promised replacement, a reship, a discount) or never let a call through (a customer's details, an address change), with no
money limit, and `CardCheckTest` plays each script. After its two opening rounds Needs you holds Late parcels' reship and
Deploys' migration (`AppModelTest`). Support replies opens with 12 of its 40 replies used today, 28 left: ten counted
before the sample opens (`TafTemplate.countedEarlier`) and its two opening replies, so its Card, its Activity bar and the
Overview show one number, the one the Store's frames show. Support replies' promise plays third on purpose: the sample's morning chat is that taf's,
and a held call's card counts down every second (minutes and seconds under an hour, hours from an hour up: `leftClock`, `LeftClockTest`), which a chat on a tablet's tests can't wait out. Only that countdown's text is drawn again each second; the rest of the card is drawn again when the call runs out, and then says so (`HeldCountdownTest`). iOS plays the promise second,
so its sample loads with three waiting. Account's Alerts examples speak of the same samples (`alert.*_example`). The
images are written only when asked:

```bash
cd android && ./gradlew :app:testDebugUnitTest --tests bot.tafs.app.PhoneStoreScreenshots -PphoneScreenshots
```

Otherwise the test still draws every screen, so one that no longer draws fails CI.

A pull request's screens for review can be recorded on GitHub's runner instead of a developer's PC: dispatch the **Android**
workflow on the branch with `screens` set to the test filter (for example `*Android184Screenshot*`, which draws Connect apps'
Browsers, a taf being set up with tafs cloud's note and a plan the store scheduled, each in light, dark and Arabic; recorded
that way into `docs/screenshots/android/184/`). Its
`screens` job runs those tests with `-PphoneScreenshots` and keeps the pictures as the run's `android-screens` artifact for
7 days; the filter must be a test-name pattern (letters, digits, `.`, `*`, `_`), and nothing goes to Play.

### The listing's images and text

Uploading them to Play's listing is a store change, made only on the owner's yes. `android/play/play_images.py` does it,
from the **Play images** workflow (`play-images.yml`, by hand, on main only), for three image kinds per listing language:
`phone-frames/<locale>/` (2 to 8: the captures above inside the listing's frames and words, from the frames generator),
`wear-screenshots/<locale>/` (1 to 8, square, the watch's own screen with no frame or caption, as Play's Wear rules want) and `feature-graphic/<locale>.png` (exactly 1024 × 500). A language with no folder
is left as Play has it. It never touches a track or a release.

**A kind can be sent as none** (`CLEARED` in `play_images.py`): **apply** then deletes Play's images of that kind in every
listing language and puts none up, **plan** says per language how many would go ("would be removed"), the folder stays
here, neither checked nor sent, and the removal is in the digest. **Nothing is cleared now.** On 14 Dec the Wear OS
screenshots were cleared after Play rejected Wear 0.4.15, and Play refused the commit: "Cannot opt-in to Android Wear
without screenshots" (403). A listing with the Wear OS form factor must keep at least one Wear screenshot, so while a Wear
build is live (0.4.12) the listing sends `wear-screenshots/`, the five frames per language of 0.4.12's own screens, in
place of whatever Play holds (the 14 Dec send replaced eight uploaded by hand), and the digest covers them.

**The listing's text**, for a language that has it here: `listing/<locale>/title.txt` (at most 30 characters),
`short_description.txt` (80) and `full_description.txt` (4,000), UTF-8, one final newline not counted. It's how a listing
language Play doesn't have yet is added, so its images can follow in the same edit:
- **A language Play doesn't have** needs all three, and is created whole (one `PUT` of the listing, before its images).
  Its code must be one Play takes for a listing (`PLAY_LANGUAGES`: `ja-JP`, `zh-TW`, `iw-IL`…); images go only to a
  language in `LOCALES` or one created this way.
- **A language Play has** gets only the fields whose files are here (one `PATCH`), so its video and anything else stay.
- **The watch's two words:** each full description names the Wear OS tile and complication in Google's own word for that
  language, from Wear OS by Google Help. A test (`WEAR_WORDS` in `test_play_images.py`) holds every listing language to its
  pair, with the help page each comes from, and refuses the words used before. A new listing language adds its row.
- **Check** adds each text to the digest. **Plan** says per language whether Play has it, and per field whether it would
  change. **Apply** reads each text back and drops the edit unsaved if one differs, as for the images.

- **Check** (`--check`, also in `test`): each image (and each text, above) against Play's rules, read locally: PNG or JPEG with no alpha channel,
  a phone screenshot 320 to 3,840 px a side with its long side at most twice the short, a Wear one square and at least
  384 px. It prints a digest of exactly these files in this order.
- **Plan** (`mode: plan`): opens an edit, reads Play's images for each language and kind beside these, says which would be
  replaced, and deletes the edit unsaved. It steps aside while an Android upload may run, as Play status does.
  It also reads Play's own list of the listing's languages (`GET …/listings`), never assumed to be the folders here. A
  language Play holds with no `listing/<locale>/` folder fails the plan, named, with no digest to apply: its text is never
  written from here, so a line added to the listing's words would never reach it. Each such language gets its three texts
  first.
- **Apply** (`mode: apply`, with the plan's digest): refused before any call unless the files' digest is that one. `--check`
  prints the same digest from the files alone, so apply meets the language gate itself too: before any write it reads
  Play's languages in its own edit and stops, naming each one with no folder here, with the edit dropped unsaved. Then one
  edit replaces Play's images with these, in order, reads them back by their SHA-256, and drops the edit unsaved if any
  differ. It commits as the release does (`play_internal.commit`): under managed publishing a listing change goes for review,
  so the run commits only with `console_clear` ticked after Play Console was checked to hold nothing else. It waits in the
  releases' own group (`play-edits`), so it never cuts an upload.

## Tests

`app/src/test` holds the unit tests: each feature against `FakeTransport`, which answers
each route in turn with what the test queued and keeps every request, and
`FakeAuthenticator`, the person at the prompt. `app/src/androidTest` holds the UI tests.
Each one orders `AwakeDevice` before its compose rule: it wakes the device and dismisses the
keyguard, then waits until it is awake and unlocked, since a just-booted emulator may not be,
and an activity launched then never gets a window ("No compose hierarchies found"). It
also closes a system dialog left over from boot, and each test sets its screen with `setShown`,
which waits until there's a Compose hierarchy to read before reading it.

Robolectric's Android jar (`android-all-instrumented`, SDK 35, the one every test runs on) comes through Gradle, never
Robolectric's own download at test time, which hit Maven Central's rate limit on CI and failed every Robolectric test at
once. Gradle fetches it once into its cache (CI's `setup-gradle` keeps that between runs), the root `build.gradle.kts`
copies it into each app's `build/robolectric-jars`, and the tests run Robolectric offline from there. Its version is
`robolectric-android-all` in `libs.versions.toml`, next to Robolectric's: a new Robolectric or SDK changes both, and a jar
that doesn't match fails every Robolectric test at once.

## The app map

`AppMapWalkTest` (a UI test, run with the others by `connectedDebugAndroidTest` in the
workflow's `ui-shard` jobs, in whichever shard gets it) walks every screen in app/routes.json. It launches `MainActivity`, starts
the sample on the app's one `AppModel` (`TafsApplication.model`), and for each `AppRoute` calls `open(path)` with
`{taf}` filled by the sample's first taf. Between routes it goes back to Home: back closes any
sheet or dialog, then the `tafs` route clears the rest. For each route it records `opened`
(what `open` returned), `title_shown` (whether the route's English title, from the app's
`app/strings/en` resources, is on screen, ignoring case; a refused route opened nothing, so
it's false and not looked for), and, for a refused route, `refused_because`: what it `needs`
when the sample lacks that, else `signed_in_only`.

The walk writes `{generated_by, mode: "sample", routes: [...]}`, sorted by route, as
`app-map-android.json` in the connected run's additional test output (CI keeps it as the
`android-app-map-<shard>` artifact of the shard that ran it) and to logcat (tag `AppMap`, between `APP MAP BEGIN` and
`APP MAP END`). It fails when a route that opens doesn't show its title, or when the walk
differs from the committed `app/map/android.json`, packed as the UI tests' asset. A change
to what a screen opens in the sample updates that file with it: the failure prints the
walk's map to copy in. The model outlives the test, so a walk that started signed out clears
the sample from it at the end, and the tests after it start as they did.

## The first run

A simpler first run (Android 1.20), drawn from tafs cloud's words ([coach.md](coach.md#starting-coach-once-per-account),
[api.md](api.md)):

- **No time-zone question for a new account.** `GET /v1/setup` carries this phone's zone as `X-Time-Zone`. When tafs cloud
  set a new account's zone from it, it answers `time_zone`; times show in it, and nothing is asked. For an account KIFF still
  has on UTC, on a phone that isn't, that read happens before the account first shows (Android 1.20.2, as on iPhone and
  iPad), so the question never comes up for it. A later mismatch is still asked, as before.
  It's never asked over the celebration of a sign-in inside the app (`InAppSignedIn`), and nor is "Your data and the AI": both wait until
  "You're connected" is gone, then open in order. Two names for one fixed offset (GMT, UTC, Etc/UTC) are the same time, so
  a phone on GMT is never asked to move an account on UTC (`AppModel.sameTime`); a zone with a summer time still differs.
- **A phone with no fingerprint enrolled** holds no approval key, so KIFF makes its session view-only
  (`AppState.noApprovalKeyHere`). The lines that say why approving isn't possible here (Needs you's `ApprovalKeyLine`,
  Account) then say "Add a fingerprint to this phone to approve from it. Refusing still works."
  (`approval.no_fingerprint`, `viewOnlyLine`). Under it are **Open settings**, the phone's own screen to add one, and
  **Check again**, never Sign in again: a new sign-in on a phone with no fingerprint makes no key either
  (`AddFingerprintActions`).
- **A fingerprint added after sign-in** gives the phone its approval key. Check again, or coming back to the app from
  settings, registers it with KIFF at once, with no new sign-in and no prompt: KIFF takes a session's first approval key
  signed by its device key (`AppModel.approvalsRechecked`, `registerApprovalKey`). Only KIFF's refusal for good stops
  it asking: another key held (a 409 with its fingerprint), or `view_only`. A failure tries again on the next check.
- **A taf made with no plan** says so on Coach's card, with **Choose a plan**, which opens Plan & usage.
- **When KIFF doesn't take this phone's approval key at Start,** Start says "KIFF didn't accept this device's approval key.
  Try again." (`approval.key_not_accepted`), and from the second time in a row the support line under it
  (`approval.key_not_accepted_support`). A phone with no fingerprint keeps "Setting up a taf needs approvals".
- **A sign-in card names its app**: the card's `service`, else the connection's app as Connect apps and planque name it
  ("Sign in at Gmail"); "Sign in at the vendor" only when neither is known (`signInWords`, Android 1.27.8).
- **"If the vendor's sign-in page opened, finish it there"** shows under an approval or sign-in in progress only while the
  vendor's page is actually open (`AppState.vendorPageOpen`): an approval that reuses a sign-in opens none, and says nothing
  of it (Android 1.27.8). It names the app ("If Gmail's sign-in page opened…", `waitingWords`), and Sign in says where it
  goes ("Opens Gmail's sign-in", `opensWords`; a service the card names is shown as it is). "The vendor" only when no app is
  known (Android 1.27.10).
- **An approval card whose grant planque doesn't list yet** ("Reading what it asks for…") reads the grants again, three
  seconds apart for the first minute and ten seconds apart after (`CARD_GRANT_READ_DELAYS`, Android 1.29.5; before, three
  seconds throughout), until planque lists it or the card is answered: tafs cloud can write the card as the grant is made
  (`readApprovals`, `AppModel.cardsWaiting`). Before Android 1.27.8, it waited for another tab to read them. Until
  Android 1.29.4 it read them three times only, so a grant planque listed after nine seconds, with Coach's run done, left
  the card on that line until the chat was opened again. It reads for ten minutes at most, 74 reads, counted on the
  phone.
  - **Since 18 Nov it reads Coach's whole thread again, not only the grants** (`AppModel.cardsWaiting`, `followCards`): a
    card can be written before it names its grant, or have its grant named or changed after it first showed, and the
    owner's card stayed on "Reading…" for minutes until the screen was left and opened again. One follower reads at a time,
    whatever grant ids were followed before: a set of followed ids (`grantsFollowed`) once kept a later card naming one of
    them from being read at all.
  - **A stream never cancels itself**: on a phone a stream's lines come through `flowOn(Dispatchers.IO)`, so its own reads
    run in a child of its job, and a guard that compared jobs never matched. A read it made once the run looked quiet (nothing
    at work, the live answer over 15 s old) cancelled the stream and that read with it, so the chat stopped updating and a card
    stayed on "Reading…": the owner's case on 18 Nov. Its own reads now say so (`readThread(ownStream = true)`), and only
    another read closes a quiet stream (its 30 s check, a refresh, a push), last, once the card is read
    (`ChatStreamTest`, `CoachStartTest`).
  - **A minute in, a card still not drawable says so**: "Couldn't read what to approve", with planque's last reason or
    "we're on it", and **Try again**, which reads the thread at once (`AppState.cardsNotRead`, `AppModel.retryCards`). The
    reads go on behind it, and the line goes once the card can be drawn (`CoachStartTest`). Try again starts a new minute (the
    follower that said it ends), a sign-in card that names no grant says the same under its button, and an account change ends
    the follower at once.
  - **Why it wasn't drawn is logged once per card** when its minute passes, in the diagnostics Coach can read (`DriveDiagnostics`,
    `AppModel.notDrawnWhy`): a no-app card marked unsignable, one still without its words, a grant planque doesn't list (with
    how many it lists), or a card that names neither. Never an id or a word of the card.
  - **The approval sheet over Connect apps** reads planque again the same way while its connection isn't listed
    (`AppModel.followListApproval`), from Connect, a sign-in again or a card's key sheet: it read planque once and could stay on
    "Reading…". A minute in it says it couldn't be read, with Try again (`AppState.listApprovalNotRead`,
    `retryListApproval`); closing the sheet ends the reads (`ConnectAppsTest`).
- **The approval window's words** ("No fingerprint for the next 4 minutes") and Approve without the fingerprint named
  go only on a card tafs cloud marks a tap (`signs.takes: "tap"`, `windowWordsFor`): a card that takes the fingerprint, or
  says nothing of it, keeps "Approve with fingerprint" and no window line (Android 1.27.9). **What the button says is what
  happens:** signing reads the same rule (`CoachWords.approvesAsTap`), so a card that says "Approve with your fingerprint"
  asks for it even while this phone holds a window, and its call doesn't ride on that window. Before, a card tafs cloud didn't
  mark could still go as a tap inside a held window, under the fingerprint's words (`PlanqueTest`,
  `aCardThatSaysFingerprintAsksForItEvenInsideAWindow`). **A card whose Approve signs nothing** (`signs.takes: "none"`: already approved or nothing new, or a conversation
  whose start tafs cloud can't read yet) says "Approve", never naming the fingerprint; the phone asks for one only when tafs
  cloud's answer is a step that signs, so none is spent there (`SetupSigns.nothingToSign`, `NothingToSignCardTest`).
- **One approval runs at a time** (`AppState.connecting`), and a card another approval holds says so, "Another approval
  is going through. Approve this one once it's done.", never a greyed button with no word (`approvalHeld`). A sign-in the
  owner came back from with no link (its vendor's page left) holds nothing: approving another card gives it up, as
  **Open … again** does (`AppModel.giveWayToNewApproval`). Its wait ends quietly, Coach hears nothing from it, its card shows
  Approve again, and the new approval goes on. Before, it held every card in every chat until tafs was opened again
  (`CoachStartTest`, `aSignInLeftOnItsVendorsPageGivesWayToANewApproval`).
- **An app's first sign-in card** has no draft yet (a Card is drafted over the tools that sign-in brings), and still draws
  tafs cloud's `signs.words` ("Its Card: you approve it next"), so the owner knows a second approval follows (Android 1.27.2).
- **A card that signs draws tafs cloud's own line too** (`signs.words` where `signs.card` is true, such as "Hands its result
  to Billing"; `ServedWords`): above the Card, on an app's card and a taf with no app alike, so it's read before the
  fingerprint. It's drawn as served, plain, apart from KIFF's lines and never under the Card's heading, and cut at
  `SERVED_WORDS_MAX` characters and three lines. None served, or words that draw nothing, draw nothing. It signs nothing:
  Approve signs the same draft at the same version with it or without (`ServedWordsCardTest`).
- **Coach's Start is one screen** (`StartScreen`): tafs cloud's line, Coach's Cards in KIFF's words, the tools folded under
  their details, what Start does (tafs cloud's `words.does`, drawn only when sent: the app has no line of its own about the
  fingerprint, since 1.26.1), and its button. Start, or the first Send, signs it all under one fingerprint.
- **Home leads with "Say it in your own words"** (`GET /v1/recipes`'s `home.own_words`, `OwnWordsRow`): under tafs cloud's
  line and above the jobs, or under Home's empty line when no job is listed, so there's always a way to Coach. It opens Coach,
  empty, for someone who may use it. As on iPhone and iPad.
- **Fewer words** (1.20.x): the welcome is its title and one line, with no points under it. Home doesn't repeat the
  tagline (it's in Settings, About), and Coach's intro doesn't say that each approval waits, since the first approval card
  does. The shared lines are cut in `app/strings` for both apps.
- **A taf made with no plan says so** on Coach's "taf made" card, in tafs cloud's words (the result's
  `plan_needed.words`). One that waits for its person's Start has none: the plan is asked for at the tap.
- **Alerts are offered once,** on Coach's "taf made" card, where alerts can be on and aren't: "Get an alert when a taf needs
  you", Turn on alerts (as in Settings, with Android's permission prompt) or Not now. Either answer is kept on this phone for
  the account (`AppModel.ALERTS_OFFERED_PREFIX`), so it isn't asked again. Settings keeps the switch.
- **A taf whose setup stopped partway** (Android 1.20.1; listed among the tafs from 1.20.2): tafs cloud lists it in
  `setting_up` ([tafs.md](tafs.md#the-home-list)), by the name Coach gave it, with no state. Home draws it among the tafs with
  no state pill. The person whose Coach chat it was gets `finish: {taf, session, words}`: the row shows `finish.words`
  ("Finish setting up") in amber, and a tap opens Coach on that chat (`AppModel.finishSetup`), only for Coach's own chat and
  someone who may use Coach, as on iPhone and iPad. Reading the chat makes the taf at tafs cloud. Anyone else sees the name,
  with tafs cloud's `note` under it where it sends one (why there's no way in, such as "Someone else is setting this up.
  Only they can finish or discard it."), as sent, on up to three lines. A row that has no Finish to open here takes no tap and
  has no click role (Android 1.84; before, it took a tap that did nothing). When `setting_up` is sent, `others` only repeats it for apps from before, so it isn't drawn; a tafs cloud from before
  `setting_up` still has its `others` drawn under "Other agents with Cards".
  - **Discard** (Android 1.21): for the person who started it, tafs cloud also sends `discard: {cards, words}`. Under the row,
    `words.button` asks `words.title` and `words.text`, with `words.yes` and `words.no`; with any word missing there's no button.
    On yes (`AppModel.discardSetup`): the fingerprint, under `words.title`, signs `POST /v1/home/setting-up/{kiff_agent}/discard`
    and its empty body; each of `cards` is revoked in KIFF, as before a removal; then the signed POST goes to tafs cloud, and
    Home is read again. A Card KIFF didn't revoke is said, with tafs cloud's refusal (`cards_in_force`) when it gives one, and
    Home is read again then too. The Cards that refusal names are kept and revoked on the next tap, with its own fingerprint
    (a signature is taken once, so there's no second ask). Once tafs cloud drops it, no Card is said left. The
    phone decides nothing: whether it's theirs to drop is tafs cloud's to prove. iPhone and iPad do the same. With the
    prompt closed nothing is revoked or sent, and the screen says "Not discarded. Nothing changed."
    (`setup.discard_not_confirmed`); a finger not recognized says try again ([Signing](#signing)).
- **When it shows:** after sign-in and at launch while it isn't given, and whenever tafs cloud refuses a model turn with
  `ai_consent_required`. `TafsCloud` reads that refusal once, for every route, plain or streamed, and the sheet shows the
  `consent` it carries.
- **Allow** sends the version on the screen. A 409 (the words changed) shows the newer words to read again.
- **Not now** sends nothing and closes the sheet for the session: reading it again for Account doesn't bring it back, only
  the next refused turn does. Reading Home, a taf and the Record goes on as before.
- **A refused message goes back in the box,** with its files. There's no Not sent row, since Retry would change nothing
  until it's allowed, and no error line: the screen says why. A refused card answer stays on the card, with no line either.
- **Account** shows the section under tafs cloud's title: "AI use: allowed" with Withdraw, or the lines with Allow.
- With no answer from tafs cloud (a build before the route), or words missing a title, a line, Allow or Not now, nothing
  shows: never a blank sheet.

## Account and paged taf presentation

Account names the KIFF account, its id and who's signed in. A personal account is named after its
owner's email (`Account.personal`), so it shows the email once, as the account's name, with no
"Signed in as" and no raw id; a named account shows all three. People & groups starts with the
count alone for a personal account, else "Acme · 3 people".
People & groups opens full screen (`PeopleGroupsSheet`, `fillMaxSize`), never a strip at the bottom. Under the count,
when no group KIFF serves holds everyone (`everyone`), it lists the account's people as KIFF serves them
(`peopleListed`, each by email), so an account with no group still shows who's on it. KIFF's default group lists
them itself, so nobody shows twice. Tests: `PeopleTest.theAccountsPeopleAreListedWhenNoGroupHoldsEveryone`,
`peopleAndGroupsOpensFullHeightAndDrawsTheListedPeople`.

`ThemePreference` and `TafsTheme` apply the saved Light/Dark/System choice.
**Sheets stay put after a fast fling.** Every sheet opens through `DriveSheet`, which keeps what a list inside it doesn't use
going up past its end (`KeepUpwardLeftovers`). Material's sheet would otherwise settle on that leftover speed with a spring that
overshoots, and on a tall sheet the overshoot moved it under the status bar, changed its insets and its height, and set it
bouncing on its own: Account did after a fast swipe to Sign out, never after a slow one (Android 111). A pull downwards at a
list's top still reaches the sheet and closes it.

**Keys reach the app after a sheet has closed.** On Android 14, once Material's bottom sheet had closed its own window, the
window manager gave the activity its focus back but never told the input system so: every key, Back, a keyboard or a
typed letter, waited for a window that had gone, and after five seconds Android said tafs wasn't responding. Taps still
worked. `DriveSheet` now hands the focus back itself: 400 ms after a sheet leaves, it makes the activity's window
unfocusable and focusable again (`SheetFocus.giveBack`), which has the window manager say whose the focus is anew. A
window made unfocusable on purpose is left alone, and so is an activity that is finishing. Seen on our emulator after a
sheet closed by a swipe and by Done. Tests: `SheetFocusTest.aSheetThatClosesGivesTheFocusBack`,
`aWindowUnfocusableOnPurposeStaysSo`.

`SettingsSheet` exposes source-defined phone alerts and time zones. Alert
choices are saved for this device and account and sent on registration; Off
unregisters this phone. Account › Time zone shows the account's zone, Choose a time zone, and "Use this phone's: ‹zone›"
only when the account's zone isn't already the phone's (`offersDeviceZone`, UTC when KIFF names none), with the iPad's footer
under it: "Holds' deadlines, Activity, the Record and what your tafs write use this time zone." The alert that offers this
phone's zone after a sign-in ("Use ‹zone› for times in tafs?") hands its yes to the model, which finishes it, confirmation
and KIFF's call, under `NonCancellable`: the alert closes as the offer clears, and its own scope would otherwise cancel the
prompt as it opens (`TimeZoneTest.useIsFinishedWhenTheAlertThatAskedCloses`). Time zone changes keep the existing signed KIFF flow; once KIFF
has the new zone, `AppModel.applyAccountTimeZone` asks tafs cloud to move the schedules
(`POST /v1/account/time-zone`), then drops the pages and Setups read in the old zone and reads
home and each dial again; a page, Setup, dial or work read begun in the old zone is dropped when
it lands. A 503 shows tafs cloud's words, and choosing again retries it. The Card tab names, above the Card as on the iPad, the
clock its times are in, in tafs cloud's words (`time_zone_words`), and, while a schedule still
runs in another zone, what to do about it (`schedule_time_zone_words`).
Its sheets open at full height, so the back key closes them. Signing in from the
sample, or switching account, closes what the last account had open (`accountShown`).

`TafPresentation.kt` decodes cloud presentation DTOs. `SourcePages` and
`AppModel` cache pages and first-page ETags per taf, filter and app selection.
The cloud defines outcomes, display names, limits, step mappings and counts.
`TafPresentationViews` draws the ring, app sheets, Workflow, memory summary,
Activity and recent runs. An app's sheet shows tafs cloud's words for its connection
(`statusWords`, "Connected"), and planque's state is read on its own. So the taf's Setup is read
again each time an app's sheet opens, and whenever planque's state for one of the taf's
connections changes (`ConnectionWords.setupKey`): a sign-out at the vendor, then a new sign-in,
each show without reopening anything. The Setup on screen stays while it's read. A list asks for its next page whenever it is at its end with a cursor
and no load running, including when it got there while its first page was refreshing. Under the
last page it shows tafs cloud's `end_words` ("Nothing older in this view").
`AvatarDoorRim` animates source metadata and respects
disabled system animations. Coach overlays the mounted taf so its tab survives.
The API contracts and recent-run history bound are in [api.md](api.md).

### A vendor sign-in left in its tab

The vendor's sign-in opens in a Custom Tab, from tafs's own screen and in tafs's task (`BrowserVendorSignIn.attach`), and the app waits for planque to send the owner back (`tafs://planque/signed-in`), which also closes the tab. An owner who leaves for another app mid-way (an authenticator, for a code) and comes back to tafs from Recents comes back to the vendor's page. Coming back from the launcher's icon, or after closing the tab, the app is in front with no link: Android closes a tab above tafs's screen there, since that screen is `singleTask`. After a short grace (`VendorWait.RETURN_GRACE_MS`, for a link that arrives just after the resume), the sign-in is marked left (`VendorSignIn.left`, `AppState.vendorPageLeft`), never dropped: the card offers **Open Gmail's sign-in again** and **Cancel**. Open again never opens the same link: a vendor's link is single-use once its sign-in reached planque, so the page would only say it was used. It ends the wait on that page quietly, with nothing answered to Coach or reported to tafs cloud (`VendorSignInReplaced`, `Came.Replaced`), and runs the card's approval again, one fingerprint (`AppModel.reopenSignIn`). Planque decides from there: a grant it holds signed in answers `signed_in` with its confirm code, and the phone confirms it with no page, as any held sign-in; any other gets a fresh link, opened as the first was (Android 1.29.4). Only with no approval to run again does it open the same page. **Cancel while the vendor's page is open ends the sign-in at planque too** (`POST …/grants/{id}/sign-in/cancel`, `PlanqueClient.cancelSignIn`, signed by the device key alone with no prompt, as a disconnect is): every link planque issued before it connects nothing, and a sign-in that came back and nobody confirmed is revoked. Before it, Cancel ended only the phone's wait, so the page's link stayed good for its 60 minutes. A timeout or Open again sends nothing, and a Cancel planque didn't hear leaves its confirm window as the backstop (`ConnectAgainTest`). While it's left, other approvals wait behind it, as they do while any sign-in is open, until the owner reopens the page, taps Cancel, or 60 minutes end the wait as a closed sign-in (`SIGN_IN_WINDOW_MS`, as long as planque's sign-in link works); the card then offers the sign-in again. Only a resume after the tab took the screen counts: the fingerprint dialog before the tab opens doesn't (Android 1.27.10; before it, a resume with no link closed the sign-in, with Google's page still waiting). **The tab gone** (closed with back or its ✕, or closed above tafs's screen by the launcher) marks the sign-in left even when no resume was seen: the tab opens for a result (`MainActivity.vendorTab`), which comes back once the tab is gone, never while it's still there behind another app, and with no link within the grace the card or Connect apps' sheet offers Open again and Cancel (`VendorWait.closed`). It's never left on "Approving…" with no way back (Android 1.30.1; before, a closed tab could leave it there). **A sign-in that starts with tafs off the screen** counts as left too: the owner pressed Home after the fingerprint, while the approval was still on its way, so the tab opened with tafs in the background (or Android blocked it) and no pause of tafs's own followed. Back in tafs, after the same grace, the card offers Open again and Cancel (`VendorWait.start`, which reads whether tafs is paused), never "Opening the sign-in…" with Cancel alone.
**Cancel ends the sign-in wherever it is** (`AppModel.cancelConnecting`). While the vendor's page waits, its wait ends as a closed sign-in, as before. Before that (the approval still on its way, the fingerprint asked, or a request that never came back), the attempt itself ends: the card goes back to its sign-in, nothing is answered to Coach, and it can be started again. Before, Cancel there did nothing, and the card stayed on "Opening the sign-in…".
Coming back to tafs before finishing also ends that sign-in, and a link the tab sends later is dropped, with nothing connected: start it again from the card. With tafs and the tab side by side, tafs may never pause, and the wait keeps its 15 minutes.

**Nothing opens a vendor's page without a tap.** While Connect apps' approval waits on the vendor's page, planque is read again,
and a sign-in finished with no link back runs the approval again by itself (`AppModel.watchListSignIn`). It does so only for a grant planque holds
signed in or connected (`listSignInHeld`), whose answer is a confirm code and no page, and only once it came to hold it after the
approval started (`listWatchReruns`): Sign in again on a connection already held would otherwise open a new page at once. A grant only listed may hold no sign-in,
and its approval would open a page. With no approval to run again, that rerun opens nothing (`reopenSignIn(auto = true)`); Open
again, a tap, still opens the same page. And that rerun's own approval never opens one either: if planque answers it with a
page after all (the sign-in it held lapsed), it stops quietly and the card waits for the person's tap (`noPageFor`, used once).

## Account › Sign-in: the email-code setting

Account › Sign-in shows `GET /v1/me/sign-in` (`KiffClient.codeSignIn`, `AppState.codeSignIn`): whether the person signs in with
a code sent by email, and whether KIFF can send codes (`available`). It is off for everyone until they turn it on, and there is
no code screen in the app: the code is typed on KIFF's page. A KIFF without the route (404) shows no section. **Turn off** goes
straight from the app (`PUT /v1/me/sign-in {"email_code": false}`, `AppModel.turnCodeSignInOff`); KIFF emails the person about
the change. **Turn on** opens KIFF's own `/dashboard/sign-in` (`KiffClient.codeSignInPage`), because turning it on needs a
recent sign-in, which a device session never passes; the setting is read again whenever the app comes back to Account
(`ON_RESUME`). When KIFF can't send codes (`available` false) the section says so and offers nothing. A read KIFF refuses (any answer but 404) shows the section with "Couldn't load this setting" and why, never nothing. As iOS's
([ios-app.md](ios-app.md)). Tests: `CodeSignInTest` (the answer read, a 404 shows nothing, off sent with the session alone and
never on, a refusal said in the person's words with the setting kept).

## Account › Brand: the brand kit

Account › Brand (`BrandSheet`, `BrandViews.kt`; the model in `kiff/Brand.kt`) shows the account's brand kit as `GET /v1/brand`
reads it ([api.md](api.md), [contract](../contracts/brand-kit.json)), lets a manager change it, and signs it, as the iPhone's
`BrandView`, `BrandEditView` and `BrandSignSheet` do, on the same contract files. The row under Your account shows once the
read gives its title (`AppState.brand`, read when Account opens), with the signed kit's sender name. Every label, help line,
button and heading is tafs cloud's (`words`); only Approve, Cancel and the fingerprint line are the app's own.

- **What's drawn is what was signed.** The phone rebuilds `kit_sha256` as SHA-256 of `signed_form`'s JCS form (RFC 8785,
  `Jcs`), and draws the kit only when that matches, when the fields it draws are exactly `signed_form`'s members, when each
  link's `host_ascii` is its signed URL's own https host, and when no line holds a character `visible` would change
  (`Brand.Kit.readable`). Otherwise it shows tafs cloud's `unread` line, never the kit and never "no kit". A link is drawn by its
  label and its ASCII host, never the Unicode form sent beside it.
- **The logo** is read only from `/v1/brand/logo/<sha256>`, a path built from the signed hash (64 lowercase hex, or nothing),
  never from the `url` sent beside it, and drawn only from bytes that hash to that value. The check is made where the bytes are
  read (`TafsCloud.brandLogo`) and again where they're drawn.
- **Changing it.** The fields start from the signed kit (unchanged, they are exactly `signed_form`). A logo is picked with
  Android's photo picker and uploaded (`POST /v1/brand/logo`), read up to tafs cloud's byte cap plus one, so tafs cloud's own
  words refuse a bigger one. Each colour has a **swatch** beside its hex field that opens a picker (hue, saturation,
  brightness), as the iPhone's `ColorPicker` does; picking writes `#rrggbb`, lowercase, into the same field, so what's checked
  and signed is the hex drawn, and the field stays editable. **Check and sign** sends the fields as their exact JCS bytes to
  `POST /v1/brand/check`.
- **Named links (shape 2).** The links are named slots, each its own field in tafs cloud's words (`words.slots`): Website,
  Privacy policy, Terms, Support page (URLs), Support email (an address, with the email keyboard), and one Other link with its
  own label. A slot is sent only when typed; half an Other link is sent for tafs cloud's words to refuse. Under each field and
  slot, tafs cloud's line says where it shows in the mail (`words.where`, `words.where.slots`). A kit is read in the shape it was
  signed (`kit.shape`): a shape 2 kit's slots are drawn by name with their host in ASCII (the support email as its address), and
  each slot's host must be its own value's (a page's URL, the email's domain) or the kit is unread. A kit signed with a list of
  links (shape 1) is drawn as signed with `words.reshape`, saying to sign again; its draft starts with the slots empty. An
  unknown shape is unread. The check's hosts follow tafs cloud's slot order: the pages, the support email's domain (exactly one
  `@` and an ASCII domain), then the other link. A key in the form's links outside the six slots, an Other link that isn't exactly
  a label and a URL, or links that are neither a list nor slots would be signed but not drawn, so such a check is never
  signable.
- **Preview.** "How your mail looks" (`words.preview`) sends the draft to `POST /v1/brand/preview` as its exact bytes and draws
  the reply a customer gets in a web view that can only draw: no script (`javaScriptEnabled` false), no network or file loads
  (`blockNetworkLoads`, no file or content access), and every link refused (`shouldOverrideUrlLoading` true). The logo comes
  inlined as a `data:` image of this account's own upload. Nothing is kept or sent.
- **Signing.** The sign step draws tafs cloud's `signed_form` (normalised, a colour in lowercase, say), never what was typed:
  every line, the logo from verified bytes, each link's label and URL, every language's footer, the hosts in ASCII, and the
  prompt word for word. Approve is offered only when the check is **signable** (`BrandCheck.signable`): `jcs` is the form's
  JCS form byte for byte and `kit_sha256` its hash; `hosts_ascii` is exactly the form's https link hosts, each once, in order;
  the prompt names the sender and every host; no line holds a direction character. With a logo, Approve waits until its bytes
  are verified. Otherwise the screen shows `check_unread` and nothing is signed. Approve signs `kiff.request.v1` over `PUT
  /v1/brand` and the exact body (the form's members with `kit_sha256`, as JCS bytes) with the approval key behind the
  fingerprint, with the prompt as its reason, as a taf's removal is signed. A closed prompt sends nothing. tafs cloud's
  refusals (`brand_*`) show in its words.

Tests: `BrandTest` (the contract read, every unread case, the check rebuilt byte for byte, signable and not, the PUT body, the
logo path and bytes, the bytes signed are the bytes sent) and `BrandSheetTest` (drawn in tafs cloud's words with ASCII hosts,
unread, the sign step, a check that can't be signed, Approve waiting for the logo's verified bytes) and `BrandPickerTest` (a
hex through the picker comes back unchanged, and a picked colour is the hex sent to the check) and `BrandSlotsTest` (shape 2 read
and drawn only as signed, a slot drawn as another site or an unknown shape unread, the check's hosts in slot order, the draft
equal to the contract's request, the preview's exact bytes and its view's settings, the where lines, a shape 1 kit's line to sign
again, and the sign step naming each slot).
