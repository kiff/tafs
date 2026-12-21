# tafs on the web

The tafs app in a browser tab, at `https://tafs.kiff.dev`: a port of the apps that exist, with the same screens, words
and flows, never a new version. Like the macOS 12 app, it is a computer that signs in **view-only**: it reads and draws
what KIFF and tafs cloud serve, and it decides nothing. Anything that grants authority is signed on the person's phone,
never in the browser.

The code is in `web/`. It is plain ES modules with no framework, no bundler and no runtime dependency, the Chrome
extension's stack. It imports the extension's modules in place (`chrome/src/crypto.js`, `kiff.js`, `store.js`,
`paragraphs.js`, `direction.js`), so each concept has one version.

**The signed-in page is the iPad app's, shown in a browser:** its sidebar, which stays, and the screen chosen in it
beside (see The sidebar). "Done" is the person able to do here everything they do on the iPad, but what ends at the
phone (approving, a Card, a built set, a pick) and what needs a device's own hardware.

**Built so far: signing in, adding the browser with a phone, the sidebar, Home, the chats (a taf's and Coach's, and Coach's start),
Needs you with asking the phone, Settings, Connected apps, and the hosting.** Not served yet: publishing waits on its
approval (see Hosting).

## The look: the iPad's Theme

`web/app.css` takes the iPad's `Theme` (`ios/Tafs/Design/Theme.swift`) name for name, as CSS variables: `--ground`,
`--panel`, `--raised`, `--ink`, `--soft`, `--dim`, `--line`, `--amber` (fills), `--amber-text` (amber words), `--ok`, `--no`,
`--coach`, `--coach-wash` and `--coach-panel`. It's light by default, and dark where the system asks (`prefers-color-scheme`),
with the iPad's dark values. Account's Theme (Light, Dark, System, as the iPad's segmented picker, `ui/theme.js`) overrides
the system in this browser: it's kept in `localStorage` as `tafs.theme`, a display choice only, and set on the page before
it draws. Tints are those tokens mixed with transparency, never a dark-only colour. A taf's colour is the
iPad's six (`Theme.tafColors`), picked by the same index and wrapped the same way (`ui/tafcolor.js`), so a taf has one colour
on every app. Eyebrows are the iPad's (12, monospaced, tracked, dim; the plain face for Korean, Japanese, Chinese, Arabic, Nepali and the
scripts with headstrokes; Georgian as written), whole sentences are never monospaced, and the brand's sweep runs at 135°.
The sidebar floats as the iPad's does on iPadOS 26: inset from the window's edges, rounded, lifted by a soft shadow; each row
about 52 high, the chosen one a capsule (the brand row too, for the Overview), Needs you's count at its end (amber once
chosen), and Coach a capsule in ink with its sparkle. The first screen is the iPad's welcome (`OnboardingView`): Board 1, "tafs", its lead and the three points of a
Card, then the terms and Continue, which signs in with KIFF (the iPad's phone sign-in and sample data aren't on the web). The brand is the iPad's own (`ui/brand.js`). The sidebar's header is the tafs mascot (`ios/Shared/Mascot.xcassets`) with the
app's name. A taf's sidebar row is the mascot's still for its state (working, needs you, else idle: `TafRowMascot`), and
everywhere else a taf is its initial on its colour (`TafAvatar`). The tab's icon is the app icon. The images are the
iPad's, made small (`web/assets`), and the package ships each one. The iPad's sidebar icons are SF Symbols, which only
Apple's platforms may draw, so the web draws the apps' own line icons in their place, path for path from Android's
drawables (`icons.test.js` keeps them equal).
`e2e/captures.e2e.test.js` saves each main screen at the iPad's capture size (13-inch, portrait), light and dark, and the Web workflow
uploads them (`web-captures`), for the owner to set beside the iPad's.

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

**tafs cloud's CORS** lets `https://tafs.kiff.dev`, exactly, read the answers of the routes the page calls, and no more
(`runtime/src/cloud/extension-cors.ts`, beside the Chrome extension's). The routes are one list,
[contracts/web-cloud-routes.json](../contracts/web-cloud-routes.json): each with only the methods the page uses on it, so a
route it only reads (Coach's start) is never posted to from it. Its preflight allows `authorization`, `content-type`,
`x-time-zone` and `x-tafs-app`. Never `*`, never credentials, never another origin: the bearer rides in its header, and the
KIFF session behind it is what tafs cloud checks.

- **The list holds what the page calls, both ways.** The local fake refuses a call to a route or method not on it, and that
  fails the end-to-end test that made it; with `TAFS_WEB_ROUTES_LOG` set, the fake writes each route called, and
  `web/scripts/routes-called.mjs` then fails on a listed route or method no test calls. A route joins the list with the web
  change that first calls it.
- **Never on it:** what the apps' approving device signs (a version made live, a trial installed, a removal, Setup's
  discard), a draft's claim, archiving, files and attachments, and Coach's start as a POST. `runtime/test/extension-cors.test.ts`
  pins the writes on the list, each with its one method.
- **CORS is not the gate.** It only lets this origin read the answers. Each write is checked behind the bearer as it is for
  the apps: a role that can't manage the account's tafs (`cards.manage`) is refused a halt, a run, a promise, a skipped run,
  a send again and a payment's report; the taf's own writes need the person to manage that taf; a run needs the AI-data
  consent; the data export is a person's own session only and its answers are `no-store` (`runtime/test/cloud.test.ts`,
  "tafs on the web's writes").

## The device key and the session

- **The device key** is P-256, made with WebCrypto in this browser and **never extractable** (`web/src/device.js`). It
  signs this device's own KIFF requests, never an approval.
- **One signer** (`deviceSign` in `web/src/signing.js`): every signature this page makes goes through it. Before it
  signs it checks `mayDeviceSign`, and throws on a DELETE, on a route with a step that approves (`approve`,
  `approve-once`, `approvals`), on the whole account's export (an `export` step not followed by `mine`), and on an
  answer that approves, named or as the body's top-level `answer` or `decision`. So the key signs reads, Refuse, a step's Done or Skip, an ask sent to the phone, and a hand's view or
  decline, and nothing else. KIFF refuses an approval from a view-only session whatever key signed it
  (`TestAViewOnlySessionNeverApprovesAHeldCall`, `TestTheWebCantSendWhatWouldApprove`).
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
  it (a 2xx, or 401). Otherwise it stays and the page says why (`sign_in.not_signed_out_device`). Once it's ended, the
  device key is forgotten too and a new one made: a computer may be shared, so the next sign-in here is a new device.

## The sidebar

Signed in, the page is the iPad's split view (ios `HomeSplitView.swift`) as the Mac ports it (tafs-macos
`ShellView.swift`): a 300-wide sidebar on the raised ground, and the screen chosen in it beside
(`web/src/ui/shell.js`, read by `web/src/sidebar.js`). Before sign-in, and on the welcome after sign-out, the page is the
screen alone. The sidebar is a `nav` named "tafs"; the row of the screen open is marked `aria-current="page"` and greyed.

| Drawn, top to bottom | From | Opens |
|---|---|---|
| The mark and "tafs" | `app.name` | The Overview (Home) |
| The screens, in the iPad's order: Needs you, Record, Calendar, Plan & usage, Connect apps | `needs_you.title`, `record.title`, `calendar.heading`, `usage.title`, `connect.apps.title` | Each its screen; a screen this page doesn't draw yet isn't listed |
| Needs you's count, at its row's end | Home's `needs_you.count`, read out as `needs_you.count` | |
| Halt all: a red hand, filled once halted or halting, "Halt all", and where it stands in red unless every taf runs | `taf.halt.title_all`, `taf.halt.halting`, `taf.state.halted` | Halt all's sheet, over the screen chosen (below, "Halt"); shown as the iPad's `showsAccountHalt`: for someone who manages the account's Cards (KIFF's `cards.manage`, or a session it sent no capabilities for), while a taf runs at tafs cloud, and whenever the account is halted or halting |
| The held calls, under Needs you's amber eyebrow: "Taf: what it asks", then why · answer by | KIFF's `GET /v1/me/card-exceptions?status=held`: `summary`, `reason_text` as it's shown (below, Needs you) else the breach's outcome in `card.outcome.*`, `expires_at` (`home.reason_answer_by`, `needs_you.answer_by`) | The taf's page when Home lists its taf (`subject`), else Needs you |
| **Your tafs**: the person's own tafs relevant now, then those being set up | Home's `tafs` and `setting_up` | A taf's page |
| **Shared with you**: tafs shared to use, not to manage | KIFF's `GET /v1/me/access`: an agent with `use` and not `manage` | A taf's page |
| Explore jobs; the strip's title, its jobs with their category's colour, See all jobs | tafs cloud's `GET /v1/recipes/gallery` (`words.explore`, `strip`, `categories`, `words.see_all` else `words.all`) | Explore and See all: the gallery to browse (below, "The gallery"); a strip job: its sheet, over the screen open |
| + Start a new taf | `home.start_new_taf` | The gallery, where tafs cloud sends it; else a new conversation in Coach |
| Can't reach KIFF · trying again, and Status | `home.cant_reach_kiff` or `home.couldnt_load_from_kiff`, `home.status_retrying`, `home.status` | `https://status.kiff.dev` |
| The plan's line (red when its tone waits, else amber) and Plan & usage | tafs cloud's `GET /v1/usage/balance`: `home_line`, `plan_tone` | Plan & usage, once drawn |
| Coach | `coach.title` | Coach's chat |
| Account and the person's email | `settings.title`; KIFF's `/v1/me` `email`, else the account's name (`tenant_display_name`, else `tenant_slug`) | Account |

- **Relevant now** (the owner's layout, the Mac's `Home.Taf.relevant`): tafs cloud's `relevant_now` whenever Home sends
  it; else a taf with a held call, waiting on the person, or that ran or changed (`last_run`, `last_change`) in the last
  24 hours. The taf whose page is open stays listed. The rest are on the Overview, which lists them all.
- **A taf being set up** is listed by name, with `finish.words` in amber.
- **A taf's line** is what went wrong (red when its health is failing, else amber), else a setup stopped partway (amber),
  else its Now.
- **Each read on its own:** an access answer whose agent doesn't have three booleans leaves that agent out (not shared);
  a gallery colour is drawn only when both of the category's shades are `#RRGGBB` (the bar is set through the element's
  style object, which `style-src 'self'` allows); a job is led by its `headline`, else its title; Explore only with a job
  to browse, See all only when there's more than the strip shows; a hold that doesn't read isn't a row.
- **When it's read:** with the Overview (KIFF's `/v1/me` first: a refused read ends the session there; then Home, the
  held calls, access, the gallery and the balance together), and every minute while signed in. When Home can't be
  read, the line at the foot says so and the page tries again after 2, 10, 30, 60 and 120 seconds, then waits for the next
  read. A read that fails keeps what was drawn.
- **Narrow windows** (under 760 wide) draw the sidebar above the screen.

### The gallery

+ New and Explore jobs, as the iPad's `RecipeGallerySheet` (`web/src/recipes.js` `galleryRecipes`, `web/src/ui/recipes.js`
`galleryView`): every job tafs cloud's gallery lists, drawn as the Overview lists them with no taf (a chip per category,
each job led by the problem it ends, its line and its apps, on an edge in its category's colour), in a sheet over the
screen open. Every word is tafs cloud's.

- **From + New** its title is `words.title`, and "Say it in your own words" (`words.own_words`, `words.own_words_line`)
  comes first, for someone who may use Coach: it opens a new conversation in Coach with an empty box.
