# Talking to a taf

A person can talk to one of their tafs: a call from the taf's chat. What they ask goes to the taf as their own words,
a message in that chat like a typed one, and the taf's answer is spoken back. Voice calls are off until consent A is
signed and the switch (`TAFS_VOICE`) is on for the account.

Four settings narrow who may call. The first three are read at every check (the chat's Talk, `GET /v1/me/voice`, a call's start, the
relay's redemption, each use of a call and spoken sends):

- **`TAFS_VOICE_REVIEW`**: the store review accounts (the App Store's and Google Play's), by KIFF tenant id, `;` between
  them. They never get Talk, whatever their kind, plan or app build, even when `TAFS_VOICE_TENANTS` names them, and
  they get the same `voice_off` as an account Talk is off for. Only tafs cloud's own settings hold the list, set by
  hand with a change-log row; the tenant is KIFF's signed session's, so no account names itself in or out. **Fail
  closed:** with no `TAFS_VOICE_TENANTS`, Talk opens beyond named accounts only once this list is set. Unset, blank,
  or with any entry that isn't a tenant id, no account calls at all. A call already open on a tenant the list comes to
  name ends at its next use. The real ids never go in the repository.
- **`TAFS_VOICE_TENANTS`**: only these accounts (`;` between them).
- **`TAFS_VOICE_KINDS`**: only accounts of these kinds, as KIFF gives the account's kind (`personal`, `company`; `;`
  between them). An account whose kind isn't set is never let in, and a word that isn't a kind lets no account in
  through it. The kind is the account holder's own choice in KIFF, not checked. A call keeps the kind it started with,
  so a call whose kind the setting stops letting in is refused at its redemption or ends at its next use.
- **`TAFS_VOICE_MIN_BUILDS`**: each platform's lowest app build Talk is offered on, `<platform>:<build>` with `;`
  between them (`ios:4400;android:190;windows:1.2.14`; platforms `ios`, `android`, `macos`, `maccatalyst`, `windows`, `linux`; `maccatalyst` is the Mac App Store's app, numbered
  apart from the iPhone and the native Mac).
  Unset, no limit. Set, an app below its platform's build, of a platform it doesn't name, or that says no build gets
  no Talk: its chat draws none, `GET /v1/me/voice` says `on: false`, and a start is refused (`voice_app_update`). It's
  read on the app's own requests only (the chat, `GET /v1/me/voice`, the start), never on the relay's, so a call
  already open goes on. An entry that isn't one (a typo) names nothing, so that platform gets no Talk.
  - **How an app says its build:** `X-Tafs-App: <platform>/<build>` on every request to tafs cloud, reads
    included, never to KIFF. A build is up to four whole numbers with dots between them, compared part by part as
    numbers (`1.2.10` is above `1.2.9`, and `1.2` is `1.2.0`). Until the iPhone and iPad send it, the build in their
    system's own User-Agent counts (`Tafs/<build> CFNetwork/…`). A header that isn't a build names no app, whatever
    the User-Agent says.

Code: in tafs cloud, `runtime/src/cloud/voice.ts` (consent A, a call's start, the relay's redemption, the call's
record and its checks) and the voice routes in `runtime/src/cloud/handler.ts`. The relay is `runtime/src/voice/`:
`relay.ts` (the app's socket, Voice Live and tafs cloud), `engine.ts` (the call's conversation), `live.ts` (what the
voice is told and may call), `stream.ts` and `mask.ts` (the run's stream, masked before the voice hears it), and
`results.ts` (the taf's results, heard). The apps read `contracts/voice-call.json` and
`contracts/voice-call-socket.json`.

## Consent A

Before the microphone first opens, the app shows consent A in the person's language (`GET /v1/me/voice`): the signed
words and their SHA-256. A yes (`POST /v1/me/voice/consent {version, sha256}`) is taken only for the words in force;
any other is 409 `consent_changed`. Withdrawing it (`DELETE /v1/me/voice/consent`) ends an open call at once. The
record keeps the version and the times, never a name or an address.

On Android, `TafsCloud.voiceConsent`, `giveVoiceConsent`, `withdrawVoiceConsent` and `startVoice` make these calls
(`kiff/VoiceCall.kt`). Consent A is drawn only whole: its title, body, Allow and Not now, the version in force and a
SHA-256 that the phone checks is the hash of exactly those words, hashed as tafs cloud does (`VoiceConsentRead.drawable`).
The yes sends that version and hash, so it always names the words on the screen. A call opens only on a `wss://` address
with a ticket and a session (`VoiceStart.openable`); the ticket and the session are never printed (`VoiceStart.toString`).

### On Android

- **Talk:** as the voice design draws it (`design/voice-f-mockup`, Talk floating over the chat):
  the 56 dp mascot floating over the chat at its bottom end (the left in a right-to-left language), never in a band of its
  own and never in the box, with a visible "Talk" under it, since the box's mic stays dictation (`views/VoiceViews.kt`,
  `TalkButton`; `views/TafChatView.kt`, `talkShown`). The chat's list ends with room as tall as Talk (`TalkRoom`), so at its
  newest the last message ends above it, and scrolled up the chat passes under it. Its face is always the Calling still,
  floating, with no rings and no Success bounce (`Mascot(..., effects = false)`), whatever the taf is doing. It's hidden while
  a call is on. It moves as Home's `look.mascot_motion` says (`LocalMascotMotion`), and is still with the
  phone's animations off. TalkBack reads it as one button, "Talk to {taf}". A taf's chat, never Coach's, shows it once tafs
  cloud says calls are on (`on`) and consent A is given or can be drawn whole (`app/VoiceCalls.kt`, `VoiceUi.talkable`), and
  only where that taf's chat read says a call would start (`VoiceUi.talkableOn`). That word is the chat read's `voice`
  (`{available, why}`), which tafs cloud sends on every chat read, Coach's too (`runtime/src/cloud/voice.ts`, `voiceFlag`):
  `available` is false when calls are off for the account (`off`), on Coach (`coach`), for a taf with no KIFF agent a call can
  take (`no_agent`), or for a taf not shared with the person to use (`not_shared`). A day's calls no longer take Talk away
  (row 25), so `day_used` comes only from a tafs cloud from before it. The app reads `available` only and draws no words for `why`: Talk simply isn't drawn. A chat read with no
  `voice`, or a chat not read yet, draws no Talk either, as on Linux and Windows.
  A `voice` the app can't read draws no Talk. Consent A comes first: without the yes, the first tap shows only consent A;
  Allow sends the yes, then Android's microphone prompt comes (where the permission isn't given yet), then the call.
  Not now sends nothing, opens no microphone and starts no call, and the next tap asks again (`TafChatView`'s Talk,
  `VoiceCalls.allow(call = false)`, `VoiceCallsTest`). The start goes to tafs cloud's id for the
  taf (`Taf.cloudId`, as the chat's reads do), never the KIFF agent the app keys the taf by, and a taf tafs cloud doesn't run
  starts nothing (`VoiceCalls(cloudId = …)`). A refused start shows tafs cloud's words for
  it, above the box: its `line` in the app's language; a tafs cloud from before `line` shows its message. The app keeps no
  line of its own for any refusal code; a microphone refused on the phone says so in the app's words, and nothing starts. The
  line shows only where it was asked: on the chat of the taf that tried the call, or in Account for its switch, never on
  another taf's chat (Android: `VoiceUi.errorFor`).
- **The call** (`views/VoiceViews.kt`, `kiff/VoiceSession.kt`): a full screen, dark in either theme, with the taf's name, the
  mascot Calling, what the relay says it's doing right under it (connecting, listening, thinking, speaking), then the words as
  heard and the voice's note, labelled "The voice's note · not sent to your taf" (`voice.call.note_label`, upright, then the
  note in italic, as the mockup draws it), and under those, small, the minutes and language lines. On Android the hello lists
  `reads: ["nudge", "minutes", "low_credit"]`, and the screen draws them: while the voice's nudge is on, "Still there?" with
  Keep going (`keep_going`) and "Don't ask again this call" (`reminders_off`), the bar saying "Still there?" too; credits low
  (`low_credit`, said once), the line counts its seconds down, whole minutes rounded down (as on the iPhone), with the credits a minute, and
  "under a minute left" at the end, in place of the minutes line, the bar's in ink beside an amber dot in place of the
  time; `minutes` moves the minutes line as the call uses them; and muted, "Muted · the taf can't hear you"
  (`views/VoiceViews.kt`, `lowCreditLine`). The relay decides when to nudge and when to end; the screen only answers. Tapping the mascot is the stop. About
  voice opens tafs cloud's consent A words over the call, only where they can be drawn whole (else the app's short line), and Close puts them away with the call going on. One End call ends
  the call and goes back to the chat, where the results are (`VoiceCalls.leave`); so does Back. No call runs unseen: the app
  leaving the screen (home, another app, the screen off), or leaving the taf's chat inside the app (Back to Home, another
  screen), ends an open call, and a start still on its way when it left opens nothing (`VoiceCalls.onScreen`, from the taf's
  chat): only that chat draws the call. A start dropped this way doesn't block the next: tafs cloud ends a sign-in's own
  unredeemed start when that sign-in starts again, so the next Talk on the same phone opens at once (another device's Talk
  still waits for the ticket to run out, 60 s). A turned phone, or another theme or language, recreates the screen
  without leaving it, and the call goes on. An ended call says why, with Chat to go back: the relay's `credits`
  is "your voice minutes and credits ran out", `time` the call's time limit, `day` no voice minutes left today, and any other
  reason "The call ended."
