# The Wear OS watch

A small companion to the Android app, on Wear OS 3 or later. It is
the same product, account and words as the phone, drawn smaller, with no sign-in of its own. It is being built in steps;
this page says what is there now and what each step adds.

## What's there now

- **`android/wear`**, the watch app. It has the phone's package (`dev.kiff.tafs`), as the Wearable Data Layer joins a watch
  app only to a phone app with the same package and signing key. It isn't standalone
  (`com.google.android.wearable.standalone` is false): it needs the phone app.
- **Its screen** (`WatchActivity`): **the microphone first**, "Ask tafs" (below), with one small block under it: each ask at
  work or ready, by its taf and tafs cloud's word for it ("Calendar · Working"; past two, how many), and Needs you's count in
  amber. Scrolling down: **Needs you**, with tafs cloud's count in its words and each held call as the phone words it (its
  taf, what it wants, KIFF's amount, the reason), each with **Approve on your phone**; then **Your tafs**, each taf's name and
  state. It's read from the phone each time the watch shows it (`WatchModel.refresh`, `readAsks`) and forgotten when it's put
  away (`forget`). Without a phone it says so (`watch.phone_not_reachable`, Try again); with the phone signed out,
  `watch.sign_in_on_phone`; with an answer it can't draw, **Open on phone**, never a guess (`WatchModelTest`).
- **Open on phone** opens `tafs://open/needs-you` on the phone (`RemoteActivityHelper`), and says what it did over the screen it
  was pressed on, which stays (0.4.10, row 28): Wear's own Open on phone confirmation with "Opened on your phone"
  (`watch.opened_on_phone`), or, when the phone isn't reached, its failure confirmation with "Check your phone"
  (`OpenedOnPhone`).
