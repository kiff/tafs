# The secure connection sheet, and one signature per setup

An app that takes a key gets it on a sheet that looks and acts protected, and a setup ends
with one signature: the key and the taf's Card together. This is the contract. Each lane
says "I can build this" before any lane builds.

## What the owner sees

One sheet, full screen, outside the chat, from Coach's card (**Give the key on a secure
sheet**) or from Connect apps:

1. **The title:** the app's logo and name, with a lock: "Secure connection to GitHub".
2. **Three plain lines**, worked out from the grant by tafs cloud:
   - **what it may do:** "Read only: it can't pay, send or change anything in GitHub" when
     every one of the grant's tools is a read. Otherwise "It can change things in GitHub, as its
     Card allows". The phone never works this out;
   - **the key:** "Your key is never shown again, and no taf sees it";
   - **leaving:** "You can disconnect it any time, in Connect apps".
3. **Paste the key**, a button, never a typing field. Once pasted, the sheet shows only the
   key's last 4 characters ("Key …ab12"), and the clipboard is cleared ("Clipboard cleared").
4. **Details**, collapsed: the technical lines. These are the specification's URL and its
   SHA-256, the host the key is sent to, the header that carries it, and the connection's own
   words from the connection server, verbatim. These are the words its digest covers.
5. **Its Card**, when the setup has one drafted: KIFF's own lines for the draft, as the
   approval card shows them today ("the 4 reads, 1,000 calls a day, then it asks you"). The
   phone reads the draft from KIFF itself (`GET /v1/me/agent-drafts/{draft}`) and draws KIFF's
   lines, and the `version` it signs is the one it read: never a draft or lines tafs cloud
   passed along, so one fingerprint never signs a Card the sheet didn't show.
6. **One legal line:** "By connecting, you agree to the Terms and the Privacy Policy", each
   a link.
7. **One button**, **Connect**, behind one fingerprint (or Face ID). It gives the key and
   confirms the Card with one signature (below).
8. **The receipt**, on the sheet: "GitHub connected · key …ab12 · Disconnect". The last 4 are
   the phone's, from the paste. Nothing keeps them after the sheet closes, so the
   connections list says "Connected", without them.

The sheet stays above the keyboard (with a Paste button there is no keyboard, except when
the person writes in a field of their own, such as search).

## tafs cloud: the sheet's words, by the grant

**`GET /v1/connect/grants/{grant}/sheet`**, for whoever manages the account's Cards. With the
person's session, tafs cloud reads the grant from the connection server and the catalog
entry it came from, and answers in the request's `Accept-Language`:

```json
{ "vendor": { "name": "GitHub", "logo": "https://…", "host": "thirdparty.github.com" },
  "title": "Secure connection to GitHub",
  "lines": [
    { "kind": "reads_only", "text": "Read only: it can't pay, send or change anything in GitHub" },
    { "kind": "sealed", "text": "Your key is never shown again, and no taf sees it" },
    { "kind": "disconnect", "text": "You can disconnect it any time, in Connect apps" } ],
  "paste": { "button": "Paste the key", "what": "Copy it in GitHub, then paste it here",
             "pasted": "Key …{last4}", "cleared": "Clipboard cleared" },
  "details": { "title": "Details", "lines": [
    { "label": "Specification", "value": "https://…/openapi.json" },
    { "label": "SHA-256", "value": "…" },
    { "label": "Sent only to", "value": "thirdparty.github.com" },
    { "label": "Header", "value": "Authorization" } ] },
  "card_title": "Its Card",
  "legal": { "text": "By connecting, you agree to the {terms} and the {privacy}.",
             "terms": { "words": "Terms", "url": "https://kiff.dev/terms" },
             "privacy": { "words": "Privacy Policy", "url": "https://kiff.dev/privacy" } },
  "button": "Connect",
  "receipt": { "text": "GitHub connected · key …{last4}", "disconnect": "Disconnect" } }
```

- **The first line's `kind`** is `reads_only` only when the grant lists at least one tool
  and every one says `read_only: true`. Otherwise it's `may_change`, including a grant whose
  tools carry no flag. The phone draws `text`, and may use `kind` for an icon.
- **The phone checks the first line** against the grant it reads from the connection server
  to sign its digest: `reads_only` only with at least one tool, every one `read_only`. On a
  mismatch it shows no sheet to sign, and says the connection can't be checked. The line
  people trust most is never tafs cloud's word alone.
