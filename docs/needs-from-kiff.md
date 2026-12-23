# What tafs needs from KIFF

tafs uses KIFF like any customer, through the public API. These are the gaps
found while building the iPhone app, in the order they block the product. Each
one is tracked on KIFF's side, privately; none should be worked around inside
tafs.

## 1. Verify the phone's signature on an answer — shipped, in use

Tracked on KIFF's side, privately.
- The app binds its Secure Enclave key at sign-in and signs KIFF's
  `kiff.answer.v1` message on every answer.
- It signs its one setup call, the draft that starts a taf (item 3).
- KIFF refuses an answer from the phone's session without a valid signature.
- The settled receipt keeps the proof: the phone's name, its public key, the
  signed text and the signature.

## 2. Tell the phone when a call is held — shipped, in use

Tracked on KIFF's side, privately.
- KIFF sends a signed alert to a registered target when a call is held, and
  again when it's answered (`hold_answered`).
- It retries failed deliveries for about a day, then switches the target off.

**tafs's part — shipped.** tafs cloud's `POST /v1/kiff/alerts` checks KIFF's
signature, hands the alert to kiff/agents so a paused run goes on, and sends an
Apple push to the account's phones; the app registers its push token with tafs
cloud (`POST /v1/push`). How it works: [approvals.md](approvals.md#alerts-while-tafs-is-closed).

**Not built:** the push doesn't start or update the Live Activity's countdown.
The app starts it while it runs, from KIFF's list of held calls.

**Registering from the phone — shipped.**
The phone registers its account's alert target with a signed setup call, like
the draft. KIFF takes only URLs on its allowed list (tafs cloud by default) and
alerts that phone only about held calls. A new registration replaces the
account's other targets at that URL.

## 3. Start an agent and issue its Cards from the phone — shipped, in use

Tracked on KIFF's side, privately.
1. The app submits one signed draft: the new agent and one Card per tool. From
   someone who may issue Cards and give keys, it's confirmed at once. An
   editor's draft waits for an admin to confirm it in KIFF.
2. tafs cloud claims the agent's key with the draft's one-time secret and puts
   it straight into Secrets Manager, where kiff/agents reads it. The key never
   reaches the phone.

Still open in KIFF: a Card per operation inside a generic tool, like Stripe's
`stripe_api_write`.

## 4. A cheap way to list a Card's use, in its units — shipped, in use

Tracked on KIFF's side, privately.
- `GET /v1/me/mandates` gives every limit its `unit` and `scale`.
- `?include=use` adds each Card's `used` and `remaining`.

So a Card shows "€212.00 of €2,000.00 today" without a statement call per Card.

## 5. An agent key for a taf, without the dashboard — shipped, in use

Covered by the draft claim in item 3. `POST /v1/tafs` still takes an
`agent_key` for a taf started by hand.

## 6. A held call's result names the limit it went over — open

Tracked on KIFF's side, privately. When the gateway holds a call, the text the
taf reads says only that the call is outside its Card. The taf then tells the
owner it can't say which limit was hit, while the app shows "40 US$ would go
over the 250 US$ total" for the same hold (the 755 device retest). The held
result's text, or its `dev.kiff/call` meta, should name the limit in the same
words the owner sees: one call's limit, or a total kept across calls with what's
left of it.

## 7. One fingerprint approves Coach's install and its Card — open

Tracked on KIFF's side, privately. Installing a version Coach asked for answers
Coach's held `version_install` and, when the version brings one, confirms its
Card. On Android the approval key signs once per fingerprint, so this took two.

- **Asked of KIFF:** the draft's confirm may name the hold it answers,
  `{"version", "hold": {"id", "accounting_version"}}`. The request's signature
  covers the body, so it binds that hold at that version.
- **KIFF's checks:** the hold is in the same account, still held, at that
  version, and its call is a `version_install`. The same gate as approve-once applies (role, separation of duties).
  Only a confirm signed with the approval key takes it, never one signed inside a
  window, and never on a trial confirm (400).
- **KIFF's answer:** the draft, plus `hold: {id, status}`, with `detail` when the
  hold isn't approved. The statuses are `approved`, `not_this_install`,
  `answered`, `expired`, `not_found`, `approval_key_required`, `refused` and
  `failed`. The draft is never refused
  for the hold, and the answer's proof on the receipt is the confirm's own
  signature.

**tafs's part — built (Android).** The app sends `hold` for Coach's held install
only, and treats the hold as answered only on `approved` for that id. A KIFF
that ignores the field answers with no `hold`, and the app answers the hold as
before, so there's no deploy order. iOS already signs both under one Face ID.

## 8. A receipt's steps in the person's language — being built

A receipt's **What happened** shows each step of KIFF's signed `causal_chain`
by its `message`, which KIFF writes in English ("Refused"). The apps can't
reword it: it's inside what KIFF signed, and words KIFF didn't sign mustn't read
as KIFF's.

- **The need:** a documented, stable vocabulary of step `kind`s. A new kind is
  a new field or value, and receipts already issued still verify.
- **KIFF's answer (being built):** beside the receipt, outside its signature,
  `GET /v1/receipts` and `GET /v1/receipts/{trace_id}` send `step_words`, one
  entry per step: `{sequence, code, words}`. `words` is in the reader's language
  (`Accept-Language`), from KIFF's words table; `code` is a stable vocabulary KIFF
  documents, read from the step's kind and signed message, so it works on
  receipts issued before. The signed `message` stays as it is, so every issued
  receipt still verifies.
- **tafs's part — built on Android, iPhone and iPad.** "What happened" shows a step's `words`
  (`ReceiptSteps.of`), and the full receipt shows KIFF's signed `message` as it
  signed it (`ReceiptStep.message`). A step with no entry, or blank words, shows
  its signed `message`, as before; nothing waits on KIFF's deploy. The same on
  iPhone and iPad (`ReceiptStepWords`).

## 9. Pairing a computer: the routes, and words for each refusal — open

Tracked on KIFF's side, privately.
- **The need:** `POST /v1/me/pairings` as KIFF's pairing contract
  sets it out, and a `words` line on each of its refusals (`pairing_expired`,
  `pairing_used`, `key_registered`, `invalid_pairing`) in the person's language,
  as KIFF's other refusals carry.
- **tafs's part — built on Android, not live.** Devices → Add a device scans
  the QR, shows the check code, and signs the pairing with the approval key
  ([android-app.md](android-app.md#pairing-a-computer)). Until KIFF sends
  `words`, the app words those four codes itself. iPhone and iPad follow.

## 10. Why an app refused a call, without the app's own answer — open

KIFF's activity gives a call the app refused a `tool_outcome.message` that
carries the app's answer through ("Gmail refused it (it answered 400): {…}").
That body can be JSON, long, or hold the connected account's address, a file's
name or a request id, and the apps show the Record to everyone who can see the
taf. A taf's scheduled check already keeps only the status and a canonical code,
never the app's message.

- **The need:** on a refused call, a typed reason beside `message`: the app's
  status and a canonical code (`FAILED_PRECONDITION`, `PERMISSION_DENIED`…), with
  `words` in the person's language, as KIFF's other refusals carry. `message`
  stays for Details, or goes.
- **tafs's part — built on Android, iPhone and iPad.** The Record quotes `message` only when it's
  a short, plain, one-line reason, and otherwise keeps its own line that names
  the app ([android-app.md](android-app.md#the-record)). With a typed reason,
  both apps show KIFF's words and never `message`. iPhone and iPad follow.

## 11. Words for "signing in inside the app isn't on yet" — open

While KIFF's in-app sign-in is off (`KIFF_APP_SIGNIN`), `GET /v1/auth/app/terms` and authorize answer
`400 {"error":"unsupported_client","error_description":"signing in inside the app isn't on yet"}`. The
description is English OAuth text, so the welcome shows its own "Signing in didn't work." in every
language, and a tester can't tell why (K5 on Android, 21 Nov 2026). Only test builds reach it today
(the onboarding is off), but a build with it on, or a client KIFF turns off later, would too.

- **The need:** `words` beside `unsupported_client`, in the person's language (`ui_locales` or
  `Accept-Language`), as `region_unsupported` carries.
- **tafs's part — one line on each app:** add `unsupported_client` to the codes whose words are shown as
  sent (`ErrorWords.KIFF_WORDED` on Android), so the welcome shows KIFF's words under Continue.

## 12. The in-app sign-in page always draws a way to sign in — open

KIFF's `/oauth/authorize` sends the app's private sheet to `app.kiff.dev/sign-in/app`, which mounts KIFF's sign-in
widget under "Sign in to tafs". On 21 Nov 2026 the widget's script loaded without its interface part, so mounting it
threw ("…not loaded with Ui components"), and the page showed its title and one line with nothing under it: no
Google, no Apple, no message. A person can't sign in or tell why, and the app can only wait for the sheet to close.
Found on Android's K5 pass; iOS's sheet opens the same page.

- **The need:** the page loads the widget with its interface, pinned. If the widget can't mount, it says so in the
  person's language, with Try again, and never leaves a blank page. A check that fails when the page has no
  sign-in button.
- **tafs's part:** none in the apps. The sheet is KIFF's page. A sheet closed with no answer already reads as
  "Signing in didn't work." The K5 checklist checks that a sign-in button is visible, not only the page's title.

## 13. The `kiff` skill says what a held tool's 0 total means — open

A Card holds a tool on every call as a total of 0 a calendar day with `over: ask` (the apps word it "each call asks you
first"). KIFF's own `kiff` skill, which every taf gets (vendored by `runtime/scripts/vendor-kiff-skill.sh`), explains
limits, totals and the route past them, but not that one. On 27 Nov 2026 a taf on a test account read its Card's 0 as a
total already spent, and told its owner the calls would be held or refused (tafs#2226).

- **The need:** one line in the skill, where it explains totals: a total of 0 with `over: ask` means every call waits
  for an authorized approver. The tool is allowed, and the call is made; it's never "spent".
- **tafs's part:** the same rule in the taf's own call instructions (`tafdef.ts`, `CALL_INSTRUCTIONS`), until the
  skill says it.

## 14. A purchase answer binds the approval's words — open

A commerce checkout (docs/commerce.md) is a KIFF purchase case, approved by the device signing KIFF's purchase answer
(`contracts/purchase.json` `answer`). That answer binds the case's id, version and digest, but not the words the person
read on the approval. The device already checks its own hash of the words it drew against the `words_sha256` KIFF
sends, and refuses to sign on a difference; the signature itself doesn't carry it.

- **The need:** one more line in KIFF's purchase answer, `words:<sha256>`, the SHA-256 of the RFC 8785 canonical JSON
  of the approval's `words`, verified by KIFF against the words it sent for that case version. A vector in
  `purchase.json` when it lands.
- **tafs's part:** none until KIFF verifies it. The apps keep the words check before signing; the commerce contract
  signs exactly KIFF's answer, with no format of its own.

## 15. KIFF's approval words carry the seller, returns and statement lines — open

A commerce checkout draws KIFF's approval words for the purchase case (`contracts/purchase.json` `approval.words`),
delivery address included. The commerce contract (docs/commerce.md) adds lines the law asks before approval that
KIFF's words don't have yet: `seller` (legal name, address, contact), `returns` (the shop's returns policy),
`bought_for` ("sold by <shop>, bought for you by tafs"), `card` (which Card), `statement` (the statement descriptor)
and, once another currency is served, `card_total`.

- **The need:** KIFF's approval words gain these keys, in `purchase.json` and in what KIFF serves for a held
  purchase, so both contracts carry one shape.
- **tafs's part:** the commerce contract lists them as `added`, and the apps treat them as optional until KIFF sends
  them. Every key KIFF has today, `delivery` above all, is required.

## 16. A purchase past one of its limits waits for the owner — open

A person who says "buy within €150 a purchase, and ask me for a bigger one" wants two things: under €150 the
purchase goes ahead, and over it they're asked. KIFF's purchase rule can give the first and not the second. In
either of its modes, a purchase past one of the rule's figures (`per_purchase`, `per_day`, `purchases_per_day`,
`purchases_per_hour`) is refused, never held for the owner, and no approve-once lifts it (`purchase_rule.go`,
`purchaseTerm`).

- **What tafs does meanwhile:** a figure the person wants to be asked about turns the whole pay to **Ask me each
  time** (`payAsksEachTime`, `runtime/src/cloud/rules.ts`). Every purchase then waits for the owner, under the
  figure too, and the Card and its words say so. It asks more than the person wanted, never less, and only the
  figures that refuse go on the rule.
- **The need:** a figure of the purchase rule that holds instead of refusing. In **Buy within these limits**, a
  purchase past it opens a held case the owner answers on the phone, as **Ask me each time** does, and a purchase
  past a figure that refuses stays refused. Said on the rule for each figure, and signed with the Card.
- **tafs's part, once KIFF has it:** an agreed figure that asks goes on the purchase rule as a figure that holds,
  in place of turning the pay to ask each time, and the held purchase is drawn as today's
  ([purchases.md](purchases.md)). Until then, nothing in tafs promises it.