- **The all-clear** (the owner's illustration board 12): when nothing waits, no count and no held call
  (`NeedsYouRead.allClear`), Needs you shows a green disc with a white check above its own words. It's drawn as shapes in
  `Illustrations.kt` (`AllClearIllustration`), never an image file, and has no text in it. The words under it are the
  screen's, in the watch's language. The disc is 0.38 of the screen's width, in the board's green (`#2E9E5B`), and the check's
  points and stroke are shares of the disc, measured from the board. It's hidden from TalkBack, which reads the words.
- **`DataLayerPhone`** finds the reachable phone that declares `tafs_phone_relay` and sends it a live request, 10 s at most.
- **`android/watchlink`**, the messages the watch and the phone exchange, in plain Kotlin that both apps build on, with its
  tests on the JVM (`WatchLinkTest`).
- **Its words** are generated with the phone's from `app/strings` (`android.py`): the `watch` area and the phone's lines it
  shows as they are (`WEAR_KEYS`), into `wear/src/main/res/values*/strings.xml` and `wear/…/Words.kt`, read through the
  watch's own `Res`. A strings test fails if `WEAR_KEYS` names a line that isn't there.

- **The phone's relay** (`app/…/watch/WearRelayService`, `WatchRelay`). The phone app declares `tafs_phone_relay`
  (`res/values/wear.xml`, kept through the release build's resource shrinking by `res/raw/keep.xml`: Google Play
  services reads it and no code does, so 111 went out without it and the watch read the phone as out of range; CI's
  `play/check_watch_link.sh` fails a release build without it; `WatchCapabilityTest` ties the declaration, the keep and
  the check to the watch's own `WatchLink.PHONE_CAPABILITY`, so the name can't change on one side only) and answers requests under `/tafs/watch/v1/` only. Each passes `WatchLink.accept` first; then
  Needs you is read again (`refresh`), at most once every 10 s for the watch (`RefreshFloor`), and answered as the phone shows it: tafs cloud's count and words, and each held call's
  taf, summary, KIFF's amount and reason. Your tafs is each taf's line (`Taf.now`), or Halted. With no KIFF session (signed
  out, or the sample) the watch is told `signed_out` (`WatchRelayTest`). The phone answers only a watch connected to it now (`NodeClient.connectedNodes`).
- **Refuse and Halt from the wrist.** A held call KIFF holds that the phone can answer shows **Refuse** (one tafs cloud holds alone is signed behind the phone's own prompt, so it's the phone's to answer); each taf not halted shows
  **Halt now**, and the list ends with **Halt all now**. The watch sends one only while a screen lock is set and it's unlocked
  (`KeyguardManager.isDeviceSecure` and not `isDeviceLocked`); otherwise it sends nothing and says `watch.needs_lock`, with
  Open on phone. The phone then:
  - **Refuse:** reads Needs you again; a call answered or gone meanwhile is `already_answered`, and nothing goes to KIFF. Else
    it answers it as its own Refuse does (`AppModel.answer`, `confirmed`), signed with the **signing key** and no prompt of its
    own, the watch's unlock being the confirmation. The approval key is never asked on this path.
  - **Halt** (`AppModel.halt`): one taf, or every taf. **Halt all** is asked once more on the watch first (`halt_all.title`,
    with Halt all now and Cancel), and nothing is sent until it's confirmed. The phone reads where the halt stands first: one
    halted or halting already (a Halt sent twice, or from the phone meanwhile) is answered as it stands, and tafs cloud isn't
    asked again.
  - **Whether a call may be refused is the phone's call,** on its own fresh read (`canAnswer`), never the watch's word: a
    request carries nothing but its hold, and a call the phone can't answer here is Open on phone. A Refuse sent twice finds
    the call already answered.
  - The watch shows the result only once the phone has KIFF's or tafs cloud's answer: "Refused", "Halted", "All your tafs
    halted", tafs cloud's halting line, or what went wrong with Open on phone (`WatchRefuseHaltTest`, `WatchModelTest`).
    Until then a Halt shows **"Halting Refunds…"** (`watch.halting`, or `watch.halting_all`), never "halted" before tafs cloud
    says so (`Outcome.Halting`).
- **One model for the process.** The relay reads the app's own `AppModel`, which `TafsApplication` now owns
  (`TafsApplication.model`) and `MainActivity` draws. It isn't an activity's ViewModel any more, so closing the screen doesn't
  end it while the watch asks, and the session's hooks on the KIFF and tafs cloud clients are never two models'. Where the
  owner left off is restored once per process (`restoredModel`, `RestoreOnce`), by the screen or by the relay with the app
  closed. Restoring from the relay asks the person nothing: what needs them (the approval key's registration for a session
  from before it, behind the fingerprint) and Play's purchases are left for the screen, whose first ask afterwards does them
  once (`finishRestoreOnScreen`), so a watch read never uses them up. A request the service can't finish, even one cancelled
  before it began, answers Open on phone. **Visible on the phone:** what the screen holds in memory now lasts while the process does, so backing out of the
  app and opening it again comes back to it, where it used to start afresh (`SharedModelSourceTest`, and `SharedModelTest`
  on an emulator).
- **`tafs://open/needs-you`** opens Needs you on the phone (`AlertPayload.openedFromWatch`); any other `tafs://open/` link
  opens nothing.

```bash
cd android && ./gradlew :watchlink:test :wear:testDebugUnitTest :wear:assembleDebug
```

- **Ask tafs on the watch face** (`AskComplicationService`): a complication the person adds to their face, a
  microphone (with "tafs" beside it where the face shows text) that opens the app listening, as the tile's Ask tafs does
  (`WatchActivity.EXTRA_LISTEN`; the watch's lock is asked first, as for any ask). Short text, monochromatic image or small
  image, whichever the face's slot takes; TalkBack reads "Ask tafs". It shows nothing else, no count, no taf and nothing a held
  call says, so a locked or dimmed face shows only the microphone, and it's never updated (`AskComplicationTest`).
- **The tile** (`NeedsYouTileService`): Needs you's count, as the watch app last read it, under "Needs you"; tapping it opens
  the watch app, which reads the phone again. Under it, **Ask tafs** opens the app listening (`EXTRA_LISTEN`), one tap from
  the watch face; the app asks for the watch's lock first, as any ask does. It shows the count only while the watch has a screen lock and is unlocked,
  decided at each draw the system asks for, not the instant the lock changes. Found locked (Wear OS locks a watch taken off
  the wrist) or with no lock at a draw, it shows tafs's name, and the count is forgotten. The
  count, its time and, from 0.4.10, the end time of each held call in it are kept encrypted (`EncryptedTileStore`,
  `watch-tile.bin`, AES-GCM under the watch's Keystore key, as the Inbox is; 0.4.9's plain `tafs.tile` preferences are taken in
  once and cleared). A call whose end has passed leaves the count, and its time the file. The phone saying it's signed out
  clears them too (`TileCountTest`, `KeptAtRestTest`).

- **Ask tafs** (`WatchModel.voice`, `WatchRelay.ask`, tafs cloud's side in [watch-ask.md](watch-ask.md)). The watch never says
  "Coach": it asks tafs, and tafs cloud picks the one taf that can do it.
  - **One tap, then speak.** The microphone opens the watch's own speech recognizer in the app (`Listener`,
    `SpeechRecognizer`, with partial results): the words show as they're heard, and **when the person stops, the text goes at
    once, with nothing to confirm** (`heard`). Cancel is the only button. Where the watch has no recognizer for apps, the
    system's speech input is used, and its text goes the same way. The first ask asks for the microphone (and, on Wear OS 4
    and later, notifications); without it the watch says `watch.mic_needed`. Only the text leaves the recognizer: the app keeps
    no audio, and the home says "tafs gets your words as text, never your voice."
  - **Only from a watch with a screen lock, unlocked**, as Refuse and Halt: an ask is an instruction to a taf. Otherwise nothing
    is sent and the watch says `watch.needs_lock`.
  - **The watch's own id for each ask** (`client_id`, `w_` and 24 random hex digits), the same on every retry, so tafs cloud
    never starts it twice. The phone signs the ask with its **device key, no prompt**, as the wrist's Refuse, and sends it to
    tafs cloud (`POST /v1/watch/asks`, `AppModel.watchAsk`). tafs cloud checks the AI consent given on the phone, and its
    refusal (`ai_consent_required`) reaches the watch as `watch.ask_needs_consent`. It sends the words and the id, and a reply's ask: never a taf, never a mark that it's the
    watch's, which tafs cloud's own route decides. The approval key is never used on this path.
  - **Sending…, then Sent** with the taf it went to and its state once tafs cloud names one ("Calendar · Working"); the
    microphone comes back after 2.5 s, so the wrist can drop.
  - **No receipt** (the phone out of reach, tafs cloud not answering, a 5xx: `unsure`): **"Not sure it arrived"**, with
    **Retry**, which sends the same words with the same id. A definite refusal says why in the phone's or tafs cloud's words
    (`watch.ask_not_on` while tafs cloud has it off; `watch.update_phone` from a phone with an older tafs).
  - **The result.** tafs cloud's push tells the phone an ask changed (`watch_ask`, with its id); the phone reads that one ask (`GET /v1/watch/asks/{id}`) and sends it
    to the watch (`WatchResults`, `/tafs/watch/v1/ask-result`, to the watches declaring `tafs_watch_app`), and shows nothing
    itself. On the watch (`AskResultService`), with the app open, it's drawn at once; otherwise, once ended, it's the watch's own
    notification: the taf and its line, and, locked, only "A result is ready". Tapping opens the **result card**: the taf, tafs
    cloud's checked line (at most 140 characters; with none, its word for the state), **Hear** (the watch's own text-to-speech,
    in its language) and **Reply** (the microphone again, continuing that ask: `reply_to`). An older state never replaces a
    newer one.
  - **The answer you can't miss** (v2, W3; the owner's Watch 5 test: it flashed past, and then they didn't know where it
    was). With the app open, the answer to an ask sent from this watch opens by itself when it ends, wherever the app is,
    unless a new message is being recorded or another answer is open: then it waits, unread, in Coach's home and the Inbox
    (`WatchModel.took`, `awaiting`, in memory only). The result card scrolls to its end and closes only with **Close** or the
    system's back, never on a tap on its words. With the app put away, its notification is on a **high-importance**
    channel (`replies`; the old default `results` channel is deleted, since a channel's importance can't be raised), so it
    peeks and buzzes and stays until opened or swiped away. Its words keep no amount (`AskResults.alertText`, watchlink's `Amounts.strip`, as
    the Inbox and the Apple Watch's alert): when one was taken out, "The rest is on your phone." follows; opened, the answer
    shows whole. The answer card is a `ScalingLazyColumn`, scrolled by the crown or bezel as by a swipe.
  - **States:** `accepted`, `working`, `done` (a taf's result, or Coach's own answer), `no_taf` (Coach's turn ended with
    nothing to show) and `failed`; their words are tafs cloud's ("Sent · Coach has it", "Coach is answering", docs/watch-ask.md). One the watch doesn't know is drawn by tafs cloud's words.
  - **Kept in memory only,** and forgotten once the app is put away; which results were opened is kept for the app's process
    only, so "ready" means not opened yet. When the app opens, it reads the asks of the last day again (`asks`).
  - **Timing, on internal builds only:** a result's card shows how long listening took to start, sending took to get tafs
    cloud's receipt and the result took after it (`watch.timing`, in ms). It's on in debug builds and in a release build made
    with a `-test` version name, `TAFS_WATCH_TIMING=1` or `-PwatchTiming`, and off in any other (`BuildConfig.TIMING`). On Play, it's the Android
    workflow run by hand with **form** `wear` and **watch_timing** ticked: an internal build for a test on a real watch. A
    build a version raise starts never has it, and neither does one for production.
  - The phone still answers the old `coach` request, for a watch from before this one (`WatchCoachTest`); this watch never
    sends it.
  - Tests: `WatchModelTest` (sent on stopping, retry with the same id, the result card, Reply, the timing, Halt pending),
    `WatchAskTest` (the device key and no prompt, the body, consent, `unsure`, the push), `WatchLinkTest`.

## Your brief (behind a switch)

Where the phone shows Your brief in Needs you's place, the watch can show it too, in tafs cloud's words. It's built and **off**:
`BRIEF_ON_WATCH` (`wear/…/WatchModel.kt`) is `false`, and turns on with the owner's yes, as that one line. Off, the watch asks and
draws exactly what it did before (the same requests, the same screens, the same store screenshots, `WatchModelTest`).

With it on (`WatchModel(briefOn = true)` in the tests):
- **The read.** After Needs you, the watch asks `brief`; then Your tafs. The phone answers from the brief it already holds
  (`AppState.brief`, read with Needs you by `AppModel.refresh`, behind the same 10 s `RefreshFloor`): no read of its own, and
  nothing new goes to tafs cloud or KIFF. The phone answers `brief` whatever the watch's switch, as answering a read is harmless.
  No brief on the account is `no_brief`, and a phone that doesn't know the path refuses it: either way the watch shows Needs you.
- **What's sent** (`WatchReply.Brief`, `WatchRelay.brief`): the title and its `when` line ("Morning brief · 08:00 · next at
  18:00"); the decisions still to answer on the phone (one set aside there isn't), in tafs cloud's order, which puts the urgent
  first, each with its question, its taf, its deadline in words, why it can't wait, and what it's about (`ref` kind and id); the
  line for more decisions; tafs cloud's word for urgent; Done's heading and its first two cases by name; the rest line; and the
  phone's own line for what Needs you holds beyond the brief, so nothing waiting is out of reach.
- **What's drawn:** the brief in Needs you's place, then Your tafs with Halt, unchanged. Each decision is a card with **Open on
  phone** (`tafs://open/needs-you`, the one destination the phone takes from the watch: Needs you's list, opened over the brief),
  and no answer buttons: decisions are answered on the phone. The rest is one card that opens Needs you on the phone.
- **Refuse, as Needs you has it.** A decision about a held call (`ref` kind `hold`) carries the call's id as Needs you lists it
  (`hold_id`, the phone matching KIFF's id in `ref`); the watch offers **Refuse** only when its own Needs you read lists that
  same id as refusable (`Shown.Read.refusable`). It's the same request, sent only with a screen lock set and the watch unlocked.
- **Unchanged:** the tile (Needs you's count, only while unlocked); a locked watch shows only "A taf needs you"; the brief is
  kept in memory and forgotten when the watch is put away. No new words: the brief's are tafs cloud's, and Open on phone and
  Refuse are the watch's own (`WatchBriefScreenTest`, `WatchBriefTest`).
- **Unlocked only, if it ever leaves the app.** A decision's question and Done's cases can name a person or an amount. They're
  drawn only inside the app's screen today, so only on an unlocked watch; a tile or complication for the brief would follow the
  tile's rule: nothing but a count, and only while the watch is unlocked.

## Version 2 (behind a switch, being built)

Wear v2 follows the owner-approved mockup v2.1. It's built behind `WATCH_V2`
(`wear/…/WatchPages.kt`, from `BuildConfig.WATCH_V2`): **on in every release build from 0.4.0** (400,000,005), the build the
owner tried on a Galaxy Watch 5 and sends to Play's review, and off in debug builds and the unit tests, which pass it where they
need it. What waits on a server piece stays behind its own switch (step vii). Steps: (i) the phone's three new reads (`taf`, `calendar`,
`account`, above); (ii) the pages and Coach's home; (iii) record, review and send, with Type and Quick reply; (iv) the inbox
kept on the watch; (v) Tafs, a taf's page, its settings and choosing which to halt; (vi) the held call, the calendar day and
Account; (vii) the switches for what needs a new server piece (a watch ask as a Coach chat, the chats read, the inbox's read and
dismissed state, an ask to one taf, alerts per taf), flipped as each lands.

**Step (ii), what's built** (`WatchPages`, `WatchPagesTest`):
- **The pages,** side by side, moved between with a swipe, with the page dots at the foot: Coach (home), Inbox, Tafs, Brief and
  Account. Brief is there only with Your brief on (`BRIEF_ON_WATCH`). The microphone's screens, a result's card and Halting take
  the whole face, as in v1.
- **Coach's home:** the microphone, named "Ask Coach", with the asks at work under it; how many wait in the Inbox ("2 unread in
  Inbox"), which goes there; the line that Coach gets words, never a voice; and **Menu** at the foot.
- **Ask Coach as one conversation** (W4, the owner-approved Watch Coach mockup; `CoachThread.kt`, `WatchModel.thread`): above the
  microphone, today's turns from this watch, oldest first, so the page opens on the microphone with the newest turn just above
  it. Each turn is the person's words on the right, with "HH:mm ✓" at their foot, beside them (when they were sent, and ✓ once
  tafs cloud took them, named "Sent" for TalkBack, as on the Apple Watch), and Coach's answer on the left: its line once the
  ask has ended (a tap opens the answer card, with Hear and Reply), or tafs cloud's state for it while it's at work. Once it ended, the answer
  has its time beside it too: beside, not under, so a turn is no taller and the newest stays in sight over the microphone; and a
  header goes where a day starts (row 44, C; "When each message was sent" in docs/chat.md). TalkBack
  hears an answer as "Coach: …"; a turn at work is heard as its state line alone, which already names Coach. **One
  conversation, kept:** put away (the screen off, the keyboard's own screen, another app) it stays, and so do a taf's chat
  open and a review's words (`WatchModel.putAway`; a review's recording is erased); on either sign-out it goes. With
  `KEEP_THREADS` on (every release build from 0.4.8; a `-test` build before) it's also kept on the watch across
  opens (`watch-threads.bin`, encrypted, "What the watch keeps"), as each taf's chat opened here is; off, it lives in memory while the app runs. **Send goes back to it:** the words
  are the newest turn at once, with "HH:mm ✓" beside them, then tafs cloud's state once Coach is at it, and the answer lands under them in
  the thread, whole however many lines (the owner's Watch 5 test: it was cut at five lines), as in a chat; the result card no
  longer opens by itself (W3's), and the answer is unread in the Inbox too. The asks at work under the microphone are only
  those not in the thread above, so a state line is drawn once. An answer tafs cloud says goes on past its line (`more`) says
  "The rest is on your phone." under it and on its card. A Coach answer's line is tafs cloud's own, cut at 140 characters
  (`LINE_MAX`, `checkedLine` in `runtime/src/cloud/watch-ask.ts`, ended in `watchCoachEnded`), with no `more` and no whole
  answer to read (`watchFullAnswer` serves a taf's chat only): the phone's "Today" sheet shows the same cut line. That's tafs
  cloud's to lift.
- **The menu:** every page by name, and **Halt** at the very bottom, apart from the rest, offered only while a taf runs. It
  opens Choose which to halt (step v, below).
- **The Inbox, Tafs and Account** were stand-ins here, as v1 reads them; steps (iv), (v) and (vi) below replace them. Before the
  phone answers, or when it can't, each page says so in v1's words.
- **Words:** `watch.page.*`, `watch.inbox_unread`, `watch.inbox_empty`, `watch.menu` and `watch.trust` are new, in all 8
  languages; the rest are the phone's own (`coach.ask`, `coach.title`, `home.title`, `settings.title`,
  `taf.halt.title`). Nothing new is asked of the phone, and nothing is stored on the watch.

**Step (iii), first half: record, check, send** (`ReviewScreens.kt`, `WatchModel(reviewFirst = true)`, `WatchModelTest`,
`WatchPagesTest`). Nothing leaves the watch before Send:
- **Not cut off by a pause** (`Dictation`, `Listener`, row 44, A; `DictationTest`): the system's recognizer ends a stretch on its
  own silence rule, or answers "no match"; the watch listens on across those, joining what each stretch heard into one text on
  the screen, and ends only on ✓ (Stop, or the 30 s limit) or after about 8 s with no new words. Nothing said in those 8 s is
  "Didn't catch that". A recognizer that fails outright (no network, busy) ends it with what was heard so far. Only with the
  watch's own microphone; a test build's app audio (`KEEP_AUDIO`) stays one stretch. A word said in the instant between two
  stretches may be missed, which only a real watch shows. Handing the recording to the phone when the recognizer gives up is
  not built.
- **The microphone opens its screen already listening** (`WatchModel.talk`, row 44, the owner's Galaxy Watch review: one tap,
  not two): Ask Coach, a taf's microphone, Reply, the tile's Ask tafs and the watch-face complication all go straight to
  listening, with the words shown as they come. A watch without a screen lock, or locked, gets its line instead, and never
  listens. The ready screen (`Voice.Ready`: **Start**, a round button in the brand's colours with the microphone,
  "Ready · 30 s", and what to do) is shown only while the microphone's permission is asked, the first time: listening, and its
  30 s, start once it's allowed, never behind the system's dialog (`WatchActivity.talk`). Listening, the screen shows "● Recording · 30 s" in red, the timer against
  0:30, a ring that fills to the limit, the words as they're heard (two lines, 68% of the face's width up to 150 dp, so on the 40 mm Watch 5 they stay clear of
  the curve, `theHeardWordsStayInsideTheFaceAt40mm`; the review has them all), and **Stop**: another
  control, not Start relabelled, a solid red button with a white square and a halo, as mockup v2.1 draws it (`RECORD_START`,
  `RECORD_STOP`). The top line is kept short for the top of a round face, and TalkBack reads it in full ("Ready · 30 s at
  most", `watch.limit`); it sits 12 % of the face down (`TOP_INSET_SHARE`), where the face is wide enough for it (the Galaxy
  Watch 5 test, W8). At 30 s (`LISTEN_LIMIT_MS`) listening stops by itself (`Listener.stop`). Reply opens it the same way, for
  the same ask. While recording, the line under the ring says the seconds left ("18 s left", `watch.seconds_left`, red from 5
  s); a recording the limit stopped keeps what was heard, and its review says "Stopped at the 30 s limit. What was heard is
  below." (`watch.stopped_at_limit`, `WatchModel.reachedLimit`; 0.4.10, row 25). No Pause: Stop, then edit.
- **Edit before sending** (0.4.10): on Check before sending, tapping the words ("Tap the words to change them",
  `watch.edit_words`) opens them in a field with the watch's keyboard up (`EditWords`; the system's `RemoteInput` can't open with
  text in it). ✓ puts the edited words back in the review, to the same chat (`WatchModel.editReview`); the recording goes, since
  it no longer says them. Nothing leaves the watch before Send.
- **Stopped, or the recognizer heard the end:** the words go to **Check before sending** (`Voice.Review`), never to the phone.
  It shows them in full, scrolled with the crown or a swipe, starting below the face's top curve, and fading out at the curve
  and above the foot rather than being cut. Its three actions are pinned at the foot, always in reach without scrolling (W9):
  round icon buttons in a row that follows the face's bottom curve, **Delete** (✕, left: "Deleted. Nothing was sent.", which
  closes by itself after 2 s), **Send** (→, in the middle, the biggest, in orange) and **Re-record** (↻, right: the words
  dropped, ready again for the same ask). Each is named for TalkBack in the shared words (`chat.delete`, `common.send`,
  `watch.rerecord`). The last line of a long message rests above them (`REVIEW_FOOT`), so it's readable to its end.
- **Type** opens the system's text input (`RemoteInput`: keyboard, handwriting or voice typing) and **Quick reply** four
  ready-made lines; each goes to the same review. On Coach's home each is its icon over its word (a keyboard, a speech bubble
  with a bolt; `IconOverWord`), the word on two lines at most and never broken inside: when a word is wider than its button
  (German's "Schnellantwort" on the 40 mm face) its size steps down from 12 sp, to 9 sp at least (`WholeWords`). `IconsTest`
  holds all nine languages to it on the 40 mm face. Everywhere else on the watch a keyboard types, a microphone talks and ↻
  retries, icons only, each named for TalkBack in its word (row 44, B). Blank is nothing; the words are cut at 2,000 characters, as an ask is.
- **Send** sends what v1 sends (`ask`, a new id), checked against the watch's lock again, since it may have locked while the
  words were read; from there Sending, Not sure it arrived (Retry, the same id, a round ↻) and Not sent are v1's. **Sent stays until the answer** (W2, the owner's Watch 5 test: a Sent that closed after 2.5 s left nothing showing Coach had it): tafs cloud's state for the ask in its own words ("Support replies · Working"), a ring turning round the check while it's at work, and the answer in its place the moment the ask ends; a tap goes back to Coach's home, and the answer then comes as the result's alert (`SentScreenV2`). v1's Sent still closes after 2.5 s.