- **The socket** is OkHttp's WebSocket (pinned at 4.12.0), used for nothing else: the platform's TLS as it is, no
  interceptor, cache or redirect, `wss://` only, and one client for the app. The relay may be starting from zero (about 24 s),
  so the socket has 30 s to open, its handshake up to 25 s, and a first socket that fails before it opens is dialled once
  more after 1 s; the call screen says it's connecting all that time, and the ticket (60 s, used only by the hello) still
  holds. Once open, the hello goes first with the ticket and session; the microphone streams only after it. An opened
  socket that goes ends the call, with no redial. On Android, a message of a type the app doesn't read yet (a JSON object whose
  `type` is a string it doesn't know) is left as it is and the call goes on, so a type the relay adds later never hangs up an older
  app; text that isn't such a message, or a known type in the wrong shape, ends the call. Audio that isn't whole
  16-bit PCM of at most 16 KB is dropped. A failure is logged as `voice_socket_failed` with three numbers only: the
  handshake's status (0 when the relay never answered), whether the socket had opened, and the milliseconds since
  dialling, never the response, its text or the address. Every end closes the socket, stops the microphone and the
  speaker, and lets go of the ticket and session.
- **Audio** (`kiff/AndroidVoiceAudio.kt`): 16-bit PCM, mono, 24 kHz both ways, in communication mode with the phone's echo
  cancelling and noise suppression where it has them. It goes to a car's hands-free or a Bluetooth headset when one is connected, else a wired or USB headset, else the loudspeaker, named as the call's device (`AndroidVoiceAudio.callDevice`, `setCommunicationDevice`; Bluetooth SCO on Android 11). A device that joins or leaves during the call (a car's hands-free, a headset taken off) picks the call's device again by the same order (`followDevice`), and the `mic` message says which input the mic was on (`in_port`, read from the recorder: 0 the phone's own, 1 Bluetooth, 2 a car's own audio, 3 another, 4 none) and how many times it changed (`route_changes`). It holds audio focus (`AUDIOFOCUS_GAIN_TRANSIENT`) while it runs, so music or the radio lowers or pauses and comes back after; the watch holds it too. The voice is raised to
  a speaker's level before it plays (`kiff/VoiceLoudness.kt`, the same rule as iPhone and iPad's): toward −16 dBFS RMS by at most
  +12 dB, never lowered, held under −1 dBFS by a soft limiter above −3 dBFS, following speech frames only, so a pause
  doesn't pump it, and ramped across each frame from the last one's, so it never steps. Nothing is kept.
  The call's communication mode needs `MODIFY_AUDIO_SETTINGS`, which both apps' manifests ask for: without it the system
  refuses the mode, and the call runs without the platform's call processing or call volume (`CallAudioTest`).
  **On the watch only** (`micLift`), the person's voice is raised the same way before it goes to the relay, with the platform's
  gain control where the watch has it: at arm's length the watch's mic was too quiet for the voice's turn detection (peaks near
  3,000 of 32,767, no speech detected), while the phone's is heard at that distance as it is.
- **The call's counts** (`mic`, every 5 s while the call is open, `VoiceRelay.mic`): whole numbers only, in the contract's keys.
  The microphone's buffers, bytes and failed reads (what it read, Mute or not); `peak`, the loudest sample sent, as
  iPhone's is, so nothing of what the microphone hears while muted is measured, since only silence goes; `converted` equals
  `buffers`, since Android records at 24 kHz with no conversion; `channels` 1, `rate` 24000; `processed` 1 while the platform's echo cancelling is on, 0 on a phone with none (then, on the loudspeaker, the
  microphone goes as silence of the same length while the voice plays and for 0.3 s after, as iPhone's raw microphone does, so
  the voice's own sound is never heard as a turn: `EchoGate`, `EchoGateTest`; a flush ends it, leaving the tail); the
  socket's `sent` and `send_failed` frames; the player's `played` and `play_dropped` frames; and the voice's level while it
  spoke, as it came (`voice_rms`, `voice_peak`) and as it played (`loud_rms`, `loud_peak`). The relay logs them at the call's
  end. They start once the microphone does and stop with the call.
- **Account › Voice:** a switch, on while consent A is given. Turning it off withdraws consent A, which ends a call at once;
  turning it on shows consent A, with no call after it. Signing out hangs up.
