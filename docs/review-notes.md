# App Review notes

What goes in App Store Connect's **App Review Information** (Notes) for the iPhone and iPad app and the Mac app, which are
one app (bot.tafs.app, universal purchase). **One product description for both**, so a reviewer on either platform reads the
same thing; the per-platform lines below are only what differs. The demo account's address and password are **never in
this repository**: they stay in App Store Connect's own fields. Entered when a build that carries the in-app sign-in
(onboarding, [onboarding.md](onboarding.md)) goes to review; until then the live notes describe the older
sign-in.

## The notes (English)

**When the AI provider changes,** the "(now …)" in the AI and data line changes with it, here and in both consoles, on the same day as /subprocessors' "In use now" mark (kiff/cloud), and, once it ships (tafs#2079), the AI consent's "Right now" line. It's one of the provider switch's steps, beside `AGENTS_MODEL_SOURCE` (kiff/agents, docs/runs.md).


```
tafs lets a person hand routine jobs to AI agents ("tafs") that work inside limits the person sets. Examples: support tickets, lead follow-up and late parcels. Each taf works within a Card the person issues: what it may do, with which app, and how much. Anything that matters waits in Needs you until the person approves it on their own device (Face ID or Touch ID; on the Mac, Touch ID or the phone, and only the phone on a Mac without Touch ID). Nothing is sent or changed by a taf past its Card.

How to try it
1. Without an account: on the welcome screen, "Try it with sample data" shows the app with sample content. Nothing is sent anywhere in sample mode.
2. With the demo account (entered in the fields above; it has no live payment or business connections): tick the box that agrees to the Terms, tap Continue, and KIFF's sign-in opens in a sheet inside the app. Choose email, type the demo account's address and password. Signing in with a code sent by email is off. After signing in, three short cards explain tafs, the Card and Needs you; then Home opens. The account is on the Solo Max plan, bought through the App Store, with credits, and holds no tafs: ask Coach for a refunds, invoices or support taf, and it sets one up with you. The first time Coach connects an app, the app sets this device up for the account with one Face ID or Touch ID, then opens that app's own sign-in.
3. Needs you: open it from Home. Approve once and Refuse each answer a held action, and where the taf suggested its own next step it is a third button; the sample held action sends nothing until approved.

In-app purchases: monthly subscriptions (Solo, Solo Plus and Solo Max), each with its credits included each month, and credit packs (consumable, never expire). None is new in this submission. With the demo account, Account › Plan & usage shows Solo Max, the credits left this period and the credits in packs, which never expire. Below them: Add credits, which lists the packs on sale in the App Store now, of 1,000, 3,000 and 12,000 credits, each with its own button; Change plan; Restore purchases; and Billed by Apple, whose Manage opens the App Store's own subscription. Under that, Plan & usage lists the plans, Solo (500 credits a month), Solo Plus (3,000) and Solo Max (12,000), the current one ticked. Each run of a taf uses credits for the AI it used; Plan & usage shows what's left. If the sandbox plan has ended by the review (it ends 19 Dec 01:31 UTC), Plan & usage shows no plan, and Choose a plan says "Nothing can be bought here right now.": no plan is on sale today.

Widget: on iPhone, the app's widget is a Live Activity. When a taf holds an action for approval, its countdown shows on the Lock Screen and in the Dynamic Island, and tapping it opens Needs you. There is no Home Screen widget. On Apple Watch, the watch app adds a complication and a Smart Stack widget. The Mac app has no widget.

AI and data: Coach and a taf's work use the Claude AI model, made by Anthropic and run for us by Anthropic or one of the cloud providers listed at kiff.dev/subprocessors, which marks the one in use (now Amazon Web Services, in the EU). Nothing is sent before the person signs in, and nothing goes to the AI until they allow it on the AI consent screen. Whichever company runs it uses what it gets to answer and deletes it within 30 days, unless it's flagged as breaking that company's usage rules or the law requires keeping it; what tafs itself keeps, and for how long, is on the Privacy page. The Terms and the Privacy Policy are linked on the sign-in screen and in Settings. Sample mode sends nothing.

Chrome: Account › Chrome pairs the person's own Chrome with the tafs Chrome extension, which is a separate product on the Chrome Web Store. The row appears only where the service offers it and is not needed to review the app.

Legal: Apple's standard EULA, the Terms (kiff.dev/terms) and the Privacy Policy (kiff.dev/tafs/privacy) are linked in the app and in the description.
```

## What differs by platform

- **Mac (Mac Catalyst):** the same text; its first paragraph says how the Mac approves (`onboarding.control_lead_mac`). No other difference in the notes.
- **iPad:** the same text; the wide layout shows Overview beside the list.

## Google Play (Android phones, tablets and Wear OS)

What goes in Play Console's **App content › App access** for dev.kiff.tafs: "All or some functionality is restricted",
with the demo account's address and password in Play's own credential fields, **never in this repository**, as on the
App Store. The demo account is the store reviewer account, named here by role only. The same product description as
above, with these differences, since a Play reviewer follows the steps literally:

