# tafs on the web

The tafs app in a browser tab, at `https://tafs.kiff.dev`: a port of the apps that exist, with the same screens, words
and flows, never a new version. Like the macOS 12 app, it is a computer that signs in **view-only**: it reads and draws
what KIFF and tafs cloud serve, and it decides nothing. Anything that grants authority is signed on the person's phone,
never in the browser.

The code is in `web/`. It is plain ES modules with no framework, no bundler and no runtime dependency, the Chrome
extension's stack. It imports the extension's modules in place (`chrome/src/crypto.js`, `kiff.js`, `store.js`,
`paragraphs.js`, `direction.js`), so each concept has one version.

**Built so far: signing in, and Home (read only).** A taf's chat with Coach, Needs you and asking the phone, Settings
and Connected apps, and the hosting follow, each in its own batch.

## Signing in

KIFF's app sign-in (kiff/cloud `api/internal/appsignin/README.md`), as the macOS 12 app's `AppSignIn`, with this page as
the way back (`web/src/signin.js`, `web/src/app.js`).

1. **The welcome, with one tick:** "I agree to KIFF's Terms of Service and the tafs Terms" (`onboarding.consent_tick`),
   each name a link to its page in the page's language where kiff.dev has one (`web/src/ui/legal.js`). Privacy is two
   links below, never ticked. The box is its own control: a link opens its page and never ticks it. **Continue** waits
   on the tick.
2. **Continue** reads the Terms version in force (`GET /v1/auth/app/terms`), makes a PKCE S256 verifier (43
   characters) and a `state` of 128 bits, keeps both in this tab's `sessionStorage` with the version ticked, and goes to
   `https://api.kiff.dev/oauth/authorize` with `client_id=tafs-app`, the way back `https://tafs.kiff.dev/`, the
   challenge and the state. The person signs in on KIFF's page and taps there.
3. **The way back** (`readReturn`): the code and state leave the address (`history.replaceState`) before anything else
   runs, and the kept trip is forgotten. Only this tab's own `state`, once, is taken. A stranger's code, or a return with
   no trip, is dropped and nothing is redeemed. A page that said no (`error`) shows the welcome again.
4. **The trade** (`POST /v1/auth/app/token`): the code, the verifier, the way back and the Terms version, and this
   browser as `/v1/auth/device/start` takes a device: its key (`public_key`, standard base64 of the SPKI), its name
   ("Chrome · macOS", `web/src/names.js`), `platform: "web"`, `approval: "passkey"` and `key_store: "software"`, with **no
   approval key**.
   - **Only a view-only session is kept** (`approval_mode: "view"`). Any other is signed out at KIFF at once and never
     kept: this browser must never approve.
   - **Terms that changed** since the tick (409 `terms_outdated`) untick the box and say so (`onboarding.terms_changed`).
   - Signing in inside the app being off (`unsupported_client`) says so, in KIFF's words when it sends them
     (`sign_in.in_app_not_on`). Anything else says signing in didn't work (`sign_in.didnt_work`).
5. **Connected:** "You're connected. Let's build great things together." and **Let's go** (`sign_in.connected`,
   `connected_line`, `lets_go`), once, after a sign-in. A session kept from an earlier visit opens on Home.

KIFF and the phones take a `web` device only once KIFF's side is in: the platform, a way back bound to it, and CORS for
this one origin. Until then the page runs against the local fake (below).

