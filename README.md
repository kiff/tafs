<img src="docs/brand/tafs-icon-1024.png" alt="" width="96" align="right">

# tafs

**Give a taf a job, and it does it. You see what it did, it asks you first where
you said so, and you can stop it at once.**

A taf is an AI agent with one job, in the apps you already use. Coach builds it
with you, for the job you describe. What it may do is on a Card you sign, and
[KIFF](https://github.com/kiff/cloud) holds it to that from outside the AI: an
email that tries to trick a taf can't move your limits, and neither can the AI.

*Taf* is everyday French for work.

<p align="center">
  <img src="docs/screenshots/hero.png" width="760" alt="tafs on three phones: the list of tafs, what waits for an answer, and Coach">
</p>

## Who it's for

People who would hand work over if they could check on it.

- **You work on your own,** and the admin starts when the work ends.
- **You work in a large company,** and part of every week goes to the same
  small task.
- **You run a business,** and customers wait while you do something else.
- **You lead a department or a company,** and need to know what was done, and
  who said yes.

## From a job to a taf you trust

1. **Tell Coach the job, in your own words.** Coach is the agent that builds
   the others. It asks what it needs to know, and suggests limits. You can
   change them or say no.
2. **Connect the apps the job needs.** You sign in yourself. The taf gets the
   actions on its Card, and never your password.
3. **Read its Card, and sign it.** The Card says what the taf does by itself,
   what waits for you, and what it never does.
4. **Check on it.** Read what it did, action by action, each with a signed
   receipt. Or try to talk it into something else: what isn't on its Card is
   refused.

Coach stays after that. Ask it what your tafs did, or have it change one: the
new version can be tried beside the old one before you switch.

## The Card

Every taf works under a Card you sign.

- **Does by itself.** What the Card allows, with a receipt for each action. A
  payment goes by itself only inside a total you signed.
- **Asks you first.** What you want to see before it happens. It waits for your
  yes. No answer means no.
- **Never does.** Whatever an email, a customer or the AI itself says.
- **Change it, or stop it, any time.** One tap stops one taf, or all of them.

[KIFF](https://github.com/kiff/cloud) checks every action against the Card,
outside the AI, before it reaches your apps. Your sign-ins are kept away from
the taf, by [planque](https://github.com/kiff/planque) or by our sign-in
partner. The code is open to read. Why you can trust it:
[docs/](docs/README.md#why-you-can-trust-it).

## Jobs to start from

Each comes with the words for Coach and a Card you can change before you sign.

| Often for | What the taf does |
|---|---|
| Someone on their own | [Books and moves appointments; cancelling always asks](recipes/book-and-move-appointments.md) |
| Anyone with receipts | [Files receipts from the mailbox into a folder and a sheet](recipes/file-receipts.md) |
| A support team | [Acknowledges each new ticket within the hour and labels it](recipes/acknowledge-every-ticket.md) |
| A sales team | [Adds each new lead to the CRM and writes a first reply](recipes/follow-up-new-leads.md) |
| An engineering team | [Ships approved changes and rolls back a failing one](recipes/ship-when-green.md) |
| An accounts team | [Reminds customers of overdue invoices; moves no money](recipes/chase-overdue-invoices.md) |

They're examples. Coach builds a taf for the job you describe. More of them, in
11 languages: [recipes/](recipes/README.md).

## On your devices

| | Good for | Get it |
|---|---|---|
| **Phone and tablet** | Everything. Start here: it's where you connect your apps and sign | [iPhone and iPad](https://apps.apple.com/app/id6822760338), iOS 16 or later · [Android](https://play.google.com/store/apps/details?id=dev.kiff.tafs), 11 or later |
| **Computer** | Longer work with Coach, and reading what your tafs did | [Mac, Windows (beta) and Linux (beta)](https://kiff.dev/tafs/download) |
| **Watch** | Seeing what needs you, asking Coach by voice, refusing and stopping. It never approves | Apple Watch, with the iPhone app · Wear OS, on Google Play |

**Approving on a computer.** The Mac App Store app approves with Touch ID, like
an iPad. Any other computer, once you add it from your phone, can approve some
answers itself, with Windows Hello or a USB security key, and you answer the rest
on your phone.

**With other people.** An account can have several. You choose who uses a taf,
who manages it and who answers for it. Each person's chats are their own.

## What it costs

Paid in credits, used only when a taf works. There's no free trial. Prices:
[kiff.dev/tafs](https://kiff.dev/tafs). How credits work:
[docs/accounts.md](docs/accounts.md).

## Documentation

One page per feature, written from the code: [docs/](docs/README.md). What a
taf runs on: [docs/runtime.md](docs/runtime.md). The API:
[docs/api.md](docs/api.md). Where data lives: [docs/data.md](docs/data.md).

## Building

iOS:

```bash
cd ios
xcodegen generate          # project.yml → Tafs.xcodeproj (not committed)
open Tafs.xcodeproj        # or:
xcodebuild test -project Tafs.xcodeproj -scheme Tafs \
  -destination 'platform=iOS Simulator,name=iPhone 14 Pro'
```

Needs a current Xcode and runs on iOS 16 and later. CI and TestFlight:
[docs/ios-app.md](docs/ios-app.md).

Android:

```bash
cd android
./gradlew :app:testDebugUnitTest          # the unit tests
./gradlew :app:assembleDebug              # a debug build
./gradlew :app:connectedDebugAndroidTest  # the UI tests, on an emulator or phone
```

Needs a JDK 17 or later. Google Play builds come from CI
([docs/android-app.md](docs/android-app.md#building-and-testing)).

## License

[FSL-1.1-ALv2](LICENSE.md), the Functional Source License. You may use, change
and share tafs for anything except a product that competes with it. Each version
becomes Apache 2.0 two years after its release.

## Contributing and project policies

This public repository is source-available under [FSL-1.1-ALv2](LICENSE.md).
The license contains its future Apache-2.0 grant.

- [Contributing and checks](CONTRIBUTING.md)
- [Report a security issue privately](SECURITY.md)
- [Changelog](CHANGELOG.md)
- [Community conduct](CODE_OF_CONDUCT.md)
- [Instructions for coding agents](AGENTS.md)
- [Maintainer and release checklist](docs/maintaining.md)