- **Keep for later** (`WatchModel.keepForLater`, `PreferencesDraftStore`), on "Not sure it arrived", where the phone may not
  have got it. One message, **text only**: its words, its ask id and the ask it continues, in the watch's private preferences
  (`tafs.draft`). Coach's home shows it with "Kept on this watch. It's sent when your phone is in reach again." and **Delete**.
  It's sent at the next read that reaches the phone, from an unlocked watch only, under its **own id**, so tafs cloud starts it at
  most once; once taken it's gone from the watch and shows as an ask at work, and anything else leaves it for the next read. It's
  deleted on Delete and when the phone says it's signed out, and, unsent, on a watch with no screen lock, checked as the
  Inbox's lines are (`WatchModel.checkLock`): when the app starts, opens or is put away, so the watch keeps nothing without
  one (as the Apple Watch's). Putting the app away keeps it, and so does the watch locking, since the person asked for it to
  be sent. v1 offers none (`v1OffersNoKeepForLater`).
- **Play and Pause** (`VoiceAudio.kt`, `Listener(keepAudio = true)`), **only in a test version** (`BuildConfig.KEEP_AUDIO`: a
  `-test` `versionName`, or `TAFS_WATCH_AUDIO=1`). On the owner's Galaxy Watch 5 the app's own recording wasn't the path the
  watch took, so the probe never ran (#1716, W1), and a production build keeps no recording: its review is the words alone.
  In a test version the app opens the microphone itself (`AudioTap`,
  16 kHz mono PCM) and hands the same sound to the watch's recognizer through a pipe (`RecognizerIntent.EXTRA_AUDIO_SOURCE`, Wear
  OS 4 and later), so the recording and the words are one capture. **Stop** (or the 30 s limit) ends that sound first
  (`AudioTap.endFeed`): the microphone stops and the pipe closes, so the recognizer reaches the end of the audio and returns the
  words, and the recording stays for Play. Before, Stop only asked the recognizer to stop while the app went on filling the
  pipe, and the owner's Galaxy Watch 5 (0.4.0-test) answered "Didn't catch that" (`AudioTapTest`). The recording is a WAV in the app's private files
  (`files/voice/`), kept beside the review only, under its title and above the words: **Play** (▶) and **Pause** (‖), a round
  icon button named for TalkBack (`watch.play`, `taf.pause`), go on from where it was, with "0:03 / 0:12". It never
  leaves the watch, only the words do. It's erased the moment the review is left, by whatever leaves it (`WatchModel.voiceNow`):
  Send, Delete, Re-record, Cancel, a lock at Send, put away, and signed out; v1 keeps none, and Keep for later is text only. Any
  recording no screen holds is swept when the app starts and when it's put away (`VoiceFiles.sweep`).
- **The probe** (internal builds only, a small line on the review): what the recognizer did with the app's audio, as "audio:
  kept 7200 ms · peak 9100", "audio: recognizer refused it (error 5)" or "audio: microphone not opened". A recognizer that
  refuses it before it's ready to listen is noted for the app's life, and the next Start listens with the watch's own microphone
  as v1 does, with no recording and no Play. Whether the Galaxy Watch 5's recognizer takes it is checked on the owner's watch; if
  it doesn't, the choice is the owner's.
- **v1 is unchanged** with the switch off: what's heard is sent the moment the person stops (`whatsHeardGoesAtOnceWithNothingToConfirm`).
- **Words:** `watch.type`, `watch.quick_reply`, `watch.qr.*`, `watch.type_hint`, `watch.review`, `watch.rerecord`,
  `watch.deleted_nothing_sent`, `watch.limit`, `watch.recording`, `watch.ready`, `watch.tap_start` and `watch.listening`, in
  all 8 languages; Start, Stop and Delete are the phone's (`coach.start`, `chat.stop`, `chat.delete`).

**Step (iv): the Inbox kept on the watch** (`Inbox.kt`, `WatchModel.inbox`, `KeptInboxStore`). Each held call Needs you
lists and each ask that ended (Coach's or a taf's answer) is one line of the Inbox, newest first, kept on the watch until it's
dismissed: its taf, its words, and a blue dot while it's unread. An answer opens its result card (from the line alone if the app
was put away since), which reads it; a held call shows what it wants, and its amount, while Needs you still holds it, and a tap reads it and opens
it whole (step vi), where Refuse and Approve on your phone are; else it says "Already answered, or it ended.". Each line has **Dismiss**, its own row under the line (inside the line's card until 0.4.12, which made the card reach the face's narrow foot), and
**Clear read** takes every read line away; either stays taken away while the phone still lists the line (its id is kept, and
dropped once the phone no longer lists it), so a read never brings it back; a lock clears the lines but keeps those bare ids, so a dismissed line doesn't come back
unread after it. **When the Inbox can't be kept** (locked, or no screen lock), nothing is stored and the page shows what the
phone answered now, Needs you's calls and the results ready, with Coach's home counting those (`WatchModel.inboxKept`): a call
that needs the person is never hidden behind "Nothing new". Coach's home counts only the unread lines. It's kept in the watch's private preferences
(`tafs.inbox`, one JSON list), and like the tile's count its lines are cleared, and nothing is added to it, whenever the watch is locked or
has no screen lock (Wear OS locks a watch taken off the wrist): checked when the app is opened and when it's put away. It's
also cleared, with the ids taken away, when the phone says it's signed out, and with everything else when the person signs out on this watch (step vi).

**Read and dismissed, in step across the person's watches** (row 21, as the Apple Watch's; `WatchModel.syncInbox`,
`sendMarks`; tested in `WatchModelTest`, `WatchLinkTest` and `WatchAskTest`). tafs cloud keeps the lines' ids read and
dismissed per person (`GET`/`POST /v1/watch/inbox`, docs/api.md), by id alone: a held call's KIFF id, or an ask's id. Never a
line's words, its taf or an amount.
- **Read** after each Needs you and asks read that reaches the phone (the app opened, signed in again here), only while the
  Inbox is kept (v2, unlocked, a screen lock). A line dismissed on any watch goes, and its id is kept with the ids taken away,
  so it stays away while the phone lists it and goes once it doesn't; a line read on any watch is read here. Nothing is ever
  brought back.
- **Sent:** opening a line (a held call's, or an answer's, which comes in unread on Wear OS), Dismiss, and Clear read, by
  their ids, in chunks of 100, one after another and once (`PhoneRoute` sends a mark once). Only ids tafs cloud takes
  (1 to 100 of `A-Za-z0-9_-`, `InboxMarkIds`) are sent; one it wouldn't take stays marked on this watch alone. A mark that
  doesn't arrive changes nothing here, which keeps its own, and isn't sent again.
- **A phone from before the marks** refuses them as an unknown path, and the lines stay as this watch has them.
- **Not here:** the push `change: watch_inbox`. The watch reads the marks when it opens.

**Step (v): Tafs, a taf's page, its settings, and choosing which to halt** (`TafScreens.kt`, `WatchModel.openTaf` and
`haltPick`, `TafScreensTest`, `TafModelTest`). Halt is never on the main screens:
- **Tafs:** each taf with its state, in the phone's words; a tap opens **its page**, read from the phone (`taf`, by its id),
  in memory only, as the rest. Before the phone answers it shows the taf's name from Your tafs and "Asking your phone…"; signed
  out, no phone (with Try again), the phone's own words with Open on phone, or "Update tafs on your phone" for a phone that
  doesn't know the read: v1's words. A late answer for a page since closed, or another taf's page, is never drawn.
- **A taf's page:** its name and state (Halted in red), **What it does** and its job, **Its Card** with each Card's title, its
  face's figure and line, and each rule on a line, as the phone's Card tab draws them; **Waiting for you** with how many of its
  calls wait ("2 need you"), which goes to the Inbox, where they are with Refuse and Approve on your phone, or "Nothing waits for
  you." Halted, it says "Halted. Resuming starts only new work." and **Resume on your phone**: resuming asks for a fingerprint or
  face, so it's the phone's. Then **Its settings ›**, "Swipe left for its settings", and Close.
- **Its settings,** one swipe left (a second page beside the taf's), or Its settings: "{taf} · settings", **Open on phone**, and,
  apart at the end, **Halt this taf**, in red. It's asked once more ("Halting stops it until you resume. A call already sent may
  still arrive.", Halt now, Cancel); Halt now sends v1's Halt for that taf, only from an unlocked watch with a screen lock, shows
  "Halting {taf}…" until the phone has tafs cloud's word, then the page read again, with the phone's word for the result. A
  halted taf's settings offer Resume on your phone instead.
- **Choose which to halt,** from the menu's Halt: **All your tafs**, then each taf not halted, each a switch (a taf halted
  already isn't offered), and **Halt now · N**, off with none picked. It's asked once more: every taf offered picked is "Halt all
  your tafs?" and sends one Halt all (`all: true`); one or a few are named ("Late parcels, Invoices"), with the line for one or
  for several, and send one Halt per taf picked, one after the other, each to the end, so one that fails never keeps the next
  from halting. "Halting …" shows until the last answers, then what came of each, by name, in the phone's words, with Open on
  phone if any didn't go through (`Outcome.Several`). Cancel goes back to the choice, then to the menu; nothing is sent before
  Halt now, and nothing from a locked watch or one with no screen lock.
- **Left out until their server piece** (step vii): the mockup's **Tell {taf}** (an ask addressed to one taf: today tafs cloud
  picks the taf) and **Alerts from this taf** (alerts per taf on the watch). Open on phone and Resume on your phone open Needs you
  on the phone, the one place a watch's link opens there today (`Alerts.openedFromWatch`); opening the taf itself is the phone's
  to add.
- **Words:** `watch.what_it_does`, `watch.nothing_waits`, `watch.its_settings`, `watch.swipe_settings`, `watch.settings_of`,
  `watch.halt_this`, `watch.resume_on_phone`, `watch.halt_pick_title`, `watch.all_your_tafs`, `watch.halt_now_count` (a count)
  and `watch.halt_all_q`, in all 8 languages; the rest are the phone's (`card.its_card`,
  `chat.waiting_for_you`, `halt.explain.halted`, `halt.explain.running_one`, `halt.explain.running_all`, `halt.now`,
  `taf.halt.title`). Nothing new is asked of the phone.

**Step (vi): a held call, a calendar day, Account and Sign out on this watch** (`AccountScreens.kt`, `WatchModel.readCalendar`,
`readAccount`, `signOutHere`, `AccountModelTest`, `AccountScreensTest`). Each opens over the pages (`Over`); back or Close returns
to them:
- **A held call:** the Inbox lists each held call in a line (its taf, what it wants, the amount); a tap opens it whole, as the
  phone's Needs you words it: its taf, what it wants, KIFF's amount and reason, and "Nothing is sent until you approve." It's
  drawn from Needs you's read as it stands, so a call answered meanwhile closes. **Refuse** only where Needs you's read says the
  wrist may (`refusable`), through v1's path: from an unlocked watch with a screen lock, signed by the phone. **Approve on your
  phone** opens Needs you there (`tafs://open/needs-you`) and shows "Check your phone" with OK, which goes back to the Inbox and
  reads it again. Approving is never on the watch. The phone opens Needs you's list, not the one call (`AlertPayload.openedFromWatch`
  knows only `needs-you`), so the line says "Approve the call there, in Needs you." and not "on this call". Needs you is
  named as a place, never the sentence's subject: in German and Portuguese the tab's names ("Braucht dich", "Precisa de si") read as
  sentences of their own.
- **A calendar day:** "Today's calendar", at the foot of the Tafs page (and of Brief, where the brief is on), reads the
  `calendar` read for today in the account's zone: tafs cloud's line for the day (in red when the account is halted), then each
  event in tafs cloud's order with its time, its taf, its words and "×3" when it happens more than once. **Previous day** and
  **Next day** read the day before or after the one shown; the title is Today only for the day the phone answered as today, else
  the date in the watch's language. It's in memory only and forgotten on Close.