- **Approving:** with a fingerprint, or a face where the phone counts face unlock as strong (Android's Class 3), in place
  of Face ID or Touch ID (`onboarding_control_lead_android`). Many phones' face unlock isn't strong, and the screen
  lock's PIN, pattern or password never approves: on a phone with neither set up, Needs you says so where Approve would be.
- **Signing in:** the same tick, then Continue; KIFF's sign-in opens in a browser tab inside the app (a Custom Tab), and
  the app comes back by itself once signed in (`AppSignIn`). Then the same
  three cards and Home.
- **Purchases:** Solo and the credit packs are Play Billing products at Play's prices; Restore purchases shows only while
  Play knows of a purchase KIFF hasn't recorded ([android-app.md](android-app.md)).
- **Wear OS:** the watch app isn't standalone. It needs the phone app signed in on a paired phone, and has no sign-in of
  its own ([watch-wear.md](watch-wear.md)). On the watch: "Ask tafs" (the microphone), Needs you (each held action, with
  **Approve on your phone**) and Your tafs. Without the phone it says so.
- **Microphone:** asked for only when the person taps the microphone. Speech is recognized on the device and only the
  text is sent.

The Play notes (English), for App access's instructions field:

```
tafs lets a person hand routine jobs to AI agents ("tafs") that work inside limits the person sets. Examples: support tickets, lead follow-up and late parcels. Each taf works within a Card the person issues: what it may do, with which app, and how much. Anything that matters waits in Needs you until the person approves it on their phone with a fingerprint, or a face where the phone counts face unlock as strong. Nothing is sent or changed by a taf past its Card.

How to try it
1. Without an account: on the welcome screen, "Try it with sample data" shows the app with sample content. Nothing is sent anywhere in sample mode.
2. With the demo account (in the fields above; it has no live payment or business connections): tick the box that agrees to the Terms, tap Continue, and KIFF's sign-in opens in a browser tab inside the app. Choose email, type the demo account's address and password; the app comes back by itself. Signing in with a code sent by email is off. Three short cards explain tafs, the Card and Needs you; then Home opens with the account's own tafs, if it has any. With none, Home offers Ask Coach, which sets up a taf in conversation, and How tafs works.
3. Needs you: open it from Home. Approve once and Refuse each answer a held action; the sample held action sends nothing until approved.

Wear OS: the watch app needs this app signed in on the paired phone; it has no sign-in of its own. It shows Ask tafs, Needs you (approved on the phone) and Your tafs.

In-app products: the plans Solo, Solo Plus and Solo Max (monthly subscriptions, each with its credits included each month) and credit packs (consumable, never expire). None is on sale through Google Play today, so the demo account is offered no plan and no pack; its plan is set by us, not bought in the app. A run of a taf uses credits for the AI it used.

AI and data: Coach and a taf's work use the Claude AI model, made by Anthropic and run for us by Anthropic or one of the cloud providers listed at kiff.dev/subprocessors, which marks the one in use (now Amazon Web Services, in the EU). Nothing is sent before the person signs in, and nothing goes to the AI until they allow it on the AI consent screen. Whichever company runs it uses what it gets to answer and deletes it within 30 days, unless it's flagged as breaking that company's usage rules or the law requires keeping it; what tafs itself keeps, and for how long, is on the Privacy page. The Terms and the Privacy Policy are linked on the sign-in screen and in Settings. Speech for the microphone is recognized on the device. Sample mode sends nothing.

Chrome: Account > Chrome pairs the person's own Chrome with the tafs Chrome extension, which is a separate product on the Chrome Web Store. The row appears only where the service offers it and is not needed to review the app.

Legal: the Terms (kiff.dev/terms) and the Privacy Policy (kiff.dev/tafs/privacy) are linked in the app and on the store listing.
```

## Keeping it right

- When the sign-in steps change (the tick, the sheet, the cards), change "How to try it" with them: reviewers follow it literally. K5's walk ([onboarding.md](onboarding.md)) is the check that the steps hold.
- **The path to the purchases** must match the screens' titles (Account, Plan & usage, Add credits, Choose a plan) and needs KIFF to offer the demo account `buy.solo` and `buy.packs` with their App Store products: without them the screen shows no purchase, and App Review reads the products as missing (2.1(b), 26 Nov).
- **Products:** the notes name the three subscriptions and every pack the demo account sees. The packs the app shows come from KIFF's offering (`store.packs`), not the build: a pack new in a submission and still off for the App Store (`sold.<pack>.apple`) is listed to the App Store review accounts only (`KIFF_APPLE_SANDBOX_TENANTS`), so the reviewer can buy it, and the notes say so. Once Apple approves it, its switch is turned on for everyone, or it's a product Apple approved and nobody can buy.
- **New products go in with the version:** `store-release.yml`'s `submit` takes their product ids in `products`, subscriptions and credit packs alike ([ios-app.md](ios-app.md)). One already approved isn't named again.
- If a new feature a reviewer could reach needs its own account or setting, say it here; the Docs rows on the release board are **App Store reviewer notes** and **Play reviewer notes**.
- The Play notes' facts must match Play's **Data safety** form too: email, purchases, in-app messages, photos and files the person attaches, app interactions, and device IDs (push token, device key, device name); no audio (recognized on the device), location or advertising ID.
- Facts here must match the Privacy page and the App Privacy answers (see the App Store privacy labels row): name, email, content, purchases, a device key and name registered with KIFF.