**tafs cloud's CORS** lets `https://tafs.kiff.dev`, exactly, read the answers of the routes the page calls, and no more:
Home; Coach's and a taf's conversation, a message, a steer, a card's answer and the AI consent
(`runtime/src/cloud/extension-cors.ts`, beside the Chrome extension's). A route joins the list with the web change that
first calls it, with the methods the page uses on it (GET for what it reads, POST for
a message, a steer and a card's answer; both for the AI consent), so a route it only reads is never posted to from it.
Its preflight allows `authorization`, `content-type`, `x-time-zone` and `x-tafs-app`. Never `*`, never credentials: the bearer rides in its
header, and the KIFF session behind it is what tafs cloud checks.

## The device key and the session

- **The device key** is P-256, made with WebCrypto in this browser and **never extractable** (`web/src/device.js`). It
  signs this device's own KIFF requests, never an approval.
- **What's kept, in this origin's IndexedDB** (`chrome/src/store.js`): the key pair and the session (its token, tenant
  and subject). **Nothing in localStorage.** The trip to KIFF's page is in `sessionStorage` only for the trip.
- **A signed read** (`web/src/signing.js`): `kiff.request.v1` over the tenant, the method, the path and query, the
  exact body's SHA-256 and the time (RFC 3339 to the millisecond, never the same twice in the page), sent as
  `KIFF-Device-Signature: t=<time>,v1=<DER, base64>` with the session's bearer. The test holds it to KIFF's worked example
  (`docs/desktop-client.md` §2.4).
- **A sign-in KIFF no longer accepts** (`web/src/session.js`, the macOS 12 app's `SessionWatch`): the first read KIFF or
  tafs cloud refuses with 401 for the session in use forgets it and opens sign-in, saying "Signed out of KIFF. Sign in
  again." (`error.signed_out`). Only a read counts, and a refusal of a session since replaced changes nothing.
- **Sign out** (`POST /v1/auth/device/logout`, the shared sign-out flow): the session is forgotten only once KIFF ended
  it (a 2xx, or 401). Otherwise it stays and the page says why (`sign_in.not_signed_out_device`).

## Home

`GET /v1/home` on tafs cloud, read as the macOS 12 app's `Home` (`web/src/home.js`, `web/src/ui/home.js`; tafs-macos
`docs/overview.md`). tafs cloud counts and words everything; the page draws it.

| Drawn | From |
|---|---|
| The title and its line | `home.overview.title`, `home.overview.subtitle` |
| The first line ("1 taf working.") | `headline.words` |
| What waits for the person (amber) | `needs_you.words`, when `needs_you.count` is above 0 |
| A taf's name, colour and what it does | `name`, `color`, `job_summary` |
| **Now** | By `state`, as the Mac's `Home.Taf.now`: waiting "Waiting for you"; paused "Paused"; halted "Halted · resume it from Halt"; working and `unscheduled`, the work line else "Works from its chat"; working, `next_run_words`, else "Next run {time}", else "Running"; idle "Acting under KIFF"; any other "Card not active". A setup stopped partway says `finish.words`. |
| **What went wrong** (amber, in Now's place) | `work.line` when `work.attention`, or an idle taf's health that isn't `healthy` |

- **The order** is the apps' `ListOrder`: a taf waiting on the person first, then the most recent `last_run`, then tafs
  cloud's order.
- A list whose tafs don't read says "Couldn't load your tafs" with **Try again**, never "No tafs yet."
- Words from outside the catalog (a name, a line) read by the one right-to-left rule (`chrome/src/paragraphs.js`).
- **Not in this batch:** a row opening its taf (the chat batch), the Card column (from KIFF's served lines, task force
  2.7), Last result, labels, and the first-taf card.

## Words and languages

Every line is the apps' own, from `app/strings/<lang>/*.json` (`web/src/words.js`). The page's language is the first one
the person prefers that ships (the tag itself, its variant, else its base language), else English. A language shipped in
one script only stands in for a tag in that script: Simplified Chinese (`zh-CN`) never reads as `zh-Hant`, nor `sr-Cyrl`
as `sr-Latn`. An English line stands under any line a language lacks, so English must be readable: when it isn't, the
page shows one line and a reload button, never a blank page. A count takes the language's plural form (`Intl.PluralRules`). In a right-to-left language the
page mirrors (`dir` from `chrome/src/direction.js`), and its styles name sides by start and end. The device is called
"computer" (`device.linux`).

A test reads every key the code names and fails for one English lacks, or one any shipped language leaves with a brace
unfilled (`web/test/words.test.js`).

## The page

- **One script, no inline anything:** `index.html` loads `app.css` and `src/app.js`, and every element is made one by
  one with its words set as text (`web/src/ui/dom.js`); no markup from outside is ever parsed.
- **Its CSP** (a meta tag until hosting): `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:;
  connect-src 'self' https://api.kiff.dev https://cloud.tafs.kiff.dev; base-uri 'none'; form-action 'none'`, and
  `Referrer-Policy: no-referrer`, so a returned code never leaves in a Referer. At hosting the same come as response
  headers, with `frame-ancestors 'none'`, HSTS, `nosniff` and `Cross-Origin-Opener-Policy: same-origin`.
- **Hosts** (`web/src/config.js`): KIFF's `https://api.kiff.dev` and tafs cloud's `https://cloud.tafs.kiff.dev`. Only
  on this machine (`localhost`, `127.0.0.1`) does `?fake` point both at the local fake. No other page can move them.
- Each tafs cloud request says the person's language and time zone and `X-Tafs-App: web/<version>`.

## Preview and tests

```bash
cd web && node fake/server.mjs      # then open http://127.0.0.1:8787/web/?fake
cd web && node --test test/*.test.js
cd web && node --test e2e/*.e2e.test.js   # Playwright's Chromium
```

- **The fake** (`web/fake/server.mjs`) serves the repository's files the page reads and stands in for KIFF and tafs cloud
  on this machine, reaching nothing. Its sign-in page goes back with a code bound to the trip. Its token route checks
  PKCE, the way back, the client, the Terms version and a view-only `web` device, as KIFF does. Its `/v1/me` checks the
  read's signature against the key the sign-in sent. Its Home answers from `contracts/home*.json`.
- **Unit tests** (`web/test/`): the signed request against KIFF's worked example, a planted body that fails it, and a key
  that can't be exported; the trip, the authorize address, the way back taken once and only with its state, the token
  request's fields, a non-view session signed out, and KIFF's refusals; Home from every whole `contracts/home*.json`,
  Now for every state, what went wrong, and the order; the language, values and plural forms, and every key in every
  shipped language; the hosts, the session's watch, path escaping, a refusal's words, the browser's name and the legal
  links.
- **End to end** (`web/e2e/`, Chromium against the fake): signing in and coming back view-only, with the code gone from
  the address and the token request's device fields checked; Home with its taf; a reload that stays signed in; a
  session KIFF ended; Terms that changed; a session that could approve, signed out; a stranger's return redeeming
  nothing; Sign out; French; Arabic mirrored; and no console error, CSP refusals included.
- CI: `.github/workflows/web.yml`, on any change to `web/`, the `chrome/src` modules it imports, `app/strings` or
  `contracts/home*.json`.
