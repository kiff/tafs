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
| Personal info | Phone number | App functionality (see the note below) | Yes |
| Files and docs | Files and docs | App functionality | Yes |
| App activity | App interactions, other user-generated content | App functionality | No |
| Financial info | Purchase history, other financial info | App functionality | Yes |
| Messages | Emails | App functionality (to confirm in the console) | Yes |
| Messages | Other in-app messages | App functionality | No |

- **Emails' purpose:** the public listing didn't show it. On Android, a taf's door (in its Setup) lets the owner answer a door's
  writer in their own words (`TafsCloud.ownReplyBody`), and tafs cloud sends it as that door's email, so the purpose is App functionality, as
  on the iPhone. Confirm the console says so at the next Data safety pass.
- **Phone number:** no Android screen asks for one (`buying.buyer_phone` is only in `Words.kt`, and a door's pair hint comes
  served). The declared line most likely stands for a WhatsApp sender's number, paired to a door. Confirm what the console's
  line rests on at the same pass.

Not declared in the console: Audio (to enter, below). Location isn't declared, and rightly:
neither app asks for a location permission.

## To enter in the console

The apps collect this, and the form doesn't declare it yet. Each row moves up to "Collected"
once it's entered in the console and read back from the store listing.

| Category | Types | Purpose | Optional |
| --- | --- | --- | --- |
| Audio | Voice or sound recordings | App functionality | Yes |

- **Audio:** a call on the phone sends the microphone to tafs' voice relay over `wss://` while
  the call is open (`android/voice`, `VoiceSession`), after the person allows the microphone.
  Calls are a choice, so it's optional. It's not "processed ephemerally": Microsoft's speech
  service may keep audio briefly to check for misuse (tafs' privacy page). It's not shared:
  that service processes it for tafs. A call's words reach the taf's chat as text, which
  "Other in-app messages" already covers.
- Dictation on the phone, and the phone's transcription of a watch recording, use the phone's
  on-device recognizer only (`DeviceSpeech`, `VoiceInbox`): no audio leaves the phone.
- Dictation on the watch uses the watch's own speech service (`SpeechRecognizer`,
  `android/wear`, `Listener`), not tafs': no audio comes to tafs, so it adds no row.

## Security practices

- Data is encrypted in transit.
- People can ask for their data to be deleted.