- The minutes line, under the words heard, is the start's: "Included minutes left this month" from
  `included_seconds_left` while a whole minute is left (rounded down), else "This call uses credits: N a minute" from
  `credits_per_minute`. A start without them draws no line. A start no longer carries `day_left_seconds` (row 25: there's
  no day's cap); an app that reads it gets nothing, as from a start without it.
- **The language line** (Android): where the start carries `language_line` (a call in the app's language may go badly),
  the call screen draws it under the minutes line, as tafs cloud wrote it, until the call ends. A start without it, or
  with a blank one, draws nothing (`VoiceCallState.languageLine`).
- **The pictures** (Android): `VoiceScreenshots` draws a taf's chat with Talk and the call while the taf thinks, light and
  dark, from tafs cloud's own voice answers (`contracts/voice-call.json`) with no account or device, into
  `docs/screenshots/android/voice/` when asked (`-PvoiceScreenshots`), to read beside the voice design. Every run draws them, so
  a screen that no longer draws fails. `VoiceDesignTest` holds what the design says: Talk floating over the chat above the
  box and never in a band, the Calling still with no rings, the per-taf flag, one End call, About voice, the call made small
  and its bar, Mute, a call's turns drawn as said, and a call ending when the app leaves the screen.
- **The call made small** (Android): the chevron at the top of the call screen, at the start side of the taf's name, and
  Back make the call a bar over the taf's chat (`VoiceCalls.small`, `VoiceCallBar`); the call goes on, and Back never ends
  it. The bar shows the Calling mascot, the status as on the call screen, or Muted, the call's time, Mute and End call; a tap
  on it opens the call screen again, and TalkBack names it "Open the call with {taf}" with the status as its state. Talk is
  hidden and the box's mic is off and dimmed while the call holds the microphone, and dictation already listening stops
  when the call starts. A call that ends while small comes back
  full screen to say so, and why. TalkBack names the chevron "Make the call small" (`voice.call.minimize`), as a button.
- **Mute** (Android): Mute, on the bar or the call screen, sends silence frames while muted, never no frames (`VoiceSession.muted`), so the relay
  keeps the call and a half-said turn ends; Unmute hears again. The bar and the screen share one state: muted on one, the
  other says "Muted" and its Mute button is Unmute, never what it would hear. Each change tells the relay, `{"type":"mute","on":…}`, once
  (`VoiceSession.mute`, `VoiceRelay.mute`), so the voice asks whether to go on only after 5 minutes from the mute, not a
  minute, and the call's credits still end it (contracts/voice-call-socket.json). A mute pressed while the call is still connecting is told right
  after the hello, which always goes first.
- **The call screen's three buttons** (Android, as the iPhone's): Mute (Unmute while muted), End call, and Audio, each a
  round button with its name under it (`VoiceViews.kt` `CallControl`). Audio's icon and name are the output in use: a
  device's own name (headphones, a hands-free, a car, as `AudioDeviceInfo.productName` gives it, drawn with no direction
  character, as any name from outside is), or "Phone" and "Speaker"
  for the phone's own earpiece and loudspeaker (`voice.call.output_phone`, `voice.call.output_speaker`), which Android
  names only by the phone's model; "Audio" before the call's audio has said. Its tap (`audioTap`): with only the phone's
  own two, it switches to the other, as a phone call does; with more, it lists them over the call, the one in use marked,
  and a pick plays the call there; with one, the line under the buttons says it's the only one for now
  (`voice.call.only_output`), for 4 seconds, read out by TalkBack. The outputs come from Android 12's communication
  devices (`AndroidVoiceAudio.outputs`, `useOutput`; a safe speaker listed beside the speaker is one Speaker); a pick that
  Android takes holds while that device is connected, then the call's own
  order picks again, and a device joining or leaving reads them again. Android 11 has no such list: Audio switches the
  earpiece and loudspeaker, or shows the headset the call is on alone (`CallControlsTest`).
- **The call made small and Mute** (iPhone and iPad), as Android's: the chevron at the start side of the taf's name on the
  call screen (`voice-call.small`, VoiceOver "Make the call small") makes the call a bar at the top of the app, over every
  screen (`VoiceCalls.small`, `VoiceCallBar`, in `VoiceSurfaces`; glass, `design/call-stays-alive-mockup`) with the calling
  mascot, the taf's name, the call's time and status (or Muted) in the call's green, Mute and End call; a tap on the bar
  ("Open the call with {taf}") opens the call screen again. Made small is never a hang-up, and a call stays alive like a phone
  call: leaving the chat, picking another taf, going to the background or locking the
  phone never ends it (iOS's background audio, `UIBackgroundModes` `audio`), and its Live Activity and Dynamic Island show
  the taf, the time since it began and what it's doing, with Mute and End on iOS 17 and later (`CallLiveActivity`,
  `CallActivityAttributes`, `CallMuteIntent`, `CallEndIntent`); a tap opens the call. End, in the app or on the Live Activity, also calls `POST /v1/me/voice/end {call}` for a call this process holds, naming the id its start answered, so only that call ends, whatever the relay heard, and a late End ends nothing once another call is open. With no call here (a stale Live Activity after a relaunch), nothing is sent: tafs cloud's End names no call yet, so it could end the person's live call on another device, and the relay ends a call whose app went quiet (`app_quiet`). At launch a Live Activity left by a process that's gone ends, never while this process holds a call (a window connected again mid-call). The next start waits for the last End. No CallKit. Talk is hidden and the box's mic is off and dimmed during a call,
  and dictation already listening stops as it starts; typing stays on. Each message the call sends reads the chat again
  (`onSent`). Mute (`VoiceSession.mute`, `VoiceRelay.mute`) sends silence of the same length while on, and tells the relay
  `{"type":"mute","on":…}` once per change, never before the hello: a mute made while connecting goes right after it.
  The call screen's two buttons beside End: Mute (Unmute while muted) and Audio, whose icon and name are
  the output in use as the system names it and whose tap opens the system's output list (`CallAudioRoute`, `AVRoutePickerView`),
  or, on an iPhone with nothing else to play on, switches earpiece and speaker. A call that ends while small closes its bar, and the
  chat says why above its box, as a call screen's end does. On both, a call's spoken turn is never a card's answer and
  never counts as the owner writing since a card.

### On iPhone and iPad

- **Talk:** a taf's chat (`TafChatView`), never Coach's, shows the 56-point mascot button floating over the chat's foot at
  its end side, above the box, with a visible Talk under it (`design/voice-f-mockup`'s chat frames): no band of its own, and
  the chat leaves 72 points under its last message so the last line scrolls clear (`talkRoom`). Its face is always the
  Calling still (`mascot-calling`), floating slowly by 3 points, still under Reduce Motion: never the taf's state, no rings
  and no Success bounce. It shows once tafs cloud says calls are on, and not on a chat whose read says
  `voice.available: false` or sends one it can't read, and
  consent A is given or can be drawn whole (`App/VoiceCalls.swift`, `talkable`). The call starts with **tafs cloud's id**
  for the taf, from `cloudTaf(for:)` as the chat's reads send it, never the KIFF agent the app keys a taf by (a call on
  the agent's id is refused `not_your_taf`); `VoiceCallTests` fails if the request or the chat names another id. The
  first tap shows consent A if it isn't given, and asks for nothing else; Allow sends the yes, then asks for the microphone,
  then starts the call, so the system's microphone prompt never comes before consent A (as Android's).
  A refused start shows tafs cloud's `line` above the box, else its words or message.
- **Consent A** (`KIFF/VoiceCall.swift`, `VoiceConsentRead.drawable`): drawn only whole, with the SHA-256 checked over
  exactly the words shown (`title\nbody\n[allow] [not_now]\n`); the sheet and the call's screen are presented once,
  for the whole app (`TafsApp`, `VoiceSurfaces`). An answer that comes back after a sign-out (a start, a yes, a read)
  is dropped: the next person never gets the last one's call. A refused call's line shows on that taf's chat only.