- **The placeholders** are `{last4}` (in `paste.pasted` and `receipt.text`) and `{terms}` and
  `{privacy}` (in `legal.text`, each drawn as its link's `words`). tafs cloud fills the
  vendor's name everywhere. The phone fills `{last4}` from the pasted key, and the key never
  leaves the phone except to the connection server, as today.
- **The legal links** are per language (`https://kiff.dev/de/terms`), as the apps' own legal
  links are.
- **The logo** is the catalog entry's, served by tafs cloud as Connect apps' logos are (a
  path on tafs cloud, never the vendor's host), so the sheet's requests stay on our own hosts.
  With none, `logo` is absent and the phone draws the name alone.
- **`paste.what`** says where the key comes from in a few words: "Copy it in GitHub, then paste
  it here". A key made on a computer reaches the phone through a shared clipboard or a
  password manager.
- 404 for a grant the connection server doesn't show this person, and 409 for one that takes
  no key.

## One signature: the key and its Card together

**Why two today:** each service checks a signature over the request it receives:
- KIFF over `kiff.request.v1` (tenant, method, path, the body's SHA-256, `signed_at`);
- the connection server over its own request message, the same form under its base URL,
  which it has KIFF check.

Giving the key is one signed request and confirming the Card's draft is another. KIFF names
that confirm `critical`, so each takes the approval key, and so the fingerprint, once.

**The shape: one signature over both requests, `kiff.requests.v1`.** When Coach's card carries
both the grant and the Card's draft (the approval component's `draft`, as it can today), tafs
cloud's approval answer gives one ask, step `key_and_cards`. The phone builds both requests
in full, with one `signed_at`:
1. the key to the connection server, as today (`POST …/grants/{id}/key`, the key in
   `Planque-Vendor-Key`);
2. the draft's confirm to KIFF, as today (`POST /v1/me/agent-drafts/{draft}/confirm` with
   `version`, and `hold` when the held call goes too).

For each request it computes the request message its service checks today, exactly those
bytes, and signs once, with the approval key behind the fingerprint:

```
kiff.requests.v1
{tenant}
{signed_at}
{sha256 hex of one request message}
{sha256 hex of the other request message}
```

The two hashes are in sorted order. The phone sends the same signature on both requests,
each in its service's signature header as today, with `v3=` for the signature and `with=`
naming the other request's hash: `KIFF-Device-Signature: t={signed_at},v3={signature},with=sha256:{hex}`,
and the same fields in the connection server's header.

- **Each service** rebuilds its own request message from the request it received, hashes
  it, forms the list with `with`, and checks the signature over it with the device's approval
  key. It never reads the other request: it knows only that its own was signed together with
  one other.
- **Nothing the person saw goes unsigned:** each request's body hash already binds what it
  carries. KIFF's binds the draft and its version (and the held call), and the connection
  server's binds the grant's digest and the key's SHA-256.
- **The time and once-only rules stay as they are:** `signed_at` within 5 minutes of each
  service's clock, and each service takes a signature once. A `kiff.requests.v1` signature
  is always the approval key's, never a window's tap.
- **It's generic:** any two requests under one fingerprint (a key and its Card today, a
  sign-in and its Card later) need nothing new in either service.
- **If the confirm fails after the key went in,** the app is connected and the Card still
  waits, and the card says so. A retry re-sends the same signed confirm only if KIFF never
  checked it (no answer at all), within its 5 minutes. Otherwise it takes one fresh
  fingerprint over KIFF's request alone (`kiff.request.v1`), as a Card confirm does today.
- **Without a draft** (an app that signs in at the vendor, whose tools are known only after
  the sign-in), the two steps stay as they are.

**A computer that approves with its own passkey** (Windows Hello, a session in `passkey` approval
mode) holds no approval key. It signs the same `kiff.requests.v1` message with one passkey
assertion, under one Windows Hello, and sends it on each request to KIFF with the other request's
hash, as a `v3` does:
`KIFF-Passkey-Assertion: t={signed_at},a={assertion},with=sha256:{hex}`.
- **The assertion** is the same base64url JSON as for one request (`credential_id`,
  `client_data_json`, `authenticator_data`, `signature`). Its WebAuthn challenge is base64url of
  the SHA-256 of the `kiff.requests.v1` message above, not of one request's message.