- **Browsing** (Explore jobs, See all jobs) its title is `words.explore`, with no own-words row: nothing is created until a
  job is handed to Coach.
- **A job** opens its sheet over the gallery. Its one button is `words.try` when browsing, else the sheet's own
  `labels.hand` (the gallery's, else `/v1/recipes`'); with neither, or for someone who may not use Coach, there's no
  button. It puts the job's words in a new conversation's box in Coach, to change or send: nothing is sent for the person.
- **A strip job** opens its sheet alone, over the screen open, with `labels.hand`.
- **Read item by item**, as the iPad: a category or job that doesn't read is left out, the rest stay.
- **Close and Escape** close the sheet on top; focus goes back to the job's row, then to the row that opened the gallery.

## Home (the Overview)

`GET /v1/home` on tafs cloud, read as the Mac's `Home` and drawn as its Overview (`web/src/home.js`,
`web/src/overview.js`, `web/src/ui/home.js`; tafs-macos `docs/overview.md`). tafs cloud counts and words everything,
and KIFF's numbers are KIFF's; the page draws them. The screens, Coach and Account are the sidebar's, so the Overview has
no buttons of its own.

| Drawn | From |
|---|---|
| The title and its line, as the iPad's (`Theme.display` 30, the line dimmed) | `home.overview.title`, `home.overview.subtitle` |
| Board 10, the iPad's Overview illustration, at an iPad's width only (`ui/illustration.js`, on the iPad's grid) | — |
| **NEEDS YOU** (amber), when anything waits | A row per call KIFF held ("Taf · what it asks", "answer by {time}"); then, when tafs cloud counts more than the held calls, `needs_you.words` with a chevron. Every row opens Needs you. |
| The labels' chips | `labels` (`{id, name, color, count, waiting}`, in Home's order) and `labels_words.all`, else `home.labels_all` |
| **Taf**: its square (colour, first letter), name, who uses it, two labels then "+N" | `color`, `name`; KIFF's grants (below); `labels` |
| **Now**, amber when tafs cloud flags the work | By `state`, as the Mac's `Home.Taf.now`: waiting "Waiting for you"; paused "Paused"; halted "Halted · resume it from Halt"; working and `unscheduled`, the work line else "Works from its chat"; working, `next_run_words`, else "Next run {time}", else "Running"; idle "Acting under KIFF"; any other "Card not active". A setup stopped partway says `finish.words`. Amber with `work.attention`. |
| **Card** | The first of `card.cards`, as the Mac's `TafCard.line`: what's left of its money total ("€800 left today of €1,000", `card.hero.left_of`), else of its calls (`card.hero.calls_left_of`), else "–". A money total whose use KIFF couldn't read, or in another unit, says nothing, never its calls in its place. The window is the app's words for a window it knows (`card.window.*`), else tafs cloud's `window_words.now`. |
| **Last result** | Below |
| The tafs being set up, under the table | `setting_up`: name, colour, `finish.words` in amber |

- **The order** is the apps' `ListOrder`: a taf waiting on the person first, then the most recent `last_run`, then tafs
  cloud's order. A chip filters the table to the tafs carrying it, in that order (filtering never reorders); pressed
  again, or a label that's gone, shows them all. "+N" shows the rest of the chips. Focus stays on the chip pressed.
- **Last result**, read while the Overview is shown, once a taf: its runs (`GET /v1/tafs/{id}/runs`), then the report of
  its newest run with a chat (`GET /v1/tafs/{id}/runs/{session}`). The report's first line without Markdown's marks;
  else why the run stopped; else "Last ran at {time}" by the list's `last_run`, else by the run; else "Nothing yet".
  Before they're read, the list's `last_run` says it. Runs that can't be read say so (`report.runs_not_loaded`).
- **Who uses it**, only for a taf the person manages (KIFF's access): KIFF's grants for its agent
  (`GET /v1/agents/{agent}/grants`), named from the account's groups (`GET /v1/groups`; the default group in the app's
  words) and people (`GET /v1/tenant/members`; their email, else KIFF's id): "Support, ana@acme.com · 4 people", the count
  held together by no-break spaces; "Not shared" with no grant; nothing until read, or when it can't be.
- A list whose tafs don't read says "Couldn't load your tafs" with **Try again**, never "No tafs yet." With no taf, see
  below.
- Words from outside the catalog (a name, a line) read by the one right-to-left rule (`chrome/src/paragraphs.js`).
- **A row opens its taf's page** (click or Return), and "Each line opens the taf." says so under the table.
- It is drawn again when the sidebar's minute read brings a new Home. Signed out, every read is forgotten.
- **Not yet:** Discard on a taf being set up (it signs, so it asks the phone: waiting on the Mac's request).

### With no taf: the jobs (`web/src/recipes.js`, `web/src/ui/recipes.js`)

Ported from the Mac's `Recipes`, `HomeRecipesView` and `RecipeSheet` (the iPad's `HomeRecipes`).

- **Read** (`GET /v1/recipes`) with each list read that has no taf, never with tafs; a read that fails keeps what was
  read. As strict as the iPad: a category or job that doesn't read, a job's `category`, `line` or `say` that isn't
  words, or a `shown` that isn't a flag fails the read. An app that doesn't read is left out, a label that isn't words is
  "". Only `proved` and `sample` are trimmed, so `say` goes in Coach's box as sent. A category's colour only when both of
  its shades are `#RRGGBB`.
- **Listed** (`home.shown`, the sheet's `labels`, a category with a job): a first taf to try (`home.first_taf`, whole,
  for someone who may use Coach: its title, line and **Set it up with Coach**); tafs cloud's line (also the sidebar's,
  under Your tafs); **Say it in your own words** (`home.own_words`, for someone who may use Coach); a chip per category in
  its colour (pressed again, every job shows); and each job led by the problem it ends (`headline`, else its title), its
  line and its apps by name, on an edge in its category's colour. A job opens its sheet: what it ends, `today`, its Card
  in zones under `labels.allows`, `holds`, `never`, where its proof run passed (`proved`), its sample, and
  `labels.hand`, for someone who may use Coach. Escape or Close closes it, and focus goes back to the job.
- **Not listed:** for someone who may use Coach, the first Home (tafs cloud's `home.words`, else "No tafs yet." and
  `onboarding.home_lead`; **Ask Coach**). For anyone else, tafs cloud's `home.words`, else the app's own line and
  `home.empty.shared`.
- **Who may use Coach**: KIFF's `use` for the Setup agent (`/v1/me/access`'s `setup`), else `members.manage` in
  `/v1/me`'s `capabilities`.
- **Handing a job to Coach**, the first taf and own words each open a new conversation in Coach, with the job's `say` in
  its box (own words: an empty box). Nothing is sent until the person sends it.
- **Not yet:** the apps' logos. The page's CSP draws images only from itself or `data:`, so a logo will be read from
  tafs cloud's `/v1/logos/` and drawn from its bytes, as Connect apps will; until then, the name alone (what the Mac
  draws when a logo is refused).
- **How tafs works** is under Ask Coach on the first Home (see "How tafs works").

## How tafs works (`web/src/onboarding.js`, `web/src/ui/onboarding.js`)

The iPad's `OnboardingCards` and `HowTafsWorksView` (docs/onboarding.md). There are four cards, in order: "Your tafs work
for you", "Coach sets it up with you", "A Card is your permission" and "Credits pay for the work". Each card has its title
and lines in the shared words, and a picture drawn with the page's own parts and the sample's words. The pictures are
Home's rows for the sample's Support replies, Late parcels and Lead follow-up; Coach's first exchange; the sample's
Card face ("Support replies · Zendesk", 28 of 40 left today, issued by you) with a held Deploys call; and Plan & usage's
balance with its meter. A picture is hidden from screen readers and takes no clicks.

- **When:** after the first sign-in on this browser, between Let's go and the first Home, once. This browser keeps that
  they were seen (`localStorage` `tafs.cards_seen`, as it keeps the language chosen). A browser that keeps nothing
  shows none rather than fail. Skip, or Get started on the last card, goes to Home.
- **Moving:** Next goes on; the arrow keys go on and back and never pass either end. Only Get started or Skip ends
  them. Focus starts on Next.
- **The Card card** says what a Card is (`onboarding.card_lead`). It says nothing of approving on this device: the
  phones' and computers' lines name Face ID, Touch ID or this computer, and a browser approves nothing.
- **How tafs works** (from the first Home, under Ask Coach, and from Account) lists the four cards, each opening the
  cards where it's chosen; Skip or Get started comes back to the page, on that card's row. Then KIFF's and tafs's
  privacy and terms pages (`onboarding.row_*`), each opening apart in the page's language where kiff.dev has it, else
  saying it's in English. Back goes where it came from.
- Nothing is sent. Not on the web: the iPad's Chrome section and the emailed code's, which say what the person can use
  on a device that pairs a Chrome or turns the code on.

## Connect apps (`web/src/apps.js`, `web/src/ui/apps.js`)

As the iPad's `ConnectAppsView`: the title at 34 with the search field beside it, and why apps connect through Coach on a
card while not searching. Yours is a table on a card (App, How it connects, Whose, Status, then the row's end), with the
account's apps first; Discover is under it, with the iPad's "make one first" line when the account has no taf yet. Each app
shows tafs cloud's name at 16 semibold over its `subtitle`; how it connects is `method` (else `how`): a key, or sign in;
whose it is and who uses it are tafs cloud's words. A connected app ends with the tick (`ic_tick`). Every other button opens
Coach with its first message written: the web has no Connect button of its own. Not listed? Ask Coach is on its own card,
only when tafs cloud says Coach can connect an app that isn't listed.

## Your brief (`web/src/brief.js`, `web/src/ui/brief.js`)

The sidebar's first screen, as the iPad's (`HomeSplitView` › `BriefView`): `GET /v1/brief?label=`, drawn when tafs cloud
serves one; without one, or one that doesn't read, Needs you, as the iPad falls back. Every word, count and order is tafs
cloud's; a heading it left out is the shared catalog's (`brief.*`).

- **Head:** its title at 34 rounded, its when line (clock, 13 soft), and the label chips (All, then each label with its
  count and an amber dot when one waits); a chip reads the brief again narrowed to it.
- **Decisions** (beside Done on a wide screen): each with its taf, Urgent and its deadline (tafs cloud's `deadline_words`),
  the question at 17, a held money call's amount as KIFF serves it (or that it couldn't be read), Coach's pick and why on
  Coach's wash, Meanwhile, the pick filled with the brand's sweep, the other answers outlined (a decline in red), and
  Later. An answer opens where it lives (`briefDestination`): a failing check its taf, a sign-in Connect apps, a held
  call or a step Needs you, where its own answer is given; nothing is approved from the brief. Later sends
  `POST /v1/brief/decisions/{id}/later` and sets the card aside once tafs cloud has moved it; an urgent one has none.
- **Done, Next move, the rest:** what got done case by case (closed green, waiting amber), the next move (Start opens
  Coach with its words for someone who may use Coach; Dismiss hides it here), Coach's chats waiting and the rest, each
  opening Needs you; the credits line under both columns.

## A taf's page (`web/src/taf.js`, `web/src/ui/taf.js`)

A taf opened from the Overview, the sidebar or Needs you opens its page, the iPad's in a browser (tafs-macos
`docs/taf.md`, `TafView` and `TafCardTab`). It has no Back: the sidebar is the way out.