- **The call** (`Views/VoiceViews.swift`, `Services/VoiceSession.swift`): the mascot in its Calling state at the call's
  size (tapping it is the stop), the status right under it and the latest words under that, About voice (consent A's
  words, to read again) and End call, which hangs up and goes back to where the person was. The call is dark in every theme, and it stays
  alive in the background, shown by its Live Activity. The same rules as
  Android's: the hello sent as the socket opens (the relay's 5 s count from the open; the socket itself has 30 s to
  open, a slow network's TLS and the relay's cold start included: the session sets no idle timeout (on URLSession it would end an open call after a quiet stretch), and a socket that fails before it opens is dialled once more after 1 s; a failure is logged as `voice_socket_failed status= opened= after_ms=`, numbers only), then the microphone, and a hello that fails to send ends the call; a text that isn't the contract's ends the call, but on iPhone and iPad a well-formed message of a type the build doesn't read yet (one the relay added later) is left alone, never a hang-up (`VoiceRelay.isNewType`); iPhone and iPad's hello lists `reads: [nudge, minutes, low_credit]`, so the relay sends them those three (`VoiceRelay.reads`), and the nudge's Keep going and Don't ask again send `keep_going` and `reminders_off`; audio
  that isn't whole 16-bit PCM of at most 16 KB is dropped; every end closes the socket and stops the microphone and the
  speaker. The socket is URLSession's WebSocket on its own ephemeral session, `wss://` only, no redirect followed, no
  cache or cookies. Audio is `AVAudioEngine` in `.videoChat` mode (the loudspeaker's, with the same echo cancelling as
  `.voiceChat`) with voice processing, converted to and from 16-bit PCM, mono, 24 kHz.
  - **The voice's level** (`VoiceLoudness`): the relay never scales Voice Live's voice, so the player is the chain's only
    gain. Speech is raised toward −16 dBFS RMS (about −16 LUFS) by at most +12 dB, never lowered, and a soft limiter
    above −3 dBFS holds it under −1 dBFS. The gain follows speech frames only (−50 dBFS and up), so a pause doesn't pump
    it. The `mic` message adds `voice_rms` and `voice_peak` (the level as it came) and `loud_rms` and `loud_peak` (as
    played), 0 to 32768 while the voice spoke, so one call shows the before and after at one volume: the relay logs
    them on the call's end as `mic_voice_rms` and so on. The owner's iPad played the voice at about 4 where YouTube is 10 (11 Dec).
  - **Voice processing stays on for the whole call.** Its noise suppression hands a quiet room's mic over as exact zeros
    while the person listens, so a moment of silence never counts as a dead mic. A tap that gets no buffer at all in its
    first 3 s (`heardNothing`), or only exact zeros for 10 s (`onlyZeros`, `zerosFor`), is captured again without
    processing. The owner's 6407 calls all fell back on
    zeros (`processed` 0, `peak` under 1,000), with no gain and no echo cancelling. On iOS 17 and later, the voice unit
    turns other apps' audio down the least it can (`duckingLevel: .min`); the taf's own voice plays through the voice
    unit's output, which that doesn't change.
  - **`play_dropped`** counts the relay's frames the speaker couldn't play: those that came while it wasn't running, and
    those that aren't whole 16-bit PCM of at most 16 KB.
  - **A call's turns in the chat:** the taf's chat read asks `?spoken_turns=1`. A person's turn reads as `said` and the
    voice's as `voice`, never as `owner` or `taf`, so no wait for the taf's answer, card answer or watch line takes one.
    They're drawn as the mockup's "After the call" frame (`SpokenTurn`), and the watch shows none.
- **Account › Voice:** a switch, on while consent A is given; off withdraws it, which ends a call at once. Signing out,
  or another account, hangs up.

## A call

On Android, the call's session (`VoiceSession`, `VoiceRelay`, `OkHttpVoiceDialer`, `AndroidVoiceAudio`, `VoiceLoudness`,
`VoiceStart`) is one shared module, `android/voice`, which the phone and the Wear OS watch both carry, so a call from the
wrist runs the phone's own code. The watch's call (built, off) is started by the phone and dialled by the watch: see
docs/watch-wear.md, "Talk from the wrist".

1. **The start** (`POST /v1/tafs/{id}/voice/session`): tafs cloud checks the switch, consent A, that the taf is the
   person's and isn't Coach, and that no call is open, then asks KIFF for the call's own session, which reaches only
   this taf, with the call's first hold of 10 minutes (`VOICE.firstHoldSeconds`; more comes by extends, step 6): the plan's included voice seconds
   first, then credits at 20 a minute (`402 voice_credits` or `402 no_plan` when a minute's call isn't covered, and `402 company_limit` when a Company account's calls go past its credits and its monthly spend limit is reached). Each of
   these, and `voice_unavailable`, also carries `line`: its sentence in the app's language
   (`Accept-Language`, its base language, else English), for the app to show as it is. `no_plan` carries the same sentence as `words` too, since the runs' `no_plan` has its own `words` and an app that draws `words` would show the runs' line. On `voice_credits` it's the same
   on every plan: the minutes and credits are used; add a pack or wait for the plan to renew.
   So do `409 voice_open` (a call already open on the account), `401 session_ended` (sign in again), `403 voice_off`,
   `403 coach`, `403 not_your_taf` (the taf isn't ready for a call yet) and `403 device_session_required` (a call starts
   from the app on a signed-in phone or computer). Other refusals carry only their code and English error, among them
   `403 not_shared` (the person may see the taf but not use it: an admin shares it with them, as for a message),
   `403 car_locked` (a car call, `car: true`, from a phone the app doesn't report unlocked once since it connected to
   the car, `car_unlocked: true`: one unlock per drive; `car_unlocked` without `car: true` is a 400) and
   `503 voice_unread` (the taf or KIFF's answer for it couldn't be read: try again; never said as "not yours"). A session with no hold starts no call. It answers the relay's address, a one-time ticket (60 s), that session, how
   long the call may last, the included seconds left and the credits a minute. The body may carry the phone's
   `time_zone` (an IANA zone) and `locale`: a zone this runtime knows is the call's, else the device's `X-Time-Zone`,
   else the account's. Where a call in the app's language may
   go badly, it also answers `language_line` (below). It keeps only hashes of the ticket
   and the session, and the hold's key in the call's record, never in an answer or a log.
2. **The socket:** the relay keeps one replica always on (each relay deploy sets `--min-replicas 1`), so a call doesn't wait on Azure starting it. A start still wakes it while KIFF answers, for a replica Azure is replacing: a GET of the relay's own `/healthz` (its `wss://` address's host), never awaited, its answer ignored, made only once the start's own checks have passed. The app opens the relay's socket and sends the ticket and the session first, within 5 s. The relay
   redeems the ticket with its own identity; tafs cloud opens the call's hold, and only then does the relay get the
   call's credential, which never reaches the app. A hold that won't open ends the call there. The relay's identity token has 5 s and the redeem 15 s: one that doesn't answer in time closes the socket with 1008 (`identity_timeout`, `redeem_timeout` in the relay's log), never a socket left waiting. The relay logs each step before the call opens (`hello`, `redeemed`, `open`), so a call that stops says where. Both of the relay's tokens (tafs cloud's and Voice Live's) are fetched at its start and checked every 10 minutes, each fetched again 12 minutes before it expires, more than the interval, so a call doesn't wait on them (a call fetches one itself only past a minute before its expiry); the `tokens` line says only whether each came (`ok` or the fetch's code), never a token. A ticket that isn't redeemed never reaches Azure, and once it has run out its call no longer holds the
   account: the next start ends it as not redeemed. A start on the same sign-in (the same device) ends its unredeemed
   start at once, ticket or not: an app that left the chat with a start on its way drops it, and can't end it, since
   the call's credential never reaches the app. Only the same sign-in, as KIFF replaces a person's voice session only
   when it's asked on the same parent session: a start on another of the person's devices waits out the ticket, like
   another person's, and KIFF may still refuse it until the first device's voice session lapses (up to 11 minutes).
   A start still being made, and a call the relay has redeemed and keeps checking, hold the account. A redeemed call with no check for two checks' time (30 s) since it opened or last checked has lost its relay (one that gave up on a redeem that answered late, or crashed): the next start ends it as `relay_silent` at the seconds already counted, and settles its hold there. The person ends their own open call from the app with `POST /v1/me/voice/end {call}`, naming the call the start answered, so an End sent late after they started another never closes the new one (`{ended: true}`, or `{ended: false}` with none of theirs open or another call open; another person's call is never ended there; an app that names none, as Android 188, ends the open call they started): the apps call it on End beside the relay's `hangup`, so a call ended after the app was left with its line gone (a Live Activity, a dropped network) doesn't hold the account until its hold ends. The relay's next check then finds it ended. The relay also ends a call whose app has gone without closing its socket (an app left with the call on, a network gone): it pings the app at the call's open and at each check, which an app's WebSocket answers on its own (so a muted app is still heard), and once nothing has come from the app, not even that answer, for 30 s (`APP_QUIET_MS`), it ends the call as `error` (`app_quiet` in its log). Once a check's ping has gone unanswered (a check and a half of quiet), its checks and its end count the call only to when the app was last heard, so such a call is neither held nor charged past it. A start refused because a call is open logs `voice_open_refused` with `by: tafs` (the account's open call) or `by: kiff` (KIFF's own voice session for the person). A failed start frees only its own
   slot.
3. **The voice:** the relay opens Azure Voice Live (EU Data Zone) with its own identity and sets what the voice is
   told. The voice hands requests over and does no work itself. The redeem gives the relay the taf's `name` and the
   call's `zone`: asked its name or who or what it is, the voice says in the person's language that it's that taf, in
   tafs, and an AI (EU AI Act Art. 50(1)), never a person, and never names the AI model, its maker or an AI product.
   It says every date and time in the person's zone, never in UTC. Each spoken message to the taf says that zone and
   the time there too, as a typed message says the device's (`X-Time-Zone`, else the account's): kiff/agents' own date
   line is in UTC. Coach's instructions name it Gabi, its answer to the same question; the apps call it Coach.

