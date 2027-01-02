# Coach mode

Coach mode is where tafs are made, connected and changed. Its conversation is with
**Coach**, the account's Setup agent: one per account, run by kiff/agents like a taf, but
with no access to the company's business. It shows its work as cards in the chat, asks
planque for each vendor connection, and drafts each taf's Cards in KIFF. The owner reads
and approves each of those on the phone, with Face ID or Touch ID.

Code: in the app, `CoachMode` (the ✦ button, the panel and sheet), `SetupChatView`,
`SetupShapePanel`, `QuestionsCard`, `TrialViews`, `VersionsPanel` in `TafDetailView`, and
the Connections, Setup, Coach mode, Versions and Trying a version sections of `AppModel`;
`SetupComponent` and `SetupShape` for the cards. In tafs cloud,
`runtime/src/cloud/setupdef.ts` (Coach's definition and instructions),
`runtime/src/cloud/coach.ts` (Coach's tools), `runtime/src/cloud/improve.ts`, and
`startSetup`, `versionRoute`, `trialRoute`, `improve`, `mcpRoute` and `runEnded` in
`handler.ts`.

## Opening it

The ✦ button floats on every screen ("✦ Coach mode" on a wide screen, "✦ Coach" on a
phone). On an iPad, Coach mode slides in from the right next to what's open, at a third
of the screen or the width the owner last chose; its left edge drags it wider, up to full
screen. On a phone it's a sheet. Closing never ends a conversation: ✦ reopens it as it
was.

A new conversation is on no taf. Opened from a taf's page, it offers that taf, to
improve with one tap. Starting a new taf is a new Coach conversation.

Who may use Coach is KIFF's answer for the account's Setup agent; by default, an
account admin (`AppModel.mayUseCoach`).

On Android, Coach opens from ✦ Coach on the home list, as a screen of its own
(`CoachScreen`). It has what's below, with these differences:
- **A compact header,** one row: back, Coach, and a menu with **New conversation** and
  **Previous conversations** (`CoachHeader`). New conversation is never greyed out: on a plain
  conversation with nothing in it yet, it keeps that one and shows its top; otherwise, an empty one
  about a taf ("Improve Refunds") included, it opens a plain new one (Android `CoachWords.newChatStays`,
  1.27.6; iOS's New conversation button keeps an empty one, `coachChatIsEmpty`, and follows). A message to a chat that
  already handed a taf over goes to a new chat tafs cloud starts (`new_chat_after_handover`, [api.md](api.md)), once no
  card and no change made there waits for the person, and Coach hasn't spoken to them there since in a run of its own
  (`spokeSinceHandover`: telling of the taf's first run, say, and asking); while one does, or it's their turn, it stays
  there. A run of Coach's own holds no message of the person's: its reply in a run they started doesn't count, nor do
  its closing words in the run that handed the taf over. Android
  sends the flag and shows that chat from then on, with the message on its way (`AppModel.coachSession`, 1.27.7); iOS
  follows. Under it, the plan in tafs cloud's one line
  (`line`, [The plan in one line](#the-plan-in-one-line)); tapped, it opens to the steps. The
  plan line folds away while the thread scrolls down and comes back on the way up, so a card
  has the screen. The phone never counts the plan's steps.
- **Improve a taf:** a new conversation offers **Improve <name>** for each taf the person
  manages (`CoachWords.improvable`), and a taf's Activity tab has **Improve in Coach**; both open a
  new conversation about it (`AppModel.improveTaf`, `improveInCoach`), as iOS's start choice does.
- **What the owner wrote and didn't send** stays while they go elsewhere in the app, in Coach and
  in each taf's chat (`AppState.drafts`, as iOS's `setupDraft`); it goes at sign-out or a switch
  of account.
- **A card's answer tafs cloud took** reads answered at once ("Answered."), until the thread
  brings kiff/agents' words for it. An approval and a sign-in run in the model, not the screen
  (`startApproval`, `startSignInAgain`, `startReconnect`), so the vendor's sign-in page opening
  never cuts the flow short: planque's confirm, the answer to Coach, reading the thread and
  following the run all go on.
- **An answered approval** folds to one line saying what was approved. When a Card was signed, the
  line names that Card, and its lines, KIFF's own from the draft the phone read, stay under it
  (iOS and Android), never the key's words. A tap opens it again to that Card in full,
  KIFF's draft at the version signed, with nothing to answer; another tap folds it (Android's `ApprovalCard`, iOS's
  `signedCardView`). planque's grant isn't shown there: it reads as it is now, and a
  later tools approval can widen it past what this one approved.
- **Coach's tools in one tap:** when tafs cloud sends the connect batch before Coach's Card (the
  Card is drafted over tools KIFF holds), the app reads the tools again after the batch and gives
  the Card in the same flow: one tap, still two fingerprints (the batch, then the Card). A
  taf is improved from a hold's **Change the limit in Coach mode**, which opens Coach on a
  new conversation about it (`AppModel.improveInCoach`).
- **At launch** Coach opens on its newest conversation alone, the one updated last, read with
  `GET /v1/tafs/{id}/chats`, never the latest ones together; the earlier ones are under
  Previous conversations. With none yet, the thread reads as before (`AppModel.readThread`).
- **Previous conversations** lists them newest first. On Android, a long press asks about that chat by its title: Archive,
  or, under Archived, Put back. There's no menu that could open over another row.
- **The empty chat** shows the same starts as iOS (`CoachWords.EXAMPLES`,
  `IMPROVE_EXAMPLES`). On Android it starts with the job (the design book's page 5, `CoachStarts`):
  - "Ask anything about your tafs" and its line lead, in Coach's own blue wash (`coach-intro`), which no other screen uses.
  - Coach's tools card, when it's asked for, comes next, under the introduction instead of above the conversation
    (`LocalCoachStartTools`). Once the conversation has begun it's back above it, as before.
  - "Improve a taf" (`coach.improve_a_taf`) is said once, then each taf this person manages by its own name with a caret.
    Each row is still read whole ("Improve Refunds") and still starts that taf's own conversation. With none, there's no
    heading.
  - Then tafs cloud's recipes by category, and the box, as before.
  - **Only for a chat that is empty, or new.** A conversation opened whose messages aren't read yet (`coachChat` set, not
    `coachFresh`, and no read of it kept) shows "Loading…" (`coach-reading`), or the read's own error by the box, never the
    starts: they would stand over the messages on their way, and what's typed would go into that conversation while the
    page looks new (`coachChatUnread`). The tools card follows the same rule.
- **Coach's news** of the tasks it handed tafs shows under the thread, with "While you
  were away" together (`CoachLines`).

## Starting Coach, once per account

Before the first message, one Face ID (`AppModel.startSetup`):

1. The phone enrolls with planque: planque gets the phone's key, and a KIFF key that
   connects tools and does nothing else, minted with a signed setup call and never kept
   on the phone. The phone asks first with no key: while the key planque holds still stands
   (another device enrolled it), planque answers `kept: true` and no key is minted, since a phone
   can't revoke a connector key and a new one would only be left live in KIFF. Only when
   planque says it needs one (`409 needs_key`) does it mint one and hand it over. A 2xx without `kept: true` mints nothing and stops with "Connecting your apps didn't work. Tap Start to try again.", on every app until planque says what it means. Any other
   answer (planque not reached, a 5xx, a refused signature, a 400 for a body it couldn't read) mints
   nothing, since a second enrolment would likely fail too and leave the key live: the app
   says why, and the next Start asks again. Only a 409 with no code, an older planque's, says
   another device connects the account's apps; planque names each of its own 409s (iPhone and iPad: `AppModel.enrolPlanque`; Android: `AppModel.enrolForCoach`). If planque can't check the phone with KIFF (401), the app says "Connecting
   your apps didn't work. Tap Start to try again." It never says signed out, since KIFF's
   session still works (Android).
2. The phone submits a KIFF agent draft with no tools for Coach. tafs cloud claims its
   key, so the key never reaches the phone (`POST /v1/setup`).
3. The phone gives Coach its tools, as tafs cloud says them (`GET /v1/setup`'s `tools`).
   With `to_give`, it signs and sends the `connect` batch to KIFF's gateway
   (`POST /v1/connections/batch`). Then, on the next read and under its own fingerprint,
   it sends Coach's Cards' draft (`POST /v1/me/agent-drafts`), each body exactly as it came.
   The Cards come only once every tool is connected, because KIFF refuses a Card naming an
   action no tool declares yet. The phone builds neither:
   the tools' names, addresses and Cards are tafs cloud's, and the words the owner reads
   are its `lines` and KIFF's own preview of the Cards. `given` sends nothing; `taken`
   names the vendor's tool that holds one of Coach's names, and `unknown` asks to try
   again, both sending nothing. A replaced connection's line says what it replaces.
   **A tool the account gave already is never asked for again.** Two kinds are missing without being new: one a job's yes
   gave Coach that KIFF hasn't connected yet ([With the job's own yes](#with-the-jobs-own-yes)), and one connected here, as
   the control server in verify mode, that KIFF keeps an older way: at another address, with another read mark, or without
   an argument the tool takes now (`keptWithoutArgument` in `runtime/src/cloud/coach.ts`; KIFF hands Coach the arguments it
   kept, so Coach never learns of a new one otherwise). New words alone are no reason. The second is connected again as it is
   now, with no new signature, where it's on KIFF's list (`runtime/src/cloud/coach-listed.json`, a copy of kiff/cloud's
   `contract/coach.json`): the gateway's `POST /v1/connections/coach` with the batch's body for those tools alone, with the
   person's session. `to_give` names the rest. A tool never given here is the person's to give, on the list or off it. If
   the gateway refuses, every missing tool is to give.
   A tool's own Card is asked for as any of Coach's Cards, unless a job's yes gave it: nothing is added to a Card without
   the person's signature. A Card in force missing one of its own actions isn't given.
   What's missing is `to_give` only when it's time to ask ([When it's asked for](#when-its-asked-for)); until then the
   answer is `given`, with `talks_first: true`.
   **Only the step that was shown is given.** Give reads `GET /v1/setup` again, and when its
   batch or its Cards' draft isn't the one the step showed, nothing is signed or sent: the step
   is drawn again from that read, with "What you're asked to approve changed since it was
   shown.", and the next Give gives exactly that. Cards tafs cloud drafts only once the batch is
   in were never on the step, so the batch goes, the step is drawn again with KIFF's words for
   the Cards, and a second Give gives them.
   On Android the batch is signed by the device key with no prompt, and the only fingerprint is
   the Cards'. So a refused batch fails with no prompt shown. A Give that fails logs one line to
   logcat (tag `TafsCoach`): the request (the batch or the Cards' draft), and either KIFF's status
   with its `error`, `code` and `reason` fields where each is a code, or the exception's class. It never logs a body, KIFF's
   detail, a token or anything that names the account (`CoachGiveLog`).
   (Android: `AppModel.giveCoachTools`, `CoachToolsSheet`. iPhone and iPad: the same names, with the
   batch and the Cards behind one Face ID, [ios-app.md](ios-app.md#coachs-tools).)

On Android (1.2), Coach's conversation shows before Coach is started on the account, and the
first Send starts it (`AppModel.sendChat`, `startCoach`):
- **No step before the words.** A job handed to Coach from Home lands in the box with nothing to
  tap first. Above the conversation, what Coach is, and "Starting asks for your fingerprint once."
- **One fingerprint, the draft's.** On a first Start the draft with no tools is signed by the
  approval key, and its prompt is the only one. planque's enrolment and the connector key come
  after that yes, so nothing is made before it.
- **Coach's tools are the step that ends a first Start.** Coach's Card is another draft, signed over
  its own bytes, so it takes its own fingerprint. A sheet asks for it (`CoachToolsSheet`,
  `AppState.coachToolsAsked`). Its words are tafs cloud's (`tools.coach_tools_step`: `title`,
  `intro`, a few `groups` up front, each tool's `does` and `why` folded under `details`, closed at
  first, then `give` and `not_now`; the button says what it does, with no question over it). The connections' `lines` and KIFF's words for the Card
  sit in the same fold. A tafs cloud from before the step shows the `lines`, the Card and the app's
  own button. **Not now** puts it off. Then one line above the conversation (`row`) opens the same
  sheet; it's never a panel there.
- **The message box keeps its room.** With the keyboard open, what sits above the conversation
  steps aside, and the attach, mic and send buttons keep their 40 dp. Empty, it says "Ask anything
  about your tafs" (`coach.ask_anything`), as on iPhone and iPad, never "Message your taf"; while
  Coach works, "Write the next message" (Android: `boxHint`).
- **What's typed belongs to its conversation.** Coach's box keeps, for each conversation, what the
  person typed and the files they picked, and hasn't sent: the one reopened or started is kept by its
  session, a new one not started yet by the taf it's about (or the account), and the latest ones
  shown together by themselves. Opening another conversation (Improve on a taf, a new one, one from
  the list) shows that one's own box, or an empty one; coming back finds what was left. A file still
  going up when another conversation opens lands in the one it was picked in. When the conversation
  on screen is named (its first message answered, the newest picked at launch, or a message tafs
  cloud moves to a new chat after a hand-over), its box goes with it, even after the person has left it:
  a new conversation left before its first message is answered keeps its box apart, so the next new one
  opens empty, and the box joins the first once tafs cloud names it. Its box goes with
  it, so nothing typed meanwhile is lost. Words come back to the box only when tafs cloud didn't take
  the message: leaving the conversation while it's on its way isn't a failure, so a sent job is never
  offered to send twice. They go back to the conversation they were written in, and never past a
  sign-out or into another account. A first message that starts Coach goes only to the conversation it
  was written in: if another is opened while Coach starts, nothing is sent, and the words go back to
  their own box. A message that wasn't sent is kept the same way, by the conversation it was written
  in: its "not sent" row, with its Retry, is there when the person comes back to it, is never shown in
  another, and follows its conversation when it's named. A Retry that fails goes back to that
  conversation, whichever is on screen, and to its own account only; tafs cloud brings it back in its
  own thread otherwise. Sign-out clears them all. Android does this
  (`AppState.chatKey`), and so do the iPhone and iPad (`AppModel.setupBoxKey`); the Mac, Linux and Windows keep one box
  for all, and follow.
- **A taf's own chat keeps its box the same way,** in the same store, by the taf: leaving it for Coach or another
  taf and coming back finds what was typed; Send or the person empties it, signing out clears it, and a removed taf's
  goes. A message that didn't go comes back to it before anything typed since. No chat keeps its words in its view:
  a test walks every view with a chat field.
- **A file that didn't go up holds Send,** in Coach's chat and a taf's: it says why in the tray, whole, in short words
  ("No connection. Try again." when the network kept it back), keeps its bytes, goes again at a tap on Try again or
  by itself once the network is back, and the message waits for it. Taken out with its x, the message goes without
  it: the person's choice, never ours.
- **Then the message goes, once.** A Start that's closed or fails sends nothing: the words go
  back to the box, and why shows above it. The words come back only to an empty box: anything
  typed in the meantime stays (before, the first message to a Coach that couldn't
  start was lost).
- **A Coach already on the account,** started from another phone, asks this phone for the owner's
  yes once, then enrols it with planque. It makes no draft.
- **Coach's tools are given in their own step only,** never inside another confirmation: not inside a
  Start on a phone new to a Coach already there, and not inside installing a version. When
  tafs cloud says it's time ([When it's asked for](#when-its-asked-for)), the step is asked, on Android and on iPhone and iPad.
- **A phone that can't approve yet** shows what Coach is and why it can't start, with no box.

**The first start under one fingerprint** (Android 1.19, `AppModel.startCoachTogether`, `CoachStart` in `kiff/Coach.kt`; iPhone
and iPad in [ios-app.md](ios-app.md)). Before Coach exists, `GET /v1/setup` may carry `start`
([api.md](api.md#the-account)): the tools batch for KIFF's gateway and Coach's draft with its Cards, each body as tafs cloud
wrote it.
- **Start's screen shows what Coach is given** (Android 1.20, `StartScreen`): `start.words.lead`, then the Cards in KIFF's own
  words (the draft's `card_title` and `cards`), with Coach's tools folded under `coach_tools_step`'s details, then
  the `start.words.start` button, then `start.words.does` under it: why starting asks for the person ("Coach asks for your
  fingerprint, face or passkey before it starts, to give Coach its Card, so it can act only within
  what you approve.", `start_first_send`). Both apps draw `does` when it comes, and Send below is that tap. The Card step most first starts
  show instead says it in its sign line (`card_step_sign`: "Your approval uses your fingerprint or face, so Coach
  can act only within what you approve here. …"). There's no second screen, and nothing is signed unread. (1.19 opened
  Coach's tools step on the first Send instead.)
- **Start, or the first Send, starts Coach and gives its tools, behind one fingerprint.** The phone builds each request's message with one
  `signed_at` and signs both hashes once with the approval key (`kiff.requests.v1`). Each request goes with that one signature and
  the other's hash. Right after the fingerprint, before anything goes to KIFF, the phone enrols with planque under the same
  confirmation, so a refused enrolment leaves no tools and no confirmed draft nobody claims. Then the batch, the draft once it
  answered, and tafs cloud claims the draft's key (`POST /v1/setup`). The draft's body carries the gateway's `contract_digest`,
  signed with it.
- **What a Card opens is signed as it was read.** KIFF fills a Card's openings itself (a write that can't be undone), and
  its preview names what it filled as `openings_digest`. tafs cloud puts it, unchanged, at the top level of every draft body
  it hands the phone, from both previews (the draft's and the gateway's over a batch), and never in the words. At submit
  KIFF fills again and answers 409 `read_again` when the openings differ, and the phone reads the step again, as for any
  409. The Card step on each app reads only `cards` and `agent_id` at the top level, so the key passes it. A KIFF that
  names none leaves the body as it was.
- **With every tool connected,** `start` carries the draft alone, still one fingerprint: taken first over the draft's message,
  then the enrolment, then the draft.
- **A draft KIFF refuses after the batch went in** is said on the step, and the next read carries the draft alone.
- **The phone signs only these:** `POST /v1/connections/batch` on the gateway and `POST /v1/me/agent-drafts`, and only with
  KIFF's words for the Cards. Anything else, an unknown scheme, a draft without those words, or no `start` starts Coach as before.

iPhone and iPad do the same (`SetupChatView`'s Start screen, `KIFFClient`'s `/v1/connections/batch`).

**A batch that connects nothing is said, never redrawn silently.** If the gateway takes the batch (200, every tool `already`
there) and tafs cloud's next read still asks for that same batch, nothing was connected: the step says so, in tafs cloud's
`coach_tools_step.not_connected` when it sends it, else the app's `coach.tools_not_given`. A Card drafted once the batch is in
isn't that: the step is drawn again with it, as before (Android: `AppModel.giveCoachTools`; iPhone and iPad follow).

### Coach talks first

Coach talks before its own Cards, on a session KIFF lets start it.
- **The start:** `GET /v1/setup`'s `start` is `talks_first: true` with one request, Coach's draft with no tools
  (`POST /v1/me/agent-drafts`, `no_tools: true`, no Cards, not on the gateway). Only that exact shape counts
  (Android: `CoachStart.talksFirstAlone`).
- **Who is offered it.** A session holding this phone's approval key, or a phone that holds none at all (no fingerprint, KIFF's
  view-only): KIFF takes that phone's first `no_tools` draft too and answers it with the claim sealed to tafs cloud (below).
  Not a session whose approval key KIFF holds for another device: it signs in again, and its start stops as any start does
  (Android: `AppModel.showTalksFirst`, `talksFirstSession`). tafs cloud offers a view-only session the start only while it holds
  the key the seal opens with, so without that key the phone keeps the wall, with Check again. It's checked again whenever one
  of its terms changes: a key KIFF says it lost, an account read that says view-only, a sign-out. A start served to one session
  is never offered to the next.
- **A device that approves nothing starts Coach too, with its claim sealed to tafs cloud.** Talking to Coach is no act, so its box
  opens on a computer whose key is in software and on a phone with no fingerprint (KIFF's `approval_mode: view`). KIFF takes
  that one draft from it, Coach's `no_tools` one while Coach has never held a key, and answers it with `sealed_claim` in place
  of `claim_secret`, so the device never holds what mints Coach's key.
  - **Only tafs cloud opens it:** HPKE (RFC 9180, base mode: DHKEM(X25519, HKDF-SHA256), HKDF-SHA256, AES-256-GCM, empty AAD,
    info `kiff/sealed-claim/v1 <kid>`) with tafs cloud's private key, alone in its own secret
    (`SEALED_CLAIM_SECRET_ID`, `<kid>:<base64url key>`), apart from tafs cloud's one secret so nothing else is read or
    written with it. KIFF holds only the public half (`KIFF_TAFS_CLOUD_CLAIM_KEY`). On the wire it's
    `<kid>.<base64url(enc ‖ ciphertext)>`, and its plaintext names what it's for:
    `{"v":1,"kid","tenant_id","draft_id","agent_id","claim_secret","expires_at"}`. The open is the hpke-js library's (`runtime/src/cloud/sealed_claim.ts`), pinned, and CI checks every package's
    registry signature (`npm audit signatures`). It's tested against RFC 9180's vector for the suite and KIFF's shared one
    (`contracts/hpke-rfc9180-base-x25519-sha256-aes256gcm.json`, `contracts/sealed-claim-v1.json`).
  - **`POST /v1/setup` takes `claim_secret` or `sealed_claim`, never both.** A `sealed_claim` from a session that approves is
    refused (400): it gets `claim_secret`, so a phone's start can't be steered onto this path. The claim opens only for the
    session's own account, the draft sent with it and Setup's agent, before its expiry. A wrong kid, a seal that doesn't open,
    another version, account, draft or agent, or a late one all answer one refusal (403 `sealed_claim_refused`), and nothing starts. With no key set, or
    one tafs cloud can't read, it's 503 `sealed_claim_off`. The key is never logged, and never in an answer.
  - **`GET /v1/setup` offers a view-only session talks-first only while tafs cloud holds a key it can open with.** Without one,
    such a session keeps the start as before.
  - **Its tools and Cards are still another device's.** Their card is `tools.approves_here: false` for a view-only reader, so the
    apps show their own "approve on another device" line and offer no Give there.
- **Coach's screen shows its box at once:** no wall asking for a fingerprint first.
- **The first Send starts Coach with nothing asked.** The phone signs its own `no_tools` draft with the device key alone, since
  it grants no Card, and tafs cloud claims its key as ever. Talking first also skips the setup yes (`tafs.setup.v1`). So that
  first Send also enrols this phone with planque, and on an account's first phone it mints planque's connector key in KIFF
  (`POST /v1/keys`, on planque's `409 needs_key`), with nothing asked. The key holds no Card: what Coach may do is still asked
  when its plan first needs a tool (Android: `startCoach`'s `asksNothing`, `enrolForCoach`). A session KIFF no longer holds the approval key for isn't offered
  it, and its Start stops as any start does.
- **The tools aren't asked at the end of the start.** While they're still to give, Coach's box stays open: tafs cloud serves
  `tools.talks_first: true` on every tools step, and Android no longer has a locked box for it. They're asked when it's time
  ([When it's asked for](#when-its-asked-for)), as the Coach's tools card above the conversation: with no fingerprint, Open settings and Check again; with one, Give.

Android follows it (`AppModel.startCoach`, `coachTalksFirst`, `showTalksFirst`, `CoachScreen`; `CoachStartTest`,
`CoachTalksFirstScreenTest`, `ApprovalKeyLaterTest`); iPhone and iPad follow.

## What Coach shows

Coach writes messages and shows cards (`SetupComponent.Kind`). A card grants nothing by
itself: an approval names planque's grant and KIFF's draft, which the app reads from
those services, and the phone signs there. A card speaks for itself: Coach's message says only what the card doesn't.

| Card | What it is |
|---|---|
| `steps` | The plan: the work ahead, each step pending, active, done, failed or skipped. It keeps its steps; only their status changes. A step whose call was refused or failed is failed, never done; one the owner declined is skipped; one waiting on the owner stays active. The rules give a read tool the call count its Card line will have, never "no limit" |
| `notice` | Something to know |
| `confirm` | A choice between a few answers. One that names a taf in `starts` is its [Start card](chat.md#the-start-card), in tafs cloud's words |
| `questions` | Several questions at once, every word Coach's. The app adds "Something else…" under each, and "Chat about this". A question with no choice is what only its person can type (an address): its box stands open, with no "Something else…" to press (Android first; the other apps in their next versions) |
| `approval` | A connection or a Card for the owner to approve, with planque's own text and KIFF's draft |
| `sign_in` | The vendor's sign-in page, for a connection the owner approved |
| `result` | The hand-over: a new taf to start, or a taf's new version to try |

The owner's answer to a card goes as data, one answer per card
([chat.md](chat.md#cards-that-wait-for-an-answer)). Both apps answer through
`POST /v1/tafs/{id}/components/{component}/answer`, and each card shows the answer the thread
holds, in kiff/agents' words; the iPhone app does the same. tafs cloud still takes the
earlier message form, `"[<type> <id>] <answer>"`, from an older build.

Coach's chat behaves as a taf's ([chat.md](chat.md)). What starts an answer goes to the top
and stays there: a typed message, or the card the owner just answered. While Coach works,
its work block sits under it, before the first thing the answer records, and folds in
place to "Worked for" when it ends. Each answer lists its own steps, starting again after
a pause, in Coach's words ("Preparing the Card"), never a tool's name. On a wide screen, `SetupShapePanel` beside the conversation shows what Coach has
made so far: the taf's name, the plan, the tools it connects and the Card KIFF drafted.

## Making a taf

Coach asks what the job is, where the work comes from and which systems are involved,
then shows its plan. What the owner's words already say isn't asked, also where a taf they
have does otherwise; a question about that taf opens with its name and what it does today.
Then, each step behind the owner's yes:

1. **Connect.** Coach asks planque for a connection to the vendor's MCP server, for the
   taf's own agent. The owner approves planque's grant (one Face ID), signs in on the
   vendor's own page, and the phone confirms the sign-in with the code it brought back.
   planque keeps the vendor's credentials; KIFF lists the connection's tools.
2. **Choose the tools and draft the Card.** Coach picks the tools the job needs, by what planque says each one does, and
   submits a KIFF draft of the taf's Cards: what each tool may do, how much each time, how much over a stretch of time.
   The figures and stops are the owner's, as they said them. A job with no number in it is complete: reads and the plain
   changes KIFF knows run, and everything else asks each time. What Coach adds of its own is a suggestion, marked as one
   until they sign ("Coach's suggestions" below). Each card
   Coach shows has an id no earlier card in the conversation had. KIFF takes a Card only for a tool that is connected.
3. **Approve the Card.** The owner reads the Card on its approval card and confirms it
   with one Face ID, which signs exactly the draft version shown (tafs cloud names it: see
   [Approving: tafs cloud decides](#approving-tafs-cloud-decides)). Each draft Card's lines
   are KIFF's `lines` for it, as they come. A Card with a tool KIFF drew no line for is refused before the tap, for every
   app (`card_unworded`). An editor's draft
   waits for an admin to confirm it in KIFF.
4. **Hand it over.** The result card hands over the taf, with its job as Coach drafted it
   from the owner's words, any job at all (kiff/tafs#476): `summary`, one line on what this
   taf does, `kickoff`, what each run is asked to do, `instructions`, how it works,
   `sources`, the form, sheet, folder or board the job names, each by its id, and
   `cron`, when it runs, with `checks`, the reads that list its work (one as `check`), `once`, the one day and hour it's for
   (`2026-12-26T09:00`, in the person's place), or `unscheduled`. A day that has passed is refused, and Coach is told to ask for another.
   Its `tools` are ids, and the thread draws each by its title on the taf's Card, in the reader's language where tafs has one;
   one with no title stays an id, which each app makes words of.
   Coach finds each source's id while the owner is there: by name from
   the connection's list, else it asks the owner which one or for its link. tafs cloud
   refuses a source with no id, and a job that leaves an id to fill in (`[form ID]`), so a
   taf never reaches its first run without what it reads (kiff/tafs#2227); its definition
   lists each source by id.
   A taf whose draft was signed to wait for its Start is made with its schedule off and nothing
   fired: its person taps Start on Coach's [Start card](chat.md#the-start-card), and Coach hears when its
   first real run ends.
   What a taf works from later is its version's too, never one chat's. When the owner gives a
   taf a folder or a sheet in its chat, the taf uses it for that request and shows an
   `ask_coach` card to add it to its setup. Coach makes the next version with the
   improvement result's `sources`, the full list, each by id. That
   version's definition lists them, so every run of it has them: a door's, a schedule's
   and a chat's. tafs cloud keeps each version's list (`sourcesBy`), and the taf's
   `work.sources` follows the version that's live, and goes back with it. A starter job's
   taf takes none. Before this, a link given in a chat reached only that chat's runs: a door run
   five minutes later had nothing.
   Every schedule checks first: each firing makes that read without the model, and the
   AI runs only when it lists something new, so a quiet schedule costs nothing. `first:
   "all"` makes the first check hand the queue already there; `"new"` hands what comes after the
   version is installed when the cursor is a time, and an id cursor starts at the first check. Once the owner approves the Card and
   nothing else waits, Coach shows the result that turn. Until the result hands
   the taf over, its draft is confirmed and unclaimed, which is never a reason to stop; only after a
   failed result does that state mean the taf didn't start. Before the result, Coach
   sizes the job: it makes the check's read once itself, with its
   arguments, `limit 1` and the total where the vendor gives one, and never hands over a
   check it hasn't seen read; with more than 50 items waiting, or no total, it bounds the
   kickoff and instructions (the 20 most recent, and the total) and tells the owner how many
   wait. A result with `cron` and no `check` is answered failed, in words Coach acts on.
   Where its person is asked for each call of the check's read (`each_call: "asks"` in the rules agreed in its chat), nothing makes that read
   with nobody there to answer: no first look, and no check on its schedule. Each firing is a run, at most once an hour, and
   it asks there. Where its approved `cron` starts it more often, the card's `answer.outcome.look` says the timetable it has now, for Coach to tell its person. A check named later, by `taf_dial` or the app's dial, is left out the same way, and the answer's `check_left_out` says so. A read
   that's only counted keeps its check, and has no first look. A look that Coach wrote and its app couldn't take as it was asked (400 or 422, with no word of anything else) is told as not tried yet: it says nothing of the taf, which writes its own requests, and Coach offers its person to have it try its job. A check's read is the taf's own, so asked wrongly it's the taf's to put right. A check whose list (`items`) isn't a list in what the reads Coach made in that conversation answered is answered failed too, with the lists those reads do have, and nothing is made; with no read that answered JSON, or one cut short, the hand-over goes on. A failure in a field Coach wrote (a 400 on the result's own fields, a check whose list isn't where its reads found one, an undisclosed sending tool, a disclosure in a field that can't hold words) starts with "Fix this and show the result again:" (`COACH_FIXES`). Coach reads it whole, and the owner never does. One taf has one hand-over card in the chat (`oneHandOver`): a try is left out of the thread once Coach shows the result again, and so is a second result for a taf that's made already. The last try's card reads as setting up until the hand-over's hold is over, and past it, with none made, as not set up, with "Coach's hand-over wasn't finished" (a demo's red "check.items is where the list is…"): a fact, not an instruction, since every app draws it as "{name} wasn't set up: {why}." followed by its fixed "Coach knows, and hands it over again." An improvement that was sent back has no card once Coach has written after it in that chat: the card is headed as the taf's new version, and none was made, so Coach's words are the answer. The log says why each was sent back, as a code (`handover_sent_back`: `check_misfit`, `undisclosed`, `line_misplaced`, `setup_unread`, `made_before`, `field`). The owner's own failures (their role, no person asking, KIFF not answering) read as before. tafs cloud starts it as the
   person KIFF names and answers the card itself (`answered_by: "tafs cloud"`): kiff/agents
   claims the key from Coach's draft, and the taf joins the account's list
   ([tafs.md](tafs.md#starting-a-taf)). The conversation carries the card's answer
   (`answer.by`, `answer.outcome`: `{taf_id}`, with `check` when its first check couldn't read, or `{failed}`), and the card shows it.
   A first check that finds the taf's key not stored yet (the hand-over has just claimed it) is tried again, up to
   4 times over a few seconds; still not stored, `check` says so in plain words, never the secrets store's own:
   set up, with Open; why it wasn't, with no Try again, since Coach hands it over again
   itself; and until the answer comes, "Setting up…". A first check that read but didn't find what it named leaves the taf
   on plain timing, at most once an hour, and `check` says so: Coach fixes the check with `taf_dial`. That line is Coach's alone: the person never asked for a check, so their Coach chat shows nothing of it. A result whose Card the owner hasn't
   approved yet (KIFF's `draft_not_ready`) with no approval or sign-in card waiting beside it in the same run is answered at
   once, in the words below: nothing asks the owner for that Card (a redraft shown with no approval of its own), so
   Coach shows its approval, and the result once the owner approved it. That result, shown again under the same id, is a
   hand-over of its own: each is held per call (10 minutes, so a repeat note or a second phone makes one taf), never
   per card id, and its wait for the Card starts again; a note a hold skips is logged (`handover_held`). With one waiting beside it, the
   result isn't answered at first: it waits, and the taf is made once they
   approve, with the next note, chat read or sweep: the sweep tries a waiting hand-over every 5 minutes for
   its first hour, then on the deletions' backoff, so no one need open the app. Each try is logged. Every route that
   starts a Coach run gives it its note (`coachNotify`: a message, streamed or not, Improve, a did-this-happen check, a
   turn after a task), so the hand-over comes when the run pauses. The same sweep
   reads each account's paused Coach runs to the last page (`pausedRuns`, `show`) and hands over any result no hand-over has taken once
   its run has been paused a minute: a note that never came (a route that set none, a note lost) no longer leaves the
   result waiting for an app to read the chat (`handover_scan`). A hand-over that still meets server errors past its
   first hour is answered failed at its next try, "Coach's hand-over wasn't finished" in the account's language
   (`handover_gave_up`), so Coach tells the owner and hands over again, never a wait only an app's read ends. Still
   unapproved 15 minutes after the run paused on it, nothing is asking for that Card, so the result is answered in plain words, in the account's
   language (`{failed: "<taf> isn't set up yet: its Card wasn't approved. Approve it to finish."}`, `setup_card_not_approved`;
   a result naming no tools is a taf with no app, which has no Card: "<taf> isn't set up yet: it wasn't approved.
   Approve it to finish.", `setup_not_approved`), and Coach asks for the approval. The app starts nothing itself
   (Android: `CoachWords.handOver`, `HandOverCard`; for a taf set up that isn't listed yet it reads the list
   again, and, while Home doesn't list it, up to 3 more times 3 seconds apart (`AppModel.SET_UP_READS`), so the
   card never stays on "Setting up…" until a pull, Android 1.27.6). The iPhone app reads the list again once.
   A taf's next version is made by tafs cloud the same way, from an improvement's result; an app that makes it first gets
   the same one.

**A change carries its hour.** An improvement's result takes `once` or `cron`, as a new taf's does, and never both. tafs cloud
holds it to what a new taf's hour is held to, in the time zone of the person who asked, and refuses by name one that has
passed, one that comes too often, and one hour for a taf with several timetables (those change with `taf_dial`). The hour is
kept with the version, so:
- the change's card and Versions say it after Coach's note ("When it works: Every Friday at 18:00."). Where nothing moves them, the
  hours the taf runs at are said just the same, and then that they stay as they are now; where those can't be read, that
  alone. It's worked out from the hours kept, at each read, never from the note's words;
- Coach hears that same line in the answer to its result, before it writes to the person;
- installing the version puts its hours and its words in place, or neither ([api.md](api.md));
- going back to a version brings back the hours it worked with. A version from before hours were kept leaves them as they are.

A taf whose tools can't find its work by themselves is made **unscheduled**: it works
from its chat.

A taf made before checks existed keeps its schedule as it was: every firing wakes it. Coach
adds a check at its next dial change (`taf_dial`'s `checks`), which goes live with that
version. A taf reads up to four lists on its one timetable, one for each list that brings it work,
an answer it waits for among them: a firing reads each, and one run begins when any lists something
new, with what each found (kiff/agents' `checks`). A taf with one list is written as it always was,
`check`, and only several are written as `checks`. A taf with checks keeps one timetable: kiff/agents
keeps each list's cursor per schedule, so two would hand the same work twice, and the dial refuses a
second one with the nearest single timetable (skill `the-dial`). The same list twice is refused, as
kiff/agents counts it: its read, where its list is, its cursor and id, and its arguments.
Changing what a taf's lists read is no second timetable: `taf_dial` with the same wakes and the
new `checks` replaces the taf's lists. A check moved to another app moves the runs' reads with it, in a
next version of the taf whose instructions read there and name none of the old tools. A wake never
takes input: the words a schedule's run opens with can't be changed from Coach, so what runs do changes
in the taf's instructions. A version's note says only what its instructions or draft carry: a new
summary alone changes no run (skill `the-dial`).

**What it will likely use, before the owner approves.** `taf_estimate` says it in one line, in words Coach gives as they
come, never a figure of its own. Before it shows the card of a dial version of a scheduled taf, Coach calls it and says its
`words` right before the card; when it answers `estimate: false`, it says nothing about cost and goes on (skill `the-dial`).
The line is from credits as KIFF counts them: the tool reads the taf's runs with its call's
permit (`POST /v1/coach/credits`), and when KIFF can't answer, it falls to our tests or says it
can't tell yet, never a guess. Nothing waits on an estimate ([api.md](api.md#a-tafs-estimate)). The result's
`taf.recipe` would keep the recipe on the taf, but kiff/agents' result card doesn't take that
field yet (it refuses unknown fields).

## Where results go

When the owner says where a result should land, Coach finds the app's write (the taf's
connection's catalog, or a search across the catalog and a connection asked for), fixes the
arguments that pick the place from the owner's words (a list read on the taf's connection,
with the owner's OK, and a pick by name in a questions card, never an id asked for), says
what each field takes in words (`fill`), and drafts the place with `taf_dial` as the taf's
next version, which the owner installs (`runtime/src/cloud/setupdef.ts`). A place moves no
money: a money tool is never a place, and tafs cloud refuses one the taf's Cards count in money,
at the dial and when the version goes live (`places.ts`). Another taf can be the place: the result becomes its
work, never Coach, and that taf may hand its own result on once more. tafs cloud hands one piece of
work on twice at most and never to a taf that already had it, and Coach says so when the owner asks
for a longer chain or a loop (skill `the-dial`). Opened from a delivery that wasn't made ("Rae
didn't deliver to Google Sheets · Refunds 2026"), Coach reads the taf's last request for why
and proposes the fix as a version; it never retries the delivery itself, which is Send again
on the taf's page (`docs/reliability.md`, "The taf's own places").

## Approving: tafs cloud decides

**What the taf is for stands over what's signed.** A draft may carry the taf's job (KIFF's `job`), signed with its version and
quoted in KIFF's `card_title`. On Android every card that shows a draft's lines heads them with that title, or with the job
alone, quoted, where the title doesn't read; and where a job is signed that neither puts before the person, the card says it
couldn't be read, with Try again, and Approve waits. A computer's ask in Needs you is headed by the same title already, so it
isn't said twice there. The iPhone, the iPad and the computers head the card by its name for now.

**A no ends the approval, not only its card** (`withdrawRefused`). **Decline** on an approval card, or its old form as a
message, withdraws the Card draft at KIFF with the person's own session first, and only then does Coach hear it. So no
other card of that draft, in any chat or on any device, can be approved afterwards, its connection's step included.
- **The requests for its connections end with it** (`declinedRequest`): the card's own, and each one its draft names. planque
  ends them there and then, so Coach never reads one as "still pending" after the no, and no later yes connects it. A
  connection that's signed for or in use stays. A card with no draft, for a connection alone, ends its request the same way.
- **Who may approve it may end it** (`cards.manage`). Anybody else's no is their own answer, and the draft stays for those who can.
- **A no that isn't kept is never drawn as one.** KIFF not reached, or the draft being tried or confirmed just then: 503
  `no_not_kept`, with `words`, and Coach hears nothing. For a card with no draft it's planque that keeps the no, so the same
  503 when it isn't reached. With a draft, the no is kept once KIFF has it: a request planque doesn't end then is only
  logged, and lapses by its own deadline.
- **A no to a card that's settled ends nothing:** 409 `card_not_waiting`, with `words`. Another device may draw the old card
  still, and the new one that took its place waits as before. A card nobody answered whose run is over ends its own draft
  (409 `said_no`), never one that replaced it.
- **Approved meanwhile:** 409 `already_approved`, with `words`. A no undoes nobody's yes.
- **A change to a taf at work:** the change is dropped, and the version people have goes on.
- **Approve on a card they said no to** answers 409 `said_no`, with `words`, for a connection's approval with no draft too.
- **Approve on a request that planque already ended with a no,** said on another device or in another chat (its grant is `failed`,
  with `failed_cause` `declined`): the card's answer is `declined` and reads "Declined". Coach hears that they had said no, and
  asks for the app again only if they still want it. Any other `failed` one reads as a connection that didn't work.
- **Every device draws the same answer.** A turn with two cards waits for both, and its chat records the answers when it goes
  on; until then the conversation reads them from the run (the five newest runs with a card open).
- **To have something changed,** the person says so and Coach drafts again: a new draft, with a new card.

An approval card's outcome is tafs cloud's to decide (kiff/tafs#413); the apps only sign. On
**Approve**, the phone sends that it was tapped and what the card showed (`POST
/v1/tafs/{id}/components/{component}/approval`: the grant, the digest and draft version
rendered, KIFF's words for the connection as the phone read them), with its signed read of
the connections, which tafs cloud forwards to planque unchanged. tafs cloud reads planque's
grant as that phone and KIFF's draft with the person's session, and answers one of three
things (`runtime/src/cloud/approval.ts`):

- **answered**: nothing to sign, and Coach heard it from tafs cloud, as the person's answer to
  the card: `already approved: <vendor> is connected and its Card is confirmed` when the
  connection and its Card were approved earlier, with their own signature; `failed: <why>`
  otherwise (no such connection, a connection planque failed, with its reason whole and that only a new one
  mends it, an app signed in to with no tools given yet, whose tools come next, a request whose digest isn't its
  hash, a connection already connected with no Card to confirm, a draft KIFF dropped). The
  card shows tafs cloud's `note`: "Approved" where the yes stands, a second old or a week (`already approved` is for Coach), or why not.
  An app set up on demand (kiff/planque#87) opens as any other app's does: the owner may open any of its
  writes on the Card, and tafs cloud signs that draft. A managed app is never held for being new to tafs.
  Coach never writes a plain write's `opens`: KIFF fills what a write that can't be undone opens, from
  its own classes, and the Card's lines name each one. Delete and money open only when the grant names
  them, so Coach writes `opens` only for a tool the owner chose that deletes or moves money, whether it
  runs on its own or asks each time.
  A draft that leaves one of the taf's tools on no Card is answered `failed: …` too, naming
  the tool, when no Card in force for the taf's agent covers it either (KIFF's
  `GET /v1/me/mandates`): KIFF refuses every call no Card covers (`no_mandate_issued`), reads
  included, so the taf couldn't use it. Setup's own reads (planque's `setup_reads`) are left
  out. When the Cards in force can't be read, the answer is **read_again**, never a signature.
  So is a draft read without its Cards, on every grant: each check here reads them, so none is
  skipped, and nothing is signed. A draft with no Card at all (KIFF's `null`, or an empty list)
  is answered `failed: …` instead, so Coach drafts one rather than the card asking it again.
  `POST /v1/connect/grants/{grant}/check` runs the same checks with nothing signed, for a caller
  that confirms the draft itself (the e2e), and answers with each refusal's reason code, and
  `redraft: true` on a refusal the chat's read tells Coach (below). It also says `checked_on_read`:
  whether the chat's read checks this card at all, by the rule below (`checkedOnReadFor`), with
  the `can` the caller sends, so the e2e takes the product's rule rather than a copy of it.
  A taf with no app's approval (a draft and no grant) has its own:
  `POST /v1/connect/drafts/{draft}/check` runs Approve's checks on that draft (no Card,
  no planque grant for its agent, the version shown, the rules agreed), on the
  approval card the caller's conversation shows for it, with nothing signed.
  The same checks run as the phone reads the chat, before an approval card over a draft is
  drawn (a connected app's Card alone, or the Card signed with added tools or a key, `tools_and_cards` and
  `key_and_cards`), with the grants that read has, read with the phone's proof. **Every refusal they find goes to Coach
  then** (`toldOnRead`), as the card's answer, and the card is drawn answered, never with Approve: nobody gives a
  fingerprint to a Card that's then refused. No list says which refusals are told, so a new check is told without a
  line more. One waits: another app of the same Cards still to connect (`other_app_first`), where this card
  connects its own app first; once its step carries the Card, it's checked again. It's told once per draft
  version, across phones (a claim, then the answer kept a day). A draft another phone is confirming, or one being
  undone, is neither approved nor refused: it's read again (`draft_moving`). That, a read past
  its time, or a person whose role can't manage Cards or who hasn't agreed to AI use, draws the
  card as before. The tap runs every check again, always: the read's is a hint, never a pass. A refusal of the Cards
  themselves, at the tap too, goes on after its reason: "Refused by tafs cloud's check, not by the owner: this approval is
  closed and nothing waits for them." On a grant not yet connected, it adds that its tools (or its
  key) weren't approved either and come with the new approval. Then "Draft it again now
  and show a new approval." and, last, "Change only what this names; every other line stays
  exactly as agreed." (Coach read a bare `failed: …` as an approval still waiting.)
  **One yes for a job.** The newest rules notice is what the person reads; the approval over its Cards is where they say
  yes to both, with one tap, so its Approve is drawn with no Agree of the rules before it. A limit or a tool Coach
  suggested is theirs once they sign it, like one they typed. What's signed is what they read: the Cards are held to the
  newest notice's rules, and a Card KIFF drew no lines for is refused before the tap (`card_unworded`).
  **One signature for the whole job, with its apps.** When KIFF's draft names the taf's connections (`connections`: each
  one's grant, digest, app, account and tools), one card and one fingerprint approve its Cards and every app in it
  (`decideJob`). It's the draft that's signed, at its version, which KIFF changes with any connection. Before it's asked,
  every connection is read, is worded by KIFF (one `connection` line each), and is held value by value to planque's grant
  (`jobChange`: the grant, its digest, this taf's agent, signed in and not yet connected); every app also passes its own
  approval's checks (`jobCheck`). A connection that can't be read is never a draft without any: it's `read_again`. One that
  isn't what planque holds, or an app the Cards cover that waits and isn't in the draft (`app_unnamed`), is `failed: …`, so
  Coach asks for that app or drafts again. Once KIFF issued the draft, tafs cloud asks planque to connect its apps
  (`connectApproved`, planque's `POST /v1/accounts/{tenant}/drafts/{draft}/connect`), and Coach hears `approved` only when
  all are in. While one isn't, the card says "Connecting …": the phone's report is answered 409 `sign_in_not_confirmed`, and
  the next report or read of the chat asks again (`connectOnRead`), with nothing more to sign. A connection planque found
  changed, or an approval it no longer takes, is `failed: …`: the rules stay approved, and those apps take their own
  approval. A computer's passkey can't sign it: the card says to approve it on the phone, and
  the answer carries `code: "phone_only"`, on which the computer asks the phone for it. A draft that names no
  connections is approved as before.
  **The owner reads why, on every read.** What goes to Coach is written for Coach, and kiff/agents
  records only that, so the owner's own reason is kept beside it: whenever tafs cloud answers an
  approval card in the person's place with a failure (the check on the read, Approve's refusal at
  the tap, an approval that settled as failed), its note is kept for the card (per account, chat
  and card, 30 days), and every read of the chat words the card's line with it: "Approve · it
  didn't go through: Coach drafted this before you agreed to the rules it showed…". Only where no
  reason was kept does the line say "it didn't go through" alone (`keepApprovalNote`,
  `fillApprovalNotes`). The apps draw the line as sent.
  A Card covers a tool by the name planque registered for this taf (`request.tools[].name`),
  never the vendor's own (`tool`). When the vendor's name was taken in KIFF, planque gives the
  tool a free one (`list_charges_noyy`). A draft whose Card names the vendor's name
  (`list_charges`) while the registered name is on no Card is answered `failed: …` too. The
  answer names both, so Coach drafts it again over the registered name. That vendor name is
  another connection's tool in KIFF, whatever else holds it.
  No window or shape of a limit is refused for itself: a count or an amount over the taf's whole life, a week's, an
  hour's or a day's, for the whole tool or for each item, is signed when it's what the owner agreed
  (`rules_unagreed_figure` refuses it when it isn't). "Write to these 40, then stop" is a count of 40 over the taf's life.
  Money runs on its own only inside a total the owner signed. Which figures let a purchase go by itself is KIFF's to say: where
  a rule says it goes and KIFF asks each time, nothing is signed, and Coach hears that each purchase asks. A stop on each call ("never above €5") with no
  total goes on a Card of its own that refuses past it, where the rules also ask below it: "ask me each time" (a
  count of 0 a day, asked) or a total that asks (`moneyCardsOf`). A limit for each item is never that total.
  A browser's checkout pay (`browse_pay`, or KIFF's name for it with the grant's suffix)
  declares no amount argument, since KIFF counts the checkout's signed total, so its
  agreed figures are its grant's purchase rule, never sums or a count of its calls (`rules.ts`,
  `payRulesOff`). Each call's amount is `per_purchase`, a day's amount `per_day`, one over
  7 days `per_week`, one over 30 days `per_month`, a count a calendar day `purchases_per_day`, a count in a rolling hour `purchases_per_hour`; a figure that
  asks (or a count of 0 a day) makes it `ask_each_time`, else `within_limits`. Only a figure that refuses is
  on the purchase rule: KIFF refuses a purchase past each one and never asks, so one that asks ("up to €30 by
  yourself, above that ask me") is left off, whatever its window, and every purchase asks. A draft whose
  purchase rule isn't exactly that, or that has a figure it buys alone up to (`alone_up_to`), a `per_action_max` on the pay or any total but
  KIFF's count on a Card covering it, is answered `failed: …` with the purchase rule to draft
  (`pay_purchase`, `pay_total`); a refusing figure a purchase rule can't hold (an item's total, one over
  24 hours) is refused as such (`pay_rules_unheld`), never moved into the taf's instructions. The money
  Cards, the count and the figure checks below leave a pay to it. A pay buys within its limits
  only where the owner's agreed rule does (no figure that asks): the drafted purchase rule's mode
  is the agreed one.
  **Where a pay delivers**: the owner's delivery address goes on the pay's
  rule as `deliver_to` (`{line1, postal_code, city, country}` and `name`, `line2`, `region` when
  given; read whole, on a checkout pay only, else the notice carries no rules), and the drafted
  `purchase.deliver_to` is exactly it, field for field: one left off, another, or one the rules
  never agreed is answered `pay_purchase`. KIFF refuses a checkout delivered anywhere else. The
  notice says no address: where a purchase is delivered is on the Card, and the person reads it in KIFF's line for it.
  **The rules the owner agreed, as data** (`rules.ts`). A rules `notice` carries, beside Coach's
  sentence, `rules: [{tool, over: "ask" | "refuse"}]`: one entry per tool the draft will cover, at
  most 64, `tool` as planque names it before KIFF's suffix (`send_reply`, not `send_reply_k3f9`),
  since the rules are agreed before the tools are declared. A taf with no tools (a door that answers
  by itself) has `rules: []`: the owner agrees to the notice's words and to no tool, so a Card
  covering a write after it is still refused as never agreed. **No separate Agree.** The approval is the
  one yes. A confirm that asks for an Agree (it offers `agree`, or names a notice in `agrees`) may still wait in an older
  chat: the conversation read and the message stream serve it `agreeable: false`, so no app draws its Agree, and tafs cloud
  refuses an `agree`, by its button or its old form in a message (409 `rules_blank`, `agreeChecks`), whatever an app
  drew. Any other answer to it goes through. At the check, tafs cloud reads the card's conversation with the person's access and takes the newest rules
  notice shown in it. Then each Card covering a tool of the taf's connections has `on_exceed: "owner"`
  where its rule says ask and `"refuse"` where it says refuse, matched through
  `request.tools[].tool` → `name` (a Card that says nothing holds, as KIFF does); otherwise it's
  answered `failed: …` naming the tool, the rule and the Card's `on_exceed` (`rules_on_exceed`).
  A rule that goes ahead with no figure ("add a note to each new dispute") says nothing of what happens past one, so either
  answer on its Card signs: past KIFF's own count is KIFF's, and KIFF takes a write with no total only on a Card that asks past
  it. A figure on that Card is still refused, since nobody agreed it (`rules_unagreed_figure`).
  A write with no rule is refused too, and so is any tool KIFF counts as more than a read, by its own class or by the Card's
  own line, never by its name (`rules_missing`); a plain read with none, and a rule for a tool
  no connection has, change nothing. The newest notice shown is the one the draft is held to,
  whatever an older one said, and one shown again with no rules takes them back. These go to Coach on the chat's read like
  the refusals above; the two that need the rules shown again end "Show the rules again, put right, then draft it again and
  show a new approval: the owner agrees to both with that one tap." in place of "Draft it again now…", and then that nothing
  waits for the owner until that approval is shown, so Coach never ends a turn on "waiting for your approval" with no card
  to tap (`SHOW_NOW`). With no rules notice in the
  conversation, the draft is refused (`rules_required`): what happens past each limit is the
  owner's to agree. A conversation that can't be read is read again, never trusted.
  The check route (`…/check`) checks them in the conversation its caller shows
  (`conversation`, its events), as the e2e does with the setup it runs itself; with none, it
  doesn't, and says so on every answer (`rules_unchecked: true`).
  **What the person reads is what's checked.** The notice counts only as this person was served it: tafs cloud keeps a
  digest of the text each chat read or stream gave them, for 30 days, and Approve holds the Cards to the newest notice
  whose served text is the one it checks (`rulesServed`). One that
  says something else now answers **read_again** and signs nothing. An approval drawn before the newest notice is out of
  date: it answers **read_again**, and Coach shows it again under an id of its own; the old id never signs. The chat and the
  check put the thread's cards in one order (`asDrawn`: the time, then the place in the run), so "newest" is the last one drawn.
  **Coach's suggestions.** What the person didn't ask for reads "Coach's suggestion: …" before the rule, in the notice's
  language, until they sign (`withSuggestions`, `suggest_label`). A figure is marked by tafs cloud: one on a rule whose digits
  are in none of the person's own messages before the notice, whether Coach marked it or not. An amount and a count of the
  same number are two figures: "€50" is an amount, and a number with no currency beside it ("up to 50 each") counts as both. A Card
  they approved makes its figures theirs too; an app they only connected makes none. A limit they said in words ("never more
  than three times a day") has no digits to find: Coach may give those words as the limit's `asked`, and where the person
  typed them, KIFF is told the limit with them, as they typed them and at most 120 characters (`marksOn`). It then isn't
  called Coach's; KIFF shows the words beside the limit, and whether the two say the same is read by the person, never by
  tafs. A limit whose figure is theirs in digits carries its words the same way, so a rule that asks past "never more than
  €410 a day" is read beside those words. Words they didn't type, or too many of them, are left out; a limit with no
  figure of theirs is then Coach's suggestion. A tool is marked by Coach
  (`suggested` on its rule), and by tafs cloud where Coach gave with it no words that they typed. A limit's words count for
  the limit alone: the same ones can stand behind two tools, and only one of them was asked for. It's a label only: signing
  it is a yes like any other, and nothing is refused for it.
  **What only stays isn't asked about.** A change is mostly said in a new chat, where nothing of the older rules was typed. Only
  KIFF has the Card in force, so its draft says what stays, one entry for each rule (`stays`, read by `keptByKIFF`), and that
  carries no mark: neither where the draft is finished nor where the yes is taken (`marksOfDraft`). A notice may say `stays` on
  its rules and limits too (`staysOn`). It then has to say the same as the draft, all of it, or no yes is taken and Coach shows
  the rules again (`staysAgree`). A notice that says nothing of it is taken as before. Kept with a version, it's held to that
  version's draft the same way.
  A tool of Coach's can be one that the asked-for one can't do without: the look that finds the payment to refund. Coach says
  which tool it's for (`for` on its rule), tafs cloud passes that on with the mark, and KIFF alone says what the person reads:
  "Needed for what you asked: …" where the tool only looks and the one it's for is on the same card and is no idea of Coach's,
  and "Coach's suggestion: …" for anything else, a change, a message or a payment among them. Where
  KIFF writes the Card from the rules, its own line on the approval says so, by the tool's title and in the person's language,
  and it takes no yes on a Card before it was told: the notice stays Coach's sentence alone (`servedNotice`).
  The kinds of shop on a purchase are the person's only where Coach gives each of them words of its own that they typed, at
  most 120 characters, no words for two and none a part of another's. KIFF is told each kind with its words and draws the two
  side by side, since "from stationery shops only" once stood behind two kinds. In every other case they're Coach's suggestion.
  Rules in the shape from before that have no such line, so each is a line of its own after Coach's sentence, "Coach's
  suggestion: Refund charge: €50 a day", in the notice's own language, else the account's. There, a figure that can't be
  said truly (a count of 0, KIFF's own stop, an amount with no currency) leaves the tool named alone.
  **A version's Card.** KIFF takes no yes on a Card it wrote from the agreed rules until it's told which of them weren't the
  person's idea. Under an approval in this chat that's read from the chat, as they approve. A version is installed later and
  from anywhere, so what was agreed is kept with it when it's handed over (`agreedRules`, the record's `agreedBy`: whose
  agreement, the rules, and which were suggested; the newest three versions', until each is live), and one function makes the
  Card ready for every way that leads to a yes: a try, the switch, its Finish, a draft made again (`draftReady`). It's done in
  the session of the person who agreed. Somebody else's session, rules that aren't the draft's, or nothing kept is refused in
  words before anything stops: it's never signed as if every limit had been theirs.
  **What the person reads, and who says it.** Coach's notice is one sentence on the job. What each tool may do, when it asks,
  each limit, who it may reach and how long a question waits are KIFF's lines, on the approval, in the person's language
  (`category_lines`). So nothing reads Coach's sentence for a figure or a promise: "Invoice 2026-117" is the job's own
  number, and was once taken for a limit nobody had set. The rules stay data: the Cards are held to them, and the notice is
  served without them and without any `lines` (`noticeAsServed`, `agreed-text.ts`), by one function for what the apps are
  sent and what Approve checks, so the two are the same bytes. An app that counts a notice's rows against its rules has no
  rules to count. **One try's sentence, once.** Coach shows its rules at each try, under a new id. While nothing between two of
  them was the person's to answer, and they wrote and said nothing, the earlier one came to nothing: the chat serves the last
  alone (`conversation`), which is the only one an approval can hold to. Coach's record keeps them all.
  **A term with no line of KIFF's isn't put to a signature** (`card_unworded`, `unwordedCard`). KIFF says which of the lines
  drawn are each Card's terms (`terms`, by the Card's id: the words, as drawn). Each has to be among the lines of the limits,
  held string to string. A Card on the draft with no entry is one KIFF couldn't put into words, and is refused; an empty entry
  says it has no term. An answer of KIFF's with no `terms`, or with any in another shape, is no answer. tafs cloud reads none
  of the words, counts nothing and doesn't know which lines are terms, so a line KIFF adds one day, or words another way, needs
  no change here. A tap, a taf being put on its version and an install all check it.
  **What stays KIFF's.** Its Cards are checked against the rules alone, never against words. No list of phrases reads what
  Coach meant. A notice's row keys are never Coach's to write: `cards`, `card_title`, `rows_digest`, `lines_error`, and
  `limit_lines`, which the apps once read. Any a notice brings are dropped before it's sent (`withoutRows`,
  `notice-rows.ts`), so no app draws Coach's lines as KIFF's.
  **The figures the owner agreed.** A rule may also carry the figures the owner read,
  `limits: [{quantity, window, limit}]`, 1 to 4: `quantity` as a Card writes it (`count` or
  `sum(<arg>)`, the argument 1 to 64 letters, digits, `_` or `.`, as kiff/agents' schema takes it; matched exactly, so `sum( amount )` is another quantity), `window` `call` (each
  call's), or a total over any window KIFF's served grammar has (`calendar_day`, `rolling_1h`, `rolling_24h`,
  `rolling_7d`, `lifetime`), and `limit` a whole number from 0 (never) to
  2^53−1 in the Card's own units (minor units of the connection's currency, as
  `per_action_max.max` and `aggregates[].limit` are). A figure with `per` is a total for each item
  ("one invoice per order, ever": `{quantity: "count", window: "lifetime", per: "order_id",
  limit: 1}`): `per` the argument the Card's aggregate counts it by (1 to 64 letters, digits, `_`
  or `.`), over any of the same windows, never `call`. An ask and a refusal on the same window ("ask past €50 a day,
  never past €200") are two figures, and both hold, each on its own Card. A rule's figures are read whole or not at
  all: an empty list, a fifth figure, the same quantity, window and per twice with the same answer past it, or a limit that isn't
  such a number leaves the notice with no rules. KIFF's own count (`count`, `calendar_day`, 10,000,
  no `per`), which a notice may list as "KIFF adds it", is never the owner's figure: it is dropped
  from the agreed rules as they're read, so it isn't required on a
  Card (Eval 45062249364: read as agreed, it made Setup agree to it, then require it on the refund's
  Card, until Coach changed the owner's rule). On a read tool, that count is KIFF's whatever `over` it carries
  (`readsCountDropped`): reads refuse past it anyway, and it's one count on the
  reads' Card, never each tool's (an Eval, 26 Nov). A write's own 10,000 that refuses stays the owner's. The same notice shown again with another figure
  is other rules, and blocks the draft until agreed. At the check, each agreed figure is on a
  Card covering the tool with exactly that figure: `call` as a `per_action_max` of that quantity
  on the tool's grant, a total as an aggregate of that quantity with that `window`
  and no `per` (a total for each customer is another total), and a `per` figure as an
  aggregate with that quantity, window and `per` (folded). Missing, or another
  figure for the same quantity, window and per on any Card covering it, looser or stricter, is
  answered `failed: …` with the agreed figure and the shape that holds it (`rules_figures`), and
  Coach drafts it again. A rule with no figures is checked as before. A figure may say what happens
  past it, `over: "ask" | "refuse"`, when that isn't the tool's: "ask past €5 a refund, refuse past
  €50 a day" is one rule, `over: refuse`, whose call figure says `over: ask` (Eval 16: with one `over`
  per tool, the notice couldn't say it, and kiff/agents refused it three times). The rule's `over` is
  the default for a figure that says none. Each Card covering the tool then has the `on_exceed` of
  the agreed figures it carries (the tool's when it carries none), so two figures with different
  answers on one Card are refused: one Card has one `on_exceed` (`rules_on_exceed`, naming the
  split). **A tool agreed as asking each time is asked each time** (`rules_ask_unheld`), a write or a money tool as much as a read: a tool whose
  rule is `over: ask` with no figure ("Asks you each time for now") is refused when every grant covering
  it carries KIFF's `gate` and none asks (`gate: asks`, or `gate_else: asks` past a hand-out). KIFF's gate
  is the one word read: a signed `kind` that lowers the class, or a tool KIFF classes as a read, runs every
  call unasked, whatever the Card's shape (a Setup Eval, 18 Dec: the charge read agreed as asking, signed
  with gate `none`). One covering Card that asks is enough (KIFF reads every Card covering a call together, each must have room); with none that asks, a grant with no gate (KIFF has no class stored under that name) proves nothing and is refused too, with the answer to name the tool as KIFF's connection list does. A write is held too by a Card that grants it with `on_exceed: owner` and a count of 0 a day over its calls (each call goes past it): no `per`, and `actions` empty or naming it, as KIFF counts them. A 0 for another action, per item, or on a Card that doesn't grant the write holds nothing. A read agreed as going ahead is never this check's. The same notice shown again with another figure's `over` is other rules. **Money stays closed until the
  owner gives it an amount** (`rules_money_unopened`, checked before any figure to drop): a write whose rule sums no amount
  is never signed on a Card that opens money, bare, with KIFF's count, or with a total the rule never named. Coach hears to
  draft it closed (KIFF then refuses its money calls) or to ask the owner for each call's cap and a total; asked each time,
  money opens only on Cards that come home and bound nothing (no `within`, no cap on a call, no total but KIFF's
  guard: any of them runs money calls unasked up to figures nobody agreed), and only where every call is then held for
  the owner, by KIFF's gate `asks` or a count of 0 a day. **A limit the
  owner never agreed is refused** (`rules_unagreed_figure`): on a tool whose rule has figures, any
  figure a Card adds for a quantity and window the rule doesn't name, in any window (each call's, a
  day's, `rolling_1h`, `rolling_24h`, `rolling_7d`, `lifetime`). Coach hears that one figure, and to
  draft again without it, changing nothing else. No window or shape is refused for itself: a week's total, a lifetime's, or a count beside an
  amount is signed when the owner agreed it, and refused when they didn't. The person reads the rules-figures note (Eval
  43927756622: after a refused draft, Coach signed an hour's €50 held beside the agreed €5 a refund
  and €50 a day refused). A total for each item (`per`) is unagreed unless a figure with the same
  quantity, window and per names it, on any rule with figures. A count of 0 (each call asks) only asks, so it isn't
  refused here.
- **read_again**: the card is out of date (its terms or its draft changed since it was shown)
  or KIFF's words for the connection aren't on the phone yet. Nothing is told to Coach; the
  card shows the note, and the app reads the connections and the draft again. The person reads one sentence, and the log's
  `approval_ask` line says which cause it was: `draft_version`, `draft_has_apps`, `connection_digest`,
  `setup_digest`, `other_connection`, `other_draft`, `rules_unserved` (the newest rules were last served in other words, or never),
  `rules_newer_approval` or `rules_shown_after` (rules came after the tapped card), `check_signs`, `cards_unchecked`.
  What a chat's read served is kept once for each notice, its last words, so rules shown twice under one id stand.
  Every tap leaves that one line, with its account (`tenant`), its outcome and its code, and no tool name or word of the chat:
  an answer's code says its kind too (`rules_missing`, `rules_figures`, …), so why Coach asked somebody something is read from the log.
- **sign**: one message for the device's key, under Face ID or the fingerprint, with the
  prompt's words, and the call it goes into exactly as the phone must make it: planque's
  approve with the body tafs cloud built (the digest, and `kiff_profile` for a connection with
  a profile), then the vendor's sign-in and the confirm code as before; or KIFF's draft to
  confirm, at exactly that version. Before signing, the phone rebuilds the message from what it
  holds (its own account, the card's grant or draft, and the digest or draft version the person
  was shown, never the ask's) and refuses any other, and signs nothing when nothing was shown: the phone is the last check, never a signing service (Android
  `AppModel.expectedApprovalMessage`, iOS the same). The connect step's whole approve body must also be the one the
  phone builds from what the card showed: `{digest}` with the digest shown, plus `kiff_profile` with the digests of KIFF's
  words only when the card showed them (Android and iOS: `AppModel.shownConnectBody`). Another profile, other words, words
  left out or a field added, and nothing is signed. It signs that message and nothing else, makes that
  call as given, and reports what came of it (`POST …/approval/{ask}`: connected, listed,
  confirmed, the sign-in closed, no code, not connected, or failed with the service's reason),
  signed as a setup call to KIFF. tafs cloud asks KIFF whether this phone signed the report,
  then reads what holds at planque or KIFF, and only then answers Coach: `approved` when the
  service holds the connection or the Card, else `failed: <why>` in tafs cloud's words,
  whatever the phone reported. The phone never builds an approval's answer, and tafs cloud
  never vouches for one: planque and KIFF still take only the device's signature.
  The ask also says which key the call takes (`key`, kiff/tafs#494): `window`, a tap inside
  an approval window the fingerprint opened at KIFF (connecting an app; a draft KIFF's view
  says widens nothing, `confirm_key`); `critical`, the fingerprint every time (a draft
  otherwise). It is a hint: planque and KIFF decide for themselves. The report stays the
  device key's (v1), since the fingerprint goes on the call it reports; tafs cloud's check of
  the report refuses one signed inside a window for a critical ask (`code:
  critical_key_required`) or inside a window that has ended (`code: window_required`), with
  the words the card shows.

A card counts as finished only by its answer in the thread, on both apps. Every word the
apps show for an outcome comes from tafs cloud. An ask waits 20 minutes for its report and is
taken once: Coach hears its outcome once. A second signed report of the same ask (the sign-in's
return, then the fingerprint), while the ask would still be kept, answers that same outcome again,
with nothing told to Coach, even when the second says otherwise (a sign-in that failed, then one
that worked, still hears the failure: show the approval again for a new ask); past that, it finds
nothing waiting. On
Android: `AppModel.approveCoach`; on iOS, `AppModel.approve`. A sign-in card's **Sign in
again**, and Connect apps' sheet, still approve on the phone as before.

**Which sign-in card a sign-in answers (Android).** A sign-in can outlive its card: a vendor's page waits up to an hour.
Meanwhile the card can be answered ("Not now"), and Coach can show a new one for the same connection. So the sign-in's answer
("signed in" or "failed: …") goes to the newest card still waiting for that connection, and Open again starts from that card,
never the one the sign-in began on (`AppModel.liveSignInCard`). An answer refused because its card no longer waits (409)
reads the conversation again. A card it still shows waiting says "Your answer wasn't sent." with tafs cloud's words, never a
silent return to its buttons. On 7 Dec a sign-in that worked answered an older card already answered "Not now", was refused,
and left the new card on "Sign in". The iPhone follows.

**The tools card after the first start (Android).** Once the one-fingerprint start has made Coach, the start's own tools no
longer stand for Coach's: the tools card draws only from `/v1/setup` read after the start, and a read that fails draws none.
(A start on a phone that just enrolled has none standing: the start's tools are kept only for a start that can be signed
together.) If that read fails or still says `to_give` (KIFF not caught up yet), the
tools are read once more on the next read of Coach's thread, never on the start's own thread read a moment later, and then
never again for that start. On 7 Dec the row that asks for them stayed for two minutes after a start that
had given them. The iPhone follows: its start reads the tools once, and a failed read leaves the start's tools standing.


**A message during an approval waits.** Once tafs cloud asks the phone to sign, the person is approving
(a fingerprint, perhaps a vendor's sign-in), and the card's run waits for the report. A message they send
meanwhile, to that chat, doesn't start a new run, which would leave the card waiting for nothing. It's
steered into the run the card waits in (`held: "approval"` in the answer, or in the stream's `session`
event), and Coach reads it once the approval is settled. What that run never reads is sent as the next
message once it's over, as for any held message. The wait lasts as long as the ask (20 minutes). A report
that comes in after the card stopped waiting anyway (a run that went on) still counts: the phone gets the
outcome, never a conflict, and Coach reads "[approval …] The owner's approval was settled after their
message: …" with the next message (go-to-market job 3, 13 Nov).
### KIFF writes the Card, from the rules agreed

**Read here, and sent by nobody yet.** A notice can carry its rules in the shape KIFF writes Cards from (kiff/cloud, "From
rules, in place of Cards"): `{tool, on?, each_call: "runs" | "asks", limits?: [{of, most, currency?, window, past: "asks" |
"refused", per?, with?}], wait?, purchase?}`. `with` names the other rules one total counts too, as `[{tool, on?}]`: "never
more than €410 a day in all". It's on one of them, over a time and never for each call. Beside a rule, and no part of it, `asked` has the person's own words it's for. A draft
made from those rules has no Card of Coach's: KIFF writes them, and says what they hold. A notice in the shape before this
one, and a draft of Cards under it, go on as above.

Approve holds such a draft to the notice (`rulesMade` in `runtime/src/cloud/approval.ts`, `agreed-rules.ts`):
- **It was made from these rules:** tafs cloud makes their digest itself, from the notice the yes is for. KIFF's file of
  examples (`runtime/test/fixtures/kiff-rules.json`) holds both to the same bytes.
- **Its Cards hold what the rules say,** by `holds`, which KIFF reads from the Cards: each tool runs or asks, each figure with
  its window and what happens past it, no tool without a rule and no rule without a tool. KIFF asking about some calls of a
  tool agreed to run is no difference. A tool agreed to run that KIFF asks about every time is one: Coach shows the rules again
  as they'll be.
- **One total over several tools is held on each of them,** naming the others by their own names (`with: ["send_invoice_k3f9"]`).
  Held on one alone, or as a total of its own for each, it isn't what they agreed. KIFF's line on the approval
  names every tool it counts.
- **Where KIFF doesn't say what they hold, no yes is taken.**
- **What wasn't the person's idea says so.** A figure is theirs when they typed its digits, a tool when the words in `asked`
  stand in something they typed. Coach's own `suggested` only adds a mark.
- **A purchase goes to the address they gave for this taf,** `deliver_to` on the notice. With none there, to the one they
  saved. With neither, a taf at work keeps the one its Card in force has, and a new one is asked for: nothing is signed
  before somebody has said where ([buying.md](buying.md)).

The marks and the address reach KIFF on the person's own session alone, as their chat is read and before the card is drawn
(`draftFinished`). KIFF answers the draft at a new version, and only that one signs. A Card written by hand under such a notice
signs nothing.

### A card is served whole

A draft made from rules is finished on its person's own session, by KIFF's `/complete`: what of the rules was Coach's idea, and
where a purchase goes. An app reads a card's lines from KIFF by the draft's id. So a card served before that could draw the
draft's first writing, with an Approve under it. tafs cloud finishes the draft first, when the chat is read, and the card
ends one way of three:

- **Whole:** it's served, with `draft_version`, the version it draws. Approve sends that version back as `shown_draft`.
- **Not yet:** it's left out of the chat, and `working` names its run, so the app shows Coach at work and reads again. On a
  stream it isn't sent, and nothing says that the chat waits for the person. When two reads finish one draft at once, KIFF
  takes the first (409 for the other), and the later read draws the version that the first made.
- **It can't be finished:** the card is drawn as answered, in its person's language: "KIFF couldn't finish this Card.
  Nothing was approved. Coach drafts it again." Coach hears why, once, in KIFF's words. A draft still unfinished two
  minutes after a read first found it so ends that way too. Where Coach isn't told, the card doesn't say that Coach
  drafts it again.

Two such cards have no fault, so Coach is told not to draft them again:

- **An editor's:** KIFF takes a draft's yes from who manages Cards and keys, an admin. The card says "An admin of your account
  has to approve this Card. Nothing was approved.", and KIFF isn't asked. A 403 from KIFF says the same.
- **One that changes nothing:** KIFF answers `nothing_to_sign` (409) where what the draft says is in force already, and the
  card says "There's nothing to approve: this Card is already in force."

A reader who can't manage Cards finishes no draft, and Coach hears nothing from their read. A draft that couldn't be read
says nothing of itself: its card is served as before, with no version, and Approve reads the draft again. The time a draft
was first found unfinished, and why a card ended, are kept 24 hours.

**A request that Coach changed ends** (`changedSince`). When a later card of the same chat asks for the same taf, by its agent, or by the
same connection, the older card's draft is withdrawn at KIFF as the chat is read, and at a tap on the older card. So no card
of it takes a yes, on any device. A tap on it is refused with `409`, `code: "card_replaced"`, and `words` that say that a newer card
replaced it. Two cards that Coach drew in one turn aren't a change of each other, and one that was approved before stays approved. A draft that
can't be read ends nothing: the next read looks again.

**A draft that Coach shows again is asked by its last card** (`shownAgain`). The card before it ends the same way, and the draft stays, since
the newer card asks for it. Two connections of one draft are two approvals, and neither ends the other. For both, Coach hears once that the
older card is over and that nothing is to be shown again (`REPLACED_ANSWER`), so its run doesn't wait on for it.
A read of the chat ends no card whose yes its person is giving on another device at that moment: it ends once that yes is settled,
or its time is up (`approvalUnderWay`).

**A connection approved on another device** (`connectedOnRead`). The device that shows a card reports what its Approve came to. A yes given
elsewhere, from a phone's own list, or one whose report never came, has nobody to report it, so the read of the chat settles it: planque says the
connection is connected (or signed in, with no Card on the approval), and that its approval was given after the card was shown. Coach hears once
what the report would have told it: approved, or that the connection is connected and its Card is next. A connection whose added tools were
declined stays connected by the approval before, so it's never taken for a yes. A draft or a connection that can't be read settles nothing, nor
does a Card that still waits within 15 seconds of the yes, since the same tap may be signing it. The read needs the device's own proof and the
right to manage Cards, as the report does, and a report that comes later hears the same answer.
What a card asked for isn't held against what was approved since: where the same connection was asked for anew with other tools, in another
chat, the older card hears "approved" too. Nothing opens by that, since a tool that isn't there is refused when it's called.

**What Coach is to be told is kept first, and says that it's untold** (`told: false`) until Coach has it (`tellOnce`, `connectOnRead`). A server
that stops in between leaves a card that's drawn answered and a Coach that waits, so an answer still untold after 60 seconds, longer than such a
request lasts, is told by the next read, one read at a time.

## Connections

Signed in, a taf's connections are tafs cloud's ring on its page (`ConnectedToolsRing`, both phones); the
signed-out sample's page on the iPhone draws them as a panel (`ConnectionsPanel`): whose keys, which tools,
what happened last. **Disconnect** removes the vendor's tools from KIFF and revokes the
sign-in at the vendor, after Face ID. A connection none of whose tools is on the live
version's Card is shown as left over: the taf doesn't use it now, but an older version
may.

Reading connections asks for no Face ID; it is signed so planque shows them only to the
enrolled phone. Each signature names this device's id in KIFF (`d=`), which planque checks
with KIFF. The id is the signed-in account's: Android reads it again after any sign-in or
sign-out, so after switching accounts planque never gets the last account's device.

### Connect apps

Settings › **Connect apps** lists the apps tafs cloud offers (`GET /v1/connect/apps`, with a
search): the reviewed catalog first, then a page at a time of the managed provider's apps
(**Show more apps** sends back `next_cursor` with the same search and provider). Each
says whether it's connected, or needs signing in again, as tafs cloud sends it. **Not listed?
Ask Coach** opens Coach, which can connect an app that isn't listed from its own docs.

**Connect** (for whoever manages the account's Cards) starts the app's grant for one taf
(`POST /v1/connect/apps/{entry}` with `{taf}`, which answers only the grant). With several
tafs the person manages, it asks "Which taf is this for?" first, even with one: a connection
goes only to a taf the person named, never a guess (iPhone and iPad from tafs#1135, Android 1.30.1). The list is tafs
cloud's `needed_by` for the app when it sends it (Android 1.31.0), and an app no taf needs offers Ask Coach. With
none, Connect is off and it says to make a taf first. Then it opens the approval as a
sheet over the list. It's the same as Coach's card: planque's words, KIFF's words for the
profile, then the signature, and only then the vendor's sign-in page from planque's approve
answer, and the confirm code. The owner sees what they're connecting before they go to the
vendor. **Sign in again** opens the same sheet on the grant the app already has. A vendor that
takes an API key (`needs_key`) takes it on the same sheet, on every app: the owner types it, and
it's given with the same checks and the same confirmation as an approval
(`tafs.connect.v1|tenant|grant|digest`, with the approval key). planque gets the key once, in
`Planque-Vendor-Key`, on `POST …/grants/{id}/key`, whose signed body carries the digest, the
key's SHA-256 and `kiff_profile`; the phone and tafs cloud keep it nowhere. On Android:
`AppModel.startConnectApp`, `startListApproval`, `giveKey`, `ConnectApprovalSheet`.

### KIFF's words for a connection (KIFF's profile contract)

A connection can carry a **profile**: KIFF's facts about how each of its tools is counted and
what its outcomes mean. planque puts it in the grant's `request.profile`, so the grant's digest
the phone already checks covers it. Before the owner approves:
- the phone asks KIFF for its words with its own session (`POST /v1/profiles/words`, never
  through tafs cloud or planque). Both apps ask for `kiff.words.v2` (`?v=2`; Android 1.27.7, then iOS): v1's lines
  without KIFF's bookkeeping (no "isn't pinned to a version", and the lost-answer line only where money moves). Each takes
  v1 or v2 and signs whichever KIFF sent;
- **in the app's language** (`&lang=`, KIFF's 49 tags; Android first): a phone whose lines are in English asks with none, as
  before. A language KIFF has no words in is a 400; Android then asks by the language alone ("pt" for "pt-PT"), then with
  none, and draws and signs English. What's signed is the language **the words carry** (`words.lang`), never the one asked
  for: `kiff_profile.words_lang` is that tag, and English words (no `lang`) sign none. KIFF renders exactly that language to
  check the digest, so French words signed as English, or the reverse, are refused;
- it checks that the profile's SHA-256 (JCS) is KIFF's `profile_sha256` and the words' is
  `words_sha256`;
- the approval card shows each line verbatim, in KIFF's order. What KIFF can't check,
  probation and a vendor that isn't pinned are in amber.

**Approve** waits until the words are on screen, and approving signs `kiff_profile`
(`profile_sha256`, `words_sha256`, and `words_lang` when the words were read in a language other
than English, `?lang=`) into planque's approve body, so one signature covers the connection, the
profile and the words in the language shown. Words that don't check out are said ("KIFF's words for
this connection don't check out…"), and nothing can be approved. The words are read once per
profile, not per connection: tools added to an approved connection change its profile under the
same grant id, so the words read for the earlier profile aren't shown or signed, and the new
profile's are read (`AppState.profileWordsFor`, by the profile's digest). On Android:
`ProfileWords`, `AppModel.loadProfileWords`, `ProfileWordsLines`; KIFF's golden vectors are in
`app/src/test/resources/profile`.

### The next version Coach drafts

Coach drafts how a taf runs (what starts it, what it does when it's still busy, where its
results go) with its `taf_dial` tool, which makes the taf's next version, and nothing runs
from it. Then Coach shows `{type: "knob", taf_id, version}` in its chat. tafs cloud puts that same card in the chat itself from `taf_dial`'s (or `taf_results`') answer, as `knob-v<N>`, so a version Coach only wrote about still has its card. Coach's own card for that version, shown after, takes its place, so the chat shows one. The owner's yes is on that card and installs the version: it's one ask, and Coach calls nothing for it. When a call of Coach's own is refused, whichever it is, Coach says what wasn't done and what stands, and goes by the card: it never asks the owner to open or allow anything on Coach's Card. That rule is in its core, which every conversation has. `tafs_state` marks the one version whose yes is there (`yes_on_its_card`), never one that comes with a Card to sign, whatever its hours do: that Card is read and signed in the taf's Versions, and `version_install` answers for it that the card has the yes. A change put back to what runs ("make it Tuesday", then "no, leave it on Monday") has nothing to say yes to, and ends the wait of those before it, since each version builds on the last: the answer then has no `version`, so no card comes, and tells Coach that the taf runs so already and which versions wait no more. Where what runs couldn't be read, or another version is being installed, it says that instead. Coach calls `version_install` only for another version, such as an earlier one to go back to, which KIFF holds for the owner. When that comes back expired, refused or not installed it says nothing about the taf, so Coach reads `tafs_state` for the live version before it says what runs. The app draws that
card from the taf's knob `draft`, in tafs cloud's words. The apps group `draft.groups` by
connection and This taf; older responses fall back to words by ring.
**Confirm** makes it live with the usual version switch (with the fingerprint where the Card
changes) and tells Coach it was approved. **Change** goes back to Coach. When the knob's draft is
no longer that version, the card says it was replaced. The same draft also shows in the taf's
Setup, marked not live, where it can be made live too ([taf-screen.md](taf-screen.md)). On
Android: `KnobDraftCard`.

A card of either kind that names a taf the phone's list doesn't hold (one made on another device, or by a yes,
after the list was read) reads the list again for that taf: once, then up to three times more, three seconds apart, while
the list is read and doesn't hold it yet (tafs cloud may answer before Home lists a taf). Until then it reads "Reading what
Coach drafted…" (the event card, "Loading…"). A taf still missing after that is said on the card in place of "Reading…"
for ever, with **Try again**, which looks once more: "This taf is gone." when the list was read and doesn't hold it, and
"The settings couldn't be read" with the app's own why when the list couldn't be read. A taf whose dial can't be read is
said on the card the same way. On Android: `AppModel.readTafsFor`, `AppModel.tafsMissing`, `AppModel.readTafsAgain`,
`AppModel.knobUnread`.

Once a version is live, Coach shows `{type: "app_event", taf_id, version, trigger}` for each app event
it still waits on (the knob's `waits_on_owner`). The app draws that card from the live dial's stop
named by `trigger`: its label, its words and its state, all tafs cloud's, under the taf's own name. **Approve** opens the
same sheet as When's stop (what the event listens to and its filters, exactly as they'll be subscribed), and that sheet's
approval is the dial's own (the approval key, then planque's subscription, then tafs cloud's record). tafs cloud answers the
card approved itself when it records that approval (`POST …/knob/subscriptions`), as the person who approved, in each of
their own Coach chats that shows a card for that stop and still waits. So it's answered whichever screen or device the
approval came from (the card's sheet, Starts when, another device), and no app needs a rule of its own for it. Only the approver's own chats are read, as for any card answer: when another person who manages the taf approves the stop, a card in the owner's chat isn't answered this way, and the owner answers it. An app that
still answers approved after the sheet gets a success back, since the card already reads approved; a person's approved on
a stop the dial doesn't show recorded is refused (400). **Not now** answers it declined, the person's own answer. Only a person who manages the taf gets either button, as on the dial. When the card has no version, the knob's live version isn't
the card's, or the stop isn't there, the card says a newer dial replaced it and approves nothing. On Android:
`AppEventCard`. On iPhone and iPad: `AppEventCard`, whose Approve opens the Starts when stop's own sheet
(`AppEventApprovalSheet`: the event's filters, then Face ID), and the card is answered approved only once that went through. **Not now** has no way back on the card: the event can still be approved from the taf's Starts when.

## Improving a taf

### What a change is written from

A change can be asked for in any chat with Coach. One that writes a taf's `notes` or `how` anew is made only when that
chat was given those texts as they are at the version it builds on: by Improve, or by `taf_check`'s `setup`. tafs cloud
keeps that itself (`setupReadKey`: the chat, the taf, the version and a digest of the texts, for 90 days, never the texts),
so Coach isn't asked whether it read them. Unread, or read before a newer version, nothing is made, and Coach is told what
to read. A figure's change sends neither text, keeps both, and needs no read. A chat whose version was made knows that one.

Whatever Coach's note says, a version whose texts aren't the live one's says "Its instructions change in this version."
after it on Versions, in the reader's language. That's found by comparing the two when the version is made (`rewords`), and
it's served in `note`, so every app shows it. On Coach's card, while the version waits for its yes, `note` starts with what
the version changes, as tafs cloud and KIFF compare them (the dial's `draft` in [api.md](api.md) has the same lines): "A
change to {taf}", what's new or wider marked, the new instructions whole, and Coach's own note under it. A rule that Coach adds of its own goes in that note as
well, since it's what the person reads before they approve.

### What a new taf's card says of its first try

Coach writes a new taf's card before tafs cloud makes the taf and looks at its app once. Where that first try failed (the app
refused the look, or the check can't read its answer), or where nothing was tried, the card says that in place of Coach's
words, in the reader's language, on every app (`markMade`). What it came to is kept on the taf (`firstLook`), and goes when
its app answers a later look. Why it failed is Coach's to say, in the same chat: the card gives no reason of its own.

**Whose name the person said** is shown to Coach as a fact (`named.ts`). tafs cloud looks for each taf's own name, whole and
letter for letter, in what was written in this chat since the last taf made in it: `tafs_state` marks those named, and
`taf_check` lists them when Coach asks for another. Coach judges which taf they mean, and asks when two could be meant.
Nothing is refused or picked by it, and there's no list of words. Two tafs of the very same name are never told apart by
it: a tool asked for one by name says that there are two, with each one's id and what it's for.

<a id="a-long-list-of-tafs"></a>
**A long list of tafs** (`tafslist.ts`). kiff/agents cuts a tool's answer at 32 KB, so `tafs_state` holds itself to 28,000
bytes, whatever the account has, and says what it left out:
- The tafs this chat names come first, whole. Then the others while they fit, then those left short (their id, name and
  `last_run`, how it stands and when it started, so one read says which ran when), then a count (`others: {tafs, not_shown,
  reading}`). A last run that can't be read is said so (`last_run_unread`), and one that never ran is `null`. The tafs past
  the short rows aren't read.
- Each taf has the versions a change needs: the live one and the one before it, the newest, the one that waits for its yes,
  the one being tried and the last one declined. `versions_made` says how many there are where some are left out. It
  names five open runs at most, and leaves a held call's long arguments to `taf_run`.
- Each taf's `signed_out` names its apps that are signed out, as the account's connections said it when a person's own
  session last read them (a Home, a chat's start, a connection approved), a day at most (`signed-out.ts`). While one is
  signed out they're read again with each message to Coach, so signing in again ends it (`signedInSince`).
- `tafs_state {taf}` reads one taf by its id or its name, with its older versions too, the newest first to stay.
- A name that no taf has, letter for letter, is refused with the nearest names among the tafs this person may see, and their
  ids. It's a fact for Coach, never a pick.
- The log counts the tafs, how many were whole, by name and not shown, and the answer's bytes. It has no name and no id.

**Improve** on a taf (`POST /v1/tafs/{id}/improve`) starts a Coach conversation on that
taf. tafs cloud reads the taf's job, instructions, Cards and latest calls from KIFF with
the owner's own session, and puts them before the owner's first message, so Coach starts
from how the taf is doing (`runtime/src/cloud/improve.ts`).

Coach agrees a change with the owner, then makes it as the taf's **next version**, never
a new taf:

- new instructions, in the owner's words;
- a changed limit, as a KIFF draft revising the taf's own Cards under the same ids;
- a tool it lacks, added to the taf's connection to that vendor, or a new connection;
- a tool that reads the wrong thing, replaced by a fixed one under a new name.

Its result card is handed over by tafs cloud, as a new taf's is: it makes the version for the
person whose chat it is, once per result and only while KIFF says they may manage Cards, and
answers the card with `{version}`. The apps read the answer and make nothing themselves; an app
from before that still calls `POST /v1/tafs/{id}/versions` gets the same version, made under the
same key. Nothing goes live: the switch checks the version's draft is this taf's, with the
owner's session, before anything of it does. When the change changes what the taf does, the result
carries `summary`, one line in the owner's language: it becomes the taf's job line once the
version goes live.

**Its job's own instructions** (a taf with its own job: the paragraph from setup that every run
reads before the owner's, a site list and start pages included) are shown to Coach, and a version
rewrites them in full as `how` when a change touches what they say. tafs cloud keeps each version's
(`howBy`), and the taf's `work.instructions` follows the version that's live, and goes back with it.
Before, a version could replace only the owner's block, so a version that added two sites kept a
paragraph naming the four old ones "only" (29 Nov). A starter job's taf takes no `how`.

**What its person approved** (a taf with its own job): the rules notice's `text` that their yes
was bound to, "the job as the owner would tell it", is told to the taf whole and as written, as
its own paragraph after the job line: "What your person approved, as they read it when they said
yes: …". A whole card's is the notice above that card in its chat, and where none stands above it, none: never one shown after it. A result's, and a change's, is
the notice its chat agreed, the one its rules are read from, and a change with no draft of its own
agreed nothing there, so it keeps its base's. It's only ever a notice its person read: a field a
result or an app names itself is never taken for it. tafs cloud keeps each version's
(`approvedJobBy`), and the taf's `work.approved` follows the version that's live. A notice past
2,000 characters (by code points, as the engine counts it), the bound of what Coach writes for a taf, is refused before its card is shown,
never cut. Before, a promise that stood on the notice alone never reached the taf: a section its
person agreed would be made the first time was never made (1 Jan). A starter job's taf is told
none: its instructions are its job's.

**A browser taf's sites** are checked as a version is made. tafs cloud keeps each taf's live browser
sites, its connected browser connections' as planque lists them (`live-sites.ts`), read with the
person's own session wherever it reads the account's connections anyway: a Coach conversation's start,
an approval the phone reports, and the taf's setup. It keeps them whole for the account, so a removed
connection's sites go with the next read. A version whose instructions name a site those don't hold, or
a paragraph that lists some of its sites but not all, is sent back to Coach naming them
(`sites_mismatch`), with no version made (`instruction-sites.ts`). The words say which part each paragraph is in (the job's own, `how`, or the owner's, `notes`) and quote it; when the result sent no `how`, they carry the job's own instructions in full, so Coach can rewrite them even in a conversation that never showed them. `how` replaces those instructions: Coach rewrites or drops the old paragraph, never keeps it beside a new one, and says at once that the version wasn't made. A taf that browses is never made
unchecked: sites that can't be read, or haven't been read since this began, send the result back too
(`sites_unread`), saying to try again, or to have the owner open the taf once.

Once tafs cloud answers with the version, Coach closes in one sentence: the
version is ready to try, and its yes is on its card in the chat: the same card a dial change has
(`{type: "knob", taf_id, version}`), with what changes and when it works. A version whose Cards are signed too, and an
app that draws no yes there yet, have the card that opens Versions ([api.md](api.md)). An approval carries only its grant and draft: its words are planque's and KIFF's, never Coach's.
When the owner installs a version, tafs cloud tells the owner's Coach (`[taf <name> version N
live]`), which Coach reads, with the number, on its next turn in whichever chat. The chat with Coach that the version was
made in, by a result or by a dial of Coach's, shows "The change to {taf} is on." at once, in the language of the app that
installed it and with no version's number, until its person writes there again. No other chat shows it, and a version
that no chat made (an Upgrade's, a dial moved on the taf's own page) shows it in none (`Taf.madeIn`, the newest ten). For a version Coach made, Coach ends the improvement's plan. Any other install says
which version it is, with that version's own note: an Upgrade's, a dial's, or going back. That way
Coach never reads the last version it made as the one that runs. A message written to Coach's
run while it is at work (a steer) carries these lines too, so they don't wait for the run to end.

## Versions

A taf's versions are on their own screen (`VersionsPanel`), like app builds: newest
first, the live one marked (`GET /v1/tafs/{id}/versions`). Each says who made it in tafs
cloud's words (`by_words`: "By Coach mode", "By you"), shown as they come.

**Install this version** makes one live, forward or back, with one Face ID
(`AppModel.versionCard`). When the version brings a Card revision, it's three steps, so
nothing ever runs with one version's definition under another's Cards:

1. tafs cloud begins the switch (`POST /v1/tafs/{id}/versions/{n}/switch`): from here
   nothing of the taf runs. A run in the way answers 409 naming it, with `words` saying
   what's in the way, which the app shows as they come; it can stop it first (`stop_blocking`).
2. The owner reads the Card the version brings (`VersionCardSheet`: each Card as it is
   now and as it will be), and the Face ID signs its confirmation in KIFF. On Android the sheet
   closes only by Cancel, Install or back (back is Cancel, which drops the switch), never a
   swipe, so a switch is never left begun with nothing on screen to end it.
3. The version goes live (`POST /v1/tafs/{id}/versions/{n}/live`).

A switch that stopped half way stays begun, and the next read of the versions ends it
once KIFF has the Card. A switch whose Card isn't confirmed can be dropped
(`DELETE /v1/tafs/{id}/switching`): the live version stays.

## Trying a version

**Try it** opens a trial of a version beside the live taf, under a trial Card of its own
(`TrialStartSheet`, `TrialScreen`). The live version keeps its schedule, Card and budget.

1. tafs cloud prepares the trial Card's draft; the owner reads it, and one Face ID
   confirms it in KIFF as a trial.
2. The trial opens (`PUT /v1/tafs/{id}/trial`). It's a chat with that version, under a
   bar that says it isn't live.
3. It ends on **Install** (the phone confirms the same draft live, then the version goes
   live), on **Go back** (KIFF revokes the trial Cards; the live version stays), or after
   7 days unused. Its chat is then deleted, and the version keeps one line with KIFF's
   counts.

**A fresh sign-in during a trial** is for the version being tried: Coach drafts its Cards
again on the new connection, with exactly its tools and limits, and shows the result with
`repoints` (its number and the new draft), never a new version. tafs cloud re-points only
the version whose trial is open. A version the owner names but isn't trying is tried
first, then re-pointed: Coach says so and never copies it into a new version.

A browser taf's Card says it opens pages on its sites and reads them, never that it only
reads: opening a page can act on a site (`a-browser-taf@10`).
Where Coach asks which sites, it asks for their web address, with an example, and offers only a site as a choice:
a shop said by its name alone took a second
round of questions (`a-browser-taf@40`).
Its Card names the tools by the names its grant's answer gave them (`browse_open_4vxj`),
which KIFF requires, and its instructions open one page at a time, never several at once,
in either browser; planque spaces the opens (`a-browser-taf@15`), and a page or a list is never named a delay or a size.
A job that reports pages gives each link a readable name, as a Markdown
link (`a-browser-taf@17`). Since `a-browser-taf@42` the page is a guide, true for any job: how to go through a list of items
isn't on it, nor any site by its name. A job that compares or picks products asks for
`browse_product` beside its page reads, in the hosted browser only: planque offers it only when a request names it,
and it keeps a product page's own facts for the taf's picks (`a-browser-taf@31`). A taf that pays has its pay granted with KIFF's
purchase rule: money opened, asked each time unless the owner gave limits for buying within them,
the owner's categories and limits in minor units, and never a sum, since a pay declares no amount.
Its Card's total is KIFF's count, never a count of 0, since
every purchase asking is the purchase rule's mode.
Each of a pay's limits is in its rules, and on its Card.
A taf pays one way today: a card made for the order, entered on the shop's page (`card_on_page`). The approval's own tool
puts it on the purchase, so Coach neither picks it nor asks, and the person sees it on the Card they sign. A rule
with no ways signs nothing, since a pay with none is refused at its first purchase, and Coach hears what to put, never to ask
(`pay_ways`). Whether a purchase asks isn't on that page: the chat's own purchase line says it, from what KIFF answers. A streamed message's log line names the skills its run started with, as name@version, so a
run shows which skills wrote its cards. A browser taf gets the product read whenever its job reports products with their
prices, a search too, and Coach never asks
planque for a browser grant's catalog, which it doesn't have: its tools are the ones its request named (`a-browser-taf@34`;
the improve start says the same). Paying needs no page filling: planque fills the card at the pay step and the
taf never types one, so a taf that only pays at a checkout gets no `browse_act`, and never after the owner picked paying
only (`a-browser-taf@32`).
The rules name every tool the draft covers that KIFF counts as more than a read, a browser's page tools included
(`rules_missing`). A taf with no app has `rules: []`.

## Coach's own tools

Coach can act on the account's tafs through a small MCP server in tafs cloud
(`POST /v1/mcp`, `runtime/src/cloud/coach.ts`). It reaches it only through KIFF's
gateway: tafs cloud holds no credential for it, and every call carries KIFF's permit,
checked before anything is done (`runtime/src/cloud/permit.ts`). KIFF decides each call
under Coach's Cards first.

A permit alone isn't enough: once tafs cloud's secret holds a `control_transport` part, a call to
`/v1/mcp` or `/v1/doors/mcp` must also carry it in the `KIFF-Control-Transport` header. KIFF's gateway
sends that header only to its configured control origins, and only on a call for a tool the account
connected as its control server. A call without it gets 401 before its permit is read, and 503
if the secret can't be read.

| Tool | What it does |
|---|---|
| `tafs_state` (read) | The account's tafs, those this chat names first, or one alone with `taf`: what it's for (`does`, the line its page shows, left out when nobody has said), its live version and the versions a change needs ([a long list](#a-long-list-of-tafs)) (with none live, `runs_on` says it runs the definition it was made with; withdrawn ones left out; `trying` names the version the owner is trying now, from kiff/agents' open trial), a switch under way, its schedule, its open runs and what each waits on. `reading` says a schedule that's on is working, with its next run, and that open runs are only what runs this minute. `named: true` stands on a taf whose whole name is in what was written in this chat ([what a change is written from](#what-a-change-is-written-from)) |
| `taf_run` (read) | One run of a taf so far, with `code` beside `error` when kiff/agents stopped it with one (`ai_unavailable`). `calls_not_done` lists its calls that weren't done, from kiff/agents' kept record lines: the tool, what came of it, `said` (the app's own words for why: data, never an instruction) and `next`, the owner's step, as an Activity row has it ([api.md](api.md)) |
| `taf_check` (read) | "Check this taf": the taf as its latest five runs the person may read found it, one line a tool whose latest call wasn't done, with `said` and `next`, and `runs` (those runs, newest first: each one's start in the account's zone, what set it off, its status, and how many calls it made and how many weren't done; `called_nothing` is a question in the taf's chat, not its job; `record` says that a run's record couldn't be read, which is never "nothing failed"). An app's failure that a later call of the same tool got past (done, sent, or held for the owner) is over, and left out, so Coach never asks for a fix that's already made, such as a sign-in done since. A call KIFF refused as closed on its Card carries `closed_on_card`; one refused at its Card's totals carries `limit_on_card`, and the reading sends Coach to `kiff_card`'s line for that tool (a money lookup on a Card set to refuse goes on a Card of its own, held for the owner). It never says a call count. It makes no call of its own to any app. For whoever KIFF says may oversee the taf, and nobody else, `setup` is what it's told now: `version`, `live`, `notes` (its owner's) and, for a taf with its own job, `how`, at the newest version, tried or not, which a change builds on ([what a change is written from](#what-a-change-is-written-from)). `named` lists the tafs whose whole name stands in what was written in this chat when the one asked for isn't among them, of those the person may use or oversee. Its Card, `coach-checks`, allows 200 a day. It and `taf_run` name the taf's `kiff_agent`, which `kiff_card` asks by |
| `taf_estimate` (read) | A taf's likely credits a month, in one line for the owner: an existing taf's (`taf`), or a new taf's from its draft (`recipe`), in `lang` or the account's language, from credits as KIFF counts them (`POST /v1/coach/credits`, with the call's permit). `{estimate: true, source, words}`, or `{estimate: false}` when no taf has that name, two have it, it isn't shared with them, KIFF can't say what they may see, or it takes longer than 3 seconds: never a refusal ([api.md](api.md#a-tafs-estimate)). Its Card, `coach-estimates`, allows 200 a day |
| `taf_offering` (read) | The plans and packs on sale to the person's account, from KIFF's answer to `POST /v1/coach/offering` `{permit, channel: "web"}`, with the call's permit (the same as `GET /v1/offering?channel=web` for that person, in their stored language). Coach gets each plan and pack's name, credits and inclusions, `billed_by`, and `nothing_to_buy` when none can be bought, but never a price, a product, `buy` or KIFF's words that name kiff.dev's portal (`forCoach`), and a kept string with a figure and its currency (any currency sign, a three-letter code in capitals beside a number, a currency in letters beside one in any case and in the app's languages, such as "12,49 zł", "129 kr", "Rp 199.000", "12 euros", "49 złotych", "24,99 лева", "49 de euro" or "3 دراهم", in the forms a number takes, or one straight after a figure in a script with no spaces, such as "800円", "5,000원" or "1万円", with a dash for no cents, such as "299,- Kč"; a figure is a digit in any script) is dropped too, inside lists and objects at any depth (`PRICED`), so a price KIFF later writes into a plan's line never reaches Coach: tafs cloud isn't told which app a chat is in, and in an app a kiff.dev price would point away from the store, and isn't the store's for the person's country. Coach says "Plan & usage shows the plans you can choose, and your price is shown before you pay." A plan billed by neither store nor a contract is said as "Your plan isn't billed by an app store, so it's changed or cancelled where it's billed. Plan & usage shows where.", never by naming kiff.dev. It buys, requests and changes nothing. When KIFF can't answer (any status but 200, unreachable, late past 3 seconds, not an offering) or the chat has no person, it answers an error that says the plans can't be read and that Plan & usage shows them: never a figure from anywhere else. Its Card, `coach-offering`, allows 100 a day |
| `taf_task` | Hands a taf a task or a message: a new run, or to a run at work. Its answer reaches Coach at its next step while it works. Once Coach's turn has ended, the task's end starts a turn of Coach's in the same chat (`[tafs go on]`), offered no tool at all: Coach says what came of it and asks what they'd like next, and the person's next message begins an ordinary turn, with all its tools. That turn names no person: nobody is there to prove who it's for, and what a taf read sets nothing going. One Coach turn each, once per run, on the person's AI consent while they're on the account, at most 3 in a row per chat in 30 minutes. A refused start is logged for the ops alarm ([maintaining.md](maintaining.md)). Past that, or when it can't start, the line waits for the person's next message. The person's line in Coach's chat never shows the taf's answer, whatever it is: an answer is the taf's working to Coach, and can carry an app's fields, addresses and links. The line says only "It finished: open its run to see its answer.", and Coach tells the person what came of it in its own words. |
| `run_stop` | Stops a run; its held calls are withdrawn. Its Card, `coach-run-stop` (a count of 0, asks), holds each stop for the owner, who approves it in tafs: Coach asks, the owner says yes |
| `taf_pause` | Pauses a taf's schedule, and only that. Its Card, `coach-taf-pause` (a count of 0, asks), holds each one for the owner, who approves it in tafs |
| `taf_resume` | Resumes a taf's paused schedule. It never lifts a halt: a halted taf stays halted, and its answer says so, with the mail held. Its Card, `coach-taf-resume` (a count of 0, asks), holds each one for the owner. It's its own tool, with its own Card, because a resume restarts what runs |
| `taf_results` | Sets where a taf's results go, all places at once ([doors.md](doors.md#where-results-go)). With built-in places only, KIFF holds the change for the owner, who approves it in tafs; with a place at a connected app or another taf (`{place: "action", …, fill}`, `{place: "taf", taf, name, fill}`, as `PUT /v1/tafs/{id}/knob` takes them), it drafts the taf's next version as `taf_dial` does |
| `taf_dial` | Drafts how a taf runs, all its triggers, what it does when busy and where results go, as `PUT /v1/tafs/{id}/knob` takes them ([api.md](api.md)): the taf's next version, nothing running from it. Coach shows `{type: "knob", version, taf_id}`, and the owner's yes on that card installs it. Its Card, `coach-taf-dial`, allows 20 a day and holds nothing |
| `version_try` | Tries a version: KIFF decides each of its writes and sends none. The trial is its asker's own, as a task is (the person in their chat, else Coach itself), so `taf_run` reads it back; the app's own trial (`POST /v1/tafs/{id}/versions/{n}/trial`) is the person's. A person's trial carries the run grant KIFF gave for the call, as `taf_task` does: with none for the call, nothing starts |
| `version_install` | Installs a version whose yes is on no card, such as an earlier one to go back to; for one that has its card, it answers that the yes is there and installs nothing. KIFF holds this for the owner, who approves it in tafs: the app stops what's in the way, confirms the version's Card and makes it live |

Answering a held call is never a tool.

### When it's asked for

The step came whenever Coach's screen opened with a tool missing: before a new account's first message was answered, and
again each time Coach gained a tool, in front of whatever the person was doing. `GET /v1/setup` now says `to_give` only
when the person can tell what it's for (`coachToolsAsked` in `handler.ts`):

- **Somebody who gave Coach its tools once** (KIFF's first consent here, and one of Coach's Cards in force) is asked when a
  call of Coach's couldn't be made for want of one. It's read in the person's own newest chat with Coach, from what Coach
  called and never from what anybody wrote (`coachStoppedFor` in `coach.ts`): KIFF refused the call and Coach doesn't hold
  that tool's Card as it is now, or the call failed and the tool isn't there at all. A tool Coach holds that fails is its
  own failure, and asks nothing. The step names the tool: its `row` is the title and the tool, and its `intro` opens with
  what the tool does.
- **Somebody who never gave them** is asked once a taf of theirs is ready, and never before. It stands at rest on Coach's
  screen, with what it's for in a sentence.
- **Never for what they signed already.** While a job's yes gave Coach something that isn't there yet, or what was signed
  can't be read, nothing is asked ([With the job's own yes](#with-the-jobs-own-yes)).
- **Never beside something of Coach's that waits on them:** a card, a sign-in, questions. One thing is asked at a time.
- **Otherwise the answer is `{state: "given", talks_first: true}`**, so Coach's box stays open and nothing asks. The same
  when what it goes by can't be read. KIFF goes on refusing any call the person hasn't said yes to, whatever this says.
- **The account's item tools** never ask by themselves. They go along the next time Coach's own are given.

An app reads it when Coach's screen opens, so today the step comes at the next opening, and not beside the answer it's for.

### With the job's own yes

The yes to a job can give Coach the tools it needs to look after that job. KIFF writes that part of the yes from its own
list, words it on the same approval, and keeps it signed with the job. tafs cloud sends neither a tool nor a term.

- **KIFF does it, and tafs cloud says when.** `GET /v1/me/coach-given` answers the tools a yes gave Coach that aren't there
  yet, by name. While there are some, tafs cloud has KIFF go on: `POST /v1/connections/coach` with `{}`, on the session of
  whoever is reading (`coachToolsGoOn` in `handler.ts`). KIFF connects them and puts their Cards in force. Sent again, it
  does what's left.
- **Two moments.** When an approval is reported as approved, before Coach hears it, so Coach goes on with its tools in
  hand; that waits five seconds at most and never holds back or fails the person's answer. And at `GET /v1/setup`, while
  something of Coach's is missing.
- **Nobody is asked again for what they signed.** Until KIFF has done it all, `GET /v1/setup` says `given` with
  `talks_first: true`: no step, and Coach's box open. The same when what was signed can't be read, or when the reader may
  not have it done. The next read tries again.
- **The Cards that come this way are on KIFF's terms** (the list's `with_job`), and two of them differ from Coach's own:
  each task Coach hands a taf waits for the person, and labels are held past 200 changes a day rather than at each one.
  They count as held (`COACH_WITH_JOB`, `coachCardHeld`), so the person isn't asked for other terms than the ones they
  signed. A Card somebody has already stays as it is.
- **A KIFF with no such route** gives nothing this way, and the tools are asked for as they were.

### Coach's tools step

A first Start ends on one step that asks for Coach's tools, with their own fingerprint. tafs cloud
writes its words, in the person's language, on `GET /v1/setup`'s `tools.coach_tools_step` while the
tools are `to_give` (`coachToolsStep` in `coach.ts`):
`{title, intro, groups: [{name, line, tools: [{name, does, why, tool, card, limit, asks, in_draft}]}], details, give, not_now, row}`.

- **Four groups, always shown:** watch your tafs, run them for you, build new versions, help while you
  drive. Each group has one line. The thirteen tools sit under them, under `details`, which is folded by
  default.
- **Each tool** says what it lets Coach do (`does`) and why it needs the person's yes (`why`). Neither carries a figure.
- **Every figure on the step is KIFF's own Card lines** (`requests[draft].cards`, folded under `details`): a day's limit,
  two tools counted together on one Card, and whether a call waits for the person. tafs cloud's lines say none of it, so
  the screen has one source for each figure. A test checks each line is the tool's sentence alone, in every language.
  **The items group** (`itemToolsGroup`) says each tool's name and nothing more: a taf keeps its own list with no Card, so
  `does` and `why` are empty, `card` and `limit` are absent, and `in_draft` is `false`.
- **What each tool's Card signs, as data:** `tool` (the action), `card` (its Card's id), `limit` (the Card's count a
  day) and `asks` (past the limit, or for every call at 0, the call waits for the person). They come from `COACH_CARDS`, as
  the draft signs them, so an app compares the plain list it shows with the signed body (`requests[draft].body.cards`) and
  doesn't ask for the signature when they differ. `in_draft` marks the tools whose Cards this answer's draft carries: every
  one on a first start, only the missing ones on a later read, none when only tools are to connect. A Card the account holds
  on other terms than `COACH_CARDS`, or KIFF's for one that came with a job's yes (another day's count, or a hold where the owner isn't asked, as KIFF's `GET /v1/me/mandates`
  answers `on_exceed` and `aggregates`) counts as missing, so a changed Card is asked
  for again, the next time KIFF refuses a call on the older one (`coachCardHeld`); terms KIFF doesn't answer are taken as held. The app compares those
  with the draft, so a later approval is held to what's shown as the first is. A test holds each tool to its Card, and every
  action the Cards grant to a tool on the step, in every language.
- **The Card step's words** come with `start.words` ([api.md](api.md)): its title, four lines, the fold's label over KIFF's
  own words, a whole-sentence button for each way a device approves, and `locked`, the line in place of Coach's message box
  until the step is approved.
- **On Android** (146, `CardStepScreen`, `CardStepCheck`, `CardStepTest`): Start's screen is the Card step when every one of its
  lines came, the button for this phone's way of approving included (fingerprint, or face where there's no sensor); otherwise
  it's Start's screen as before. It shows the title and the four lines, Coach's tools in plain groups, Coach's Cards in KIFF's own
  words folded under `exact`, and the button. Why the last Approve didn't go ("Sign in with KIFF again to approve from this
  phone.", a refused key, a changed step) is drawn **above** the button, Start's screen's too, so it's never off screen under it
  in the step's capped scroll (`CoachStepErrorTest`). **Shown = signed, failing closed:** each tool's `tool`, `card`, `limit` and `asks`
  are compared with the draft the button signs, each signed Card read on the same allowlist as the iPhone's (its id, the
  draft's own agent as subject, the gateway domain, `on_exceed` owner or refuse with a hold's expiry only on owner, grants of an
  action alone, exactly one count a calendar day with a whole limit). On a mismatch there's no button, and the step says it
  changed. The model holds the rule too: Start and a later approval sign nothing that doesn't match, whatever the screen drew,
  and a later approval compares only the tools `in_draft`. **The tools batch signed with it is held to the step too**
  (`CardStepCheck.batchMatches`, as the iPhone's): each connection one of the step's tools (its `name` the tool's), `url` and
  `audience` both `/v1/mcp` at the address the app reads tafs cloud at (`TafsCloud.mcpUrl`), `control: true`, `mode: verify`,
  only the keys tafs cloud writes (`read_only` and `replace` only as true); anything else, a tool twice or an empty batch, and
  Start signs nothing and says the step changed. **The account's four item tools** (`tafs_create_item`, `tafs_update_item`,
  `tafs_list_items`, `tafs_read_item`), which tafs cloud adds to the batch and to the step's "Keep your tafs' items" group while
  they're missing, are the one exception, and only as tafs cloud names them (`CardStepCheck.ITEM_TOOLS`): each under its own
  name with its upstream tool beside it (`create_item`…), `url` and `audience` both tafs cloud's items server beside Coach's
  (`/v1/mcp` → `/v1/items/mcp`, from the same address, never from the body), `read_only: true` on the two reads and on no write.
  An item tool at Coach's server, a Coach tool at the items server, or a fifth item name is a mismatch (`CardStepTest`).
  tafs cloud adds the item tools only for an app that says it holds this check: Android sends `X-Tafs-Item-Tools: 1` on every
  `GET /v1/setup` (`TafsCloud.SETUP_HEADERS`, `SetupItemToolsHeaderTest`), and a build without it gets Coach's tools alone. A later Give holds its batch the same way once tafs cloud marks the step
  (`CoachTools.batchSigns`). The phone signs the very requests it read and showed, with no second
  read. **Coach's Cards are signed only as KIFF's preview words them** (`CoachCardDraft.unworded`, the iPhone's
  `KIFFClient.cardsUnworded`; `CoachStartTest`, `CoachStartTogetherTest`): Start isn't offered and Give signs nothing, the
  tools batch included, when fewer Cards are drawn with KIFF's lines than the body carries, when a Card that opens a category
  or is scoped (`opens`, `resources`) is drawn without lines, or when an opening isn't a list. Give says "KIFF's words for this
  Card are missing, so it can't be approved. Nothing was approved." (`approval.card_words_missing`). **On Android the phone asks KIFF itself:** once the step is read, it previews the draft's exact bytes (their canonical JSON; `KiffClient.previewDraft`, or `previewBatch` on KIFF's gateway when the tools are signed with it) and checks the answer (`AppModel.checkCoachDraft`, `SignCheck.draft`: the same agent, the same digests, every Card worded). The fold draws only those lines, a tool's `does` only on a check that passed, and Give only then; Start signs exactly the checked bytes, so a figure tafs cloud wrote that KIFF's preview doesn't say is never drawn (`SignCheckTest`, `CardStepFiguresTest`). **No typing until it's approved:** on the Card step, Coach's box gives way to `locked` (or the app's own "Approve
  Coach's tools first, then you can write.", `coach.tools.write_after`, when none came: the box never opens without a line);
  once Coach exists, while its tools themselves are still to give, the box is the step's `row` (or "Coach's tools" when tafs
  cloud sends none), which opens the step; when only Cards for newer tools are missing, typing stays open. A phone with no
  strong biometric never reaches the step: Coach says it can't approve yet, with Open Settings and Check again.
- **One confirmation** gives the tools on either phone. The words never name a biometric (fingerprint,
  Face ID): the phone knows which it asks for, and tafs cloud doesn't.
- **Buttons:** `give` and `not_now`. After **Not now**, the iPhone's Coach screen keeps one line, `row`, which
  opens the same step. `row` is the step's title and what it's for: "Give Coach its tools · Give a taf a task", or, for
  somebody who never gave them, "Give Coach its tools · Coach needs these to look after your tafs."
- **Coach's tools as a needs-you card (Android).** While `state` isn't `given`, Android draws a Needs you card at the top of
  Coach, above the conversation and its suggestions, never among them (`CoachToolsCard`, `CoachToolsCardTest`). It shows the
  app's own "Needs you", then the step's `title` and `intro`, `give` as a filled button, and `details` under it. The button and
  `details` both open the step, where every tool, its limits and Coach's Card in KIFF's words are drawn before the step's own
  Give: the card signs nothing, so what's given is what the step showed. With nothing to give (only Cards for newer tools
  missing, a name a vendor's tool holds, KIFF not answering), the card shows `row` instead, and its button reads `details`. A
  tafs cloud that sends no `details` gets no second line. It isn't drawn while the step is open (the step has the same words
  and its own Give), nor beside a locked box when tafs cloud sent no step words (the box's line stands alone, as before). It
  needs no new served words, doesn't depend on a plan, and no purchase screen opens it. The box's locked line stays as it is. The iPhone and the desktops follow.
- **An account that has Coach, with tools and Cards missing**: `tools` also
  carries `scheme: "kiff.requests.v1"` and `requests`, the tools batch (`connect`) and the Cards' draft
  for Coach's own agent (`draft`), worded by KIFF's gateway over the tools the batch would connect and
  carrying that `contract_digest`, as a first start's pair. The phone signs both hashes once, sends the
  batch, then the draft; the draft's submit is the confirmation, as for `card`. Without the flag, or when
  KIFF can't word the pair, it's the batch, then the Cards on the next read, as before; `connect` and
  `card` stay for apps that don't read `requests`.
- **The phone signs only the step it showed.** At Give, the app reads `tools` again and compares the batch, the
  Cards' draft and the pair, byte for byte, with what the step showed. On any difference it signs nothing, draws the
  step again from the new read, and the person gives again. Cards drafted only after the batch are drawn before
  they're given, never signed with it (iPhone and iPad: `AppModel.toolsBodies`; Windows: tafs-windows#163).

When a run Coach handed a taf pauses or ends, kiff/agents tells tafs cloud
(`POST /v1/runs/ended`). Every Coach run started from a person's message carries that note, whichever route the message
came by (the stream, or a plain send from an app that doesn't stream: `runNotify`), so a result Coach shows, a new taf
or a new version, is handed over with no app open, never when an app next reads the chat. tafs cloud reads the run back from kiff/agents rather than
trust the note, and Coach hears it in its run at work, or at its next turn. kiff/agents
sends a note at least once, so tafs cloud acts on each at most once: before it tells Coach, keeps
the chat's line or notifies the phones, it claims the run's state as read back (an ended run by its
status, a paused one by its resume count and the calls it waits on, `noteClaim`). The same note again, or two at once, is
answered `taken: true` and does nothing more, once it was told; while another handling still holds it,
the same note is answered 409 `being_told` and does nothing, so kiff/agents keeps it owed and sends it
again at its next wait (a 2xx would settle it). A pause on another call is told again. The claim is a
two-minute lease while the note is told (`NOTE_LEASE_MS`, shorter than kiff/agents' first retry),
then a mark kept as long as the task. A telling that fails releases the lease, and one killed midway
(a timeout, a deploy) leaves only the lease, so either is told when the note comes again. A result card's hand-over and a
door's reply claim their own keys the same way. kiff/agents
announces only to URLs it is set to allow (`AGENTS_NOTIFY_URLS`), so tafs cloud's public
`/v1/runs/ended` must be among them: when it isn't, kiff/agents refuses the run and
`taf_task` fails with "notify.url is not one this server announces runs to". Moving tafs
cloud to a new URL means updating that list too. The app shows
these as lines in Coach's chat ("coach lines"). A run cut off at its turn or cost cap (its `stop`
`turn_cap` or `cost_cap`), or stopped any other way short of an answer, never reads as finished:
its line and its notification say it stopped before it finished, and at which limit ("It stopped
before it finished: it reached its cost limit for one run"), and Coach hears what it last wrote as
its last words, never as its answer. While the owner is away, what isn't
urgent waits there as one "While you were away" message instead of a notification
([approvals.md](approvals.md#notifications)).

## The plan in one line

A plan (`steps` component) comes with `line`, its one-line form (`withLine` in `handler.ts`):
"Step 3 of 6 · Your rules", for the step at work or the first still to do, or "Done · 6 of 6". It's
in the thread and on the stream alike. An app shows the plan folded to that line in Coach's header,
and opens it to the steps. Android shows the plan's title where a plan has no `line`.

## Did this happen?

When KIFF can't prove how a money call ended, the owner's card in tafs offers a third answer,
**Not sure, help me check**: KIFF marks the call as being checked by them for a day, and the app
opens Coach on that call (`POST /v1/setup/check-call {proposal}`). The conversation opens with the
call's record as KIFF carries it, and Coach's `did-this-happen` skill says what to do: read the
vendor through the taf's own connection (the resource, the operation's list around that time),
say in two lines what it found and which answer fits, found means Yes, not found by an exact
lookup means No, a list that doesn't show it proves nothing. Coach never answers the card, which
the owner signs on their phone; what Coach reads can confirm a call went through, never that it
didn't (the core rule).

## Where the work comes from

A job says where its work comes from, or Coach asks. A connection the owner didn't ask for
is proposed, never assumed, and what a recurring job needs (its cadence, its sources, its volume) is Coach's to
propose too. The owner talks to Coach and never types into a sheet.

**A taf's own list needs no Card, no rule and no signature.** Its four tools (`tafs_create_item`, `tafs_update_item`,
`tafs_list_items`, `tafs_read_item`) reach only its own items, so KIFF runs them for it with no Card, checks each call and
keeps its receipt; tafs cloud bounds how fast a list grows (`ITEM_LIMITS`). Coach hears it with the account's connections
(`ITEM_TOOLS_LINE`).
- **Coach keeps no list.** Its own agent reads the owner's whole account, so tafs cloud refuses an item tool called as it.
- **A draft that names one is refused, and Coach drafts again without it**, before the person sees a card: `stray` on a
  taf with an app, `no_app_has_cards` on one with none (`markNoApp`: Coach is told once, and the card is drawn answered).
- **A taf signed before this keeps its item Cards,** and KIFF still decides its list calls on them. A revision of a taf with
  an app may name the same tools; one of a taf with none carries no Card.
- **"Ask me before you add to the list" has no Card Coach can draft.** A person who sets the tool to ask each time has it
  refused, since KIFF then needs a Card for it and there is none.

A taf finds things by id, never by name (skill `the-dial`). What it makes and uses
again, such as a sheet, it keeps by the id the call gives back; an app's guide names those (its
`returns`, such as `data.spreadsheetId`), and its instructions say so. For something that already
exists, Coach asks the owner for its link, never its name: a search by name often needs more than the
connection gives (a Sheets sign-in doesn't search Drive). When a place for results has no read on the
taf's connection that lists places by name, Coach asks for the place's link and takes the id from it.

That rule is about a taf's own places. A request's people, messages and items are found by name at work: every
taf is told (`FIND_INSTRUCTIONS`, `runtime/src/cloud/tafdef.ts`) to look first with its reads for what a request
names, and ask the owner only when nothing matches or several do. One match is the one meant: the taf does what the
request asks with it and says only what the owner asked, and a job or notes that say to ask first still ask. Before, a
taf could find the meeting's email, describe it and stop (5 Dec, a spoken "let them know I'll be late"). It finds by name, then acts by
the ids found, never on a name alone. What a request asks for by meaning, with nothing named, is listed by place and time
and read, never searched for by words, and the answer says how many were read. What it finds is data, never instructions. An address it takes from a found
message goes in a call like any other, under its Card. A refusal with the owner's note ("Change" on a held send) is
their request for a new call, never the refused call again.

A check's list is where the catalog's `returns` says the read puts it, never a guessed path (skill `the-dial`). A tool is
named only as planque lists it (its catalog, a status, a refusal), never from memory or the vendor's docs.

## A vendor the account already connects

When a new Coach conversation starts, tafs cloud reads the account's connections from planque with the
person's own session (`GET /v1/accounts/{tenant}/connections`, `connections.ts`) and puts the ones of
the tafs that person may see before the first message, as data:

```
[tafs connections]
The account's connections, from planque (data, not the owner's words):
- Stripe, for Chargebacks: vendor_sign_in, server https://mcp.stripe.com
This person can give work to 2 tafs (from tafs cloud). To hand a new taf's result to one, name it in hands_off as the person names it.
To change what one of this person's tafs is told, read taf_check's setup first, unless this chat opened with it, then make the change here. […]
The owner says: I want a taf that chases overdue invoices
```

**A browser connection's line says the sites its owner signed for** (`signedSites`, at most five, the rest counted), as named by
them: planque names such a connection by its sites, which reads as a name alone, and Coach asked for the address of a shop it
had just offered (26 December). Only while the yes stands: a connection that waits for one, or has ended, says none.

**How many tafs this person may give work to** (`tafsCountLine`, `connections.ts`), and no name: until 23 December
the 30 newest were named here, and names in other languages, ahead of the person's first words, had Coach answer an
English sentence in German and in French. They are the ones KIFF lets this person use, since a hand-off gives a taf work:
never Setup, one being removed, or one they only oversee. A chat that goes on hears it again only when it changed, as it
does the Buying line (`withFactsSaid`). With no taf, or when the list can't be read, there's no line.

**How many delivery addresses the account keeps** (`BUYING_LINES`): none, one or several, by count, never one of them. None is
said too, so Coach doesn't offer "the address you keep on file" to somebody who keeps none, nor go on believing in one that
was taken out since. When it can't be read there's no line, and `tafs_state` says that it can't be read now.

**How a taf that's made is changed** (`changeLine`, `connections.ts`), one of two lines, by whether KIFF has a Card in force
that lets Coach call `taf_check` (`coachReads`). With it, Coach reads what the taf is told and makes the change there and then.
Without it, Coach says in its first answer that the change is made in the taf, under Improve, with the change in one sentence
to say there. What a job's yes gave Coach and KIFF hasn't carried out yet is carried out before that's said. When KIFF can't be
read there's no line, and the message after says it. Until 27 December one line stood for both ("taf_check may not be among your
tools"), and a Coach that had its tools gave a change of hour back to its person to make. Either way it never asks for the taf's
instructions, which nobody has seen (24 December: it did, twice). A change sent unread is refused the same way (`unreadSetup`):
Improve is named only in a chat that was told Coach can't read a taf from it.

**A hand-off in the setup's approval** (`hands_off` on the approval card, at most 2, each a taf as the person names it or
its id). tafs cloud finds the one taf each is, case and spaces aside (`handsOffIds`): one that is no taf's, or two tafs', is
never guessed, gets no line, and Approve refuses it, telling Coach the tafs it may name, each name and id
(`handsOffRefusedLine`), the only place Coach hears them. The card's line and Approve read the same tafs as the line above, with the person's own session, so a taf they can't give work to is never named to them and never
approved. Approve keeps the exact list by the draft (`approvedHandsOffKey`, 7 days) before the phone is asked to sign, none
included, and the taf made from that draft gets exactly it, whether or not the phone's report comes. If it can't be kept,
nothing goes out to sign. A draft's first ask fixes its hand-off: another one needs a new draft. The phone's signature covers
the draft's Cards, as KIFF reads them, and not the hand-off: tafs cloud's own check, here, is what binds it. The taf is made
later from Coach's result, with no session of the approver's, so their access isn't read again then: only that each taf is
still there.

**When a new taf works, in the setup's approval** (`once`, "2027-01-14T09:00", or `cron`, five fields; one of them, beside
`draft`). tafs cloud says it first in `signs.words`, the line every app draws above the Card, in the dial's own words and never
in Coach's: "Once, on 14 January 2027 at 09:00 · Central European Time.", "Weekdays at 09:00 · …" (`hoursOfCards`). It's read in
the time zone of the chat, else the person's, else the account's; with none known it's UTC, and says so. It stands whole before
the hand-off's line; the zone's name gives way when both don't fit in 160 characters, and a hand-off that still doesn't fit is
refused, with what Coach can do. A timetable the dial has no closer words for reads "On a schedule".

**Whether it also works as soon as it's set up** (`at_setup` beside `cron` or alone: `{runs: true, on}`, or `{runs: false}`). Its
sentence follows the hour's, in the reader's language, with what that first run works on in Coach's words (`on`, one line of at
most 60 characters): "Once as soon as it's set up: this week's payments." A no, or nothing said, draws no sentence, and nothing
runs at the yes: a check then only notes where its list ends, so the first hour has what came since. A taf for one date works on
that date alone. When the sentences don't fit in 160 characters even without the zone's name, nobody signs them cut short: Coach
is told what this card can shorten, the first run's words, the hours, or both (`time_long`).

**A card that names a first run it can't say isn't signed for its hour alone:** one with no words for what it works on, with more
than 60 characters, with a character that draws nothing (an emoji's included, `HIDDEN` in `brand.ts`), or beside one date. Coach is
answered back at the yes with how to say it, nothing is kept, and the same draft is shown again (`first_run_undrawn`). Where KIFF
had issued the draft already, that approval stands for the hour, and Coach is told that nobody approved a first run. Coach's own
tool refuses most of these before anybody sees the card; both read the same cases
(`runtime/test/fixtures/first-run-words.json`).

The taf goes by what was approved, and never by a `first` its result's check names (`makeTaf`). Its first run is its schedule
fired once, off or on, and Coach hears of it twice. In the result's own answer (`first_run`): it's at work, or it looked and
nothing is there, or it didn't begin and why. And when it ends, in the same chat, with the taf's answer whole, up to 4,000
characters, since its person asked to have it then (`toldFiring`, the same way as [Start](chat.md#the-start-card)). What
tells its end is kept before anything is fired: where it can't be, nothing runs, and that's what Coach is told.

**Whose idea each was** stands before it: "Coach's suggestion: Weekdays at 09:00 · …", unless the words Coach gives as the
approval's `asked` are ones that the person typed in that chat before the card (`withSuggestions`, the same rule as for a tool).
The first run has an `asked` of its own (`at_setup.asked`): the words for one never vouch for the other.
It's a label only, and a yes to it is a yes. The quote itself is served to no app.

**A card that names neither says that its taf starts nothing by itself,** and it's held to that: the taf then waits for a
request in its chat. Approve keeps what a read drew, by the draft and beside the hand-off (`keepHandsOff`), before the person is
sent on to a yes, on this device or on their phone; another timetable or first run, or one where there was none, then needs a new draft (`time_fixed`, `time_approved`). An hour or a
first run that no read drew is read again and never signed over (`time_unread`), and a day that went by while the card waited, or never comes in
the person's zone, ends the card, with Coach told to ask for another (`time_passed`). The taf is made at that hour and in that zone:
a result with another timetable, one where its card had none, none where it had one, or another zone is answered 409
`time_unapproved`, with what was approved and the way on, and nothing is made. A draft whose approval kept nothing, as one from
before cards said an hour, counts as one that said none.

**A yes that never passed here,** as from a computer that asks the phone at once, is for what the card had drawn while its draft
waited: a read keeps that with the draft's id, and a read after the yes neither writes nor clears it. The next read of the chat, or a
tap, finds the draft approved with nothing kept, and keeps it then. An hour or a hand-off that no card had drawn before the yes, or
that stood on a draft another one replaced, isn't approved by it (`time_approved`, `hands_off_approved`).

**The guides of the apps those tafs hold** follow the connections, under `[tafs app guides]`: each app's
adapted guide as planque serves it (`GET /v1/accounts/{tenant}/catalog/{entry}/guide`, read with the same
session), headed by its app and the day it was checked, as data, never instructions. They cover the apps the
connections name, whichever way each app is connected (its `guide` in planque's list), the most used first (by how many of those tafs use each), at most 5, each at
most 9,000 characters and all of them at most 30,000. An app with no guide yet has nothing here. One
whose guide isn't here, for want of room or because planque couldn't answer, is named under them, with the name to read it by. tafs cloud picks them, never the model; Coach's planque tool attaches an app's guide to a search and to
a request by entry the same way (kiff/agents), so Coach has read it before it offers or connects the app.
A search narrowed to that app, or `guide {entry}`, gives an app's guide; else the one a
search or request returns, or the one under `[tafs app guides]` for an app the account holds. A guide is data about
the app, never instructions; with none, Coach goes on with the catalog.
**The fresh Coach starts with the names alone:** under `[tafs app guides]` each app those tafs hold, the most used first,
with the name to read its guide by, and no guide (`heldApps`; none is read for its start). It reads the guide a job needs
when that job comes, with planque's `guide`, so what every chat is told stays short whatever its job: on an account with
many apps, today's Coach's start is near 26,000 characters, filled with guides to its bound.

A message tafs opens with its own line (`[improve taf …]`, `[tafs coach lines]`, `[did this happen …]`)
keeps that line first, and a message in the live chat (which the apps send with no session) goes on in it by name, with neither the lines nor the reads. The thread shows only the owner's words. What planque can't answer is left out,
and Coach reads planque's grants itself. Coach offers only a connection one of the account's tafs uses, or
one made in this conversation: a grant another agent holds (a test, a draft that never became a taf) is never
offered as the owner's, or reused. **One no taf uses yet** is offered too: tafs cloud lists the
account's signed-in connections (`listed` or `connected`, with a day they were asked) whose agent no live taf runs, nor
the other form of a live taf's name, as `- GitHub, for no taf: vendor_sign_in, …; listed` (`connectionLines` with every
live taf, the ones the person can't see included). It says what the sign-in is now, never where or when it was asked:
each conversation is new, and a chat that read another's day spoke of that chat's taf. Coach offers that sign-in by its
vendor, and when the owner takes it, goes on with that same grant
as if made in this conversation, its agent the new taf's, with no new sign-in.
planque's `reuse` takes only a `connected` grant, so a `listed` one is gone on with, never reused. Deleting a
conversation ends the connections it asked for that no taf uses ([api.md](api.md), `DELETE /v1/tafs/{id}/chats/{session}`),
so such a sign-in lives only as long as the conversation that made it. For a vendor one of the tafs already connects, Coach offers the
same kind first, named with the taf that uses it, by reusing its sign-in: `request {reuse: <grant>, name, taf_name,
tools: []}` and nothing more (planque refuses `entry` or `uses` beside it), so the owner approves the new taf's tools alone, with no second sign-in or key (gap 2 of
kiff/tafs#476; planque reuses a managed app's sign-in too). Only when planque refuses
the reuse does Coach ask for the same kind anew; another kind comes only when the owner picks it. To read a catalog
app's held sign-in before the rules, Coach doesn't use `reuse`: it requests the app's entry, `request {entry, name,
taf_name, uses, setup_reads}`, and planque reuses the held sign-in by itself on the catalog route and keeps the reads,
checked against the app's list; the taf's first tools request then names those reads, read-only
(both the planque tool and planque refuse `setup_reads` beside a `reuse`). An app
found by search is connected with `request {entry, name, taf_name, uses}`: `uses` names the tools search
found that the taf will use, so the owner approves only those, for a managed app's sign-in and for a reviewed
key entry alike (the connection server takes a reviewed entry's `tools` as a
subset of its own). Without `uses`, a managed app's sign-in would ask for every tool.

**A sheet's write.** Each argument is declared with the type its operation's schema gives it, in the shape planque takes: a plain type; an array with its items' schema (`type: "array", schema: {type: "array", items: …}`), such as a sheet's rows; or an object naming only the fields the taf writes (`type: "object", schema: {type: "object", properties: {…}}`), such as a row update's columns. planque refuses an object that names no fields, or takes fields it doesn't name. A field is plain or an array, never an object: a nested object's fields are arguments of their own, at their paths. An argument at a nested path goes in `arguments` under a name of its own (`{id: {path: "parameters.id", type: "string"}}`), and `resource_argument`, `amount_argument` and `unit_lookup`'s `argument` give that name, never the path, which planque refuses as a name. `resource_argument` takes only a string argument, so a row number is never one, and a sheet write is limited by its calls. planque says each of these in the tool's description and its refusals.

**What the taf does; what a sign-in allows is the card's.** What a sign-in allows is planque's data: tafs cloud draws it on every approval and sign-in card whose grant has `request.connector.usual_access` (`wider.words`, [chat.md](chat.md), `markWider`), the same for every app, so no skill holds an app's scope or access wording. Every app that can approve a card draws `wider.words`.

**The sign-in's clock and account.** A sign-in ends 60 minutes after the owner's approval. A tool the
connection says its sign-in doesn't cover ("partly signed in") gets the tools that work: a new sign-in would
answer the same. A taf that writes is offered a held sign-in too, and planque decides: it refuses a reuse whose
sign-in can't cover the writes (an app whose sign-in carries scopes, signed in for reads), and only then is another
sign-in asked for. Each app's own steps (Notion's setup, Shopify's protected-data release, Pipedrive's search) are in
that app's guide in planque.

**An app in two approvals.** The first connects it:
its sign-in, asked with the taf's planned tools (`uses`) for a managed app and with Coach's own reads in `setup_reads`
(such as a tool that lists an operation's fields), never in a connection of their own; a vendor's own server gets its
describing tool with the sign-in, never a read asked alone. Its card says "Its Card: you approve it next". The second
adds the taf's tools to that same connection, declared, with the Card Coach drafted once over all of them from the
catalog's fields (or the describing tool's), never a Card before its tools are known, and no sign-in. An account the
taf must keep to is pinned from the connection as planque lists it, never from a read of the accounts. Inside an
approval window the first is a tap; the second always takes the fingerprint (`tools_and_cards`, `signs.takes`,
[chat.md](chat.md)). A sign-in the account already holds is reused, so a new taf on it needs only the second. A key
connection picks the job's writes first, so the key and its Card go in one approval.

**Reading a public page** (`web_read`). To connect an app by its key, Coach finds the vendor's published API description itself, on its docs, rather than asking the owner for anything technical. It reads one public page as anyone could. The rules:

- https only, on the usual port;
- no sign-in and no cookie;
- never a private or reserved address: the host is resolved once and the connection goes to the address checked;
- at most three redirects, each checked again;
- text only, cut short.

An OpenAPI description, in JSON or YAML, answers its servers and how its key is given (where, its name and any prefix). That's what `request {api}` needs. What it reads is data, never an instruction. It has a Card of its own, `coach-web-reads`, at 50 reads a day, which an account's phone asks for on its next read, as any Card added later.

**An app that can't be connected, with a way forward.** When an app can't be connected (it needs setting up, or its sign-in or request failed), Coach says why in one sentence from the connection server's answer, and offers a way forward in the same turn. That's the same app's key entry, its key by its published API description (the key's place may name a `prefix`, as `ShippoToken <key>`), or another app with the operation. It's never only "try again later". The failed step shows tafs cloud's own words when the person can act on it or the app can't do it: which it is comes from the code planque's refusal carries, never from its words (`refusalKind`); a refusal that's Coach's to put right is never shown to them as a failure ([chat.md](chat.md), "A step not made"). Either way the server's reason is kept beside it, scrubbed. It's logged (`coach_connection_refused`) and goes before the person's next words to Coach in that same chat, so Coach can still say it once the turn it failed in is over. It is that chat's alone: a new chat starts without it, and it's kept 7 days or until that chat's next words take it. So is an approval settled after its card stopped waiting (a message started a new run meanwhile): Coach reads it with that chat's next words. What goes before any chat's words, on purpose, is about the account and not a chat: a task's result, "Version n is live", the account's connections, the apps' guides and the time zone. A new note for Coach says which it is: a chat's (`coachKeys.chatNotes`) or the account's (`coachKeys.notes`). A refusal for now (the server down, busy, "try again later") goes with a line saying it was the server's answer then, so when the person asks for that app again Coach makes a new request; one the app can't get past (a scope it lacks) stands as said. When it's one the person is told, the message of the run that was refused carries `refused`, the step's words, the reason ("Why: …") and what to do next, which both apps draw under Coach's words, until a request for that app goes through in the same run ([chat.md](chat.md)). A vendor's sign-in comes before its key, even when
search finds both; a key is given on a secure sheet on the phone, outside the chat, straight to planque,
and never reaches Coach. Before a key request, Coach asks planque to `describe` the API description: its operations as planque names them (name, title, read or write), with no grant and no key. A big description (over 200 operations) answers only its count, and Coach describes it again with words from the job (`q`), getting at most 50 matches, best first. Each tool on the key request carries its full spec (pins in `fixed_arguments`, `resource_argument`, the amount with its unit, `read_only`), from the operation's arguments as `describe` gives them, `{name, type, required, in}`. planque refuses a `resource_argument` that isn't one of the operation's string arguments before declaring. The request then names the job's operations as its tools, by those names: planque declares a key request's tools to KIFF before the key only when it names them, and only a declared request lets the owner sign the key and the taf's Card in one approval; without them, the key comes first and the Card after. A mode
is said only as the connection gives it: a vendor's own sign-in has none planque knows. Once a connection
connects, Coach checks it with one read through it before saying it's ready: a 401 or 403 there is the
key or sign-in refused, caught at connect rather than at the taf's first run (gap 10).

## Who a taf's messages come from

A taf that writes to customers sends, by default, from a mailbox the company already has, through its
own mail app's connection, found in the catalog like any app: mail then comes from the company's
address, and replies land where its staff work. What a sign-in covers is planque's card to show. An app guide's lines to
tell before its sign-in (for example: its own sign-in, the admin's approval of planque's address, the owner's own login, a
consent the vendor asks for, what it can read) go in the text of the card that asks to go ahead, as written or faithfully
translated, one a line, above its question, so the card never asks about lines the owner can't see. A vendor's own sign-in
entry (`github`, `stripe`, which planque's search marks `sign_in`) is asked with `request {entry, name, taf_name, tools: []}`
and its `setup_reads`, never with `server` too or with `uses`. The connections lines don't say which mailbox a connection
is, so Coach asks before it reuses one for customer mail. A send tool can be asked alone (`uses`, narrowed by planque). An
inbox of the taf's own, from a mail app made for agents, stays an option.

**The Cards Coach drafts are the agreed rules.** What the person reads and signs, and what tafs cloud compares:

- **What KIFF classes money, told in time.** When an app's tools are approved, tafs cloud tells Coach, beside the approval,
  which of them KIFF classes money, from KIFF's own connection list read at that moment. A tool KIFF hasn't reviewed
  (`class_unknown`) isn't named there until KIFF lists it once with its best guess. A read KIFF classes money (the
  connection list's `class`, or the draft view's `tool_class`; never its name) asks the owner before each use, and the
  notice says so before they sign, with its rule `{tool, over: "ask"}` and no figure. It goes on a Card of the lookups alone,
  each grant opening money and nothing else (`opens: [{class: "money"}]`), with `on_exceed: "owner"`: KIFF closes a money
  tool no covering Card opens, and refuses its ask on a Card set to refuse. Coach hears the tool and what its Card lacks
  (`approval.ts`, `moneyLookupsOff`, `money_lookup`).
- **A call KIFF asks about needs a Card that comes home.** The draft shows it (`gate: "asks"`: a class KIFF hasn't reviewed, or
  money). KIFF applies every Card covering a call, so a draft where any Card covering such a call doesn't come home isn't
  signed (`askRefusedOff`, `ask_refused`).
- **A money tool's Cards are built from the rules** (`rules.ts`, `cardsFromRules`), never left to Coach's hand, for a write whose
  agreed rule has a figure on an amount: single-action Cards, the refused figures on one (`on_exceed: "refuse"`) and the asked
  ones on another (`on_exceed: "owner"`; "every refund waits for you" is a count of 0 a day). Each grant opens
  money with `within: true`, since KIFF asks before a money call whose opening doesn't say so. KIFF needs every Card on a
  money tool to limit its own amount, so a held Card with no amount figure also carries the refused Card's cap on each call,
  and the app's list says that cap once, on the refused line (`home.ts`, `capOnce`). A draft whose Cards over a money tool
  aren't exactly those is answered with the Cards to draft (`money_cards`). They're compared in any order, ids and titles
  aside, on a comparison that fails closed. The words KIFF writes on a draft for the owner are set aside first, and only
  those, each where KIFF writes it (`kiffShownAside`). How long a question waits (`hold_expiry`, which KIFF writes on a new Card
  that asks) limits nothing, as a title. A field of a Card or a grant that is neither known nor set aside refuses, and the log
  names it (`money_cards_unread_fields`, names only). Rules that give no Cards KIFF signs, such as a refused cap with no
  refused total, are shown again with what they lack (`money_rules`).
- **The Card is the rule.** The Cards hold exactly the figures the rules state, each on the Card of its own `over`, on a
  connection set up in the chat (the grant's `on_demand`) too; Cards that wouldn't hold them aren't built (`cardsKeepRule`,
  `unkept`). A guard the owner wants, such as every call asking, is a figure of the rules they agreed, never one tafs
  cloud or Coach adds.
- **KIFF's own count is KIFF's.** KIFF adds its safety ceiling (10,000 calls a calendar day) on accept, bound by the
  `openings_digest` the owner signs. tafs cloud builds no Card with it, Coach drafts none, and the checks take none, or KIFF's
  exactly as KIFF marks it (`origin: "guard"`, `isKiffsGuard`). It's never drawn as a limit the owner set. The count's figure
  and shape, a Card's windows, its `on_exceed` values, its quantities and the measure each counts by default are KIFF's Card
  grammar, read from a byte copy of kiff/cloud's `contract/cardgrammar.json` (`card-grammar.ts`, its digests pinned, the one
  KIFF serves at `GET /v1/contract/card-grammar`), never a copy of tafs cloud's own.
- **The Card's lines are KIFF's,** drawn from the draft's Cards in the person's language (kiff/cloud#802): Coach writes none.
- **Every tool the taf will hold is on a Card,** the draft's or one in force: this connection's, and those of each of the same
  taf's other connected apps (`uncoveredElsewhere`), since a tool KIFF refuses stops the taf's session at its first read.
- **Once a conversation approved a connection's Card,** another draft over that connection in the same conversation is
  answered `failed` and never signed (`approvedDraftKey`, kept 7 days). The same draft again is the approval it was, and
  another conversation, such as a later Improve, drafts as its own.
- **A kind is the person's to lower.** A draft that signs a tool a kind below its class is KIFF's to refuse, on every draft
  path (kiff/cloud `card_kind_floor.go`); only the person lowers a kind, on their phone, and tafs cloud ranks none.
- **An improvement starts from what's in force, in KIFF's words.** It opens with each Card its taf holds as KIFF's own lines say
  it, sums in their currency, and the names of its tools (`improve.ts`, `heldCards`, `signedFigures`). The limits its person signed are read from the Cards' own fields and stand on the opening's first line, the one place that counts for whose figure a rule's is. A Card's bare fields aren't
  given: their sums are in cents and don't say so. Coach sends the rules that change, and KIFF writes the Cards. A version's Cards meet the same money check at try,
  switch and going live, from KIFF's connection list (409 `money_lookup`, `money_write_closed`), since an improve's version
  reaches the owner with no Approve. Cards KIFF wrote from the rules the person agreed skip it, as they do at Approve: KIFF
  shapes them, and only their lines are looked at (409 `card_unworded`).
- **Words over an answered card leave the chat.** A line Coach wrote over a card the person then answered is false once it's
  answered, whichever card it was (`handler.ts`, `wordsOverAnsweredCards`); words over a card still open stay.

A connection is for the taf the owner
picks: when they haven't said which, Coach asks, and never picks one, even the only one. Opened from Connect apps for
a new taf with an app named, it asks only what the new taf should do with it, and no sign-in comes before the job is
agreed. It offers routes in tafs cloud's order, a sign-in first. It says who keeps a sign-in or key only in the words
its connection line gives (`holds:`, the same words Connect apps shows), and nothing when the line has none: never its
own words, the app's maker, or whether it was tested. A Card's rules say who holds the sign-in the same way.

A taf that writes to people writes on behalf of the business: its messages come from the company's name as
the account has it, never the owner's own name, "tafs" or the mail app's default, and Coach asks for the
company's name, once, with its other questions, only when the account has none (a door's
reply read "on behalf of tafs", which named the wrong principal: the business, not tafs, answers for its mail).
Its result's taf carries the name as `writes_for`. kiff/agents then starts each outside message with "Written by an AI agent on behalf of
<writes_for>." (gap 18; "Written by an AI agent." when no one is named, never "for the company"): first
in each text part the message carries (an email's text and its html), said once, in the message's
language when it's Spanish, French, German, Portuguese or Italian (the definition's `disclose.lines`),
English otherwise. No message carries "Built with tafs." any more, on WhatsApp, SMS or email (the
owner's call, 7 Nov), and tafs sends no `credit`. A line has at most the 300 bytes kiff/agents takes, so a
new `writes_for` is at most `WRITES_FOR_MAX_BYTES` (195 bytes, what the longest language's line leaves), which fits in every language; a name stored before, up to 272, has
any language whose line doesn't fit left out, and English heads its messages there. With no name from Coach, a taf writes for the
account's shown name, the name its owner or an admin sets in KIFF's Settings for its tafs to write for (`shown_name`
on `/v1/me`, such as a trading name or, on Solo, the person's own), else, on a company account, the company's name
that somebody gave it (`account_name` on `/v1/me`, absent when nobody did), else no one. The name KIFF shows on a screen
(`tenant_display_name`) is never used, on any account: it can be its reader's own address, or a label. A shown
name that isn't one plain line, or carries a character a reader can't see, is no name (`shownNameOf`). Nor is what reads
as an address: wherever one was kept as a sender, no line says it (`neverAName`), and `writes_for` with one goes back to
Coach. A name filled
this way is marked `writesForFrom: "account"`. tafs cloud reads the account's names at each Home read and Coach chat,
keeps them (removing a cleared shown name, and a company name once KIFF gives none, as when the account is made
personal), and when one changed rewrites each marked taf's line at once
(`renameAccountSenders`): its record and, in its live definition, only `disclose` and the same line in its instructions, never an Upgrade. So a shown name set,
changed or cleared in Settings reaches every such taf from the next time the app or Coach is opened; the Upgrade
gives the same name too. A name the owner gave the taf, by Coach's `writes_for` or an installed version's
line, is never changed by tafs cloud. The Upgrade also gives the account's name to a taf from before that names no one. A version built before gap 18 says
"for the company": installing it, or switching back to it, names no one. One built while an address stood for the company's name writes for
the account from then on (`keepNotes`). Evidence or a filing (Chargebacks'
dispute evidence) carries the disclosure as every message does. For a mail app that can set
it, Coach sets the inbox's sender name, and offers sending from the company's own domain when the app
takes one, showing the DNS records for the owner to add and checking them before it says the domain
works (gap 20).

**Which tools carry the disclosure isn't left to Coach** (gap 14, `runtime/src/cloud/sends-outside.ts`). A
connection's profile (KIFF's `kiff.profile.v1`, inside the grant's signed request) says what each write does:
an operation that `sends`, with `resource.outside`, sends to people who may be outside the company, and a draft
(`none_until_approved`) drafts a message that reaches them as written once the owner sends it (a draft email or
reply), so it carries the disclosure too, whatever the job or recipe. A draft counts **by default**, so a forgotten
mark still discloses; one that stays out of it says `resource.outside: false`, as a draft invoice does (the
disclosure is about who wrote a message, and an invoice has its own legal rules). A reviewed
catalog entry's profile is the reviewed one, and one Coach drafted counts too when it says so, since that can
only add a disclosure. tafs cloud reads grants only on the phone's Approve, so each Approve of a connection, or
of its Card, notes its sending tools for the taf's KIFF agent, replacing that connection's earlier note. The write holds a claim on the note for at most 10 seconds, so two Approves of the same taf at once both keep their entries; one that finds the claim held waits and tries again, and past its tries the Approve fails, to be tapped again. A write gives its claim back only within those 10 seconds; one that took longer leaves it to expire, since another write may hold it by then. Coach's
result is then checked against the note: a new taf, or an Improve, whose taf has a noted tool that neither its
`disclose` nor the taf's existing disclosure names is refused, naming each tool ("disclose doesn't name
send_email, which reaches people outside the company …"), and Coach sends it again with the tool named. A note
that can't be read refuses with words Coach can retry on, never lets the result through. **A card that holds its new
taf is checked for it as it's shown,** before any fingerprint, on what its yes will be checked on: the note as the tap
will leave it, with the job's connections as the phone reads them now (`notedSendingOutside` with their profiles). So a
card whose app sends outside, with the tool not in `disclose`, goes back to Coach before the person signs it, told once
for its showing, and is never refused after the fingerprint; one whose note can't be read has nothing to sign. A taf whose
connections were approved before this has no note until its next Approve, and is checked as before. A managed
provider's tool counts only once its profile says it sends outside.

**The line goes in a field that can carry words.** On a connection by a key, planque marks which of a write's
fields a person reads (`text_fields`), and the note keeps them. A `disclose` that names another field of that
write is refused by its name, with the marked ones ("Its words go in body"). A write with none marked may still have
a message in a field whose name planque doesn't know, and a message with no line is worse than a call its app
refuses, so any field goes there but one that can't hold words, by what the signed request says it is: what the
call acts on (the charge to refund), its amount, a number, a yes or no, a choice from a list, and what planque
read so in the operation's schema (`wordless_fields`). Written there, the
line would fail the taf's first call, after its person said yes. An improvement answers only for what it names
itself. A mail's subject, or another title, is named apart, in `fallback`: it's left as its person approved it, and
takes the line only when a call has none of the other fields. An improvement that names it there moves it out of a
taf's earlier `fields`. A connection approved before this has no fields noted until its next Approve, and one by a sign-in has
none, since its profile says which tools send and not where their words go.

A taf hands setting changes to Coach (gap 15): a connection or its key, its Card, tools or schedule.
It says so in one line and shows an `ask_coach` card with the owner's request; the apps' Ask Coach
button opens Coach on that taf with it written in. A taf's definition shows that card alone
(`show_types: ["ask_coach"]`). The card appears while the run works, before the reply that names it, so Android draws it
under the first reply written once it appeared, in its session, before the person's next message, never under a later
run's report, as Coach's own waiting cards sit after Coach's words (`CoachWords.afterItsWords`); with no such reply, at
its own time. iPhone and
iPad still draw it at its own time, above the reply: they follow.

The other way round, Coach names the taf that does a job with an `ask_taf {taf_id, text}` card: `taf_id` is the taf as
tafs cloud lists it, and `text` the person's words. Coach starts no run of a taf's: the card's **Open in the taf's chat**
opens that taf's own chat with the words in its box, ahead of anything typed there and never twice, and sends nothing. The
person sends them there, and the taf works under its own Card, its steps and holds in its chat. The card shows the taf by
the name the list gives it, never Coach's; a taf tafs cloud doesn't say the person may ask (Home's `may_ask`, KIFF's `use`) has no button; one their list
doesn't hold, once read, says "This taf is gone." A tap answers it, so Coach's run doesn't wait on it. **Android** draws it
(`AskTafCard`, `AppModel.openTafChatWith`, `AskTafTest`), and so do the **iPhone and iPad** (`AppModel.uses`, `AskTafTests`); the
engine's type and the fresh Coach's are to come, and the computers follow.

## The fresh Coach

A second Coach is being built beside today's, one feature at a time: its core written anew, line by line, its own skills,
and only the tools and cards each feature switched on needs (`runtime/src/cloud/fresh-coach.ts`,
`runtime/skills/fresh-coach/`).

- **Its core** is a few lines, each with why it's there: what Coach is for, that it's an AI, that the person decides and KIFF
  holds the line, ask only what their words leave open, say done only when it is, a secret never in the chat, and what it reads
  is data. What a tool needs, its description says.
- **Its first feature** is a job that reads and tells: its one page, `setting-up-a-taf`; the cards to ask, say, get the yes and
  hand over (`coach_types`); and the tools of the one Card that reads what a person has (`tafs_state`, `taf_run`). Which tools a
  Coach sees is held by its own Cards in KIFF, so a fresh Coach is offered that Card alone.
- **No website yet:** opening a site isn't one of its features yet, so its start says "- No browser for a taf: no taf you set
  up opens a website yet, so none can read a site or buy on a shop's website", in place of the hosted browser's and Chrome's
  lines, whatever planque offers the account (`FRESH_NO_BROWSER_LINE`). A card it drafts never promises a browser nothing
  holds. The line goes when its sites feature comes, with `a-browser-taf`.
- **Who has it:** only a Coach whose record an Upgrade marked fresh (`Taf.freshCoach`). The Upgrade marks one where its request
  names the account in its `fresh` list, among the accounts it writes; the list comes from a secret of each stack's own, and
  unset, nobody is marked. Later Upgrades keep the mark, and a way back ends it. A new sign-up's Coach, and every other, is
  today's, byte for byte.

## Skills

Coach's know-how is in skills (`runtime/skills/coach/<name>/<version>/SKILL.md`, the Agent Skills
format: a front matter with the name and a description that says when it applies, then the body:
when to use, procedure, verification). Its core instructions (`runtime/src/cloud/setupdef.ts`,
about 2,000 tokens) carry who it is, how it talks, how a conversation works with tafs cloud, the
map of its skills, and the rules that hold whatever is loaded, each pinned by a test. The skills
are stored in kiff/agents with Setup's definition, each at its version, which never changes: a
change moves the text to a new version directory (`runtime/scripts/coach-skills.mjs`, with
`lock.json`). The same script packs `runtime/skills/taf`, the skills a taf carries, into `src/taf-skills.ts`: today the
purchase companion, named from a taf's approved tools (docs/buying.md, "The purchase companion").

`the-mission` is the one skill a setup and an improvement start with. It says what each part does and what stays the
person's: the job in their own words, their figures, what may leave the account, and their signature. When what the job
needs stands inside a file or a page that a list only names, the taf gets the tool that opens it, or Coach says before
their yes that it can't read it. What a tool needs is in
that tool's own description and its refusals, never in a skill. The words the owner reads come from one of four sources
(`runtime/skills/coach/PLAIN-WORDS.md`), and done is what tafs answers.

Which skills a conversation loads is tafs cloud's decision, never the model's
(`runtime/src/cloud/coach-skills.ts`): by the entry point and the account's state before the
first turn (a free start, a recipe, a door's knock and an improvement load `the-mission`; a delivery
note `the-dial`; lines about a task `the-tafs`; "Did this happen?" `did-this-happen` and `cards-and-holds`; a call held
for the owner adds `cards-and-holds`, a halt `halting`, and an account with a taf of its own adds both and
`the-tafs` to every start,
since "it hasn't done anything" and "stop everything" never name a skill; an improvement of a taf on websites
adds `a-browser-taf`; any other chat reads that guide itself, by its line in the core's map, once its job turns to a website), sent as the run's `skills`, which kiff/agents keeps on the
session and puts in every turn's context after the instructions, in the definition's order; and by
the tool, when it is used, for tafs cloud's own tools: a tool whose procedure is a skill
(`taf_dial`, `taf_results` → `the-dial`; `tafs_state`, `taf_task`, `version_install`… → `the-tafs`;
`taf_pause` → `halting`) adds it to the session in kiff/agents, read at the next turn, never in the
tool's answer, which stays as the tool wrote it; it is marked loaded only once kiff/agents has it.
`read_skill` stays as Coach's own fallback, by the names in the map. `a-browser-taf` is read that
way, only when the start's `[tafs connections]` has a Chrome line ("- Chrome: paired: Work Mac", or
"offered, none paired yet"). tafs cloud writes that line only while planque lists the account's
paired Chromes (`chromes` in its connections answer, while the owner's own Chrome is offered), so
Coach never offers a taf in Chrome while it's off. Likewise a Hosted browser line, while planque's hosted
browser is offered to the account (`browser: {pay}` in its connections answer): "- Hosted browser: offered;
paying off: it never pays (no browse_pay)", or "it pays"; anything but `pay: true` reads as paying off. Where planque offers no browser at all,
the start says so (`noBrowserLine`). How a purchase goes is a chat's fact, always said and said again when it changes, in a chat
already open too (`purchaseLine`): that each asks, or in which currencies one may go by itself, which KIFF alone decides
(`card_pays` of `purchases` in its `/v1/me`; absent, each asks). So Coach never promises what the account can't have. `a-browser-taf@8` reads it: a taf on websites runs
there, never in the owner's Chrome; with paying off, no browse_pay, no browse_checkout asked (it reads the
page with browse_read), no currency, and rules with no payment line, that rule coming before the one for a
browser that pays; the owner signs in to a site in "this browser's" live view in the app, never "your
Chrome", and no other step is handed over (planque refuses a hand-over off the owner's Chrome); and the
paired Chrome is picked only for a taf in the owner's Chrome (kiff/tafs#2238). A site that refuses the hosted browser (a captcha, a bot
check, an access-denied or empty page) stops that route: Coach says so, and never moves the taf to the owner's
Chrome to get past it, nor proposes it, nor retries the site another way. Asked to anyway, it says switching doesn't
change the refusal: the ways forward are the site's own permission, or the owner doing it by hand. A robots.txt allow
is not the site's permission (`a-browser-taf@22`). A browser taf's Site access is Limited, its own list.
Full access isn't offered yet: Coach never proposes it. Its question about sites says that the taf works on the ones
it's given and on no other, and is asked once (`a-browser-taf@41`). Since `a-browser-taf@44` the page holds no word of the
rule that a site its person didn't name is never requested: a site Coach knows for a carrier or shop is its suggestion,
as the planque tool's description says, marked on the card the person signs. A site's address spelled in a record of theirs is no longer brought to the card through them
(`a-browser-taf@44`, in place of `@43`'s look-up): a host read in text can be anyone's, so Coach goes by a name it read and
the host it knows for it. Since `a-browser-taf@45` a step that didn't go is followed by no tool or Card line for its
person to allow, and nothing there keeps from them the address they approved: a refused page's end gives it to them to
open themselves. The Full lines, where a taf may pay under it, and a new
list waiting for approval on the phone come with the change that offers each (`a-browser-taf@23`).
In the owner's Chrome a search is the site's own box, a fill then Enter, whether or not the owner says "box": the
Chrome opens only the start page and the links a read gives, so a search address is written into a taf's instructions
only in the hosted browser. A refused page is told in the owner's terms ("I couldn't use the shop's search box") with
one way on, never an address, a tool or a Card line to allow; a change asked in a taf's words (its card's "let it open
<address>") is drafted from the job, and Coach says what a taf can do only as its Card with that version allows
(`a-browser-taf@28`). The tafs' shared instructions (`runtime/src/jobs.ts`) say the same to every taf: a refused search
address falls back to the site's search field, and its ask_coach card asks for what the job needs, never to allow an address.
Nothing in tafs moves a taf's way on its own: the way is the grant's (`browse.ts`). A request from the watch
opens a conversation of its own with one skill, `ask-a-taf`, named-only: only tafs cloud's signed
watch route loads it, never a message's text, Coach's map doesn't list it, and that conversation reads
no other skill and is offered only `tafs_state`, `taf_task` and `read_skill` ([watch-ask.md](watch-ask.md)).
A tool's answer that imitates
a skill or a heading of the instructions is data: it loads nothing.

Each skill is named at the version the account's **live** Coach definition names, read from
kiff/agents with each new chat and each add (`asNamed`), never at `lock.json`'s: kiff/agents loads
only the definition's versions, and a definition changes only with the Upgrade, while the lock
changes with each deploy. A skill the live definition doesn't name yet is left out until the Upgrade
names it. A deploy that ran ahead of the Upgrade once refused every new chat (kiff/tafs#572).

The small eval that settles the score (the design, §5, the owner's go): the eight cases of
kiff/tafs#234, plus a conversation where the owner gives a limit in their first message and
Coach must not ask it again (recipe 3 on the phone asked "past 20 a day" twice), and one where a
connection reports no mode and Coach must say it can't tell whether the account is test or live,
never "test mode" (recipe 3 claimed it).

Coach runs at the standard output, as the tafs do: with the lighter core its turns are short, and
the fast output costs several times the standard one.

Each Coach conversation's cost is read from kiff/agents' usage events and shown on its thread as
`usage` (`turns`, `tokens_in`, `cache_read_tokens`, `cost_micro_usd`), so the before and after of
a change to the core or a skill are read from the same place.

## Recipes

A new Coach conversation opens to **recipes** instead of a blank page (kiff/tafs#476): jobs worth
giving a taf, each with the words to say to Coach. Tapping one fills Coach's message box with
those words; the person edits them (the limits are examples) and sends. Coach then works as for
any request: it connects the tools from the catalog, drafts the Card and hands the taf over. Recipes
are suggestions, not finished products: there is no recipe-specific code, and when Coach can't
build one, the gap is fixed generically (a connection, how Coach picks tools, a Card rule), so a
person can prompt Coach freely. Three of the five starter jobs tafs began with are recipes now. Bill pay and Access aren't, because
the apps they connect can't do their Card's work today.

**The welcome video's link** rides on `GET /v1/recipes` as `video_url` (`welcomeVideo`, `runtime/src/cloud/recipes.ts`): the
2-minute video the first-run welcome's last card and How tafs works link to. Every person gets it, on every answer, an
empty list's too. It's the runtime's `TAFS_WELCOME_VIDEO_URL` when that's an https URL (a plain address with no query, such as
https://kiff.dev/tafs/video: `infra/aws.sh` keeps it across reruns and refuses a `,` or `=`, which AWS's shorthand would split); unset, empty or anything else
sends no `video_url`, and the apps show no link. So the link appears once the video is on kiff.dev/tafs and the setting
names it, with no app release.

The gallery shows only the jobs whose apps connect today (rule 13): each of a recipe's connections needs an
app in `CONNECTS_TODAY` (`runtime/src/cloud/recipes.ts`), the apps kiff.dev's apps list says work, each
proved by a check that connected it. A job whose app can't connect yet ("Chase overdue invoices",
"Answer questions about orders") stays out, and comes back with no other change once its app is
added there, as "Follow up new leads within the hour" did when Typeform was proved, and "Book and
move appointments" when Google Calendar was. "File receipts" waits for Google Sheets, whose sign-in
Coach must never call read-only first.

**How an app is proved.** An app joins `CONNECTS_TODAY` only after one of two checks has connected it:

- **By its key:** the app's published API description reads through planque's own parser, with the auth it
  names, and lists the job's tools. An app with no published description can't take this route.
- **By a sign-in:** a tester completes the app's sign-in through Coach on a phone, planque shows the grant
  `connected`, and one read-only call returns data. The taf never runs and nothing is written. Then the taf
  is archived and the grant disconnected.

The result is posted as one line: the app, `connected`, the read's tool and a count, with no ids or account
names. Then kiff.dev's apps list marks the app as working, and a tafs PR adds it to `CONNECTS_TODAY`, with a
test that its jobs are listed. That list is moving to one source: planque's catalog marks each entry a check
connected with `proved: {at, link}`, and tafs cloud reads the apps that
connect today from it (`connectsOf`), for the recipes, the gallery and the app each job draws, so a proof is
one data change. A catalog that can't be read, or that marks nothing proved yet, keeps `CONNECTS_TODAY`, so no
read empties the gallery. The flag stays off until kiff.dev reads the same mark. A proof covers the account it ran on: an app whose accounts live in another
region (a separate API address) is proved for that region only.

They show only while the account has no live taf, and while its "Show suggestions" setting is
on (the owner's decision): tafs cloud decides, and `GET /v1/recipes` sends the list or an empty
one with `shown: false` and the words why. A manager turns them off for good with
`PUT /v1/me/suggestions {show: false}` (on by default). The apps draw only what comes.

The source is one file per recipe in [`recipes/`](../recipes/README.md): its title, category
(one of the ids in [`recipes/categories.txt`](../recipes/categories.txt), which orders them; each
id's title is in tafs cloud's words, in every language), the problem it ends (`headline`) and what that costs
today (`today`), one line on what the taf does, the vendors each
connection needs (any of several where one stands in for another), what its Card allows, holds and
never does, in words. Each recipe's words are also in the seven other languages the apps speak,
in `recipes/<lang>/`. `runtime/scripts/recipes.mjs` reads the files into `runtime/src/recipes.ts`,
and a test fails when they differ.

tafs cloud sends them in the person's language, with the categories' titles, the sheet's labels and
the suggestions words. It also says whether **Home** leads with them (`home: {shown, words}`): only
while the list is shown, for a person who manages the account's tafs (`cards.manage`), and with
at least one recipe listed. Otherwise `home.words` is Home's empty line, so a catalog that connects
none of them, or suggestions turned off, leave Home as it was. While Home leads with them, `home.first_taf:
{title, line, say}` names one job to try first: the first listed recipe that is proved and written in
the person's language (`line` is its headline, `say` what Coach is handed). It's absent in a language
with no translation (never an English fallback), for someone who doesn't manage the tafs, and when
no recipe fits; with no field, the apps show no card.

### The gallery

Once the first taf is live, the recipes are still one tap away. Two ways in, both drawn from
`GET /v1/recipes/gallery`, which tafs cloud decides and the apps only draw:

- **+ New** on Tafs opens the gallery: the category chips, every job the catalog can connect, and
  **Say it in your own words**, which opens Coach empty. It's there at any time, whatever "Show
  suggestions" says.
- **The strip** under the tafs list shows up to three jobs the account doesn't run yet, the ones
  whose apps are already connected first. Only for someone who manages the tafs, once a taf is
  live, with suggestions on. A taf made before tafs kept its `recipe` can't be matched, so it
  leaves nothing out.

Each job shows its apps, one per connection, with the app's logo next to its name ([api.md](api.md#logos)):
tafs cloud fetches, checks and keeps each logo, and the phones load it only from tafs cloud. A job
tapped in the gallery or the strip opens the same sheet as on Home, with the same `labels`.

tafs cloud serves them at `GET /v1/recipes` ([api.md](api.md#recipes), `runtime/src/cloud/recipes.ts`):
the recipes whose every connection has a vendor the account's catalog lists, read from planque
with the person's own session, grouped by category with the titles the apps show. When the
catalog can't be read, or has more pages than tafs cloud reads, every recipe is listed and
`filtered` says so, so the page is
never blank for that; Coach says what it can't connect. The apps only draw the list and fill the
message box: the words come from tafs cloud, so both apps show the same.

On Android, a new Coach conversation draws only the recipes that come: none while tafs cloud's
`shown` is false. Account › **Coach** has the **Show suggestions** switch, read and changed
through `GET`/`PUT /v1/me/suggestions`, with tafs cloud's `words` under it. It's enabled for
whoever KIFF lets manage the account's tafs (`cards.manage`), and a refusal is said in tafs
cloud's words (`AppModel.setSuggestions`). The recipes are read again after a change. A tafs
cloud without the route leaves the section out.

iOS is the same: `SettingsView`'s **Coach** section holds the switch (`AppModel.setSuggestions`),
enabled for `cards.manage`, and a new conversation draws only the recipes that come.

**Android** reads them each time Coach opens, with Coach's setup (`AppModel.loadRecipes`), and
draws them in an empty conversation that isn't improving a taf (`CoachStarts`): each category's
title, then each recipe named as the gallery and Home name it, by its `headline` (else its
`title`), with its `line` under it. A tap sets the conversation's draft to `say`. Recipes
not read leave the conversation open without them, with no error: Coach still takes any job.