- **Head:** the taf's avatar in its colour, its name, and at the right tafs cloud's state as a chip (`taf.state.*`):
  Working only while `work.status` says a run is open; between runs, tafs cloud's `work.line` ("Next run Thu 19:00"),
  else Ready; nothing while the taf needs the person.
- **Who it's shared with,** for whoever manages it (KIFF's access, `manage`): Share, then "Shared with Support and
  ana@example.com" from KIFF's grants, groups and people, never naming the person signed in ("Sharing…" until read). A
  change of who uses a taf is an approval KIFF takes from a key this browser hasn't: Share says
  `approval.device_can_not_approve_approve` and sends nothing.
- **Tabs** (`taf.section.*`, a tab list Left/Right/Home/End move through): Chat, Activity, Card and Setup, in the iPad's
  order.
- **Setup,** as the iPad's in KIFF mode (`TafDetailView.setup`), read each time the tab opens: "The job" (`setup.job`) in a
  panel with the taf's whole job, from `GET /v1/tafs` (Home's list holds only its summary); then "What it remembers"
  (`taf.memory.title`, the iPad's `MemorySummaryPanel`) from `GET /v1/tafs/{id}/setup`'s `memory`: tafs cloud's count
  ("2 notes") and its latest note in two lines. Both are reads; the web sends no `Planque-Device-Signature`, so the setup's
  connections aren't drawn yet. A read that fails says why with Try again. See all opens every note in its place
  (`GET /v1/tafs/{id}/memory?all=true`, the iPad's `MemoryPanel`): each at 15, its name from its path and its time at 12,
  then `taf.memory.explains`. **Forget** (one note per tap) asks first as the iPad does, "Forget this note?" with the note
  quoted and that it can't be undone, Cancel in focus; Forget sends `DELETE /v1/tafs/{id}/memory/{note}`, and tafs cloud's
  own check that the note is that taf's on this account is the gate. A refused one says "It wasn't forgotten." and why, and
  the note stays. **Starts when** (the iPad's `StartsWhenView`, its row a PanelLink
  with Android's clock and caret) opens in the tab with a Back to Setup, read from `GET /v1/tafs/{id}/knob`: its schedule
  (each `wakes` of kind `schedule` in tafs cloud's `words`, else "No schedule starts it." or, for a taf that works from its
  chat (`unscheduled` on `GET /v1/tafs`), "When you tell it, in its chat."), its next run (`next_run_words` from `GET /v1/tafs`, with the taf's `time_zone`),
  what it does when still working (`setting.busy`, the iPad's segmented choice, disabled), then its app events, then the
  follow-ups it set itself (`wakes` of kind `follow_up`, each with when it's due; no Remove). Its doors aren't read on the
  web: `…/doors` is outside the reviewed set. Changing
  what starts it is the approving device's, so nothing here changes it. **Results go to** (Android's plane and caret) opens
  the same way, from the same knob: "At least one place stays on.", then tafs' own places (Reply to the sender, Alert our
  phones, Email me with the account's email) as the live taf has them (`results` from `GET /v1/tafs`, else the knob's own
  that are on), then the places in connected apps (the knob's other `results`), each with the iPad's switch, shown and not
  changeable here. **Connected apps** (the iPad's `ConnectedToolsRing`, between
  Starts when and Results go to): the setup read carries this browser's planque proof (`readProof`, over planque's
  `GET /v1/accounts/{tenant}/grants` alone, the one request tafs cloud forwards it to), so tafs cloud reads its connections:
  the taf's tile in the middle, each app on the ring (one per name, the sign-in with actions first) with tafs cloud's action
  words, green while running, joined by a dashed line; then its workflow, opening to its steps. tafs cloud's CORS lets that
  header through for the web's origin on this GET alone (`extension-cors.ts`), never on another route or a write. Without
  a proof, tafs cloud's own words and Try again. **Improve in Coach** (in the job's panel, for whoever manages the taf and may
  use Coach, `mayUseCoach`, the iPad's `improveTaf`) opens a new Coach chat on it: "Improve {taf}", its line, and the iPad's three ways to start, each
  sending at once; the first message goes to `POST /v1/tafs/{id}/improve` (tafs cloud puts the taf's job, Card and latest
  calls before it), then the chat goes on in the session it names, as any other. Remove for good stays off the web: a removal is signed by the approving device.
- **Chat:** the taf's chat (below, without its own name and Back), with its Cards beside it ("Card"/"Cards", the wallet,
  and "All of the Card", which opens the Card tab). What the person typed waits while another tab is open.
- **An open trial** (`web/src/trial.js`, `web/src/ui/trial.js`; the iPad's `TrialScreen`, the Mac's `TrialBar`): read when
  the page opens (`GET /v1/tafs/{id}/trial`; an answer that doesn't read is no trial). While one is open, its bar is over
  its own chat: "Trying version n", not live; then, before its first message, tafs cloud's guide (what's new, the task to
  try it with or to give it one, that the live taf keeps working, when it ends unused, what Install and Go back do; a
  trial with no Card of its own in tafs cloud's own lines). The chat is the trial's (`…/trial/conversation`), and a
  message goes to it (`POST …/trial/messages {text}`, words only), never to the live taf. Go back and Install are signed
  (KIFF ends the trial Card with the device key; Install confirms its draft), so neither is offered here: the bar says
  where they're answered. Once the trial ends elsewhere, the live chat comes back. **Not yet:** starting a trial (signed
  on the key; Try it sits on the versions sheet, which the web doesn't have yet) and the versions line's "Trying v2 ·
  Resume".
- **The wallet:** the Cards as tafs cloud sends them with the list (`card.cards`), the chosen one in front, each behind
  it a 26px band and a shade darker; a click on a band brings that Card to the front. A Card's face: its title; the
  figure, what's left of its money ("€800", "left today of €1,000") or else of its calls, and none when KIFF couldn't say
  what was used; its first limit for each call (`card.rule.up_to_each` or `card.rule.at_most_each`, or
  `card.no_actions_short`); how many tools past one; "Issued by" You for whoever manages the taf, else the account's
  name; and Ended, Until with its day, or No end date. A Card that isn't active is faded.
- **Activity** (`web/src/activity.js`; tafs-macos `docs/taf.md`, "Activity and Setup" and "Runs"), read each time the tab
  opens, with the Cards beside it as on Chat. Every line is tafs cloud's, drawn as text:
  - What waits on the Card for want of a unit (`card_unit_exceptions`): its title, words and history.
  - **Its work** (`GET /v1/tafs/{id}/work`), shown once read, or with a health Home read:
    - its line, left out when it's the health's first reason, so it's said once;
    - its health (the work's own, else Home's), each line amber when at risk and red when failing; its fixes come with
      Coach mode and Plan & usage;
    - its oldest waiting case, amber once `late`;
    - for whoever manages it, **Answer within**: the promise, or Not set, from 1, 2, 4, 8, 24, 48 or 168 hours, sent as
      `PUT …/promise` (`{"hours": n}` or `{"hours": null}`), then the work read again;
    - its requests and skipped firings, newest first: a request's line (amber when it needs the person, red when it
      failed), what it used, and where its result went, with **Send again** for whoever manages it
      (`POST …/requests/{run}/deliveries/{place}/send`, the door's reply or the place's own key);
    - what went wrong (the read, the promise, Send again), one red line with why.
  - **Runs:** a taf that works from its chat says so. Any other says Paused (tafs cloud's `status`, never Home's state),
    else tafs cloud's next-run words, else "Next run at 14:05", else On its schedule. Then **Run now**
    (`POST …/run`, unsigned: it acts within the Card). One click sends one request, and the page keeps it by taf for the
    whole app. A run it didn't start shows tafs cloud's words, a refusal for want of credits its words, any other "The
    run didn't start" and why. A run it started reads the runs it kept again.
  - **The runs it kept** (`GET …/work/runs?limit=3`): tafs cloud's heading, each run's line, what it used and where its
    result went, with the firings that started no run in their place by time. A read that fails says why, with Try again.
  - **Its calls** (`GET …/activity?filter=`): tafs cloud's filters as pills, each asked for with its id; its calls by
    day, each a plain row (its dot by kind, title, detail, time and amount); a not-done call's next step in tafs
    cloud's words, where Reconnect opens Connect apps for whoever manages the taf and any other kind is its words alone;
    the next page once the list's end shows (`&cursor=`), an untitled first day carrying on the last, no call twice;
    and `end_words` under the last page. Calls that couldn't be read say so, with Try again.
  - **A call's sheet**, as the iPad's `SourceActivityRow`: a call whose KIFF call names its taf (`actor_id`) is one button,
    "Shows the receipt", that opens the Record's own sheet (`receiptSheet`, "A line's sheet" below) on this taf: its
    facts, KIFF's receipt read and checked in this browser for a call that has one, Copy, and Report this payment where
    tafs cloud offers it (the tafs and the Activity are read again once it's reported). Open the taf's chat closes it on
    this page's Chat tab. Escape or Done closes it, and the focus goes back to the call. A call KIFF names no taf for, or
    one that doesn't read as the Record's line, stays a plain row. The Record and the taf page share one set of the
    sheet's actions (`receiptActions` in `app.js`).
  - **Not yet:** a run opened, every run kept ("see all"), a request's own step card, and Ask Coach from a call (they
    come with Needs you's step card on the taf page, and Coach mode).
- **Card tab:** tafs cloud's words for its time zone, and in amber for a schedule kept in another; the wallet; what the
  front Card lets the taf do, as KIFF's own lines when it sent them for every Card shown, else each rule with what
  happens outside it (`card.outside_held`, `card.outside_refused`) and its limits in the shared words (held or refused
  above them, the Card's own total with its extra room apart); its totals for each item (`each_item`); "How this is
  counted", a dialog of KIFF's lines for each tool (Escape or Done closes it, and focus goes back); what's pending, for
  a live and active Card; and why its total has no currency, with Reconnect it in Coach for whoever manages it. Then,
  for whoever manages a live taf (the Mac's `TafView.halts`), its Halt row: "Halt", then "Stop it until you resume"
  while it runs, else where it stands in red; the row opens its sheet (below, "Halt").

## Halt (`web/src/halt.js`, `web/src/ui/halt.js`)

The Mac's `Halt` and `HaltView`, from the iPad's `HaltScreen`: one taf's halt, from its Card tab, or every taf's, from
the sidebar's Halt all.

- **Read:** `GET /v1/tafs/{id}/halt`, or `/v1/halt` for every taf, when its row shows and when its sheet opens. The
  account's is read with each sidebar read for whoever manages the Cards. A state that doesn't read keeps what was read;
  it never reads as Running.
- **The sheet** (a dialog; Escape or Done closes it, and focus goes back to its row): "Halt" or "Halt all", with Halt
  all's ⓘ when tafs cloud serves its sheet beside the account's halt (`sheet`: a title and each section's heading and
  text, whole or none), which opens under the title in tafs cloud's words. Then the taf's name, or "All your tafs";
  Running, Halting… or Halted; what halting does, or since when it's halted. Once it isn't running, who holds it: no run
  starts (kiff/agents), KIFF refuses its calls, the connection sends nothing (planque), each Done or Waiting, and for a
  taf held with the whole account, that it resumes with them all.
- **Halt now** ("Halt all now"): one `POST`, an empty body and no key, since it only takes authority away. Once tafs
  cloud answers, the sidebar's list is read again, then the halt read every 2 seconds while it's halting, at most 60
  times. While halting: the wait and Halt again, which asks every part again. One not taken says why: tafs cloud's
  `words`, else its `error`, else its status, or that it didn't reach it (`taf.halt.not_halted`, `_all`).
- **Resume** gives authority back, so it's signed, and the web never signs it: a halted sheet says where it's approved
  (`approval.device_can_not_approve_approve`) and sends nothing; under it, as the iPad draws it under Resume, what runs
  first once it's resumed, in tafs cloud's words (`held_line`, beside the halt), only when something waits. A taf halted
  with the whole account says nothing more.
- **Not yet:** the Mac's drawing for every taf halted (the web carries no boards yet).

## The Record (`web/src/record.js`, `web/src/recordlines.js`, `web/src/receipt.js`, `web/src/ui/record.js`, `web/src/ui/receipt.js`)

The Mac's `Record` and `RecordView`, from the iPad's: every call the person's tafs made, newest first, opened from the
sidebar's Record row.

- **Read:** `GET /v1/record?q=` (`recordPath`), then `cursor=` for the next page. A page reads whole or not at all: each
  call needs its id, `at`, kind, title, detail, time and taf (a taf with no name reads as ""), and one that doesn't read
  makes the page unreadable, never an empty Record. A group's title and calls may be missing. With no groups, every call
  is one group. tafs cloud's `hint` goes in the search box (`record.search_hint` until it's read).
- **The list:** "All tafs" and a chip for each listed taf, then All, Money moved, Stopped and Waiting, which keep the
  iPad's kinds (Money moved: an amount, done or approved; Stopped: refused, not done or revoked; Waiting: held, sending
  or unknown). Every call kept goes under the day it was made in the browser's zone, newest first, whichever group it
  came in, titled "TODAY · DEC 19", "YESTERDAY · DEC 18" or "WEDNESDAY · DEC 16" (`calendar.today_date`,
  `calendar.yesterday_date`). Under All, a day's reads of data (KIFF's `call.read_only`) fold into one line
  (`record.reads`, Show and Hide), drawn after the day's other calls once shown. A call's line: its kind's dot (done,
  approved and started green; refused, revoked and not done red; done in tafs dim; the rest amber), its taf's colour,
  "Taf · what it did · amount", its time, then its second line, and "KIFF receipt" (`receipt.kiff_receipt`) where KIFF
  says it signed one. Every line but one done in tafs is a button that opens its sheet.
- **A line's second line** (`line`, the Mac's `RecordLines`): what it acted on once named ("invoice …ABCDE"); then, for a
  held call KIFF no longer holds, "no longer waiting · nothing sent"; else, for a call with a receipt or an answer, who
  decided ("within its Card", "approved by you", "refused by an admin", by KIFF's role, never by name) and what became
  of it ("done", "nothing sent"); else tafs cloud's words. Held or not is KIFF's held list
  (`GET /v1/me/card-exceptions?status=held`, by proposal, a Card unit request left out): until it's read, or when one
  of its calls doesn't read, every held line still waits. A line is named only from the person's listed tafs' calls
  (`GET /v1/tafs/{id}/calls`), by the value whose SHA-256 is KIFF's `on_hash`; a taf whose calls can't be read keeps its
  lines unnamed.
- **More:** the next page loads once the list's end comes into view; a group already shown takes its calls at its end.
  A cursor tafs cloud refuses (409, a call made since) reads the list again from the top. With no next page, the end's
  words (`end_words`); with no call, `none_words`, else `common.nothing_yet`. A list that can't be read says so
  (`home.couldnt_load_from_kiff`, why) with Try again.
- **Search:** what's typed is searched once typing pauses for 400 ms, or at once on Enter: a word typed letter by letter
  is one search. It's trimmed and cut at 100 UTF-16 units, never inside a pair. While a search is shown it stands in for
  the list, each page's groups as tafs cloud sent them, never narrowed by the chips, with More for its next page, its
  end, and tafs cloud's words when nothing matched. A slower, older answer is dropped. An emptied box shows the list
  again at once, with nothing read. The box keeps its focus and caret through every redraw.
- **A search's hits and a case's steps** are drawn as the Mac's `RecordStepRow`: the taf's name in capitals, then the call
  as its taf's Activity draws it (title over words, time over amount) with its next step in tafs cloud's words; a taf
  the person doesn't list shows the call boxed, with no next step. In a search, what a call is about (`about ›`) opens
  its case.
- **A case** (`GET /v1/record/cases/{about}`, `readCase`): a dialog titled with what it's about, with Done (and
  Escape, which put focus back on the link that opened it). Under the title, the latest step that didn't go through, in
  red and in tafs cloud's words (`failed`). Then every step, oldest first, with no case link. A case that can't be read
  says why in tafs cloud's words. The Record never sends anything again itself: a step's retry is its next step,
  through the taf.
- **A line's sheet** (`receiptSheet`, the Mac's `ReceiptSheet`): a dialog with how it went in its kind's colour, Done
  (and Escape, which put focus back on the line), the line's title and amount, then its facts (taf, when, on, outcome,
  KIFF's why, decided by) and Open in the taf's chat for a listed taf. A search's hit or a case's step opens it too when
  KIFF's call names its taf; over a case, it opens over the case's sheet. For a line with a receipt:
  - **The receipt** is KIFF's signed read `GET /v1/receipts/{trace_id}` (`readBytes`: its bytes as KIFF wrote them, never
    re-encoded), checked in the browser as the Mac's `ReceiptCheck` (`checkReceipt`): the SHA-256 of the chain's bytes
    as written, hex, keccak-256, then the signer recovered with secp256k1 (v 0–3 or 27–30, r and s under the order, a
    high s taken). It must be the address the receipt names, then KIFF's own (`KIFF_SIGNER`); the fake's test key is
    taken only on the fake's localhost hosts. Repeated keys, an unknown algorithm, no chain and a signature that doesn't
    read each fail in the shared words (`receipt.check.*`).
  - **What happened** (KIFF's `step_words` over each signed message, else its kind) is drawn only once the receipt checks
    out and matches the line: its payment (`on_hash`), then its amount (the same number in the same unit), then its
    answer (`hold_settled`'s, "reject" for a refusal). A mismatch says which, in the failed panel.
  - **The check:** checked (with the decision and when it was issued, Show the full receipt, Copy receipt); not signed
    yet (the receipt id shown after ten minutes); doesn't check out (why); or being read, and when it can't be, why with
    Try again.
  - **Report this payment** where tafs cloud offers it (`report`, not reported yet): one click, `POST
    /v1/record/{trace_id}/report` with nothing signed (it only takes authority away); once answered the button is gone,
    the line stays reported while the Record is open, and the sidebar is read again; a failure says nothing changed.
  - **Left out:** the receipt's Chrome step pictures ("See the page before this step"). planque's read of them needs a
    device-key signature, and the browser signs nothing beyond its reads and Refuse.
- **A day's spent sum** (`spentWords`, the Mac's `Record.spent`): beside the day's heading, what the day's calls
  moved, by currency in the order first met, as "€170.60 + $20 spent" in the shared words (`record.day_spent`). Only
  calls Money moved keeps count, summed exactly (never in floating point), each at the larger number of decimals of its
  parts. A unit with no ISO 4217 digits in the shared `vectors/currency-digits.json` (a metal, the SDR) isn't money and
  isn't summed, and a sum too large to write exactly is left out rather than drawn wrong. A day that moved no money
  shows no sum.
- **Export receipts** (`exportRow`, the iPad's `ExportReceiptsRow`): under the search box, for someone who oversees or
  manages every listed taf by KIFF's access (`seesEveryTaf`; tafs cloud still decides, and its 403 says why). The button
  opens the last 7, 30 or 90 days (`record.export_last_days`), as calendar days in the account's zone, today among them
  (`exportRange`). One picked reads `GET /v1/record/receipts?from=&to=` with nothing signed, and saves two files where
  the browser saves downloads: tafs cloud's answer exactly as it came (KIFF's receipts as issued, never re-encoded) and
  its CSV, both named `receipts-<from>-to-<to>` for the range tafs cloud says it covers (`readExport`). While it's read
  the button says "Preparing receipts…" and takes no click. Then how many calls have no receipt yet
  (`record.export_missing`), or why nothing was exported (`record.export_not_exported`, in tafs cloud's words or the
  status's). The page keeps neither file.

## The Calendar (`web/src/calendar.js`, `web/src/ui/calendar.js`)

The tafs' scheduled work still to come, as the Mac's Calendar (tafs-macos docs/calendar.md, `Agenda` and `Days`): the
sidebar's Calendar item, read-only. Every word is a `calendar.*` key's or tafs cloud's.

- **The read** (`GET /v1/calendar?from=&to=`, `readCalendarPage`): the six weeks of the month card around the day shown
  (`rangeOf`), so moving within them reads nothing; a slower answer for days left behind is dropped. tafs cloud gives
  each occurrence its day, time and minute in the account's zone, and the web converts no zone. An event that doesn't
  read is left out; an answer with no list of events is unreadable (`home.couldnt_load_from_kiff`, why, Try again),
  never an empty week.
- **Today** is the date in the account's zone tafs cloud names (`todayIn`). The first read names it: if its today is
  another day than the browser's and the person hasn't moved, the screen goes there.
- **On the left, the month's card:** six weeks under the weekday names, Monday first, up to three dots in the colours of
  the tafs with work each day (`marks`), the day shown filled amber, today ringed, a day's button labelled with its
  date and how many are scheduled (`calendar.day_scheduled`). Its arrows go to the same day a month before or after,
  the month's last when it's shorter (`addMonths`).
- **On the right:** Today (quiet while today is shown), the arrows (a day, a week or a month, as the view is, labelled
  `calendar.previous_*` and `calendar.next_*`), the range's title as the Mac's `CalendarTitle` (`titleOf`: a month
  named mid-date is its `month_name`, the Month view's own title `month_title`), the day shown in the browser's date
  picker (`calendar.choose_date`), tafs cloud's line for the range ("3 to come", red when the account is halted), then
  Day / Week / Month (`calendar.view_picker`), Week first.
- **Day and Week** draw the days' columns over an hour grid, 08:00 to 18:00, wider when an event on a day shown falls
  outside (`hoursCovering`). Each hour's events are stacked in its cell: the taf's dot and name ("09:00 · Name" in Day),
  "×n" for a dense schedule folded into one event (`calendar.times`), read as `calendar.slot_at` or
  `calendar.slot_times`. A narrow week keeps a few characters of each name. **Month** draws the card larger, with each
  day's count of firings (`countOn`). With nothing on the days shown, the app's line (`calendar.nothing_*`).
- **The agenda**, under both: the days shown that hold work, each under its heading (`calendar.day_heading`, amber
  for today), each event with its time, dot, name and tafs cloud's words; tafs cloud's line when there are none.
- **An event of a taf the person lists** opens its page, as the iPad's tap does; one of a taf no longer listed opens
  nothing.

## Plan & usage (`web/src/usage.js`, `web/src/ui/usage.js`)

The sidebar's Plan & usage, as the Mac's (tafs-macos docs/usage.md, `Usage` and `KIFFUsage`), **read-only**: the web
views, the phone approves and pays. Every line is tafs cloud's or KIFF's as sent, or a Strings key's.
Each half is read on its own: one that can't be read says why (`usage.balance_not_read`, `usage.credits_not_read`) with
Read it again (`usage.read_again`), and leaves the others.

- **The balance** (`GET /v1/usage/balance`, `readBalance`): its words (red while the tafs wait), how much is used as a
  thin bar kept within 0 to 100 (green when fine, amber otherwise; no number, no bar), the detail and the warning (amber,
  or red while the tafs wait). The panel is edged by the same tone. No plan line, as on the iPad.
- **Where to buy:** for someone who manages billing (KIFF's `billing.manage`, or a KIFF that lists no capabilities),
  only when the balance's `buy` offers packs or Solo, what credits buy and "Buy Solo or credits in the tafs app on your
  phone." (`billing.credits_buy`, `billing.buy_on_phone`). Nothing is bought, raised or asked for here.
- **The credits** (`GET /v1/usage/credits`, `?period=previous`, `readCredits`): Credits, Last period and This period
  (This first), the total, each taf's line with its pace, Coach's use past what's included, what wasn't counted with why
  each wasn't (a line each), and tafs cloud's note. A row that doesn't read is left out, never the period. A slower answer
  for the period left is dropped. With `credits_panel` false (no plan and no run in either period), no credits.
- **Who bills the plan** (KIFF's `GET /v1/me/usage`, signed as every KIFF read, `readBilling`): "Billed by Apple",
  "Billed by Google Play", "Billed by KIFF" or "Managed by your company's agreement"; Manage beside Apple's, opening the
  Apple account's subscriptions; after a move from Solo to Company, which KIFF bills, the Solo still renewing with its
  date (`usage.company_billed_kiff_solo_bought`, a long date) and Cancel Solo. A billing with no source, or a date that
  doesn't read, is none; KIFF's read failing says so in one line (`billing.plan_could_not_read_kiff`).
- **Not on the web:** buying, the plans and kiff.dev's checkout, raising the limit (signed), members' requests (asking,
  withdrawing, and declining, which is signed), and a taf's runs behind its line.

## Chats

A taf's chat and Coach's, through tafs cloud's own routes, with the Chrome extension's `Coach` client imported in place
(`chrome/src/coach.js`; `web/src/chat.js`, `web/src/ui/chat.js`; tafs-macos `docs/coach.md` and `docs/taf.md`).

- **The message box** wraps and grows to six lines, then scrolls, as the Mac's composer: Return sends, Shift-Return or
  Option-Return adds a line, and a key that ends an input method's composition never sends.
- **Read:** Coach's chat is `GET /v1/setup`, then `GET /v1/tafs/{coach}/conversation`; a taf's is
  `GET /v1/tafs/{id}/conversation`. It's read again at the apps' pace (`chrome/src/coachchat.js` `pollDelay`): every 4
  seconds while it works or for a minute after a send, every 30 seconds otherwise, and not at all once the person leaves
  it.
- **Drawn:** its name, inline in the bar, on Coach mode's own wash, with no Back (the sidebar stays beside it, as in the
  iPad's split view; a taf's page draws its own head); the messages as the iPad's `ChatBubble` (the person's in the brand's
  sweep, white; Coach's and a taf's full width with no bubble, at 16), the taf's in the apps' Markdown (`chrome/src/chatmd.js`), the person's
  as written, each by the one right-to-left rule; "Working…" (`chat.working`) while it works; a turn that failed, in
  tafs cloud's words; **a taf's question** ("Needs you · a question", `coach.needs_you_question`) with its title, text
  and choices; and, in a taf's chat, "Needs you · approve" (`coach.needs_you_approve`) for a card that waits on the
  person's signature, which is answered on the phone, never here. Coach's chat draws each card instead (below).
- **A held call in a taf's chat,** where the taf made it (the thread's `items` of type `held`, placed among the messages
  by time, the thread's own first on a tie, as the Mac's `TafChatTimeline.placed`): drawn from Needs you's own list as
  the Mac's `TafChatHeldCard`, with KIFF's read of what it moves, what it is, KIFF's reason (else its outcome in the shared
  words), and "Needs you · approve". One Needs you no longer lists was answered, and draws nothing. Before Needs you's
  list is read, or when it can't be, its line alone. It's answered in Needs you, never in the chat.
- **Sent:** the message box ("Write the next message", at most 2,000 characters) sends words with a fresh
  `client_message_id`. What the person is typing (its words, the caret and focus) survives every read that draws the chat
  again; a sent message empties it. To a taf's run at work they're written to that run (`POST /v1/tafs/{id}/steer` with
  `hold: true`); otherwise they're a message (`POST /v1/tafs/{id}/messages`, Coach's always). A choice answers its
  question (`POST /v1/tafs/{id}/components/{card}/answer {answer, session}`): words, never an approval. A refusal says
  tafs cloud's words.