### The call's own sounds (every app and watch: `VoiceCue`, `VoiceCues`)

The sounds the owner heard on the voice test page, made in code from its numbers, with no sound file: a **listening** tone each time the relay's `state` turns to `listening` (440 Hz rising to 880 Hz over 160 ms, at most 0.12), and the **working** taps while it's `working` (about 1.6 s of eight soft, uneven taps through a 2.4 kHz band-pass at 0.05, looped), stopped at the voice's first frame. They play on their own player beside the voice, never through its loudness and never up the microphone. On the raw microphone (`processed` 3) there are no taps, which it would hear through the whole wait, and the tone counts as voice for the echo's silence.

On Android and Wear OS, `VoiceCues` makes the same samples from the same numbers, the taps from the same seed. `VoiceSession` plays the tone each time the `state` turns to `listening`, starts the taps on `working` and stops them at the voice's first frame or when the state moves on. `AndroidVoiceAudio` plays each on its own static player with the voice's attributes, never through the voice's loudness. Where nothing cancels the echo (no echo canceller, on the loudspeaker: `echoUnguarded`) there are no taps, and the tone counts as voice for `EchoGate`'s silence. `VoiceCuesTest` pins the sounds and when they play.

## Languages

Each language the apps speak has its call data in `runtime/src/voice/languages.ts`, from Microsoft's own pages (the
speech model's languages, and the Speech to text locales):

- **The transcript's languages.** Microsoft's "Voice Live language support" page offers an automatic multilingual
  model, which detects the language spoken among 15 locales (zh-CN; en-US, en-GB, en-AU, en-CA, en-IN; fr-FR, fr-CA;
  de-DE; it-IT; es-ES, es-MX; ja-JP; ko-KR; hi-IN). It also offers a defined list of at most 10 locales, the first the
  primary one, each adding latency. So:
  - **An app language whose locale is one of the 15** (English, French, German, Spanish, Italian, Japanese, Korean,
    Hindi): no language is set, so Azure's automatic model hears what's said, French in an English app included.
  - **Any other app language** (Portuguese, Dutch, Polish and the rest): its locale first, then en-US, fr-FR, es-ES,
    de-DE and it-IT (`"pt-PT,en-US,fr-FR,es-ES,de-DE,it-IT"`). So French spoken in a Portuguese app is transcribed as
    French, not as Portuguese words. A language beyond those six, Japanese in a Portuguese app say, isn't covered:
    each locale added costs latency on every turn.
  - **No locale** (Serbian in Latin letters, Turkmen): no language set, so Azure detects it.
  - The locale is the language's likely one (CLDR, `Intl.Locale.maximize()`), except where Microsoft's list or our
    language differs: our `pt` is `pt-PT`, Bengali and Urdu are `bn-IN` and `ur-IN`. Nothing is guessed from the
    device or where it is.
- **Where a call may go badly.** The speech model doesn't list Albanian, Georgian, Bengali, Mongolian, Khmer, Lao and
  Turkmen ("the quality will be low"). A call in those still starts, and its start carries `language_line`: a sentence
  in that language saying the taf may not understand or speak it well yet, that English works best, or Chat. The app
  shows it as it is, before the call. Every language has its line written, so a language the data moves is covered.
4. **A send:** only the person's own transcribed words go, never the voice's note of them; each turn once, and never a
   turn from before the taf's last answer or the voice's last reply. It waits 2.5 s (longer while they're still
   talking, 8 s at most) so a stop can cancel it. Words that aren't a request yet are held, read back after 7 s of
   quiet and dropped on the quiet after that, or on a stop. At 60 s from the first word they're read back with the
   question too, never dropped unread; a turn still being said or transcribed is waited for first (15 s at most). Words
   a read-back has just said, and whose answer is still awaited, aren't read back again at 60 s: the quiet after that
   read-back decides. A hold with no words in it ends there. Dropped words are never sent.
5. **The answer:** links, addresses, ids, codes and long numbers are masked before the voice hears it (amounts too in
   the car). The addresses an answer or a held mail shows are read back whole, as written. A held send is said from
   KIFF's own record of it, and approving stays on the phone.