- **Account**, read from the phone (`account`) each time the page is shown: Signed in (the email and the account's name, the
  name only when it isn't the email itself, as a personal account's is: the phone's `WatchRelay.account` leaves it out), Plan
  (the plan's line as the phone's Account shows it), the watch's language, its version, **Open on phone**, **Sign out** and the
  trust line. With the phone out of reach it says so, with Try again, and Sign out still works: it's the watch's own.
- **Sign out,** asked once more ("Sign out on this watch?", "Your phone stays signed in. This watch forgets your tafs, chats and
  inbox."), is on this watch alone: nothing is sent to the phone. The watch forgets everything it holds: what it showed, the asks
  and the results opened, a review and its recording (every recording is swept), the message kept for later, the tile's count,
  the calendar and Account, and its own result notifications. It keeps one flag in its private preferences (`tafs.sign_in`,
  `PreferencesWatchSignIn`) and shows only "Signed out on this watch. Your phone stays signed in." with **Sign in with your
  phone**, across restarts, until the person taps it. Meanwhile it reads and sends nothing (no read, ask, Refuse or Halt, the
  tile's Ask tafs included) and shows no result notification. Every return of the app to the front reads that flag first
  (`WatchModel.reload`), so a sign-out from one copy of the app holds in another opened earlier from the tile or a notification.
- **Signing in again needs the phone's Allow** (0.4.10, row 18). A tap on the watch alone never signs it in: **Ask your phone to
  sign this watch in** (`watch.ask_phone_sign_in`) sends `sign-in-ask` with a one-time id and shows "Waiting for your phone…".
  The phone asks its person, inside the app and so behind its lock, "Sign this watch in as you?" with **Allow** and **Deny**
  (`AppModel.askWatchSignIn`; a notification on the Needs you channel opens it, never answers it). The answer goes back as
  `kept/sign-in` (`{put_at, ask, allowed, account_mark}`), and the watch takes it only from the paired phone, connected now, for
  the ask it's waiting on, within 10 minutes (`SIGN_IN_ASK_MS`). Allow: the flag goes, and the watch starts empty and reads fresh.
  Deny: "Not signed in. This watch stays signed out." The phone not reached: the link's own line, and nothing waits.
  - **An Allow counts only with the phone's account mark** (after 0.4.10, as on the Apple Watch, tafs#2132). Without a valid
    mark it signs nothing in: the ask is spent, and the watch says it couldn't talk to the phone. The mark is heard as a checked
    reply's is (`WatchModel.hearMark`; `KeptResults.signInAnswer` with the app closed): another sign-in's wipes everything kept
    first and becomes the one held; the same one wipes nothing.
  - **The phone keeps the ask until it's answered** (after Android 147): the relay may take it in a process the system ends
    before the person opens tafs, so its id and time are kept in the app's private preferences (`PreferencesWatchSignInKeep`,
    `tafs.watch-sign-in`) and asked again when the model starts. Answered, ten minutes old, or the phone signed out, it goes.
  - **A phone from before the ask** (tafs before Android 147) answers `sign-in-ask` as a path it doesn't serve
    (`Refused(UNKNOWN_PATH)`): the watch says "Update tafs on your phone, then try again." (`watch.phone_update_app`) instead of
    the link's line, and nothing waits.
- **Left out:** "Alerts on this watch". The watch's own notifications are only an ask's result; Needs you's alerts are the
  phone's, which Wear OS bridges, and the watch app doesn't switch them today. A switch with that name would leave those on, so
  it waits until it can switch both.
- **Words:** `watch.check_phone_title`, `watch.check_phone_sub`,
  `watch.nothing_sent_until`, `watch.calendar_today`, `watch.signed_in`, `watch.sign_out_q`, `watch.sign_out_sub` and
  `watch.signed_out_here` are new, in all 8 languages; the rest are the phone's (`common.ok`,
  `calendar.today`, `calendar.previous_day`, `calendar.next_day`, `calendar.reading`, `calendar.times`, `settings.plan`,
  `settings.version`, `settings.language_title`, `settings.sign_out`, `sign_in.with_phone`).

**Back** (`BackHandler`, `WatchBackTest`): the system's back gesture, a swipe from the left edge, closes what's drawn over the
pages, through the same action as its own Cancel or Close, and never the app. The menu and Quick reply close (nothing picked);
Choose which to halt goes from the question to the choice, then to the menu (`cancelPick`); a taf's page goes from Halt this
taf's question to its settings, from its settings to its page, then to the pages; a held call, the hand-off, the calendar
(`closeCalendar`) and Sign out's question close, nothing answered or signed out; a result's card closes; on the microphone's
screens (Ready, recording, the review, and v1's after them) back is Cancel (`closeVoice`), so the review's recording is erased as
it's left. While the words are being sent, or a Halt is, back is taken and does nothing: the phone's answer is shown when it
comes. On the pages themselves back is the system's own, and leaves the app.

**Colour** (W7, the owner's Galaxy Watch 5 test: "every button is purple"): colour by meaning, from the watch's one palette,
`Look` (`Look.kt`), and only where it means something. **Send and the person's own words** are orange (`Look.send`): the
microphone, the words as they're heard and on the review, a message kept for later, Send, Retry and Reply; in Coach's
conversation, the person's bubble is on `Look.mineGround`. **Coach** is blue (`Look.coach`; its bubble on `Look.coachGround`): an ask at work and its turning ring on Sent, an answer's taf and Hear, an answer in the Inbox and its unread dot,
the answer's words in `Look.onCoachGround`. **Held, waits for you** is amber (`Look.held`): Needs you, a held call and its
reason, Approve on your phone, "1 needs you" on a taf's page, the mark on Not sure it arrived. **Done and sent** is green
(`Look.done`): the check on Sent, and the dot of an ask ready (v1). **Delete, halt, refuse and sign out** are red
(`Look.danger`): a halted taf's state, the switches of Choose which to halt, and Halt now, Halt this taf and Sign out asked again
as red buttons; the review's ✕, the menu's Halt, Refuse, Delete on a kept message and Account's Sign out as grey ones with red
words or a red mark. Every other button is grey (`Look.neutral`, words in `Look.onNeutral`; `Look.raised` on a card). Words on orange, amber, green and red are dark,
for contrast. The theme (`WatchTheme`, `WatchColors`) is Wear Material3's with primary `Look.send`, its containers
`Look.neutral` and error `Look.danger`, so nothing is Material's default purple (`WatchColoursTest`). Recording keeps mockup
v2.1's red (`Look.recording`) and Start the brand's colours.

**Screenshots** (`WearV2Screenshots`): v2's screens for review, not for Play, drawn through `WatchPages` (the switch stays off) in
the watch's theme, in English with the sample tafs (Late parcels, Support replies, Lead follow-up), at the Galaxy Watch 5's two
sizes, 40 mm (396 × 396 px) and 44 mm (450 × 450 px), as xhdpi round faces of 198 and 225 dp: Coach, the Inbox with an unread
line, Tafs, a taf's page, its settings, Choose which to halt, a held call, the calendar day, Account, the review with a long
transcript (its actions pinned at the foot), Recording, Sent while Coach works, an answer's card, Halt asked once more, a taf's
chat with its send bar, Not sure it arrived with ↻, and Type and Quick reply under their icons in English and German. 36
images, into `android/play/wear-screenshots-v2/<40mm|44mm>/`, only when asked, so the store screenshots stay as
they are; otherwise each screen is still drawn:

```bash
cd android && ./gradlew :wear:testDebugUnitTest --tests 'bot.tafs.wear.WearV2Screenshots' -PwearScreenshots
```

## Talk from the wrist

A call to a taf from the watch, phone near (design/watch-talk-mockup, frames 4, 5, 9 and 10), as the Apple Watch's. It's **on**
from Android 187: `WatchLink.TALK` (`watchlink`) is `true`, since the voice impact assessment's flow 5 names the watch. Turned
off, the watch draws no Talk and the phone starts no call for a watch, whatever the watch asks (`WatchTalkLinkTest`,
`WatchTalkPhoneTest`, `WatchTalkTest`).

- **What it plays:** the taf's voice as media speech (`AndroidVoiceAudio`'s `mediaPlayback`: `USAGE_MEDIA`, outside call mode), not through the watch's call path, which is band-limited and sounded boxed on its speaker. The watch has no echo canceller (`processed` 0), so its echo is held by `EchoGate` either way. The phone keeps the call path (`WatchPlaybackTest`).
- **Its voice:** the watch's mic is raised toward a speech level before it goes to the relay (`AndroidVoiceAudio`'s
  `micLift`, docs/voice.md), for a voice that reached the relay too quietly to start a turn at arm's length (a peak near 3,000 of 32,767).
- **Where:** Talk on a taf's page, under its name and state, with the Calling face (`mascot_calling`, the phone's approved still,
  byte for byte), never on a halted taf.
