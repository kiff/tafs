# App Store App Privacy: what the listing declares

What the App Store shows for tafs (app id 6822760338: iPhone, iPad, Mac, Apple Vision and Apple
Watch share one record) under App Privacy. It was read from the public store page (US storefront)
on 15 Dec 2026. The answers live in App Store Connect › App Privacy. This file records them so a
privacy check can compare them with what the apps and tafs cloud do. It is the Apple counterpart
of `android/play/data-safety.md`.

**When the answers change in App Store Connect, this file changes in the same turn.** The public
page shows no last-updated date, so the read date above is the record.

## Data used to track you

None declared.

## Data linked to you

All of it is for one purpose: App Functionality.

| Category | Types |
| --- | --- |
| Purchases | Purchase History |
| Contact Info | Email Address, Name |
| User Content | Photos or Videos, Other User Content |
| Identifiers | User ID, Device ID |
| Usage Data | Product Interaction |
| Other Data | Other Data Types |

## Data not linked to you

None declared.

## To enter in App Store Connect

The apps collect this, and the answers don't declare it yet. Each row moves up to "Data linked
to you" once it's entered and read back from the store page.

| Category | Type | Purpose | Why |
| --- | --- | --- | --- |
| Audio Data | Audio Data | App Functionality | A call sends the microphone to tafs cloud's voice relay, and on to Microsoft's speech service in the EU, while the call is open (`ios/Tafs/Services/VoiceSession.swift`). That service may keep audio briefly to check for misuse (tafs' privacy page), which is longer than it takes to serve the call. So it counts as collected. |

- Dictation on the iPhone uses on-device recognition only (`Dictation.swift`), and the watch's
  recording for Coach is turned into text on the iPhone and then deleted (`project.yml`, the
  watch's microphone line): no audio leaves the person's devices, so neither adds a row.
- A call's words reach the taf's chat as text, which "Other User Content" already covers.

## To check

- **Phone Number (Contact Info):** Play declares a phone number (optional). The iPhone app sends
  one when the account holder pairs a sender with a WhatsApp door: the sender's number, typed in
  the pair sheet (`door.pair_hint.phone`, `DoorsView.swift` PairSheet → `DoorsModel.pair` → tafs
  cloud). It's another person's number, but Apple asks for what the app collects, so Contact
  Info › Phone Number likely belongs here. The buyer's phone (`buying.buyer_phone`) is in the
  words only: no iPhone or Android screen asks for it today.
- **Emails or Text Messages (User Content):** Play declares Emails, since the mail doors read
  and send email. The iPhone app does more than show a door's messages (`KnockCard`): the account
  holder can answer a writer the taf couldn't help, and the text typed goes to tafs cloud, which
  sends it as that door's email or message (`DoorsModel.answer(_:text:)` → `answerReply`). A held
  reply is sent by its hash only, but its text was drawn from tafs cloud. So User Content › Emails
  or Text Messages likely belongs here, for App Functionality, linked to the person.
