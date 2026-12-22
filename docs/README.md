# tafs documentation

How tafs works, feature by feature, as the code has it. Each page names the files it
describes, so you can go from a behaviour to its code and back.

**A change that adds or changes a feature updates its page in the same pull request.**
A page that no longer matches the code is a bug (see [AGENTS.md](../AGENTS.md)).

## The pages

| Page | What it covers |
|---|---|
| [How tafs fits together](#how-tafs-fits-together) | The app, tafs cloud, kiff/agents, KIFF and planque, and who decides what |
| [scale.md](scale.md) | What breaks at 1,000 and 10,000 users, ranked by what breaks first, each with its owner and a fix, and the target for every device |
| [runtime.md](runtime.md) | What a taf runs on (kiff/agents), its definition and KIFF's skill, and tafs cloud |
| [tafs.md](tafs.md) | A taf: its job, definition, schedule, runs, reports, memory, Record, pausing and removing it |
| [taf-screen.md](taf-screen.md) | The app's screens: the bar, Record by taf, a taf's four tabs, Setup › Starts when and Results go to, Account › Alerts, dark |
| [chat.md](chat.md) | A taf's chat: sending, the streamed answer, the work block, held calls in the chat, steering, Stop, chats and archives |
| [voice.md](voice.md) | Talking to a taf: consent A, a call's start, the relay, what is sent and when, and what is kept |
| [coach.md](coach.md) | Coach mode: making a taf, connecting tools, improving a taf, versions, trials, and Coach's own tools |
| [approvals.md](approvals.md) | Held calls: how they reach the owner, how an answer is signed, what happens next, halting |
| [report-payment.md](report-payment.md) | Report this payment: a payment you didn't expect, reported from its receipt; KIFF keeps the receipt and the taf is halted |
| [purchases.md](purchases.md) | A held purchase on the phone: KIFF's words for the case, Show more, Approve once from its own card, the signed purchase line (the contract) |
| [commerce.md](commerce.md) | Shopping in a chat (v1 contract on example data, not served yet): searches and shop lines, product cards, a cart per shop, KIFF's purchase case and order, refusals |
| [commerce-guides.md](commerce-guides.md) | How an app draws shopping in a chat: the 14 guides (products, shop lines, late finds, links, the cart, checkout, saved carts, refusals, receipts, photo search, testing), each tied to the contract fields it rests on |
| [allow-from-now-on.md](allow-from-now-on.md) | A held call's third answer: the narrowest Card change that would have let it go, what it would have done, one signature (the contract) |
| [languages.md](languages.md) | The eight languages, the glossary every surface uses, and how the person's language is chosen |
| [store-listing.md](store-listing.md) | The Play Store listing in English and the seven other languages, each reviewed against the glossary |
| [release-notes.md](release-notes.md) | What each Android release says in Play's "What's new", in the eight languages |
| [accounts.md](accounts.md) | Signing in, roles, people and groups, sharing a taf, usage, plans and purchases, the time zone, deleting the account |
| [attachments.md](attachments.md) | Photos and files on a message |
| [coach-drives-the-app.md](coach-drives-the-app.md) | Coach drives the app, for the person running tafs: starting and stopping a drive, what Coach can't do, and what it never sees |
| [drive.md](drive.md) | The drive's contract between tafs cloud and the apps: routes, the stream, requests and results, never confirming, never captured, and how a drive ends |
| [secure-connection.md](secure-connection.md) | The secure sheet for an app's key (its words from tafs cloud, Paste the key, Details, the receipt) and one signature for the key and its Card (the contract) |
| [connect-apps.md](connect-apps.md) | Connect apps, for the person running tafs: connecting, what you approve, what a taf can do, app events, the Slack door vs an action, disconnecting |
| [chrome-panel.md](chrome-panel.md) | The Chrome panel (design, not built): watching a taf work, a step handed to the person, approving in the panel with the computer's passkey, never a password alone |
| [chrome-e2e.md](chrome-e2e.md) | The Chrome extension's end-to-end tests: the real extension in Chromium, paired with a fake planque and phone that sign with test keys, driven on local sites, with no model anywhere |
| [chrome.md](chrome.md) | tafs in your Chrome (behind a switch): the extension, pairing from the phone, the signed steps between it and planque, what it refuses, and its tests (the contract) |
| [doors.md](doors.md) | Doors: email, Slack and WhatsApp addresses a taf takes work from |
| [reliability.md](reliability.md) | Reliable work, being built: accepted work kept, crashes recovered, nothing paid twice, results delivered |
| [api.md](api.md) | tafs cloud's HTTP API, every route |
| [ios-app.md](ios-app.md) | The app's code: its model, screens, services, launch arguments and tests |
| [mac-app.md](mac-app.md) | The Mac app (macOS 13 and later): the iPhone and iPad app built with Mac Catalyst, what differs from the iPad, its tests, and what isn't done yet |
| [parity.md](parity.md) | Every feature on every device (iPhone and iPad, Mac, macOS 12, Windows, Linux, Android, the watches, the Chrome extension): done, partial, not started, or not for it and why |
| [web.md](web.md) | tafs on the web (tafs.kiff.dev, being built): the apps ported to a browser tab, signed in with KIFF view-only, every approval on the phone; its sign-in, what it keeps, Home, the chats and the AI-data consent, Needs you, adding the browser with the phone and asking it, its words, the page's rules and its tests |
| [vector-coverage.md](vector-coverage.md) | Which client's tests run each shared vector and contract, at each repository's commit and pin, and the files each has no test for (made by `scripts/vector_coverage.py`) |
| [files.md](files.md) | Files: what the tafs deliver in their runs, kept 30 days, shared as the file itself, seen by everyone on the account (iPhone and iPad, behind a switch) |
| [watch-app.md](watch-app.md) | The Apple Watch companion (watchOS 10 and later): what it does in v1, how it reaches tafs cloud and KIFF through the iPhone, and where its code is |
| [computer-passkeys.md](computer-passkeys.md) | How a computer approves with a passkey: a Mac with Touch ID, Windows Hello, and a USB security key or the phone for a Mac without Touch ID and Linux; what a passkey approval carries |
| [android-app.md](android-app.md) | The Android app's code: building and testing it, its packages, signing, releases |
| [watch-ask.md](watch-ask.md) | Asking from the watch: tafs cloud's signed route, Coach's watch-only conversation that hands the request to one taf, and the checked result line |
| [watch-wear.md](watch-wear.md) | The Wear OS watch (Wear OS 3 or later): a companion to the Android app that asks the phone, holds no keys, and what it may and may not do |
| [data.md](data.md) | Where every piece of data lives, for how long, and who deletes it |
| [kiff-decides.md](kiff-decides.md) | How KIFF decides every taf action, with the first held calls on a phone |
| [screenshots.md](screenshots.md) | The apps' screenshots, iPhone, iPad and Android, light and dark, and where each set comes from |
| [needs-from-kiff.md](needs-from-kiff.md) | What tafs needs from KIFF, and where each need stands |
| [maintaining.md](maintaining.md) | Repository controls, merging and releasing |

## Why you can trust it

- **Signed approvals.** An answer to a held call is signed with the phone's key and checked
  by KIFF, so no server can answer for the person ([approvals](approvals.md#how-an-answer-is-signed)).
- **Receipts the phone checks.** Each call in the Record opens KIFF's receipt, and the phone
  checks KIFF signed it ([the Record](tafs.md#the-record)).
- **"Did this happen?"** A money call whose outcome KIFF can't prove asks the person, and No
  gives the Card its room back ([Did this happen?](approvals.md#did-this-happen)).
- **Trial versions.** Coach drafts a taf's next version, which runs beside the live one under
  a trial Card of its own before it's made live ([trying a version](coach.md#trying-a-version)).
- **Doors.** An email address, a WhatsApp number, a Slack channel or a Telegram bot a taf takes work from
  ([doors](doors.md)).
- **A memory you can read.** A taf's notes shape how it works, never what its Card allows,
  and each one can be read and forgotten ([memory](tafs.md#memory)).

## How tafs fits together

```
            ┌── the person's phone, tablet or computer (ios/, android/) ┐
            │  reads Cards and held calls, signs every answer, never    │
            │  holds an agent key or a vendor token                     │
            └─────┬───────────────────┬────────────────────┬────────────┘
                  │ KIFF session      │ KIFF session       │ signed by the phone
                  ▼                   ▼                    ▼
   tafs cloud (runtime/src/cloud)   KIFF (api.kiff.dev)   planque (planque.kiff.dev)
   the apps' API: tafs, chats,      Cards, held calls,    vendor sign-ins, one grant
   Coach, doors, alerts             receipts, people,     per connection
                  │                 usage and billing           ▲
                  │ its AWS role          ▲                     │
                  ▼                       │ every tool call     │
   kiff/agents: definitions, runs, ──────┴── through KIFF's gateway (mcp.kiff.dev)
   chats, notes, schedules, files
```

- **The app decides nothing.** In KIFF mode, KIFF decides every action a taf takes
  under its Card. The app shows what KIFF says, and each answer the person gives is
  signed on their own device and checked by KIFF ([approvals.md](approvals.md)). A
  computer signs some of them itself, and the rest are answered on the phone
  ([computer-passkeys.md](computer-passkeys.md)). The Mac (macOS 12), Windows and Linux
  apps are in their own repositories. `CardCheck`
  decides only in sample mode, where nothing is real.
- **tafs cloud keeps no accounts.** Each request carries the person's KIFF session, and
  KIFF says who they are, on which account, with which rights. Another account's taf
  answers like a missing one ([api.md](api.md)).
- **kiff/agents runs every taf and Coach.** tafs cloud calls it with its AWS role. It
  holds the definitions, runs, chats, notes, schedules and attached files, and the
  model key. The phone never calls it.
- **Every tool a taf uses goes through KIFF's gateway.** The company's own tools are
  connected through planque, which keeps the vendor sign-in. Neither the phone nor
  tafs cloud holds a vendor token.

## Two modes

The app runs in one of two modes (`AppModel.Mode`):

- **KIFF**: signed in with KIFF. The tafs are tafs cloud's, the Cards and held calls
  KIFF's, and everything above applies.
- **Sample**: five sample tafs and a morning of work, saved on the phone. The Card is
  checked on the phone, and chat replies and memory are samples, not a model. It is
  labelled as sample wherever it shows. CI's screenshots and UI tests use it.

## Words

| Word | Meaning |
|---|---|
| **Taf** | An AI agent with one job, given by a person, on kiff/agents, acting as one KIFF agent |
| **Card** | What the person signs: what a taf does by itself, what it asks first, what it never does, and how much. Kept and enforced by KIFF |
| **Held call** | A call KIFF stopped because it was outside the Card's room. It waits for the person's answer: approve once, refuse, or give the Card extra room |
| **Run** | One piece of a taf's work in kiff/agents: a scheduled run, or one answer to a chat message |
| **Chat** | A conversation with a taf; each message the person sends is a run in it |
| **Coach** | The agent that builds the others with the person: it asks about the job, connects the apps, suggests limits, writes the Card, and changes a taf later. In the code, the account's Setup agent |
| **Version** | One definition of a taf: its instructions and its Cards. A new one is tried, then installed |
| **Door** | A way for work to reach a taf from outside the app, such as an email address or a Slack channel ([doors.md](doors.md)) |
| **Record** | Every call each taf made, with KIFF's receipt for it |
| **Needs you** | The held calls waiting for the person |
| **Halt** | Taking every authority from one taf, or all of them, at once |