- **Coach not started** for the person says so (`extension.coach_not_started`). On a browser that asks its phone, it
  offers **Start** instead, as the Mac does (tafs-macos#496; `web/src/coachstart.js`):
  - `GET /v1/setup` is read as text. The first start must name no key twice anywhere (KIFF's `noRepeatedKeys`, checked on
    the text, since `JSON.parse` keeps the last of two). It must be the pair to give (`kiff.requests.v1`, a `connect` and a
    `draft`), its draft KIFF's `POST /v1/me/agent-drafts` with at least one Card in KIFF's words (a title or lines), and
    its batch `POST /v1/connections/batch` on KIFF's gateway, which KIFF's `BatchAskable` takes (each connection
    `control: true`, a JSON boolean). Anything else offers no Start.
  - **Start** reads the start again, then asks the phone (`POST /v1/me/asks`, signed by the device key with nothing asked
    of the person) for that batch alone: `{"method":"POST","url":"https://mcp.kiff.dev/v1/connections/batch","body":…}`,
    the body read from tafs cloud's text and written again with its keys in order (not its bytes: a number spelled
    another way, such as `1.0`, may come out different, and then the phone's match fails and it refuses). The phone draws it only from its own read of the same start,
    matches the asked batch to its own (JCS), adds the draft with its Cards in KIFF's words, and signs the pair.
  - While it waits: "Sent to {phone}" and **Cancel**, which withdraws it (Start again). Once it's over: its outcome, and
    **Ask again** where the shared words offer it. When the phone has signed, Coach's chat is read.
  - It needs KIFF to take a browser's asks (cloud#833).

### Coach's cards

Coach's chat draws each card where tafs cloud placed it (the thread's `items` of type `card`, `chrome/src/coach.js`
`cardsOf`, placed among the messages by time as a held call is), read and drawn as the Mac's `CoachView.card`
(`web/src/coachcards.js`, `web/src/ui/coachcards.js`; tafs-macos `Thread.Card`, `ApprovalLines`, `DriveAsk`,
`ImprovementCard`). A card is read leniently: one with no id isn't read; an answer whose `state`, `words` or `by` isn't
text is no answer; words that draw nothing are none. **Only a questions card is answered here**, as on the Mac (below):
an approval, a sign-in and a drive are the phone's, and a choice is answered by writing in the chat, which tafs cloud
takes as its answer (docs/chat.md, "Cards that wait for an answer"). Drawing them sends nothing.