6. **A call has no length of its own (row 25):** no 10 minutes and no day's 30. It goes on while the person talks and
   the account's included minutes and credits pay.
   - **The hold grows as it runs low.** A check with under 2 minutes of the hold left (`VOICE.extendBelowSeconds`) makes
     tafs cloud ask KIFF for more of the same hold (`POST /v1/voice/holds/{id}/extend`, the hold's key and an
     `Idempotency-Key` naming the hold's length it starts from). KIFF adds at most 5 minutes, the included minutes first,
     then credits, and only as the hold runs low. One that adds less than 5 minutes, or that KIFF refuses for credits, is
     the last: the check says `more: false`, and the call ends at its hold's end as `credits`. One KIFF doesn't answer is
     asked again at the next check, and so is one KIFF calls early (`409 voice_extend_early`, its hold still covering more
     than its margin). KIFF ending the call's session there ends the call.
   - **What it holds is renewed while it's open, never past what's paid.** Each check renews the call's record, its
     credential and the account's open call for 11 minutes (`VOICE.recordMs`), never past a minute after what the hold
     has paid for (its open, its seconds and a check's 15 s: `coveredEnd`); an extend renews them to its new end. A
     check once the hold's seconds and a check have passed (`paidUntil`) ends the call as `credits`; a check after the
     record ran out is refused and renews nothing. Each extend renews KIFF's voice session to the same bound.
   - **One answer at a time.** The relay's own lines (a read-back, a status, an answer read out) are out-of-band
     responses, and Voice Live answers the person on its own: the relay keeps them from overlapping. A line asked for
     while an answer is in progress, or while the person is talking and Voice Live's answer to their turn is due, waits
     (each wait `TIMING.sayWaitMs`, 5 s at most). An answer in progress is one still being heard, not only one still
     being generated: Voice Live ends a response long before the app has played it, so a line waits for the voice's last
     word played (`playEnd`, or 1 s past the last audio when no end ever comes), and is said whole after it. The person speaking cancels by its id the line playing, and drops a
     waiting line about the moment (a nudge, a read-back, "didn't catch it", a status step); any other (the taf's
     answer, an approval, a result) is kept and said once their turn and its answer are done. A line the engine says
     over a turn that never ends (its words never came, the cap's read-back) doesn't wait for that turn again. A newer
     response replaces an older one: the older is cancelled, the app flushes it, and its audio never plays again.
   - **What the voice answers itself** is a closed list (`VOICE_ANSWERS` in `live.ts`): greetings, thanks, small talk,
     and how the call works (whether it can hear them, how to end the call, who it is, the date and time). Everything
     about the person's things (mail, messages, calendar, files, contacts, money, accounts, tasks, plans, what the taf
     has done or is doing) goes to the taf, however simple, with one holding word. Voice Live's own audio past that
     word, in the response that called `send_to_taf`, is stopped once more than `HOLD_WORD_MS` (1.2 s) of it has come
     after the call (`hold:trimmed`), so nothing of the voice's runs into the taf's answer; a holding word said after
     the call, not before it, still plays. With the relay's `VOICE_ALL_TO_TAF=on`, the voice keeps only greetings
     and thanks, and everything else goes to the taf (`VOICE_ANSWERS_ALL_TO_TAF`): a setting on the relay, no new code.
     Each call's ended line counts the turns the voice answered alone (`voice_alone`), those in more than eight words
     (`voice_alone_long`, an answer rather than a greeting), and whether the switch was on (`all_to_taf`), never a word.
   - **The voice's own words heard back are dropped** (`echo.ts`). A device whose echo cancelling is off, or a
     loudspeaker turned up, lets the microphone hear the voice. The relay keeps what the voice said (Voice Live's
     transcript of its own audio) for 20 s from its last word played, in memory only. Echo is heard while the voice plays,
     so only a turn that overlapped the voice being heard, or began within 0.5 s of its last word (`ECHO_AFTER_MS`), is
     checked: the same words said later are the person's, a confirmation that repeats the voice's question included. In
     such a turn, each sentence that closely matches what the voice said is dropped, logged `echo:dropped` with no text: never sent to the taf, never shown as the person's
     words, while the rest of the turn is kept as said. "Closely" is at least three words (two characters counting as
     one in Chinese, Japanese, Thai, Lao and Khmer), 80% of them found in the same order in one answer the voice gave.
     A word or two repeated on purpose ("tomorrow?") is the person's. At most 120 words of a sentence and of an answer are
     compared, so one long transcript never stalls a turn. A language
     written without sentence marks (Thai) has an echo dropped only as a turn of its own.
   - **The check's answer** carries `left_seconds`, `more` (whether more can be held) and `credits_per_minute`. The relay
     sets the call's end from it at each check. A tafs cloud that never says `more` ends calls at their first hold, as
     before.
   - **A warm nudge on silence.** A minute with nothing heard from the person (`TIMING.nudgeQuietMs`), and nothing held,
     sending or running, and the voice asks, in its own words and the person's language, whether they'd like to go on.
     30 s with no answer (`TIMING.nudgeWaitMs`) ends the call as `quiet`. Anything they say keeps it. Asked to stop
     reminding them, the voice calls its tool `reminders_off`: no nudge comes again in the call, and only
     3 minutes of complete quiet end it (`TIMING.quietFloorMs`, logged `ended:quiet:floor`); muted, those 3 minutes
     count from 5 minutes after the mute (`TIMING.mutedQuietMs`), as the nudge's wait does.
   - **Hanging up by saying so.** When the person says they're done, in any words and any language, the voice says a short goodbye and calls `end_call`; the call ends `TIMING.goodbyeMs` (4 s) later,
     as the hang-up does (`ended: hangup`, logged `end:goodbye`): a request still in its send window is cancelled at once,
     and nothing held is sent. It's the voice's judgement of their words, never a word
     list, and its prompt gives no example phrasings (`d-2026-12-05-no-intent-rules`); words inside a request for the taf
     never end the call. Nothing held is sent, and a run at work goes on.
   - **In the car** (`car: true`), the person's speech doesn't cut the voice off by itself (Voice Live's
     `interrupt_response` is off): road noise, a passenger or the radio would. The voice reads the person: when they want it
     to stop speaking or move on, it calls `skip` (a car call's tool only), which stops what it was saying
     (`voice:skip`). The tool texts say only what each tool is for, with no words to match. The app's stop button is the sure path: a tap while the voice speaks stops it at once (`voice:stop_tap`). In the car it also cancels a send still in its window, but a run already at work goes on; a second tap, the voice quiet, stops the run. Off the road a tap quiets the voice too, then cancels the send in its window or stops the run, as before. A car call starts only from a
     phone the app reports unlocked once since it connected to the car (`car_locked`).
   - **Credits running out.** With no more to hold and under 2 minutes left (`TIMING.lowCreditMs`), the voice is told
     once, at a pause, with the minutes and the rate, and tells the person (`low_credit` in the log). At zero the call
     ends as `credits`.
   - **Drawn as well as said** (the call-stays-alive design), only to an app that asks: every app installed before these
    messages ends a call on a type it doesn't know, so the relay sends `nudge`, `low_credit` and `minutes` only when the
    app's hello lists them in `reads` (`{type: hello, ticket, voice_session, reads: ["nudge", "minutes", "low_credit"]}`;
    other names are ignored, and a relay from before them ignores the field). An app without it still hears them. The relay tells the app `{type: nudge, on: true}` when the
     voice asks whether to go on, and `on: false` once it's answered (anything heard, something going on, or the app's
     `{type: keep_going}`); the app's `{type: reminders_off}` ("Don't ask again this call") is the voice's own tool. The
     low-credit line comes once as `{type: low_credit, left_seconds, credits_per_minute}`; the app counts it down, and
     the end still comes as `ended`. The call screen's minutes line follows the plan's included seconds through the call:
     each check answers `included_seconds_left` (the start's, less the seconds counted, since included minutes are used
     first), and the relay tells the app `{type: minutes, included_seconds_left}` when the whole minute changes and at 0,
     where the line turns to the credits line. `contracts/voice-call-socket.json` (`drawn_from_relay`) has their shapes.
   - **The facts block.** At most once a minute, the relay renews the voice's instructions with the call's length so
     far and, once no more can be held, the minutes left and the rate: data for the voice, never a rule.
   **The end:** a hang-up, an unanswered nudge, the credits, a withdrawn consent, a sign-out, or an app gone quiet (30 s with nothing
   from it, not even a ping's answer: `app_quiet`, above). Android's End call and
   leaving the call screen also send `POST /v1/me/voice/end` with the call's id (`{call}`, so only that call ends), since the relay's socket may already be gone; a refusal there
   changes nothing (`VoiceCalls.endOnCloud`, `VoiceCallsTest`). **Mute:** the app sends
   `{type: mute, on: true}` when the person turns their microphone off and `{type: mute, on: false}` when they turn it
   on, and sends silence frames while muted, never no frames (so a half-said turn ends as if they'd stopped, and the end
   line's frame counts still tell a muted call from a dead microphone). Muted, the nudge waits 5 minutes, not a minute,
   counted from the mute or from the end of whatever was going on (a run working, the voice speaking, a hold), whichever
   is later, so someone reading the chat with the call made small keeps it; unmuted, the minute starts again. A mute
   sent before the voice opens is kept. A repeated mute doesn't restart its 5 minutes. Mute changes nothing about the
   credits' end. The relay logs `mute:on`, `mute:off`, `nudge` and `ended:quiet:muted`. The relay reports the call's seconds every 15 s, and tafs
   cloud sends each count to the hold; a hold KIFF has settled ends the call. A check that fails is tried again at the
   next one, and the call ends when one fails 30 s or more after the last acknowledged count, or hangs that long. At the end the relay reports the last count
   with its own identity, so a call whose session is gone still ends; tafs cloud settles the hold once at that count,
   never below one already sent, and forgets its key. A settle that doesn't reach KIFF is done by KIFF itself after
   90 s of silence, at the last count plus 15 s. Then the relay signs the call's session out and logs the call's
   seconds and Voice Live's token counts, and what reached it, counts only: the app's audio frames and their bytes, the
   frames that came before the voice was open (dropped), and the times Voice Live heard speech start, and the turns the voice answered alone (`voice_alone`, `voice_alone_long`) with
   `all_to_taf`, and how often speech began while the voice was heard (`cut_in`): each stopped it (`cut_in_stopped`),
   except in the car, where speech alone doesn't (`cut_in_car`). An app that silences its microphone while the voice
   plays (an iPad on the raw microphone) counts none, since a cut-in reaches the relay only once the answer has played. A call that ended
   on quiet then says whether no audio came, or audio came and no speech was heard in it. Voice Live's token counts
   come only from its answers, so a call it answered nothing in reads 0 whether audio came or not.
   While a call is open, the app sends `{type: mic}` every 5 s with its own counts, whole numbers only: its
   microphone's buffers, how many converted and failed, their bytes, the channels and rate it captured at, and its
   socket's sends and failed sends, whether voice processing is still on (`processed`: 1 on; 2 an iPad's own echo-cancelled input; 3 voice processing given up for the raw microphone, when the session also leaves the voice-call mode for the plain one, so an iPad plays on the media volume; 0 plain), the loudest sample
   (`peak`, 0 to 32768), and its player's: the buffers of the taf's voice it handed to the player (`played`) and those the
   player dropped (`play_dropped`), so a call with no voice heard says whether the relay sent none or the app played none,
   and the voice's level while it spoke, 0 to 32768, as the relay sent it (`voice_rms`, `voice_peak`) and as the app played
   it after its own gain (`loud_rms`, `loud_peak`), so a call found too quiet says whether the voice came quiet or was
   played quiet; and on an iPad, why it didn't take the system's echo-cancelled input (`pad_ec`: 1 the system is too
   old, 2 not available on that device and route, 3 it threw; 0 it took it; absent off an iPad, or from an app before the key);
   the input the microphone's tap is on (`in_port`: 0 the device's own, 1 a Bluetooth hands-free, 2 a car, 3 another,
   4 none) and how many times the audio route changed during the call (`route_changes`), so a car call with no buffers
   says which input it listened to (absent from an app before the keys). The relay keeps the last one (at most one a second, also before the voice is open)
   and logs it on the call's end as `mic_*`, anything else in it left out, so a call the relay ends, which never gets
   the app's hang-up, still says where the audio stopped. A relay that doesn't know the message ignores it.

## What is kept

**A call's turns in the chat (`TAFS_VOICE_TURNS`, off until the words for it are live).** With it on, every turn of a
call is written in the taf's chat as it's said, the person's and the voice's, each marked as spoken
(`contracts/voice-call-turns.json`):

- **The write:** the relay posts `POST /v1/voice/calls/{call}/turns` with the call's session and credential, as its
  check, carrying `{turns: [{by: person | voice, text, at}]}` and nothing else. The account, the taf, the person and the
  chat all come from the call's record. Anything else in the post or a turn is refused (`voice_turns_invalid`).
- **Where:** the person's live chat with the call's taf for the first turns, and the same chat for every later turn of
  the call. tafs cloud keeps the chat's id and a count on the call's record, never a word.
- **The limits:** 10 turns a post, 2,000 characters a turn (the rest cut), 7,200 turns a call and 21,600 an account's
  day (UTC), one every 2 s of four hours and of twelve: with no call length (row 25) they only bound a stuck relay, each counted before they're written, so a failed write still uses them. Words are masked as a typed message's are.
- **Nothing happens because of a turn:** no run, no card answered, no held call let go. A turn is never what the
  person typed before a card (`typedBefore`), and KIFF's Card is answered only on the device, under its key
  (`approval.ts`), so spoken words, read now or later, are never a yes.
- **Who sees them:** the chat read carries them only to an app that asks with `?spoken_turns=1`, as messages with
  `spoken: true`, `from: owner` for the person and `from: voice` for the voice, which is never shown as the taf's answer.
  The voice's own turns go only to an app whose build reads them (`TAFS_VOICE_TURN_BUILDS`, written as
  `TAFS_VOICE_MIN_BUILDS` is, read from `X-Tafs-App`): unset, unreadable, an older build, a platform it doesn't name, or
  no build, and that app gets the person's spoken turns alone. A build that knows only the owner and the taf would fail
  its whole chat read on one, or draw it as the taf's. Every other reader gets the chat as before. The data export keeps
  them, marked spoken.