- **Talk first** (design/watch-talk-mockup, frames 0 to 0e; the owner's option B, 13 Dec): the first screen opens on the pinned
  tafs, up to four in the order they were pinned, each one tap from a call, above Ask Coach. With none pinned, the two tafs called
  last from this watch show under "Talked to lately", with "To keep a taf here, tap Pin on its page."; with neither, the screen is
  as before. A pinned taf that's gone or halted isn't drawn. Locked, or with no screen lock, no taf's name shows, only "Unlock to
  talk". **Pin** and **Unpin** sit under Talk on a taf's page; a fifth pin isn't offered. The pins and the last calls are taf ids
  only, kept on this watch alone (`PinnedTafs`, never on the phone or tafs cloud), and cleared at sign-out, on the watch or the phone, with the app open or closed (`TalkTile.forgetAccount`; `PinnedTafsTest`,
  `TalkFirstTest`).
- **The Talk tile** (`TalkTileService`, `TalkTile.kt`): the same rows as Talk first, up to four, each a tap from its call, under
  "Talk". Its names are kept encrypted (`watch-talk-tile.bin`, AES-GCM under the watch's Keystore key, as the count and the Inbox
  are): each taf's id and name only, written only while the watch has a screen lock and is unlocked. They're forgotten, and the tile
  is drawn again in the same step, when the screen goes off on a locked watch (`WatchApplication`'s screen-off receiver,
  `TalkTileService.locked`; an app can't hear the lock itself, whose listener is for system apps alone), when
  a tile is asked for while it's locked or has no screen lock, and at sign-out on the watch or the phone. Locked, the tile shows tafs's name and "Unlock to
  talk"; unlocked with nothing pinned or called, tafs's name. A tap opens the app, which calls only after checking again that the
  watch is unlocked and the taf is still this account's and not halted (`TalkTile.mayCall`); otherwise the app opens as it is.
  Each tap carries a one-time token kept with the names (random, encrypted, written only unlocked), which the app claims before any
  call (`TalkTileNames.claim`, compared in constant time) and then changes: another app's intent naming a taf has no token, so it
  only opens the app, and the same tap never calls twice.
  A watch that locks after its screen goes off (off the wrist, a grace period), or whose app Android has ended, clears them at
  the next tile request, which checks the lock itself; and the drawn names end 2 minutes after they were drawn whatever happens,
  the tile asking to be drawn again as often, so an unlocked watch shows them again. `TalkTileTest` pins it.
- **How a call starts:** Talk asks for the microphone first, so the phone never starts a call the watch can't carry. Then the
  watch asks the phone (`voice-start`, the phone's taf id, under the account mark; a start without the phone's own mark is
  answered signed out). The phone starts the call with its own session and language (`VoiceCalls.startForWatch`), as its own
  Talk does: tafs cloud checks the switch, consent A, the taf, the minutes and that no other call is open. The phone opens
  nothing itself, and answers `voice_call` with only `call`, `url`, `ticket`, `voice_session` and `max_seconds`. A start is an
  act: never retried (`PhoneRoute.isRead`). It goes only to a phone that is near (the Data Layer's `isNearby`, looked up at that
  moment, `PhoneRoute.needsNear`), never to one reached through the cloud's relay of the link, so the call's ticket and session
  never leave the watch and the phone's direct link. With no phone near, nothing is sent and the watch says "Your phone isn't
  in reach. Bring it closer, then try again." (DPIA 5 amendment 1, section 2a). The phone holds the same line on its side: it
  starts a call only for a watch that is near it (`isNearby` for the node the start came from, read by `WearRelayService`), and
  a start from any other answers Open on phone with nothing started (`aStartFromAWatchThatIsntNearStartsNothing`).
- **A call that can't start for want of consent A:** tafs cloud answers the phone's start with `consent_a`, and the phone tells the
  watch where it's given: `failed` carries `open: "account/voice"` (an app/routes.json route, set from that code alone, never from
  words). The call screen then offers "Open on phone", which opens Account's Voice on the phone and its consent sheet once its
  read is in (`WatchTalkPhoneTest`, `WatchTalkTest`, `WatchTalkLinkTest`). A watch from before it ignores the field.
- **The call:** the watch dials tafs cloud's relay itself, on its own Wi-Fi or mobile data or through the phone's, with the
  phone's own call session (`:voice`: `VoiceSession`, `OkHttpVoiceDialer`, `AndroidVoiceAudio`). Its screen shows the taf's
  name, the Calling face, what the call is doing in the phone's words for it, where the voice goes ("Your voice goes through
  tafs cloud to Microsoft Azure in the EU.", `watch.talk_line`, true on both routes), and End.
- **What can't start, and why:** tafs cloud's own line as the phone passed it on (no minutes, consent A not given, another call
  open), the microphone refused, sign in on your phone, update your phone, or why the phone couldn't be reached. Nothing is
  recorded.
- **Its end:** End, Back, leaving the screen or a sign-out hangs up; an End while the phone is asked never opens the call it
  started. A withdrawal of consent A ends the account's open call in tafs cloud, and the relay ends it at its next check,
  whichever device carries it.
- **What the watch keeps:** nothing. The ticket and the call's session live in memory, in the call, and go at its end; nothing
  of it is written down or logged.
- **The watch's own connection:** the Wear app now has `INTERNET`, for the relay alone. Everything else still goes through the
  phone.
- **Not built yet:** the watch's own sign-in for calls with the phone away, a pinned taf on the watch face (the complication is still Ask), a Pinned page to reorder them, the
  route line ("On the watch's Wi-Fi") and "Tell me when I can call".

## The sample on the watch (0.4.16)

While the phone shows the sample (signed out, browsing the sample tafs), the watch shows it too, so a reviewer who doesn't sign
in can reach what the listing shows for the watch. Built from the validated frames (`design/wear-review-ready-mockup` in the
team's design repository), with three rules so the sample never acts on an account and never stays after a sign-in:

- **The phone answers five reads from the sample, and nothing else** (`WatchRelay.answerForWatch`): Needs you, the tafs, the
  brief, a taf's page and Account, each read from the sample's own state. Every id in them is `sample:`-prefixed
  (`WatchLink.SAMPLE_PREFIX`), and the answer carries `sample: true` (`WatchLink.SAMPLE_KEY`) and never an account mark. Every
  other request in the sample, each act among them, is answered signed out and nothing is done.
- **A request naming a sample id is never acted on, whatever the phone shows** (`WatchLink.namesSample`, checked first in
  `WatchRelay.answer`): signed in included, with or without a mark, it's answered signed out (or refused by the link itself,
  for an id a field doesn't take), and nothing reaches tafs cloud or KIFF. A watch still drawing the sample after the phone
  signed in holds no mark, so this is what stops an act from it.
- **On the watch, a sample answer is a sign-out first** (`WatchModel.heard`): everything of an account goes and the mark with
  it, then the sample is drawn. Nothing of it is kept: no cache, Inbox, kept message, thread or tile (`WatchModel.keeps`).
  The first answer of an account afterwards is a first mark, which wipes again, so nothing of the sample stands after
  sign-in, and a restart in the sample draws nothing from storage.
- **In the sample, only its reads leave the watch** (`WatchModel.ask`): every act (Refuse, Halt, Ask, Coach, Talk), a chat, the
  calendar and an Inbox mark stays on the watch and says "Sign in to tafs on your phone first." (`watch.sign_in_on_phone`), with
  Open on phone opening tafs there.
- **Every page says "Sample"** (`watch.sample_tag`, `sampleTag()`) while the phone answers from it.
- **The first screens with no tafs to answer:** with no phone near, the watch first says "tafs on this watch needs tafs on your
  phone." (`watch.needs_phone_tafs`), then why, then Try again. With a phone that has no tafs, Open on phone opens tafs's Play
  page there (`WatchActivity.PLAY_PAGE`, a target fixed on the watch, never one from a reply).
- **An older watch** (0.4.15 or before) paired with a phone in the sample doesn't know `sample` and draws it untagged. It can't act on
  it: any act naming a sample id is refused on the phone.

Tests: `WatchLinkTest` (the key and the prefix), `WatchSampleTest` on the phone (the five reads, every act signed out in the sample,
a signed-in phone refusing any request naming a sample id), and `WatchSampleTest` and `WatchSampleScreensTest` on the watch (the wipe,
nothing kept, sample then sign-in, a restart, acts staying on the watch, the tag, both first screens).

## Versions

The watch shares the phone's package, and Play needs every `versionCode` on the listing to be unique across the phone's and
the watch's builds. The phone counts up by one from 1 (docs/android-app.md, Versions). **The watch has its own band: it
counts up by one from 400,000,001** (`android/wear/build.gradle.kts`), so the two never meet. Its `versionName` is its own
(`0.x` until it's on Play).

**400,000,020 (0.4.15)** opens on the pinned tafs (Talk first), adds the Talk tile, plays the taf's voice as media speech
(clearer on the watch's speaker), and plays the call's own tone and typing. It ships with the phone's Android 189 (1.89.0), to
`wear:internal` first. Its notes lead with Talk first and the tile.
Play's review rejected it for production on 14 Dec (Wear app quality: the reviewer couldn't reach what the listing shows
for the watch). A phone showing the sample answers the watch `signed_out`, as 0.4.12's does, so a reviewer who doesn't sign in
sees none of the listing's watch screens. On 14 Dec, the listing's two Wear bullets (the tile, and Ask tafs on the
watch face) come out of every `listing/<locale>/full_description.txt` while the phone's 1.90.0 is sent again without the
watch, though both are true of the live 0.4.12. They go back with 0.4.16, the build that shows the watch the sample.
On 17 Dec, Play rejected the phone's resubmission for the opposite reason: a Wear app's listing must name its tile and
its complication, and the description named neither, though production's 0.4.12 has both. The two bullets go back in every
`listing/<locale>/full_description.txt`, and the languages written in docs/store-listing.md get the complication line beside
their tile line. The Talk tile isn't named: it first ships in 0.4.15, and the build in production is 0.4.12.

**400,000,021 (0.4.16)** shows the watch the phone's sample, tagged "Sample", read only, and says what tafs on the watch needs
on its first screens (The sample on the watch, above). It ships with the phone's Android 193 (1.93.0).
The Wear OS screenshots stay on the listing, since Play won't save one with the Wear OS form factor and no Wear
screenshots (its 403 "Cannot opt-in to Android Wear without screenshots" at the commit, 14 Dec). The send carries the
repository's five frames per language (`android/play/wear-screenshots/`), 0.4.12's own screens, in place of the eight
uploaded by hand before (docs/android-app.md, "The listing's images and text").

**400,000,019 (0.4.14)** hears the wearer at arm's length: the call's microphone gets the phone's automatic gain and a lift
(`micLift`), as `CallAudioTest` holds. It ships with the phone's Android 188 (1.88.0), to `wear:internal` first. Its notes
lead with that; the other lines are 0.4.13's, all still true.

**400,000,018 (0.4.13)** turns Talk from the wrist on (Talk from the wrist, above), with the phone's own check that a call
starts only for a watch near it. It ships with the phone's Android 187 (1.87.0), to `wear:internal` first. Its notes lead with
Talk; the other lines are 0.4.12's, all still true.

**400,000,017 (0.4.12)** answers Play's round-screen rejection of 0.4.0 (26 Nov, Wear app quality) in full: lists 8 % in
from the sides, an Inbox line's Dismiss in its own row, and the screenshot test holding the face's sides and top at the default
font on 192, 198 and 225 dp ("Every screen that scrolls…" below), with Khmer's Western digits. Its notes are 0.4.11's, all still
true. For Play's production review with the listing's tile line.

**400,000,006 (0.4.1)** is the owner's Watch Coach build (the mockup approved 19 Nov): W2 (Sent stays until the answer), W3
(the answer you can't miss), W4 (Ask Coach as one conversation), W7 (colour by meaning), W8 and W9 (round screens, Send at the
foot), the crown on the answer, no amount in the alert, TalkBack's "Coach: …" and the page back on the microphone after a
send. No recording kept (`KEEP_AUDIO` off), as 0.4.0. It goes to `wear:internal` only, for the owner's test, and is promoted
to production only **after 0.4.0's review passes**, so the review isn't restarted.

**400,000,013 (0.4.8)** is the owner's eight calls after their Galaxy Watch 5 test (kiff/tafs#2021): the chats kept on the
watch and opened at once, answers pushed through the phone with the app closed, a taf's chat that sends from the watch, Read
more, and no manual Try again. It turns `KEEP_THREADS` on in every release build, now that the Privacy page's line for watch
threads is live. To `wear:internal` on merge, with its notes in the listing's 11 languages; with it, the phone's Android 143
(1.49.0) carries the phone's side.

**400,000,012 (0.4.7)** closes a gap found live in 0.4.6: a message kept for later is deleted, unsent, once the watch has no
screen lock, checked when the app starts, opens or is put away (`WatchModel.checkLock`, #1943), as the Inbox's lines are. A
watch that's only locked keeps it. To `wear:internal` on merge, with its notes in the listing's 11 languages; the Privacy
page's Wear OS item says the same from this version on.

**400,000,011 (0.4.6)** brings the watch to main's code for the owner's second Galaxy Watch pass: the Inbox's read and
dismissed in step across the person's watches (row 21, #1892), Hindi, Urdu and Turkmen (#1842, #1843, #1841), and the line
for a phone that can't reach tafs cloud (#1896). No timing readout, no recording kept. To `wear:internal` on merge, with its
notes in the listing's 11 languages; production waits on 0.4.0's review, as before.

**400,000,010 (0.4.5)** is a production build again: no timing readout, no recording kept. It carries every language the
phone ships (Japanese, Brazilian Portuguese and the Baltic and batch 2 languages, #1688; Turkish, Indonesian, Vietnamese,
Thai and Traditional Chinese, #1700), values set apart in a right-to-left
line as on the phone (#1696), the watch saying why when the phone gives no answer (#1644), and opening at once on what it kept
(#1594). It goes with Android 132, to `wear:internal` on merge once 128's production review is published, and then to
production with the phone.

**400,000,009 (0.4.4-timing)** is the measuring build for row 44 (D0): its `-timing` name draws the link's line (lookup,
reply, bytes, or why it failed; "Measuring the link", above), with no recording kept (`KEEP_AUDIO` off). For the owner's 10
minutes on the Galaxy Watch, each screen opened twice near the phone. To `wear:internal` only; never promoted to production,
whose next raise has a plain name.

**400,000,008 (0.4.3)** adds Ask tafs on the watch face (the complication, #1570) and Korean (#1572), and no hidden
direction character from a server reaches the watch (#1549). To `wear:internal` on merge, with its notes in the 8
languages and Korean (ko-KR, the listing's language since 20 Nov).

**400,000,007 (0.4.2)** turns chatting with a taf on (`WATCH_TAF_CHAT`, the owner's picks 1A, 2A and Read more), with
a taf's message never kept for later (#1515), for the owner's tap-to-text timing on the Galaxy Watch. tafs cloud's switch
stays per account. To `wear:internal` on merge, with its notes in 8 languages.

**400,000,005 (0.4.0)** is v2 for Play's review, the owner's direction after the Galaxy Watch 5 test: v2 on, with no timing
or probe line and no recording (`KEEP_AUDIO` off), from the same code as the test build. It needs the phone at Android 123 or
later. It goes to `wear:internal` on merge, as every raise does; the owner sends it to review from Play's console, after the
privacy text that describes v2 is live.

**400,000,004 (0.4.0-test)** is v2's test build for the owner's Galaxy Watch 5: its `-test` name turns on v2 (`WATCH_V2`) and
the timing readout, with the Play/Pause probe line on the review. It needs the phone at Android 123 or later, the first with the
relay for v2's reads (`taf`, `calendar`, `account`). Never promoted to production.

**400,000,003 (0.3.0-test)** is Ask tafs's test build for a real watch: its `-test` name turns on the timing readout on a
result's card, so the build a merge raising it starts has it, and it's never promoted to production. Production gets its own
raise with a plain name (0.3.0), which never shows the readout.

**400,000,002 (0.2.0)** carries the all-clear. Its notes are the watch's first in production, since Play shows only the latest
release's, so they describe the whole watch app, with Wear OS's own word for a tile in each language (Ansicht, carte,
tarjeta, scheda, mosaico, tegel, karta).

**Releases to Play** (`android.yml`'s `wear-release` job), as the phone's, on their own:
- **When:** by hand from main (Run workflow, form `wear`, with `release` on), or on a merge to main that raises the watch's `versionCode` (the `version`
  job compares the phone's and the watch's each on their own), once `test` passed, which runs the watch's tests.
- **The bundle:** `:wear:bundleRelease`, signed with the phone's upload key (GitHub's `ANDROID_UPLOAD_KEY`, else Secrets Manager's copy), in the `android-release`
  environment. The Data Layer joins the two apps only when Play signs both with one key, and Play's app signing re-signs
  every upload with the listing's key. It isn't kept as a run artifact: the repository is public, so Play holds the only copy.
- **To Play:** once the repository variable `WEAR_UPLOAD` is `on`, `play_internal.py --wear --upload` sends it to the Wear
  OS internal track, `wear:internal`, and no other: one edit, the bundle, the track's release with its notes, committed.
  The sign-in is the phone's (workload identity federation). A bundle Play reads as another `versionCode` commits nothing.
- **Release notes:** `android/play/release-notes/<versionCode>/<locale>.txt`, in the same languages as the phone's (Korean since 0.4.2), the watch's codes
  being in their own band. `test` checks the watch's current ones (`play_internal.py --wear --check`).
- **Before `WEAR_UPLOAD` goes on:** Play takes a watch bundle only once the listing has the Wear OS form factor (Play
  Console › Test and release › Advanced settings › Form factors), which is a store-listing change and the owner's.

**The store screenshots** (`WearStoreScreenshots`): the watch's real screens, drawn on the JVM (Robolectric and Roborazzi,
test-only) in each of the 8 languages, round, 450 × 450 px (Play's Wear OS rules: square, at least 384 px, the app's own UI with
no frame or caption). They're filled with the phone app's own sample tafs and words (`app/strings/<lang>/sample.json`,
`taf.json`) and the watch's own strings, with nothing drawn over them, and written as opaque RGB PNGs, since Play takes no alpha
(`opaqueForPlay`). The amount is written as the phone sends it (`Money.formatted`: a whole amount has no cents). The day's line,
its events and the voice ask have no key in app/strings (tafs cloud and the person say them), so they're the test's own
per-language fixture, written for the listing in each language. Five per language, telling the listing's story in what the watch does, into
`android/play/wear-screenshots/<locale>/`:
- `1-held-call`: a held reship on the wrist, its taf, what it wants and its amount;
- `2-check-your-phone`: after Approve on your phone. The watch never approves: the phone's key signs the yes;
- `3-today`: the day's list, each taf's next step at its time;
- `4-voice-ask`: an ask as it's heard;
- `5-sent`: sent, with its taf at work.

They're redrawn only when asked:

```bash
cd android && ./gradlew :wear:testDebugUnitTest --tests 'bot.tafs.wear.WearStoreScreenshots' -PwearScreenshots
```

Otherwise the same tests still draw every screen, without writing a file, so a screen that no longer draws fails CI.

## Measuring the link (internal builds only)

A **timing build** (a `versionName` ending in `-timing`, or `-test`, `TAFS_WATCH_TIMING=1`, `-PwatchTiming`) draws one faint line above
the page dots: the last ask to the phone as the watch measured it (`LinkTrace`, recorded by `DataLayerPhone`). For example,
"tafs 0.4s + 1.9s · 3.2 kB" is the time to find the phone, then from sending to the reply, then the reply's size. A failure
reads "tafs ✕ no phone (0.1s)", "✕ timeout" or "✕ error: …", so "your phone isn't reachable" can be told apart: no phone
found by the capability lookup, the 10 s passing, or the Data Layer's own error. A failure keeps the split: "✕ timeout
(0.2s + 9.8s)" found the phone and waited on its reply, "✕ timeout (10.0s)" never found it. An ask cut short because its
screen closed reads "✕ cancelled", not a timeout. It holds no words of a reply, only its size,
and a `-timing` build keeps no recording (only `-test` does). Production never draws it.

**What the phone sends, by page** (`WatchPayloadAuditTest`, on the full sample, 20 Nov): Needs you 405 B (count, words, each
call's taf, what it wants, its reason, refusable, its hold id); Tafs 709 B (each taf's id, name, state, halted); about 1.1 kB
for every page at once. Each reply has a budget the test holds. So the slowness the owner saw isn't the bytes: it's the round
trips and the phone's own reads, which the line above measures.

**Reaching the phone** (`PhoneRoute`, `PhoneRouteTest`), so a phone that's there isn't called unreachable: the phone the
watch reached last is asked directly, with no capability lookup first; no phone found (common in the first seconds after the
app starts) is looked for once more after half a second; and a read whose send failed goes once more to a phone found afresh.
A write (Refuse, Halt, an ask, a Coach message) is never sent twice, since a failed send may still have arrived. All of it
stays inside the same 10 s. A timing build's line marks a second try with ↻ ("tafs 0.0s + 1.2s · 709 B ↻", "✕ no phone ↻").

**Each failure says which** (`LinkFailure`, as the Apple Watch's `PhoneFailure`, tafs#1632, in the same lines), never "not in
reach" for all of them. The four lines are:
- "Your phone isn't in reach. Bring it closer, then try again." when no phone is found, or the Data Layer says it isn't
  connected (`TARGET_NODE_NOT_CONNECTED`).
- "Your phone didn't answer in time. Try again." when the 10 s ran out.
- "tafs isn't on your phone. Install it there, then try again." only when a phone is paired and connected and none ever
  offered tafs's capability (`FILTER_ALL`, `noPhone`). The first seconds after start, before the capability shows, read as not
  in reach, never as tafs missing.
- "Couldn't talk to your phone. Try again." for any other failure of the link (`failureOf`).

Every screen that says the phone gave no answer shows its own reason (`Asked.Unreachable.why`), with Try again
(`WatchModelTest`, `AccountScreensTest`).

**A held call reaches the wrist with the phone's app in the background.** A held call's alert, or its answer (a push with a
`hold_id`, `AlertPayload.heldCall`), starts a job (`WatchResultsWork.needsYou`) that restores the session if it must, reads Needs
you again and keeps `kept/needs-you` for the watch (`WatchResults.needsYou`), so the watch's Inbox line, tile and alert follow
the phone's alert with no app open. Before, only an open app's read did (finding 2, `HeldPushWatchTest`). A watch that hasn't
used tafs in this sign-in is never told, and nothing is put when Needs you hasn't changed.

**Following a held call in logcat** (`HeldLog`, tag `tafs.held`, every build from Android 148 and Wear 0.4.11), so a held call that never shows on the wrist can
be traced on a Play-signed pair with `adb logcat -s tafs.held`. Each step writes one line with counts and seconds only, never a
taf's name, what it wants, an amount, a reason, an id or the account mark:
- the phone: what it put as `kept/needs-you` (the count, the number of calls, each hold's seconds left, whether a mark went),
  or why it put nothing (signed out, nothing read yet, the watch not served in this sign-in); a put that failed, by its error's
  name; its answer to the watch's Needs you; and its answer to the watch's brief, with how many held calls the brief names;
- the watch: each `kept/needs-you` heard, the mark's standing against the one held (`same`, `other`, `phone-none`,
  `watch-none`) and whether it was taken; what it kept with the app closed (the live calls, whether unlocked, how many new);
  and, open, what the app took (signed out here, the mark heard, a read on screen).

`HeldLogTest` holds the line's shape and that it carries none of the words above.

## How the watch talks to KIFF and tafs cloud: through the phone

The watch holds **no keys, no session and no KIFF client**. It sends the phone a request over the Data Layer, the phone
reads or signs with its own session and keys, and the watch draws the answer in the phone's words. A lost watch can read
and stop things, never approve. The one exception is a call from the wrist (Talk, below): for that call only, the
watch holds in memory the call's own ticket and voice session the phone started it with, never the phone's session or keys.

The watch may ask nineteen things (`WatchRequest`), each a path under `/tafs/watch/v1/`:

| Path | What the phone does |
| --- | --- |
| `needs-you` | Reads Needs you: tafs cloud's count and its words, and each held call (its taf, what it wants, KIFF's amount, the reason) |
| `tafs` | Reads each taf's state in one line, with the account's time zone (`zone`), which the watch's chat times and days are in |
| `refuse` | Refuses one held call, by `hold_id` |
| `halt` | Halts one taf (`taf_id`), or every taf (`all: true`, in so many words: a body without its taf is never every taf) |
| `coach` | Sends Coach a message as text (a watch from before Ask tafs; this one never sends it) |
| `ask` | Ask tafs: `client_id`, `text`, `reply_to`, and `taf_id` to chat with a taf; signed with the device key and sent to tafs cloud, which answers its receipt |
| `asks` | Reads the watch's asks as tafs cloud has them, updated after `since` (or in the last day) |
| `brief` | Reads Your brief as the phone shows it, or says there's none (`no_brief`); asked only with the watch's switch on (below) |
| `taf` | One taf's page (Wear v2), by `taf_id`: its state and job, each Card's title, face (figure and line) and rules as the phone's Card tab draws them, and how many of its calls wait on the person (`taf`); read again within the same floor as Needs you |
| `calendar` | A calendar day (Wear v2), `day` as `YYYY-MM-DD` or today in the account's zone: tafs cloud's `GET /v1/calendar` for that day alone, its line and that day's events in time order with each taf's name (`calendar`); the phone's own calendar screen keeps its read |
| `account` | Who is signed in, the account's name and the plan's line as Account shows it (`account`) |
| `transcribe` | Turns the recording the watch just sent over its channel (`voice/{id}`) into text with the phone's **on-device** recognizer, in the app's language, and deletes it: `transcribed` with the text, or `no_offline_speech` (below, "When the watch's recognizer gives up") |
| `inbox-marks` | The Inbox's lines read and dismissed on any of the person's watches (row 21), by id alone: tafs cloud's `GET /v1/watch/inbox` with the phone's session (`inbox_marks`, a dismissed id never also read) |
| `inbox-mark` | Marks Inbox lines `read` or `dismissed`, 1 to 100 ids in all of `A-Za-z0-9_-`, checked on both ends as tafs cloud checks them: `POST /v1/watch/inbox`, answering the marks as they stand. Ids only and nothing signed: a mark changes no one's power |
| `taf-chat` | The last turns of the person's own chat with one taf (`taf_id`), as the phone shows them: read only, kept nowhere on the watch |
| `ask-full` | Read more on a taf's answer: the whole answer to the watch's ask `ask_id`, read from tafs cloud only on the tap, shown and never kept |
| `line-full` | Read more on a cut line of a taf's chat: the taf and the message's own id, answered whole, shown and never kept |
| `sign-in-ask` | Sign in again, from a watch signed out on itself: the phone asks its person "Sign this watch in as you?" behind its own lock; the request alone signs nothing in |
| `voice-start` | Talk from the wrist (below): starts a call to the phone's taf `taf_id` with the phone's own session, under the account mark, and answers that call's ticket alone (`voice_call`) |

**Delivery: kept and pushed** (`WatchResults`, `WatchResultsWork`, `KeptResults`, `AskResultService`, `WatchModel.start`;
`WatchKeptTest`, `WatchKeptPhoneTest`). The watch opens on what it keeps and is told what changed; the phone is never a wait:
- **Pushed.** tafs cloud's silent push to the phone, `watch_ask` with an ask's id or `watch_inbox` (the Inbox's marks
  changed), starts an expedited WorkManager job (`WatchResultsWork`, one chain per ask, outside Firebase's few seconds), which
  restores the phone's session if it must, reads the ask (`GET /v1/watch/asks/{id}`) or the marks (`GET /v1/watch/inbox`) and
  puts it for the watch as an urgent Data Layer item: `kept/ask/{id}` (the ask as `asks` gives it, and when it was put) or
  `kept/inbox-marks`. A read that fails is tried again by WorkManager, three times at most. WorkManager makes its Room
  database by reflection when the app starts, so `app/proguard-rules.pro` keeps every `RoomDatabase`'s no-argument
  constructor: Room 2.6's own rule keeps only the class, R8 removed the constructor, and Android 144 closed at every launch
  (fixed in 145). Signed out, or an ask tafs cloud
  doesn't give this person: nothing is put. A message to a taf is put too: the watch takes it into that taf's chat, open or
  kept, never its Inbox.
- **The phone takes the watch's pushes, alerts on or off** (`AppModel.watchUsed`, `syncBackgroundPush`; `WatchBackgroundPushTest`).
  The first request the watch makes in a sign-in marks the phone as serving it (`tafs.watch-served`, cleared at sign-out). From
  then on a phone whose alerts are off registers with tafs cloud for background pushes only (`POST /v1/push` with
  `alerts: false`, no alert target): `taf_chat`, `watch_ask` and `watch_inbox` reach it with tafs closed, and no alert ever
  shows. Firebase delivers these data messages without the notification permission. Turning alerts off keeps this
  registration; sign-out takes it back (`DELETE /v1/push/{token}`). Before Android 146, a phone with alerts off was never
  registered, so a taf's answer to the watch waited for the watch to open tafs again (the owner's Galaxy S23, 25 Nov).
- **The taf list, as the phone's moves** (`WatchTafs`; `WatchTafsTest`). Once the watch is served, the phone puts the list the
  watch's Tafs page draws as one urgent item, `kept/tafs` (`{put_at, tafs, all_halted, zone, account_mark}`, the fields of the
  `tafs` reply), whenever it changes: a sign-in, a taf added, removed, paused, resumed or halted, a name changed. Only on a
  change, compared with the last put, never on a timer; never before the list was read, so it's never put empty. Sign-out
  drops it with the rest.
- **Held calls are pushed too** (0.4.10, rows 1, 24 and 29): `kept/needs-you` (`WatchNeedsYou`, `{put_at, count, words, calls,
  account_mark}`) whenever the phone's held calls or count change, as `kept/tafs` is. What the watch may keep, as the Privacy page
  says: the count, and per held call its taf and what it wants with the amount taken out; never KIFF's amount or the reason,
  which come from the live read when the call is opened. The watch (`HeldCalls`, `KeptResults.needsYou`) puts each call at the
  top of the Inbox and on the tile's count (and redraws the tile), alerts a call new to it in its own channel ("Held calls",
  `watch.held_channel`; a locked watch says only how many), and drops a call the phone no longer lists, as its own read now
  does. Each call carries its hold's end (`ends_at`): past it, the watch drops the call on its own clock, with no word from the
  phone (its line, its alert, which times out then, and its share of the tile's count). The end is used in memory, never
  written to the Inbox file; the tile keeps the end times beside its count, encrypted, so it can drop them with the app closed. Taken only
  under the mark held, drawn only once this open has heard it. Refuse stays behind the watch's lock, Approve
  on your phone a hand-off; a Refuse the phone can't make from here says "Not refused. Refuse it on your phone."
  (`watch.refuse_on_phone`).
- **The watch's reads answer within its 10 s** (`WatchRelay`; `WatchFastReadTest`). Holding a read, the phone answers Needs you
  and the list from it in under a second (`FRESH_WAIT_MS`, 800 ms) and the fresh read lands for the next ask, and as
  `kept/tafs`. A phone woken by the watch restores its session first, which reads tafs cloud and KIFF (15 s measured on a
  Galaxy S23): the watch waits for it at most 7 s (`FIRST_READ_WAIT_MS`), then hears "not now" and keeps what it shows, while
  the restore goes on for the next ask. Nothing read yet, or a list that couldn't be read, is "not now" too, never an empty
  list or a count of 0.
- **A taf's chat, as the phone's moves.** Once the watch has read a taf's chat (`taf-chat`), the phone keeps each change to it
  for the watch, as one item, `kept/taf-chat/{id}` (its last 30 messages, `ChatLine.KEPT`), so a chat open on the watch moves at
  once and a kept one follows. Two ways: while the phone's app runs, each change to its own thread (a message sent on the phone,
  the taf's answer as the phone follows the chat; `WatchChats`); and, the app running or not, tafs cloud's silent push
  `{kind: "background", change: "taf_chat", taf_id}` (sent to the person's own phones when their message goes in from any
  device and when the run it started answers, pauses or ends; never for Coach's chat; no words), which starts the same kind of
  job (`WatchResultsWork`, one chain per taf, `watch-taf-chat:{taf_id}`) that reads the chat (`GET /v1/tafs/{id}/conversation`)
  and puts it (`WatchResults.tafChat`). Only for a chat the watch has opened: the phone remembers those tafs by id alone, at
  most 20, across its restarts (`tafs.watch_chats`); a push for any other taf puts nothing. A tafs cloud that never sends the
  push leaves the first way only.
- **The taf chat's switch, before sending** (row 13): `GET /v1/watch/asks` answers `taf_chat: true|false` with the asks, and the
  phone passes it on (`AskList.taf_chat`). False, a taf's chat on the watch shows "Asking from your watch isn't on yet."
  (`watch.ask_not_on`) where its microphone and Type would be, before anything is recorded; a tafs cloud before the field says
  nothing, and the watch learns it from a send's 404 (`watch_taf_chat_off`, the backstop), keeping the words in Check before
  sending either way.
- **A cut answer, read whole.** An answer tafs cloud says goes on past its line (`more`, now a Coach answer cut at 140 too) has
  **Read more** under it in the thread and on its card: the whole, read through the phone (`ask-full`, tafs cloud's
  `GET /v1/watch/asks/{id}?full=1` → `text`), shows in place and is what **Hear** reads; with none, "The rest is on your
  phone." (`watch.more_on_phone`; the shared `watch.view_on_phone` isn't in app/strings yet). The phone's "Today" sheet does the
  same for a turn with `more` (`WatchDaysStore.full`). The Data Layer delivers the item when the watch is next in
  reach, its app open or not; a phone from before this sent a live message (`ask-result`), which the watch still takes.
- **Taken in on the watch.** `AskResultService` hears `DATA_CHANGED` under `/tafs/watch/v1/kept/` with the app closed too.
  With the app on screen its model takes the item at once (the thread, the Inbox, the open card), so a pushed answer shows
  while the thread is open. Closed, `KeptResults` writes it to the conversation (an ask in it) and the Inbox (an ended ask, as
  the app would), only on a watch with a screen lock, unlocked, signed in here, and posts the answer's notification on the
  `replies` channel (high importance; locked, "A result is ready" only). The watch then deletes the item, on both ends.
- **Opening.** What's kept draws at once (the conversation, the Inbox, the cache's count and tafs) with a small dot at the top
  while the phone is read behind it. A read the phone doesn't answer in time is tried again by the watch itself after 2, 4 and
  8 s (`RETRY_BACKOFF_MS`), nothing changing on screen meanwhile; only then does a small calm line say "Linking tafs. Keep your
  phone nearby and connected." over what's kept, never a screen of its own, and the watch goes on reading the phone by itself
  every 15 s while it shows, with no Try again (0.4.9; before, the line was why, with **Try again**). tafs missing from the phone
  keeps its own line. With nothing kept at all (a
  first link, a first open) the watch shows one calm screen, the tafs mark in a turning ring and "Linking tafs. Keep your
  phone nearby and connected." (`watch.linking`, `LinkingScreen`; from 0.4.10 its line waits 500 ms, `LINKING_SHOWN_AFTER_MS`,
  so a phone that confirms the sign-in sooner shows none of it), and goes on trying every 15 s behind it while the app is
  open; tafs missing from the phone says so instead. "Asking your phone…" is v1's only.
- **The phone answers in time.** A watch read that needs tafs cloud and KIFF read again (Needs you, Your brief, a taf's page,
  past the 10 s floor) runs the app's whole refresh in the app's own scope (`TafsApplication.background`) and waits for it
  at most 3 s when the phone already holds a read, 7 s when it holds none, then answers from what it holds; the read lands for
  the next ask (`WatchRelay.readAgain`, `RefreshFloor.read`, which joins one under way). Before, the phone ran the whole
  refresh (KIFF's account, the list, its held calls, activity and access, then planque, the plan, the brief, Did this happen,
  recipes and the gallery, one after another) before answering, which could pass the watch's 10 s even with tafs in front.
  A restore the watch stopped waiting for goes on in that scope too and the next ask joins it (`RestoreOnce`); one that was
  cancelled or failed is run again.

**Wear 0.4.9: what the Galaxy Watch 5 re-test changed** (25 Nov):
- **Your tafs never empties** (row 27; `WatchModel.refresh`, `retryTafs`, `tafsChanged`; `TafListTest`). A list read that misses
  (the 10 s passing) keeps the list the watch had, shown and kept: it never saves nothing over it. The open reads it again
  quietly after 2, 5 and 10 s (`TAFS_RETRY_MS`). The phone puts the list as a kept item, `kept/tafs` (`KeptTafs`: the lines
  `tafs` gives, `all_halted`, the zone, and the account mark), when its list changes (a sign-in, a taf added, removed, paused or
  halted): the open Tafs page moves at once (`KeptResults.tafs`), and with the app closed the kept list the next open draws
  (`WatchCache.saveTafs`), only under the mark held.
- **The Inbox keeps its lines across a close and reopen** (row 20; `WatchModel.reload`; `InboxReopenTest`). A reopen took the
  Inbox only from its encrypted store, so a line whose write the Keystore refused (`EncryptedText.write` is quiet on failure)
  vanished, and the page said "Nothing new". The open's own lines the store lacks now stay, and are written again; a line
  dismissed stays away; a lock or a sign-out still empties it.
- **A taf's answer lands in its chat alone** (`KeptThreads.inTafChat`, `KeptThread.sent`; `AnswerOnePlaceTest`). A taf's kept
  chat remembers the asks sent from it, by id alone, the last 30, also once the phone's lines hold their turns. The open's read
  of the asks, a kept item with the app closed and the Inbox with no lock all check it, so a taf's answer is never filed in
  the Inbox; one an older watch filed there goes at the next open. Coach's answers are unchanged.
- **The answer is followed while it's awaited** (row 13; `WatchModel.followAnswer`; `FollowAnswerTest`). While a taf's chat on
  screen shows "{taf} is answering", the watch reads its asks through the phone every 5 s (`ANSWER_READ_EVERY_MS`), for 2
  minutes at most (`ANSWER_FOLLOW_MS`), and stops at once when the answer lands or the chat closes; then Open on phone shows
  beside the answering line, and the answer still lands when it's pushed. It runs only while the chat is on screen.
- **A cut answer reads whole, or opens on the phone** (rows 10, 28; `KeptThreads.withLines`, `shownLines`; `CutAnswerTest`).
  A message sent from the watch keeps its turn while it knows more than the phone's lines (its answer, so Read more reads it
  by its request's id; or its "answering" before the lines hold an answer), and the lines of the same message (the same words,
  within 10 minutes) aren't drawn twice. A taf's cut line with no turn of its own gets **Read more** (0.4.10, row 10): one tap
  asks the phone for that message whole (`line-full`, the taf and the line's id), which the phone reads from the person's thread
  with the taf (`WatchRelay.lineFull`, the taf's words only, never kept) and the watch shows in place. One that can't be read,
  and an answer that couldn't be read whole, get "The rest is on your phone" and **Open on phone**, which opens that taf's chat
  on the phone while the watch stays. Coach's Read more in its thread opens the answer and reads it whole in one tap.
- **Plain text** (`Plain`; `PlainTest`). Wherever the watch draws or speaks an answer, markdown goes: bold and italics keep
  their words, a link its words, code its text, a heading its line, a list item a bullet. The person's own words are never
  changed.
- **The words just sent show whole** (`tafChatFocus`). With a message sent from the watch, a taf's chat centres on the line
  under its newest one, so the words sit whole above "{taf} is answering".
- **Calm linking for a send** (row 30, call 6; `Voice.Linking`, `WatchModel.keepTrying`; `CalmLinkingTest`). A send with no
  receipt (no answer in 10 s, or the phone's "may have arrived") shows one calm screen, "Linking tafs. Keep your phone nearby
  and connected.", with Cancel (and Keep for later for Coach's), and sends the same words under the same id again by itself
  after 2, 5 and 10 s, then every 30 s, for 10 minutes at most; tafs cloud takes one id once. It ends on its own when the phone
  answers; a locked watch sends nothing meanwhile. Its tries spent: "Not sure it arrived", with Retry. A taf's page the phone
  can't give shows the same calm line and reads itself again.
- **At 10,000 users:** the answer is followed only while one person looks at an open chat that's answering, at most 24 reads;
  a send is tried again only while its linking screen shows, at most about 22 times in 10 minutes; the phone puts the taf list
  only when it changes, never on a timer. None of it runs with the app put away.

**Chatting with a taf, the phone's half** (behind tafs cloud's `TAFS_WATCH_TAF_CHAT`, off; the wrist's screens follow the
owner's picks; docs/watch-ask.md). An `ask` with `taf_id` names the phone's taf: the phone sends that taf's tafs cloud id as
`taf_id`, inside the bytes its device key signs (`TafsCloud.watchAsk`), so it can't be changed after. The words go only into
that taf's own chat. A taf the phone doesn't list sends nothing, and tafs cloud's refusals that say the phone has it (its switch
off, `watch_taf_chat_off` or `watch_off`; `no_taf`; `coach_taf`) are Open on phone (`WatchRelay.refusedTafMessage`): never
Coach's chat. The rest are an ask's (a view-only phone's line, the AI consent, a 5xx's "may have arrived"). The receipt carries
tafs cloud's `held` (the taf waits on the person, on the phone; the watch never approves) and `more` (the rest is on the phone),
which an older watch ignores, and `kind: "taf"`, so the watch keeps none of a taf's chat (no Inbox line, no place in Coach's
conversation); a phone from before refuses an `ask` with `taf_id` (an unknown field), so the words never reach
Coach. Nothing of a taf's chat is kept on the watch (`WatchAskTest`, `WatchLinkTest.onlyAMessageToATafCarriesItsTaf`).

**Chatting with a taf, the wrist** (`WATCH_TAF_CHAT`, **on since 0.4.2**, once the privacy paragraph was live (kiff/cloud#19);
tafs cloud's `TAFS_WATCH_TAF_CHAT` still decides per account: where it's off, the chat says so before recording (`taf_chat`)
and a refused message's words stay in Check before sending, never Coach's;
the owner's picks of 20 Nov; `TafScreens.kt` `tafChat`, `WatchModel` `TafChat`; tested in `TafChatModelTest`,
`TafChatScreenTest`). **1A:** a taf opens its own chat, then its page, then its settings, in its pager (Wear's pager is
sideways, so "one swipe below" on Apple Watch is one swipe on here). The chat shows its state, its last turns as the phone shows
them (`taf-chat`, read only, the last 30, each cut as an answer is, with "The rest is on your phone"; it opens on the newest,
the send bar under it, `tafChatLatest`), the turns sent from the watch (each
message with its time under it, and a header where a day starts: Today, Yesterday, then the date, as on the phone,
`WatchChatTime`, `eachDayHasItsHeaderAndEachMessageItsTime`; a line tafs cloud sent no time for has none; in the account's
zone, which the phone sends with Your tafs and a taf's chat, so the phone, the Apple Watch and this watch agree, the watch's
own only from an older phone, and forgotten at sign-out, `theWatchsChatTimesAreInTheZoneThePhoneNames`), then
the send bar, as in a phone's chat: a round keyboard (**Type**) and a round microphone (named **Message {taf}** for TalkBack),
then a quick reply in its own words. Each start names its taf (`readyToRecord(tafId)`, `review(tafId)`); Coach's
starts name none, so words never go to a taf by another start. The review is titled "Message {taf}". Sent, the turn shows in
the chat: the person's words with "HH:mm ✓" under them (when they were sent, in the watch's 12- or 24-hour setting, and ✓ once
tafs cloud took them, named "Sent" for TalkBack, as on the Apple Watch; `SentFoot`), then "{taf} is answering", then its answer; held, **Approve on your phone** (the watch never approves).
**2A:** a paused taf still takes the message, with "Paused: its schedule is off. It still answers what you send." Halted,
nothing is sent: Resume on your phone. **Read more:** a long answer shows its first part; one tap reads the whole from tafs
cloud (`ask-full`, `?full=1`'s top-level `text`), shown in place; without it, the rest is on the phone. **Kept as Coach's is**
(`KEEP_THREADS`, "What the watch keeps"): opened, it shows its kept thread at once and reads the phone behind it; off, its turns
live in the open taf only. A taf chat's request (`kind: "taf"`, or sent from a chat this session) never reaches the Inbox or
Coach's conversation; and a taf message whose Send isn't sure is
never offered Keep for later (which keeps the words on the watch and sends them as Coach's): Retry or Cancel only
(`aTafsMessageIsNeverKeptForLater`). The phone answers `taf-chat` from tafs cloud's conversation for a taf it lists, and
`ask-full` from `GET /v1/watch/asks/{id}?full=1`; Your tafs carries `paused`.

And the phone sends the watch one message, never a request it answers: **`ask-result`**, an ask's new state, when tafs
cloud's push says it changed.

**There is no approval request.** Approving a held call, a Card, a payment, a connection or extra room is a signature with
the phone's approval key behind its fingerprint, so on the watch each says **Approve on your phone** and opens it there.

**What the phone refuses before reading or signing anything** (`WatchLink.accept`, `NotAccepted`):

- a path that isn't one of the fourteen (an approval, a newer version, `ask-result`): `UNKNOWN_PATH`;
- a body that isn't exactly what its path takes, a field missing, extra (`"answer": "approve_once"` on a refusal) or blank,
  or a Coach message or an ask that's empty or over 2,000 characters, or an ask whose id isn't 8 to 64 letters, digits, `_`
  or `-`, a taf's page with no `taf_id`, or a calendar day that isn't `YYYY-MM-DD`: `MALFORMED`. An ask can't name its taf or mark itself: a field it doesn't take is refused;
- a request made more than 30 seconds ago: `TOO_OLD`. Requests are live messages (`MessageClient.sendRequest`), never
  `DataItem`s, so nothing queued while the phone was away lands later;
- a request dated more than 5 seconds ahead of the phone's clock: `FROM_THE_FUTURE`.

The phone answers with a `WatchReply`: the lists, the result in its own words once KIFF or tafs cloud has answered
(`done`, `failed`, `already_answered`), `signed_out`, Coach's answer, an ask's receipt (`asked`), the asks (`asks`), `unsure`
(sent, with no answer from tafs cloud), or `not_accepted` with its reason. A reply of a kind the
watch doesn't know is shown as Open on phone, never guessed at.

## The rules it's built to

- **Every screen that scrolls shows where you are, and fits a round face** (0.4.11; Wear OS app quality; parity row 34). Each list is a
  `WatchList`: Wear's `ScreenScaffold` draws its scroll indicator at the edge, and the list is held in from the face's edge, the
  sides at 8 % of the width (5.2 % until 0.4.12, which let cards and chips reach past the curve) and the top and foot at 10 % of the height unless the screen sets its own (`roundPadding`). Screens
  laid out as one piece (Not sure it arrived, Not sent, Transcribing, Deleted: `Centered`) stay centred while they fit, and at a
  large font size open at their top and scroll (crown or swipe), with the indicator. Paged screens (the main pages, a taf's chat,
  page and settings) show their page dots, and their lists stop above them (`PAGE_DOTS_ROOM`), so no line rests under a dot;
  Coach's microphone rests where it did. On the recording screen the heard words take only the whole lines left above Cancel:
  one on a face under 196 dp (`SMALL_FACE`), two on a larger one, none at the largest font size on a small face (they're still
  heard, and shown on the review). Its top line ("● Recording · 30 s") is measured against the face's width where it's drawn
  (`stateLine`, in the style it's drawn in, against `roomAt`, 6 dp clear of the curve each side, and bounded to that room): where it won't fit, in a longer language or at a large font size,
  it's "● Recording" alone. The seconds left show under the button, and TalkBack reads the limit in full. The **round-fit check** draws every screen of `WearV2Screenshots` at Play's smallest round face
  (192 dp) and the Galaxy Watch 5's two (198 and 225 dp), at the default and the largest font size (1.24), with what falls outside
  the face shaded red, and the recording screen in French and Hindi too: `./gradlew :wear:testDebugUnitTest --tests 'bot.tafs.wear.WearV2Screenshots' -PwearRoundFit=<folder>`. **It fails a screen** (from 0.4.12; Play rejected 0.4.0 on 26 Nov for a top line cut at a round face's sides) that draws anything
  past the face's sides at the default font size, the middle 60 % of its height, on every face (`pastTheSides`, at most
  `SIDE_SLACK` pixels of a curve's anti-aliasing), or past its top, the top 20 % (`pastTheTop`, where Play's own example was);
  a list's next row at the foot is left out, as it's how a watch says there's more, and so are a taf's chat's earlier turns
  above, since it opens at its latest (`peeksAbove`). At the largest font, a tall card's corners can reach past the edge at the list's fold under its text: that's
  printed, not held. Every `WearV2Screenshots` run holds it at the Galaxy Watch 5's two faces; `-PwearRoundFit` adds 192 dp and
  the largest font.
- **Refuse and Halt from the wrist** are signed by the phone with its signing key and no prompt of its own, as a
  notification's Refuse on iPhone: they only take authority away. The phone acts only on a message from the paired watch
  running this app, and the watch sends one only while it has a screen lock and is unlocked; otherwise it says to set one
  (`watch.needs_lock`) and offers Open on phone. The approval key is never used on this path.
- **Right to left, as the phone:** the watch declares `supportsRtl`, so its pages mirror in Arabic or Hebrew, and its
  `Res.s` and `Res.p` set each text value apart in a right-to-left language (U+2068 … U+2069, `watchlink`'s `Bidi`, the
  one rule both apps fill their lines through), so a Latin taf name or an amount keeps its own direction in the sentence
  (`RtlWordsTest`). A count is written in the language's own digits, as on the phone.
- **What the watch keeps:** in v1, on disk, only Needs you's count and its time, for the tile (encrypted from 0.4.10, `watch-tile.bin`), cleared on
  sign-out and when the watch comes off the wrist; the lists, Your tafs and the asks and their results stay in memory. v2 (behind
  `WATCH_V2`) keeps more, all in the app's private storage. **No amount is kept:** words go through watchlink's `Amounts.strip`
  first, which takes out any figure with a currency beside it as the shared vector lists them (`vectors/watch-amounts.json`,
  the iPhone's and Apple Watch's too, every case run on both): every currency sign, ISO 4217's codes in capitals, marks such
  as R$, Kč or лв., and currency names in the apps' languages, with those that are also everyday words ("real", "lei") and
  those written against the figure (円, 원, 元, บาท) only after it; in any script's digits, lakhs and the Swiss apostrophe
  included (`AmountsVectorTest`). The vector's lists are a floor: Wear joins them with the platform's own currency data
  (`PlatformCurrencies`, java.util.Currency: for every locale with a country, that country's currency's code, symbol and name as
  the locale writes them, format characters dropped), so a currency the vector doesn't list (Nu., Db, KM, сом.) goes too. A code
  only the platform knows counts in capitals only. A symbol of one or two Latin letters (R, Le, KM) counts only for the
  person's country (the app locale's region) that uses it: one letter only right before a figure that reads as an amount
  (two digits or more, or a separator: R50, P1,200), two letters with at most one space. So a label such as "P1" or "Q3",
  "Take 2 L" or a French "Le 5 décembre" stays, and so does a one-digit amount after a one-letter symbol ("R5"), chosen so a
  label never loses its figure. The country is the app locale's, else the device's (`Amounts.region`, set at start), since a
  language picked in tafs often has no region. The platform's data is read once, in the background, when the
  watch app and the phone app start (`Amounts.warmUp`). A figure with no currency isn't taken out.
  The patterns are written for Android's own regex engine (ICU), which refuses flags the JVM takes, such as `(?U)`: a space
  is ICU's (`Amounts.SPACE`: tab, line breaks and Unicode's separators, the no-break and narrow spaces among them), and a
  name is blind to case in every script through the compile flag (`Amounts.unicode`). `AmountsOnDeviceTest` runs every
  vector case on the device's engine, the platform cases with the device's own currency data included, since the unit
  tests and Robolectric run the JVM's.
  - `tafs.draft`: one message kept for later, its text, ask id and the ask it continues; gone on Delete, once it's sent and
    taken, on either sign-out, and on a watch with no screen lock; not on a lock or put-away of a watch with one, since the
    person asked for it to be sent.
  - `watch-inbox.bin` (`KeptInboxStore`): the Inbox's lines (`ask:`/`held:` id, kind, the taf's name, the result's line or what
    a held call wants, the time first seen, read) and the bare ids taken away, **encrypted at rest as the cache is**: AES-GCM under
    the watch's Android Keystore key (`KeystoreCacheStore`, `EncryptedText`). What won't decrypt (the key gone, a damaged file)
    reads as an empty Inbox and is cleared. 0.4.7 and before kept it in plain preferences (`tafs.inbox`): it's read once, written
    encrypted, and the plain copy cleared (`KeptAtRestTest`). Its read and dismissed ids, and only those, also go to tafs cloud
    through the phone (row 21, above), so the person's other watches show the same. No amount and no reason: the phone takes any amount out of what a call wants before it goes, even where KIFF's title writes one in (`WatchRelay.withoutAmount`): first the call's own amount however it's written, then any figure with a currency beside it (a sign, a code or a word, such as €, zł, kr, PLN or euros); a number with no currency, such as an order's, stays. An answer's line, or its state in tafs cloud's words (`AskLine.words`, e.g. "No taf took it") where there's no line, is kept the same way (`Amounts.strip`, in `watchlink`, the one rule both share); opened while the app holds the answer, it shows whole. An answer that was only an amount is kept blank, and its line reads "The rest is on your phone." (`watch.more_on_phone`), as on the Apple Watch. The lines go when the app is opened or put away
    while locked or with no screen lock (a lock while the app is closed leaves them until the next open), and everything goes on
    either sign-out.
    The phone's kept items (Delivery, above) add lines with the app closed under the same rule: only on a watch with a screen
    lock, unlocked; a locked watch gets the notification's locked words, and the app takes the answer in at its next open.
    Where the Inbox can't be kept (no screen lock), the Inbox page shows every answer the watch knows, opened ones too, so one
    read doesn't vanish (row 20), and held calls as Needs you has them.
  - `watch-threads.bin` (`KeptThreadStore`), encrypted at rest as the Inbox and the cache are (AES-GCM under the Keystore key;
    what won't decrypt reads as none and is cleared), only with `KEEP_THREADS` on (every release build from 0.4.8; before it, a `-test` build, or `TAFS_WATCH_THREADS=1`; off in production until the
    owner's yes and the Privacy page's line), as the Apple Watch keeps them: **the last 30 messages of each of up to 20 threads
    opened on the watch**, Coach's and each taf's (`KeptThreads`, `MESSAGES_MAX`, `THREADS_MAX`), text only with amounts
    stripped (`Amounts.strip`): the phone's lines of a taf's chat, and what was said from the watch with its ask's state and
    answer (a turn is two messages). When the 21st thread is opened, the one opened longest ago goes; **a thread not opened on
    the watch for 30 days goes** (`UNOPENED_MS`), checked whenever it's read or written. Gone on either sign-out, and on a watch
    with no screen lock; under the Inbox's rules otherwise (gone when the app opens or is put away while locked). A whole answer
    read with Read more is never kept. Off, the chats live in memory while the app runs.
  - Pushed items (`kept/…`) wait in the Data Layer, Google Play services' own storage on the phone and the watch, until the
    watch has taken them in and deleted them: an ask's line and state, a taf chat's last 30 messages, or the Inbox's ids.
  - `tafs.sign_in`: one flag, signed out on this watch.
  - `watch-cache.bin` (`WatchCache`, row 44, D), so the watch opens at once: Needs you's count, and each taf's
    name and whether it's halted or paused. Not Needs you's line, never a held call's details, never a taf's state line (it can name what a call wants),
    never a taf's chat. Encrypted with AES-GCM under a key in the watch's Android Keystore (`KeystoreCacheStore`). Cleared on
    either sign-out, whenever the app opens or refreshes while the watch is locked or has no screen lock (Wear OS locks a watch
    taken off the wrist), and after 24 hours. On start, the pages draw it at once with a small dot at the top ("Loading" for
    TalkBack) while the phone is asked; the phone's read replaces it. If the phone doesn't answer, the last read stays, with the
    dot, for 30 s (`UNREACHABLE_AFTER_MS`), and only then is the phone called unreachable (`WatchCacheTest`).
  - `files/voice/`, in a test version only (`KEEP_AUDIO`): the review's recording, erased when the review is left and swept at
    start, put-away and sign-out here. A production build keeps no recording.
  - The result notifications (a taf's name and its line), cancelled on Sign out on this watch.
  - `tafs.account`: the phone's **account mark** for the sign-in the watch last read (`MarkStore`, `AccountMark`).
- **One account's data never shows under another's** (`AccountMarkTest`, `WatchAccountMarkTest`). Everything above that holds
  an account's data goes, the same list as on a sign-out (`WatchModel.wipeAccount`), whenever the phone's account changes, not
  only on an explicit sign-out:
  - **The account mark.** The phone makes a random mark at each sign-in (16 bytes, base64url, `AppModel.watchMark`) and drops it
    at sign-out. It's never derived from the tenant, the person or their email, so it tells the watch only "the same sign-in" or
    "not". It rides beside the reply's own fields on every reply from a signed-in phone (`account_mark`, `WatchLink.encodeReply`),
    and on each kept item, which a watch before marks ignores. The phone reads it before and after it answers: a reply read across
    a change of sign-in goes as Open on phone with no mark (`WatchRelay.answerMarked`), and a kept item read across one isn't put.
  - **On the watch, it fails closed.** Every reply's mark is checked before anything of it is used (`WatchModel.ask`):
    - another sign-in's mark wipes everything kept first, then the reply is the new account's;
    - holding a mark, a reply with none (an older code path, a downgraded phone app) wipes too, and its read isn't shown;
    - a reply that carries nothing of an account (a failure, a refusal, no offline speech) proves nothing and wipes nothing;
    - holding no mark (a phone before marks, or the first open after this version), as before;
    - the first time the watch hears from an updated phone, it clears what it kept before, once: what was kept before marks can't
      say whose it is, so it goes before anything of that first marked reply is drawn.
  - **Nothing kept is drawn before the mark is confirmed.** Holding a mark, the watch draws nothing it kept (the cache's read, the
    conversation, the Inbox, a taf's kept chat, a message kept for later) until a reply in this open carried that same mark. **So
    opened with the phone out of reach, the watch shows its linking screen, then that the phone isn't reachable, not the last
    read** as it did before marks: the phone may have changed accounts meanwhile. Pushed items from the phone are taken in only
    when they carry the mark held (`AccountMark.keptTaken`): one with a mark, while the watch holds none, is dropped, and the
    next checked read brings it back; only an item with no mark (a phone before marks) is taken while the watch holds none. A
    kept item never sets or changes the mark held; only a checked reply does.
  - **A message kept for later** keeps the mark it was kept under, and is sent only once a reply in this open said it's that
    same sign-in; another's, it's deleted unsent.
  - **The watch's acts carry the mark too** (`WatchLink.carriesMark`): an ask (a taf's message and a message kept for later
    included), a message to Coach, Refuse, Halt and an Inbox mark go with the mark the watch holds, once a reply this open has
    carried it, so a phone before marks never sees the field. A phone whose own mark differs, or with no session, answers signed
    out and does nothing with it, and the watch wipes. So an act meant for one sign-in never reaches another, even if the phone
    changes between the watch's check and the send. Reads carry none; on any other request the field is refused, as any
    unknown field.
  - **The phone tells the watch at sign-out** (`WatchSignedOut`): it takes back what it kept for the watch (`kept/ask/`,
    `kept/inbox-marks`, `kept/taf-chat/`) and puts `kept/signed-out` with the mark it dropped. The watch takes it only from a
    phone connected to it now, as it does replies, and wipes without asking, the app open or closed, notifications included. If
    the watch was off, the item is still in the Data Layer when it comes back on, and is taken the same way then. It wipes only
    the sign-in it names, or anything while the watch holds no mark. It sits at one path, so only the newest is kept, and in
    whatever order it arrives, one naming an earlier sign-in (or none, once a mark is held) wipes nothing of the account read
    since. It only ever deletes, so nothing comes back.
  - The Apple Watch follows with the same rule (docs/parity.md).

  In memory only, for the app's life, and kept when it's put away so it comes back as it was (`WatchModel.putAway`): the reads
  (apart from the cache above), the asks, Coach's conversation (with `KEEP_THREADS` off), an open result, a taf's page and its
  chat, and a review's words. Gone when it's put away: the halt pick, the calendar day, Account's read (email, account name,
  plan), and a review's recording. No tokens or keys, and no amount, merchant or person's name in a
  log on the watch or in the phone's relay.
- **Voice:** the watch's own speech recognizer makes text, and only text goes to tafs cloud, after the AI consent already given
  on the phone. A test version keeps the review's recording on the watch, until it's sent or deleted (Play and Pause, step iii).
- **When the watch's recognizer gives up** (row 44, A; `Listener.recordForPhone`, `WatchModel.transcribeOnPhone`,
  `WearRelayService.onChannelOpened`, `VoiceInbox`, `OnDeviceTranscriber`): on an error that isn't the person's own quiet (no
  network, the server, the language unavailable, the recognizer busy; `Dictation.fallsBackToPhone`), the watch records the
  rest itself, with its own microphone, until ✓ or the 30 s limit, while the screen goes on listening. On ✓ the recording goes
  to the paired phone over its own Data Layer channel (`voice/{id}`, at most 31 s), and the watch asks `transcribe`, showing
  "Turning it into text on your phone…" with Cancel. The phone turns it into text with its **on-device** recognizer only
  (`createOnDeviceSpeechRecognizer`, Android 13 and later, fed the file); with none for the language, it answers
  `no_offline_speech` and the watch says so (`watch.no_offline_speech`): nothing goes to a server. Only the text comes back,
  joined to what was heard first, to the same review as words heard, so nothing is sent before Send. **Deleted:** on the phone
  as soon as it's read, whatever the outcome, and otherwise after 2 minutes on its own timer, even if no request ever comes
  (and any a killed process left, when the relay service next starts); on the watch once the text
  is back, on Cancel, and after 2 minutes at most (`VOICE_KEEP_MS`; `TranscribeOnPhoneTest`, `VoiceTranscribeTest`). A phone
  from before refuses `transcribe` as an unknown path, and what was heard first stands. Production builds only (`WATCH_V2`). Speaking is an instruction to a taf, never an
  approval: the taf acts under its own Cards.
- **A locked watch** shows only "A taf needs you" for an alert the phone bridges to it, as a locked phone does.
- **Words** come from `app/strings` (`watch.*` and the phone's own keys), in all 8 languages.

## Still to come

1. The listing's Wear OS screenshots are drawn (below); putting them on the listing, and the Wear OS opt-in and review
   policy for production, are the owner's, in Play Console.
2. On a real watch, with the always-on display on, before the internal track: neither the screen nor the tile shows a held
   call's details while the watch is locked or dimmed, and the app forgets them on `onStop` (from kiff/tafs#1161's review).
