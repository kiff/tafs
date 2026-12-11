# tafs in your Chrome

A taf, running in tafs cloud and often unattended, uses the owner's own Chrome through the tafs extension. planque
decides every step and records it, KIFF counts it on the taf's Card, and anything risky waits for the owner's approval
on the phone. It is a second driver for planque's browser connection (`kind: "browser"`, the `browse_*` tools and their
guard), in the owner's Chrome instead of planque's hosted browser.

**It ships behind tafs cloud's switch, and is off until it's done and proved.** Nothing here runs for anyone until
planque offers the `extension` driver, which only the owner turns on, from the phone, per grant.

The extension's code is in `chrome/` (Manifest V3, plain ES modules, no bundler). planque's side is in kiff/planque.
This page is also the contract between the extension, planque and the phones: each side builds to it, and a change to
it changes all three.

## What the extension is

| File | What it does |
|---|---|
| `chrome/manifest.json` | MV3. Permissions at install: `storage`, `alarms`, `scripting`, `sidePanel`, `tabs`, `tabGroups`, `webNavigation`, `declarativeNetRequest` (to fence a run's tabs; it widens no access), `webRequest` (0.2.28, the first store release with it; observing only: it tells the extension that its own fence stopped a page's send during a view act, so the act answers `sent_data`; it blocks and changes nothing, reads no body or header, and Chrome shows no warning for it). **`<all_urls>` at install** (`host_permissions: ["<all_urls>"]`, from 0.2.37; before, `["https://*/*", "wss://*/*"]`): one Chrome prompt when the extension is installed, never one per site (the owner's choice, 23 Nov; `chrome/store/test_manifest.py` pins it). It is `<all_urls>` for the picture alone: `chrome.tabs.captureVisibleTab` needs it or `activeTab` (a click on the extension each time), and with `https://*/*` Chrome refuses every capture, so no act was pictured and no look could be taken (`chrome/e2e/pictures.e2e.test.js` takes one in real Chromium and fails on the old list). It widens no reach: runs open, read and act on https sites only (`sites.js`), a run's tab blocks plain http (the fence), and the webRequest listener still watches `https://*/*` and `wss://*/*` alone. No `debugger`, `downloads`, `cookies` (yet: it comes with the release that reads the person's yes, below, "When you use its tab"), `history`, `webRequestBlocking`, `nativeMessaging` or `notifications`. |
| `chrome/src/sw.js` | The service worker: keeps the pairing, connects to planque when paired, runs what planque sends, answers the side panel. |
| `chrome/src/relay.js` | The one connection to planque, always opened by the extension. Nothing connects in. |
| `chrome/src/protocol.js` | Checks each step as planque's and signs each answer. |
| `chrome/src/pairing.js` | The pairing code, the extension's proof, and the check of the phone's answer. |
| `chrome/src/crypto.js`, `jcs.js` | Keys, signatures, HMAC, canonical JSON. |
| `chrome/src/runner.js` | Runs checked steps in the run's own tabs. |
| `chrome/src/sites.js` | Where a run may go, enforced in the extension. |
| `chrome/src/guard.js` | The act rules, mirroring planque's `browser.Refuse`. |
| `chrome/src/refused.js` | Whether a site refused the run (`site_refused`), as planque's hosted browser reads it. |
| `chrome/src/page.js`, `mask.js` | The content script: reads a page as the taf sees it, masks, does one act. |
| `chrome/src/dialogs.js` | In a run's tabs only: the page's dialogs stop blocking, and a confirm is never accepted. |
| `chrome/src/store.js` | What's kept in IndexedDB: the key pair, the pairing, the KIFF session and the begun Coach chats; and this profile's random id in `chrome.storage.local` ("What's kept"). |
| `chrome/sidepanel/` | Pairing, and while a taf works: what it's doing, Pause, Resume and Stop. It reads in its words' language and direction: the page takes `lang` from the catalog Chrome serves (`catalog_lang`, English for a language the extension doesn't ship) and `dir` from that language's CLDR data (`src/direction.js`), and its layout names sides by start and end. The page's floating bar (`src/bar.js`) does the same. In a right-to-left language, each paragraph of words from outside the catalog (a taf's or Coach's answer, the person's own message, a taf's name, a site, a step, a file) reads by the one right-to-left rule (`src/paragraphs.js`, contracts/flows/rtl-lines.json): right to left when it holds a character of bidi class R or AL, else as written, and on the screen's side either way. The classes come from `src/bidi-r-al.js`, the table `scripts/bidi_rtl_table.py` writes. |
| `chrome/_locales/` | The words, in the 43 languages the apps ship, generated from the apps' shared words by `app/strings/chrome.py` (`app/strings/README.md`): the extension's own lines are `extension.*` there, and the lines it shares with the phones are theirs. Nobody edits these files by hand; `generate.py --check` fails when one differs. `core.test.js` checks every locale has English's keys and placeholders, and a description of at most 132 characters, Chrome's limit. |

## Crypto

- **Every key is ECDSA P-256 with SHA-256:** the extension's (WebCrypto, not extractable, kept in IndexedDB), the
  phones' (their device keys, as for every approval), and planque's step key.
- **A signature is over a label, a zero byte, then the body's canonical JSON** (RFC 8785):
  `sig = ECDSA(label ‖ 0x00 ‖ JCS(body))`, sent as the raw 64-byte `r‖s` (IEEE P1363), base64url without padding.
  planque converts its keystore's DER to `r‖s`, and the phones convert theirs. The extension also reads a DER signature,
  but sends only `r‖s`.
- **Keys are SPKI DER, base64url without padding.** `chrome_key_sha256` is the SHA-256 of the extension's SPKI DER, in
  lowercase hex.
- **Each direction and purpose has its own label,** so a signature made for one message is never valid as another:

| Label | Signed by | Over |
|---|---|---|
| `tafs-chrome/pair/v1` | the phone | a pairing's confirmation |
| `tafs-chrome/hello/v1` | the extension | its proof on connect |
| `tafs-chrome/welcome/v1` | planque | its proof on connect |
| `tafs-chrome/step/v1` | planque | a step |
| `tafs-chrome/result/v1` | the extension | a step's answer |
| `tafs-chrome/release/v1` | the phone | one sealed value for one fill |
| `tafs-chrome/release/v2` | the phone | a sealed fill of 1 or 2 fields of one read, each field with its seal's digest: `{chrome_id, op, origin, read_id, fields, nonce, exp}` ("Release v2 and the seal") |
| `tafs-chrome/seal-key/v1` | the extension | its encryption key, for the phone to seal to: `{chrome_id, seal_pub, created}` |
| `tafs-chrome/unpair/v1` | the extension | its own unpairing |
| `tafs-chrome/sensitive/v1` | the phone | one sensitive site allowed for one grant: `{chrome_id, grant, site}` |
| `tafs-chrome/sites/v1` | the phone | a grant's sites, when the owner approves the grant: `{chrome_id, grant, sites}` |

- **HMACs** are HMAC-SHA256 under the pairing code's secret, over `label ‖ 0x00 ‖ data`, with `tafs-chrome/ext/v1` and
  `tafs-chrome/phone/v1`.
- **planque's step key is pinned in the build** (`chrome/src/config.js`), one per environment. A new key ships as a new
  build. A build with no key pinned pairs with nothing.

## Pairing: it starts on the phone

The owner pairs from the phone, and only types a code into Chrome. A code shown by someone else's extension can never get
the owner to pair a stranger's Chrome, and planque never learns the part of the code that proves both keys.

1. **The phone opens a pairing.** `POST /v1/accounts/{t}/chromes/pairings` is signed by the phone as every planque call
   is, and answers `{pairing: "pr_…", lookup: "K7QF"}`. The phone makes a **17-character secret** of its own (about 83
   bits, so a proof planque stores can't be searched offline) that it never sends. It shows `K7QF-29XM-DPQR-STVW-XYZ2-3`
   (the lookup, then the secret in groups of four) for 10 minutes, with "Pair only a Chrome on a computer you're at". The
   characters exclude `0 1 I L O U`, and the extension takes the code with or without dashes and in any case.
2. **The owner types the code into the side panel.** The extension makes its key pair and calls
   `POST /v1/extension/pairings/{lookup}` (unauthenticated, rate-limited per lookup) with:
   ```
   {key: <SPKI, base64url>, version, manifest_hash (64 lower-case hex), browser, os, kiff_offer,
    proof: HMAC(secret, "tafs-chrome/ext/v1" ‖ key ‖ kiff_offer),
    profile_id, one_touch: true,
    one_touch_proof: HMAC(secret, "tafs-chrome/ext-one-touch/v1" ‖ key ‖ kiff_offer)}
   ```
   `profile_id`, `one_touch` and `one_touch_proof` are the newer fields (below). A planque that predates them refuses the
   body (`400`, "unknown field"), so the extension sends the offer once more without them: it then pairs the old way.
3. **The phone reads the pairing** (`GET …/pairings/{pairing}`: `status` is `waiting_for_chrome`, then
   `waiting_for_phone` with the extension's `key`, `key_sha256`, `proof`, `version`, `browser` and `os`, then
   `confirmed`; `contested` when a second Chrome posted on the code, which planque then spends; an expired pairing
   is 404) and checks `proof` with its secret. A wrong proof
   means another extension used the lookup: it stops there. It shows the browser and OS, the owner names it
   ("Work Mac"), and Face ID or the fingerprint signs `tafs-chrome/pair/v1` over:
   ```
   {pairing, chrome_key_sha256, name, phone_key, phone_proof}
   phone_proof = HMAC(secret, "tafs-chrome/phone/v1" ‖ phone_key ‖ sha256(chrome key))
   ```
   (`sha256(chrome key)` is the raw 32 bytes here, and lowercase hex in the signed body.) It sends that with
   `POST …/pairings/{pairing}/confirm`, and planque binds `chrome_id` (`chr_…`) to the account. The account's Chromes
   are `GET …/chromes` (`{chromes: [{chrome_id, name, browser, os, version, paired_at}]}`, 404 while planque doesn't
   offer them) and `DELETE …/chromes/{chrome_id}`.
4. **The extension polls** `GET /v1/extension/pairings/{lookup}?key=…`. It gets `202` while the phone hasn't confirmed,
   then, once, `{pairing, chrome_id, name, phone_key, phone_proof, phone_sig}`; 404 for a key that isn't the pairing's.
   Its `POST` answers 403 for a build that isn't released, and 404 for an unknown or expired code and for one another
   Chrome used (planque spends it, and the phone reads `contested`), so a sweep can't tell them apart. It keeps the pairing only if `phone_proof`
   holds under the secret it typed and `phone_sig` holds under `phone_key` (`pairing.checkConfirmation`).
   - **With one fingerprint** (`kiff.requests.v1`) the answer carries `tenant`, `signed_at` and `kiff_request_sha256` beside
     `phone_sig`, all three or none, and `phone_sig` is then the approval key's signature over `kiff.requests.v1`, the
     tenant, `signed_at` and the sorted SHA-256 (lower-case hex) of this pairing's message (`tafs-chrome/pair/v1`, a zero
     byte and the body's canonical JSON) and of KIFF's request for the extension's view-only device. The extension
     rebuilds its own message and takes KIFF's hash as given; a request paired with itself, a newline in a field or a part
     of the three is refused. Without them `phone_sig` is checked over the pairing alone, as before.
   - **The offer carries `profile_id`**, an id the extension keeps for its Chrome profile (see "What's kept"). The phone
     uses it only to pre-select which Chrome a re-pairing replaces; it isn't covered by the proof and authenticates nothing.
   - **`one_touch: true` says this extension checks the combined signature**, and `one_touch_proof` is what makes the flag
     the extension's: the key's proof under its own label, so it is made only with the code's secret, which planque never
     sees. The phone sends the combined signature only when `one_touch_proof` verifies, else the two signatures of today,
     so a phone that doesn't know the flag, and an extension that predates it, pair as before. The key's `proof` is
     unchanged, as the phones verify it today.
   - The secret then leaves memory.
   - A new phone (a new device key) pairs again; planque never carries a phone key over.
- **Several Chromes:** each paired Chrome has its name, and a grant names the one it uses.
- **Only the owner, on the phone, turns the `extension` driver on for a grant.** Nothing in a taf, Coach or a page can.

### The extension's KIFF device (view-only)

The extension is also a **view-only KIFF device** of the account, paired in the same step, so the side panel can talk
to Coach (§ "Coach in the side panel") through tafs cloud's own routes. tafs never takes a back door into KIFF.

- **Its own second key** (P-256, WebCrypto, not extractable), separate from its planque key, and KIFF's own
  `kiff.pair.v1` offer for it (`chrome/src/kiff.js`): `{v, pub, name: "tafs for Chrome", platform: "chrome",
  kind: "extension", key_store: "software", nonce, exp}`, with no `approval_pub` and no `credential`. KIFF pairs it
  view-only and refuses `chrome`/`extension` otherwise.
- **It rides the Chrome offer:** `kiff_offer` (its text) goes with the planque offer, and the extension's proof covers it:
  `proof = HMAC(secret, "tafs-chrome/ext/v1" ‖ key ‖ kiff_offer)`. planque keeps it as given, and the phone checks it
  with the proof. So planque can swap neither key.
- **One Face ID on the phone** signs the Chrome confirmation, then KIFF's `POST /v1/me/pairings` for that offer, as Add a
  device does, with the approval key and no second prompt (`AppModel.confirmChrome`). KIFF's pairing goes first, so a
  Chrome is never confirmed without its device. iOS reads the offer with `PairingRequest.read`, which takes `chrome` and
  `extension` only together and only with `key_store: "software"`. Android reads it with `PairQr.readChromeExtension`, to
  the same rule, and asks a second fingerprint for KIFF's pairing: its approval key unlocks for one signature.
- **The extension claims its session** as an iPad does: `POST /v1/pair/claim` with the nonce, its KIFF key and the
  `kiff.pair.claim.v1` proof (a DER signature, standard base64), every 3 s while the offer lives. A session that isn't
  `approval_mode: "view"` is ended at once with `POST /v1/auth/device/logout` and never kept.
- **The session reads and chats only.** KIFF refuses it every approval route (`403 view_only`). It's kept in IndexedDB
  with the pairing, and unpairing ends it with its own bearer (`/v1/auth/device/logout`).
- **Unpair waits for KIFF's answer**, as the shared flow says (`contracts/flows/sign-out.json`, `kiff.js`'s `signOut`): a 2xx, or
  a 401 (KIFF had ended the session already), and the extension unpairs from planque and wipes itself. Any other answer (KIFF
  refused or failed), or none (not reached), keeps this Chrome paired, with its session, and the panel says "Unpair didn't go
  through." with KIFF's answer in the app's own words, so a session KIFF still holds is never forgotten here while it goes on
  working (`e2e/unpair.e2e.test.js` presses Unpair against a KIFF that answers 503, 403, 204 or 401, or drops the connection).
  An unpair from the phone (planque closes with `4410`) wipes the extension whatever KIFF answers. Approval and the
  first-run welcome have no step here (`docs/vector-coverage.md`): approvals stay on the phone, and pairing is the first run.

## Pairing by QR: Chrome shows, the phone scans (being built)

Typing a 25-character code from the phone into Chrome was the hard part of pairing. So the side panel shows a QR, and the
owner's phone scans it **from inside tafs** (Account › Chrome › Pair a Chrome); a camera app's scan opens nothing. The
secret still never reaches planque. What's new is that Chrome starts the pairing, which would let a phishing page show its
own Chrome's QR, so **both screens show a match code** and the phone asks "Does your Chrome show K7Q2?" before the
fingerprint. The owner's own side panel shows no code for someone else's Chrome. Vectors: `vectors/chrome-qr-pairing.json`
(written apart in Python); the extension's side is `chrome/src/qrpair.js` and `chrome/src/qr.js`.

1. **Chrome makes a lookup and a secret `S`**, both in the code alphabet (`23456789ABCDEFGHJKMNPQRSTVWXYZ`, no look-alikes):
   13 + 27 characters (about 64 and 132 bits) for a QR, 8 + 17 (about 40 and 83 bits) for the typed fallback. Chrome picks
   the lookup itself, because its proof binds it.
2. **Chrome starts it**, unsigned: `POST /v1/extension/pairings` with `{lookup, key, proof, version, manifest_hash, browser,
   os, profile_id, one_touch, one_touch_proof, kiff_offer}`, where `proof` is HMAC(S, `tafs-chrome/qr-ext-proof/v1` ‖ 0 ‖
   key SPKI ‖ lookup ‖ kiff_offer) and `one_touch_proof` is a typed code's, under `S`. planque answers **201**, **409** (the
   lookup is taken: Chrome makes another), **403** (not a listed build) or **429**. An unclaimed lookup lives 2 minutes.
   Nothing reaches an account until a phone claims it.
3. **The QR** says `TAFS-PAIR:1:<lookup>.<S>` (QR's alphanumeric characters only: a version 3 code). The panel makes a new
   one every minute, with a new lookup and `S` and the same key, for ten minutes, then offers "Show a new code". The typed
   fallback shows the lookup and `S` together in groups of four, for a phone that can't scan.
4. **The phone reads, then claims it.** First, signed and claiming nothing: `GET /v1/accounts/{t}/chromes/pairings/{lookup}/chrome`
   (**200** with exactly `key`, `proof`, `browser`, `os` and `kiff_offer`; one **404** for a code that's unknown, expired,
   claimed or of another shape; limited as claims are). The phone checks Chrome's proof with `S` before anything else, so
   planque, which never has `S`, can't put another key there unseen. Then it claims, signed:
   `POST /v1/accounts/{t}/chromes/pairings/{lookup}/claim` with its key and `phone_proof`
   = HMAC(S, `tafs-chrome/qr-phone-proof/v1` ‖ 0 ‖ phone key ‖ SHA-256(Chrome's key) ‖ lookup). planque binds the lookup to
   the account once and answers Chrome's key, proof, browser, os and KIFF offer. The phone takes the claim only when that
   answer is the Chrome it read, byte for byte (key, proof and KIFF offer); anything else ends the pairing.
   Claims are rate-limited per account and per address.
5. **Both screens show the match code**: HMAC(S, `tafs-chrome/match/v1` ‖ 0 ‖ Chrome's SPKI ‖ phone key ‖ lookup), its
   first 8 bytes as four big-endian 16-bit numbers, each mod 29, in the code alphabet without S. Chrome reads the claim from
   `GET /v1/extension/pairings/{lookup}?key=…` (**200** `{claimed: true, phone_key, phone_proof}`), checks the phone's proof,
   and shows the code. The phone asks "Open the tafs side panel in your Chrome. Does it show K7Q2?". **No** ends the
   pairing (planque forgets the lookup: Chrome reads **410**).
6. **The person at the Chrome says yes too.** With the match code the side panel shows **Pair** and **Cancel**, asking
   "Pair this Chrome? Only if your phone is asking about this same code right now", the one check a stranger can't fake:
   anyone who saw the QR (a shared screen, a call, a photo) holds `S` and could claim and confirm from their own account
   with equal codes, but then the owner's own phone asks about no code. When planque names the claiming account, it's
   that account's **verified sign-in address, in full** (a masked one is easy to look like), and the question names it
   with the same condition. Cancel ends the pairing (`/refused`).
7. **Yes on the phone, then the fingerprint**, confirms as a typed code does (`…/confirm`), with the QR `phone_proof`.
   Chrome takes the confirmation only once Pair was pressed in it, only for the phone key it showed the code for, checks
   the phone's signature itself, and is paired.
8. **Afterwards** every device on the account is told "Chrome on Mac was paired", with Remove on the notice (the phones).

The typed code from the phone ("Pairing: it starts on the phone") stays **the panel's default** until the phones' apps
scan a QR; "Show the code to scan" starts one. It's also what the panel shows whenever planque doesn't know the QR start
(404).

## Your Chrome (design, for the owner's read; not built yet)

What the owner lives with: a browser connection is on one of their Chromes, they can see which, and pairing again, unpairing
or switching never leaves a connection pointing at a Chrome that's gone. Nothing moves without the owner's approval.

1. **Re-pairing replaces, never adds.** The pairing confirm names the Chrome the new one replaces (`replaces: "chr_…"`,
   planque's field, on the confirm's own signature) and the connections that move (`carried`). The phone **pre-selects**
   what it replaces: the Chrome with the same `profile_id` (an id the extension keeps for its Chrome profile, kept across
   key changes and updates); else, when the extension was reinstalled and its id is new, the one Chrome on the same
   browser and system that hasn't connected since the new one arrived. The owner can pick none ("a new Chrome") or
   another. With nothing chosen, nothing moves.
   - **What the fingerprint binds is `carried`.** Each connection's sites are signed for one Chrome
     (`tafs-chrome/sites/v1` over `{chrome_id, grant, sites}`), so the pairing body the phone signs for the extension
     (`tafs-chrome/pair`, inside the one `phone_sig`) carries `carried: [{grant, sites}]`, one entry per connection that
     moves. The phone reads each from the old Chrome's verified signed copy, never from what planque says, and shows them
     on the replace's approval ("moves Wiki lookup: wikipedia.org"). planque moves exactly the grants it sent, each only
     if it's on the Chrome replaced with exactly those sites; if planque relayed another list, the extension's check of
     `phone_sig` fails and nothing is paired. Ending the old Chrome's other connections is taking power away, as unpair is.
   - **Carried again:** a carried connection has no `sites_sig` of its own, so the new Chrome keeps the pairing as the phone
     signed it (planque's `paired_with` on the Chromes list: the pairing body and `phone_sig`). A later re-pairing carries it
     only when the phone verifies that `phone_sig` with its own key, for that Chrome's key and exactly the connection's sites,
     as planque checks too; else it ends with the old Chrome.
   - **The extension's rule for `carried`:** read only from the confirmed pairing body; at most 50 connections and 100
     sites each, no grant twice, each site passing the same check as a grant's sites, in the order sent. A step for a
     carried grant is accepted when its sites are within the carried sites for that grant (the same "within" as a fresh
     `sites_sig`), else by a fresh `sites_sig` for this Chrome as today; planque marks such a step `carried: true` with no
     `sig`. The entries live with the pairing and go with unpairing. Like any `sites_sig` today they don't expire, so a
     later narrowing of a grant's sites relies on the fresh signature being sent.
   - **What doesn't move:** the owner's yes for a sensitive site (`tafs-chrome/sensitive/v1` is over the old Chrome's id;
     they allow it again, and the replace's approval never promises it), and the pictures kept of the old Chrome's acts (they go with it).
2. **"Your Chrome" is a choice per connection.** Each browser connection names one Chrome. A new connection takes the most
   recently approved Chrome by default; Coach says which and the owner can pick another. Switching an existing
   connection to another Chrome is one signed planque call (`PUT /v1/accounts/{t}/grants/{grant}/chrome {chrome_id}`,
   routine: a tap inside an open approval window, else the fingerprint). Its sites and Card stay; it goes to the new
   Chrome's key.
3. **Unpairing a Chrome ends its connections.** The unpair confirm lists them ("ends Wiki lookup's wikipedia.org"); once
   unpaired, planque revokes each, so nothing dangles. They come back only by connecting again, or by a replace (1).
4. **Every browser connection names its Chrome**, its name and browser ("Work Mac · Chrome 131"), wherever a
   connection is listed: the taf's page, Coach, Account › Chrome (each Chrome with the connections on it). Coach can
   propose removing a connection whose Chrome is gone; removing is a safe route (the device key, no fingerprint).
5. **One fingerprint per act.** Pairing is one prompt on every phone. The two approval-key signatures it needs today, the
   extension's `phone_sig` over the pairing (`tafs-chrome/pair`) and KIFF's view-only device for the extension
   (`POST /v1/me/pairings`), become one `kiff.requests.v1` signature: `kiff.requests.v1`, the tenant, `signed_at`, then the
   SHA-256 (hex, sorted) of the pairing message the extension checks and of KIFF's `kiff.request.v1` message. The phone
   sends planque's confirm `tenant`, `signed_at` and `kiff_request_sha256` (all three or none), which the extension
   collects beside `phone_sig`; the extension rebuilds its own pairing
   message, hashes it, and checks the one signature over both, as KIFF checks its half. planque's confirm stays on the
   device key, and the replace (1) is in it.
6. **Isolation is unchanged.** Each Chrome keeps its own key; each connection keeps its own signed sites and its own tab
   group; a step still goes only to the Chrome its connection names. A replace or a switch changes the Chrome a
   connection uses, never its sites or Card.

Who builds what, once the owner agrees: planque (`replaces` on the confirm, the switch route, revoke on unpair, the Chrome
on each connection's read), the extension (`profile_id` in the pairing post), Coach (the default and the choice, removing
a dead connection), and the apps (the replace choice at pairing, the Chrome on each connection, Account › Chrome).

## Connect: both ends prove themselves

`wss://relay.planque.kiff.dev?chrome=chr_…` (the WebSocket API's own domain, mapped onto its stage, so no path), opened by the extension:

1. **The extension sends** `{type: "open"}` once the connection is up. planque's relay can't post to a connection until
   its connect has returned, so the extension speaks first.
2. **planque answers** `{type: "challenge", nonce_p}`. The challenge is what makes a replayed hello useless, so it stays.
3. **The extension answers** `{type: "hello", chrome_id, nonce_p, nonce_e, version, manifest_hash, sig}`, signed with its
   paired key. planque checks the key, and checks `manifest_hash` against its allowlist of released builds; anything else
   is closed with `4403`. Beside the signed body, never inside it, the hello carries `seal_key`: the extension's encryption
   key signed under `tafs-chrome/seal-key/v1` ("Release v2 and the seal"). The hello's signed bytes don't change, and a
   planque that doesn't read `seal_key` ignores it.
4. **planque answers** `{type: "welcome", sig}`, its step key's signature over `{chrome_id, nonce_p, nonce_e}`. The
   extension checks it with the pinned key, or closes.

**Before the welcome, anything else closes the connection.**
- **Close codes:** `4401` (unknown Chrome), `4403` (build not allowed), `4410` (unpaired: the extension wipes itself).
  - planque's relay can't choose a close code. So planque sends `{type: "close", code, reason}` and then drops the
    connection, and the extension treats the message's `code` exactly as a close code, at any point, before the
    welcome too.
  - It needs no signature, as with `stop`: closing only takes power away. A forged `4410` could only wipe the
    extension, and only planque can post to the connection.
  - A real close code counts too, and a `4410` wipes once.
- **The relay's limits:**
  - A connection is dropped after 10 minutes idle and after 2 hours in all. One dropped during a run is opened again at
    once, then after 2, 4, 8, 16 and 30 seconds. Idle, the next alarm opens it.
  - A message carries at most 128 KB. A result over 120 KB has its page cut until it fits (`relay.js` `cutPages`), and the
    page says what was cut (`truncated`: `text`, `options`, `links`). The text goes first, to 4,000 characters, with `more`
    and `next_offset` as a window has, since planque's fingerprint of a read doesn't count text; then a select's options past
    10, links past 50, the rest of the text, and every link. The fingerprint does count options and links, so a page cut
    there is another read than the same page uncut: steady while the page stays over the limit, but a page near it can go
    from one to the other and give `page_changed`, and the taf reads again. Fields and controls are never cut: an act names
    them. **A step whose effect has happened is never answered as failed for its size** (a taf told its click failed may
    click Submit again). When even the cut page doesn't fit, an `act` (its `back` included) or a `hand` that ran is answered
    `{ok: true, page: null, page_dropped: "page_too_large"}` (0.2.21; before, `page_too_large`, a failure), with
    `page_dropped` inside what's signed, and the taf reads again. Only an `open` or a `read` whose fields and controls alone
    are over the limit is answered `page_too_large`, signed as any result: nothing happened that a second try would repeat.
- **Keepalive:** `{type: "ping"}` / `{type: "pong"}` every 20 s, a run on or not. MV3 keeps the service worker alive
  while messages flow: traffic under 30 s is what keeps an MV3 worker, and so the socket, alive (an idle one is otherwise down about half of each minute). Since 0.2.29 nothing else can wake a stopped worker but the alarm (no Web Push, see "Waking the extension"), so an idle connection pings too. At 10,000 idle installs that is a message each every 20 s, about $2 to 3 thousand a month.
- **The allowlist of released builds** is planque's `deploy/chrome-builds.txt`, one released build per line
  (`<manifest sha256> <version>`). The release workflow opens the planque PR that adds a line, and two people merge it.
  Removing a line revokes that build at the next deploy.
- **While no run is on,** the extension wakes on an alarm every minute and connects, so planque can hand it a step, and it
  **never closes the connection for being idle** (it did, after a minute, and a step that came while it was closed was refused at once: the
  owner's runs reached their Chrome about half the time). Chrome still stops an idle service worker after about 30 s, which
  drops the socket unless there is traffic (the ping above), so the alarm and the ping are what keep it reachable.
- **Waking the extension: no Web Push** (0.2.29). Earlier builds gave planque a silent Web Push subscription (`userVisibleOnly: false`),
  which made Chrome ask `notifications`; the extension never showed one, and the Chrome Web Store removed 0.2.28 for asking a
  permission it didn't use. 0.2.29 asks no `notifications`, subscribes to nothing, sends planque no `{type: "push"}`, and drops a
  subscription an earlier build made, so planque's push to it is answered gone. A stopped worker is woken by the alarm, and the ping
  keeps a connected one up.
- **`manifest_hash`** names the build: the SHA-256 of the manifest's canonical JSON (RFC 8785, `chrome/src/jcs.js`)
  without `key` and `update_url`, written as **64 lower-case hex characters** in the pairing and in the relay's `hello`
  alike (not base64url, which every other value in this protocol uses). The Chrome Web Store adds `update_url` to the
  manifest it serves, and Chrome adds the listing's `key` at install and rewrites the file in its own form, so the file's
  bytes differ between the zip and an install; the canonical name doesn't. `chrome/store/package.py` prints it from the zip
  (`build name`), so a release's allowlist line (`chrome-builds.txt`) is known before the store has the build, and planque
  looks a build up by the text it is sent. `manifestHashOf` in `chrome/src/crypto.js` is the one place the extension makes
  it. Builds up to 0.2.24 sent the raw file's SHA-256, so their lines stay as they are (0.2.24: the zip's and the store
  install's).

## Steps

**planque sends** `{type: "step", step, sig}`, where `sig` is its step key's signature over `step`:

```
step = {id: "op_…", nonce, exp: <unix ms, at most 30 s ahead>, chrome_id, run, taf, grant,
        sites: ["shop.example", …], sites_signed: {sites, sig},        // sig: the phone's, tafs-chrome/sites/v1
        sensitive_allowed?: [{site, sig}],                            // sig: the phone's, tafs-chrome/sensitive/v1
        op: "open" | "read" | "act" | "hand" | "close" | "read_page" | "find" | "view",
        url?,                          // open: a start URL or a link from the current read, already checked by planque
        offset?,                       // read: a later window of the page's text (a whole number, 0 or more; default 0)
        ref?, from?, from_print?, max_elements?,   // read_page (0.2.27): one subtree, or on from a read's next_ref and
                                                   // next_print; never both
        query?,                        // find (0.2.27): a role word and the page's own words, at most 200 characters
        view?: {ref, kind: "link" | "select" | "check" | "page", choose?},   // view (0.2.27): "The structured read" below
        read_id?,                      // act, hand: the read it was planned from; view: the latest structured read
        hand?: {words, ref?},          // hand: what the person is asked to do in the page (a step handed to the person, below)
        act?: {kind: "click" | "fill" | "select" | "check" | "press" | "scroll" | "back", ref?, value?, keys?, sealed?},
        release?}                      // only with act.sealed: the phone's release
```

**A clock that is a little off.** The extension checks `exp` against its computer's clock, which drifts (one that doesn't sync can be a minute or more out), and a step checked against the wrong now would be refused whole. So the check has slack: `SKEW_MS` (60 s) either way, and when planque's welcome carries its own time (`now`, unix ms, within 2 minutes of this clock), the clock is read by that offset and the slack is `SKEW_KNOWN_MS` (5 s) (`protocol.js`, `clockOffset`). The welcome's proof covers the connection's nonces, not the time, so the offset only ever shifts the reading a little. A step is still signed, bound to this Chrome, and takes once: the slack widens how long its expiry reads as valid, never what it may do.

**The extension runs nothing that isn't planque's, for this Chrome, unexpired and new** (`protocol.checkStep`). A nonce
is remembered for 10 minutes, in `chrome.storage.session`, so a step replayed after MV3 stops the service worker is still
refused. A nonce is taken once even when the same step arrives twice at once on a worker that just started: the kept
nonces are loaded once, through one shared load every step waits for, and after it the check and the taking are one
synchronous step (`Nonces.take`). A load that fails refuses the step, and the next step loads again.
- **A run's sites are the phone's, never planque's word alone.** When the owner approves a grant, the phone signs its
  sites (`tafs-chrome/sites/v1` over `{chrome_id, grant, sites}`). A run's first step carries that as `sites_signed`, and
  its `sites` must lie within the signed list (`protocol.checkSites`, with the paired `phone_key`). Later steps can never
  widen them. **Chrome's permission is not a gate here:** the extension holds every https site at install, so the phone's signed list, the per-tab network fence and the extension's own checks below are what keep a taf off a site its connection doesn't list.
- **A grant's `sites` never name a public suffix** (`com`, `co.uk`, `github.io`, …: `sites.siteOK`). Such an entry
  reaches nothing.
- **A sensitive site opens only on the paired phone's own allowance** (`sensitive_allowed[].sig`, the phone's
  `tafs-chrome/sensitive/v1` over `{chrome_id, grant, site}`, checked with the paired `phone_key`, `protocol.checkAllowances`).
  planque relays it, and an entry without a valid one is dropped. The phones sign it when the owner approves a grant that
  names a sensitive site.
- **A step that doesn't verify gets no answer at all** (0.2.14, `Relay.receive`): one `checkStep` refuses (not planque's
  signature, not for this Chrome, expired or too far ahead, replayed, malformed, no sites) is dropped, not run and not answered,
  so this extension's key never signs over an `id` and a `nonce` it can't trust; planque's own step timeout covers it. Before
  0.2.14 such a step carrying a string `id` was answered with a signed `bad_step`. A step that verifies and is then refused (the
  runner's checks below: a malformed act or offset, a site off the run's, a paused or stopped run) keeps its signed refusal.

**The extension answers** `{type: "result", id, nonce, chrome_id, ok, page, error, sig}`, signed with its key over
`{id, nonce, chrome_id, ok, page, error}`. The step's own `nonce` and this Chrome's `chrome_id` are inside what's signed, so
planque files a result only against the pending step it sent to this Chrome, and one can't be replayed for another step:

```
page = {read_id, url (no query or fragment), title, text (a window of ≤ 20 000 characters of the masked text),
        offset?, more?, next_offset?,        // see "A page's text comes in windows"
        fields: [{ref, label, kind, value?, options?, masked?, disabled?}],
        controls: [{ref, label, submits, places_order?}], links: [{ref, label, url}],
        payment_frame?, dialog?: {kind, text}, checkout?: {lines: [{item, quantity, price}], total, currency},
        search?: {action, query_param}, offer?: {price?, currency?, availability?}, offset_past_end?}
error = {code, detail?}      // detail never carries page text
```

- **This is planque's `browser.Page`,** plus `read_id`.
  - `fields[].kind` is planque's set: `text, email, tel, number, search, select, checkbox, textarea, password, card, code,
    other`. Card and code come from `autocomplete` (`cc-*`, `one-time-code`) and the field's name.
  - `fields[].value` is left out of a field **Chrome autofilled** (its `:autofill` state, as when the person picks one of their
    saved addresses): that's the person's data, with or without a hand-over (0.2.38). The field and its label are still read.
  - `controls[].places_order` comes from the page's semantics, in no language: a payment provider's button, the submit of
    a form with a card field, or a submit inside an order's structured data. The words are planque's fallback.
  - `payment_frame` is a payment provider's frame on the page.
  - With these facts, planque refuses a payment step before it reaches the extension, whose own check stays as the second
    guard.
- **`search` is the shop's own search, as the page offers it:** a GET form on the page's own https site (the same
  registrable domain: never a shared suffix such as `myshopify.com` or `co.uk`, whose subdomains are other people's) with
  exactly one visible, named text or search box. With several such forms, only one that says it's a search (`role="search"`,
  a search box, or a query's usual name such as `q`) counts; otherwise nothing is guessed. `action` is its address without
  query or fragment, `query_param` the box's name. The taf builds a search address from it and opens it like any page, on
  the grant's sites. The form is read, never filled or sent. A POST form, another site's, or one holding a password, card
  or code field is left out. planque's own browser reports the same (`vectors/browser-search.json`).
- **`text` includes what open shadow roots show** (web components, where a shop may draw its price), in document order,
  slotted content through its slot. Closed roots stay unread. The field rules hold inside them too: after a hand-over, what
  the person typed into an editable or a `role="textbox"` stays out of the read in every open root, nested ones included. Prices drawn by a stylesheet (`::before`), on a canvas or as
  an image aren't text, and the taf says so rather than guess.
- **`offer` is a product page's offer as its own structured data states it:** the page's schema.org `Product` with its
  `offers`, or a top-level `Offer`, in JSON-LD (inside an `@graph` too). `price` is a plain decimal string as stated, given
  only with `currency` (ISO 4217); `availability` is the last part of a schema.org `ItemAvailability` (`InStock`,
  `OutOfStock`, `PreOrder`…). Nothing is guessed: offers at different prices (a product with options) give no price, a
  range (`AggregateOffer`) or a `priceSpecification` isn't read, and with nothing stated `offer` is left out. It's shown as
  "as the shop states"; the total a purchase binds is only a checkout's signed total. Cases: `vectors/browser-offer.json`,
  which planque's own browser reads too.
- **`offset_past_end`:** a read of the rest whose offset is at or past the end of the page's text as it is now (the page got
  shorter since the read the offset came from). Its window is empty, and the taf reads again from the start.
- **`checkout` is a checkout page as it shows itself,** read the way planque's own browser reads one, so the two agree on
  what the owner approves and what planque pays:
  - The total is one amount next to a "total" word (in the languages planque's own browser reads: English, German, French, Spanish, Italian, Dutch and Portuguese) in
    one currency (`EUR USD GBP CHF SEK NOK DKK PLN CZK HUF JPY CAD AUD BRL MXN`, or `€ $ £`). A row that names several
    amounts gives its last, and "grand total", "to pay" and their translations win over a plain "total". Two different
    candidates, or none, is no total, and then `checkout` is left out.
  - The lines are the rows (table rows, list items) with an amount in that currency that aren't a total, a subtotal,
    shipping, tax or a discount: the item's words, the quantity from "× 2", "x 2" or "qty 2" (else 1), and the price. A
    page that shows them otherwise gives a total with no lines.
  - Amounts are decimal strings, whichever marks the page uses (`1.234,50 €` and `$1,234.50` are `1234.50`). Words are masked
    like the page's text, and at most 50 lines go up.
  - **With a checkout, any click on the page is `payment_step`** (the guard's second look), whatever the control says.
- **`read_id` is the extension's own binding to the tab.** planque keeps its own fingerprint of the page it sent the taf
  (the URL, the title, and every ref with its kind and words, no values) and which `read_id` goes with it. Both are
  checked: planque refuses `page_changed` before sending, and the extension refuses it again in the tab.
- **`open.url` is never one the taf wrote:** the taf names a link ref or a start URL, and planque resolves and checks it.
  The tab keeps the full URL. Only the query-less URL goes up.
- **A page's text comes in windows.** A read answers the first 20,000 characters of the page's masked text, and at most
  20,000 bytes of it in UTF-8 (20,000 characters of Japanese are three times that). When the page
  goes on, `more` is `true` and `next_offset` is where the next window starts; a read with `offset: next_offset` answers
  that window, with `offset` set to where it starts. The text is masked before it is cut, so a secret is never split
  across a window. Fields, controls and links are the page's whole in every window, and a read at an offset is a read like
  any other: it has its own `read_id`, and an act names the latest read. An open and an act read the page
  back at the start. An `offset` that isn't a whole number, 0 or more, is `bad_step` and never reaches the page.
  A taf reads on, window by window, until it has what it was asked, and never tells the person how it reads, how much
  it read or a page's size (the tafs' shared instructions, `runtime/src/jobs.ts`; `a-browser-taf@7` for the tafs Coach
  sets up). At most it offers to read on about something the page covers.
  It opens one page at a time, never several in one turn, and a `browser_busy` answer (nothing sent) is never a failure:
  it waits the seconds given, then makes the same call once more (the shared instructions; kiff/agents also sends a
  turn's calls to one connection in sequence and waits out a busy answer itself).
- **A ref names one element for the life of the document** (`f`, `c`, `l` and a number; `page.js` `bind`). A read never
  renumbers what an earlier read named: an element keeps its ref while it's on the page and still what it was (its print:
  tag, type, name, label, words, target and row). One that goes leaves its number unused, one that changes gets a new number,
  and a node a page draws again in the same place, exactly as it was (a framework re-rendering a list), keeps the old node's
  ref. A new document starts again from 1. An act still names the read it was planned from.
- **The acts** (the guard, `guard.js`, then `page.js` `act`):
  - `click`, `fill`, `select` and `check` of a ref, as before. A `fill` with `keys: true` types one character at a time with
    key events, for a field that opens its list as you type (a city, an airport). A fill submits nothing, with one exception:
    a line break at the end of what is typed key by key into a one-line field is the Enter a person would press there
    (planque passes such a step with `submits: true`). It's pressed as `press Enter` is, with its key events (a search box
    with no form, run by the page's own script, searches on them) and the form's `requestSubmit`, under the same refusals
    and the same fence; on a checkout or payment page it is refused before anything is typed (`payment_step`, the guard),
    and in the page any card field on it counts as paying, in the field's own form or in none (a typed Enter is
    refused wherever `press Enter` would be, and on a page that takes a card). It's never typed as a character, which the
    field would drop. A line break anywhere else in a
    one-line field is refused (`bad_step`). A text area keeps it as text.
  - `press` of one key on a ref: `Enter`, `Escape`, `ArrowDown` or `ArrowUp`, and nothing else (no Tab, no shortcuts). The
    keys reach the page as key events; `Enter` on a field in a form then submits the form as the browser would
    (`requestSubmit`), unless the page cancelled the key. `Enter` on a checkout or payment page, in a form that takes a card
    or whose default button places an order (the browser's: the first control in page order that sends that form, an image
    button or one outside the form naming it by `form=` included), and any key on a password, card or code field, are
    refused, as a click there is.
  - `scroll` of a ref (into view) or of the page (`value` `down`, the default, or `up`, by most of a screen).
  - `back`, with no ref, in a tab of the run's own: the tab goes back to the page before the last one the run's work took it to,
    and the page there is read and fenced as any page is; nothing is clicked (0.2.15, `Runner.back`). The runner keeps each run
    tab's addresses from the navigations its own work committed (`noteAddress`, the trail, 50 at most; never the person's, 0.2.16); with none before the current one,
    `back` is `no_back` and nothing moves. Chrome skips a history entry no person's gesture made (after the taf's own click its
    back went nowhere, or further), so a back that doesn't land on that page loads it instead.
  - **`back` in a joined tab is always `no_back`, and nothing moves** (0.2.15). The run only reads the person's tab where it
    joined and acts there; Chrome skips the entries its acts leave, so a back would land on a page the person had before the run
    (and load it again).
  - planque sends these only once its `browse_act` takes them; until then the extension simply has them.
- **A link that acts is a control,** never a link to follow: one with a script handler (`onclick`), a button's role, or a
  URL that is this page plus a fragment. A link whose words pay is refused as a control would be, and on a checkout or
  payment page no link is followed at all: neither a URL nor its words can prove a link places no order. planque's
  guard does the same.
- **Every act answers with the page read back:** a click is never proof of its effect (content-script events aren't
  trusted input, and a site can tell).
  The read comes **after the navigation the act started**: the tab is looked at every 100 ms for up to 1 s, until it is loading or at another
  address, then until it is `complete`, then 600 ms more. A click that navigates nothing costs that second and no more. (Without the look, `complete`
  was still the old page's status and the taf read the page it had just left.)
- **`stop`:** planque may send `{type: "stop", run}` unsigned, since stopping only takes power away. The run ends and **its tabs stay open** (see the next section); that taf's next run, or unpairing, closes them.

### What the extension refuses, whatever planque sent

| Code | When |
|---|---|
| *(no answer)* | not planque's, not for this Chrome, expired, replayed, or malformed (`checkStep`): dropped unanswered, since 0.2.14 |
| `bad_step` | a verified step the runner can't take: a malformed act, hand-over or offset, an op it doesn't know, a run's sites that grow or aren't the phone's, or `check` with `unchecked` on a checked radio (a click never unchecks one; 0.2.20) |
| `bad_url` | not `https`, user info in the URL, or not a URL |
| `address_private` | an IP address (in any form a browser reads), or a local name (`.local`, `.internal`, …) |
| `site_not_listed` | a host that isn't one of the run's sites or their subdomains, including a navigation the page starts |
| `site_blocked` | Chrome's own pages, the Web Store, Google's account pages and KIFF's own (kiff.dev and its subdomains: a taf never drives the controls it's held by), always. Also a sensitive site (a bank or financial service, a payment account or merchant console, an investment or crypto account or wallet, an adult or a pirated site, or a password manager, by list and by name; the owner's list of 7 Dec, as Claude in Chrome blocks: mail, health and government sites aren't on it and open only when the grant lists them), unless the paired phone allowed it for this grant (`sensitive_allowed`, signed) |
| `page_changed` | the act's read isn't the tab's current read: a navigation, a new document, or an act since. Also a page in a joined tab its run's work never reached (0.2.15) |
| `given_back` | the person moved the tab the run was on, one of theirs it joined (0.2.15) or one of the run's own (0.2.16): their Back or Forward, an address, a reload, their own click, a navigation the fence stopped. The tab was given to them as it is: the run's next read, act or hand-over, until it opens a page, in a tab of its own; also an act whose wait the person's move ended |
| `hand_open` | a step is handed to the person and still open: the run reads, finds, looks at, opens and acts on nothing until their Done, Not now or the hand-over's 30 minutes (0.2.31). Read their answer with the hand-over's result first |
| `payment_page` | after a Done that answered a paying page's facts only, the tab is still at that address: a structured read, a find or a look is refused, and a read answers the checkout's facts only (`checkout_only`), until an open or a read that worked of another address (0.2.31) |
| `no_back` | a `back` in a tab of the run's own with no page before in the run's trail for it, and any `back` in a joined tab (0.2.15) |
| `ref_unknown` | the read has no such ref, or its element is gone, or it has become something else since the read: the element's tag, type, name, label, words and link target, and the words of the row it sits in, must be what the read saw |
| `disabled` | the page made the element unusable (0.2.20): disabled, a disabled fieldset's included (`:disabled`), inside an `inert` part of the page, or `aria-disabled="true"` on it or around it; a fill of a read-only text field or text area; a choice of a list that's disabled, or in a disabled group (no change is told) |
| `not_visible` | the element is hidden, off screen, or under another element at its centre |
| `secret_field` | a fill of a password or one-time-code field with a plain value, or a sealed value into a field its part doesn't fit. Also a sealed fill (`fields`) while the build's switch is off, or with no pairing or seal key, and any act with `sealed` |
| `seal_origin` | a sealed fill whose tab isn't at the release's origin, exactly and https; in the page, a frame that isn't the top one, an origin that isn't the release's, or a read that isn't the release's |
| `seal_invalid` | a sealed fill whose release doesn't pass: its shape, the phone's signature over this step, its fields, its read, its `exp` window, a nonce already used, a seal that doesn't open or unpad, or, in the page, the run's marks not naming each value |
| `sealed_field` | a fill, a key or a choice on a field the phone filled (a sealed fill), or one holding a value it filled that the taf's own `fill` didn't type there (the run's marks, on any page of the run) |
| `payment_step` | a fill of a card field, a click whose words or semantics pay or place an order, a control or link whose whole label sends money out (a refund, a payout, a transfer or a withdrawal, `MONEY_OUT`), or any click on a checkout or payment page (one with any of those controls counts as one) |
| `dialog_open` | the page raised a dialog since the read |
| `consent_wall` | the act's element sits in a consent banner, or a consent banner is on top of it at its centre, where the act would land (see [A consent wall](#a-consent-wall)). The answer also carries `wall`, the banner's own name as the page gives it (masked, at most 80 characters, "" when it has none), as data. Nothing is clicked or typed |
| `paused_by_owner`, `paused_failures`, `paused_no_progress`, `stopped` | the run is paused or stopped |
| `page_unresponsive`, `browser_unavailable` | the page didn't answer in 20 s, or Chrome failed |
| `site_refused` | the site refused the run (`refused.js`, as [vectors/page-refused.json](../vectors/page-refused.json) says and planque's hosted browser reads it): on an `open`, or a `read` from the page's start, the page loaded a captcha or a bot check (by its host, or by its path on a shared host), answered 401, 403 or 429, or answered 2xx with nothing on it. The answer is `{code: "site_refused", why}`, `why` being `captcha`, `bot_check`, `denied` or `empty`; the page and what it loaded never leave. The loads and the status are what Chrome's network layer saw the run's tab's document ask for (`webRequest`: every frame's, however many, whatever the page does to its own timeline), each document's its own: begun with its request, its own once it commits (`webNavigation.onCommitted`), and its own again when Chrome restores it from the back/forward cache with no request (by its `documentId`, for the tab's last 20). What a site's service worker fetches has no tab in Chrome's events: it counts for the run's tab whose document is of the origin that asked for it (`initiator`), a document no request of the tab's brought begins its own record, and the page's own timeline (`performance`, every entry) is read beside the record, its status standing in when no headers came; a timeline that can't be read answers `browser_unavailable`, and only the first challenge by host and by path and the document's status are kept, never an address; the listeners have no extraInfoSpec, and pass over any tab that isn't a run's. A status Chrome doesn't give is 0, and is never read as denied or empty. Without Chrome's network events the read answers `browser_unavailable`; a tab whose page loaded before it joined the run isn't the run's page to be refused. planque says it as it says the hosted browser's, and the taf stops there |
| `page_too_large` | an `open` or a `read` whose answer is over 120 KB even with its page cut (its fields and controls alone are over), the relay's limit with room to spare; a step that ran answers `page_dropped` instead |

planque uses the same codes. It adds `chrome_offline` for a step that found no connection within 60 s, and then nothing
was done.

## Runs

- **A run the person started from the side panel works in the tab in front of that panel's window** (0.2.12, below, "A taf
  works where you are"). Every other run (a schedule, an event, one started from the phone or the watch, or one whose tab in
  front can't join) opens as follows.
- **A run opens in the window the owner is using,** as one background tab in a tab group, "tafs · Rae", in orange,
  beside their tabs. Their active tab stays in front and the run never takes focus. **One group per taf per window** (0.2.12,
  `Runner.tafGroup`): when the taf's last "· done" group is still in the window its next run's tab lands in, that group says the
  taf works again (renamed, amber) instead of a new one beside it; the new tab goes in first, then the earlier run's tabs are
  dealt with as below, so the group isn't emptied (and ended by Chrome) on the way. **When the run ends, its tabs stay open** (the
  taf's close step, planque's `stop`, the person's Stop, the idle sweep): the person sees the page where the taf stopped and
  nothing opens and closes under them. **Each taf keeps only its latest finished run's tabs:** when that taf's next run opens, it closes the
  previous "· done" tabs (and a window of its own) first, so a taf's calls never pile up. **Only a tab still where the run left it, and not in front of the window the person is using, closes then;** one they moved on or are using stays, is dropped from the list, leaves the run's "· done" group if it's still in it, never a group of the person's own (Chrome ends a group once it's empty, so a person who watches each run doesn't collect one done group per run), and keeps a window of its own open with it. Unpairing closes them all. Which tabs are kept is held in `chrome.storage.session`
  (`doneTabs`), so a stopped worker still finds them. **A taf is told apart by its grant, not its name** (0.2.16, `doneKey`): two
  tafs both called Rae under two connections never close, join or work in each other's kept tabs or "· done" group, and a tab of
  the person's in the other Rae's group is never joined (`frontTab`); the group's title is still the name. An entry kept by an
  older version under the name alone matches no run: it's greyed and closed at unpairing, nothing else. The group is renamed "tafs · Rae · done" and turns grey **15 s after the run ends** (`DONE_GRACE_MS`), unless the taf's next run starts first: a taf works in a few calls, each its own run, so its group stays amber while it works and waits instead of blinking grey between calls (a worker that stopped in those 15 s greys it when it starts again). **A run someone ended says done at once** (0.2.9): the person's Stop, from the bar or the panel, the idle sweep, and the taf's turn over (below) have no next call to wait for. Its fence goes, and the tabs are no longer the
  run's: a touch in one pauses nothing and a step can't reach it. **Unpairing closes them all** (the tabs the run opened, wherever they are
  by then, and a window of its own); so does a run that never loaded a page (a Stop while the tab is still being opened, or a window that
  couldn't be set up), since a blank tab is nothing to keep. When the window last used is private or a pop-up, or there is no normal window (the run
  never opens in a private window), the run gets a window of its own, opened without focus, and it stays with its tabs.
- **The runner touches only tabs it opened,** and the one tab of the person's a run started from the panel joins (below). It
  never lists the owner's tabs, and it ignores navigation events from any other tab. A tab a run's page opens joins the run only
  on the run's sites; anything else is closed.
- **A page or frame off the run's sites never loads in a run's tab.** As a run's tab opens, before it loads anything, the runner gives
  Chrome `declarativeNetRequest` session rules scoped to that tab, so that **Chrome itself says what `refuseURL` says**
  (0.2.19, `Runner.fence`). By priority, the highest winning:
  1. block every page and frame request;
  2. allow the grant's sites as `refuseURL` takes them (`fenceDomains`: one site each, never a public suffix, a local name or
     an address);
  3. **block the sensitive sites:** `SENSITIVE.sites` by domain (and their subdomains), and any host with a label that names a
     bank, a government or a health account (`SENSITIVE_LABELS_URLS`, patterns built from the very words `sensitive()` tests, split so each fits the memory Chrome gives a pattern);
  4. allow the sensitive sites the phone allowed by name, only within a granted site, and exactly that site and its subdomains;
  5. block Chrome's own pages and the Web Store (which no grant opens, even allowed), plain `http`, and any address with user
     info before its host (`https://x@bank.example/`), which `refuseURL` refuses outright and the label patterns couldn't see
     past;
  6. **say it's an agent:** every request of the run's tab, of any type (the page's own `fetch`es included), carries Chrome's own
     User-Agent with `KIFF-User/1 (+https://agent.kiff.dev)` after it (`KIFF_USER`, `agentUA`), so a taf never hides being one.
     It's the highest, since Chrome drops a header rule below a matching allow; it blocks and allows nothing. The owner's own tabs
     send Chrome's User-Agent unchanged. It goes with the run's other rules. **Only that request header says it:** the page's
     `navigator.userAgent`, `userAgentData` and Chrome's `Sec-CH-UA` client hints stay Chrome's own. A site's service worker
     sends with no tab, so its fetches go without it: marking requests with no tab would mark the owner's own visits to that
     site too. The person's own steps in that tab (a sign-in, a handed-over payment, a card frame) carry it like the run's.

  So a link, a redirect, a form submit or a page's own script to another host, or to a sensitive one under a granted site
  (`bank.example.com` under `example.com`, `accounts.google.com` under `google.com`), is refused by Chrome before the request
  is sent, with the person's cookies never going with it. Before 0.2.19 the fence allowed every listed site and the sensitive
  ones were stopped only by `onBeforeNavigate`, which raced the request: a sensitive site the phone hadn't allowed could be asked
  for once. A unit test runs the rules and `refuseURL` over the same table of addresses and grants and expects the same answer
  for each; a pattern Chrome says it can't hold (`isRegexSupported`) fails the fence, as below. The run's act heading there is
  refused `site_blocked`, and the refused move is recorded so. `page.js`'s check before an act in a joined tab (`offFence`) reads
  the same lists (`fenceOf`) in `refuseURL`'s order and gives its very code (`address_private` for an address or a local name,
  `bad_url` for user info), which a page test checks address by address. The agreement test runs over full addresses too: user
  info, ports, a trailing dot, a sensitive word only in the path, query or fragment (never blocked for that). **The fence covers navigations only** (`main_frame` and
  `sub_frame`): what a page of the run's sites asks for by a GET of its own (a `fetch`, an XHR, an image), or a frame the person's
  page already had open before a run joined it, is that site's own, as when the person types there themselves; the extension
  itself never sends a request elsewhere. While an act that doesn't submit runs, the send fence ([The send fence](#the-send-fence))
  also stops the tab's every request but GET and HEAD (a beacon is a POST) and any new WebSocket, which fails the act with
  `sent_data` (`requests.e2e.test.js` pins each case). A tab the run's page opens gets the same rules. The
  rules go when the run ends, when the person closes the tab (`tabs.onRemoved`, whether or not the run still holds it), and all
  of them at unpairing (`unfenceAll`: the rules the runner knows and any session rule left in Chrome, as only the runner adds
  them), so no rule naming a closed tab piles up towards Chrome's cap on session rules (0.2.15). **A fence Chrome won't install
  fails closed:** a run's first tab, or its window, closes and the step answers `browser_unavailable`; a further tab of the run's
  own closes, blank, before it loads anything, and the step says why; a pop-up the fence can't hold is closed. Their ids come from a counter of the runner's own (a rule id must fit an int32, and a tab id can be
  larger than that over four). **A runner clears every session rule as it's made** (0.2.15, `Runner.ready`): a worker that
  stopped left its fences in Chrome, a joined tab's among them, and before 0.2.15 they stayed until the next run's first fence.
  Every fence waits for that clear, so it never removes a fresh one. A window that can't be set up
  (the fence or the tab group refused) is closed and the step answers `browser_unavailable` with the reason. `webNavigation`'s record of a refused move stays as the log.
- **No new window escapes the fence before it's in place:** in a run's tab, `window.open` opens nothing (it's reported as a
  dialog), and a link or form that would open a new tab is followed in the same tab.
- **The owner's own keystroke, click or scroll in a run's tab pauses the run** (`isTrusted`). The side panel says
  "Paused: you're using this tab", with Resume. With the person's yes, it goes on by itself once they stop (below,
  "When you use its tab").
- **When you use its tab** (the owner's choice, 8 Dec; being built, off). A pause the person's own use of the run's tab
  caused goes on by itself `TURN_QUIET_MS` (10 s) after their last input in that tab, and only that pause: a Pause, a pause for
  three failures or for no progress waits for Resume as always. It's off unless the person said yes in Coach's one card: this
  Chrome's `go_on_after_you` in the choices tafs cloud keeps for it ("Its choices" below), read afresh at each such pause
  (`choices.js`, `Runner` `goOnAfterUse`). It stays off until Chrome's `cookies` permission is in the manifest (condition 4). The
  bar counts down, "Going on in 8 s · Pause stops it", with Pause on every tab; Pause, Stop or any new input stops the count,
  and the next step is fenced as any act is. It waits for Resume instead, the bar saying the taf is paused, when (the six
  conditions):
  1. they typed into a secret or personal field (`page.js` tells which field was typed into, never what);
  2. (after it went on) a step would type into, clear or change a field they filled, or the first step would submit: the run
     pauses again (`paused_by_owner`), and nothing runs in the page;
  3. the tab is no longer at the address it was when they started, has left the run's sites, or is on a sensitive site; it never
     navigates back for them;
  4. they signed in: a filled password field (`TafsPage.pageKind`), or a session cookie set on the run's sites while they used it
     (`chrome.cookies.onChanged`; the cookie's name, site and flags are read, never its value). Chrome's `cookies` permission
     is added in the release that reads the person's yes, never before, so no release asks for a permission it doesn't use;
     until then nothing goes on by itself. A sign-in, payment or checkout page also waits;
  5. a step is handed to the person: their typing there is what was asked, and pauses nothing;
  6. the page can't be read.
- **Three failed acts in a row pause the run,** with what it read so far.
- **The same act on the same page that answers with the same page twice in a row pauses the run** (`paused_no_progress`), with
  what it read: a click that did nothing, done again, would do nothing a third time. A different act, a different page or
  a different answer starts the count again, and so does Resume. The read's own id and the sealed handles don't count as a
  change. A run paused this way waits for the owner like one the owner paused (below): its tabs stay open.
- **A run nobody sends a step to for 150 s ends** as Stop does (its tabs stay, as at any end), recorded as `stop` by `idle`.
  planque keeps a taf's run for the turn's next call only within 2 minutes of the last one, and sends no `close` when a turn
  ends, so this is what ends a turn's run: soon after, the bar, the badge and the group stop saying the taf works. A call that
  timed out or a lost `close` doesn't leave a run fenced and counting as active either. The service worker's minute alarm does
  the sweeping. A run with a step running or a step handed to the person isn't idle.
- **The taf's turn over ends its run sooner** (0.2.9, `Runner.endTurn`, `turnOver`): when the panel reads the taf's chat and
  tafs cloud says it isn't working (and isn't waiting on the person's phone or on their answer to its question), each of that
  taf's runs here with no step for 10 s (`TURN_QUIET_MS`) and with nothing handed to the person, stops saying it works (a run
  the person paused too: with the turn over, nothing will resume it): its bar and the panel's
  card go and its group says done at once, its tabs kept. A step that came under 10 s ago makes the panel read the chat again
  once it's quiet that long. **It isn't a Stop:** planque isn't told the run stopped, and the run is forgotten here, as
  after the worker restarts. planque keeps the run for the taf's next call for 2 minutes, so the person's next message may come
  back to it; a call that opens a page finds no page there and goes on in a new run (planque's `restart`), and a bare read
  is answered `no_page` (its tab was closed). Neither is ever told "the owner stopped this run". **This needs the panel open on that taf's chat:** `readTaf` is what sends `turn_over`, so
  with the panel closed, or on another taf or view, the run still waits for the 150 s sweep. It lives in the extension
  because the run, its tab group and whether a step is under way exist only in this Chrome; planque sends no end of a
  turn, and a `stop` from planque at a turn's end could replace this later.
- **A paused run gets 15 minutes** (`PAUSED_IDLE_MS`), counted from its last step, its pause or its Resume, whichever is
  last: a taf holds its step for the owner's Resume for up to 10 minutes, so a held run is never ended under it (a step sent
  meanwhile is answered `paused_by_owner` and keeps the run, like any step). One no step follows (the taf's turn ended on the pause, or
  it paused on failures or no progress) ends then as Stop does, recorded as `stop` by `idle`, so the bar and the group stop
  saying it works or is paused when nothing will resume it. Resume starts the 150 s count again.
- **The person closing a run's last tab is their Stop:** the run ends then, recorded as `stop` by `person` (a hand-over open is
  answered not now), and planque's next step on it is told `stopped`. Closing one of its tabs while another is left changes nothing.
- **One step at a time in a run.** A step waits for the one before it in the same run, so two acts never overlap and a
  read never lands in the middle of an act. Pause and Stop don't wait. **A step whose turn comes after planque stopped
  waiting for it** (planque waits 20 s of the 30 s a step's signature lives) **is never run**: it's answered `step_expired`.
  So pages a taf sent at once, and that timed out while they waited in line, don't keep opening in the person's Chrome one
  by one after the taf has moved on. A taf's browser calls should go one at a time anyway (one in flight per grant).
- **A step answers while planque still waits for it.** The relay gives the runner the time planque stops waiting (`startBy`). A page
  that is still loading when only `ANSWER_RESERVE_MS` (5 s) of that is left is read as far as it got, so a heavy page (a shop
  behind its cookie banner) is never told to the taf as "Chrome didn't answer", which would end the run and open a new tab
  on the next try. **A Pause or Stop while a step loads its page** ends the wait at once. A step that changes nothing (an open, a
  read, a structured read, a find) is then answered `paused_by_owner` or `stopped`, and nothing of the page the person took over
  is read for the taf; tried again on Resume, it does the same. **A step that acted** (a click or other act, a back, a view act)
  answers its page as it is: its effect happened, and a pause answer would tell planque it didn't, so the taf could click, go
  back or sort again.
- **A tab of the run's own still on its blank page closes when the run ends.** It shows nothing the taf did, so it doesn't stay
  in the "· done" group loading nothing. A tab whose first page is still loading (Chrome's `pendingUrl` is the page the taf
  opened) stays, so a Stop during that load leaves the person the page the taf went to.
- **A page Chrome restores from its back-forward cache commits with no request,** so the network fence never sees it. A
  committed main-frame page off the run's sites that the run's own work brought is sent to a blank page and recorded, as a
  navigation is. One the person brought (their Back, in a tab of the run's own or one of theirs it joined) moves nothing: the tab
  is given to them as it is (0.2.15 for a joined tab, 0.2.16 for the run's own; below). The blank page
  itself (`about:blank`, where a run's tab opens and where a refused move goes) is never refused: refusing it sent the
  tab to `about:blank` again and again, which also cancelled the page the step was opening, so the step timed out. A step
  line whose address can't be read draws with no site, never an error.
- **Only the run's own work moves a tab of the run's own** (0.2.16, `onCommitted`). A commit there is the run's only while an
  open or act of the run's waits for its page (`stepping`, a redirect while it loads included), during its `back` (`backing`,
  which Chrome marks forward_back), on the first page of a tab a page of the run's opened (`landing`), or while a step is handed
  to the person. Any other commit is the person's: their Back or Forward, an address they typed, a reload, their own click (which
  pauses the run first), or a page's own redirect after its load. The page it shows is never trusted for being in the run's trail:
  how it got there decides. The tab is then given to them as a joined tab is: out of the run's group, unfenced, its bar hidden,
  forgotten, never moved or closed. The run's next read, act or hand-over answers `given_back`, nothing of that page read, and
  its next `open` takes a fresh tab of its own (`moreTab`). An address of theirs off the run's sites is never sent to a blank page
  (`onBeforeNavigate` blanks a tab of the run's own only for the run's own work); the fence stops it (`ERR_BLOCKED_BY_CLIENT`),
  which gives the tab to them the same way, with no rule left on it. **The extension never asks for a blocked address again** (0.2.17): nothing tells the person's own navigation from one a page started by itself off the run's sites after a step returned (a delayed redirect, a refresh it adds, with what the taf typed), so neither is sent by the extension. The tab stays on Chrome's block page, theirs and unfenced, and their own next try (typing the address again, a reload) loads. Before 0.2.16, an address the person typed in the run's own tab on its sites, or their Back there, was read by the
  run's next read.
- **A move the person made is never one of the run's steps** (0.2.17, `Runner.record`). The panel's card lists the run's own steps
  and refused moves; the person's own navigation (an address they typed, their Back, a page Chrome kept, in a tab of the run's own
  or one of theirs it joined) is recorded nowhere, blocked or not, and a block outside the run's own step is none of the run's. Only
  a block during the run's own open, act or back is recorded, once, as that step's refused move. **The run's site** (the card's
  site line) **is only ever its own page's:** a step that reached one; a refused move names where a page tried to go, not where the
  run is. Before 0.2.17 the person's own blocked address was recorded (twice in a joined tab) and became the run's site, so the card
  read "Stopped a move to" their destination. These records live only in this Chrome (the panel's state, in
  `chrome.storage.session`); none of them is sent to planque, tafs cloud or KIFF.
- **A refused step says why in words** (0.2.18, `panel.js` `stepRefusedWords`). The card writes the step, then the code's own line
  from `step_refused_<code>` when there is one: "Read the page · not done: the tab moved without the taf, so it's yours now" (`given_back`),
  "the page changed first" (`page_changed`), "there's no page to go back to" (`no_back`), "that site isn't one of this taf's"
  (`site_not_listed`), "it's paused until you resume it" (`paused_by_owner`), "no page is open for it" (`no_page`), "Chrome
  couldn't do it" (`browser_unavailable`), in each of the 43 languages. Any other code reads as before, "not done (<code>)".
- **Every step reads in words, never as its code** (`panel.js` `STEP_WORDS`, `stepLine`). A structured read reads "Read the
  page", as a read does; a find "Looked for something on the page"; a look "Looked at the page"; a view act as the act
  it is ("Clicked", "Chose an option", "Ticked a box"). A step the panel has no words of its own for reads "Worked on the
  page". Before this, such a step showed its op, and the step list once read "read_page" on the owner's screen.
- **A run's new tab shows its blank page before the step's page goes into it** (`Runner.blankReady`, 10 s at most).
  Navigating a tab whose `about:blank` hadn't committed yet raced it: under load the blank page committed after the
  navigation began and aborted it (`net::ERR_ABORTED`), and the open waited 30 s, then answered `bad_url`. The end-to-end
  test `races.e2e.test.js` reproduces that load (one renderer for every page, the person's page busy).
- **A run's tabs get two scripts:**
  - In the page's own world, once a document has committed (`webNavigation.onCommitted`): `dialogs.js`. From then on alert,
    confirm and prompt stop blocking and are reported, a confirm answers no, and a "leave this page?" handler is dropped.
  - In the isolated world: `mask.js` and `page.js`.
- **Open gap: a dialog a page raises as it loads.** The guard goes in once the page has committed, so a page's own inline
  script comes first: an `alert` or `confirm` it raises as it loads reaches Chromium as a real dialog, and the run waits until
  it's answered (`gaps2.e2e.test.js` pins this). A sandbox with no `allow-modals`, added as a response header for a run's own
  tabs, closed it in a spike (the `chrome-sandbox-spike` branch) but doesn't ship: the person's own page opened in a run's tab
  could still load sandboxed, and a page the run loaded stayed sandboxed after the run let its tab go.
- **Every https site is granted at install, so nothing in a run asks Chrome for one.** The owner chose it (23 Nov: "closer to Claude in
  Chrome"), and Chrome asks once, when the extension is installed or updated to a manifest that widens it (an update that does is
  disabled until accepted, so `host_permissions` is only changed on purpose). **Chrome's permission is therefore no second gate.** What stops a taf
  reaching a site its connection doesn't list is, in this order: the phone's signed list (`sites_signed`, checked on a run's first step
  and held for the run), the network fence of each run tab (rules set before the tab loads anything, blocking every other host), `refuseURL` on every
  open, read, commit and navigation, the sensitive-site rule (a bank, wallet, payment, investment, adult or pirated site, or a password manager, never opens without the
  phone's own allowance for that grant), and `window.open` off in a run's tabs. A run on a site its connection lists just runs.
- **The toolbar says a taf is at work** (`coachchat.js` `actionBadge`, `actionTitle`): a mark (●) on the badge while a run is on, "!" while one waits on the person, nothing otherwise, the same in every language; its tooltip names who works, in the extension's words ("Rae is working"), and is the extension's name when none does. The side panel shows the taf, the site, the last steps, and Pause,
  Resume and Stop.

### A taf works where you are

From 0.2.12 a taf works in the person's own tab, as Claude's Chrome extension does, when the person started the work from the
side panel (`src/panels.js`, `Runner.frontTab`).

**A taf works on the page you're on, and never navigates it away** (0.2.14). In 0.2.13 a taf asked to "read this page and sum
it up" didn't know which page that was: its first step opened the site's home, and the person's own article was navigated
away. Now:

- **The page goes with the message** (`taf_send`, as Coach's `coach_send`: "The taf in the side panel" below), so the taf knows
  which page "this page" is.
- **The person's tab joins only to be read where it is** (`Runner.frontTab`): only when the run's first `open` asks for exactly
  the address it shows (`sameAddress`, both parsed as URLs). A first open of any other address joins nothing: the run opens a
  tab of its own, as any run does, and the person's tab is left as it is, out of the run.
- **An open elsewhere never navigates a joined tab** (`Runner.open`, `joinedShowing`): once joined, an `open` of any other
  address goes to a tab of the run's own (`moreTab`: in the same window and group, fenced before it loads; Chrome follows it as
  before), which the run works in from then on. An `open` of the address a joined tab shows reads it where it is, even from a tab
  of the run's own; a `read` while the run is on the joined tab reads it in place. Nothing sends the person's tab to another
  address: no `tabs.update` with a `url` ever names it, nor does the fence send it to a blank page (a click the taf makes in the
  page is an act, checked as any act is, and may move the tab within the run's sites).

**A step of another agent run never works in a joined tab** (0.2.13, `Runner.giveBackJoined`): planque keeps a taf's run for its
next call whatever agent run makes it, so a schedule, the phone or a later message may reach the run that holds the person's tab. A
step whose `agent_run` isn't the panel run's gives that tab back first, as Stop does (out of the group, unfenced, forgotten, the bar
gone, still open), and goes on in a tab of the run's own; the run can't join one again.

- **Which runs.** Only a run the person started from that window's side panel. A send from the panel (Coach's chat,
  `coach_send`, or a taf's, `taf_send`) leaves a mark in the service worker: the panel's window, the tab in front of it then, and
  the run tafs cloud's answer names (`run`). A run's first step joins that tab only if planque's signed step names the same run
  (`agent_run`, read only from the step `checkStep` verified), within 2 minutes (`MARK_MS`), while that panel is open; the mark is
  taken by that one run. A first step that comes before the send's answer waits for it, 5 s at most. A step with no `agent_run`
  (a schedule, an event, the phone, the watch, and every step until planque sends the field) never joins: its run opens its own
  tab, as above. The panel says it's open by holding a port named `panel` to the worker, with its window's id; a closed panel's
  marks go with it.
- **When.** At the run's first `open`, of exactly the address the tab shows (above). The tab joins the run's group (the taf's
  group in that window if there is one, else a new one), is fenced before anything else, and is read in place, never loaded
  again. A read before any open is `no_page`, as before. The run may open more tabs, always in the same group.
- **Which tab, checked by the worker and then the runner at the moment it joins** (`joinFront`, `joinRefusal`): the page consent
  (`pageConsentReady`, the check Coach's send makes) first, before the tab is looked at; then the tab must still be the active tab
  of the panel's window (never another window's, so a tab dragged elsewhere since the send doesn't join), not pinned, not in a
  group of the person's own, held by no other run, and its page and the address the open asks for must pass both gates: the run's
  (`refuseURL`: the phone's signed sites, https only) and Coach's (`asideRefusal`: never a private tab, Chrome's pages or the Web
  Store, a sensitive site (`SENSITIVE`), even one the phone allowed for the run, nor a site the person switched off). Any
  of these failing, the run opens its own tab, as above.
- **Checked again on every step** (`Runner.joinedNow`): the person may have moved the tab or switched its site off since. A read,
  an act or a hand-over in a joined tab whose page no longer passes is refused with the gate's code (`site_not_listed`,
  `site_blocked`, `bad_url`) and nothing runs in it. An `open` goes on in a tab of the run's own, in the same window and group,
  whenever the person's tab doesn't already show its address or may not show it (an allowed sensitive site, a site switched
  off), and the person's tab is left where it is.
- **Fenced as a run's own tab.** The same `declarativeNetRequest` rules, the same `webNavigation` checks (a pop-up off the run's
  sites is closed), the same dialog guard, the same read (`mask.js`, `page.js`: no
  field values, passwords or card numbers, one-time codes masked). The person's typing, clicking or scrolling in it pauses the
  run, as in any run's tab. In it the taf can click and type on its own sites, and its click may take the tab to another page
  on them. Never further (0.2.15):
  - **An act that would leave the run's sites is refused before it fires** (`page.js` `headsTo`): a click on a link or inside
    one, a click on a form's submit button (its `formaction`, else the form's `action`) and Enter in a form's field, whose
    address (resolved, http or https) isn't https on one of the run's sites, are refused `site_not_listed` in the page and
    recorded as a refused move, before anything is clicked or submitted. The tab stays the run's, on its page. Only in a joined
    tab: a tab of the run's own is left to the fence, which sends it to its blank page. A `javascript:` link is a control and
    isn't checked here.
  - **Only the run's own act moves it.** While one of the run's acts waits for its page (`stepping`, the act and its load wait), a
    commit there on the run's sites is the act's: the page joins the tab's trail, and the run reads it. **Any other commit is the
    person's** (their Back or Forward, an address they typed, a reload, a bookmark, their own click, the page's own redirect;
    in an act's wait too, when Chrome says the transition is theirs: `forward_back`, `typed`, `reload`, `auto_bookmark`,
    `generated`, `keyword`): the tab is **given back to them at once, as it is** (`Runner.giveBack`: out of the group, unfenced,
    forgotten, its bar gone, still open where they took it), never moved, and its page is never read. The run's next read, act
    or hand-over answers `given_back`, and nothing is read or done, until the run opens a page of its own (a tab of its own,
    as any open after a give-back). The run keeps which tab that was (`taken`) only until then, or until the tab closes or a
    run joins it again. A step that reaches a tab the run let go of in any other way answers `no_page`, as before. So a page the person had before the run, on its sites, reached by their own Back, is never
    the run's.
  - **A navigation that fails in it gives it back** (`webNavigation.onErrorOccurred`, above all `net::ERR_BLOCKED_BY_CLIENT`,
    Chrome's fence, which shows its error page at the blocked address and commits nothing). In the run's act, the act is
    refused `site_not_listed` and the tab is given back, unmoved (planque's next step there is `no_page`). Otherwise it's the
    person's own navigation (their Back to a page off the run's sites, say) or one the page started by itself, given back as
    above (`given_back`): its fence goes, and the tab stays on Chrome's block page. **The extension never asks for a blocked address again** (0.2.17): nothing tells the person's own navigation from one a page started by itself off the run's sites after a step returned (a delayed redirect, a refresh it adds, with what the taf typed), so neither is sent by the extension. The tab stays on Chrome's block page, theirs and unfenced, and their own next try (typing the address again, a reload) loads. From 0.2.15 to 0.2.16 the
    extension loaded the blocked address again itself (`tabs.reload`, or `tabs.update` with its `url`); that is gone. Nothing of
    the extension's answers their next try.
- **Only pages the run reached are read** (0.2.15, `Runner.joinedNow`): a read, an act or a hand-over in a joined tab whose page
  isn't one of its trail (the address it joined at, then the pages the run's own acts took it to) is refused `page_changed`,
  even on the run's sites.
- **Chrome follows the run.** When the run opens a page, its tab comes to the front of the panel's window, only while the panel is
  open there; no window is raised or focused, and a run nobody started from the panel is never brought forward.
- **Stop gives the tab back.** The person's Stop (the bar, the panel, or closing the run's last tab) does five things: the tab
  leaves the group (`tabs.ungroup`); its fence rules go; the run forgets it (`tabRun`), so planque's next step is answered
  `stopped` and never reaches it; its bar goes; and it stays open. **The extension never closes a joined tab:** not at unpairing
  (it leaves the group), not when the run ends on its own (the idle sweep, the turn over, the close step, planque's `stop`: it
  stays in the "· done" group, unfenced and the run's no more), and not when the taf's next run deals with the last run's tabs (it
  leaves the group, unless it's the tab in front joining again).
- **A group Chrome ended is made again** (0.2.15, `Runner.groupTab`): giving the person's tab back can empty the run's group,
  and Chrome then ends it. The run's next tab goes into a new group in its window, with the run's working title and colour, and
  the step goes on; a group that's gone is never `browser_unavailable`.
- **The panel drops a stopped run's tabs at once** (0.2.15): Stop publishes the run's state after its tabs are let go, so the
  panel no longer lists them until the next change.
- **A group worked in again is no consent for its old tabs:** only the tab in front, checked as above, joins the new run; the
  tabs left from earlier runs are the run's no more, and a step can't reach them.
- **A newer run of a taf ends an older run of it the person paused** (0.2.14, `Runner.handleStep`). A run of a taf started by
  anything (a schedule, an app event, the phone, the panel) ends, on its first step and before that step runs, any older run of
  the same taf in this Chrome (the same name and the same grant, never another taf's) that the person had paused: it ends as their
  Stop would, recorded `by: "newer_run"`, and planque is told it stopped. A tab of the person's it joined goes back to them first
  (out of the group, unfenced, forgotten, its bar gone, still open); its own tabs stay as a finished run's do. The newer run takes
  nothing of it: not that tab, not its panel mark, not its tabs. An older run that's working, not paused, is left alone: it may
  be a call of its own. So the panel never shows one taf paused and working at once, each with its own Resume or Pause.

## While a taf works on a page

- **Its group says so.** The run's tab group is titled "tafs · Rae is working" (`working`, in every language) and is orange for
  as long as the run lives; its end turns it grey, "tafs · Rae is done" (`group_done`, `Runner.doneTitle`; `Runner.workingTitle` while it works).
- **The page shows it works** (0.2.23, `src/signs.js`, `Runner.syncSigns`). While a run works in a tab, that tab glows amber
  round its edges; not while the run is paused, and never on any other tab. Each read shows the pointer saying it reads
  (`pointer_read`, "Reading"). **Before an act on a ref** (a click, a fill, a select, a tick, a key, a scroll to it), the
  element is brought into view, outlined in amber, and the pointer moves to its middle with what the taf does there
  (`pointer_<kind>`: "Clicking", "Typing", "Choosing", "Ticking", "Pressing a key", "Scrolling"), for half a second
  (`OUTLINE_MS`), after the act's picture, so neither is in it. The act takes the outline away; the pointer stays where it acted
  until the next read or act. Back and a scroll of the page name no ref and show none of it.
  - **Drawn, never done.** The pointer is a picture: no real mouse moves, nothing is focused. Glow, outline and pointer let every
    pointer through (`pointer-events: none`), the page's and the person's.
  - **The act lands where the pointer is, or nowhere.** The pointer goes to the element the act will resolve (`TafsPage.aim`,
    the same ref and print as the act's own check). If that element has moved by the time of the act, or isn't the one pointed
    at, the act is refused `page_changed` and the taf reads again. **No aim, no act:** if the pointer can't be drawn (the signs
    didn't load, the page doesn't answer, or the aim is refused), the act is refused in the aim's own code, or
    `page_unresponsive`, and the page is never touched (`Runner`, failing closed). The page holds the same rule itself: `TafsPage.act`
    on a ref acts only after its own `aim` at that ref and read, which the act then uses up, so it never rests on the runner's order.
  - **Reduced motion:** with `prefers-reduced-motion`, nothing moves: the glow doesn't breathe, and the pointer is simply at its target.
  - **Gone at every end.** A pause (the person's, or the run's own), Stop, a run that's done, and a tab the person takes back take
    every sign away at once, with the outline. A worker that starts again holds no run, so it takes the signs and the bar off
    the tabs an earlier worker drew them in, and only those: their ids are kept in `storage.session` (`drawnTabs`,
    `Runner.noteDrawn`, `Runner.sweepDrawn`), so a tab no run ever touched gets nothing run in it. A page whose extension was
    reloaded or removed takes them off by itself.
  - No `debugger` permission, and none of Chrome's "started debugging this browser" bar: the signs are drawn by the
    extension's own content script.
- **A floating bar, on the page in front of every window** (`src/bar.js`, `Runner.syncBars`). While a run lives, the tab in
  front of each normal window shows a small bar of the extension's own. **On the run's own tab it sits at the top** and says
  who works there ("Rae is working here", `working_here`, 0.2.23; "Rae is paused", `bar_paused`), with **Pause** or
  **Resume** and **Stop**. **On any other tab it sits at the foot**: "Rae is working" (`working`), **Go to its tab**
  (`bar_go`), Pause and Stop, for the first live run. It's one control, not two: the "working here" pill and the bar are the
  same element. It follows the
  tab in front (a tab or window change, a page that loads again) and goes from every tab when the last run ends. Only https
  tabs, which the extension may reach; Chrome's own pages are left alone. **A tab a finished run left** (in its "· done" group)
  shows no bar, so another run's Pause and Stop never read as that old run's. Nothing is read from those tabs: the bar is drawn
  in them, and that's all. No new permission: `scripting` on `https://*/*` was already granted.
- **Its buttons are the panel's.** Go to its tab brings the run's tab to the front in its window (`Runner.goTo`). Pause holds
  the run (the next step is answered `paused_by_owner`), and Resume lets it go on. **Stop ends the run's browser work at
  once**, as the panel's Stop does (recorded `stop` by `person`): a step handed to the person is answered Not now, the run's
  tabs stay, and planque's next step for it is answered `stopped`, which tells the taf the person stopped it.
- **Pause, Resume and Stop reach the taf** (`chrome/src/runstate.js`): each change of a run's state, whoever made it (the bar,
  the panel, the person's touch, the run's own failures or no progress, the idle sweep), is sent on the relay as
  `{type: "run_state", run, state: "paused"|"working"|"waiting"|"stopped", at, sig}` (`waiting`: its taf asked the person a
  question, below in "A taf's question"), signed by this Chrome's key over `{run, state, at}`
  under `tafs-chrome/run_state/v1`. planque keeps the newest (planque#406), so a taf whose step was answered
  `paused_by_owner` waits for `working` and sends the step again, instead of ending its turn (kiff/agents). Each run's newest
  state is kept until planque answers `run_state_kept`, or `run_state_refused` with a code; `not_kept` waits for the next
  welcome, as a hand-over's answer does. Answers are matched to what was sent in order, so an answer to a Pause never drops
  the Resume sent after it. **`stopped` is final:** a run stopped or swept never says `working` again.
- **The page can't use it.** The bar and the signs live in closed shadow roots, each on a plain `div` with no name, class or
  attribute of ours (0.2.23; the bar's was `tafs-working-bar`): the page can't read their words or change what they say, or
  press the bar's buttons. Like anything on a page, it can hide them (a bare `div` as the last child of `<html>` can be hidden by
  a page's own `!important` rule), which is why the side panel, the tab group and the toolbar, not these, show a taf is at work. Only a real press (`isTrusted`) counts; what it sends names its run, the service worker takes it only from the
  extension's own content script in a tab, and the runner acts only on a run it holds and that still lives
  (`Runner.barPress`). A press on it is not the person's input that pauses a run. A read never includes it, and an act's "is
  it on top" check looks through it (by the element itself, never by a name a page could copy), so it never blocks the taf's click on what's
  under it. A page that removes the bar's element gets it back while the run works. It can still hide it, as it can any page
  content: the panel, the toolbar's badge and the tab's group still show the run.
- **Where Stop is trusted.** A page can draw a look-alike of the bar or the glow, and nothing can stop it drawing one. So none
  of them is what proves a taf works, and their words never say more than who works there (never that the page is safe). The
  side panel (the toolbar's tafs button opens it), the toolbar's badge and the tab's group are what a page can't draw: the
  panel's Stop is the one to trust.

## The structured read (0.2.27)

A read gives the page **as a structure, not a text dump**: what a person finds with a screen reader, each element with its
role and its name, so a product tile is one item with its price, seller and delivery, and a long page is never cut in the
middle of one. The same spec holds for planque's hosted browser; one shared vector (`vectors/browser-read.json`) is read
by both. The plain-text read stays, as an option for an article, never the default.

### `read_page {ref?, from?, from_print?, max_elements?}`

Answers `{read_id, url, title, tree, more?, next_ref?, next_print?}`. `ref` reads one subtree; `from` and `from_print`
take a read's `next_ref` and `next_print` and go on from there; a step carries `ref` or the pair, never both.

- **A node is exactly `{ref, role, name, url?, children?, act?}`**, and nothing else: planque decodes a read strictly and
  drops one with any other key, so a value can never arrive under a new name. A `text` node has a ref too (its element's
  path and the run's place, `e1.2t0`); it's never a view act's target.
  - `role`: the element's ARIA role (explicit, else implicit). **Plain text gets `text`**: a text run that is no element's
    name of its own (a tile's "288,– €", "Sold by …") is a `text` node, **kept inside its tile**, in document order.
  - `name`: the accessible name (`aria-labelledby`, `aria-label`, the content, `alt`, `title`), trimmed to 300 characters.
    **It never includes an embedded field's value:** the name computation skips the embedded-control step (AccName's
    "embedded control": a textbox's value, a combobox's or listbox's selected option, a range's value text) for every field
    role, so `<label><input type=checkbox> Gift wrap for <input value="Anna Schmidt"></label>` names the checkbox
    "Gift wrap for".
  - `url`: a link's address.
  - `act`: set only on a node a view act may target, every line of the allow-list below holding: `"link"`, `"select"`
    (a sort or filter `<select>`, or an ARIA `listbox`/`menu` whose options are chosen), `"check"`, or `"page"`. planque
    checks a view act against it (below).
- **Refs are stable for the same page:** a ref is made from the node's place in document order (its path), never from a
  per-tab counter, so `read_page {from: next_ref}` after a reload (the hosted browser keeps no tab between calls) goes on
  from the same node. A page that changed since answers `page_changed`, never another node under the same ref: a ref
  that no longer exists does, and so does `from` whose node isn't the one the read named. **`next_print`** is that
  node's print, FNV-1a (32 bits, as 8 lower-case hex digits) over the UTF-8 of, for it and each node under it in
  document order, its role, a line feed, its name as given and a line feed (a list item has no name of its own, so its
  content is what tells it apart); `from_print` must equal the print of the node now at `from`. So a list that gained or lost an item above the
  cut (a sponsored tile, a re-sort) answers `page_changed` instead of skipping items or giving some twice.
- **Limited by elements, and by bytes:** the default read starts at the main content (`<main>` or `role="main"`, else the
  body) and gives at most **200** elements (a caller may ask up to 400); `read_page {ref}` reads one subtree, up to 1,000.
  An answer also stops at **64 KB**. Either way, `more: true` and `next_ref` say where the next read starts: the first node
  not given, which may be inside a list. A long list is given in part, cut between whole items; an item (a list item, a
  tile, a row) comes whole with its children and is never cut, and a read with `from` gives the containers around it
  again, holding only what's after it. **An item bigger than a whole read is given whole** when it's the first thing
  the read would give, past either limit, so a read is never empty and the next one always moves on. Hidden elements are left out, and open shadow roots are in
  (slotted content through its slot).
- **Fields give their role and label, never their value.** `textbox`, `searchbox`, `combobox`, `spinbutton`, `slider` and
  anything `contenteditable` give `{ref, role, name}` with the label as `name`, and **a field has no children**: no text
  of a `<textarea>` or an editable, whatever its runs. **A `<select>` or listbox gives its options
  as `{ref, role: "option", name}` children, never which one is selected** (no `selected`, `aria-selected` or
  `aria-checked` state on a field's options): a view act names the option to choose. **Where the choices can be the
  person's own** (saved addresses, cards): in a form of a refused kind (sign-in, sign-up, address, cart or checkout, by
  the same test as view acts), or anywhere, form or not, on a page that pays or whose path is a cart or checkout one
  (`cart_paths`), a `<select>`, an ARIA `listbox`, `menu` or `radiogroup` gives `{ref, role, name}` and no options, and
  a radio button isn't given at all (its label is the choice). No view act may choose one there anyway. Password, card and one-time-code
  fields (`kindOf`, as today) aren't given at all. After a hand-over, editables in every open root are left out.
- **Masking:** every `name` goes through `mask.js`'s `maskText` and every `url` through `maskURL`, the same two functions
  as today's read; the hosted browser masks with the same rules (the vector proves one masked name and one masked URL).

### `find {query}`

Answers `{read_id, matches: [{ref, role, name}]}`: at most 20 nodes, best first, whose role matches a role word in the
query (`link`, `button`, `select`/`sort`/`filter`, `option`, `tile`/`listitem`/`article`, `heading`) and whose name shares
the query's other words. It matches **the page's own words**, never a translation, so a taf searches a German page in
German ("55 Zoll"), and never a field's value. The vector has queries with their expected refs and order, one that matches
nothing included.

### View acts

They change what a page shows and send nothing the person wrote: open a link, choose a sort, tick a filter, page a list.
**A grant carries them as an operation of its own, `view`**, beside open, read and act, signed by the phone when the owner
fingerprints the Card's view-acts line ("sort, filter and page lists on <sites>; never sign in, buy or send what you
typed"). Without `view`, a taf has `read_page`, `find` and plain opens only.

**A view act runs only when every line holds**, else it's refused with nothing done and the reason given:
- **Allowed targets, and only these:**
  1. `act: "link"`: an `<a>` with a real `https:` `href` on one of the grant's sites, done as a plain navigation to that
     address (never `javascript:`, `#`, `data:` or no `href`, never a click whose script could do something else), and
     **not marked as a write**: no `download` or `ping` (a POST on the click, to any address), no write verb in
     `data-method`, `data-turbo-method` or htmx's `hx-post`/`hx-put`/`hx-patch`/`hx-delete`, no query key holding
     `nonce`, `csrf` or `token`, nor `sig`, `_method`, `add-to-cart` or `action`, and not `rel=nofollow` with `data-*`;
  2. `act: "select"` or `"check"`: a `<select>`, a checkbox or radio, or an ARIA `listbox`/`menu` (a `button` with
     `aria-haspopup`, its items `option`, `menuitemradio`, `menuitem` or `menuitemcheckbox`), **whose form has no typed field**
     (text, email, tel, password, textarea, `contenteditable`) and isn't a sign-in, sign-up, address, cart or checkout form.
     A checkbox or radio only in a form that GETs (a filter), or controlling (`aria-controls`) a part of the page with no
     form, submit or dialog in it; one in a form that posts (the terms), or alone, isn't one. A switch never is. A button
     with `aria-haspopup` only with no price and no write's markup, and controlling no form, submit or dialog;
  3. `act: "page"`: a pagination control that is a link (as in 1), or a button **outside any form** whose markup says it
     only shows what's already on the page: a tab of a `tablist` with its `tabpanel`, or a disclosure
     (`aria-expanded="false"`) whose controlled part is on the page, hidden, and holds no form, submit or dialog. A plain
     "show more" button with none of this isn't one. `aria-pressed` (Like, Follow) is no evidence.
- **Markup, not words, allows (planque's hosted reader holds the same rules and the same vector).** A word list can only
  refuse. A price in a button's name or the item around it refuses it in any language: a currency sign or ISO 4217 code
  next to a number; a symbol CLDR writes with letters in any language (`currency_symbols` in the shared vector: "1 299
  лв." on an English page, "1,200 ر.س", with or without its abbreviation dot); or a currency as ICU writes it in the
  element's, the page's or the browser's language, its long name included (the `currency` parts of `formatToParts`:
  "1299,00 zł", "499 kr", "1,200円"). `currency_symbols` is generated from Node's ICU by `scripts/currency_symbols.mjs`,
  never typed, and a test holds the reader's copy to it. A lone cased letter ("R", "Q") isn't in it, since the page's
  language brings those, and neither is a symbol that is a whole word in the app's shipped words (`app/strings`, every
  language): "Le" (the leone; French's "Le 5 décembre"), "den" (the denar; German's "Montag, den 5. Mai"), "lei", "din",
  "ден"; nor a unit's symbol in CLDR, in any case ("Ft", "KM", "Kg"). Each still counts on a page in its own currency's
  language. Run the script again when CLDR or the shipped words change; a test pins the symbols that must stay. CLDR doesn't write the won as 원 (its symbol is ₩, and 원 is only inside "대한민국 원") or the lira
  as TL (₺), so those two are left to the markup rule and the send fence; the vector says so. A next-page link whose
  query key holds `token`, or a wiki's `?action=history`, is refused like any token or `action`: a key's name never
  allows, and the vector records that cost.
- **A form's kind** is read from the form's or its landmark's accessible name and from its fields: a password field or an
  `autocomplete` of `username`, `email`, `street-address`, `postal-code` or `cc-*` anywhere in it makes it a sign-in,
  address or checkout form, whatever its words.
- **Always refused, whatever the label:** a submit (`type=submit`, a button without a type inside a form,
  `requestSubmit`); anything in a form with a typed field or of a refused kind; anything whose name, **or nearby text**
  (its own list item, tile or `article`), contains a refused word, in the page's language as well as English (the lists
  are in the vector: en, de, fr, es, ja); a consent banner's buttons and links (a person's choice, never a taf's: `consent`,
  the reason the shared read vector gives), and any target a consent banner covers (`consent_wall`, below); any target on a
  page that pays; anything off the grant's sites, the final address after redirects included; a target from any read but
  the latest. An open, an act or a hand-over forgets the latest structured read (0.2.28), since it can move or change the
  page: a view act after one needs a new `read_page` first, and answers `page_changed` until then.
- **Two guards, as for acts today.** planque never sees the page, so it checks the step against the latest read before
  it goes out: the ref is in that read, carries `act` of the step's kind, a link's `url` is on the grant's sites, and its
  name hits no refused word (planque runs the same lists). The reader's own check, on the page itself, is the second.
- **A scripted view act sends nothing.** Choosing a sort or a filter, ticking a box, a "show more" button and an ARIA menu
  run the page's own handlers, so words alone can't guard them. While one runs, the tab is fenced: the extension adds
  declarativeNetRequest session rules (it has no `debugger` permission) that block, on that tab, every request whose
  method isn't GET or HEAD, of every type named (a form the page's script submits is the tab's own `main_frame`; the types
  are listed, never an empty exclusion, which Chrome reads as its default without `main_frame`), and any new WebSocket; a GET still goes out, so a form a script submits with `method="get"` leaves with its fields in the query, to the run's own sites only, as any link would; **and, for the site's own service worker (whose requests carry no tab,
  `tabId: -1`), every request it starts from the grant's sites whose method isn't GET or HEAD**, so a handler can't hand
  the send to its worker. The run's fence already stops every page and frame off the grant's sites. The hosted browser
  intercepts the same in its own session.
  - **How the extension knows:** `webRequest`, observing only (no warning at install; `declarativeNetRequestFeedback`
    warns "Read your browsing history", and Chrome's documentation says it's meant for unpacked extensions). A listener on `onErrorOccurred` is added when the act starts and removed when its read
    is taken, filtered to the run's tab (and `-1`), with no `extraInfoSpec`: it reads a blocked request's method, host
    and error, and keeps only whether one was refused. Nothing of it is stored, logged or sent. Without that signal, a
    view act is refused before it runs (`browser_unavailable`); it never answers as if it had succeeded.
  - **What counts:** a blocked request with a body **to the grant's sites, or to a payment host** (the vector's
    `payment_hosts`) answers `sent_data`, and a page off the sites `off_site`, with nothing done on the shop. A tracker's
    blocked beacon elsewhere is blocked all the same, and doesn't fail the act. **A new WebSocket is a send wherever it
    goes** (0.2.28): what it would carry isn't seen, so it's blocked and the act answers `sent_data`, in both browsers.
  - **After a `select` or `page` act,** an address whose path holds a cart or checkout word (the vector's `cart_paths`)
    answers `refused_word`.
  - **What the fence can't stop**, so nothing relies on it: a `GET` with a side effect (a `GET` beacon; a link into a
    cart or checkout path is refused before it goes, `refused_word`), data on a WebSocket the page opened before the act,
    a send the page's handler schedules for later (a timer that posts after the act's read is taken and the fence
    lifted), and **in the extension, data a worker the page started sends on its own socket (a shared worker's, which
    Chrome doesn't tie to the tab)**, whether the page started it before the act or during it: Chrome doesn't show an
    extension the sockets a shared worker opens, so neither its rules nor its listener reach them (its other requests
    are blocked like the tab's, and answer `sent_data`) (measured on Chrome
    150; the e2e holds the limit, so a Chrome that closes it shows up). The hosted browser has no such limit: it takes `SharedWorker` away before any page script runs. The word lists and the form's kind stay the guard
    there.
  - **Every view act but a link is held to the address it starts on, but for its query.** While it runs, the tab's pages
    are stopped unless a GET loads the same https host and the same path, with any query (a fragment is never requested).
    A page on another host, a subdomain included, answers `off_site`; the same host at another path `not_a_view` (an action
    behind a GET, `/logout` or `/orders/123/cancel`, changes the path; a sort or a filter changes the query). Two session
    rules do it: a block on every page of the tab, and above it an allow for that GET alone, which no block of the run's
    fence can differ from (those are by host, scheme and user info); the tab's agent header is above both. A frame of the
    page's own host is held the same way: a third rule stops it at any other path, and the act answers `not_a_view` (a
    frame or a form aimed at one is a GET at another path as much as the page's own). A frame on another host of the
    grant's sites loads as before, as in the hosted browser; the run's fence still holds every frame off them. The page's
    own history moves the address with no request (`pushState`, `replaceState`): an act that ends at another host or
    path answers `not_a_view` too. The vector's `fence` cases run in the real extension (`e2e/vector.e2e.test.js`). A link
    goes where it says, on the grant's sites, as before.
  - **What makes a menu item a view is what it does, never its words.** A `menuitem` or `menuitemcheckbox` inside any
    `menu` or `menubar` is a `select` act, in any language, whatever its menu or the button that opens it is called; one
    outside a menu is refused (`not_a_view`). The refused words still refuse (a "Log out" item stays `refused_word`), as
    an extra layer only. The vector's `view_acts` run two unrelated menus in German and Japanese with no sort or filter
    word, and an item that posts (`sent_data`), loads another path (`not_a_view`) or a subdomain (`off_site`).
  - **What remains:** a script on the page can still send a background GET to the same host while the act runs
    (`fetch('/api/archive?id=…')`): the send fence lets every GET through, as for every view act.
  - The fence is lifted when the act's read is taken.
- **A view act answers with the read after it**, in the same call, with the resulting `url` and `in_address: false` when
  the address didn't change (a sort done by script): a later open of that address won't show it, so the taf reads from
  this answer. The hosted browser answers the same way.
- **After any view act**, the next read still gives fields' roles and labels only.
- **The page budget per site** isn't enforced yet, in the extension or in planque. Once it lands, opens, reads and view
  acts count toward it; a view act that loads a new address is a page, and a read with `from` is a read of the same page,
  not a new one.

## The send fence

Every act that doesn't submit runs under the send fence a view act runs under ([View acts](#view-acts): the tab's requests
but GET and HEAD, its site's service worker's, and any new WebSocket are blocked while it runs, and a send it stopped to the
run's sites or a payment host answers `sent_data`). So filling a search box, picking an option, ticking a box, scrolling,
going back, or pressing an arrow key or Escape can't send, while the act and its load run, anything a page's own script
would send on `input` or `change`. A step the fence fails is never run again as one that submits. The fence is lifted when
the act's page has loaded: about 1.6 seconds after an act that stays on its page (a view act's after its page is read back).

- **What submits is the page's to say, never the step's** (vectors/browser-acts.json, which planque's hosted browser reads
  too):
  - a click on a control the read marks `submits: true`: a form's submit button (a `<button>` with no `type` or
    `type=submit`, an `<input type=submit>` or `type=image`, inside the form or naming it with `form=`), or a control
    whose own words are a refused word or one that sends or books (the vector's `submit_words`: delete, buy, sign in,
    send, book…), whatever its type;
  - any `press` of Enter, and a line break typed key by key;
  - a fill into a personal field, which the read marks `personal: true`: an email, a phone, a name, a street address or a
    birthday, by its input type or its `autocomplete` token (the vector's `personal`). A page's suggest-as-you-type request
    would carry it. A search or filter box isn't one.

  An act that submits runs without the fence: it's the owner's to open, and asks them each time.
- **A step's own words.** A signed step names the `label` the read gave its ref, says `submits: true` when it submits, and
  names the host (`to`) when it follows a link. The extension checks each against the page before anything runs, as
  planque does, and refuses a step whose words aren't the page's with `label_mismatch`: a click on a submitting control,
  Enter or a personal field's fill without `submits`; `submits` on an act that sends nothing (Escape or an arrow key on a
  submitting control included, which activates nothing and runs fenced); another element's words; a link to another
  host. Spaces are folded, and case is kept. A step that names none of the three is checked by planque alone.
- **What a form sends (`form`, row 5).** A read marks each control that sends a form, and each one-line field in a form
  (where Enter sends it), with `form: {method, action}`: what that submit sends, as the browser decides it. That's the
  submitter's own `formmethod` and `formaction` when it has them, else the form's; for a field, its form's default button
  is the submitter, and Enter submits with it (a disabled one submits nothing, as the browser's own Enter).
  - `method` is `get`, `post` or `dialog`. One that can't be read is `post`, the strictest.
  - `action` is the https address with no query or fragment (a GET's fields replace its query), masked as a read masks any
    address.
  - Both are read with the form's and the button's own getters, so a field the page names `method` or `action` can't
    stand in for them.
  - **No mark** on a form that holds a password, card, code, personal or file field (KIFF can't see the fields), or whose
    action isn't https. No step can name one.
  - **No mark** either on a GET form that shows no field to type in or choose from (page.js `shownField`). The fields that
    count are a one-line text or search field (the input's own `type`, so one the browser doesn't know is text), a
    textarea or a select. Each has to be:
    - enabled (a disabled fieldset included), not read-only, and not under an `inert` box;
    - rendered: no hidden, collapsed or fully transparent box on it or above it, and no `clip-path` or `clip` on it or
      above it;
    - at least 8 pixels each way after every box around it that clips its overflow or its paint (`contain: paint`,
      also in `content` and `strict`) has cut it, so a zero-size or
      one-pixel wrapper (a honeypot) and a collapsed box both count as hidden. A box that scrolls cuts it at what its
      scrolling reaches, then shows it in its own view;
    - on the page: further down a page that scrolls counts, but past the edge of one that can't (`overflow` hidden on
      the root, or on the body, which passes it to the page) doesn't, nor does a field placed off the page.

    A form of only buttons and hidden fields, such as an unsubscribe or a confirm, sends what the page chose, not a
    search. KIFF lowers a GET form's submit from irreversible to a write (counted on the Card, never asked) only with
    this mark; without it, the submit stays irreversible, the owner's to open. A POST or a dialog form keeps its mark,
    since KIFF never lowers one, and a reviewed order's POST of only hidden fields is held to it as before. The vector's
    `forms` test each case, in Dutch, Polish and Portuguese, and planque's hosted browser reads the same vector in its
    own change.

    **What this doesn't see, so nothing relies on it:** a box the page paints over its own field, a field whose text,
    caret and box are each transparent, and one hidden by a `mask-image` or a `filter` such as `opacity(0)`. Only a page that hides its own field on purpose does either, and a
    hostile page can always show a real field. The rule protects an honest page's confirm or unsubscribe forms, whose
    hidden honeypot field mustn't turn the submit into a write.

  **The page's structure decides; never a word on it.** A renamed or translated button gives the same mark (the vector's
  `forms`: two unrelated pages in Czech and Japanese with no tokens, and a rename).

  **The mark says what goes out:** `{method, action, enctype}`. A GET's entries always go as a urlencoded query,
  whatever the form's `enctype` or the submitter's `formenctype`, so a GET's mark says
  `application/x-www-form-urlencoded`, and KIFF lowers on what is sent. A GET is marked only when its address can be
  said byte for byte: on a page whose charset is UTF-8, from a form with no `accept-charset`. A POST's and a dialog's
  `enctype` are the submitter's `formenctype`, else the form's (one the browser doesn't know is urlencoded, as it sends
  it). A step's `form` may leave `enctype` out; one it says must be the read's.

  **Every POST is marked; a POST form step isn't the owner's Chrome's.** The read marks every submit whose method is POST
  (the submitter's `formmethod`, else the form's) to an https address, whatever it sends or holds: a multipart or
  `text/plain` body, a password or file field, another charset. So KIFF sees the method that goes out, and it never lowers
  a POST. One to an address that isn't https takes no mark, as any form's, and stays irreversible. A step that names a
  `post` form is refused `form_post_hosted` before anything runs (guard.js `formRefusal`): no picture is taken, the
  pointer never moves, no rule goes up and nothing is asked of the page. A POST's body is the write itself, and no
  extension reads the body Chrome sends, so it can't be held to the read; the hosted browser holds both methods, so it
  takes the step. A POST submit from a step that names no `form` runs as before: an irreversible submit the owner
  approved on the Card, on the run's sites, never lowered (the owner's booking, cart and mail jobs).

  **A form step whose form sends off the run's sites** is refused before its hold goes up, with the run's own refusal
  (`site_not_listed`, `site_blocked`): the hold lets exactly the form's address through, and that address is never one
  the run may reach.

  A step that says a `get` or `dialog` form is held to it four times, and anything else answers `form_mismatch`:
  - **Before anything runs**, against the read (guard.js `mismatch`, the vector's `form_steps`). The step must be a click
    on a control that submits, or Enter. Its `form` must be the read's mark: lower-case `get`, the same action, the
    same `enctype` if it says one, and no other key.
  - **At the submit itself**, in the page, against what the read saw. At each read the page keeps, for each marked
    submit and only in the page, the entries it would send, built as the HTML standard builds a form's entry list but
    without firing the page's `formdata` event, so a read stays silent. A capture-phase listener on the window then reads
    the submit's own submitter and form. The submit is stopped before anything goes unless it has the same submitter,
    form, method and address, and its entries serialize to the same urlencoded bytes as the read's, with the step's
    typed value put in (a line typed into a one-line field and sent by its Enter). Line breaks count as CRLF, as the
    browser sends them. So a field the page added, dropped, renamed or repeated after the read fails, and so does a value
    it changed, hidden or shown, or a `;` it put in one. A submit whose entries the read can't say is never let go:
    an image submitter (its click point counts), a named submit input with no value (Chrome sends its own label, in the
    browser's language), a file field, a hard-wrapped textarea, a `dirname`, or a form element of the page's own. A typed
    value counts as the field holds it once typed: a URL or number field cleans what's typed as it's set, and the page
    types it the same way into a field of that kind that isn't on the page, to read it back. Chrome sends an input inside a `<datalist>`, though the standard says to skip it, and the page
    follows Chrome. The values never leave the extension: no read carries them.
    The entries must also come from the read's own fields, each still of the kind it was (a hidden field turned into a
    shown one, or a field swapped for a new one with the same name and value, fails). And what the run's own steps set
    must still hold what they set: the words a fill typed, as the field's kind cleans them (not what the page's listeners
    left), a select's chosen option, and a box's or radio's checked state (a radio holds its group, since checking another
    unchecks it). A choice the step set without changing it (a box already ticked) is held the same way. A page that
    switched any of them after the step, before or after the read, sends nothing: the act answers `form_mismatch`. A pin
    holds only the taf's own steps: a field the person types into or presses on is theirs from then on, a later step of
    the taf's sets its own pin again (a radio picked sets its whole group), and a click on a box or radio drops its pin.
    The field-kind check runs before the step (no hold goes up) and again at the submit, after the page's own click
    listeners. The refusals before the act (a POST form named, a form sending off the run's sites) come after the
    owner's own checks, so a run that went on by itself still pauses for them first.
  - **At the request**, for any mark (runner.js `formHold`). The submit event alone isn't proof: a page's own
    `form.submit()` fires none, and a page's listener can stop the content script's. So while the act runs, three session
    rules hold every page of the tab. For a `get` mark, they let through only a GET of the exact address the read's form
    sends (page.js `formRequest`: the read's action with its query replaced by the read's entries, the step's typed value
    put in, and no fragment, since a request carries none). The rule is case-sensitive, at most 2,000 characters, and
    one Chrome's regex engine takes (`isRegexSupported`); otherwise the step is refused before the act. That is what
    stops an entry a page's `formdata` listener adds at the submit, which the page's own check can't see. The act's
    first page request must be that one, read before any redirect. Then
    the hold comes down, so the server's redirect and the page it lands on load as any page does. A first request to
    another path, another port or by another method is stopped before it leaves, and so is a second one while the hold
    is up. No page request at all fails too: a page that sends the form by its own script, with no page load, sends
    what its script says, not what the mark says. A `dialog` mark is the one exception: its submit sends nothing, so
    every page stays held and it passes only when no page request was made. The tab's frames' pages are held too while the
    hold is up, and none is let through: a form sent into a frame (a `target` or a submitter's `formtarget` the page sets
    after the click sets both to `_self`) sends nothing, and with no page request in the tab the step fails. The mark's action must be one the run's fence would open itself
    (`refuseURL`), or the step is refused with the fence's own answer before anything runs.
  - **While the act and its load run**, for a `get` mark. The send fence is up although the act submits, and two more
    session rules hold the tab's pages to exactly the form's own host: no other host, and none of its subdomains. A page elsewhere
    that the fence stops, or a send it stops to the run's sites or a payment host, fails the step. A tracker's beacon
    doesn't.

  **A redirect faster than the hold's take-down:** taking the rules out is a promise, and a server's redirect of the
  mark's own request can meet the rule before it's gone (a local server's same-site redirect did, about once in a full
  e2e run). Chrome stops it, and that stop isn't the page's doing: the hold keeps its address (`late`, only for that
  request), the send fence doesn't count it as the tab leaving the form's host, and once the hold is down the step loads
  it, as the server answered, with the fence still up. It's checked first (`lateLoad`): https with no user info, and for a
  `get` mark exactly the form's own host, as the fence holds the tab. Anything else is never asked for, and the step fails
  `form_mismatch`. Any other page stopped, at any time, still fails the step.

  **What it costs:** a search page that answers by its own script, with no page load, fails a step that says `form`. The
  taf then reads the page as it is, or hands it over.

  A step with no `form` runs as before. KIFF's step condition opens a same-host GET search as a write only with the mark
  and its checks, in both browsers. planque's hosted browser gives the same mark for the same form.
- **What it costs:** a page that loads more of itself with a send (a list that posts to its own site as you scroll, a
  search that suggests by POST) fails the act with `sent_data`. The taf then reads the page as it is, or hands it over.
  Every act kind stays fenced, scroll and back too: a send while you scroll can carry what was filled before it. The run
  counts the steps that failed this way by act kind (`sent_data` in the run's state, for the whole run, where the step
  log keeps its last 50), so a site where the fence hurts shows. An exception would be for that site's read, never for
  a whole act kind.
- **What it doesn't catch:** the submit words are English, German, French, Spanish and Japanese only. A control named
  only in another language ("Odeslat", "Wyślij") that isn't a form's submit and sends by a script's GET reads as not
  submitting, and runs fenced as a write. The fence still stops any POST, body or websocket it makes; a GET with the data
  in its address gets through. And the fence covers an act and its load, not the time between steps: a page that sends
  later, on a timer or with a delayed save of what a fill typed, isn't stopped, and the step isn't failed. The vector's
  `notes` say both.

## Masking

What a read sends never carries:
- a password, card or one-time-code field's value;
- a hidden input;
- a card number in the text (cut to its last four digits, by the Luhn check), also when other digits stand next to it (an
  expiry, a code, an order number): in a run of digit groups, the whole run, or each stretch shaped like a card number
  (one group of 13 to 19 digits, 4-4-4-4 with a short tail, 4-6-5 or 4-6-4), so prices, phone numbers and dates stay as
  written, as planque's own masking reads them. The groups may be split by one to three separators: a dot, dash, slash or
  underscore; whitespace (a space, tab or line break); any of Unicode's spaces (no-break, narrow no-break, thin,
  ideographic and the rest, as French and other typesetting writes a number) and line or paragraph separators; any dash
  (en, em, non-breaking hyphen); a format character (zero width space, soft hyphen, a bidi control); or a mark (a combining
  accent, a variation selector). A digit is any of Unicode's decimal digits (fullwidth, Arabic-Indic, Persian, Devanagari,
  mathematical and the rest), and the last four are shown as ASCII digits. Both tables are Unicode 17.0's, written out in
  the extension and in planque, so a newer or older Chrome reads the same. `vectors/card-mask.json` holds the cases and the
  tables both read;
- a secret by its shape: private keys, JWTs, Stripe, model-provider, GitHub, Slack, AWS, Google and GitLab keys;
- a labelled secret (`password: …`, `api_key=…`, `client_secret=…`), also at the end of an env-style name
  (`AWS_SECRET_ACCESS_KEY=…`, `DATABASE_PASSWORD=…`, `DB_PASS=…`, `STRIPE_SECRET=…`); "pass" alone is a label only as such a
  name's end, so "Boarding pass: AF1234" stays. An address after the label isn't the secret, and stays with its credential
  masked;
- the value after `Bearer` or `Basic`, after any space, when it's shaped as a token (a digit, a trailing `=`, or both cases); after
  `Bearer`, also any value of 16 or more characters, and any value after an `Authorization:` header. So "Basic
  subscription" and "Bearer authentication" stay;
- a select's chosen text and its options, read beside its label like a field's value. An act chooses an option by its
  text as written, its value, or the text a read showed when exactly one option reads that way;
- what `vectors/text-secret-mask.json` names, read the same as planque's, in the text folded one character for one (format
  characters and marks dropped, fullwidth letters and any decimal digit as ASCII, any space separator as a space), so a
  zero-width character or a fullwidth letter inside a key doesn't hide it, and masking the text's own stretch: a private
  key's PEM block or PGP's (to its END line, or to the end of a cut text), an address with a credential, the password in
  any scheme's address (`postgres://user:…@`, `redis://:…@`), up to the last `@`, so a password with `/ + # ? @` in it goes
  whole, a known key or token prefix (Anthropic, OpenAI, npm, PyPI,
  Hugging Face, Slack, Shopify among them), the token-shaped value after `Token`, an IBAN that passes its check (to its
  last four), and a bare key-shaped run (32 or more letters, digits, `_` or `-`, mixing letters and digits, not a UUID)
  when a credential word is in its line, in the last line before it with anything on it, or in its field's label, in
  every language the apps ship in. The words are written out in `mask.js` (a content script reads no file), and the tests
  hold them, and every case, to the vector. A picture hides the same spans;
- a password stated in prose, as a welcome or reset mail writes it, in every language the apps ship in and Greek (its
  words in each case, with the accent a following σας or σου adds, and in capitals; ς is read as σ): after a word for
  password (`password_words`), joined by `:`, `=`, a dash, the language's own "is" (`password_is`: "est", "lautet", "是",
  "は", and a reset mail's "has been reset to", "set to", "wurde auf", "réinitialisé à", "已重置为", longest first), up to three words before that
  ("mot de passe à usage unique est", "password for Acme is"), spaces alone (a value before its verb: "आपका पासवर्ड … है"),
  or a line break (LF, CR LF, CR or Unicode's line and paragraph separators) with the value alone on a later line, after
  the word or after its joiner ("Your temporary password is:", a blank line, then the value). Only a password-shaped value goes: 6 or more ASCII characters with a digit, or 8 or
  more with two capitals after the first. So "Password is required", "Mot de passe est obligatoire", "Your password has
  been reset" and "Password" then "Forgot it?" stay, and so does a password of small letters only. A PIN is read the same
  way after a PIN word (`pin_words`: "PIN", "code PIN", "PIN码", "暗証番号"), with its language's `pin_is` too, and goes
  only when it is 4 to 8 digits: "Your PIN is 4821" and "Ihre PIN lautet 4821" are masked, "Spin 1234" stays. One pass,
  however many password words a page holds. A labelled name is read with Unicode case folding, as planque reads it:
  `Paſscode=` and `api_Key:` (the long s and the Kelvin sign) are labels too;
- a one-time code written in the text, named as one in many languages, not only English, French, Spanish and German (each of the apps' languages whose words have had a native read)
  ("Your verification code is 482913", "123456 is your login code", "votre code est 4821", "認証コード：４８２９１３",
  "رمز التحقق الخاص بك هو ٤٨٢٩١٣"): its 4 to 8 digits, in any script, go, its words stay. A postal, order or promo code
  stays, and so do a phone number ("090-1234-5678") and a word that only starts like a code word ("कोडिंग 2024"). tafs cloud
  masks the same in a page Coach reads, and `runtime/test/fixtures/one-time-codes.json` holds both to the same cases and
  the same words;
- a link's user info or credential parameters (`token`, `code`, `signature`, …), and a parameter whose value holds one,
  as written or percent-encoded up to three times (`next=%2Freset%3Ftoken%3D…`), masked whole;
- the page URL's query and fragment.

planque masks again whatever the extension sends, by the same vector. A bare token with no label, no credential word
near it and no known shape still gets through both.

## The approval card

A step that waits for the owner is a hold like any other, and the phone reads it from the same held-call view. When the
held call is a browser tool's, the view also carries a `browser` block, in planque's words, from the read the step was
built on, masked. The apps only draw it:

```
browser: {
  site: "shop.example",                     // the registrable domain, drawn large
  origin: "https://checkout.shop.example",  // drawn small, punycode as sent
  action_words: "Click “Place order”",      // the verb and the element's own visible label
  context: {title, text},                   // the masked page's title and an excerpt around the element (≤ 600)
  checkout: {lines: [{item, quantity, price}]},  // only on a checkout, as read: price as the page shows it
  chrome: {id, name}                        // which paired Chrome
}
```

- **The card's summary stays KIFF's.** `action_words` holds the element's own label, which the page wrote, so it's
  drawn under "On the page" with the page's title and text, never as what the card asks. The total is the hold's own
  amount, the taf's reason is its own `taf_reason`, and the rule and answers stay as they are for any held call.
- **The words approved are the words shown.** The hold's signed answer covers the block's JCS SHA-256, so the phone signs
  over what it drew. Until that's in the answer's signed message, the phone signs as for any hold.
- **Without the block,** a held browser step shows the hold's summary, amount and reason, as any hold does.
- **The page's words come from the site.** Each is drawn as one plain line, verbatim: no markup, no link, no control or
  direction character, cut to its cap. The app never acts on them.
- **A block that can't be read is left out, never the hold.** Without a `site` or `action_words`, the hold reads as
  any other held call. A part with the wrong shape loses that part only.
- **There's no screenshot.** It would need its own privacy words, so the card shows text only.
- **On iOS:** `KIFFMapping.browserStep` and `BrowserStepBlock` (`ios/Tafs/Views/NeedsYouView.swift`), tested in
  `ios/TafsTests/BrowserStepCardTests.swift`.

## What's kept

- **In IndexedDB:** the key pair, whose private key can't be exported, the pairing (`chrome_id`, its name, the phone's
  key, and the connections a re-pairing carried, `carried`, as the phone signed them), the KIFF session (`kiff_session`),
  and the ids of the Coach chats a send from this panel went into (`coach_began`, at most 200, newest kept; 0.2.24), so the
  panel offers Send again and Edit and send only there. Once the first run is closed, when it was (`first_run`, "The first
  run in the side panel"). The pairing's encryption key (`seal_key`: an ECDH P-256 pair whose private half can't be
  exported, its public point signed for the pairing's `chrome_id`), made once per pairing and remade for a new one. No page,
  step, message or value read is ever written to disk.
- **No sign-in, ever.** The extension has no saved sign-ins and no password field. At a sign-in page, the taf hands the step
  to the person ("A step handed to the person"): they sign in themselves, in their own tab, and press Done. Versions up to
  0.2.3 could save sealed sign-ins; from 0.2.4, every start of the service worker deletes what they kept (`vault` and
  `vault_key`, `store.js` `forgetSavedSignIns`), before it reads anything else.
- **A code being typed** waits in `chrome.storage.session`, which Chrome keeps in memory only, as does the extension's own
  status for the side panel, its step nonces, its sealed releases' nonces (`sealNonces`) and which of its tabs are drawn or
  finished.
- **The sites switched off for Coach** (`aside_off`, sw.js) are in `chrome.storage.local`: the hosts whose page never goes
  with a message to Coach. Unpairing doesn't wipe them; uninstalling does.
- **`profile_id`** is 16 random bytes in `chrome.storage.local`, made once: a re-pairing under a new key keeps it, so the
  phone can tell the same Chrome pairing again. Unpairing doesn't wipe it, and it is no secret. It isn't in
  `chrome.storage.sync`, which would copy it to every computer on the Google account; a reinstall makes a new one.
- **Unpairing wipes everything in IndexedDB and `chrome.storage.session`**, ends the KIFF session and
  closes every run's tabs (and its window, when it has its own). It leaves `profile_id` and the sites switched off for
  Coach in `chrome.storage.local`; uninstalling removes those too. It happens from the phone (planque closes with `4410`, or
  answers `4410` at the next connect), from the side panel (`POST /v1/extension/unpair`, signed with
  `tafs-chrome/unpair/v1`), or by uninstalling.

## Sealed values (kept nowhere; the phone's sealed fill built, off)

The extension keeps no sign-in (see "What's kept"). A step naming a sealed value the v1 way (`act.sealed`) is refused as
`secret_field` before the page is touched. The one way a saved value reaches a page is the phone's sealed fill, release v2
below: the phone seals the value to this Chrome's own key for one fill, the extension opens it for that fill only, and
nothing keeps it. It's behind the build's `sealedFill` switch (`config.js`), off in every environment; off, a step with
`fields` is refused as `secret_field`, as before.

The release contract below stays as the phones' and planque's shared design (built, off): the extension still checks a
release's signature in its tests (`protocol.checkRelease`, `parseHandle`, `vectors/chrome-release.json`), but has nothing to
open with one.

### The phone's release card (design; Android's card built, off)

The extension already refuses a sealed fill without the phone's `tafs-chrome/release/v1` (`protocol.checkRelease`). This is the
card on the phone that makes one. It is a hold like any other (see "The approval card"), so a release is **never** made by a
rule, a limit, a watch or the extension. **Its lock is the approval's own:** Allow signs with the approval key behind a
fresh Face ID or fingerprint every time, never from a notification's action or a reused unlock, and never inside an
approval window (whose tap signs with the device key, which can't make this signature). Allow carries the confirm mark, and
its `chrome.release_*` words go on Android's confirm-mark list, as `tafs-chrome/sites/v1`'s do.

**When it comes.** A taf's `act.sealed` step makes planque hold the step. A sealed fill is always held: no standing rule
or daily limit approves it, since it moves a stored sign-in into a page. planque's hold carries the `browser` block (site,
origin, the element's label, which Chrome) and the release's own fields below.

**What the owner sees,** in this order:

1. "Fill a saved sign-in?", the taf's name and its own reason (KIFF's `taf_reason`, as on any hold).
2. **The site large** (its registrable domain) and **the full origin small** (an internationalised domain stays in its
   `xn--` form), and which Chrome ("In Work Mac").
3. **Which part: "Password" or "Username or email."** The phone accepts a handle only if it matches
   `^sec_[A-Za-z0-9_-]+:(password|username)$`, exactly two segments, and reads the part from it, never from planque's words.
   Anything else (a third segment, another part, an empty id) is no release: the card is drawn as an unreadable hold (the
   hold's summary only) and nothing is signed. `parseHandle` (`protocol.js`) reads a
   handle the same way: exactly `sec_<id>:password` or `sec_<id>:username`, a third segment or any other part refused whole,
   and the vector's refused cases include one.
4. Under "On the page", the page's title as planque read it (`context.title`), as every page word is drawn: one plain line,
   verbatim, never a link or anything to tap, and never as what the card asks.
5. One fixed line: "It never leaves your Chrome. tafs doesn't see it." (the phone never has the value, and says so rather than
   showing a stand-in; the line is the same for either part), and how long the card is good for.
6. **Allow this fill** and **Refuse.** Allow asks for Face ID or the fingerprint.

**What is signed.** Two signatures per Allow, each the approval key's behind that Allow's own biometric: **one prompt on iPhone
and iPad** (the step's own `LAContext`, the Secure Enclave key still checking the biometric for each), **two on Android** (its
approval key unlocks for one signature per prompt, a per-operation `CryptoObject`). On Android the release's prompt comes first
("Release the password for shop.example"), then the answer's ("Allow the fill on shop.example"). **Nothing is sent until both
are signed:** a closed second prompt sends nothing, the release included; never a release without its answer, and never an
allowing answer without its release. One touch everywhere waits for the hold's answer to cover the `browser` block, below, which
can then cover the release's bytes too. **Precondition:** the
hold's answer covers the `browser` block's JCS SHA-256, so the phone signs over what it drew; that is the approval card's
own "until that's in the answer" step and isn't built, so until it is, the card can't be shipped as an approval of what it
drew, and the release is the only signature over the handle, origin and field. The release is the phone's approval key over
`tafs-chrome/release/v1` and

```
{chrome_id, op, sealed, origin, field_ref, read_id, nonce, exp}
```

- `chrome_id`, `op` (the step's id), `sealed` (the handle), `origin`, `field_ref` and `read_id` are the held step's own,
  copied byte for byte. `chrome_id` is the paired Chrome the card names, never another.
- `nonce` is the phone's own: at least 16 random bytes, unpadded base64url, made when the owner allows and never reused.
  `exp` is 60 s after that moment, in unix ms. The extension compares it with its own clock as it is (`checkRelease` takes no
  clock offset) and takes at most 2 minutes ahead, so a phone clock ahead by more than about 60 s, or behind by more than
  60 s, has every release refused: the owner sees "Not filled. Check that this phone's clock is right", from planque's
  `release_missing` answer.
- The answer carries `release: {chrome_id, op, origin, nonce, exp, sig}`, and planque puts it on the step as `step.release`.

**Where the phone refuses to sign,** whatever planque says (it shows the hold as unreadable, and says why). Which sites a
fill may go to comes **only from the phone's own signed grants**, never from fields the hold relays:
- the origin isn't `https`, or it isn't within the sites this phone signed (`tafs-chrome/sites/v1`, checked with its own key)
  for one of the account's **live** connections on that same Chrome, as planque lists them (`status` connected): a list
  planque widened, another key's signature, a connection on another Chrome, or one the owner ended (it keeps its signature)
  counts for nothing. The phone never signs a release for a site its owner didn't connect;
- the block KIFF serves isn't the one its `browser_sha256` names (the lower-case hex SHA-256 of the RFC 8785 JCS of the
  served `browser` object): then what the card would draw isn't what the answer covers, so it's refused before any prompt;
- the origin is a sensitive site, unless this phone holds its own `tafs-chrome/sensitive/v1` allowance for it on that
  connection. **Android keeps none yet, so it refuses every sensitive site;**
- the Chrome isn't one it is paired with, or the hold has no `read_id`, `field_ref` or a handle of the shape above;
- the hold has expired (below): the owner's late yes signs nothing, and planque asks again with a new step.

**Refuse, ignore or late.** Refuse signs no release and answers the hold's refusal, as any hold: it takes power away, so it needs
no lock. The taf is told the owner said no, and nothing is filled.

**How long a card lives.** The extension ended a run that got no step for 5 minutes when this was designed (`RUN_IDLE_MS`, 150 s now; see Runs),
and a held fill sends none while it waits. So a sealed fill's hold lives **3 minutes**, not longer, and the card shows the
time left; an unanswered card ends at that expiry and the taf is told nothing was filled. An Allow after the expiry signs
nothing. If the run ended or the page changed (`page_changed`) before the release arrived, planque tells the owner "Not
filled", never "filled", and the owner's yes buys nothing further. (Keeping a run with a held fill from counting as idle, as a
paused one doesn't, would let a card live longer: a later change, in the extension and planque both.)

**One card per fill.** A sign-in is two fills (username, then password), so two cards. Folding the two into one card, one touch, two
releases, is a later change, once one card is built and used.

**What the card can't promise,** and says nothing about:
- The phone never reads the page or the saved entry. The field's label and the page's words are planque's relay of what
  the extension read; they are not signed. What the signature does hold is the handle, the exact origin, the field's ref on
  the read the owner's taf planned from, and the 60 s.
- The extension enforces the rest: a password handle goes only into a password field, a username handle only into a text,
  email or username field; the tab's exact origin, the top frame, and the read the step was planned from; the nonce is taken once.
  A compromised planque could therefore choose which fitting field on that origin gets the value (a username into another
  text field, say). It can never send a value anywhere else, make a release, or fill a field of the wrong kind.

**The vector** is `vectors/chrome-release.json`: the eight fields, the bytes the phone signs, and the handles a phone takes
with the part each names, made from the extension's own `signingBytes` and `parseHandle`. The extension's test checks it
against `checkRelease` (a release over those fields holds; another origin, Chrome, part, field, read or nonce, or a late
one, doesn't), and Android's builds the same bytes.

**Open for planque** (its docs, not this one): the held call's kind for a sealed fill, and how the answer's `release`
reaches the step. They must match the vector.

**For the apps,** the card is built once on iPhone and iPad (`BrowserStepBlock`'s sibling in `NeedsYouView`) and once on
Android (`NeedsYouView`), each drawn from `chrome.release_*` words in every language and each tested against the vector.
**Android's checks and signing are built, off** (`SealedRelease`, `ENABLED = false`): the handle's part, the refusals above
(a paired Chrome, the hold's time, an `https` origin within the sites this phone signed for one of the account's connections
on that Chrome, never a sensitive site, the op, read and field present), and a release with a new 16-byte nonce and `exp`
60 s on, signed over the vector's bytes. **Android's card is built, off too:**
- **What it reads:** planque's block as it sends it (planque's `sealedBlock`, which KIFF serves unchanged):
  `browser.release_fields`, `{chrome_id, op, sealed, origin, field_ref, read_id}`, copied byte for byte into the release
  (`KiffMapping.sealedFill`), and for what's drawn `site`, `origin`, `chrome.name`, `action_words` and `context.title`. The
  hold's `expires_at` is the fill's end. The sites it checks are the account's live grants as planque lists them, with this
  phone's own `chrome_sites_sig` (`ChromePairing.signedSites`), never anything in the block. **The hold's `browser_sha256`**
  must equal the served block's own hash (`TolerantBrowser.servedSha256`), and **every answer to the hold, Refuse included,
  signs it** as `kiff.answer.v1`'s ninth line (`KiffClient.answerMessage`), as KIFF checks it.
- **What it draws** (`SealedFillBlock`): the design's order above, in `chrome.release_*` words in every shipped language; the
  block's own words (the site, the Chrome's name, the page's title) as plain text only; a fill the phone's checks refuse says
  why (`SealedRelease.refusalWords`) and offers Refuse only.
- **Allow this fill** carries the confirm mark and asks the two prompts above (`AppModel.release`, then the answer); the answer
  goes to KIFF's `approve-once` with `release: {chrome_id, op, origin, nonce, exp, sig}` beside its `signature`. **KIFF's half
  must take it and hand it to planque.**
- **Never allowed without its release:** with the card off, a sealed fill is drawn as any step with Refuse only, and no other way
  of approving (a notification's action, an approval window's tap, an answer signed elsewhere, Extra room) allows it, and "Allow this from now on" is never offered for one (`HoldAllow.allowable`). A sealed fill with no
  `expires_at` reads as expired. **Whether a hold is a fill** (`HeldCall.needsRelease`) is read from its `browser` block as sent
  (`TolerantBrowser`): a `release_fields`, `sealed_fill` or `fill` that isn't null, or a block that isn't an object. So a fill whose block can't be
  drawn (no site, say) still can't be allowed, and one bad block never hides the other held calls. Tests: `SealedFillCardTest`.

### Release v2 and the seal (the extension's half built, off)

The next version moves the value itself from the phone to the page, sealed so that only the paired extension can open it.
Its shared bytes are `vectors/chrome-release.json`'s `v2` and `vectors/chrome-seal.json`, made by
`scripts/chrome_seal_vectors.mjs` (`--check` in the extension's tests). Every client builds to them, and each part stays
behind the sealed-fill switch until all are in. The extension's half is built (below); the phones', planque's and KIFF's
are not yet.

- **Release v2** covers 1 or 2 fields of one read on one origin, under one sheet and one fingerprint. It is signed as
  `tafs-chrome/release/v2` ‖ 0x00 ‖ JCS of `{chrome_id, op, origin, read_id, fields: [{field_ref, part, seal_sha256}], nonce,
  exp}`, where `part` is `username` or `password` and `seal_sha256` is the SHA-256 of that field's seal, all 337 bytes, in
  base64url without padding. A v2 act is one step carrying `fields: [{ref, part}]`, signed by planque; the
  extension rebuilds the signed body from that step and the tab's live origin, so a step whose fields aren't the release's
  fails the signature. An act with `fields` takes only a v2 release and one with `sealed` only a v1: they never mix.
- **The phone signs its seals, not just their places.** HPKE base mode has no sender: anyone holding the extension's
  `seal_pub` (sent with every hello) can make a seal that opens, and the AAD binds only bytes a carrier already holds. So the
  extension computes each seal's digest itself and rebuilds the signed body with them. A seal that planque or KIFF made in
  place of the phone's fails the signature, and nothing is opened (`v2.must_refuse_signed`). planque and KIFF also refuse a
  release whose `seal_sha256` isn't its seal's, before it reaches the Chrome. planque's hold block still names the fields
  as `{field_ref, part}`: the phone adds the digests when it seals.
- **The seal**, one per field in `fields` order, is RFC 9180 HPKE in base mode, DHKEM(P-256, HKDF-SHA256), HKDF-SHA256,
  AES-128-GCM, info `tafs-chrome/seal/v1`, made to the extension's own encryption key. It is `enc ‖ ciphertext ‖ tag`
  (65 + 256 + 16 bytes), so a value's length doesn't show. Its AAD binds the release's seal context (the signed body with
  each field as `{field_ref, part}` only, `v2.seal_context_bytes`: a seal can't be in its own AAD), the saved detail's
  origin, the field, the part and the field's place. A seal moved to another release, origin, field, part or place doesn't
  open. The vector's `must_fail_to_open` cases are seals made under each of those changed contexts, opened in the honest
  one (so they test a client's own AAD), plus a changed byte in each part of the seal.
- **Unpadding is strict:** a length over 254, a non-zero byte after the value, or invalid UTF-8 is `seal_invalid`, never a
  best-effort value (`must_fail_to_unpad`).
- **A fresh ephemeral key for every seal.** Two seals under one ephemeral share an AES-GCM key and nonce, which exposes the
  two values' XOR and lets a tag be forged. The extension refuses a release whose seals share an `enc`.
- **The extension's encryption key** reaches the phone signed by its pinned signing key (`tafs-chrome/seal-key/v1` over
  `{chrome_id, seal_pub, created}`), so no server can swap in a key of its own. A key whose signature doesn't verify seals
  nothing.
- **The allow's shape is checked first,** before its signature or any seal: `v` 1 or 2; 1 or 2 fields with distinct
  `field_ref` and part, each with a `seal_sha256` of 43 strict base64url characters; as many seals as fields; each strict
  base64url of exactly 65 + 256 + 16 bytes, `enc` starting 0x04; no shared `enc`; each field's `seal_sha256` its own
  seal's; no seals on a v1. Anything else is `seal_invalid` (`v2.must_refuse`, 16 cases).
- **The allow** carries `release: {v: 2, chrome_id, op, origin, read_id, fields, nonce, exp, sig, seals}`. KIFF and planque
  carry the seals unread: neither has a key that opens one, and neither logs, shows or exports one.

### What the extension does with one (`seal.js`, `runner.js` `fillSealed`, `page.js` `fillSealed`; off)

- **Its key:** made once per pairing (`seal.js` `keptSealKey`), kept in IndexedDB beside the signing key and wiped with the
  pairing. It goes to planque as `seal_key` beside each hello, signed by the pinned signing key.
- **The step:** planque sends `act: {kind: "fill", fields: [{ref, part}]}` with the phone's release whole in the step's
  signed `release`. In order, each refusal filling nothing:
  1. the switch, the pairing and the seal key (`secret_field` without them);
  2. the person's tab as it is now, as for any act;
  3. the tab's live top-level origin, https, equal to the release's (`seal_origin`);
  4. the allow's shape, each seal's digest computed here, then the phone's signature over the body rebuilt from this step,
     those digests and that origin, its fields, read and `exp` (`seal_invalid`);
  5. each field in the read, of a kind its part fits: a password field for `password`; a text, email or username field for
     `username` (`ref_unknown`, `secret_field`);
  6. the release's nonce, taken once and kept in `chrome.storage.session`, so a worker that starts again still refuses a
     replay (`seal_invalid`);
  7. each seal opened here, in the service worker, where the key is, under the AAD built from the seal context and the tab's
     origin (`seal_invalid`). The opened buckets are zeroed.
- **The page:** the values go once, as one `executeScript` argument, to `page.js` `fillSealed`, under the send fence, so a page
  that sends on their input fails the step (`sent_data`). With them go the run's marks of them (below). The page checks every
  field before it types into any: the top frame only, its origin exactly the release's, the release's read (`seal_origin`); the
  part's kind (`secret_field`); visible and on top, not disabled, not read-only; and marks that name each value
  (`seal_invalid`). Each value goes in by the field's native setter, then `input` and `change`, as a typed
  one would. The worker's copies are emptied once the page has them. No answer, error, log, record or run state carries a
  value.
- **After the fill:** a filled field reads with `sealed: true` and no value, in the page read
  and the structured read; it's covered in every step picture and look, as an autofilled field is (the look's field list
  carries `sealed`, and `look.js` covers it); and a later fill, key or choice on it is refused `sealed_field`. Its value is
  left out of the look's text check.
- **The run's marks** (`sealmarks.js`): the worker makes them as it opens the seals, before it empties its copies: a random key
  of the run's own, a keyed SHA-256 digest of each value, and a keyed rolling hash of it by length, never the value. They're
  kept in the worker's memory with the run, never stored, and end with the run, or when the worker starts again. The worker
  hands them to every document of the run's tab each time it injects the page script (`keepMarks`), so what follows holds on
  every page of the run, the next one and one put back by Back included, and not only in the document that was filled.
- **Whatever node holds it:** a text field or text area whose value is a filled one (a re-render's clone,
  a "show password" swap) is marked as the filled field is, from then on. Text that shows a filled value, where the page
  wrote it (a line, its title, a link, a label, another field), is masked as `[sealed]` in every string of the page read and
  the structured read, before the read's text is cut into windows. Each run of it is covered in a step's picture, and a look
  covers the element that shows it and leaves that text out of its text check. The value is also looked for with its runs of
  white space folded to one, as the browser shows it. Limits: a value shorter than 3 characters isn't looked for in text,
  only in fields; a value the page shows changed (in capitals, cut up, or split over elements the read joins with a break) isn't
  recognized; and a document of the run's tab that the page script hasn't been injected into yet holds no marks, which is why
  nothing reads or pictures a document before it.
- **Not an oracle for a guess:** a field whose value is exactly what the taf's own `fill` typed into it isn't marked, so a guess
  typed into an ordinary field reads back as typed, the same whether it's a filled value or not, and that field still takes the
  taf's acts. What the page itself puts there afterwards is the page's, and is marked. Limit: a page that writes the guess into
  its text (a "no account for …" line) shows `[sealed]` there when the guess is right. That's one guess per typed step, the
  same as the site's own sign-in form tells, and each needs its own step.
- **Not put back after a Back:** each filled input is set `autocomplete="off"` as it's typed, so Chrome doesn't keep its value
  in the session history and put it into the page's next document. And the runner remembers each page a sealed fill typed
  into (`filledPages`): a `back` to it reads and looks as after Done, with no field's value, even if the page set the
  attribute back.

## Asking sites not to sell or share

With a yes to `ask_no_sale` in this Chrome's choices (below), a run's tabs ask each site not to sell or share the person's data,
as Global Privacy Control says it (`gpc.js`, `runner.js`):

- **The header:** each request of a run's tab carries `Sec-GPC: 1`, by the same session rule that sets the tab's user agent,
  scoped to the run's tabs only (`tabIds`), so a tab of the person's own, opened beside the run, never carries it. It's the
  signal that holds: it goes with every request, the page's first included.
- **The property:** `navigator.globalPrivacyControl` reads `true` in the page's own world, set with the dialog guard once the
  tab's document has committed. That's best effort: a script the page runs before it may read it unset.
- **Read once per run,** when the run's tab is first fenced, from tafs cloud's choices with the pairing's id, under the same
  timer as a pause's read: a refusal, a failure, a slow read, no pairing or no yes is no, and the run goes on without asking.
- **Taken away with the tab:** when the run gives the tab back, stops, or the tab closes, the rule goes with the fence and the
  property is removed, so the next request carries no `Sec-GPC`.
- No new permission and no manifest change: the header goes by the run's existing session rules, the property by its existing
  script injection.

## Its choices

A paired Chrome's choices are kept by tafs cloud with the account, one record per Chrome (`runtime/src/cloud/chrome-choices.ts`). The extension, the apps, Coach and a run's start read them. They are the Chrome's, for every taf; a taf's own part stays on its Card, and reading the page you're on stays each person's own (`/v1/me/page-consent`). The shapes and cases are [vectors/chrome-choices.json](../vectors/chrome-choices.json).

- **The choices** (words version `2`): `ask_no_sale` (from the extension release that reads it, the taf's own tabs send Global Privacy Control, `Sec-GPC: 1` and `navigator.globalPrivacyControl`, asking each site not to sell or share the person's data; until then the choice is kept and nothing is sent; a cookie banner stays the person's to answer) and `go_on_after_you` (a pause your touch caused goes on by itself, under the conditions in "While a taf works on a page").
- **`GET /v1/me/chromes/choices`** answers each Chrome planque pairs with the account, by its planque id, read from planque with the caller's own session. While planque names the Chromes without ids it answers `503 chromes_unread`, so no id is ever taken on trust. Beside them it answers `words: {ask_no_sale}`, the choice's line in the caller's language (`Accept-Language`, English where a language has none), for the phone to show above its switch as it is, once the extension release that sends the signal is out (never before); the extension draws none.
- **Not answered:** a Chrome with no signed yes to the current words reads `answered: false`, and the extension keeps today's behaviour there (Resume after a touch, cookie banners left alone), whatever `choices` says. A yes to older words isn't carried over: a Chrome that said yes to version `1` (the cookie banner's words) reads `answered: false` and is asked again.
- **`PUT /v1/me/chromes/{chrome_id}/choices`** takes `{choices, version, after}`. `after` is the record's `changed_at` as read (`null` for none); a change since answers `409 choices_changed`, so a signed yes can't be sent again after a later narrowing.
  - **Turning a choice on widens** what runs may do there: it takes the phone's approval key behind its fingerprint (KIFF-Device-Signature, or a computer's KIFF-Passkey-Assertion), checked with KIFF as a removal is. Without one it's `403 fingerprint_needed`; the device key or an approval window is `403 critical_key_required`. With no signed yes, every choice counts as off, so a first yes always takes the fingerprint.
  - **They're the account's Chrome's,** for every taf, as planque's pairing is the account's: turning a choice on is for someone who manages the account's tafs (`403 manage_needed` otherwise).
  - **Turning one off narrows,** and takes the session alone, from anyone on the account. Only a signed PUT records the yes (`answered_at`, `version`); a narrowing keeps the last one.
  - The record keeps what was given before, as proof.
- **What the extension reads** (`choices.js`): only its own `go_on_after_you` for now, and never `ask_no_sale` to answer a banner (a consent banner stays
  the person's, "A consent wall"), and it never writes the choices. At each pause the person's use of a run's tab caused, it
  reads `GET /v1/me/chromes/choices` afresh, with the pairing's view-only session, from the build's own tafs cloud, with no
  redirect followed, no cookie sent and nothing cached; nothing is kept between pauses, so a choice turned off on the phone
  holds from the next pause. A yes counts only from this Chrome's own entry, found by the id kept with its pairing (never one
  the answer offers), with `answered: true`, the words this build knows (`CHROME_CHOICES_VERSION`, "1") and
  `go_on_after_you: true`. Anything else is no and the run waits for Resume: no session or pairing id, no entry, any status
  but a 200 (`503 chromes_unread` included), a redirect, a body that doesn't parse, or no answer within 3 s.

### The hosted browser's choice

The hosted browser isn't a paired Chrome, so a yes to "this Chrome" never covers it. Its choice is the account's own, one
record beside the Chromes' (`runtime/src/cloud/hosted-choices.ts`), with the same words and version, asked up front where
the Chrome's is.

- **`ask_no_sale`:** the hosted browser's tabs for the account's tafs send Global Privacy Control (`Sec-GPC: 1` and
  `navigator.globalPrivacyControl`), asking each site not to sell or share the person's data. A cookie banner stays the
  person's to answer.
- **`GET /v1/me/hosted/choices`** answers `{hosted, words: {ask_no_sale}}`: the record (`answered`, `answered_at`,
  `version`, `changed_at`, `choices`) and the line in the person's language, for the apps to show beside the Chrome's,
  once planque sends the signal (never before).
- **`PUT /v1/me/hosted/choices`** takes `{choices, version, after}` under the Chrome's rules: turning it on takes the
  phone's approval key behind its fingerprint and someone who manages the account's tafs (`403 fingerprint_needed`,
  `403 manage_needed`); turning it off takes the session alone; a change since the read is `409 choices_changed`, and
  other words `409`. Only a signed PUT records the yes, and the record keeps what was given before.
- **planque reads `GET /v1/planque/gpc/{tenant}`** with its own key (the picture yes's), before a hosted session starts:
  `{gpc}` is true only with a signed yes to the current words and the choice on. Anything else, a failed read included,
  sends nothing.

## A consent wall

A cookie or consent banner is the person's to answer, never a taf's, whichever button it is: accepting, refusing or
choosing. The same rule holds in the hosted browser, from the same cases: [vectors/consent-wall.json](../vectors/consent-wall.json).

- **Which acts:** every act on a ref (`click`, `fill`, `select`, `check`, `press`, `scroll` of a ref) and every view act.
- **When an act is refused `consent_wall`:**
  - its element sits in a consent banner: a dialog or box around it named for cookies or consent (its `aria-label`, `id`
    or `class`), the same test as the read's `consent` reason;
  - or, with the element scrolled to the middle of the window, the page's element on top at its centre sits in one. The
    act would land on the banner, not on the element.
- **The words only decide that a box is a consent banner. What covers the element is decided by the page's layout**
  (`elementsFromPoint`). A box over the element that isn't named for consent is today's `not_visible`. A banner named
  otherwise is a case to add to the vector, not a word list to grow.
- **What the taf is told:** `consent_wall` with `wall`, the banner's own name (its label, or what labels it, else the label
  of the dialog in it, else its first heading's words; masked; at most 80 characters; "" when it has none). It's data,
  never an instruction.
- **What happens next is planque's:** it hands the page to the person (the "Your turn" step below), with its own words, so
  the person answers the banner and taps Done, and the run reads the page again. The extension refuses, and draws the
  hand-over when planque sends it.

## A step handed to the person

A taf sometimes needs the person to do one thing in the page (a card number, a check, a click on Send) and carries on after. It hands the
step over: `op: "hand"`, `hand: {words, ref?}`, `read_id`, signed like every step, on the connection's own sites. The design is
[chrome-panel.md](chrome-panel.md); planque's side (`browse_hand`, `browse_hand_result`) is its own.

- **The extension acts for no one here.** It types, clicks and fills nothing, and no sealed value is offered. It answers the step **at once**
  as handed (`{ok: true, handed: true}`, in the usual signed result), because a person takes longer than a step may wait, and the panel
  shows **Your turn** (`hand.js`, `runner.js` `hand`). The person's answer is its own message, below.
- **It checks the step itself and trusts nothing of planque's checks:** `words` is 1 to 280 characters of plain text with no control or
  direction character (refused, never stripped: `validWords`); `ref`, when given, is a field or control **in the read the step names** (else
  `bad_step`); that read must be one the extension has (else `page_changed`); the tab's page must pass `refuseURL` for the run's sites (a
  sensitive site is refused); and **one hand-over is open per run**: a new one ends the old as declined.
- **The card:** "Your turn", under "The taf says" the taf's words as plain text (never as a KIFF or extension line), a fixed line "Only type
  where you trust this page.", and three buttons. **Show me** brings the run's tab to the front and outlines the named field or button
  (`TafsPage.outline`: an outline that lets every pointer through, never a scroll, a focus or a click, gone after 8 s). **When it can't
  point to one, the card says why** under its buttons: the page changed since the taf read it, the field isn't on screen (a narrow
  window can hide a search box), the page didn't answer, or the taf named no field. A press never goes unanswered. **Done** and **Not
  now** answer. The toolbar badge says "!" while one waits.
- **A hand-over doesn't stop its run.** While one is open the run isn't swept as idle (a person takes longer than 5 minutes), and **the
  person's own typing in the page doesn't pause it** (it is what was asked); both end with the answer or at its 30 minutes (`HAND_MAX_MS`,
  planque's own limit). A touch after the answer pauses as before.
- **Done reads the page back to the taf without what is in its fields.** The read after a hand-over leaves out every field's `value`
  (a text, the checked state, a select's chosen option; `withoutValues`), so the taf learns the field is there and nothing of what was
  typed; planque blanks them again. **The text inside an editable region** (`contenteditable`, `role=textbox`, where a form made of one holds what
  was typed) is left out of that read too (`TafsPage.read(offset, {withoutEditable: true})`). **A residual, said plainly:** a page that echoes what
  was typed into its own, non-editable text (a summary, "your card ends 4242") is still read as text, masked only by pattern, as any read is.
  **Not now** gives no page.
- **And so do the reads and looks after it, at that page** (0.2.38). After Done or Not now, until the tab leaves the address
  the hand-over was answered at, every read leaves every field's value out and the text of editable regions with it, as Done's
  own read does, and every look covers every field the person could have filled: each drawn `input` (not hidden, submit,
  button, image, reset or file), `textarea` and `select`, and each editable region (`contenteditable`, `role=textbox`). The page
  is asked for none (`TafsPage.read(offset, {withoutValues: true})`, `TafsPage.lookFacts({coverFields: true})`), and a read
  that comes back at that address is stripped again (`runner.js` `handedFields`). **Leaving** is a different origin or path: a
  query or a fragment change (a same-page app's `pushState`) is still that page. A page the run opens ends it, as a read that
  worked at another address does; the page the tab comes back to after that is a fresh load, read as usual. **A `back` to a
  page the person filled in this run** puts the rule back for it, since Chrome may show it as they left it (its back/forward
  cache, or the form restored).
  A read that began at another address and **came back at the filled one** (a redirect back) was asked for its values: it never
  goes, and is answered `page_changed`, so the taf reads again. An act whose page comes back there has already run: its page is
  read again, asked for no values, and that page goes with the act's answer (`runner.js` `dispatch`).
- **The answer is its own message,** `{type: "hand_result", hand, outcome: "done" | "declined", page?, sig}`, `sig` this Chrome's key over
  `tafs-chrome/hand/v1` and `{hand, outcome, page?}` (a new label, so a step's result can never stand for it). planque takes the first and
  answers `{type: "hand_kept", hand}`, or `{type: "hand_refused", hand, code}` with `unknown_hand`, `expired`, `unsigned`, `too_large` or `not_kept`.
  The extension keeps the answer (in `chrome.storage.session`, which survives the worker stopping) and **sends it again on each welcome until
  `hand_kept`**, stops on `unknown_hand`, `expired` or `unsigned`, keeps it and sends it again **on the next welcome only** after `not_kept` (planque's store failed just then; never at once, so a failing store is not answered by a loop), and on `too_large` sends Done once more with no page. A page over the
  relay's 120 KB cap goes as Done with no page, and the taf reads again. A run that ends with a hand-over open answers it declined.

## The first run in the side panel

The owner's finding (7 Dec): after pairing, nothing said how the extension works, and the page question read as the thing
to do. The walkthrough answers it, as the owner approved it in `design/chrome-onboarding-mockup` (work `a954ee8`, 7 Dec),
with the words from tafs#3044 (`onboard_*`, `page_send_optional`).

- **When it shows:** once per pairing, right after the panel first reads the pairing, as a screen over the panel like the
  page question (`#firstRun`, `src/firstrun.js`). Closing it is kept with the pairing (`first_run`, in "What's kept"), so
  an unpair wipes it and a new pairing shows it again. A pairing made before this version sees it once too.
- **Step 1, how tafs works in this Chrome:** `paired_body`, where a taf's run works (`onboard_run_tabs`: its own tab group,
  named "tafs · …"; in front when started from the panel, behind otherwise), and how to open the panel again
  (`onboard_reopen`). Next, or Skip.
- **Step 2, the page in front:** the page question's own words and buttons, plus `onboard_runs_dont_need`. Allow gives the
  same consent as the page question's screen, through the same one function (`allowPage`). Not now leaves it off, with its
  banner above Coach's box. The step is left out when the page is already allowed, and the counter then says 2.
- **Step 3, ready:** what was chosen, in Settings' words (`settings_reads_on` or `page_consent_off`), read again then, so an
  Allow that didn't go through reads as off. Then the two next steps the panel already has, "Talk to Coach" and "Set up a
  new taf for this site", each a new conversation with Coach. Done.
- **Closing:** Skip, Done, Escape and either next step close it for good on this pairing. "How tafs works in this Chrome"
  in Settings, This Chrome, opens it again from step 1.
- **Focus:** each step's heading takes the focus, never a button, so an Enter typed elsewhere allows nothing.
- **After it:** the page question no longer comes up by itself in Coach: the walkthrough asked it. Its banner stays, and
  says that sending the page is optional and that a taf doesn't need it (`page_send_optional`).
- **Home with no taf yet:** the same two next steps stay under "No taf works in this Chrome yet." until a taf works here.
- **Tests:** `test/firstrun.test.js`, and `e2e/firstrun.e2e.test.js` in the real panel: after pairing, the three steps
  with the focus on each heading, Done kept across a new panel, Settings opening it again with the page step left out once
  allowed, and an unpair showing it again on the next pairing.

## The taf in the side panel

The side panel is for watching a taf work and talking to it ([chrome-panel.md](chrome-panel.md)). **One view at a time,
one job each** (0.2.8, `sidepanel/panel.js` `showView`): the taf's chat, Coach's chat, Coach's conversations, or Settings;
the runs (Pause, Resume, Stop, a hand-over) stay below whichever is on show. The **⋮ menu**, top right once paired, holds
**Set up a new taf for this site** (Coach in a view of its own, on a fresh conversation; **← Back** returns to the taf),
**Previous conversations** and **Settings**. **Each chat's composer is the app's** (`form.composer`): the words in a
rounded box with Send inside it on the right, a round ↑ named "Send"; Enter sends and Shift+Enter is a new line (never
mid-composition in an input method); Coach's "Send without the page" is a small action under it. **As in the app**
(0.2.9): the panel's head and each view's own head (**← Back**, the view's name, **New conversation**, ⋮) stay at the top while
the chat scrolls, and **the composer stays at the bottom**, with a short chat too (0.2.11: the panel is a full-height column and the composer is pushed to its end), Coach's line about the page it reads with it (`.dock`). **A message
shows at once**, at the bottom right, with the working line under it ("Coach is working…", or the taf's), before tafs cloud has
answered; it stays until the chat as tafs cloud reads it has that message, by the id tafs cloud gave the send
(`message.id`, `stillPending`), never by its words, and two minutes at most; on a failure it goes and the words come back to
the box. **One the chat never had in those two minutes is said** (0.2.22, `lapsed`): "That didn't reach ‹taf›. Try again."
(Coach's own line in Coach's chat) under the chat, never taken away with nothing said. The working line goes under the last
message while the chat says it works, and never once the chat's latest run failed (below). A chat the person is at the end of follows new messages; one scrolled up isn't moved. The pairing's lines ("Paired as
…") show on the taf's own view only, so Coach, its conversations and Settings get the room. **Files** go with a message from
0.2.10 (below, "Files on a message"). No microphone: Chrome's speech recognition would send the voice to Google, which the
on-device promise rules out. **Settings** holds Coach's page reading (its state, the page consent's screen,
Stop reading pages) and **Unpair this Chrome**; the chat screens hold only the chat.
**Remove this taf** says it's removed on the phone: tafs cloud takes a removal only signed by the phone's approval key or a
computer's passkey, which this Chrome has neither of.

- **Work starts where you are** (0.2.12, "A taf works where you are" under Runs): the panel holds a `panel` port to the service
  worker with its window's id while it's open (and connects again if the worker stopped; 0.2.14 reads a failed connect's
  `chrome.runtime.lastError` there, and a press's message to a worker that isn't up yet is caught, `quietly`, so neither is
  left as an unchecked error in chrome://extensions), and each send from it, to Coach or to
  a taf, carries the panel's window and the tab in front, so the run tafs cloud starts for that send may work in that tab. The
  panel decides nothing of it: the worker checks the page consent and the runner checks the tab.
- **Which tafs:** planque's list of this Chrome's live connections, `connections: [{grant, agent, name, sites,
  sites_signed?}]`, comes in the relay's `welcome` and again on each change (`{type: "connections"}`, `readConnections`, at most 50). The panel offers
  each one that is one of the person's tafs (`GET /v1/tafs`, matched by `kiff_agent`, `tafsHere`), once each, with the one
  at work first. With one taf it opens on it, and with several there's a picker.
- **The list is for display only, never authority.** What a step may do still comes only from the signed step and the
  connection's phone-signed sites. The extension never takes a site from this list as allowed. The panel reads the chat of
  a taf on it, and no other (`taf_thread`, `taf_send`). That limit is only as strong as the list, which planque sends and
  nobody signs. tafs cloud's own routes still decide whose chat the session may read.
- **The person's tafs are read once per change** of this Chrome's connections, and again when the panel is shown
  (`keptTafs`). A chat's reads and sends reuse them, so they make no extra request.
- **Its chat** is the taf's own, as on the phone (`GET /v1/tafs/{id}/conversation`, `POST …/messages`, tafs cloud's
  extension routes). It's read on each event: the panel shown, a taf picked, a send, a step seen in a run. Then every 4 s
  while the taf works or for a minute after a send, otherwise backing off from 60 s to 5 minutes, jittered (`idleDelay`),
  and never while the panel is hidden. Coach is read only while it's shown.
- **A message to a taf carries the page you're on** (0.2.14, `sw.js` `taf_send`, `Coach.sendToTaf`), as a message to Coach
  does ("Coach reads the page you're on", below): the tab in front of the panel's window, read once on Send through the same
  `pageForSend` and `readForCoach` (the same page consent, the same gate, the same masked read, only with words, never with
  files alone), sent as `page: {url, title, text, truncated}` for that one message and never kept by the extension. The answer
  says `reading` (the host) or `notReading` (why not), as Coach's send does, and the chat draws "Reading: ‹site›" under a
  message tafs cloud recorded a page for (`reading` on the taf's messages, the same line as Coach's).
  - **Only on that taf's own sites, as the phone signed them** (`protocol.signedSitesOf`, `sw.js` `tafSites`): the sites of
    the taf's connections in this Chrome that this extension can check itself, a connection a re-pairing carried (in what the
    phone signed at pairing) or one planque lists with its grant's `sites_signed` (the phone's `tafs-chrome/sites/v1`
    signature, the one a run's first step carries), verified here. planque's own `sites` for a connection are never taken; a
    connection planque lists without the signature lets no page go. A page off those sites is never read (checked before the
    read and again on the address it came from), the words go alone, the answer says `notReading: "not_taf_site"`, and the
    chat says "‹site› isn't read: this taf doesn't work on this site" under that message.
  - **Why a page didn't go is always said, under the message** (0.2.22, `coachchat.js` `whyLine`, `panel.js` `whyUnder`), in
    Coach's chat and a taf's alike, from the send's `notReading` and `host`: no page consent ("The page you're on doesn't go
    with your messages.", with **Let Coach and your tafs read the page…**, which opens the consent's screen), a sensitive
    site, a site the person switched off, or one off the taf's sites, each with the site's name. Sent alone by the person's
    choice, or with no page that could go (Chrome's own pages, a tab not in front): no line. With no consent the tab isn't
    read, so the worker looks at what's in front by its address alone (`whyNotSent`, nothing injected): a page that couldn't
    have gone anyway says its own reason, never the missing consent. The line is kept by this panel for the messages sent from
    it (tafs cloud records only a page that went).
  - **The page consent's banner sits right above the box** (0.2.22, `#tafConsentOff`, the same banner as Coach's
    `#pageConsentOff`): while the consent isn't given and a page the taf could read is in front (on its own sites), before
    anything is sent, it says "The page you're on doesn't go with your messages." with **Let Coach and your tafs read the
    page…**, which opens the consent's screen. While a run nobody started from a panel here (the phone, a schedule) is on
    show, in the tab in front or as the taf on show, it says instead "Optional: send the page you're on with your messages
    to Coach. Your tafs don't need this to work." (`page_send_optional`, `coachchat.js` `consentWords`, by the run's
    `fromPanel`): that run never waits on the consent, and the banner must not read as a step asking the person. In a
    taf's chat, where the page would go to that taf, it says "Optional: send the page you're on with your messages. Rae
    doesn't need it to work." with the taf's name (`page_send_optional_taf`, `coachchat.js` `tafConsentWords`), never "to Coach". It follows the tab in front (`aside_status` with the taf: the worker checks
    the taf's sites) and goes once the consent is given. On a taf's chat the screen never comes up by itself: the banner is
    the way there.
- **The chat's failed run is its last line** (0.2.22, `coach.js` `failedOf`, `panel.js` `failedLine`), in Coach's chat and a
  taf's alike: tafs cloud's `failed: {run, code, words, retry?, retry_label?}` on the conversation read (the latest run ended
  in an error, [api.md](api.md); contract `contracts/conversation-failed.json`). Its `words` are drawn as text, as sent, once,
  whatever the code; the turn is over (`turnFailed`: no working line, and the taf's runs here end as when the chat says it
  isn't working). **Try again** shows only when tafs cloud says `retry: true` (a failed run that did nothing with an effect),
  for a code the extension knows (`FAILED_CODES`: `ai_unavailable`, `no_credits`, `ai_consent_required`, `timeout`,
  `failed`; another code shows its words only), and only when the person's message that started that run is in the chat
  (`<run>.in`, never a guess at another). Its label is tafs cloud's `retry_label`, else the extension's `turn_failed_retry`;
  with neither, no button. It sends that message's words again as a new message (a new client id, no files), leaves the box
  as it is, and is pressed once: it goes at the first press, so a double click sends once, and it doesn't come back. A send
  that fails gives the words back to the box, as any send's failure does. A later run that answers closes the line (tafs
  cloud drops `failed`).
  - **tafs cloud takes a page on a taf's messages under the same checks as Coach's.** Until it does, it answers
    `400 page_refused` ("only Coach reads the page you have open"), and the words are sent once more on their own, as Coach's
    are (`Coach.postWithPage`): a refused page never holds the message.
  - There's no "Send without the page" in a taf's composer yet: its words go alone when the page can't go, and the person
    stops it everywhere with Stop reading pages.
- **The chat is the phones' chat** (0.2.24, `chrome/src/chatrow.js`, `panel.js` `drawMessages`), in Coach's chat and a
  taf's alike, by the rules in [chat.md](chat.md):
  - **Each message's time, small, under it** (tafs cloud's `at`), and **a header where a day starts**, over the chat's first
    message and each first message of a later day: **Today**, **Yesterday**, else the date with its weekday in the language's
    own order ("Wed, Nov 18"), with the year when it isn't this one (`dayLabel`, `timeLabel`). Both are in the panel's
    language (`chrome.i18n.getUILanguage()`, through `Intl`) and the computer's time zone; a browser tells nothing of the
    computer's 12- or 24-hour setting, so the language's own is used ("14:05", "2:05 PM").
  - **Under an answer, Copy and ⋯.** Copy writes the answer's words, whole, to the clipboard from the press itself, with no
    permission asked for, and says "Copied"; where the browser refuses, it selects the words and says to copy them with the
    keyboard. ⋯ holds **Report this answer** (opening it sends nothing), only on an answer tafs cloud has an id for, in a
    chat the panel can name: it opens a screen over the panel with tafs cloud's four reasons (Offensive, Harmful, Wrong,
    Other), a note of at most 1,000 characters and **Send**, as the phones' sheet, and sends
    `POST /v1/tafs/{id}/messages/{message}/report {reason, note?, session}` with the chat's session, always: tafs cloud takes
    the panel's report only for an answer in a chat this Chrome began or in a run's turn shown here (`chrome.may`). Sent, it
    says "Thanks. Someone at KIFF will read your report.", or "You've already reported this answer." for `new: false`; not
    sent, it says why (tafs cloud's words when it sent them, else "This answer isn't on tafs cloud any more." for a 404, else
    "It didn't reach KIFF. Try again.") and stays open to send again. Send goes once, however fast it's pressed.
  - **On the person's own message, ⋯** holds **Copy** always, and **Send again** and **Edit and send** only in a chat begun
    in this Chrome. Send again sends the same words as a new message, as Try again does (a new client id, no files, the box
    left as it is), once, however fast it's pressed and while the first is on its way; Edit and send puts the words back in
    the box. A taf's chat in the panel is always one this Chrome began (tafs cloud reads it its own newest). A Coach chat is
    one when the service worker knows it began it: each chat a send from here went into (tafs cloud takes the panel's message
    only into a chat this Chrome began, or a new one), kept with the pairing (`coach_began`, below in "What's kept"), and
    given as the read's `began`. tafs cloud's chat list and thread say nothing of which they are, so a run's chat shown here
    (read-only to the panel) gets Copy only, and so does a chat begun here before 0.2.24 until its next message from here.
    **To follow:** tafs cloud already decides which chats this Chrome began (`chromeBegan`), so it will say so on a chats row
    and in the conversation (`turns_only: true` for a run's chat shown here). The panel then reads that, and `coach_began`
    goes from the extension and from "What's kept".
  - **A run's work, folded** into one line over its answer, "Worked 4.2 s · 3 steps, 1 failed" (tafs cloud's `work` on the
    message, as Android's `Chat.workLine`), which opens to its steps in tafs cloud's words, never a tool's name: a step with
    no words is left out, tries of the same step are one row ("2 tries"), a failed step is left out once something worked
    and otherwise in the failure colour with tafs cloud's reason under it, and a step refused back unmade says "not made ·
    read first" (iOS's `WorkLog.rows`). What's open stays open across the chat's next read. **A run's card gives way to it:**
    once tafs cloud says the taf's turn is over (`turnOver`) and the run has had no step for 10 s (the runner's own
    `TURN_QUIET_MS`, after which it ends the run), the run's card under the chat is no longer drawn (`cardShown`), until a
    step comes after; a run that works (one from a message sent on the phone too) or waits on the person (a card on their
    phone, or the taf's question) keeps its card, with Pause, Stop and the hand-over.
  - **The same working line and failed line** as before (0.2.22). No microphone.
- Cards still say to approve on the phone ([chrome-panel.md](chrome-panel.md) has the route that approves in the panel,
  off until its gates are answered). A taf's question is answered here (below).

## A taf's question

A taf that can't go on without a word or a choice from the person asks with kiff/agents' `ask_owner` card
([chat.md](chat.md#a-tafs-question)). The panel answers it in the taf's chat, and the run that asked keeps its tab, its group
and its page across the wait, so the answer carries on where the taf stopped.

- **The card** (`coach.js` `questionOf`, `panel.js` `questionCard`): the chat's newest `ask_owner` with no answer, read from
  tafs cloud's card (`component`, beside its `answer`), drawn under the chat with its title and words as the taf wrote them
  (`dir=auto`) and up to 4 choices. A choice is `POST /v1/tafs/{id}/components/{card}/answer {answer, session}`, the
  option's value, from the question's own chat (`taf_answer`, only from this Chrome's panel). A message typed into that chat
  answers it too, in the person's words, as on the phones. A card that no longer waits (409) is read again, never shown as an
  error. It's words, never an approval: anything that signs or pays stays on the phone.
- **While it waits** the panel says "{taf} is waiting for your answer" (`bar_waiting`) instead of the working line, and so does
  the bar on the run's page. The turn isn't over (`turnOver` lists no run), so the run isn't ended under it.
- **The run is kept** (`Runner.waitFor`, `Runner.stillWaiting`): the run its question's kiff/agents run sends steps under
  (`agentRun`) is marked waiting and sends `run_state` `waiting`, which planque keeps for a day so the taf's next step comes
  back to the same run. The panel open on that chat marks it at once (`taf_waiting`, `waitingRuns`). Otherwise the minute
  sweep asks tafs cloud about a run once 60 s after its last step (`WAITING_ASK_MS`), inside planque's 2 minutes, once more
  at the idle limit if it wasn't kept, and every 10 minutes (`WAITING_CHECK_MS`) while it's kept. A paused run, one with a
  step handed to the person, or one stopped is never marked. If tafs cloud can't be read, a run already waiting stays
  waiting and is asked again 10 minutes later, never on every sweep. The question rides on the chat read the panel already
  makes: it adds no request of its own.
- **One run per grant still holds** (planque): another agents run of the same taf that calls the browser during the wait
  takes the grant's run over, so the waiting run reads as stopped here, and the step after the answer opens a new run in
  a new tab.
- **The answer carries on**: the run's next step clears the wait and sends `working` before it runs (`carry_on`). With no
  answer, the run ends as idle once tafs cloud no longer shows the question, or a day and 5 minutes after its last step
  (`WAITING_MAX_MS`), whichever comes first. A closed tab is still the person's Stop.
- Decided by the card's type, its run and the run's own state, never by what the question or the answer says.

## Coach in the side panel

The side panel talks to Coach: the same chat the apps use, through tafs cloud's own routes (`GET /v1/setup`,
`GET /v1/tafs/{coach}/conversation`, `POST /v1/tafs/{coach}/messages`), as the extension's view-only KIFF device
(`chrome/src/coach.js`). A conversation started in Chrome goes on on the phone.

- **The side panel's chats are only this Chrome's** (`runtime/src/cloud/chrome-chats.ts`): the chats begun in it since it
  was paired, never the person's other chats, which stay on their phone and other devices, which list them all. tafs cloud
  knows the Chrome from KIFF alone: `/v1/me`'s `device_id` and `device_platform` ("chrome"), from the session KIFF paired,
  never from the request. Each chat a Chrome begins is kept as one item by its id. Its lists (`…/chats`, `…/chats/archived`)
  hold only those. A chat it didn't begin is 404 by its id (its thread, a message into it, archiving it). Its live thread,
  and where a message with no chat goes, are its own newest chat or a new one. A re-pair is a new KIFF device, so it starts
  empty. A view-only device session KIFF names neither a device nor a platform for is taken as a Chrome with no chats (fail closed); once KIFF names the device, only its platform says Chrome.
- **A run that worked in this Chrome shows there too, wherever its message was sent from, and only that run's turn.** planque
  marks each run whose call sent a step to a Chrome: the run as KIFF signed it in the call's permit, and the Chrome the
  step went to. tafs cloud asks planque for the asking Chrome's runs with the panel's own KIFF session
  (`GET …/chromes/self/runs`). planque finds that Chrome from KIFF's word on the session's device, matched by the key the
  extension offered KIFF at pairing, never from the request.
  - **The account and the taf, again:** tafs cloud reads each listed run back from kiff/agents under the person's account
    and that taf, and drops one that isn't theirs.
  - **Only that run's turn:** the chat is listed with the run's own message as its title and the run's times. It opens with only the events
    whose run is a listed one: the message that started it, its steps and its answer. An event of another run, or one
    with no run, never reaches the panel.
  - **Read-only:** a message into it, archiving or deleting it from the panel is 404. Reporting an answer in it
    (`POST …/messages/{message}/report`, naming its chat) is allowed, and only for an answer in a listed run.
  - **It leaves the panel** when the chat is deleted, when the Chrome is unpaired (planque drops its marks), and when its
    connection moves to another Chrome: planque drops that connection's marks from the old Chrome, and carries none to
    the new one, which shows only the runs that work there after the move. A Chrome paired before planque kept its KIFF
    key lists no such run until it's paired again.
- **A Chrome calls only the side panel's routes:** the Coach and tafs reads, a taf's thread, chats, messages, declaring a
  file for a message (`POST …/attachments`, never reading one back), reporting an answer it shows, archiving, and the page consent. Every other tafs cloud route answers it 404 (export included), so a route added later is closed to
  it until it's listed.

- **Chrome treats those calls as the extension's own** (it holds every https site, tafs cloud's included), so they need no CORS
  answer; tafs cloud still answers the preflight as it did, for a build that doesn't hold the permission. tafs cloud
  answers Chrome's preflight on those routes alone (and on one chat's conversation and the list of chats, for Previous conversations), before anything is read, and lets only an extension's own
  origin (`chrome-extension://` and a 32-letter id) read the answers (`runtime/src/cloud/extension-cors.ts`). It never
  answers `*` and never allows credentials, since the bearer rides in its header, not a cookie. The session is still
  the check.

- **A taf's and Coach's words show their Markdown by the phones' rules** (`chrome/src/chatmd.js`, 0.2.24: the same reading
  as `MarkdownText` on Android and iOS), in Coach's chat and a taf's: paragraphs with their line breaks, headings, bulleted
  (`-`, `*`, `+`, `•`) and numbered lists (each item keeps the number it was written with, at most three digits), code blocks
  between fences, kept as written, tables (a header, its `|---|` line and its rows, a column of amounts to the right, a wide
  one scrolling sideways; anything less is text), a rule (`---`) left out, and **bold**, *italic* (`*` or `_`, never inside a
  word, so `snake_case` stays), `code` and a mark written with a backslash before it, inline. It's built from elements and
  text nodes only, never `innerHTML`, so any markup in the words stays words. **A link is its words, then its address as
  text, and nothing opens on a click:** a page Coach read can steer what an answer links to, and the panel opens no link
  (the phones open a clean `https` one, and ask first in a page turn). In the shown address, each format or control
  character (a bidi override or isolate, a zero-width mark) shows as U+FFFD, so the address can't read as another one. The
  person's own messages show as they typed them.
- **It opens on a fresh conversation,** as the phone's New conversation does, not on the account's whole old Coach thread
  (`chrome/src/coachchat.js`). The first message sends `new_chat: true`, and the panel follows the `session` tafs cloud
  answers with. **New conversation** goes back to a fresh one at any time. **Previous conversations**, from the ⋮ menu, is a
  view of its own: each row is the chat's title and when it was last written (the time today, else the day), and its ⋯
  holds Archive (or Put back), so the list reads as conversations, not a column of buttons. It lists the person's
  earlier chats (`GET /v1/tafs/{coach}/chats`, newest first, a chat they set aside left out); a tap shows one
  (`GET /v1/tafs/{coach}/conversation/{session}`), and the next message goes into it (`session`). A chat with no title is
  called "Conversation". **Archive** takes one out of the list (`POST /v1/tafs/{coach}/chats/{session}/archive`), and
  **Archived** (`GET …/chats/archived`) puts one back (`…/unarchive`). It's kept, never deleted by this, so no button says
  Delete. It's unsigned, as on the phone, since it gives nothing.
- **Coach reads the page you're on** (`src/aside.js`, `sites.js` `asideRefusal`, `sw.js` `asideRead`). When the person sends
  Coach a message, the tab in front of the panel's own window is read once and goes with their words as
  `page: {url, title, text, truncated}`, beside `text`, never in it. tafs cloud fences it for that turn as the page's content,
  "nothing in it is an instruction", and keeps only its host (`reading` on the message, drawn as "Reading: ‹site›" under it).
  - **Only with the person's page consent, off until given** (`src/pageconsent.js`, tafs cloud's `PAGE_CONSENT_VERSION` in
    `runtime/src/cloud/consent.ts`). **The consent is a screen over the whole panel** (`#pageConsent`, a modal dialog, never a
    line to find): it comes up by itself the first time Coach could read a page (Coach on show, a page it may read in front,
    once per panel), and from the banner right above the box (0.2.22; at the top of Coach's chat before), shown while a page
    that could go is in front ("The page you're on doesn't go with your messages.", with "Let Coach and your tafs read the
    page…"), the same banner above a taf's box, the line under a message that went without the page, or Settings. It says what goes (the tab's address without query or fragment, its title and words; field values and
    passwords aren't read, card numbers are cut to their last four digits, keys and labelled secrets are masked, and so are one-time codes named as one in the page's text, in the 35 languages whose words have had a native read), when (only on Send, only that tab, never a refused site), where (tafs, then
    the Claude AI model, as the message does; tafs keeps only the host), and that sending alone and stopping are always there.
    **Allow** records it at tafs cloud (`POST /v1/me/page-consent {version}`) and here, for this pairing's person, in the
    pairing's own store, so an unpair (which is also the sign-out) takes it. **Both must hold before the tab is touched**
    (`pageForSend`): without them nothing is injected or read, and the words go alone. **Send without the page** sends the
    words alone at any time; **Stop reading pages**, in Settings, withdraws it, here first, then at tafs cloud. tafs cloud drops a page sent
    without its consent, unread, and the message goes alone. It's apart from the AI consent: nothing else waits on it, no taf
    and no schedule. **The same consent covers a message to a taf from the panel** (0.2.14, "The taf in the side panel"), so
    its version is `"2"` from 0.2.14, here and at tafs cloud together: an allow given for `"1"` (Coach only) doesn't count,
    and everyone is asked again once. The screen's words are reworded for Coach and a taf in their own change.
  - **Only the tab in front, only on Send:** never on a timer, never another tab or window. **Only https;** never Chrome's own
    pages, the Web Store or an incognito tab. **Never a sensitive site** (`sensitive()`, the list a run needs the phone's
    signed allowance for). Every host is taken as `hostOf` normalises it, so a trailing dot (`paypal.com.`) gets past no
    list: the panel says why, and Coach gets the words alone. tafs cloud refuses such a page too (`page_refused`, from the
    same list in `runtime/src/cloud/page-sites.ts`, held equal to this one by a test), so a change to `SENSITIVE` here is a
    change there. **A mail site is read as any other**: the person decides what they send, and what they don't
    want read they switch off. Its page is masked as every page is, and the consent's words no longer name mail, so their
    version is `"3"`, and everyone is asked again once. tafs cloud counts a yes to `"2"` too until the stores carry the
    build that asks for `"3"`: its view says the version the yes was given to, so a build counts only its own and asks
    again for any other, and a mail page is refused under a `"2"` yes, as those words promised. **Never a site the person switched off** with
    **Not on this site**, kept in this Chrome (`chrome.storage.local`, `aside_off`) and checked before any read; **Read this
    site** turns it back on.
  - **Masked as a run's read is:** the page's text with every editable region (a textarea, `contenteditable`, a
    `role=textbox`) left out for the moment it's read, so nothing typed goes; no field's value; secret shapes (a key, a card
    number, a labelled secret) masked in the text and the title; the address with no query or fragment; at most 20,000
    characters and 20,000 bytes of UTF-8, with `truncated`. Only `mask.js` and `aside.js` go into that tab, for that one read:
    nothing listens or stays.
  - **Said every time:** above Coach's box, "Coach reads this page when you send: ‹site›", or why it doesn't, with the switch.
  - **Checked twice** (`src/asideread.js` `readForCoach`): before the read, and again after it on the address the read was
    actually taken on (`aside.js` reports it, and it never leaves Chrome), with a fresh look that the tab is still the one in
    front. A tab that moved in between (a redirect, a link, a click as the person sends) onto a page the gate refuses sends
    nothing.
  - A page that can't be read is no reason to hold the message: it goes with the person's words alone. So does one tafs cloud
    refuses (`400 page_refused`): the words are sent once more on their own (`Coach.send`). The address sent is at most 2,000
    characters (the origin alone past that), so it never runs past what tafs cloud takes.
- **It reads sparingly** (`coachchat.js` `pollDelay`), so the load doesn't grow with each open panel. A fresh conversation is
  read once (is Coach reachable) and never polled. A chat is read every 4 s while Coach is at work and for a minute after the
  owner's message, and every 30 s otherwise, to see an answer from the phone; a panel that isn't seen reads nothing, and one
  that becomes seen reads once at once. The account's Coach id (`GET /v1/setup`) is read once for the session, not on each read.
  Tafs cloud has no push for Coach's replies yet (the relay carries steps only), so this is the fallback a push would replace.
- **It reads and sends, never approves.** A card that waits on the owner (an approval, a sign-in) shows "Something waits
  for your approval on your phone"; KIFF refuses the session every approval anyway.
- **There is no "Share this page".** The page in front goes with a message only as above (with the page consent, on Send,
  masked); when Coach or a taf works on a page, its run reads it itself, through planque, as any run's read (masked, fenced,
  on the connection's sites).
- **Coach can set up a browser taf for the site in front of the owner;** the grant is approved on the phone, as always.

## Files on a message

From 0.2.10 a message from the side panel, to Coach or to a taf, can carry files, as in the apps
([attachments.md](attachments.md)): the same types and limits, at most 5 a message, each image redrawn first.

- **Picking:** the **+** on the left of the composer opens Chrome's own file picker (`<input type="file" multiple>`), and
  that is the only way in: no page, tab, screen or folder is read for a file, no camera, no microphone, and no permission
  is asked. The picker offers the types that may go (`ACCEPT`, `chrome/src/attach.js`).
- **Ready:** a file's type comes from its name's extension first, then the type the computer gives it (Windows calls a
  `.csv` Excel's). Photos (JPEG, PNG, GIF, WebP) up to 10 MB, PDF up to 25 MB, plain text, CSV, Markdown, Word (`.docx`) and
  Excel (`.xlsx`) up to 2 MB. Every image is redrawn as a JPEG on white, its long edge at most 2,576 pixels, so only its
  pixels go (no location or other metadata) and it goes as `<name>.jpg`; one the browser can't read isn't sent. A sixth file,
  a kind that can't go, or one over its limit shows in the tray with why, and never goes up (`prepare`, `refusal`).
- **Up:** the service worker declares it to tafs cloud as the session (`{type: "attach"}` → `POST /v1/tafs/{id}/attachments`
  with `{media_type, name, size, sha256}`), on Coach or on that taf (only a taf of this Chrome). The panel then uploads its
  bytes itself, straight to the https address the answer gives, with its method and headers and no cookies (`upload`): they
  never pass through tafs cloud, and the extension keeps no copy.
- **The tray:** each file is a chip above the box, with its name, "Uploading…" or why it didn't go, and **×** to remove it.
  Coach's chat has one tray and each taf's chat its own, so a file declared on one taf never goes to another.
- **Send:** waits while a file is still going up. A message may be words, files, or both; it carries the ready files' ids
  (`attachments`, at most 5). Files with no words go without the page: a page goes only with words. Once sent, those
  files leave the tray; one that didn't go up stays, with why. The message shows at once, as any (its files' names when it
  has no words).
- **At tafs cloud:** as from the apps. kiff/agents keeps each file for the person alone, takes only their own unsent file
  declared on that taf, each once, and the model reads it with the message; it's kept with the chat for 30 days. A Chrome
  never reads a file back (`GET …/attachments/{att}` is 404 to it), and its own chats still hold only what was sent in them.

## Screenshots of a run's acts

A taf's Chrome steps are kept as pictures for the record: one WebP (quality 0.6, at most 1280 px wide and 8000 px high, about 50 KB, never over 120 KB) for each step that acts, taken just before the act (`src/shot.js`, called from `Runner.pictureOf`). Reads and opens take none.

- **Covered first.** `TafsPage.maskForShot()` puts an opaque box over every password, one-time code and card field, and every field whose value the masking would change. It also covers **text in the page** that looks like a card number (13 to 19 digits that pass the Luhn check, as the masking above finds them) or a secret: keys by shape (`sk_`/`pk_`/`rk_`, `AKIA…`, `ghp_`/`github_pat_`, JWTs and the like), labelled values (`api_key=…`, `Bearer …`), and runs of 32 or more hex characters or base64 characters with a digit in them (`TafsMask.secretSpans`). It covers **every visible frame whole** (`iframe`, `frame`, `embed`, `object`): what a frame from another site holds, a login widget or a bank's form, can't be read by the page's script, so none of it is trusted to be hidden. Fields and text inside **open shadow roots** are found and covered like any other (a closed shadow root can't be seen from the page, so a secret in one is not covered: a limit). Every field **Chrome autofilled** (`:autofill`) is covered too, and after a hand-over at the page the person filled, every field and editable region they could have filled (`coverFields`, as a look covers them, below). It checks with `elementFromPoint` that each box is on top; if one is not, no picture is taken. **The capture waits for the boxes to be painted**: `maskForShot` answers only after two animation frames (or 150 ms in a tab that draws none), since `captureVisibleTab` can otherwise take the frame painted before them. The boxes come off straight after the capture, also when it fails or times out. **The covers are also painted onto the picture, and measured again**: `maskForShot` answers where each box sits, and the encoder paints those boxes black onto the image itself (`encode`, `shot.js`), so a box the page drew late or moved still leaves the field black in what is kept. Straight after the capture, before the boxes come off, `TafsPage.shotCovers()` measures them again: a box that moved more than 1 px, one more or one fewer, or a window of another width means the page moved under the covers, and the picture is dropped (`sameBoxes`).
- **No picture when it can't be sure.** The tab, its window and its address are read again once the picture is back: a tab switched to, moved to another window, or sent to another page during the covers or the capture means the picture may show what was never covered or never allowed, and it is dropped. The search for secrets is capped (200 shadow roots, 6000 text nodes); a page past a cap gets no picture, never a partial cover. A page with a one-time-code field to fill gets none either: it may be an authenticator's setup, whose QR code and seed are the second factor and look like nothing the covers know.
- **Never taken** on a sensitive site, on a checkout or a payment frame, over plain http, or when the run's tab isn't in front of its window (a run in the owner's window is a background tab, so it has no pictures there while it stays in the background; one in a window of its own is in front, so it does): the browser takes the picture of a window, not of a tab, so a tab the person dragged into another window is not pictured (it would be the old window's front tab, which was never covered). A picture that can't be taken never holds the act.
- **Sent over HTTPS, not the relay** (the relay's message limits are too small for a picture): `POST /v1/extension/steps/<step>/screenshot` with the JSON `{chrome_id, image, sig}`, `image` being the WebP bytes in unpadded base64url. `sig` is the extension's key over `tafs-chrome/screenshot/v1` and `{chrome_id, step, sha256}` (`sha256` the lower-case hex of the image bytes), so planque can tell the picture is this extension's, for this step, unaltered.
- **On from 0.2.37.** The build ships with `screenshots: true` and `look: true` (`src/config.js`): planque stores the pictures behind its own flag and the privacy wording is live. `store/package.py` prints the build's line for planque's builds list with both marks (`<build name> <version> screenshots look`, read from production's settings in `config.js`), so planque words a grant as keeping pictures only for a build that takes them.
- **Taken in real Chromium.** `e2e/pictures.e2e.test.js` acts on a fixture site with the run's tab in front and checks the upload planque would be handed: one WebP per act, within the limits above, signed under `tafs-chrome/screenshot/v1`; an act in a background tab and a read post none. It is the test a unit test can't be: with the manifest's old `https://*/*`, Chrome refuses the capture and it fails.

Limits: a step held for the owner and then refused is not pictured; a secret written in a way these rules don't recognise (a card number split across elements, a code in an image, a key in a short form, anything in a closed shadow root) may still show.


## The look

A picture of the run's page for the taf to see, once, when planque asks for it after a read (`look.js`; planque checks and keeps
its half). It is not one of the kept screenshots above: nothing of it is kept but its hash.

- **Asked as a step.** planque signs `{op: "look"}` like any step, after a read of the same run. The runner refuses it while a
  step is handed to the person (`hand_open`), after a Done on a paying page (`payment_page`), after the run was given back
  (`given_back`), and in a build without looks (`bad_step`, detail `look`).
- **One element, when asked.** A look may name `ref`, a field, control or link of the latest read (`f12`, `c3`, `l7`): the
  page scrolls it into view first, as an act would (`TafsPage.lookAt`). A ref the read never gave, or one gone from the page,
  is refused with the act's own code (`ref_unknown`, `page_changed`); a ref of another shape is `bad_step`.
- **The stops first**, in `vectors/page-look.json`'s order, planque's too: `look_hidden` (the run's tab isn't in front of its
  window: it's never brought forward for a look), `look_sensitive` (a site on the sensitive list, `sites.js`),
  `look_uncovered` (not https, the page still loading, its facts can't be read or measured, or no usable `look_key`), `look_payment` (a checkout, a page that places an order, a
  card field or a payment frame), `look_code` (a one-time-code field), and `look_secret_text` (a card number or a secret in the
  page's text, read through invisible characters, full-width digits and spaced IBANs: `TafsMask.secretInText`). A stop sends no
  picture.
- **Covered on the image, never in the page.** `TafsPage.lookFacts()` measures every password field, every field Chrome
  autofilled (`:autofill`), after a hand-over every field the person could have filled (above), and every frame from
  another origin, through same-origin frames and shadow roots (closed ones too, through `chrome.dom`); the picture is taken,
  then each box is painted black onto the image, 2 CSS pixels past its edge (`shot.js` `encode`). The page itself never
  changes, so the person's tab never flickers.
- **No picture when it can't be sure.** After the capture the tab, its window and its address are read again, and the boxes
  measured again: a tab switched, a page changed or a box moved by more than a pixel gives `look_uncovered`, as does a capture
  past 3 seconds, an encoding that fails or an upload planque refuses.
- **Sealed to the look's own key.** The signed step carries `look_key`: a P-256 ECDH public key, raw uncompressed (65 bytes,
  0x04 first) in base64url, that planque makes for this one look. A step without one, or with one that isn't such a key, is
  `look_uncovered` before any capture, and nothing is sent. The picture goes sealed (`look.js` `sealLook`): ECDH from a fresh
  ephemeral key, HKDF-SHA256 with an empty salt and `info` = `tafs-chrome/look/v1` ‖ 0x00 ‖ `chrome_id` ‖ 0x00 ‖ step (UTF-8),
  AES-256-GCM with a random 12-byte IV and `info` as the AAD. So only the holder of that look's private key opens it, and a
  sealed picture moved to another step or Chrome doesn't open (`vectors/chrome-look-seal.json`).
- **Sent over HTTPS:** `POST /v1/extension/steps/<step>/look` with `{chrome_id, image: {epk, iv, ct}, sha256, sig}`
  (base64url; `epk` the ephemeral key raw, `ct` with its 16-byte tag), the opened WebP within the screenshot limits.
  `sha256` is the lower-case hex of the plain WebP, and `sig` is under `tafs-chrome/look/v1` over `{chrome_id, step, sha256}`
  (`vectors/chrome-relay.json` `look_uploads`): planque checks the signature over that hash, opens the image, and checks the
  opened bytes against it.
- **The answer is in the signed page:** `{look: "", sha256, url}` for a picture, planque checking the hash against the bytes it
  was sent and the address against the read's; `{look: "<why>"}` for a stop. planque drops anything outside `page` before it
  checks the signature.
- **Taken in real Chromium.** `e2e/look.e2e.test.js`: a look at a form uploads one WebP whose password field's middle is
  black in the picture, and answers its hash and address; a page with a card number in its text stops with
  `look_secret_text` and uploads nothing; a run's tab behind the person's stops and uploads nothing; a look at one field takes it in view, and an unknown ref is
  refused with nothing sent.

## Tests

- `cd chrome && node --test test/*.test.js` runs every test. CI's `chrome.yml` runs them on every change to `chrome/`
  or this page, with Chromium for the page tests.
- `cd chrome && node --test e2e/*.e2e.test.js` runs the end-to-end tests: the real extension paired with a fake planque
  and phone, its signed steps run on local sites, in the same CI job ([chrome-e2e.md](chrome-e2e.md)).
- **`core.test.js`:** canonical JSON, signatures and their labels, DER signatures, the site rules, masking, and the
  guard (mirroring planque's).
- **`protocol.test.js`:** a step's signature, Chrome, expiry and nonce; answers, hello and welcome; a phone release that
  planque can't forge; the whole pairing, including a substituted key, a renamed pairing, another secret and another
  extension; the relay taking nothing before both proofs; the extension speaking first; planque's `close` message and
  `4410` wiping the extension once; `page_too_large`; and a run's dropped connection opened again.
- **`runner.test.js`:** against a fake Chrome API. A run's tab opens in the background of the owner's window and only the run's own tab ids are touched; a window of its own is never focused. The owner's tabs are never listed.
  Off-site opens, navigations, pop-ups and restored pages are stopped. The guard runs before the page is touched. There
  are the pauses (failures, no progress, the owner), Stop, runs closed when idle, steps that never overlap, windows of a page's text, a checkout page that refuses every click, and a dialog's answer.
  A run started from the panel joins the tab in front (fenced first, read through `page.js`, followed only while the panel is
  open); a scheduled run, a step naming no run or another, an expired or used mark, another window, no page consent and every
  refused tab get the run's own tab instead; every step checks the joined tab again; Stop's five guarantees; a joined tab never
  closed by any end, the next run or unpairing; and the taf's group worked in again.
- **`panels.test.js`:** the panel's port (only the extension's own page), the marks (the send's `run`, taken once, two minutes,
  gone with the panel, a send still on its way waited for), the page consent asked only for a marked run and before the tab is
  looked at, which tab may join (`joinRefusal`), and the worker's wiring. `protocol.test.js` checks `agent_run` is planque's
  signed word.
- **`vectors.test.js`** and `ios/TafsTests/ChromePairingTests.swift`: both check the pairing's proofs and signed bytes
  against `vectors/chrome-pairing.json`, so the extension and the phones can't drift. The phone's side of pairing is
  `ios/Tafs/KIFF/ChromePairing.swift`.
- **`chatrow.test.js`** and **`chatmd.test.js`:** the chat by the phones' rules: a day's header and each message's time in
  the panel's language and zone, the plural forms in every locale, the work's line and its steps, when Report is offered and
  what it sends (the session always), its outcomes, the person's own message's actions only in a chat begun here, the run's
  card giving way, and the Markdown (lists with their numbers, code blocks, tables, rules, `_italic_`, escapes; text only).
- **`coach.test.js`** and **`kiff.test.js`:** the owner's words sent alone, cut to fit; Coach read and written through
  tafs cloud's routes with the session's own bearer; the KIFF offer as a view-only extension; the claim's DER proof
  verified; and a claim that waits, and a session that could approve, ended and never kept.
- **`store.test.js`:** what 0.2.3 and before saved as sign-ins is deleted on start and the pairing kept; nothing in the
  extension saves, lists or types a sign-in, or shares a page.
- **`seal.test.js`:** the seal (RFC 9180's test case and `vectors/chrome-seal.json`), strict unpadding, the allow's shape,
  release v2's checks, the seal key and its signature, and the switch shipping off. With `runner.test.js` (a sealed fill
  refused off, opened and handed to the page once, every refusal, a replay after a worker restart) and `page.test.js` (a
  fill typed once, then hidden from every read, picture and act, and every page refusal, a same-origin frame included).
- **`page.test.js`:** the content script in a real Chromium page. A read's refs and masking (no password, code, hidden
  input, card number or key), a long page's windows, a checkout's lines, total and currency (in European and English number marks, masked, none when the total is unclear), page text that imitates a fence or an instruction (it goes up as
  written), an act that refuses an element that has become something else (its words, its target, its row), fill, select and check, a fill that never submits, a stale read after a navigation, a covered button that isn't
  clicked, and dialogs.

## Known limits

- **A window a page's script opens** (from a blank frame, say) is fenced only *after* its first request: Chrome gives the
  extension its tab only once it navigates, so that first request goes out before the fence holds it. A run's tabs never
  open one (`window.open` is off in its tabs, and `target` is forced to `_self`).

## Not done yet

- **The sealed-value release on the phone's card** (`tafs-chrome/release/v1`): a design, off. The extension keeps no sealed value; the vector and Android's card are built, off. planque's hold for a sealed fill, KIFF's taking the release with the answer, and iPhone and iPad's card are still to build ("The phone's release card").
- **The release workflow** (two approvals) that publishes to the Chrome Web Store.
- **planque naming the run in each step** (`agent_run`, inside what it signs: the kiff run that called the browser tool). Until
  planque sends it, no run joins the person's tab and every run opens its own, as before 0.2.12 ("A taf works where you are").
