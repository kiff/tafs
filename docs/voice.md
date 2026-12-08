# Talking to a taf

A person can talk to one of their tafs: a call from the taf's chat. What they ask goes to the taf as their own words,
a message in that chat like a typed one, and the taf's answer is spoken back. Voice calls are off until consent A is
signed and the switch (`TAFS_VOICE`) is on for the account.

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

- **Talk:** a taf's chat, never Coach's, shows Talk beside the box once tafs cloud says calls are on (`on`) and consent A is
  given or can be drawn whole (`app/VoiceCalls.kt`, `VoiceUi.talkable`). The first tap asks for the microphone, then shows
  consent A if it isn't given; Allow sends the yes and then starts the call. The start goes to tafs cloud's id for the
  taf (`Taf.cloudId`, as the chat's reads do), never the KIFF agent the app keys the taf by, and a taf tafs cloud doesn't run
  starts nothing (`VoiceCalls(cloudId = …)`). A refused start shows tafs cloud's words for
  it, above the box: its `line` in the app's language; a tafs cloud from before `line` shows its message. The app keeps no
  line of its own for any refusal code; a microphone refused on the phone says so in the app's words, and nothing starts. The
  line shows only where it was asked: on the chat of the taf that tried the call, or in Account for its switch, never on
  another taf's chat (Android: `VoiceUi.errorFor`).
- **The call** (`views/VoiceViews.kt`, `kiff/VoiceSession.kt`): a full screen with the taf's name, the line on where the
  voice goes, what the relay says it's doing (connecting, listening, thinking, speaking), the words as heard and the voice's
  note. Tapping the middle is the stop; End hangs up;
  Chat hangs up and goes back to the chat, where the results are. An ended call says why and closes: the relay's `credits`
  is "your voice minutes and credits ran out", `time` the call's time limit, `day` no voice minutes left today, and any other
  reason "The call ended."
- **The socket** is OkHttp's WebSocket (pinned at 4.12.0), used for nothing else: the platform's TLS as it is, no
  interceptor, cache or redirect, `wss://` only, and one client for the app. The hello goes first with the ticket and session, or the call ends after 5 s; the
  microphone streams only after it. A text the contract doesn't name ends the call; audio that isn't whole 16-bit PCM of at
  most 16 KB is dropped. A failure is logged as a fixed code, never its text. Every end closes the socket, stops the
  microphone and the speaker, and lets go of the ticket and session.
- **Audio** (`kiff/AndroidVoiceAudio.kt`): 16-bit PCM, mono, 24 kHz both ways, in communication mode with the phone's echo
  cancelling and noise suppression where it has them, on the loudspeaker unless a headset is connected. Nothing is kept.
- **Account › Voice:** a switch, on while consent A is given. Turning it off withdraws consent A, which ends a call at once;
  turning it on shows consent A, with no call after it. Signing out hangs up.
- The minutes line, under the line on where the voice goes, is the start's: "Included minutes left this month" from
  `included_seconds_left` while a whole minute is left (rounded down), else "This call uses credits: N a minute" from
  `credits_per_minute`. A start without them draws no line. The start's `day_left_seconds`, the day's safety cap, is never
  shown as minutes left.
- **The language line** (Android): where the start carries `language_line` (a call in the app's language may go badly),
  the call screen draws it under the minutes line, as tafs cloud wrote it, until the call ends. A start without it, or
  with a blank one, draws nothing (`VoiceCallState.languageLine`).

### On iPhone and iPad

- **Talk:** a taf's chat (`TafChatView`), never Coach's, shows the 56-point mascot button just above the box at its end side,
  with a visible Talk under it (the approved voice design, pick F); its face
  shows the taf's state (Idle, Working, Needs you), and Success for one bounce when a result the open chat showed
  at work comes back done with something to show (`TalkButton.succeeded`, the same rule as Android's). It shows once tafs cloud says calls are on, and not on a chat whose read says
  `voice.available: false` or sends one it can't read, and
  consent A is given or can be drawn whole (`App/VoiceCalls.swift`, `talkable`). The call starts with **tafs cloud's id**
  for the taf, from `cloudTaf(for:)` as the chat's reads send it, never the KIFF agent the app keys a taf by (a call on
  the agent's id is refused `not_your_taf`); `VoiceCallTests` fails if the request or the chat names another id. The
  first tap asks for the microphone, then shows consent A if it isn't given; Allow sends the yes and then starts the call.
  A refused start shows tafs cloud's `line` above the box, else its words or message.
- **Consent A** (`KIFF/VoiceCall.swift`, `VoiceConsentRead.drawable`): drawn only whole, with the SHA-256 checked over
  exactly the words shown (`title\nbody\n[allow] [not_now]\n`); the sheet and the call's screen are presented once,
  for the whole app (`TafsApp`, `VoiceSurfaces`). An answer that comes back after a sign-out (a start, a yes, a read)
  is dropped: the next person never gets the last one's call. A refused call's line shows on that taf's chat only.
- **The call** (`Views/VoiceViews.swift`, `Services/VoiceSession.swift`): the mascot in its Calling state at the call's
  size (tapping it is the stop), the status right under it and the latest words under that, About voice (consent A's
  words, to read again) and one End call, which hangs up and goes back to the chat. The call is dark in every theme, and the app
  going to the background ends it, so no call runs unseen. The same rules as
  Android's: the hello sent as the socket opens (the relay's 5 s count from the open; the socket itself has 30 s to
  open, a slow network's TLS and the relay's cold start included: the session sets no idle timeout (on URLSession it would end an open call after a quiet stretch), and a socket that fails before it opens is dialled once more after 1 s; a failure is logged as `voice_socket_failed status= opened= after_ms=`, numbers only), then the microphone, and a hello that fails to send ends the call; a text the contract doesn't name ends the call; audio
  that isn't whole 16-bit PCM of at most 16 KB is dropped; every end closes the socket and stops the microphone and the
  speaker. The socket is URLSession's WebSocket on its own ephemeral session, `wss://` only, no redirect followed, no
  cache or cookies. Audio is `AVAudioEngine` in `.voiceChat` mode with voice processing, converted to and from 16-bit
  PCM, mono, 24 kHz.
- **Account › Voice:** a switch, on while consent A is given; off withdraws it, which ends a call at once. Signing out,
  or another account, hangs up.

## A call

1. **The start** (`POST /v1/tafs/{id}/voice/session`): tafs cloud checks the switch, consent A, that the taf is the
   person's and isn't Coach, the day's minutes and that no call is open, then asks KIFF for the call's own session,
   which reaches only this taf, with the call's hold for the day's minutes left: the plan's included voice seconds
   first, then credits at 20 a minute (`402 voice_credits` or `402 no_plan` when a minute's call isn't covered, and `402 company_limit` when a Company account's calls go past its credits and its monthly spend limit is reached). Each of
   these, and `voice_unavailable` and `429 voice_day_used`, also carries `line`: its sentence in the app's language
   (`Accept-Language`, its base language, else English), for the app to show as it is. `no_plan` carries the same sentence as `words` too, since the runs' `no_plan` has its own `words` and an app that draws `words` would show the runs' line. On `voice_credits` it's the same
   on every plan: the minutes and credits are used; add a pack or wait for the plan to renew.
   So do `409 voice_open` (a call already open on the account), `401 session_ended` (sign in again), `403 voice_off`,
   `403 coach`, `403 not_your_taf` (the taf isn't ready for a call yet) and `403 device_session_required` (a call starts
   from the app on a signed-in phone or computer). Other refusals carry only their code and English error, among them
   `403 not_shared` (the person may see the taf but not use it: an admin shares it with them, as for a message) and
   `503 voice_unread` (the taf or KIFF's answer for it couldn't be read: try again; never said as "not yours"). A session with no hold starts no call. It answers the relay's address, a one-time ticket (60 s), that session, how
   long the call may last, the included seconds left and the credits a minute. Where a call in the app's language may
   go badly, it also answers `language_line` (below). It keeps only hashes of the ticket
   and the session, and the hold's key in the call's record, never in an answer or a log.
2. **The socket:** the relay scales to zero between calls and takes longer to start than an app waits, so a start wakes it while KIFF answers: a GET of the relay's own `/healthz` (its `wss://` address's host), never awaited, its answer ignored, made only once the start's own checks have passed. The app opens the relay's socket and sends the ticket and the session first, within 5 s. The relay
   redeems the ticket with its own identity; tafs cloud opens the call's hold, and only then does the relay get the
   call's credential, which never reaches the app. A hold that won't open ends the call there. The relay's identity token has 5 s and the redeem 15 s: one that doesn't answer in time closes the socket with 1008 (`identity_timeout`, `redeem_timeout` in the relay's log), never a socket left waiting. The relay logs each step before the call opens (`hello`, `redeemed`, `open`), so a call that stops says where. A ticket that isn't redeemed never reaches Azure, and once it has run out its call no longer holds the
   account: the next start ends it as not redeemed. A start on the same sign-in (the same device) ends its unredeemed
   start at once, ticket or not: an app that left the chat with a start on its way drops it, and can't end it, since
   the call's credential never reaches the app. Only the same sign-in, as KIFF replaces a person's voice session only
   when it's asked on the same parent session: a start on another of the person's devices waits out the ticket, like
   another person's, and KIFF may still refuse it until the first device's voice session lapses (up to 11 minutes).
   A start still being made, and a call the relay has redeemed and keeps checking, hold the account. A redeemed call with no check for two checks' time (30 s) since it opened or last checked has lost its relay (one that gave up on a redeem that answered late, or crashed): the next start ends it as `relay_silent` at the seconds already counted, and settles its hold there. A failed start frees only its own
   slot.
3. **The voice:** the relay opens Azure Voice Live (EU Data Zone) with its own identity and sets what the voice is
   told. The voice hands requests over and does no work itself.

## Languages

Each language the apps speak has its call data in `runtime/src/voice/languages.ts`, from Microsoft's own pages (the
speech model's languages, and the Speech to text locales):

- **The transcript's locale.** The relay asks Voice Live to transcribe in the app language's locale, then English
  (`"pl-PL,en-US"`), so a person who speaks English with a Polish app is still transcribed. The locale is the
  language's likely one (CLDR, `Intl.Locale.maximize()`), except where Microsoft's list or our language differs: our
  `pt` is `pt-PT`, Bengali and Urdu are `bn-IN` and `ur-IN`. Serbian in Latin letters and Turkmen have none, so their
  language is detected. An English app sends English alone. Nothing is guessed from the device or where it is.
- **Where a call may go badly.** The speech model doesn't list Albanian, Georgian, Bengali, Mongolian, Khmer, Lao and
  Turkmen ("the quality will be low"). A call in those still starts, and its start carries `language_line`: a sentence
  in that language saying the taf may not understand or speak it well yet, that English works best, or Chat. The app
  shows it as it is, before the call. Every language has its line written, so a language the data moves is covered.
4. **A send:** only the person's own transcribed words go, never the voice's note of them; each turn once, and never a
   turn from before the taf's last answer or the voice's last reply. It waits 2.5 s (longer while they're still
   talking, 8 s at most) so a stop can cancel it. Words that aren't a request yet are held, read back after 7 s of
   quiet and dropped after that, on a stop, or 60 s from the first word; dropped words are never sent.
5. **The answer:** links, addresses, ids, codes and long numbers are masked before the voice hears it (amounts too in
   the car). The addresses an answer or a held mail shows are read back whole, as written. A held send is said from
   KIFF's own record of it, and approving stays on the phone.
6. **The end:** a hang-up, 30 s with nobody speaking, 10 minutes, the day's 30 minutes, a withdrawn consent or a
   sign-out. A call that reaches its length ends saying what set it: `credits` when the hold's minutes and credits cut
   it short, `day` for the day's minutes, `time` otherwise. The relay reports the call's seconds every 15 s, and tafs
   cloud sends each count to the hold; a hold KIFF has settled ends the call. A check that fails is tried again at the
   next one, and the call ends when one fails 30 s or more after the last acknowledged count, or hangs that long. At the end the relay reports the last count
   with its own identity, so a call whose session is gone still ends; tafs cloud settles the hold once at that count,
   never below one already sent, and forgets its key. A settle that doesn't reach KIFF is done by KIFF itself after
   90 s of silence, at the last count plus 15 s. Then the relay signs the call's session out and logs the call's
   seconds and Voice Live's token counts.

## What is kept

No audio, anywhere. Words that were sent are the taf's message, kept as a typed one is. When a call ends, the taf's chat lands at its newest message, so what was said and answered is in view (the voice says the rest is in the chat). Words not sent live in the
relay's memory for the call only. The relay's logs carry codes and counts, never a word anyone said, and never an
error's own text.