- **How an app draws them:** a `voice` turn carries the name "The voice" (`voice.turn.voice`) where a taf's answer carries
  the taf's name, so it's never read as the taf's answer, and every `spoken: true` turn, the person's and the voice's,
  carries the mark "Said in a call" (`voice.turn.said_in_call`). Both are plain lines in every language, and a test keeps
  them free of the taf's name (`app/strings/test_strings.py`). Both are held (`app/strings/held.json`): a served words
  pack never carries them, so they change only with a build, and the test covers every line an app can show. The call screen's "The voice's note · not sent to your taf"
  stays on the call screen only: in the chat, a later run reads the turns as spoken.
- **The call made small:** a bar over the taf's chat with the status as on the call screen (`voice.call.listening`, `thinking`, `speaking`), the call's time,
  Mute and End call (`voice.call.end_call`); a tap on the bar opens the full call screen. Its own lines: Mute and Unmute
  (`voice.call.mute`, `voice.call.unmute`), the status while muted (`voice.call.muted`, "Muted": the voice hears nothing
  until Unmute, so the bar never says it's listening then), and the bar's screen-reader name (`voice.call.bar_label`, "Open
  the call with {taf}"). The call screen's chevron makes the call small (`voice.call.minimize`, "Make the call small", its
  screen-reader name), and on phones the back gesture does the same; neither ever ends the call. They're served, not held (`app/strings/served_ok.json`), and a test keeps Mute and Unmute apart and
  the muted status off the listening, thinking and speaking lines, and the chevron's name off End call's, in every language
  (`app/strings/test_strings.py`).
- **The order to turn them on:** each app's reader first (an unknown `from` left out, never a failed read; `voice` drawn
  as the voice's line; `X-Tafs-App` sent), then `TAFS_VOICE_TURN_BUILDS` set to those builds, then `TAFS_VOICE_TURNS`.
- **How long:** they're `spoken_turn` events in kiff/agents, kept as messages are (30 days) and erased with the chat and
  by Delete account. Only counts are logged (`voice_turns_written`, `voice_turns_dropped`).
- **At 10,000 users:** what bounds the writes is in the code: 7,200 turns a call (`VOICE.turnsPerCall`) and 21,600
  turns an account's day, UTC, across its calls (`VOICE.turnsPerDay`). What bounds them in practice is the credits:
  past the included minutes a call uses 20 credits a minute. A turn is cut at 2,000 UTF-16 units, so at most about
  6 KB in UTF-8.
  - **Each turn:** one event write in kiff/agents (DynamoDB, at most 7 write units). Each post (1 to 10 turns) adds two
    one-unit swaps in tafs cloud: the day's count and the call's record. So a turn costs at most 9 write units.
  - **Everyone at the day's cap:** 10,000 × 21,600 is 216 million turns a day, about 2,500 a second, and at most
    1.9 billion write units. At on-demand list prices that's about US$2,400 a day, plus at most 1.3 TB of new turns a
    day, kept 30 days. Only twelve hours of calls a day for every account reach it, which would use 14,400 credits an account a day.
  - **A likelier day:** one 5-minute call each, about 40 turns of about 150 characters. That's 400,000 turns, about
    5 a second, about 1.2 million write units, about US$1.50 a day, and about 60 MB a day (1.8 GB kept).
- **kiff/agents' half:** the route that appends them with no run, and a later run reading them as spoken, never as
  typed, is kiff/agents' own change. Until it's live, the switch stays off.

No audio, anywhere. Words that were sent are the taf's message, kept as a typed one is. When a call ends, the taf's chat is read again at once and lands at its newest message, so what was said and answered is in view with no tab switch (the voice says the rest is in the chat). Android names itself to tafs cloud on every signed-in request, `X-Tafs-App: android/<versionCode>` (`TafsCloud.app`), and it asks for a call's turns (`?spoken_turns=1`) on every thread read, Coach's included: the person's spoken words are drawn with "Said in a call" and the voice's lines as "The voice", never as the taf's answer, and a spoken turn is never offered as Retry or matched to a typed message. A chat message from a sender it doesn't draw is left out of the thread, never a failed read. Android also reads it each time a message goes to the taf during the call, so the run it starts is followed as it works and its answer is in the chat when the call ends; and it reads it again when the call ends on its own and when the person leaves it (`VoiceCalls`, `ended`). The call's start and a taf's message carry the device's IANA zone (`X-Time-Zone`), which tafs cloud checks and uses for the dates and times it says, else the account's zone. Words not sent live in the
relay's memory for the call only. The relay's logs carry codes and counts, never a word anyone said, and never an
error's own text.

When the call screen closes, Android's chat comes back at its newest message, where the call's sent words and the taf's
answer are, and follows what arrives next, whatever was read back before the call (`TafChatView`).

Every request the iPhone and iPad make to tafs cloud, a call's start and a taf's message included, carries the device's
IANA time zone in `X-Time-Zone`, as Android's: the taf and its voice say dates and times where the person is.

On the iPhone and iPad the microphone joins the audio engine's graph through a muted mixer, so its input is pulled with
voice processing on. A capture that has heard nothing at all 3 s in (no buffer converted, or only exact zeros) starts
again with voice processing off; without it the voice may hear itself on the loudspeaker, which a headset avoids.
The speaker's side (the mixer to the output, then the player) is joined only after voice processing is switched, in each
capture: the switch changes the output's format, and a player joined before it played nothing on an iPad. A call's start
waits at most 15 s for tafs cloud, so Talk, off while it waits, comes back even when the start went over a line that dropped.

While a call is open, the iPhone and iPad send the relay their microphone's and socket's counts every 5 s, as a message of
its own: `{"type":"mic","buffers","converted","failed","bytes","channels","rate","sent","send_failed","processed","peak","played","play_dropped","voice_rms","voice_peak","loud_rms","loud_peak","in_port","route_changes"}`
(`processed` 1 while voice processing is on, 0 once it fell back for a tap that heard nothing, 2 on an iPad using the system's echo-cancelled input instead; on an iPad, `pad_ec` says why that input wasn't taken: 0 it was, 1 an iPadOS before 18.2, 2 not available on that iPad and route, 3 the session refused it, and no key off an iPad; `in_port` the input the tap is on, 0 the device's own, 1 a Bluetooth hands-free, 2 a car, 3 another, 4 none, and `route_changes` how many times the audio route changed during the call; on that raw path, with no echo cancelling, the app sends silence of the same length while the voice it queued is still playing and for 0.3 s after, so the relay never takes the taf's own answer as a turn, and the iPad's voice goes back to −16 dBFS; `peak` the loudest sample, 0 to 32768; `played` and
`play_dropped` the taf's frames the speaker took and couldn't take, so the relay's end says whether the taf was heard;
`voice_*` and `loud_*` the voice's level as it came and as played, 0 to 32768, which the relay logs on the call's
end), whole numbers
only, never audio or words. Once the relay keeps the last `mic` and logs it on `ended`, a call the relay ends for hearing
nothing still says whether the microphone heard, converted and sent; a relay that doesn't know `mic` ignores it.

A call that ends without the person hanging up (the relay ended it, the line went, the microphone was refused) closes its
screen by itself on the iPhone and iPad (`VoiceCalls.changed`): the person is back in the taf's chat, with why it ended
above the box and Talk to tap again, never on a dead call under End call. Their own End call closes it with no line.

On the iPhone and iPad, the moment a call is over (the relay ended it, or the person hung up) the app reads that taf's chat
again (`VoiceCalls.onEnded`, `AppModel.callEnded`), so the call's words are there as the screen closes, not at the
chat's next read, which waits while nothing is at work.
