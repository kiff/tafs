# Play Data safety: what the store listing declares

What Google Play shows for tafs (`dev.kiff.tafs`) under Data safety, read from the public
store page on 15 Dec 2026. The answers live in Play Console › App content › Data safety; this
file records them so a privacy check can compare them with what the app and tafs cloud do.

**When the form changes in the console, this file changes in the same turn.** Play shows no
last-updated date for the form, so the read date above is the record.

## Shared with other companies

None declared: "doesn't share user data with other companies".

## Collected

| Category | Types | Purpose | Optional |
| --- | --- | --- | --- |
| Device or other IDs | Device IDs | App functionality; fraud prevention, security and compliance | No |
| Photos and videos | Photos | App functionality | Yes |
| Personal info | Name, email, user IDs | App functionality, account management | No |
| Personal info | Phone number | App functionality | Yes |
| Files and docs | Files and docs | App functionality | Yes |
| App activity | App interactions, other user-generated content | App functionality | No |
| Financial info | Purchase history, other financial info | App functionality | Yes |
| Messages | Emails | Not given in the 15 Dec read | Yes |
| Messages | Other in-app messages | App functionality | No |

Not declared in the console: Audio (to enter, below), Location.

## To enter in the console

The apps collect this, and the form doesn't declare it yet. Each row moves up to "Collected"
once it's entered in the console and read back from the store listing.

| Category | Types | Purpose | Optional |
| --- | --- | --- | --- |
| Audio | Voice or sound recordings | App functionality | Yes |

- **Audio:** a call on the phone sends the microphone to tafs' voice relay over `wss://` while
  the call is open (`android/voice`, `VoiceSession`), after the person allows the microphone.
  Calls are a choice, so it's optional. Whether it can be marked "processed ephemerally" is
  confirmed before it's entered.
- Dictation on the phone, and the phone's transcription of a watch recording, use the phone's
  on-device recognizer only (`DeviceSpeech`, `VoiceInbox`): no audio leaves the phone.
- Dictation on the watch uses the watch's system speech recognizer
  (`SpeechRecognizer.createSpeechRecognizer`, `android/wear`, `Listener`), the watch's own
  service, not tafs'. Whether Play counts that as collected is confirmed before entering; if it
  does, it's the same Audio row.

## Security practices

- Data is encrypted in transit.
- People can ask for their data to be deleted.