| Card | Drawn |
| --- | --- |
| `steps` (the plan) | tafs cloud's `line`, else "Plan · {done} of {total}", and the step in hand with its mark; a click opens every step (done, active, failed, skipped struck through) and folds them again |
| `notice` | its title in its tone's colour, and its text |
| `result` with a taf | "Set up · {taf}", tafs cloud's words, and **See it on {taf}** (or the card's `yes`) once the account lists the taf, which opens its page; else "Setting up {name}…"; a failed outcome says why and that Coach knows; a plan needed says tafs cloud's words |
| `result` improving a taf | "New version · {taf}", its words and what changed, then the version made, "{taf}'s new version wasn't made: {why}." with Coach knowing, or "Preparing the new version…" |
| `approval` | waiting: "Needs you · approve", its title and text, and "This device can't approve…"; with its connection already connected or signed in at planque, "{vendor} is connected" or "Signed in at {vendor} · reading what it offers" in place of its text; answered: the one line it folds to (approved or declined with its title, already approved, approved with its vendor connected, or signed in to its vendor); approved only from tafs cloud's settled `answer` or its exact English, never by default, and never by planque's state alone; failed: "Didn't go through" with tafs cloud's line, or planque's words for a connection it failed or disconnected since (a decline stays one); a newer request for the same connection makes it a line of history; a note from tafs cloud (asked again, rules first) is that note alone |
| `sign_in` | waiting: "Needs you · sign in", "Sign in at {vendor}", its note, and "This device can't approve…"; answered: its words and the vendor; with no answer yet, "Signed in · {vendor}" once planque holds the sign-in or connected it, or planque's words once it failed it |
| `drive` | waiting: "Needs you · let Coach drive", the task, "Approve on your phone instead"; answered: Coach drove the app, or Not now |
| `questions` | waiting, with every question read: Coach's text, its title (else "Setup needs") and "{answered} of {total} answered", each question numbered with Coach's options and "Something else…", Send answers and Chat about this (below); with any question that doesn't read, as a `confirm`; answered: "Your answers · " and tafs cloud's words |
| `confirm`, a `result` with no taf | what it asks, in Coach's words, and "Needs you · a question" while it waits; answered: one line with what was chosen |
| a door, a dial, an app event, a phone line | "This needs a newer tafs. Open it on another device, or update the app." while it waits |
| a kind no app here knows | the same line, while it waits |

Each card that waits says so itself, so Coach's chat has no "Needs you · approve" line under the messages.