- **KIFF's API and its gateway** each rebuild their own request message, hash it, form the list
  with `with`, and check the assertion with the computer's own credential, as for one request
  (user verification, kiff.dev's relying party, a passkey that never leaves the computer).
  `with` is 64 lowercase hex and never the request's own hash, and each request's use is its own.
- **Windows' first start** signs Coach's tools batch to the gateway and its Card's draft to KIFF
  this way. The rules above (the time, once only, never a window's tap) hold as for a `v3`.

**Built in tafs cloud** (`approval.ts`, `decideCoded` and `settle`): a grant that takes a key, asked with its Card's
draft by a phone that says it can sign the step (`can: ["key_and_cards"]` in the approval request's body; an app from
before leaves it out and gets the two steps), gets `{step: "key_and_cards", scheme: "kiff.requests.v1", message: "", key:
"critical", planque: {grant, body}, kiff: {draft, version}}`, after the same checks as the cards step (the version
shown, on-demand writes, every tool on a Card). Its report answers Coach `approved` only when the connection server
says connected (a key grant has no `listed`) and KIFF says the Card is issued; a key that went in with a Card that didn't answers `failed: <app> is
connected; …`, so Coach's next card asks for the Card alone. Both services take `kiff.requests.v1`, so it's the one way
a key and its Card are signed, with no setting.

**The phone signs only what it read itself.** The ask's `planque.body.digest` and `kiff.version` are hints for
building the two requests: the phone puts in them the digest of the grant it read from the connection server, as
the connect step requires, and the version of the draft it read from KIFF (the rule above). If either differs from
the ask, it signs nothing and says the card is out of date. So a wrong digest or version from tafs cloud is never
signed without being shown. One test in each app pins it.

**tafs cloud recomputes the digest too** (`grantDigest`, runtime/src/cloud/approval.ts), as the phone does, before it
asks for any signature, and never takes planque's word for it. With no `digest_v` it covers the request alone; with
`digest_v: 2`, `{lang, request, text}`: the words the phone shows, in their language, with the request. Any other
`digest_v`, or a v2 grant without its words or language, matches nothing: the card is answered `failed` (the
request doesn't match what it asks for), and nothing falls back to the request's digest alone. tafs cloud reads
planque's grant list with the app's own `Accept-Language`, as the phone reads it, so both check the same words in
the same language; a header that isn't a language list is left out. `vectors/grant-digest.json` holds the cases.

**Coach** drafts the Card before the key sheet opens, from the grant's tools, which the connection
server declares in KIFF at the request (`declared: true` on the grant) and which can't be used until
the key is in. Not declared, Coach asks for the key first,
then the Card, as before.

**A Card over two apps (14 Nov).** One signature carries one connection's approve. So while a Card's draft also covers another app of the same taf that isn't connected yet, the Card isn't signed. A card that would carry this app's tools with the Card (`tools_and_cards` or `key_and_cards`) becomes this app's own `connect`, so whichever card the person taps first moves forward, and the last app carries the Card. A Card alone (`cards`) for a connected app is refused, naming the app that waits ("Approve Stripe first; this Card comes with the last app"). A report is "approved" only when every app the Card covers is connected, never while another app's tools still wait. Signing every app's approve in one signature, with N+1 hashes, is the follow-up, and it needs the phones.

**The waiting app's approval carries the draft (Eval 20b).** When tafs cloud refuses a Card because another app waits (`other_app_first`), it keeps, for a day, the draft that the waiting app's approval must carry. If that app's approval is then shown with no draft, the next read of the chat answers it to Coach (`failed: …`, show it again with draft `<id>`) and draws it answered, so the person never sees Approve on it. A tap on it is refused the same way, so the key or tools are never approved apart from the Card. An approval that carries a draft, a redraft's included, is unaffected, and so is the first app's own approval. The note ends once its draft isn't a draft any more (confirmed with the waiting app's approval, revoked or gone), so a later Sign in again or tools addition of that app is shown as usual; a draft that can't be read refuses nothing. The e2e asks the same of `POST /v1/connect/grants/{grant}/check` with `draft: ""`: `code: split_approval` (`answered`, `redraft`, `checked_on_read`) with the same refusal, else `ok` with `checked_on_read: false`.

**A connection's added tools and its Card together (`tools_and_cards`).** The same shape, for an app already
signed in: Coach adds the taf's tools to a connected grant (the addition waits as `pending`, with what it had in
`connected`), drafts the Card over them, and shows one approval with the grant and the draft. With
`can: ["tools_and_cards"]` (no setting), tafs cloud answers `{step: "tools_and_cards", scheme:
"kiff.requests.v1", message: "", key: "critical", planque: {grant, body: {digest, kiff_profile?}}, kiff: {draft,
version}}`. The phone builds the two requests it already knows, with one `signed_at`: the connection server's approve
(`POST …/grants/{grant}/approve`, as the connect step sends it) and KIFF's confirm (as the cards step does), signs
their two hashes once, and sends `with=` on each, as for a key. The report answers `approved` only when the grant is
connected with the tools and the Card is issued; tools in with a Card that didn't answers `failed: <app> is connected;
…`, so the next card asks for the Card alone. It needs the connection server to take the paired approve and to
declare an addition's tools in KIFF while they wait (and withdraw them if the addition ends unapproved); until then
the flag stays off and the two steps work as before. A sign-in planque already holds (one reused for another taf)
counts too: its first tools wait as `pending` with `signed_in: true` and, declared in KIFF meanwhile, `declared: true`,
and approving them connects at once, with no sign-in between, so they go with the Card under one fingerprint, for a
phone that also sends `can: ["signs"]`: one that draws the card by its `signs` mark ([chat.md](chat.md)), so the Card's
limits are on screen whatever the grant's status. A phone without it keeps the two steps here. A first
connection that still needs its sign-in, or tools not declared, keeps its steps: its card may carry the draft, but
tafs cloud asks the `connect` step, which signs the connection alone. The draft isn't signed, so the report never answers `approved` while KIFF says it
isn't issued (at the version the card showed). When the connection is connected and the Card is still the draft the
card showed, it's read again twice, a second apart (`DRAFT_SETTLE`): an app may confirm the Card in the same tap, just
after its connect report, and KIFF issues it a moment later, so a Card that tap issued is approved. Still a draft after
that, it's by design (connect now, the Card next): it answers `failed: <app> is connected; its Card is next:
show the approval again for its Card alone`, and the card reads tafs cloud's "Gmail is connected. Next, its Card.", in
the person's language, never "it didn't go through". Any other case (no draft, another version, a draft that isn't
one any more) answers `failed: <app> is connected; KIFF didn't issue the taf's Cards: …; show the approval again for
its Card alone`. Either way Coach's next card asks the `cards` step, with the Card's limits on screen. Before Approve, the card already says which it is (`signs: {card, words?}`, [chat.md](chat.md)),
so the apps never draw the Card as signed on a fingerprint that signs the connection alone.

**Until this ships:** an approval card whose connection is already connected never repeats
the connection's text. tafs cloud marks it on Coach's approval component in the conversation
(`connection: {done: true, words: "GitHub is connected (read only)"}`), and the apps draw only
that line and Its Card. Only a connection planque shows `connected` is marked: one signed in whose tools
wait (`listed`), or one asking for more tools again (`pending`), isn't, and its mark goes, so its card
shows what it asks, never "connected" twice for two asks (`noteConnected`). The mark names the app as the
card does (planque's title, the app's name, its vendor: a browser grant's sites), never its server's address, and
each read of a connected grant rewrites it (`refreshConnected`), so one kept before planque renamed a grant heals on
its next read. A mark that names a cloud's host (a worker's address under `on.aws`) is never drawn.

## The Cards tafs cloud builds, signed as one request (`built_cards`)

A connected app's Card can be approved over the Cards tafs cloud builds from the brief, never the ones Coach drafted
(`approval.ts`: `briefAtApproval`, `builtAtApproval`; `cards.ts`: `cardsFor`, `builtDraftRequest`). Off for every phone until
its app says it can sign it. The Android app never says so, for either step: it signs KIFF's own draft only.

- **Only to a phone that says so.** Approve sends `can: ["built_cards"]`; any other phone gets the `cards` step as before
  (`stepFor`). An answer to `built_cards` from an ask that wasn't one is refused like any unknown ask.
- **Checks first.** Coach's draft is read for what it covers alone (`cardsReady` with `shapes` off): it exists at the version
  shown, a Card covers each of the taf's tools, nothing stray, no door tool, no other app waiting.
  Every check of a Card's shape (money, lookups, a browser's fill and click, the agreed rules) reads the built set, since
  that is what's signed. With nothing built (no rules agreed, no tool of the taf's in the brief), Coach's draft is what's
  signed, so it meets every check, as on the `cards` step. Then tafs cloud reads the
  brief where the phone's proof is: the taf's grants as planque lists them to that proof, each tool's class as KIFF's
  connection list serves it, and the rules agreed in the card's chat. With no rules agreed, it's the `cards` step. A brief
  it can't read is "read again", never a guess.
- **What's signed.** The built set, in place of every Card of Coach's draft it covers (`withBuilt`), as one request:
  `POST /v1/me/agent-drafts` with `{agent_id, label, cards}` and what KIFF previewed them over (`openings_digest`). The
  phone signs `kiff.request.v1` over it exactly as given, with the fingerprint, as it signs Coach's own start. KIFF takes a
  signed draft as given, so there is no confirm after it.
- **What's shown.** KIFF's own preview of exactly that body (`POST /v1/me/agent-drafts/preview`), served beside the
  request as `preview`; the app shows that and nothing else. No preview, nothing to sign: read again.
- **What's built.** Each money write's refused and held Cards from its figures (`moneyCardsOf`), the money lookups' one Card,
  the reads and writes agreed as asking each time on one Card that asks every call (a count of 0 a calendar day, held for
  the owner: a read only where KIFF classes it read, opening nothing; a write KIFF classes write, delete or irreversible,
  opening delete or irreversible where KIFF closes it; a tool with no class served, or money, is never built here), each
  write's agreed counts (`measure: effects`, refused and asked on Cards apart), the browser's
  fill and click Card, and each pay's Card. The table `runtime/test/cards-contract.test.ts` holds each to its exact Cards.
- **A question instead.** Where the agreed figures give a money write no Card KIFF signs, nothing is signed: Coach hears the
  one question to ask the owner (`not drafted: …`), and the rules go back to them.
- **The report.** It names the draft KIFF made (`draft`, an id). It's approved only when KIFF's own record says that draft
  is issued for this taf's agent; anything else is failed, and it never reads as a connection's report.
- **With the tools or the key (`built_combined`).** A combined step (`tools_and_cards`, `key_and_cards`) carries the built
  set the same way, for a phone whose Approve also sends `can: "built_combined"`: `request` and `preview` as above take
  `kiff`'s place, and the phone signs planque's approve and that request under one `kiff.requests.v1`. Coach's draft is read
  for what it covers alone, as above. The report is approved only with the connection in and KIFF's new draft holding every
  term signed. A phone that doesn't send it gets the combined step over Coach's draft, every check read.

## Lanes

| Lane | What it builds |
|---|---|
| **tafs cloud** | The sheet route and its words in the 8 languages; the `key_and_cards` ask; the connected mark on a later card |
| **Connection server** | The key route takes a `kiff.requests.v1` signature (checked through KIFF, as today) |
| **KIFF** | Signed routes take a `kiff.requests.v1` signature; the device check the connection server calls takes it too |
| **Apps** | The sheet; Paste the key; one fingerprint, two calls; the receipt |
| **Coach** | The Card drafted before the key sheet (an Eval) |

## Tests

- **The first line says read only only when every tool is a read**, and `may_change` for a
  grant with a write tool, or with no flags. The phone refuses a sheet whose `reads_only`
  doesn't match the grant it read.
- **Its Card on the sheet is the draft the phone read from KIFF**, and the signed version is
  that draft's.
- **No placeholder but `{last4}`, `{terms}` and `{privacy}`**, and every line is in the 8
  languages.
- **One fingerprint per key setup with a Card:** the phone signs one `kiff.requests.v1`
  message, and both services accept it once.
- **The negatives:** the signature reused on a third request is refused; a swapped
  `with` hash is refused by both services; a `signed_at` outside 5 minutes is refused; a
  device-key (window) signature in `v3=` is refused.
- **The key never leaves the phone except to the connection server**, and the last 4 aren't
  kept after the sheet closes.
- **A card whose connection is already connected** shows only the done line and Its Card.