**Taking shape** (the Mac's `SetupShape` and `SetupShapePanel`): beside Coach's chat when it's 780 across or wider (a
container query), 420 wide; narrower, it's gone. It shows the taf's name (the latest hand-over's) or the plan's title,
and the plan with where each step stands: done, failed, skipped (struck through), to do, at work, or "Needs you" on the
active step while a card waits for the person (the latest ask that still waits; an approval or a sign-in only while it
needs them). With no plan shown, it lists what Coach asked and where each stands. Before anything, it says what will
show there (`billing.conversation_goes_plan_tools_being`). While it shows, the plan is the panel's, not the chat's.

**Tools** under the plan are the connections Coach's cards name (their `grant`), each once in the order they came, from
planque's list of the account's connections: the vendor as planque names it, "Connected", "Signed in" or "Waiting for
you" (amber), or "Not connected" (red) with planque's words for why; once connected, the tools the taf calls through it
by their names in KIFF; then "No taf sees your sign-ins." A connection no card names isn't shown. The vendor a card
names, its step's label and its answered line follow planque's name for it ("Stripe" for `stripe-mcp`).

**planque's list** is `GET {planque}/v1/accounts/{tenant}/grants`, signed by this browser's device key over
`planque.request.v1` with KIFF's `d=` device id (the same read proof as Download my data's), with the person's time
zone, and nothing else: no session token, no cookie (`credentials: "omit"`). planque answers it to
`https://tafs.kiff.dev` only (planque#955). It's read when a card names a connection, again when a card's answer
changes, and every 15 seconds while one it names is neither connected nor failed. A refusal leaves the cards as they
read without it, and it isn't asked again until a card changes; one that can't be reached is read with the chat's next
read. Each grant is read on its own: one the page can't read is left out, never the list. With no device id, nothing is
read. Every state comes from the cards' answers first: planque's never approves a card.

**The Card** under the plan is KIFF's draft of the taf's Cards: the latest an approval names (`draft`) that holds tools,
read with `GET /v1/me/agent-drafts/{id}` (the device key's read signature, as every KIFF read; only read: confirming a
draft is the phone's). It's "{name}'s Card" (`coach.card_of`, else `card.the_tafs_card`) with each Card's own lines from
KIFF, a line that draws nothing left out and no direction character kept; "no actions yet" with none. It's dashed, "Card
· draft · by KIFF", with "A draft until you approve it in the conversation", until KIFF says it's confirmed. Each draft
is read once, and again when its approval's answer changes; one that can't be reached is read with the chat's next
read, and a refusal is final. An approval approved with a signed draft folds to "Approved · {name}'s Card".

**Words:** the web fills `{name|possessive}` and `{name|this}` by the shared table's rule (app/strings/generate.py's
`POSSESSIVE` and `THIS`; `web/src/words.js`): "Refunds' Card", "Rae's Card", "Klaus' Card", "cet appareil".

**A questions card** is answered here as the Mac's `QuestionsCard` answers it (tafs-macos `Questions.swift`,
`web/src/questions.js`), in Coach's own chat only. Its questions are read whole: each needs an id (once) and words, and its
options a value and a label (with Coach's description under it); a card with a question that doesn't read is drawn as a
`confirm` and answered by writing. A question's answer is one of Coach's options, several on a `multi` question (sent in
Coach's order), or the person's own words under "Something else…", never both: opening it clears the picks and focuses
its field ("Your own answer to: {text}"), and a pick closes it. Send answers works once every question has an answer, and
sends `POST /v1/tafs/{coach}/components/{card}/answer {answer: {<id>: {value} | {values} | {own}}, session}` with the
session token; it grants nothing, so it isn't signed. One card is answered at a time, "Sending your answer…" while it
goes. Answered, the run goes on in the chat tafs cloud names (a new conversation becomes it) and the chat is read at
once. A card that no longer waits (409) is read again as it is; one refused for want of the AI-data consent opens tafs
cloud's consent screen, and Allow sends it again; anything else, a refusal too, says "Your answer didn't reach Setup. Tap
it again." under it, its picks kept. Chat about this puts the card away ("You're talking these questions through with
Coach." and Show them again) and moves to the message box. The picks, what was typed (its caret too) and Chat about
this stay across every read while the chat is on show.

Not yet on the web: a rules notice's Card rows and its Agree.

### The AI-data consent

Before anything a person writes reaches the model, they allow it once (`web/src/consent.js`; tafs-macos
`docs/coach.md`, "The AI-data consent"). A message tafs cloud refuses for want of it (`ai_consent_required`) opens tafs
cloud's own screen, read from `GET /v1/me/ai-consent`: its title, its lines, its Allow and Not now.

- **Allow** sends the version of the words that were read (`POST /v1/me/ai-consent {version}`), then the message. Words
  that changed since (409) show the new screen, opened fresh: Not now in focus, an earlier Tab forgotten. A person who
  leaves the chat while Allow is on its way sends nothing from the page they went to.
- **Not now** allows nothing and sends nothing more.
- **No key allows by accident:** the screen opens with Not now in focus (a read that draws the chat again keeps the
  person's focus and their Tab, so it never moves them back), so a person still typing their message answers
  nothing. A pointer's click on Allow allows; Return or Space on Allow allows only once the person has Tabbed to it
  themselves, so the keyboard alone can give it. Esc is Not now.
- **One answer at a time:** a second click on Allow while the first is on its way does nothing (an Allow that doesn't
  reach tafs cloud says so and works again; while Allow is on its way, Not now and Esc wait for its answer, which decides), and the message keeps the
  `client_message_id` it was given at Send, so tafs cloud keeps it once.
- A consent without its words is no screen: the refusal is then shown as a failure.

#### What's new

A person whose yes was given to an earlier version of the words is never refused, so they'd never see the new ones. As the
iPhone, iPad, Mac and Android apps do at launch, Home shows them what's new once it has loaded (`upgradeScreen`): when
`GET /v1/me/ai-consent` reads `given` with both `upgrade.whats_new` and `upgrade.lines`, the same screen opens over Home,
with what's new right under the title and the current version's lines below it.

- **Allow** answers the current version (`POST /v1/me/ai-consent {version}`), as above.
- **Not now** closes the screen at once, as the iPad's (`AppModel.notNowAI`), whatever tafs cloud answers or if it can't
  be reached, and gives nothing: the person is never held on it. Afterwards it tells tafs cloud
  (`POST /v1/me/ai-consent/upgrade-seen {version}`, tafs#3692, which isn't a consent), so the next load and their other
  devices don't ask again; if that doesn't reach tafs cloud, this page still doesn't ask, and the next load may.
- **Allow:** words that changed since (409) open fresh; one with nothing new any more closes it. An Allow that doesn't
  reach tafs cloud says so, and the screen stays.
- Focus and keys are the chat's: Not now in focus, no key allows by accident, and while Allow is on its way, Not now and
  Esc wait. A screen opened since (a chat, Needs you) is left alone.
- Answered on a page, it isn't asked again until the page is loaded again.

## Account

The macOS 12 app's Account page (`web/src/ui/settings.js`; tafs-macos `Sources/App/account/AccountView.swift`), in its
order, with what a browser signed in with KIFF has. Home's **Account** button opens it; **Back** goes Home.

- **Your account:** the mode ("Signed in with KIFF"), the KIFF account from KIFF's own `GET /v1/me` (signed: its
  `tenant_display_name`, else its `tenant_slug`, as the Mac's `Me`), and who signed in (the email, unless it is the
  account's own name). The account's row opens its own page, **KIFF account** (below).
- **Brand** (`web/src/ui/brandkit.js`, `web/src/brandkit.js`; the iPad's `BrandRow` and `BrandView`): shown once tafs
  cloud's `GET /v1/brand` gives its title, with the kit's name. Its page draws the account's last signed brand kit, read
  only, every label in tafs cloud's words. A kit is drawn only when it's exactly the one signed: `kit_sha256` rebuilds as
  SHA-256 of `signed_form`'s JCS form, what's drawn is exactly `signed_form`, each link's host is its signed URL's own,
  and no line holds a character `visible` would change; anything else is said to be unread. The logo is read only from
  `GET /v1/brand/logo/{hash}` at the signed hash, and drawn only when its bytes hash to it. Changing and signing a kit
  are a phone's, with Face ID: the page has no edit row.
- **View only:** while the browser asks no phone, the line Needs you uses ("This device can't approve…": a view
  session approves nothing), and **Add this computer**, the pairing under Needs you, once KIFF takes a browser's pairing
  (only against the local fake until then).
- **Language:** the one tafs's lines are in, by its own name, and the page's own list of the shipped languages. A choice
  is kept on this browser (`localStorage`, `tafs.language`: a preference, never a secret) and comes before the browser's
  own languages; the page loads again in it.
- **How tafs works:** its own page (see "How tafs works"); Back comes back to Account.
- **AI use:** tafs cloud's own words. Given: its "given" line and **Withdraw** (`DELETE /v1/me/ai-consent`), which waits
  for its answer and then reads the row again (a withdrawal tafs cloud took reads not given even if that read fails). Not given: its title opens the consent screen, as in the chat (Not now in
  focus, no key allows by accident); Allow gives it to the version read.
- **People & apps:** Connect apps.
- **Legal:** tafs's Terms and Privacy policy on kiff.dev, in the page's language where kiff.dev has it, else saying it's in
  English (`settings.legal_in_english`), each in a new tab with no opener.
- **About:** the version.
- **Sign out**, asked first as the Mac asks ("Sign out of KIFF?"), with Cancel in focus. Home no longer carries it.

### KIFF account

The iPad's `AccountView` and the Mac's `KiffAccountPage` (`web/src/account.js`, `web/src/ui/account.js`; tafs-macos
`KiffAccountView.swift`, `DownloadMyDataView.swift`): the account's name, its id (the slug, only when the name isn't it),
who is signed in, and its time zone with what uses it. **Back** goes to Account.

- **Download my data**, where tafs cloud answers `GET /v1/me/data-export` (not 404; tafs cloud's `contracts/data-export.json`):
  its title and what it carries, then its state, read leniently as every app reads it (an unknown status is none; ready
  needs an https link to a host with no user or password in it, else it reads failed).
  - **Start** is the person's own click: the browser never starts an export without it. It sends `POST /v1/me/data-export` with one proof: this browser's device key over planque's
    `GET …/export/mine` (`planque.request.v1`, with KIFF's `d=` device id), which tafs cloud forwards. That's a read: it
    approves nothing. With no device id, nothing is signed and the zip's README says planque's part is missing.
  - **An admin's download is the whole account's** (KIFF's `account.export`): other members' chats and records. A
    browser's key isn't held to the Mac's standard (any script on the page can sign with it, and a shared computer keeps
    it), so the web never signs or sends planque's `export` proof or KIFF's `kiff_signature`.
    For an admin the row says to start it from tafs on their phone, tablet or computer (`export.download_account_elsewhere`), and
    once it's ready, Save works here. A test scans `web/src` for any code that builds either.
  - **Preparing** is read again every 5 seconds while the page shows; a refusal for the session ends it, one for the
    right says why under the row and stops reading.
  - **Save** reads the state again for a fresh one-minute link, and the zip comes from that link alone, named
    `tafs-data-<day>.zip` for the day of the click that made it, in the person's zone. The browser saves it where it
    saves downloads. There's no Share (a browser has no share sheet for a file it doesn't hold).
  - Where tafs cloud doesn't offer it, the page shows no data row: the web has no Export my chats.
- **Delete account…**, in red at the bottom, apart from everything else, only when KIFF lists `account.delete` (or lists
  no capabilities). As on the Mac, a click says "This computer doesn't delete accounts…" and where to do it, and sends
  nothing. The browser never deletes.
- The time zone is shown, not changed: changing it is the phone's or a computer app's.

### Connect apps

The Mac's Connect apps page (`web/src/apps.js`, `web/src/ui/apps.js`; tafs-macos `ConnectAppsView.swift`), read from
tafs cloud's `GET /v1/connect/apps?q=`: the account's own apps (**Yours**: connected, signed in or to sign in again),
then the rest (**Discover**), each with its status in the shared words ("Sign in again", "Signed in · choose its
actions", "Connected") and who uses it in tafs cloud's words (`used_by_words`; "" says nothing). An app an operator sets
up first shows tafs cloud's line and no button.

- **Apps connect through Coach** (the page says why, over the rows while not searching): the web has no Connect button.
  Every row's button (Ask Coach, or Sign in again) opens Coach on a **new conversation**, as the other apps do, with its
  first message written ("Help me connect {app} for a taf.") in the box for the person to change or send; nothing is sent
  for them. Its first message starts a chat of its own (`new_chat`), which the page then follows; nothing polls before
  it, and an answer that names no chat leaves the live chat on show, never an empty page. "Not listed? Ask Coach" opens
  a new conversation, empty. A connected app has no button.
- **Not listed? Ask Coach** when tafs cloud says Coach can connect one by its key (`by_key`).
- **Show more apps** reads the provider's next page (`provider` and `cursor`, passed back as they came); an app already
  shown is kept once. **Search** reads `q`; a newer read wins over an older one.
- A page that doesn't read says so, with Try again.

## Needs you

The calls KIFF held for the person, as the macOS 12 app's Needs you draws them (`web/src/held.js`,
`web/src/ui/needsyou.js`; tafs-macos `docs/approvals.md`). Home's amber line and the **Needs you** button open it.

- **Home's parts, before the held calls, in the Mac's order** (`web/src/needsparts.js`; tafs-macos `NeedsYou.swift`),
  read from `GET /v1/home?can=reconnect` with the held calls: **Your step** first (`your_steps`, `web/src/yourstep.js`:
  the taf, tafs cloud's line, the taf's why in its own box, its link only as tafs cloud vouched for it (https, its host
  apart), and Done and Skip it, which read KIFF's hand-off for its version, then answer it at KIFF signed with the device
  key over `kiff.handoff.v1`; answering grants nothing, and an answered or expired one leaves the list), then Coach's
  chats waiting on the person (`coach_waiting`, with **Set aside**, which ends that chat's run and approves nothing, and
  **Set all aside** above them when tafs cloud sends its words for two or more, asked first in those words with No in
  focus; both are `POST /v1/home/coach-waiting[/{session}]/set-aside`, sent without planque's signed read, so tafs cloud
  withdraws none of the connections their cards asked for, as the Mac's does with it;
  its line and Open, which opens Coach), a taf's question waiting for a reply (`replies_waiting`: the taf, its line, the
  question in its own box, and Reply, which opens the taf's chat), a sign-in the hosted browser needs (`sign_ins`: tafs
  cloud's eyebrow, title and line, **Why?** opened in place, and **Skip this run** for one that stopped, at
  `POST /v1/tafs/{taf}/held-sign-in/skip`, or **Later** for one needed soon, at
  `POST /v1/needs-you/sign-in/{grant}/{site}/later`; and **Sign in again**, below), and an app to sign in again (`reconnects`: its title,
  line and Sign in again, which opens Connect apps). Every word is tafs cloud's; one that doesn't read whole is left
  out. "Nothing is waiting." shows only when every list is empty. Home that doesn't read leaves its parts out, never the
  held calls. Your step's answer needs KIFF's CORS for the hand-off routes (cloud#833).
- **Your turn and held sends** (`your_turns`, then `held_sends`, after a taf's questions, as the Mac lists them;
  `web/src/hands.js`; tafs-macos `YourTurn.swift`): tafs cloud's title, the taf's ask, a held send's line and "Open until
  …", with **Open** and **Not now**; a held send planque couldn't show (`send_not_shown`) has its **OK** only. One without
  its buttons, or of a kind the web doesn't draw, is left out.
  - **Open** asks planque for its live view (`POST /v1/accounts/{tenant}/grants/{grant}/hands/{hand}/view`), and a
    sign-in's **Sign in again** for its sign-in view (`…/grants/{grant}/sign-in`). The view is a one-time URL asked for
    fresh each time and opened in its own tab (made on the click, so no blocker stops it, with no opener), on planque's
    own origin only: scheme, host and port compared exactly. Any other view, or none, opens nothing: a Your turn row
    says "It changed in the meantime" and Home is read again; a sign-in says its view wasn't on the connection's own
    address. A tab the browser didn't open says so on its row. The page never draws planque's view inside itself.
  - **Not now**, and a held send's **OK**, end it (`…/hands/{hand}/decline`): nothing is kept, and the row goes.
  - A **410** means it no longer waits (done, put off or lapsed): the row goes, and Home is read again.
  - **Signed:** each call's body is `{}`, signed by this browser's device key over `planque.request.v1` (planque's base,
    the account, `POST`, the path, the body's SHA-256, the time) and sent as `Planque-Device-Signature:
    t=…,v1=…,d=<device_id>`, with the device id KIFF's `GET /v1/me` gives this browser. No device id, no Open. planque
    checks the key at KIFF as any device's; the view grants nothing, the person acts on the site themselves.
  - **Only the phone can, sometimes:** where planque wants the phone's approval key or a window (`window_required`), the
    row says "This device can't approve…", as a Mac with no window does.
  - planque answers these three routes, and their preflights, to `https://tafs.kiff.dev` only (planque#939).

- **Read:** `GET /v1/me/card-exceptions?status=held`, a signed KIFF read, again after every answer: KIFF's list is the
  truth, not the screen's. A hold that doesn't read (no id or time) is counted ("1 held call can't be shown here"), never
  dropped; a list that doesn't read says so, never "Nothing is waiting."
- **A card:** the taf, by the KIFF agent the call is for (or "A taf"); the time left, counting down every second, then
  "expired"; KIFF's amount text for a money call (`moves`, read strictly, else "KIFF couldn't read the amount."); KIFF's
  name for the call and why it's held; the taf's own words in a box of their own, drawn plain; "Nothing is sent until you
  approve." An empty list draws the iPad's: Board 6 (nothing waiting) above "Nothing is waiting." in a panel, and under it the
  browser's own hint (`needs_you.empty_hint_here`: "…it shows up here."), without the apps' lock screen, which isn't true here. The title is the iPad's (34, bold, rounded), with no Back: the
  sidebar stays beside it, as in the iPad's split view. Held calls KIFF listed that the page couldn't read are counted in
  a panel edged in amber, after the held calls. Each held call is the iPad's card (`HeldCallCard`, the design book's page 3): the
  panel's ground with an amber edge, the taf's initial and name (wrapped, never cut) with the time left, KIFF's amount at
  44 when money moves and the action under it (else the action leads at 22), the taf's own words in their box, then why
  it's held in its own amber band, every line, right above "Nothing is sent until you approve." and the answers.
- **Why it's held, as it's shown** (`vectors/held-shown.json`, table B, as every app reads it): KIFF's `reason_text` with
  its direction marks and embeddings dropped, on one line in lists (every control and U+2028/U+2029 a space) and with its
  breaks on the card (a line feed, CR LF, a lone CR, U+2028 or U+2029 one break). Words that show nothing once drawn
  (blank, or only direction marks, controls and characters that draw nothing: U+00AD, U+180E, U+200B–U+200D,
  U+2060–U+2064, U+FEFF, U+206A–U+206F, U+E0000–U+E007F) are no reason: the card draws the outcome in the shared words
  (`card.outcome.*`, "outside the Card" for none), and the hold is Refuse only. One inside real words is drawn as sent.
  `web/test/held.test.js` reads every row of the table.
- **Refuse** asks first (the hold's name, Refuse and Cancel), then the device key signs `kiff.answer.v1` (the account, the
  hold, `reject`, its accounting version, the time) in the body, and the request is signed as every KIFF write is
  (`POST /v1/me/card-exceptions/{id}/reject`). A refusal KIFF doesn't take stays on the card with KIFF's reason. A
  purchase, a held sealed fill (KIFF's answer for one signs over its browser block's hash, `browser_sha256`, and the web
  doesn't draw the block: the phone, which does, answers it), or a hold with no accounting version, is never refused from
  here. A refusal KIFF doesn't take shows KIFF's served `words`, else "Your answer wasn't taken", never a server's English.
- **Approve:** a browser that has no phone to ask says "This device can't approve. Approve on another device signed in to
  your account."

### Adding this browser with your phone

A browser signed in with KIFF is view-only and has no phone to ask: KIFF finds the phone a computer asks from the pairing
that let it in. KIFF's pairing takes `platform: "web"`, `kind: "browser"` since cloud#833 (`PAIRING_LIVE` in
`web/src/config.js`). So, as the macOS 12 app adds a view-only Mac (`web/src/pair.js`, `web/src/ui/pair.js`; tafs-macos
`docs/pairing.md`, "Adding a Mac that is already signed in"):

1. **Add this computer with your phone** (on Needs you, while the browser asks no phone) makes a **new** device key, never
   the one in use, and shows KIFF's `kiff.pair.v1` QR with it (`platform: "web"`, `kind: "browser"`,
   `key_store: "software"`, no approval key), with where to scan it on the phone, **Your code** (the 6-character check
   code, base32 of the key's SHA-256, every app's vector), this browser's name, and the wait. A code is renewed silently
   before KIFF's 5 minutes run out.
2. The page claims it every 3 seconds (`POST /v1/pair/claim` with the `kiff.pair.claim.v1` proof; `slow_down` adds 5).
   A session that asks its phone (`approval_mode: "phone"`) is taken; one that would approve here is signed out at once.
3. **The new key and session are kept first, together (a failure keeping either puts both back and signs the new
   session out); then** the old view-only session is signed out at KIFF. A pairing that
   doesn't happen, or **Cancel**, changes nothing: the old key and session stay.
4. **Only the same person on the same account:** a session for another account or another person (a phone that isn't
   theirs) is signed out at KIFF at once and the pairing fails; the browser stays as it was. A session claimed just as
   the pairing was cancelled is signed out too, never left live at KIFF.
5. **A failure says why in words:** "Your phone couldn't add this computer…" for another account's session or one that
   would approve here; otherwise `pair.failed` with KIFF's served words, else KIFF's status, or the network's own line.
   The wait reads "Waiting for your phone…".

The QR is drawn by the Chrome extension's encoder (`chrome/src/qr.js`), which goes up to version 15 at level M so a
computer's pairing code (about 320 bytes) fits; versions 11 to 15 were checked module for module against an independent
encoder.

### Asking the phone

A browser added with a phone asks that phone to sign one act (`web/src/asks.js`; tafs-macos `docs/approvals.md`, "Asking
the phone"). The phone's signature grants; the ask grants nothing, so the device key signs it with nothing asked of the
person.

- **Approve once** on a card sends `POST /v1/me/asks` with the ask `{"method":"POST","url":"https://api.kiff.dev/v1/me/card-exceptions/{id}/approve-once","body":""}`:
  no body, since the phone reads the hold itself by its id. It's offered only where KIFF says the hold can be asked
  (`askable: true`, served on every held call: held, in time, approvable once, not an install, not one only the phone
  answers such as a purchase or a sealed fill) **and** the card read whole here (the Mac's `HeldAsk.offers`: no fill in
  Chrome, no purchase, nothing sent but not read). Without KIFF's yes, no ask.
- **One ask at a time:** a click sends one ask (a second click while it's on its way, or while any ask waits, sends
  nothing), and other cards offer no Approve once until it's answered. An ask KIFF doesn't take (`ask_open`, or
  unavailable) says it didn't go through, with Ask again.
- **While it waits:** "Sent to {phone}. Approve it there." (KIFF's `phone_name`, cleaned and capped at 64), the time left
  to KIFF's end, read again every 2 seconds and for 30 seconds past the end, and **Cancel**
  (`POST /v1/me/asks/{id}/cancel`, signed, no body).
- **After:** approved, and the list is read again; declined, or no answer, with **Ask again**; ended, or no phone to ask,
  as "This device can't approve…" with no Ask again; paused, naming the phone, with no Ask again; cancelled. An ask
  still read as open past its end is no answer, never done; a status this page doesn't know waits on.

## Words and languages

Every line is the apps' own, from `app/strings/<lang>/*.json` (`web/src/words.js`). The page's language is the first one
the person prefers that ships (the tag itself, its variant, else its base language), else English. Its lines are read as
every app and the served pack read them: English, then a variant's base language (`languages.json`'s `variants`: `pt`
under `pt-BR`), then the language itself. A language shipped in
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
  connect-src 'self' https://api.kiff.dev https://cloud.tafs.kiff.dev https://planque.kiff.dev; base-uri 'none';
  form-action 'none'`, and
  `Referrer-Policy: no-referrer`, so a returned code never leaves in a Referer. At hosting the same come as response
  headers, with `frame-ancestors 'none'`, HSTS, `nosniff` and `Cross-Origin-Opener-Policy: same-origin`.
- **Hosts** (`web/src/config.js`): KIFF's `https://api.kiff.dev`, tafs cloud's `https://cloud.tafs.kiff.dev`, and
  planque's `https://planque.kiff.dev` (Your turn, Sign in again, and the list of connections Coach's cards name). Only on this machine (`localhost`,
  `127.0.0.1`) does `?fake` point them at the local fake. No other page can move them.
- Each tafs cloud request says the person's language and time zone and `X-Tafs-App: web/<version>`.

## Hosting

tafs.kiff.dev is its own origin (an S3 bucket behind CloudFront). What it serves is the package, and
nothing else (`web/scripts/package.mjs`):

```bash
node web/scripts/package.mjs web/dist   # checks, then writes the package
```

- **The layout:** `index.html`, `app.css` and `src/` at the site's root; the Chrome extension's modules the page imports,
  only those it reaches, at `chrome/src/`; the shared words at `app/strings/` (`languages.json`, and each shipped
  language's files the web loads, as they exist). From `/src/`, the page's `../../chrome/src/…` and `../../app/strings`
  resolve to those, as they do from `/web/src/` in the repository. No test, fake, script or extension file is in it.
- **Checked before it's written:** every import from `src/app.js` on, the page's own `src`/`href`, and each English word
  file the page needs, resolved as the browser would against `https://tafs.kiff.dev/`. One missing fails the package.
- **Where it writes:** the output folder is emptied first, so it may not hold the repository, and inside the repository
  only `web/dist` is taken. Links are followed first (as far as the path exists), so a link into the repository is
  refused like the repository itself. A path with `..` in it is refused, and the folder checked is the one emptied and
  written: its real path.
- **Its end to end** (`web/e2e/package.e2e.test.js`): the package served alone at a site's root signs in and draws Home
  in French, with no file missing.
- **Response headers** the site will send for the app. They replace the placeholder's CSP (`default-src 'none'; img-src
  'self'; …`), which would block the page's own script, style and calls. A response CSP and the page's meta CSP both
  apply, so the header must allow at least what the meta allows:
  - `Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:;
    connect-src 'self' https://api.kiff.dev https://cloud.tafs.kiff.dev https://planque.kiff.dev; base-uri 'none';
    form-action 'none'; frame-ancestors 'none'`
  - `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
    `Strict-Transport-Security: max-age=31536000; includeSubDomains`, `Cross-Origin-Opener-Policy: same-origin`: as the
    placeholder sends today.
  - **Content types:** `.js` as `text/javascript` (a module script refuses another type under `nosniff`), `.json` as
    `application/json`, `.css` as `text/css`, `.html` as `text/html`.
  - **Caching:** `index.html` with `Cache-Control: no-cache`, so a new version is picked up on the next load; the rest
    short (`max-age=300`, as now), since module paths carry no version.
- **The way back:** KIFF sends the person back to `https://tafs.kiff.dev/` with `?code=&state=`. The site serves
  `index.html` for `/` with any query string.
- **Publishing** is the hosting owner's step, once it's approved, from a merged `main`, never from a branch:
  1. `node web/scripts/package.mjs web/dist` on that commit (it fails, writing nothing, if a file is missing).
  2. Upload `web/dist/` to the bucket, replacing its files: each file's content type set by its extension as above,
     `index.html` with `no-cache`. A file from an earlier version that's gone from the package is deleted, so nothing
     stale stays served.
  3. Invalidate the distribution's `/*`, then read the site back: `/` answers the app's `index.html` with the headers
     above, `src/app.js` as `text/javascript`, and a sign-in reaches KIFF's page.
  4. **Rollback:** publish the previous `main` commit's package the same way.

## Accessibility

`web/e2e/a11y.e2e.test.js` walks every screen against the fake (the welcome, connected, Home, a taf's chat, Coach's,
Needs you, Refuse asked first, Add this computer) and checks what a screen reader needs: each control a person can
reach has a name, one main landmark, a heading, no `tabindex` above 0, every dialog named, and the page's language set.
The VoiceOver check on the published page follows it.

## Preview and tests

```bash
cd web && node fake/server.mjs      # then open http://127.0.0.1:8787/web/?fake
cd web && node --test test/*.test.js
cd web && node --test e2e/*.e2e.test.js   # Playwright's Chromium
```

- **The fake** (`web/fake/server.mjs`) serves the repository's files the page reads and stands in for KIFF and tafs cloud
  on this machine, reaching nothing. Its chats are Coach's from `contracts/coach-conversation.json` and a taf's with a
  question; its AI-data consent answers from `contracts/ai-consent.json`. Its sign-in page goes back with a code bound to the trip. Its token route checks
  PKCE, the way back, the client, the Terms version and a view-only `web` device, as KIFF does. Its `/v1/me` checks the
  read's signature against the key the sign-in sent. Its Home answers from `contracts/home*.json`; a taf's runs and report from `contracts/taf-runs.json` and
  `taf-run-report.json`; KIFF's groups, members and grants (signed) from its state; `/v1/recipes` from
  `contracts/recipes-home.json` with the jobs of the iPad's gallery sample (the contract leaves them out). For the sidebar, its
  `/v1/me/access` (signed) answers `state.access`, its gallery the iPad's `ios/Tafs/Samples/gallery.json`, and its
  balance `state.balance` (no plan line by default); a test sets either of the last two to null for a tafs cloud
  without it.
- **Security rows** (`web/test/security.test.js`, read against `web/src` itself):
  - what the signer takes and refuses, and that it throws on an approve body or route;
  - one `crypto.subtle.sign` in `web/src`, with no WebAuthn call, and the files that sign pinned;
  - no `innerHTML`, `document.write`, `eval` or the like, and Coach's cards and a Card's lines drawn with no direction
    mark (`visible`; a card's text keeps its line breaks);
  - no cookie;
  - the page's CSP, with connect-src exactly the three hosts;
  - the hosts, with tafs cloud's as `app/hosts.json` pins it, and every other address in `web/src` a link.

  m1's Sign out row checks there's still no cookie and that the session is gone from IndexedDB.
- **Unit tests** (`web/test/`): the signed request against KIFF's worked example, a planted body that fails it, and a key
  that can't be exported; the trip, the authorize address, the way back taken once and only with its state, the token
  request's fields, a non-view session signed out, and KIFF's refusals; Home from every whole `contracts/home*.json`,
  Now for every state, what went wrong, and the order; the language, values and plural forms, and every key in every
  shipped language; the hosts, the session's watch, path escaping, a refusal's words, the browser's name and the legal
  links; a chat send's kind, its id, the client's bearer and language, a browser's `fetch` reaching it bound, and the
  consent's screen from its contract; the sidebar's readers (relevant now, access, setting up, the gallery from the
  iPad's sample, the plan line, the held rows and their lines, KIFF's outcome words, Account's line); the Overview's
  (money as each language writes it, the Card's line from `home.json` and every fallback, Last result from the runs and
  report contracts, labels and their filter, who uses a taf); a taf's page (`taf.test.js`: the head for every state, the
  issuer, Rae's Card from `home.json`, each rule's summary held and refused, extra room and a count of 0, the figure and
  its fallbacks, KIFF's lines grouped, how it's counted, pending, the wallet's order and shade, who it's shared with); a
  halt (`halt.test.js`: its path, its read and a state that doesn't read, Halt all's sheet whole or none, the headline
  and what halting does, where Halt all shows, why a halt wasn't taken, the follow); a trial (`trial.test.js`: its read,
  none and one that doesn't read, one with no Card of its own, the guide); the Record (`record.test.js`: a page whole or
  not at all, what may be missing, groups shown and joined, the filters and the taf chip, days in the zone with reads
  apart, the day's title, the search cut and its cursor; `recordlines.test.js`: a line's second line as the Mac's, in
  every shipped language, no longer waiting, a line named only by KIFF's hash, the sheet's facts, KIFF's held list;
  `receipt.test.js`: keccak-256, a signed receipt checked, changed, unsigned or unreadable, the v cases, the steps with
  KIFF's step words, and the payment, amount and answer held against what KIFF signed); an id that is a step up refused, in the web and in Chrome's
  Coach, and no `encodeURIComponent` in `web/src` but in a query's value (`small.test.js`, `chrome/test/coach.test.js`); the jobs (the contract with the iPad's jobs, the strict
  read, the category picked, who may use Coach).
- **End to end** (`web/e2e/`, Chromium against the fake): signing in and coming back view-only, with the code gone from
  the address and the token request's device fields checked; Home with its taf; a reload that stays signed in; a
  session KIFF ended; Terms that changed; a session that could approve, signed out; a stranger's return redeeming
  nothing; Sign out, with the next sign-in under a new key; French; Arabic mirrored; words that can't be read; a Home
  row opening its taf's page on its chat, its question answered by a choice, a message sent and the Overview again;
  a taf's page (`taf.e2e.test.js`: the head with no Back, the share line and Share's line, the Card beside the chat, the
  Card tab's rule, tabs by the keyboard, typed words kept, two Cards with a band clicked to the front, KIFF's lines,
  "How this is counted" and its focus, a Card's words drawn as text, a held call where the taf made it, gone once
  answered and its line alone with Needs you unread, and a taf shared with the person); a taf's Activity
  (`activity.e2e.test.js`: its work said once, the oldest case, Answer within set and cleared, Send again, its runs and
  the runs it kept, its calls by day with a filter, Run now's words, refusal and a run started, the next page as the
  list's end shows, a call's words drawn as text, Reconnect opening Connect apps, nothing sent to KIFF, and what couldn't
  be read with Try again); Halt (`halt.e2e.test.js`: a taf's row on its Card tab, Halt now with an empty body and no
  key, Halting… then Halted with every part and when, where to resume with nothing to send and what runs first, Escape back to its row;
  Halt all in the sidebar with its ⓘ in tafs cloud's words and its row in red; a halt not taken in tafs cloud's words;
  no Halt all for someone who doesn't manage the Cards); an open trial (`trial.e2e.test.js`: its bar over its own
  chat, the guide until its first message, a message to the trial only, neither Go back nor Install, nothing signed, the
  live chat once it ends, and no bar without one); the Record (`record.e2e.test.js`: the sidebar's row, days newest
  first, a day's reads folded and shown, a call's line, the filters, a chip per listed taf, the end's words; the next
  page as the end shows and a refused cursor read again from the top; a search once typing pauses with the box keeping
  its focus, More, Enter, nothing found in tafs cloud's words and the list again; a slower search dropped; a Record
  that can't be read, then Try again; a hit as its taf's Activity draws it, its case oldest first with the failed step
  first, focus kept in it and back on its link, and a case not found in tafs cloud's words; a line's sheet with KIFF's
  receipt checked in the browser and KIFF's words drawn as text, a receipt changed, not signed yet or not read then
  Try again, Report this payment unsigned with its failure and its done, no longer waiting, and a line named); Coach's chat from its contract;
  the AI-data consent's Allow (the version read, then the message; Return answers nothing) and Not now; the sidebar
  (`shell.e2e.test.js`: the screens and Needs you's count, the held rows, own and shared tafs, Account's line, each row
  opening its screen beside it and marked, + New, Home unreadable then read on the page's own retry, sign-out taking it
  away, nothing of the last person's drawn for the next, and a taf's name and a call's words drawn as text); the Overview
  (`overview.e2e.test.js`: the four columns, NEEDS YOU's rows opening Needs you, the chips filtering, runs that can't be
  read, no who-uses line for a taf the person doesn't manage); with no taf (`notaf.e2e.test.js`: the jobs, the chips, a
  job's sheet and its words in Coach's box, someone who may not use Coach, the first Home and the empty line); and no
  console error, CSP refusals included.
- CI: `.github/workflows/web.yml`, on any change to `web/`, the `chrome/src` modules it imports, `app/strings`,
  `contracts/**` or the iPad's `ios/Tafs/Samples/gallery.json`.
