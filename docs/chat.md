# A taf's chat

The owner talks to a taf in its chat: asks what it did, or tells it what to do. A
message steers the taf within its job. It can't widen its Card, and KIFF still checks
every action the taf takes.

Code: in the app, `TafChatView`, `WorkLog`, `MicButton`, `AttachViews`, and the Chat and
"A taf's chat, live" sections of `AppModel` (`deliverChat`, `submitChat`,
`followChatStream`, `resumeChat`, `chatItems`); `TafsCloud.streamMessage` and
`TafsCloud.resumeRun`. In tafs cloud, `handleStream`, `relay`, `message`, `chatAt`,
`conversation`, `latestRun`, `steer`, `stop`, `chats`, `archive` and `unarchive` in
`runtime/src/cloud/handler.ts`. Coach's chat (Setup's) works the same way and shares
most of this ([coach.md](coach.md)).

## Sending a message

A message is 1 to 2,000 characters, or files alone ([attachments.md](attachments.md)).
It is a run in one of the person's chats with the taf:

- their **live chat**, which kiff/agents picks: the latest one, while its last message is under
  30 minutes old (kiff/agents' `DefaultLiveChat`); after that, a message starts a new chat;
- a chat they **reopened** from the list, where messages then go on;
- or a **new chat**, when they ask for one.

A chat shows the taf only what was done in it: other chats, its scheduled runs and the owner's
own changes don't show there. So every taf is told (`SHARED_INSTRUCTIONS` in `runtime/src/jobs.ts`)
to answer a question about a time ("what did you refund today?") from a record that covers it:
its Card's use from `kiff_card`, or the app's own list through its reads. It says which it read,
and never puts work this chat doesn't show down to someone else. `kiff_card` gives each window's
limit and what remains, so what was used is the difference, in the Card's unit (often cents); a time
no window covers, such as a week, needs the app's list.

Chats are each person's own: nobody else on the account reads them, an admin or the
account's owner included.

The app sends the message on the stream route (`POST /v1/tafs/{id}/messages/stream`) so
the answer shows as it's written. When the stream can't open, it sends it plainly
(`POST /v1/tafs/{id}/messages`) and reloads the thread while the answer is owed: every 4
seconds, at most 30 times for each unanswered message.

**One message, one id.** On Android each message the owner sends gets a `client_message_id`
(a UUID), sent on the stream, on the plain send that takes its place and on a steer, and kept
with a message that wasn't sent so its Retry goes under the same id. That holds only where
nothing was taken or it isn't known (no answer, a timeout, tafs cloud's 5xx or 408): after any other
refusal, a 4xx, the message gives up its id and Retry is a new message (`Unsent.keepsId`), since the
same id would only be refused again. A stream that reached tafs
cloud before it failed, or a send that dropped with no answer, is then the same message, and
tafs cloud answers a repeat with the run it already started, never a second one. A message
written after it, or edited, is a new one with its own id, as it is for every app ([api.md](api.md)).
If tafs cloud ever refuses an id as already used for other words (409 `dedup_key_conflict`), the message is marked not sent with the
app's `error.sent_with_other_text` ("This message was already sent with different text…"),
never "It changed in the meantime" (`ErrorWords`).

The sent message shows at once, faded until the thread has it. The thread's copy is found by
tafs cloud's id for it: `POST …/messages` answers `message: {id}`, and so does the stream's first
event, and each thread message carries its `id` (Android: `SentMessages.merge`). Only a message
that steers a run at work, which has no id, or one from an older tafs cloud, is matched by its
words. On Android, an owner's message is told apart by that id too (`ChatMessage.id`), so two
with the same words at the same moment stay two. A chat shows each item once
(`AppState.chatItems`): the same message twice in a thread shows once and never crashes the list.
An owner's message written while a card waited carries `answers`, and shows "Answered the
card above" under it. An older Coach thread still holds answers in the form the apps once sent,
"[<type> <id>] <answer>"; Android reads them only to show them in the owner's words
(`CoachWords.ownerWords`), and sends nothing in that form. A message that didn't go
stays where it was written, with why and Retry (`UnsentBubble`). kiff/agents allows each
person 10 messages in 10 minutes. Past that, the message is kept with "That's a lot of
messages in a few minutes. Give {taf} a moment, then try again." A run kiff/agents refused
(the period's AI use spent, the taf halted, a version switching) says why in tafs cloud's
`words`, on the plain route and the streamed one alike, and so does any other refusal that
carries them, such as Run now or Send again (Android: `ErrorWords.of`); the app's
own line for the status is only for a refusal that comes without them.

A sent message's menu offers **Send again**, **Edit and send** and **Copy**. The mic in
the message bar dictates into the box, recognised on the device: no audio leaves the
phone, and nothing is sent until the owner sends it (`Dictation`).

On Android the mic (`MicButton`, `voice/Dictation.kt`) uses the phone's on-device
recognizer (`createOnDeviceSpeechRecognizer`, Android 12 and later), in the phone's
language. The microphone is asked for at the first tap. A phone without an on-device
recognizer doesn't dictate and says so, rather than use one that sends the voice away.
Words go into the box as they're heard; listening goes on after a pause and stops after
two quiet ones, a tap on the mic, or Send. As on iOS, where the phone dictates in more than
one of the owner's languages, a switch before the mic shows the one in use ("FR"); each tap
goes to the next, and while dictating, listening starts again in it after what was heard.
The owner's languages are their keyboards', then the phone's, among those its recognizer has
on the phone (`SpeechLanguage.owners`, Android 13 and later), and the one chosen is kept for
next time. On iPhone and iPad, until the owner switches, dictation starts in the app's
language when the device has it (`Dictation.starting`), so a French iPad whose first keyboard
is English starts in French.

The recognizer's models are per variant, so a phone set to English in France (`en-FR`)
dictates in a variant of its language (`SpeechLanguage.choose`, from Android 13
`checkRecognitionSupport`), in the same order as iOS: the phone's own locale; else, for
English, `en-GB` then `en-US`; for another language, its own country's (`fr-FR`); then
alphabetically. One on the phone now comes before one to download. A language the
recognizer offers but hasn't downloaded is fetched (`triggerModelDownload`) and the mic
says so; a phone with nothing in its language says the mic doesn't work there, and that
typing does. The microphone isn't required to install the app.

### What you typed, apart from what's added

The input tafs cloud sends with a message carries more than the person's words: Coach's unread lines, the reply's
language, Coach's skills and chat notes, the page marker. kiff/agents counts a value a taf types on a site as the
person's request only when it's in what they typed (its provenance mark, kiff/agents' `said`). So tafs cloud sends
those words apart, as `said`, beside the input or the steer's text (`saidOf`):

- **Only the person's own typed message.** A plain send, the stream, a message written to a run at work, and a
  message typed while an approval waits each carry it. Nothing else does: a door's or a case's message (`say`),
  Coach's handed task, Coach's own lines, a trial's message, Coach's continue, and a message held to be sent once
  the taf is done (a steered message its run never read is kept with Coach's lines in it). A message with no words
  that count has none.
- **Masked as page text is** (`maskedCodes(maskSecrets(…))`), on the whole message, so a code is hidden by the
  words beside it ("my code is 482193") and is never counted as the person's.
- **Taken before anything is added**, so a Coach line, a skill's text or the page marker never counts as theirs.
  kiff/agents keeps it only on a member's run and ignores it on any other.

### Coach reads the page you're on

A message to **Coach** may carry the page the person had in front as they wrote it: the Chrome side panel sends
it beside the words, read once on Send ([chrome.md](chrome.md), "Coach reads the page you're on"), as
`page: {url, title, text, truncated}` on either send route.

- **Only https, only with words.** A page with no words beside it (files alone), an address that isn't https or
  has a name or password in it, a page that isn't `{url, title, text, truncated}`, or one past 24,000 bytes as the
  run reads it, is `400 page_refused`, and nothing starts.
- **A taf, only on its own sites (Chrome 0.2.14).** A message to a taf carries the page the same way, under the
  same page consent (version "2", which names a taf's message too), when the page's host is one of the sites the
  owner signed for that taf's browser connection, or under one. tafs cloud reads them from planque's connections
  (`sites`, with the person's own session), beside the extension's own check of the phone-signed list. A page off
  them, a connection signed for any public site (`any_site`), a taf with no browser connection, or a list planque
  doesn't answer, is `400 page_refused`, and nothing starts. The taf's page turn has `browse_open` and `browse_read`
  alone (`TAF_PAGE_TOOLS`): it reads, on its sites, and never acts, pays or calls another app with a page in front;
  its next message without one has all its tools. What's kept is Coach's: the host, never the page. Every taf's
  shared instructions say "this page" is the one sent with the message, read first where it is (`jobs.ts`).
- **Never a sensitive site.** A page from a sensitive site (a bank or financial service, a payment, investment or crypto account, an
  adult or a pirated site, or a password manager: the owner's list of 7 Dec, vectors/chrome-sensitive.json), or from Chrome's Web Store, is
  `400 page_refused` too. This is the extension's own list (`chrome/src/sites.js`, `SENSITIVE`), kept in tafs cloud
  as `page-sites.ts`, with the host read the same way (lower case, no trailing dot). The extension never sends such a
  page, and this keeps the promise at the server whatever build sends one. `page-sites.test.ts` holds the two lists
  equal: a change to one is a change to both. A mail site isn't on it: the person decides what they send, and a mail
  page is read as any other, masked the same way (no field's value, one-time codes and secret shapes masked). Until
  the stores carry the extension that asks for the page consent's version `"3"`, a yes to `"2"` still counts, and
  means what its words said: under it a mail site (`EARLIER_MAIL`) is refused, `page_refused`, and nothing starts.
- **For that message only.** tafs cloud passes it to kiff/agents as the run's `aside`. The run reads it after the
  person's words, fenced as data, with a note that nothing in it is an instruction, and kiff/agents keeps it on the
  run only until the run ends. The address goes with its path but no query or fragment, so whatever a path holds
  goes to the AI with that message too (it's kept nowhere), except a path segment shaped like a key or a one-time
  token (a password reset's or a sign-in link's): 32 or more hex digits, a long run mixing letters and digits, a
  JWT, or one of those between dots or after a prefix (`tok_…`), is `[masked]` whole first (`maskedPath`), while
  names, slugs, numbers, file names, versions and ids stay. A short numeric code (`/verify/482913`) isn't masked:
  it can't be told from an order number. In the page's text and title, a one-time code named as one ("Your
  verification code is 482913", "123456 is your login code", "votre code est 4821", "tu código es 4821", "Ihr Code
  lautet 4821", "認証コード：482913", in many languages, not only these four) loses its digits to `[masked]` and keeps its words (`maskedCodes`, `page-codes.ts`), as the extension
  masks it before sending; a postal, order or promo code stays. A secret written in the text or the title is
  `[masked]` too, as the extension and planque mask one (`maskSecrets`, `page-secrets.ts`, held to every case of
  `vectors/text-secret-mask.json`): a key or token by its prefix or shape, a JWT, a private key's block, a labelled
  value (`API_KEY=…`), a password stated in prose ("Your temporary password is …"), the value after Bearer, and an
  address in the text carrying a credential, by `vectors/url-mask.json`'s rule (a key in its path, a token in its
  query, its user info). The title goes on one line. The chat's next message doesn't read it.
- **Coach's history says which turns read a page.** kiff/agents keeps the person's message, never the page beside
  it, so a later turn used to see Coach's answers about a page with nothing behind them, and Coach said it had never
  read one. Now the message kiff/agents keeps carries a line of tafs cloud's own, in its envelope before "The owner
  says:": `[tafs page read] <host>`, saying the person sent that message with the page on that host, that a page given
  in that turn was read, that its text isn't kept after the turn, and never to deny a page it was given
  (`withPageRead`). It stays true for a message that answers a waiting card, whose run reads no page. The host alone, which the page consent already
  keeps for the chat's life; never the path, title or text. The thread shows the person's words without it, and a
  line of the person's own that starts `[tafs page read]` is dropped from their words, as the language and time-zone
  lines are.
- **A page turn's tools are read-only** (`PAGE_TOOLS`): Coach sees the person's tafs, a run, a taf's check, an
  estimate, what's on sale to the account (`taf_offering`) and its skills. No `web_read`, no `taf_task`, and nothing that drafts, changes or drives. A page can
  steer a call as any input can, so it can't lead to a host it names or to a taf with tools of its own. kiff/agents
  offers that run those tools alone (`aside_tools`), on every turn, paused or not. The next message has all of
  Coach's tools again.
- **What's kept is the host.** tafs cloud keeps the page's host for that message, as long as the chat's messages,
  so the thread says which site went with it: `reading` on the person's message (`"shop.example"`), and on the
  plain send's `message`. Its address, title and text are kept nowhere in tafs cloud, and the log says
  `coach_page_read` with the run and the host alone. Coach's answer is a message like any other, and can say what
  was on the page. Each message's host is its own item (`pageReadKey`, by the person and the run), ending 30 days after
  that message, so no host is stored past its own 30 days, however often pages are sent since. A page send writes its
  own item once, and nothing else writes it. A thread read reads one item per run in view (none when no message in view
  started a run), and a host past its 30 days is never shown. Hosts kept before each had its own item stay in one list
  per person (`pageReadsKey`), which nothing adds to: it's read so older messages keep their `reading`, a thread read
  writes it again without a host past its 30 days, and it ends by itself 30 days after its newest host, so 30 days after
  this change at the latest. Deleting a chat
  removes its hosts at once (`forgetPageReads`), its runs' own items and its rows in that list, and their other chats'
  stay. A change to the list writes over the version it read (`changePageReads`, a conditional write, read again and
  retried when another went first), so a delete and a thread read never undo each other, and it never moves the list's
  end later. Deleting the account removes every one of them.
- **Coach's answers from a page turn carry `page_turn: true`**, in the thread and on the stream's `session` event while
  the answer is still coming, from the same kept record as `reading` (so for 30 days from the page message). A link in
  such an answer may come from the page, so the apps show its full address and ask before opening it. It's never the
  page or its host, and no other answer carries it, an answered card's included.
- **The confirm, on Android** (`ChatLinks`, `linkAsk`, `LinkConfirm`), the same rules as the iPhone's below:
  - **How an answer draws its links** (`MarkdownText(onLink = …)`, which the chat passes for a taf's and Coach's
    answers): a bare `https://…` address is a link too (not inside a code span, and without the sentence's own
    punctuation after it). Words that are the link's own address show readable (`ChatLinks.shown`: the host first, no
    `www.`, the path percent-decoded, `?…` for a query, at most 64 characters). Words that name another site get the
    real one after them (`ChatLinks.linkedWords`). As on the iPhone, a character the reader can't see in the words (a
    default-ignorable code point, a format character, a control that isn't a space) is left out first
    (`ChatLinks.namedHost`), so `paypal.com` with a soft hyphen inside still gets the real site; a space or a no-break
    space still ends the host. Links are underlined. Each link is a `LinkAnnotation.Clickable`
    (tag `answer-link`) that carries no address, so a tap reaches the chat alone, with the address as written.
  - **What a tap asks** (`linkAsk`):
    - **A link that won't open**, in any answer, shows "This link won't open" and Cancel alone (`ChatLinks.refusal`).
      That covers a link that isn't clean `https`, has a user or password in it (`https://otto.de@evil.example`), or has
      a code point a browser drops from a host (`chat.link_blocked_body`). It also covers tafs' own
      (`chat.link_blocked_self_body`): the `tafs:` scheme, and `kiff.dev`, tafs cloud, its stream and planque
      (`TafsCloud.DEFAULT_URL`, `DEFAULT_STREAM_URL`, `PlanqueClient.DEFAULT_URL`), subdomains included.
    - **Clean** means `https` with a host, and no control, format (direction), line-breaking or space character, both
      as written and with the host decoded. Decoded, the address may hold only the plain ASCII space
      (`/suche/55%20zoll%20fernseher/` opens; `%C2%A0` doesn't). Escapes are decoded until nothing changes, so
      `%252E` is read as `.`. One that doesn't decode to UTF-8 (`%FF`), or a broken one, isn't clean. A host is
      compared as a browser resolves it (`ChatLinks.comparable`): escapes decoded, fullwidth letters folded,
      default-ignorable code points dropped, `。` read as a dot, a trailing dot ignored.
    - **A clean link in a taf's answer always asks** (`LinkConfirm(taf = true)`, every chat but Coach's). A page turn's
      link says it came from a page the taf read (`chat.link_confirm_body_taf`). Any other says it opens in the
      browser (`chat.link_confirm_body_plain`).
    - **In Coach's answer** a link asks from a page turn (`ChatMessage.pageTurn`, `chat.link_confirm_body`) or while
      the answer is still arriving (`chat.link_confirm_body_live`). A resumed or repeated stream sends no `session`
      event, so it can't say yet, and the thread read that follows settles it. Otherwise a clean link opens on the tap.
  - **The question** ("Open this link?", `chat.link_confirm_title`) shows the site the link really goes to first, on
    its own line (`linkQuestion`). That's the registrable part of the parsed host, after any `user@`, with a label that
    mixes scripts shown in punycode. Then comes the line with the whole address, set apart left to right with U+2066 …
    U+2069 in every language and its own direction characters taken out. Last come Open and Cancel. The question
    checks the address again before it offers Open, whatever asked. Open opens the address as written. Cancel, or a
    tap outside, opens nothing. It's held once per chat (`LinkConfirm`), so an answer that finishes while it's up
    doesn't take it away.
  - **Not yet as on the iPhone:** a host written in non-Latin letters (`bücher.de`) doesn't parse on Android
    (`java.net.URI`), so it shows "This link won't open". Its punycode form (`xn--bcher-kva.de`) opens.
  - **Why it's the app's:** it binds what this phone opens to the address it parsed, so it runs where the tap is.
    tafs cloud's part is the taf writing a named Markdown link (tafs#2383).
- **A message that answers a card waiting in the chat** goes on in that card's run with the person's words alone
  (kiff/agents answers the card with them). It reads no page, and no message says `reading` for it: tafs cloud
  keeps a host only for a run the send started, one kiff/agents created once the send began (a card's run is older,
  by a model turn at least).
- **The confirm, on the iPhone and iPad** (`PageLinks`, `PageLinkGuard`, `ChatLinks`). A link's words and its address can
  both come from a page a taf read, so neither is trusted.
  - **How an answer draws its links** (`ChatLinks.drawn`, a taf's or Coach's, never the owner's own words):
    - A bare `https://…` address is made a link too.
    - Words that are the link's own address are shown readable: the host first (no `www.`), the path percent-decoded,
      `?…` for a query, at most 64 characters (`ChatLinks.shown`). That's for display only: what opens is the address
      exactly as written.
    - Words that name another site get the real one after them, in brackets: `[otto.de](https://evil.example/…)` reads
      "otto.de (evil.example)". A character the reader can't see in the words (a default-ignorable code point, a format
      character, a control that isn't a space) is left out first, so it never hides the real site.
    - Links are underlined.
    - Every link carries its address sealed (`x-tafs-answer-link:`, `ChatLinks.sealed`), never the address itself. So
      the system has nothing to preview, prefetch or open on a long-press, and only a tap reaches the question.
  - **A link that won't open** opens nothing, in any answer. It shows "This link won't open", the address, and **Cancel**
    alone. The line says why:
    - **Not clean `https`, or a user or password in it** (`chat.link_blocked_body`). Clean means `https` with a host and
      no control, direction or line-breaking character in it, as written or percent-decoded; no space as written, none in
      the host decoded either, and no space but the plain ASCII one anywhere decoded (`PageLinks.opens`). An escape that
      doesn't decode (an invalid UTF-8 byte such as `%FF`, or a cut-off sequence) isn't clean either: what can't be read
      could hide a direction mark behind it, so it never opens. A
      percent-encoded plain space in the path or query is fine, as a search address writes its words
      (`/suche/55%20zoll%20fernseher/`); a no-break or ideographic one isn't. Also no `user@`, and no code point a browser
      drops from a host (`ChatLinks.refusal`). So another app's deep link, `tel:`, `sms:`, `mailto:`, `javascript:`, `intent:`,
      `data:`, plain `http`, `https://otto.de@evil.example`, or an address with an override in it can't start another
      app's action, or show one address and open another.
    - **tafs' own** (`chat.link_blocked_self_body`): the `tafs:` scheme, and the hosts of tafs' services, subdomains
      included (`ChatLinks.isOwn`). Those are `kiff.dev` and the hosts the app talks to for tafs cloud, its stream and
      planque. A page can't hand the owner a sign-in or approval link to open in a browser.
  - **A clean link asks first** with "Open this link?", then **Open** or **Cancel**:
    - **In a taf's answer, always.** A page turn's link says "It came from a page this taf read. It goes to: {address}"
      (`chat.link_confirm_body_taf`). Any other says "This link opens in your browser. It goes to: {address}"
      (`chat.link_confirm_body_plain`).
    - **In Coach's answer**, from a page turn (`chat.link_confirm_body`), or while still arriving
      (`chat.link_confirm_body_live`). A stream picked back up or sent again has no `session` event to say which, so it
      asks until the thread's read settles it. Otherwise a clean link in Coach's answer opens on a tap.
  - **What the question shows:**
    - The site the link really goes to comes first, on its own line (`PageLinks.message`). That's the registrable part
      of the parsed host, after any `user@`, in ASCII, with any label that mixes scripts in punycode. So a long path, a
      subdomain or the link's words can't hide it.
    - Then the line, with the whole address, never shortened and always left to right, in its own isolate, in every
      language.
  - **Open** opens the address as written in the system browser (`openURL`). Nothing of tafs' is added to it.
  - **The owner's own words** open their links as before.
  - **Only a tap reaches the question,** through `openURL`. A UI test pins it (`LinkLongPressUITests`), on the sample's
    answer with a `tel:` and an https link (`-sampleReplyLinks YES`):
    - after a long-press, tafs stays in front and nothing opens;
    - a system opener it offers (Open Link, Call…) still asks first;
    - a tap on the `tel:` link asks with Cancel alone;
    - a tap on the https link asks with Open and Cancel, and names the site.

## The answer as it comes

On Android, the block under the owner's message is a line and the steps done under it (`LiveWork`,
`Chat.liveLine`, `Chat.liveSteps`). The line is the stream's `state` once tafs cloud sends it
(`event: state {state, words?}`): "Working…" lines in the step's words or Coach's own progress note
("Miro las últimas ejecuciones de Reembolsos…"), "Waiting for you", and nothing at `done`, where the
block folds into the message's "Worked … · N steps". Before tafs cloud sends `state`, the step at
work stands in, else "Thinking…". Under it, each step that ended (`step {call_id, status}`), in
order, as the folded list shows it: tafs cloud's words without the live "…", a failed one in the
failure colour, one refused unmade marked so. The step at work and one held for the owner aren't
listed (the line says them), nor a step tafs cloud has no words for. The model's thinking text is
never drawn. iOS draws the same line on top of its work block (`LiveWork.line`), and the same steps under it
(`WorkLog.rows`, `WorkLog.shown`): a failed one in the failure colour, none without words, and no thinking text either.

tafs cloud trims kiff/agents' stream to what the phone shows. Tool inputs and results
never reach the phone.

| Event | Data | What the app does |
|---|---|---|
| `session` | `{session, new_session, run, message: {id, at}}`, first | Notes the chat and the run, for Stop and for steering. `message` is the owner's message as the thread names it, so the app matches its send by id; a message that steers a run already at work, or joins it (`joined: true`), has none |
| `thinking` | `{text}` | More of a summary of the model's thinking, for a definition that shows it. Neither app draws it; tafs' and Coach's definitions ask for progress notes instead (`thinking: "updates"`), which come as the live line's words |
| `text` | `{text}` | Adds to the answer |
| `activity` | `{tool, step?, call_id}` | A step begins, in words: "Asking KIFF: List payments…" |
| `step` | `{call_id, status, failed?, why?}` | That step ended: `done`, `error`, or `not_made` (refused back unmade, below). An `error` step says `failed: true` and, when the tool said something readable, `why`: one line for the owner (below) |
| `held` | `{exception, invocation}` | KIFF held the call just made: its card goes here in the answer |
| `taken` | `{}` | The run read a message the owner wrote meanwhile: the thread is reloaded |
| `component` | `{component}` | Something the agent showed: the thread has it |
| `part` | `{at}` | A resumed run went on after a held call was answered: a fresh live answer starts (resumed streams only) |
| `end` | `{status, stop, done?, code?, words?, retry?}` | The run stopped. A failed run (`ERROR`) adds `done`: each call that acted and went through, as `{tool, resource?, invocation?}`, never its input (kiff/agents#249), and `retry`: whether the app offers Try again, by the thread's own rule for `failed.retry` (`retryOffered`: safe to send again, and not at a day's AI limit before its `resets_at`). One kiff/agents stopped with a code adds `code` and `words`, its words for people, whole, which the apps show as they are: `ai_unavailable` is the AI provider not serving us, on our side, with none of the person's credits used. It isn't a credits refusal, so a chat keeps Not sent with Retry. An app shows a code it doesn't know by its `words`. A failure with no code has neither, and kiff/agents' error text is never passed on as words (`runFailure` in `runtime/src/cloud/work.ts`) |
| `error` | `{error}` | The stream broke; the thread has the rest |

What a step says comes from tafs cloud, never the tool's name (`steps.ts`): for a tool
through KIFF, KIFF's title for it on the taf's Cards (`grants[].title`, read as the person
and kept a minute); for Coach's and the agents' own tools, what they do ("Drafting the
Card…", "Showing you a card…"), in the person's language (`Accept-Language`), so a Polish chat
reads "Przygotowuję Card…". KIFF's title stays the vendor's own words. A tool nothing names has
no words, and the app shows the step without them. So has one whose title is only its name written out ("List charges
kytn", for a tool its app never titled, the mark of its connection included: `servedTitles`).

A sign-in card's buttons are the app's chrome: tafs cloud writes `yes` and `no` in the app's
language ("Se connecter", "Pas maintenant"), whatever language Coach wrote the card in. Its
`title`, `text` and `note` are Coach's message, as written.

Its `service` is the app the person signs in to, for the apps' "Sign in to {service}" and "Opens
{service}": the app's name as planque gave it in its answer to a connection call earlier in the run
("Google Sheets"), else Coach's `service` when it's a plain name ("Stripe"). It's never a host: a link's
host can be the service a managed sign-in goes through rather than the app, and the person connects the
app, not the service in between. With no name for the app, `service` is left out, and the apps say "the
vendor".

### The work block

While the taf works, a block sits under the owner's message (`LiveWork`): the live line on
top (tafs cloud's `state`, as on Android; before it comes, the step in progress, else
"Thinking…"), and the steps done under it. The answer streams below the block.

When the run ends, the thread is reloaded and the stored answer takes the live one's
place. The block folds in place to "Worked for 12 s" (`WorkSummary`), which opens the
steps again. tafs cloud puts a run's work on its first message: the time from the run's
start to its last words, and the tools it called, in order, with the ones that failed
(`conversation`, from kiff/agents' usage records). Each step is `{tool, words?, error?,
failed?, why?, not_made?}`: the app shows `words`, the same as the live step's without the
"…", and never `tool`. On Android the block says how long and how many steps, with how many failed
("Worked 4.2 s · 3 steps, 1 failed", `Chat.workLine`), and opens to the steps that have
words (`Chat.steps`); a step without words is left out, and a live step without `step`
words has no line. A failed step is in the failure colour, with tafs cloud's `why` under it
when one is sent; Android adds no word of its own for a failure.

Tries of the same step after a failed one are one row, "3 tries", with the last try's
outcome, and a failed step is left out once something worked (`WorkLog.rows`).

**Why a step failed.** A failed step carries `failed: true` and, when there is one, `why`:
the first line of what the tool answered, in the owner's words, with a service's "answered
403:" prefix, ids, codes and hashes left out, at most 160 characters (`whyOf`, `steps.ts`). A longer one ends where a sentence or clause of it does (a full stop, a semicolon or a colon), so a refusal ends with its reason, whole, rather than mid-clause.
The name of the thing a left-out id was stays, in words: Stripe's "No such payment_intent:
'pi_…'" reads "No such payment intent", never "No such: 'it'". The connection service's
name is left out, and its possessive reads as KIFF's: the owner's Chrome refusing a step "as
not planque's, expired or malformed" reads "as not KIFF's, expired or malformed", never "as not 's".
The live `step` event has it, and the thread's step has the same line: tafs cloud keeps a
run's reasons while the run streams (by run and call, for as long as the run is kept), since
kiff/agents keeps a result only until its run ends and its usage record says only that the
call failed. The app draws `why` under the step and nothing else for it: no " · failed" of
its own, since `failed` is the service's. A step with `failed` and no `why` shows that it
failed, no more. A scheduled run nobody streamed has no reasons kept, so its thread's failed
steps have none.

**A step not made.** When a taf sends a call that acts in the same turn as one that
reads, kiff/agents refuses the act back, unmade, and tells the taf to read first. Nothing
reached KIFF or the tool, so it isn't a failure. The step ends `not_made` and shows
"not made · read first" with a ↩ mark; made again, it's one row with its tries; not made
again, it stays in the list.

In Coach's chat, a failed step of Coach's own ends `not_made` too, live and on a reread: a request it wrote
wrong, a look at the catalog, a read of a taf's Cards, a refusal of a grant that has since signed in. The person can do
nothing about any of them, and Coach reads the reason and tries again or says what to do, so none is red or counted as
failed. **What's still said is what a person can act on, or what an app can't do**: planque's refusal of a connection,
by its code (`KIND_OF_CODE`: sign in again, connect the app again, the app doesn't allow it, tafs doesn't do that step,
try later), on a
request for a grant that hasn't signed in in the same run; and their paired Chrome being off. A code tafs cloud doesn't
know is Coach's (`Steps.coachs`), so a new one is never shown as the person's trouble until it's given its words. A taf
that isn't Coach keeps its failed steps, as above.

**A trial's step that would ask you first.** In a trial, a call that outside it would ask the owner
first is refused by KIFF unsent (`trial_would_ask`): a trial never waits on anyone. It isn't a failure,
so the step ends `not_made`, never red and never counted as failed, and carries its own `why` in tafs
cloud's words: "Not done in this trial: outside it, this step asks you first. Nothing was sent." Never
KIFF's "Refused by KIFF". It's read from KIFF's own refusal alone (`trialWouldAsk`): the call's state is
`refused`, which only KIFF's gateway gives, and its text starts in KIFF's fixed form, "Refused by KIFF
(blocked: trial_would_ask).". The code mentioned anywhere else, such as in a tool's own error, is never
read: that step stays failed, since something may have been sent. A reread
of the thread says the same (the kept reason is marked `would_ask`), and Activity's line for it is
"Would ask you first, not done in a trial".

**A run that paused on a held call** has its work in parts, one for each stretch between
pauses. Each part's work goes on the first message written in it, and its time leaves out
the wait for the owner: the answer that asked for approval keeps what was done before it,
and the work after the approval gets its own "Worked for". A part that wrote nothing goes
on in the next one, less the wait between them. tafs cloud finds a pause from kiff/agents'
usage timing: the first turn after a pause says `resumed` (`turnTiming`, `startsPart`).
Turns recorded before kiff/agents said so (`RESUMED_SINCE`) are read by the rule that came
first: every turn after a tool call lists the calls it waited on, so a timed turn that
waited on none, after the run's first, was the first after a pause.

### The sent message stays on top

Sending puts the message at the top of the chat at once, and it stays there while the
taf thinks, works and answers, with the work block and the answer under it. The thread
changing under it doesn't move it. Scrolling hands control to the owner, and a "Jump to
the latest" button (with a dot when something new came) goes to the end.
`ChatPinUITests` holds this behaviour.

A chat opens at its newest: the end of the thread, once it has loaded, never the top of
whatever came last. On Android a door's knocks sit at their own times among the messages
(`Chat.withKnocks`), so a reply newer than a knock comes after it, and the app's own scrolling
to the end never counts as the owner reading back.

On Android (`TafChatView`), sending glides the owner's message to the top of the list, with
room under it the height of the screen less its turn (the message, the work and the answer),
so even a short one reaches the top and the answer grows into the room without moving it.
The pin follows the message from the copy shown on sending to tafs cloud's (matched by its
words among the rows that are new since the send), and to the words held for a run at work.
It's put back at once when the thread changes under it or the screen grows as the keyboard
goes down, unless the owner has scrolled since; and it stays once the run ends, until the
next message. "Jump to the latest" lets it go and goes to the end. A message that couldn't
go at all lets it go too. `ChatPinTest` holds this, in a taf's chat and in Coach's, with a
long thread and a short one.

On iPhone and iPad (`TafChatView`, and `SetupChatView` for Coach), step by step, for an app
that does the same:

1. **Sending** empties the box and puts the keyboard down. The app keeps the thread's row ids
   as they were (`sentBefore`) and the sent words, trimmed (`pinText`). An earlier pin goes at
   once: the keyboard going down puts a pin back, and it went back to the earlier message.
2. **The first row to show takes the pin**, glided to the top in a quarter of a second. It can
   be the owner's message in the thread: its words match (`SetupThread.matchesSent`), and it's
   not in `sentBefore`, so a reply that came first or an older copy of the same words never
   takes it. It can also be the words held for a run at work (`steer|i`), or the ones queued
   behind it (`queued`). In Coach's chat, an answered card also takes the pin, since its answer
   starts Coach's next answer (the 870 test). A message that couldn't go takes no pin: the chat
   goes to its end, where its Not sent bubble and Retry are, as on Android.
3. **The room** under the thread is the screen's height less the turn: the pinned row's top to
   the thread's last row, measured as laid out (`PinnedTurn`). It's a whole screen until the
   turn is measured. As the work and the answer grow, the room shrinks by as much, so nothing
   moves. It stays once the run ends, until the next message.
4. **The pin moves with the message, without moving the view.** When the pinned row leaves the
   thread, the pin goes, unanimated, to the newest owner message with the same words
   (`pinnedWords`). That happens when tafs cloud's copy takes the place of the one shown, under
   another id. If no row has those words, the pin goes, and the chat goes to its end rather
   than stay past it, blank.
5. **It's put back at the top, unanimated,** when the thread changes under it, or the screen's
   height changes as the keyboard goes down. It isn't put back once the owner has dragged the
   thread since it was pinned (`touched`).
6. **Scrolling waits for the room.** The room is laid out only once the pin is set, so a scroll
   in that same pass stopped at the old end, in the blank under it (the iPad, 21 Oct).
   `pinToTop` scrolls on the next pass, then again at 0.1, 0.35 and 0.7 s, unless the owner has
   scrolled meanwhile.
7. **Letting it go.** "Jump to the latest" lets the pin go and goes to the end. It shows while
   the end is off screen and the thread doesn't follow, with a dot when something new came.
   Seeing the end under a pinned message doesn't make the thread follow.
   It sits just above the message box, centred, beside Talk rather than above it: Talk floats at the
   end, so the two never meet (iPhone and iPad: 10 pt over the box; Android: 8 dp,
   `theWayBackDownSitsJustAboveTheBoxBesideTalk`). Needs you's pill, as wide as its words, stays above
   Talk and above the arrow.
8. **Coming back from another app changes nothing.** Taking the room away left a shorter
   thread scrolled past its end, blank (the 845 test).

`ChatPinUITests` holds steps 2 to 5 and step 8 in a taf's chat, and a message that couldn't go
(`-sampleSendFails`).

Both apps pin Coach's answered card: on Android, answering a card in Coach's chat keeps its ref (`coachAnsweredCard`) and the chat pins that card's row, as a sent message's (`ChatPinTest`).

With no message pinned (a chat just opened, or a reply that came without the owner sending),
the thread follows its end. While a run works, the dots and then its answer are one row at
the thread's end, at least as tall as either, so the answer taking the dots' place never
moves the thread back. A new item at the end is glided to; an answer growing word by word is
kept at its end without an animation, since one started on every word was cut off by the
next. `ChatFollowTest` holds this: an earlier message only ever moves up the screen while a
reply streams, in a taf's chat and in Coach's.

## Writing while the taf works

A message written while the taf works goes to the run at work
(`POST /v1/tafs/{id}/steer`), which reads it at its next step, before its next turn. It
shows under the answer: "It reads this at its next step", or "when it carries on" while
the run waits on a held call. When the run reads it, the stream says `taken`.
What the owner wrote comes before the step the taf had planned: every taf is told
(`SHARED_INSTRUCTIONS`) to read the page again before its next browser act and plan it from
the page as it is now and what they wrote, never sending the step it had planned unless both
still call for it. That's words, which enforce nothing on their own; the Tafs Live pilot's
measures check it.

In Coach's chat, the message carries Coach's unread lines in front of the owner's words,
as a new message does, and the thread shows only the owner's words. A message with files
always waits: files go with a message of their own, never into a run.

**One chat, one run at a time.** A message sent as a new one while the person's own run is at work in
that chat goes into that run too, whichever app sends it and whether or not it knows of the run: two lines
written two seconds apart are read by one Coach, who shows one card with both in it. tafs cloud asks for it on
`POST …/messages` and `…/messages/stream`, for a message with a `client_message_id` (kiff/agents' `joins`):
- **The answer names the run it went into,** with `joined: true` and no `message`. The stream sends that as its
  `session` event, then `taken`, and ends: the run's answer comes on the stream it already has, or with the chat.
  A line spoken in a call follows the run instead, as the call has no other stream.
- **Only the person's own run.** Another person's, a door's and a schedule's go on beside it, as before. A message
  with a file starts a run of its own once the one at work ends. The watch's requests have a chat each.
- **A card isn't answered by it** beyond what words did already: a question takes a typed answer, and an approval
  is given by its tap and its fingerprint alone.
- **What the run never reads** goes as the person's next message, and what they stopped it before reading isn't
  sent, both as below for a message written with `hold`.

**tafs cloud holds what the run doesn't take.** It's one contract, for every app. An app
opts in with `hold: true` on `steer`:

- **Sent once.** The app sends a message once, and never resends it on a refusal.
- **Kept per chat.** What waits is kept for the chat it was written in, and only ever goes
  there. Two chats with the taf each wait for their own run.
- **What the run doesn't take is held.** When the run has ended, or holds as many
  messages as it takes, tafs cloud keeps the message, and answers `202`:
  - `{sent: {run, session}}`: the chat's run was over, so it went at once, as the person's
    next message in that chat;
  - `{held: {text, at}}`: what waits in that chat now, this message included.

  Both can come at once: `sent`, with `held` for what didn't fit (below). Neither means
  another read of the thread dealt with it meanwhile: the thread shows how.
- **A second message joins it.** One written while another waits is added to it, after a
  blank line.
- **Never cut.** What waits in a chat is at most one message's worth: 10 messages, and
  2,000 characters in all. A message that would pass either isn't held: `409` with
  `code: "held_full"`, `held` (what waits), and `error` in words the app shows as they are:
  "Up to 10 messages, 2,000 characters in all, can wait for the taf. Send this once it's
  done." What waits is unchanged, and the app keeps the person's words to send later.
- **It goes once the taf is done.** tafs cloud sends it as the person's next message in
  that chat, with Coach's unread lines, as a message they sent. That happens at the first
  of these to find the chat's latest run over:
  - the end of an answer's stream, for each of the person's chats where something waits;
  - the person's next read of the thread (every chat where something waits), or of that
    chat (that chat only).

  One read sends a chat's next message, so two reads never send twice. A send that fails,
  such as the flood guard's 429, puts it back to wait.
- **What the run never read goes too.** For a run written to with `hold`, what it hadn't
  read when it ended joins what waits in its chat, before what was held after it, in the
  order written, and goes as the next message. It joins once: a failed send and a retry
  never send it twice.
- **Whole messages, in order.** When what waits is more than one message can be (what a
  run never read, with what was held), as many whole messages as fit go first, and the
  rest goes as the next message, once that answer is over.
- **Stopped: not sent, with why.** When the person stops the run, what it never read, and
  what was written for it by the stop, isn't sent. A message written after the stop is
  the person's next message, as any other, even when the app still writes it to the stopped
  run because it hadn't seen the run end.
- **The thread's `steering` says all of it,** for its latest chat:
  - `untaken`: what the run at work hasn't read yet;
  - `held: {text, at}`: what waits in that chat to go once the taf is done;
  - `not_sent: [{text, at, why}]`: what a stopped run never read, and what was written for
    it by the stop. `why` is the words the app shows as they are: "You stopped it before it
    read this." The app offers Retry, which sends it as a new message.

Without `hold`, nothing changes for an older app:
- a run that took nothing is `409` ("the run has ended: send it as a new message");
- a run that's over lists what it never read under `untaken`;
- the app keeps its own queue, as before.

**What the app shows (Android):** it sends `hold: true` on every steer, and never resends.
- **Taken by the run, not read yet:** the thread's `untaken` stands, dimmed as the person's
  own, until the run reads it; the message's pending copy is had there, so it's never shown
  twice (one copy for each, by its words, as iOS's merge does). Under
  it: "Coach reads this at its next step", the taf's own ("Refunds reads this at its next
  step", or "It reads this…" with no name), or "…when it carries on" while the run's
  `status` is `PAUSED`. Once the run is over (`COMPLETED`, `ERROR` or `CANCELLED`) it isn't
  drawn there any more, as on iOS. A message just sent stays at the top of the chat through
  it, as any other.
- **A `202`:** the message's pending copy goes. The thread shows it as sent, or as what waits:
  `held`'s words, dimmed as the person's own, with "Waits until it's done, then goes as your
  next message" under them.
- **`409 held_full`:** tafs cloud's `error` shows as it is, and the person's words go back in
  the box to send later. It's not a "Not sent" row.
- **`not_sent`:** each one becomes its own Not sent row once, where it was written, with "Not
  sent · " and its `why`, then Delete (gone for good, nothing sent), Edit (the words back in
  the box) and Retry (sent as a new message). Once Delete or Edit takes it, or Retry sends
  it, the app remembers it by a hash of its run, time and words, never the words, across
  launches (the latest 500, as iOS), so it never comes back, and a second Retry has nothing
  to send. A Retry that doesn't send leaves it Not sent and still owed. Until then a restart
  shows it again: the rows live in memory, and tafs cloud still lists it.
- **An older tafs cloud's `409` with no code:** the message goes as a new one, as before.

iOS drops its own queue the same way, with the same words.

## No internet

As drawn in `design/no-internet-mockup` and approved for every app on 23 December. With no
internet the chat says so in one quiet line just above its box, and what was read stays on
screen. The line goes by itself once the internet is back, with nothing to press.

- **What's sent waits** in the chat it was written in, plainly not sent: its words with a
  dashed edge, "Waiting to send" and **Don't send**. It goes once, in the order it was
  written, as soon as the device is back online, to the conversation it was written in, even
  when another is open by then. One that finds no internet again before it's answered waits
  on, under the same id; one refused is Not sent, with why. Don't send takes it out of the chat and
  puts its words back in the box, ahead of what's there now. With one waiting the line says
  that messages go by themselves when the internet is back.
- **An approval never waits and never goes by itself.** Every approval is off, dimmed and
  taking no tap, with "Approve works again when the internet is back." under it.
- **What waits is kept in memory only,** never on the disk, and is never sent later: an app
  that's closed, or ended by the system, ends it unsent. A computer asks once before it's
  closed with a message waiting, "Keep open" first. A phone gives no moment to ask at a
  close, so it doesn't. Signing out, which ends what waits with the account, asks once, with
  "Stay signed in" first.
- **On a phone,** "goes by itself" holds while the app runs: on Android in the background
  too; on the iPhone and the iPad once tafs is open again, since iOS pauses it soon after it
  leaves the screen.

Windows has it since v1.2.35; Android since its next version (`docs/android-app.md`, "No
internet"); the Mac, the iPhone and the iPad take it in theirs.

## Stop, caps and failures

- **Stop** cancels the run at work (`POST /v1/tafs/{id}/stop`). One already ended stays
  as it ended.
- **In the apps,** while a run is at work, the round button is Stop when the box is empty.
  With words in it, the button is Send, which writes to the run. Stop names the run's session:
  the live stream's, or else the run tafs cloud says is at work. iOS also falls back to the
  thread's last session. When tafs cloud has taken the stop, the chat is ready again at once:
  the live answer and "…" go, the stream closes, the run reads as stopped, and the thread is
  read again. The run itself ends at its next step, and does nothing after it. A taf's chat
  shows no line for a stop. Coach's says "Stopped". The pin stays: the thread read again under
  it puts it back at the top. A stop tafs cloud refused says so under the thread, and nothing
  else changes. The words differ for now: iOS says "It didn't stop: why" (`work.did_not_stop`),
  and Android says "Not stopped. why" (`chat.not_stopped`). iOS `stopChat` and `stopSetup`,
  Android `stopChat`.
- A run that stopped at a **cap** says so, never "…": "stopped: this task would cost more
  than its limit for one task…" (`cost_cap`), or "…took more steps than its limit…"
  (`turn_cap`) (`capWords`). A reply cut off at its length limit (`max_token`) says "stopped: its reply ran out of
  room…", and the AI declining to go on (`refused`) says "stopped: the AI declined to continue…". The thread's
  `stopped` names any of the four; an older tafs cloud sends only `capped`, with the two caps, which still works.
- A run that **ended failed with nothing to tell it** (one an answer to a card resumed, which has no
  stream) is said in the thread too: `failed: {run, code?, words}` on the conversation, from the
  latest run, in the person's language, and that run is neither at work nor waiting. A run kiff/agents
  stopped with a code has its `code` and tafs cloud's words for it. `ai_unavailable` says it stopped and
  used none of your credits (a failed run is free); one that had already sent something, so
  acted, says it stopped partway instead (`code_ai_unavailable_partway`), with no claim about credits.
  A day's AI limit says when it goes on: `ai_limit_account` (this account's share of the day's AI is
  spent, `code_ai_limit_account`) and `ai_limit_service` (the whole day's capacity, `code_ai_limit_service`)
  take kiff/agents' `resets_at` and say it in the person's zone and language (`timeIn`: "18:00", or "Fri
  01:00" when it isn't today), with partway lines once the run had acted. With no `resets_at` that can be
  read, kiff/agents' own words pass through. The same words reach the stream's `end` and a request's line on
  Its work. Neither offers Try again before `resets_at` (nor without one to read): sent then, it would
  only stop at the limit again. A failure
  with no code says kiff/agents' reason in the person's language, or a plain "It failed", never
  silence (`latestRun` and `runFailure`).
- A run that **ended done with no answer while a call wasn't sent or its outcome isn't known** is said
  in the thread too: `ended: {run, words}` on the conversation, from the latest run, in the person's
  language and zone, with the line Activity gives the same run ("Ended at 11:23 · 1 action's outcome
  isn't known", `endedLine` in `runtime/src/cloud/work.ts`). It's only for a run that finished
  (`COMPLETED`, stopped answered or with no stop) and wrote no answer of its own, and whose calls didn't
  all go through. A run with an answer says it in the answer, and a run whose calls all went through
  has nothing to add. Before it, such a run left the chat with nothing under the person's message, while
  Activity said how it ended (`endedOf` in `handler.ts`). The apps draw `words` as they are, under
  the run's message; an older app ignores the field. Android keeps each chat's `ended` as its latest thread
  read served it and draws it as the chat's last line, only while no `failed`, no ended line of the run it
  followed live, and nothing at work says otherwise; a read that serves none clears it.
- A run that **failed** part-way says it stopped part-way, with Retry, which sends its
  message again. If a call that acts went through before it stopped, the line names each
  one by its tool, what it acted on, and how much moved: "Refunds stopped part-way, after
  this went through: create refund on ch_3001, €5." The list is the run's own record
  (`end`'s `done`), never the model's words; the amount is KIFF's, from the call's Record
  line (by `invocation`), once the Record is read (`failedWords`, kiff/agents#249).
  When tafs cloud's `end` names why (`code` and `words`, such as `ai_unavailable`: the AI
  provider isn't serving us, and no credits were used), the line is its words as they are,
  then "This went through: …" when something did, still with Retry (both apps).

## Held calls in the chat

A call KIFF holds shows as a card in the chat where the taf made it: after the words the
taf wrote before it, never by clock alone (`chatItems`, `placed`, `heldAfterItsWords`).

- The taf usually writes "waiting for your approval" after the call is held. The card
  waits for those words, at most 45 seconds after the hold, then shows anyway. Needs
  you and the alert show it at once.
- Answering it is the same as anywhere ([approvals.md](approvals.md)). The answer and
  what became of the call ("Approved once by you · 22:41 · Refund €150.00") stay where
  the card was.
- Answered in the chat, the thread follows again, as after a send: what the taf writes once
  the run goes on lands at the end and is shown, never left below the fold under a still
  screen (Android, `answeringAHeldCallInTheChatFollowsToTheTafsNextWords`).
- The run paused on the call goes on once it's answered. The app asks tafs cloud to
  continue it at once (`POST /v1/tafs/{id}/holds/{exception}/continue`), and shows the
  taf working again. When tafs cloud answers **404 `run_ended`** (no run waits on that call: the run had
  ended, so the call never ran), the app says so in its `words`, never silence: the chat shows the
  line a run that failed part-way shows, with Retry on the owner's last message, and the screen they
  answered on shows the same words. Any other refusal is left to the alert and the hold's expiry, as before.
- **A version that goes in can stop a task that waits on the owner's answer** (`POST …/versions/{n}/switch` with `stop_blocking`, from the owner's approval
  of a version's Card): tafs cloud's answer then names it (`stopped: [{run, session}]`, with `words`), and the app says so in the same
  line, with Retry on the owner's last message of that session, never silence. A switch that stopped nothing waiting says nothing.

## A run's result

A run that no person's chat, agent or door started (an app's event, its timetable, Run now) brings its result back to the
taf's chat as a card, never as a notification. tafs cloud serves each run's card in
`GET /v1/tafs/{id}/conversation`'s `results[]` ([api.md](api.md#a-runs-result)), one per run, replaced in place by its id as the
run goes on; `vectors/taf-result.json` pins the shape.

**Android** (`TafResult`, `RunResult`, `ResultCard`):
- **Where:** at its time among the chat's messages (`ChatItem.Result`), under the line tafs cloud gives for where the run came from
  ("By Outlook · new email"). A taf's cards are kept apart from `AppState` (`AppModel.chatResults`), and go at sign-out or a new session.
- **By state,** in the catalog's words, none of the app's own:
  - working: "Reading it…" (`result.reading`);
  - waiting on an app's event: "Waiting" (`taf.state.waiting`); waiting on the person: "Waiting for you" (`chat.waiting_for_you`);
  - done or stopped with no result: the run's plain answer, with "…" when tafs cloud cut it; stopped with nothing:
    "This stopped part-way, before it finished." (`coach.stopped_part_way_before_finished`); done with nothing at all (no result, and no answer or a blank one): no card
    (`RunResult.empty`), never an empty one.
- **By kind:** a summary (its text, then its fields), a list (numbered), a table (its columns and rows, scrolled sideways), or a
  file (its short line and the file's name, with Open, which goes to Files' own sheet). A kind the app doesn't know shows its title
  and short line.
- **Read aloud:** ▶ reads `spoken.short` with the phone's own voice in the app's language, never the title; then a list's items one
  by one, or for a file "It's in the taf's chat as a file."; a table is its short line alone, never a cell. "Want more?" shows only when the taf wrote `spoken.more`, and reads only it. No ▶ while the run works (a
  waiting, done or stopped run's result has it; `vectors/taf-result.json`'s `read_aloud`), or where the phone has no voice for
  the language; a new tap stops what was being read. Nothing read is acted on.
- **The record's count:** a run that waits or ended and counted something carries `counted`, tafs cloud's line from its record
  ("From the Record — done: 1 · waiting for you: 2"). It's drawn under the card, never inside the taf's words, so a total the taf
  got wrong never reads as the run's, and ▶ reads it after what the taf said. With none, nothing is drawn (`RunResult.counted`,
  `RunCountedTest`, `ResultCardTest`).
- **Plain text only:** every word may be a stranger's (an email's sender). Each is drawn as plain text: no link is made, no markup
  drawn, nothing it names loaded. The only thing a card opens is the file tafs cloud made.
- **Checked once, by tafs cloud:** the app reads what it's served and doesn't check the caps again (`result.ts`, `checkedResult`);
  a result it can't read leaves the run's plain answer.

**iPhone and iPad** (`TafsCloud.TafResult`, `RunResult`, `ResultCard`, `ResultCardView`): the same card, states, kinds, ▶ and "Want
more?", in the same shared words ([ios-app.md](ios-app.md#a-runs-result-in-the-tafs-chat)). Two differences, both Linux's:
- **Checked again here:** the result is checked as tafs cloud checks it (its kind, each cap, plain text only), so one that
  doesn't check leaves the run's plain answer.
- **Format and direction characters are dropped first,** so an answer made of them alone is no answer. A done run with nothing to
  show draws no card.

## Spoken sends

In voice mode the app sends what the person said as an ordinary message, marked `spoken: true`, on
`POST /v1/tafs/{id}/messages`, its stream, and `POST …/components/{id}/answer`. A question that gates an action (a held
call, a spend, a step outside the Card, anything irreversible) is never answered by voice. So tafs cloud refuses a
spoken send that would answer one, with 409 `needs_your_phone` and nothing sent. The app says "Needs your phone", in its
own words. The check is on the server, so no client can drift from it.

- **While a card waits that a message would set aside:** a confirm (the loop card too), a sign-in, a drive, a type tafs
  doesn't know, or an approval the message isn't steered under. Every spoken send is refused, whatever it says
  ("yes, delete them", "read me the draft"). kiff/agents sets such a card aside when a message comes, and its run goes
  on with the words, so the step the card asked about could be taken with no one pressing it.
- **While only a held call waits, or the approval the message is steered under:** a spoken send goes as typed,
  whatever it says. No word list decides what the person meant, in any language. A held call is answered only on the
  phone, a call the words lead to is held again, and an approval is still pressed on the phone; the steered message is
  read once it's settled.
- **What gates:** a call KIFF holds, or a card that waits and isn't answered in words alone (plain `questions`, or a taf's
  question, `ask_owner`): a confirm (the loop card too), an approval, a sign-in, a drive, or a type tafs doesn't know. Waiting for a vendor's event asks nothing. An answered or
  expired one waits no more.
- **Which runs count:** the person's own paused runs on that taf. With a chosen chat (`session`), only that chat's; for
  their live chat, which kiff/agents picks, any of their chats with the taf. A new chat answers nothing. An old-form card
  answer (`[confirm …] …`) counts as a gating answer, unless its card is plain `questions`.
- **A card's answer** marked spoken is taken only for a `questions` card or a taf's question (`ask_owner`).
- **Failing closed:** if the runs can't be read, or there are more than tafs cloud reads at once (100), every spoken
  send is refused.
- `spoken` is `true` or `false`; anything else is 400. Typed words go as before.

## Cards that wait for an answer

A `confirm`, `questions`, `approval` or `sign_in` card waits for the person's answer: the
run pauses on it, and the answer comes back to the run as data, never as text in the chat.

- The app answers it with `POST /v1/tafs/{id}/components/{component}/answer` `{answer}`
  (Android: `AppModel.answerCard`, with the card's own chat as `session`). Until the thread
  shows the answer, the card says it's on its way; the run that goes on is followed on its
  stream to its end, which reads the thread again, so Coach's next words show in the open
  view. A card that doesn't wait any more (409) is read again as it is.
  A card Coach sends again under the same id, with other words or options (showing an id again
  replaces the card in place), waits for its own answer: Android draws it open again, never as
  the earlier one's answer on its way (`AppModel.took`, `readThread`).
  Each type takes its own answer: confirm, one of its options' values; questions,
  `{"<question>": {"value"} | {"values"} | {"own"}}`; approval, `declined` from the phone, and
  otherwise what tafs cloud decided ([coach.md](coach.md#approving-tafs-cloud-decides)): `approved`
  only after a signature it checked, `already approved: <vendor> is connected and its Card is
  confirmed` for a connection and Card approved earlier with their own signature, or `failed: <why>`.
  From the person, `POST …/components/{id}/answer` on an approval card takes only `declined` or
  `failed: <why>`; `approved` and `already approved: …` are refused (400), so a session alone, a
  view-only device's too, never makes the card read "Approved", and the old form's `[approval <id>]
  approved` goes as a message. `declined` withdraws the card's draft first, then
  ends the requests for its connections ([coach.md](coach.md)): 409 `already_approved` when it was approved meanwhile, 503
  `no_not_kept` when KIFF didn't take the no, or planque for a card with no draft, both with `words` to show. The same `declined` sent again answers as the first;
  sign_in, `signed in`, `not now` or `failed: <why>`. The run goes on with it.
- Writing a message while a run waits only on its person's cards (none a taf's question) is answered by that
  run, and its cards stand: each keeps its buttons and is answered as before, while the run is at work too (a tap then
  answers 200 and the run reads it once that turn ends; a yes KIFF tells of, a no that ends its draft and a Start take it
  the same way). The run may take a card back when it no longer fits; nobody can answer it after that.
- In the thread, each answered card carries `answer` `{state: answered|wrote|no_answer,
  words, at}`: what was chosen, as the card shows it; what was written instead; or that it
  stopped waiting with no answer. A card its run took back is `no_answer` with `taken_back: true`, read from the run's
  own record, or from the chat's `taken_back` event once the run has moved on (an answer before it stands), so every
  device draws it closed at its next read, with its served `words`, "Taken back by Coach" in the
  card's language: never that its person answered it, since a card is taken back for any reason; where an app finds
  none, it draws "Coach changed this request: see below", and never "It stopped waiting, with no answer" (Android:
  `CardAnswer.takenBack`, `CoachSettledCardTest`). Each card draws its answered state from this alone, in
  kiff/agents' words (Android: `CoachWords.answered`); the app keeps no answer of its own. Words written instead also show as the owner's message,
  with `answers` naming the card, so they never vanish from the thread.
- An approval's or a sign-in's **outcome** comes from the stored `answer` beside `words`, which is
  in no language (tafs#1283): `approved` (also where Coach is told `already approved: …`: to its person a yes is a yes) and
  `connected` (a connect step that worked, its Card next) read as done; `declined`; `rules first` (Coach checked the approval before the owner
  agreed to the rules: nothing approved, nothing failed; an app draws it as a step still to come, never as a failure);
  `asked again` (the same for a connection of an earlier chat, for an app signed in to whose tools come next, and for a
  card sent back to Coach to be put right, before any press or after a yes that made nothing: its words say that it went
  back and that nothing was set up from it, and never that an Approve didn't go through);
  `failed: why`; or a sign-in's `signed in`. `words`
  are in the owner's language, so they're never read for an outcome, except tafs cloud's exact English
  while `answer` isn't sent. **Nothing reads as approved by default:** any other value or words read as
  not approved, in tafs cloud's own words (Android: `SetupShape.recorded`; iOS and the Mac:
  `SetupThread.answer`). Before this, a declined approval read "Approved · signed in to {vendor}" for
  an owner whose language isn't English.
- On Android, an answered approval keeps one line saying what it was, "Approved · Connect
  Stripe" (`CoachWords.answeredApproval`): the Card when one was signed (KIFF's draft confirmed, or its key claimed since, and holding tools:
  "Approved · Refunds' Card"), else Coach's title for the card, else planque's words for the
  connection, else the draft's Card, else its service, cut to one line however long those are. An approval tafs cloud answered
  before any fingerprint, because its connection came from an earlier chat or another taf, or a sign-in that gave no tools yet (stored answer
  `asked again`), or
  because the rules weren't agreed yet (`rules first`), reads as tafs cloud's line alone, never with the title or planque's
  words beside it, which would contradict it. A card waiting for the owner sits
  after what Coach wrote with it, so the open question is at the end. Once answered, it stays
  after the words that asked for it, and what Coach wrote after the answer (`answer.at`) comes
  below it (`CoachWords.items`).
- A card's answer belongs to that card in that conversation. On Android, a card on its way or
  taken, and its place in the thread, is known by tafs cloud's `key` for it, else its
  conversation and id (`ShownComponent.ref`), never the bare id; it is the thread's again
  once the thread holds its answer; a new card Coach sends under an id it used before waits
  for its own answer (`CoachWords.fold`), never shows the earlier one's.
- The app's earlier form, a message `[<type> <id>] <answer>` from the person's own app, is
  still taken as the card's answer when that card waits. Any other text, a door's message, or
  a card that doesn't wait goes as a message. This form goes one release after the app build
  that uses the route.

**A connection already made says so.** Once tafs cloud sees a connection's grant connected (an approval
it settled, or one it found connected), it notes it, and every approval card in the thread that names that
grant carries `connection: {done: true, words}`: "GitHub is connected". The apps draw that line and
the card's Card alone, never the connection's text again, so the taf's Card after its key went in doesn't read
as if the key still waited ([secure-connection.md](secure-connection.md)). On a card that waits, the line is read from the
connection as it is at that moment, with the card's marks (`markSteps`), and never from the note: "(read only)" while it
only reads, and whether the money it moves is real.

**Whether the money is real is said where the person signs.** A connection that moves money says which it is, in
planque's own sentences and by its `mode`: "This is real money.", "This is test money: nobody is charged or paid.", or that
nobody knows, and to take it as real (`moneyWords`). It stands on the card's connection line, and in `signs.words` for a whole
job's one yes and for the other apps a Card covers. Where apps differ, or some couldn't be read, each line names its app.

**What the fingerprint signs is on the card.** The phone learns the step only from the ask after Approve, and
the fingerprint follows at once, so each approval card still waiting says beforehand what it signs:
`signs: {card: true}` when its fingerprint signs the Card (the `cards`, `key_and_cards` or `tools_and_cards`
step), and `signs: {card: false, words?}` when it signs the connection alone, with `words` ("Its Card: you
approve it next", in the reader's language) when the card carries a draft, or when it's an app's first
connection, before its tools: its Card can only be drafted over the tools the sign-in brings, so the card has
no draft yet, and a Card always follows. A sign-in again (its Card is in force) and tools added to a connected
app with no draft carry no `words`. The apps draw `words` with or without a draft. It comes from the same rule `decideCoded`
asks by (`stepFor`), read as the phone: the chat's read carries `Planque-Device-Signature` and what the phone can
sign (`?can=tools_and_cards,key_and_cards`). Without the proof, or when planque refuses the
read, the cards carry no `signs` and the apps draw them as before. A list slower than 1.5 s, or one that failed, doesn't leave a waiting card
unmarked: the connections this chat's cards name, and for a whole job's card those its draft names, are read then one by
one, each by its id, with the person's session (`grantsForMarks`, at most 12). Nothing is kept from one read to the next.
The account may hold others, so such a read marks a card and tells Coach nothing, and a card whose step rests on a
connection that wasn't read says that it couldn't be checked yet. The tap reads the whole list, with the phone's proof,
before anything is signed. A phone that draws by the mark says so with
`signs` in `can` (on the read and on the ask): only then is a held sign-in's first tools offered with the Card
under one fingerprint ([secure-connection.md](secure-connection.md)). With `card: false`, an app never draws the
Card's limits as being signed now: they go under `words`.

**A sign-in wider than the job is said on the card.** When planque couldn't narrow an app's sign-in to what the
taf uses (`request.connector.usual_access` on its grant: the app's sign-in offers no narrower scope, such as Google Sheets with no
read-only one), each waiting approval or sign-in card for it carries `wider: {words}`, in the reader's language: who
connects, by the grant's route (Composio for a managed sign-in, tafs for its own app at the vendor, the owner for a key;
named by nobody when the grant says neither), then what the app may ask for, then what tafs enforces: "Composio
connects your Google Sheets account. Google Sheets may ask for broader access than this job needs, but your taf can
only use the tools allowed on its Card. tafs enforces those limits and blocks every other tool call." (`card_wider`,
`connectRoute`). Every app that can approve a card draws it above the card's buttons
(`contracts/coach-wider.json`). It's read with the same grants as `signs`, so only with the phone's proof
(`markWider`). It's planque's data, the same for every app: Coach is told nothing about it, and never describes a
sign-in's access itself.

**"What this taf may do" never goes on the card** (the owner's choice, 17 Dec): the apps draw KIFF's own lines for the
Card the person approves. A `may_do` block Coach's approval card still carries is dropped before any app reads it.
Typed-message marks are no longer kept; those kept before expire within 30 days (`typedKey`), and go sooner with their
taf or chat.

**Whether Approve is a tap is on the card too:** `signs.takes`, `"tap"` or `"fingerprint"`, from the key `decideCoded`
then asks with (`takesOf`). Connecting an app (`connect`) is a tap inside an open approval window. The key or added
tools signed with their Card (`key_and_cards`, `tools_and_cards`) always take the fingerprint. A Card alone (`cards`)
takes the key KIFF names for its draft (`confirm_key`, read within the same 1.5 s), and the fingerprint while KIFF
names none. **When KIFF's draft can't be read in that time, the card says so before the tap, and Approve signs nothing:** `{"card": false, "takes": "none", "words"}`,
"The Card couldn't be checked yet", whatever its connection's own step would be. It may be a whole job's, and the tap answers the
same (`read_again`): the apps draw Approve, and it reads the card again. The apps draw KIFF's window words ("No fingerprint
for the next 4 minutes", [approvals.md](approvals.md#one-fingerprint-then-taps-the-approval-window)) only on a
`"tap"` card: on any other, Approve asks for the fingerprint, and the card doesn't say otherwise. A card whose
Approve signs nothing is marked `{"card": false, "takes": "none"}`: `decideCoded` answers it with no step (a connected app
with no draft, already approved or nothing new; a signed-in one with no draft, its tools next; a connection past approving). No app names the
fingerprint over it. An app that doesn't know `"none"` draws the card as before.

**An app's sign-in may need no fingerprint at all:** `signs.sign_in: "tap"`, beside `takes`, where planque says that signing
in gives nothing by itself (`sign_in_tap` on its grant). The ask then carries `tap: true`, and the app opens and finishes the
sign-in with the person's own session (planque's `…/sign-in/open` and `…/sign-in/confirm`, with the ask's `planque.body`),
signing nothing. Its report may come unsigned too, and Coach hears "approved" only on planque's own record. An app that doesn't
know the mark signs as before. What the taf may do there is approved with its Card.

**A whole job's card** (a draft that names its apps, [coach.md](coach.md)) is marked for all of
them at once (`markJob`): `{"card": true, "takes": "fingerprint", "words": "Gmail · Google Sheets"}`. Its `grant` is the first
app the draft names, whichever Coach wrote, and it carries no `connection`. When there's nothing to sign it's
`{"card": false, "takes": "none", "words"}`, and `words` always say why: its Card couldn't be checked yet, what's asked changed
since it was shown, it's approved on the phone (a computer with a passkey), or "Connecting …" once KIFF issued the draft. That last
line is the card's `title` too, since Android draws no `words` over a Card KIFF already issued. Any other `title`, and any `text`,
is dropped. This same read asks planque to connect the apps, one read at a time and for at most 5 s, for a person who can manage
Cards and has agreed to AI use.

**A card whose request ended** says so once, for every app (`endedRequests`, `request-ended.ts`): nobody answered the request
in time, it was turned down on another device, or a newer one for the same app took its place. The card carries
`ended: {at?, words, again?: {words: {button}, ask}}`: when the connection service ended it, the line ("This request is no longer
open…", or "A newer card replaced this one."), and, unless a newer one stands or its person said no, a button that sends `ask`
to the same chat as the person's own words ("I still want to connect Stripe."). It opens and connects nothing by itself. An
approval card also has `signs: {"card": false, "takes": "none", "words"}`, which the apps already out draw. A request that
couldn't be read isn't one that ended: that card stays as it was, with Try again.
It's read with the person's session, so a computer that can't approve hears it too, and only for a card that may have ended:
one that another request follows in the chat, or one that has waited a day. That one ended is kept for 30 days and not read again;
each later request in the chat is held against it once, so the button goes when a newer one takes its place.
**An answered card** whose yes didn't go through, or whose connection ended since, says the same once a later card in the
chat asks for the same app and that one stands (a card that holds the connection and the taf's Card in one, by its draft
and no grant, asks for the apps its draft connects, as KIFF's read of it names them): `ended` with "A newer card replaced this one.", and its answer kept. So an app
draws no "Not connected" beside the connection that worked, and no app has a rule of its own for it. Alone, or before another
app's card, it stays as it was answered.

### The Start card

A new taf waits for its person's Start ([tafs.md](tafs.md)). Coach shows the card, a `confirm` with `starts` (the taf's
id), and every app draws it as any other `confirm`. tafs cloud writes it (`start.ts`), so it says what's true and never
what Coach put there: "Start Bo?", its version, **Start** and **Not now**, in the person's language. All of it is in
`text`, which every app draws: some draw no `title` on a `confirm`.

- **It's there whether Coach shows it or not.** A taf made in a chat (its `result` answered with the taf's id) that waits,
  and that no Start card of Coach's stands for, has one from tafs cloud in that chat: id `start.<taf id>`, `waits: "owner"`,
  drawn where the taf was made. It's the same card, read and refused the same way, and its tap does the same. It's also
  there once Coach's own closed without an answer, because the person wrote instead or it stopped waiting. It isn't while
  the chat's run works or waits on something, since Coach may yet show its own. When Coach shows one later, that one stands.
  No run waits on it, so its answer is tafs cloud's to keep, seven days: after Not now it stays answered that long, and
  then offers the Start again. It's in the chat alone: a taf's own page draws only the taf's cards, and says to start it
  from the chat with Coach.

- **It says when the taf works, and that its first time is the tap:** "Every day at 09:00 · Central European Time, and for the first time as soon as
  you start it." Start fires its schedule once, so a tap at eleven at night is real work at eleven at night, and the card
  says so first. It's each timetable the taf has when the card is read, in the dial's own words: "Every day at 09:00 ·
  Friday at 17:00, and for the first time as soon as you start it." A taf with a check looks for
  new work first, and a look that finds nothing starts no run, so its card says it looks. One that works from its chat fires
  nothing, and its card says nothing of it. A taf for one date fires nothing at the tap either, and its card says the date
  alone: "Once, on 26 December at 09:00 · Central European Time." When that has passed before the tap, the card says so,
  has only **Not now**, and a tap is 409 `time_passed`. With another timetable that comes back beside it, that one is fired. When a schedule can't be read, or the taf's own isn't there, the card is as when its Cards can't be.

- **It says what its Start still needs, before the tap:** each time it's read, for whoever reads it, the last sentence of
  `text` is what a tap would be refused with: "Choose a plan to start it.", "Start it on your phone.", a yes to AI
  use that's missing (theirs, or the one its runs take), or that its Cards or its plan can't be read just now. One function decides both (`startNeeds`), so the card and
  the tap can't differ. With nothing in the way it says nothing, and the same card's Start works once what was missing is
  there. Whoever can't start it at all has only **Not now**.

- **Its app answered once first.** Every taf Coach hands over looks once when it's made (`firstLook`), before anything
  runs, whether it waits for its Start or goes to work at once: one read, inside its signed Card and without the model, of
  the tool its job begins with. That's its check's, or the one Coach names in `taf.look`; none is guessed.
  - **When the app answers,** Coach is told what the answer holds, by its fields' names and never their values, in the
    result's `look`, to hold it against the job before saying that it's ready. An empty answer is an answer.
  - **When the app refuses,** Coach is told how it answered (its status and code, never its words), to say what to do. A taf
    that waits has only **Not now** on its card, which says so, and a tap is 409 `look_refused`. That look is made again when
    the card is read, at most once a minute, so Start is back as soon as the app answers; and with another version live
    than the one it was made for, since the look may have asked for the wrong thing.
  - **When its check can't find its work in the answer** (no list, or no such field), its Start stands, and Coach is told what
    the answer lacks and puts the check right.
  - **No look is made with a tool whose calls its person counts, or is asked for each** (`takesACall`): with "never more than
    once a day" the look would take the day's one, and the first run would be refused. Coach is told that nothing was tried.
  - **A look that couldn't be made** (KIFF makes some reads only after the Start) holds nothing back: Coach says it hasn't
    been tried yet, and never that the taf is ready.

- **Start carries what it was read with:** its value is `start:` and a digest of the taf, its version, its Cards at
  their revisions and its timetables. A tap on an older card is 409 `start_changed`, with words, and the card this person reads next says it
  changed: its Start starts the taf as it is now. Another taf's digest starts nothing either.
- **Only its person's tap starts it.** tafs cloud takes it to KIFF (`POST /v1/me/agents/{agent}/start`) with the session
  that tapped, and KIFF refuses any key. A device that can only view is 403 `view_only`: "Start it on your phone." Someone
  who can't manage the taf is 403 `manage_needed`.
- **Only a card in Coach's chat starts one,** its own or tafs cloud's for a taf made there. Any other `start.<taf id>` is 404. A `confirm` with `starts` in another taf's chat is a plain question: tafs
  cloud adds nothing to it, and its answer starts nothing.
- **It needs a plan.** With none it's 409 `no_plan`, the card keeps waiting, and the same tap works once there's one.
  A plan that can't be read just now is 503 `plan_unread`, and starts nothing. Buying a plan starts nothing by itself.
- **It needs a consent for its work alone,** as a resume does: 409 `ai_consent_required`, with `words`.
- **What Start does, in order:** KIFF takes its mark off, its schedules go on, its schedule is fired once for its first
  run, and only then does tafs cloud stop reading it as waiting; the messages kept for it run last. A tap cut off
  anywhere before that leaves it waiting, so the same tap does it again, and one run is fired, never two. When KIFF
  refuses or doesn't know the taf, or anything on the way fails, it keeps waiting and the tap is 502 `start_failed`, with
  `words`. KIFF's own "this person may not" is 403 `manage_needed`.
- **Coach hears when that first run ends,** in the chat where it was started, with its whole answer (4,000 characters at most), so it can say how it went. When no run
  began (nothing new to read, or it couldn't be fired), Coach is told that with the person's next message. A later run,
  after a first check that found nothing, isn't announced: its result is in the taf's own chat.
- **"Start it", typed or said, starts nothing:** Coach shows the card.
- **When its version or Cards can't be read,** a tap is 503 `cards_unread`. A card drawn while they couldn't be has a Start
  with no digest: once they read again it's a card out of date like an older one, so its tap is 409 `cards_unread`, the app
  reads the chat again, and that card's Start works.
- **Not now is an answer like any other,** from a device that only views too: it puts the card away for everybody who
  reads that chat, and the taf keeps waiting. Coach shows it again when they ask.

`contracts/start-card.json` has the card as served.

## A taf's question

A taf that can't go on without a word or a choice from the person its run acts for asks with kiff/agents' `ask_owner`
card (`text`, up to 4 `options`). It's words, never an approval: anything that widens the Card, pays or signs stays a
KIFF hold with the phone's signature. Every taf gets it (`show_types`, `tafdef.ts`).

- **It waits until the job's next run, or a day.** The run pauses on it (the same run, in the same chat). In a run a
  schedule started, it waits until that schedule's next run (kiff/agents reads the schedule as it is then); in any other
  run, or when the schedule is off or gone, 24 hours. The card's `until` is that time, never a fixed figure. With no
  answer by then, kiff/agents stops the run and says it stopped waiting ("before the job's next run" or "within 24
  hours"); a reply after that starts a new turn, never the old run.
- **A reply typed in its chat goes to it.** The person's message into the chat the question waits in, with no files, is
  their answer, in their words, and the run goes on where it stopped (kiff/agents' `wroteInstead`), with its request,
  its work and its counts. A spoken reply goes the same way: it's words, so it's not refused as `needs_your_phone`.
- **A choice** is `POST …/components/{id}/answer {answer, session}`, the option's value, typed or spoken. tafs cloud
  sends it with the question's own chat (`session_id`): kiff/agents refuses it from any other (409 `other_session`).
- **Only the person the run acts for answers it**, as their own chat's message. Home lists it in Needs you for them
  alone (`replies_waiting`, [api.md](api.md#replies-waiting)). A run with no person behind it (a schedule's, a door's)
  isn't listed, and it stops after its day.
- **A schedule's or an app event's question, answered in its taf's chat:** on an account that is one person's, a line they
  type under it, with no files and no page, goes to that run as the question's answer in their words. The app names the card it drew
  above the line: walking back from the input and passing over the person's own lines (sent, pending or failed), the first
  thing from the taf's side, its message, a card, a result or a held call, must be its question with no answer, or the
  line names nothing. So a second try at an answer still names it, and a line typed after the taf said something else
  never answers an older question (`answers: {run, card}` on `messages`, never on `messages/stream`, which refuses it with 400
  `answers_not_streamed`, nor on `steer`: a run that waits on its question isn't served as `working`), tafs cloud checks
  it's that run's own question still waiting, and kiff/agents takes the words for that card alone (its `answers`, the
  card's call). **With no card named, tafs cloud decides, on `messages` and `messages/stream` alike:** the newest of the
  taf's runs that nobody asked for whose own question still waits takes a line its person typed, to their live chat,
  with the same checks, only while nothing was said to the person after the question: no turn of their own chat moved
  since that run paused on it, and no run nobody asked for began since and ended with words (its `output`). A later
  firing that told them nothing, an older run that only ended since, and a door's run with its sender don't count; the
  run's own words after its question are its own. The order decides, never the words: a "Yes, please." to something said
  since goes to the chat, and the older question stays waiting. A spoken line and a watch's ask take no question they
  don't name (whoever asks that way may not have it in front of them), and a spoken line that names a timetable's
  question that gates a step goes to the phone (409 `needs_your_phone`), as one to the person's own run does. A line for
  a chosen chat or a new one keeps its stream. The answer says which question it took
  (`answers: {run, card}`; on the stream, the `session` event carries it, then `taken`), so the app can say so under the
  line. A door's or a case's line, which no person typed, never answers one. So a line reaches the run that asked whatever
  an app drew after the question (2 Jan: the run's own message after its question, and the line went to a new turn). Whether the person is alone is KIFF's count,
  read within 6 seconds; one that can't be read (late, or not answered) is never alone, and tafs cloud logs
  `people_unread` with why and how long, apart from `people_read`. Anything else, no question waiting, the card replaced or
  answered since (kiff/agents' 409 `card_not_waiting`), another person on the account, goes to the live chat as before,
  as a message of its own, with the card left as it was. The line is the person's words to the run alone: it answers no
  card's approval, and anything KIFF holds stays held. So the answer lands where it was asked, and never in a new chat that didn't see the question. A
  door's run stays as it is. A question asked in plain words, with no card, has the engine's half: on an account of one
  person, the chat's next turn is told what that run last said to them, marked as the taf's own words (`one_person`, sent
  on `messages` and on `messages/stream` alike; until 2 January the stream never sent it). Every app keeps this one rule (Android: `AppState.openQuestion`).
- **Stop ends it**, as any paused run: kiff/agents cancels a run paused only on cards, and withdraws any holds it made.
- Decided by the run's own pause state and the card's type, never by what the question or the reply says: the same for
  every taf, page and language.

## Coming back to a run at work

When the owner leaves the chat or the app and comes back while a run works, the app
picks the run back up once (`resumeChat`, `GET /v1/tafs/{id}/runs/{run}/stream`). That
stream sends the run's recorded steps (`activity`, `step`, `held`), `said` where the taf
wrote a message (the app reloads the thread), `part` `{at}` where the run went on after a
held call was answered, then `end`.

- A step the stream sends again keeps its status: a finished step never goes back to
  running.
- On `part`, the app starts a fresh live answer (`LiveAnswer.newPart`). The steps and the
  held card from before the pause stay with the answer written then, never shown again as
  the resumed run's work.
- The live answer leaves in the same update that brings its words into the thread, at a
  `part` and at the end (`readThread`'s `alongside`). Never both at once, nor neither: the
  chat's end would grow by a row and shrink again, and on Android the thread jumped back and
  forth while Coach wrote. Where the thread can't be read, the live answer goes all the same.
- On Android each row keeps one key from its first frame to its last, so the list updates it in
  place (`Chat.rowKeys`, `Chat.liveKey`): an owner's message by tafs cloud's id, which the
  stream gives at once (`<run>.in`); a taf's message `<run>.<seq>` by its run and its place
  among that run's messages. The live answer has the key its words will have in the thread, so
  the answer lands in the live answer's own row. The thread follows its end on the last row's
  height as well as on the words arriving, at once and only while the owner is at the end.

**A run Android follows to its end, never left as "…"** (Android 1.22):
- With no stream open (one couldn't open, or a run went on with none, as Coach's does once tafs cloud
  answers its result), the thread is read less and less while tafs cloud says a run is at work
  (`followChat`, `chatFollowDelay`): every 2.5 s for the first minute, 5 s to the third, 10 s to the
  sixth, then 15 s, for about 31 minutes in all.
  - Each wait is up to a fifth shorter at random, so phones don't read in step, and never longer than
    its step.
  - Nothing is read while the app is in the background. Coming back reads once, at once, so a run that
    ended meanwhile shows as ended; then the back-off goes on.
  - At 10,000 users each with a run followed this way, that's about 167 reads per run where it was 250,
    and none from phones in the background (docs/scale.md). The first minute is as before, so this
    trims a long run's tail, not the peak; the stream and the push are what lower the peak.
- A run those reads find at work that this phone hasn't followed yet is picked back up by its stream,
  which takes over from the reads.
- While a stream is open, the thread is still read every 30 s (`STREAM_CHECK_MS`), not while the app
  is in the background, and once at once when it comes back. A stream can stay
  quiet for many minutes after its run ended without saying so. Once tafs cloud says nothing is at
  work there, and the live answer has stood for more than 15 s, any read (that check, or coming back
  to the chat) drops the live answer, so "…" and Stop go and the thread shows what the run wrote.
  It also closes the quiet stream, so the next run is followed again.

## The thread and the chats list

`GET /v1/tafs/{id}/conversation` is the thread: the taf's last 5 job runs and the
person's last 5 chats, oldest first, at most 100 messages. Each message is
`{at, from: owner|taf, kind: kickoff|message|continued, text, session}`, with `work`, `door`,
`attachments` and `delivered` where they apply (`delivered`: on a job run's report, where its
result went, in tafs cloud's words, "Sent to Google Sheets · Refunds 2026 and handed to
Invoices"; the app draws it above the taf's own words, `docs/reliability.md`). With it come the components, whether the taf is at work
(`working`: also while Coach's run is parked because the person has the app, with `parked: true`,
since it goes on in this chat at Continue; a run held for the owner's approval isn't, as its card
shows it; and a run that ended or paused while this read was made is, when its answer or its card isn't in this
read yet: an app that reads on while `working` is set has it at the next one, and what it came to, `stopped` or
`failed`, comes with it), what the owner wrote to the run that it hasn't read (`steering`), and where
the latest run stopped without finishing (`stopped: {run, stop}`, where `stop` is `turn_cap`,
`cost_cap`, `max_token` for a reply cut off at its length limit, or `refused` for the AI declining to
continue; the app closes the thread with a line for it). `capped` carries the two caps alone, for apps
that read only those. A job run's report may carry `delivered`, tafs
cloud's one line on where its result went; Android draws it above the taf's words, as written
(`ChatMessage.delivered`), and nothing where none comes. A taf message with `note: true` is tafs cloud's own
line, not the taf's words (the week-one note; "Continued after a break: …" where a chat that went quiet carries on; "Skipped the 09:00 run: tafs
couldn't start it at its hour, and later was too late"): Android
draws it as a quiet centred line, whole, with no bubble and no actions, whatever its `kind`, and never counts it as the taf's
answer (`ChatMessage.Kind.note`). An owner's message is never a note. It may carry `counted` too: the run's count
from its record (kiff/agents' `tally`, summed over its tools), in tafs cloud's words, "From the Record —
done: 5 · waiting for you: 1 · refused: 2", each part at 0 left out (`countedLine`). The tally leaves out what a run still
waits for, so "waiting for you" is each call KIFF holds with no answer yet, from the run's `requirements`. The taf gives no
totals of its own (kiff/agents#421), so this is where the owner reads them, never the model's
numbers. None for a run that counted nothing. `GET /v1/tafs/{id}/runs/{session}` gives the same line
on its `report`.

**A chat that follows on from a quiet one** (`kind: continued`): a live message after the person's chat was quiet past
kiff/agents' window (30 minutes) opens a new chat, whose runs read the quiet one's last turns (kiff/agents#727, its run's
`follows`). The new chat's first item is then `{id: "continued.<session>", at, from: "taf", kind: "continued", text, session,
note: true}`: `at` is when its first run began, `text` tafs cloud's words in the reader's language ("Continued after a
break: the taf can still see the last messages above.", `chat_continued`). The apps draw it as a quiet divider, as sent; an
app that doesn't know the kind draws it as a note. Only such a chat has one: never a first chat, nor one after a chat the
person put away.

**A job that tafs couldn't start** (kiff/agents' firing `skipped_missed` with `reason: not_begun`): the whole thread, and not
one chat of it, has `{id: "not-begun.<the hour it was due, in milliseconds>", at, from: "taf", kind: "message", text, session, note: true}`
for each of the last 7 days: `at` is when the job was given up, `text` the line its page has (`work_skipped_not_begun`), in the
reader's language. A job that came late, or found the last one still working, is on the page alone. Where the firings can't be
read, the thread comes without the line, and the next read has it.

**A connection the server refused** (`refused`, on the message that carries the run's `work`): when a
connection Coach asked for in that run was refused by the connection server, and no request for the
same app went through later in the run, the message says so in three lines, all tafs cloud's words in
the person's language: `words`, the failed step's own ("Coach couldn't connect Shippo yet"); `why`, the
server's reason, scrubbed as any step's reason is (`whyOf`) and with any host name or phone number left out too (`shownWhy`: the server can quote a description a third party wrote), as a line ("Why: managed sign-in isn't set up
for this app"), left out when nothing readable is left; and `next`, what to do ("Next: ask Coach to connect
Shippo with its key instead, or to use another app."). A read Coach makes as itself while it sets up (`planque read` of a
`setup_reads` tool) that KIFF refuses for want of a Card (`no_mandate_issued`, `mandate_not_covered`) isn't the
connection failing: planque issues that Card when the owner approves, and a slow sign-in can leave it unissued while the
connection works. Its lines say so and never ask for a sign-in: "Coach's reads of Stripe couldn't be set up", "Stripe
is connected: only the reads Coach makes while it sets up weren't allowed.", "Next: ask Coach to go on without reading
Stripe first." (`step_reads_*`). When planque asks for those reads again on the connection (its grant's `setup_reads_ask`), the
connection's approval signs that re-ask's digest alone, and planque's approve of it takes the approval key behind the
fingerprint: KIFF refuses any other signature, a tap in a window included, and only then issues Setup's read Card again.
tafs cloud says it was approved only on KIFF's own record of that Card, read with the owner's session (a revision of
`setup-reads-<grant>` made at or after the ask, holding exactly the re-ask's reads), and once planque no longer waits on
a re-ask. The phone's report is device-signed and only says what happened; nothing in it counts as that record. KIFF's
record unread says "This taf's Cards couldn't be read just now. Try again in a moment." (`cards_unread`), and the ask
waits for the phone's next report.
A re-ask that can't open anything is never offered: as the chat is read, before Approve exists, tafs cloud reads KIFF's
own view of the Setup's read Card the re-ask would issue (`GET /v1/me/setup-reads/preview`, with the owner's session,
for at most 10 reads). A tool KIFF doesn't know is closed there, and only the owner saying "It only reads" opens it,
which KIFF offers where it puts `kind_floor: read` on its grant. When every one of the re-ask's reads is `gate: closed`
with no such offer, nothing opens whatever the owner taps. A tool KIFF doesn't know is one case of that, and a known
one closed there (a money lookup) is another, so Coach is told only what the view shows, never why KIFF closed it. It's
told to set the taf up without those reads, and the card is drawn answered with "Coach's reads of Stripe couldn't be set
up.", the first sentence alone, since Coach is already going on without them. It never reads "it didn't go through",
since nothing was tapped (`reaskNothingOpens` in `handler.ts`,
`reaskNothingOpensOnRead` in `approval.ts`). It happens once per showing, across phones and reads. A view that isn't
read, or one where anything opens or is offered, leaves the card as it was, and the tap decides. A Card's approval, a
first request and someone who can't manage Cards are never checked.
Not approved, the person reads what stays true: while planque still waits on that same re-ask, "Stripe is connected: the
reads Coach makes while it sets up weren't approved again: <why>. Nothing was approved. The request is kept: approve again
when you're ready." (`reask_not_approved`, never "Not connected"); a newer re-ask, the out-of-date line, to read it again;
a connection no longer connected, or a re-ask that ended with no Card issued for it (planque drops one after a day),
"Coach's reads of Stripe couldn't be set up. Next: ask Coach to go on without reading Stripe first." (`approval.ts`, the report). A tool planque doesn't serve on that connection (`tool_not_served`: a read with no reviewed row on a money app, a payment, a bill closed for good) never reached the app, so its `why` is tafs's own, never the app's "doesn't allow this": "tafs doesn't do this step with Stripe. Nothing was sent, and signing in again won't change it." (`step_connection_why_not_served`), with the same `next` as an app that lacks the access. It's taken before a retry folds the step away, so
a later read that went through (the catalog, say) doesn't hide it; a later request for the same server, description, catalog entry or reused grant (or the same app by a known name), or tools set on the same grant (even while they wait for the owner's approval),
that went through does, and so does any later connection call whose answer shows it `signed_in`, `listed` or
`connected`, so "couldn't connect" never stands under "signed in" (`Steps.connectedBy`); one showing it failed
clears nothing (`resolved`, `takeRefused` and `Steps.connectionRefusal` in
`runtime/src/cloud/steps.ts`). Both apps draw the lines under the taf's words, never folded, the first in
the failure colour, and add none of their own (`RefusedLines`). The live stream's `step` keeps only `why`.

- A job run's first message is the job's instruction, shown as a small note. When its schedule's check handed it
  items, the note says how many after the instruction ("Its check found 2 new items.", `checkStart`), never the
  items themselves: they're the app's data, kept whole in the run's input for the taf, not the owner's words. Nor does
  it show the line kiff/agents adds last for the taf alone ("[From the runtime, not your notes: …]", when its last run
  ended and how).
- **The loop card**, kiff/agents' `confirm` with id `tafs-loop-N` and `loop: {tool, pages}`, shown when a run read
  page after page of one list, comes in tafs cloud's words in the person's language: "Still reading", the read by
  its KIFF title (else "the same list", never its tool name), and **Read on** / **Stop here**, whose values stay
  `tafs_loop_continue` and `tafs_loop_summarise` (`loopCardWords`).
  The run waits on it in the taf's own chat. Android draws it there as Coach's confirm card, with tafs cloud's
  words as sent (`isTafCard`: a `confirm` that carries `loop`; any other card but `ask_coach` stays Coach's), and the
  answer goes to the taf's route, `POST /v1/tafs/{id}/components/{component}/answer` with the card's own chat
  (`AppModel.answerTafCard`). The run that goes on is followed as after any card. iPhone and iPad draw it the same way
  (`TafsCloud.LoopCard`, `LoopCardView`), with tafs cloud's words, and answer it on the taf's route with the card's chat
  (`AppModel.answerLoopCard`); the run that goes on is followed again. Once answered, the card says tafs cloud's words
  for the answer, else "Answered." (`coach.answered`), never nothing where its buttons were.
- A message that came through a door shows with its door and sender ([doors.md](doors.md)).
- `GET /v1/tafs/{id}/chats` lists the person's chats, newest first, each named by the
  start of what they asked. One tap reopens a chat.
- Coach's list reads the person's 50 most recently active sessions, and adds every chat that Home counts as
  waiting on them, however long ago it was last active: a setup left for days is in the list wherever Home counts it.
- Archiving a chat takes it out of the list and the thread, and messages no longer go
  on in it as the live chat. It isn't deleted: kiff/agents keeps it its 30 days.
  Archived lists them to reopen or put back.

### The items an answer read

When a taf's turn reads its items through the items tools, its answer shows them as rows under it (frame 4 of
`design/typed-items-mockup`). The run's last taf message in the thread carries `read_items`: the items that run's
`list_items` and `read_item` gave back, in the order it first read them, at most 20, each served exactly as
`GET /v1/tafs/{id}/items/{item}` serves it (kind, icon, title with its `by`, state, headline and the rest). An app draws a
row from the icon, the title and the state or headline, and opens the item on a tap. None comes when the run read none,
and none while items are off.

- **Ids only.** When the items tool answers, tafs cloud keeps the run's item ids (`tenant#items-read#taf#run`, 30 days,
  [data.md](data.md)), never a copy of an item. Each item is read again when the thread is read, so an item that has gone
  draws no row, and a changed one shows as it is now.
- **The item's own gate, never the chat's.** Each row is judged as the items route judges the item, on every version it
  keeps: someone who manages the taf sees each one; anyone else only sees one written while the taf read no one else's
  words, and quoting no one. A row the person may not open isn't sent.
- **Only what was read.** An id the taf typed in its words, or one `read_item` didn't find, draws nothing. A call whose
  KIFF permit names no run belongs to no answer, and is noted nowhere.
- **With the message.** Deleting the chat removes the ids with its messages. The person's export carries them only on
  the message, as `read_items: [id, …]`, and only ids of items the same export carries. The text copy has one line per
  item: "[read the item: <title> (<id>)]".
- The live stream doesn't carry them. The thread read after the answer has them.

## In sample mode

The sample taf answers as a real one does, streamed into the live answer: it thinks,
takes a step, then writes. Nothing reaches a model. `-sampleReplySeconds` slows it for
UI tests ([ios-app.md](ios-app.md#launch-arguments)).

## Reporting an answer

Any answer Coach or a taf wrote can be reported from inside the app, as Google Play asks of
apps that generate content with AI (`POST /v1/tafs/{id}/messages/{message}/report`,
[api.md](api.md)). It's for answers only, never the person's own messages, and only once tafs
cloud has an id for the answer (not in the sample).
- On Android, every finished answer from Coach or a taf (a taf's chat, Coach's and a trial's) has
  its text selectable, and under it **Copy**, which copies the whole answer and says "Copied", in
  the sample too. **More actions** (⋯) holds **Report this answer**, only where the answer can be
  reported. Opening the menu sends nothing (`AnswerWithActions`). Report opens a sheet with four reasons (Offensive, Harmful,
  Wrong, Other), an optional note of at most 1,000 characters, and **Send** (`ReportSheet`,
  `AppModel.reportAnswer`). The message's chat goes as `session`.
- On iPhone and iPad, the answer's context menu (a long press) shows **Report this answer**, in
  a taf's chat, a trial's and Coach's (`reportable`, `ReportAnswerSheet`, `AppModel.reportAnswer`).
  The same reasons, note and **Send**, with the message's chat as `session`.
- In the Chrome side panel (0.2.24, [chrome.md](chrome.md)), under each answer, **Copy** and ⋯ with **Report this answer**:
  the same reasons, note and **Send** on a screen over the panel, always with the chat's `session` (tafs cloud takes the
  panel's report only for an answer it may show there).
- Sent, the sheet says "Thanks. Someone at KIFF will read your report.", or "You've already
  reported this answer." when tafs cloud answers `new: false`. A report that didn't go says why
  in the app's words and keeps the sheet open to send again.
- tafs cloud keeps the answer as kiff/agents holds it, never the app's copy. A run's report
  (`GET /v1/tafs/{id}/runs/{session}`) carries no message id, so it isn't reported from there.
- tafs cloud keeps a report 180 days, with the answer and the person's note (`reports.ts`). **Deleting the chat erases
  the person's reports of its answers with it** (`deleteChat`), and deleting the account erases them all. The email
  that told KIFF's support of a report is the support inbox's.

## Message ids

Every message in the thread has a stable `id` (`conversation` in `handler.ts`). A run's first
owner message is `<run>.in`, and that's the id `POST …/messages` answers for the message just
sent. Every other message is `<run>.<seq>`. An app matches what it sent to the thread by that id,
and never by text or time.

**The app's own id for a message (`client_message_id`, [api.md](api.md)).** It's made by the app, before the send.
On iPhone and iPad, each message the owner composes, to a taf or to Coach, gets its own UUID, in lower case.
- **The same id goes on every path the message takes:**
  - the stream;
  - the plain send that takes its place when the stream can't open or is cut;
  - a steer to the run at work.
- **A message that wasn't sent keeps its id when nothing answered** (`UnsentMessage.messageID`): a dropped
  connection, a timeout, or a 5xx such as a 503. Retry then sends it under that id. If the first send reached tafs
  cloud after all, tafs cloud answers with what it already did, never a second run.
- **A new id:** Edit, Send again and a new message are new messages.
- **A refusal (a 4xx) gives up the id,** so Retry is a new message (`TafsCloud.messageID(_:after:)`). Among them is
  409 `dedup_key_conflict`, an id already used for other words. It comes with no words of its own, so the message
  is marked not sent with `error.sent_with_other_text`, which says to send it again as a new message. The same id
  would only be refused again. tafs cloud's own words, when it sends them, come first.
- **No id of the app's own:**
  - what a run never read (tafs cloud's `not_sent`), whose Retry sends it as a new message, under a new id;
  - an improvement's first message, which goes through `/improve`;
  - a trial's chat.
- **On the Apple Watch,** the watch makes the id for the words it sends to Coach. The phone sends it on unchanged.
  The same words sent again after no answer came keep it; other words, or the next message once answered, get
  another ([watch-app.md](watch-app.md)).

## The live line

While a taf works, the stream sends one line for the app to show (`event: state`, `relay` in
`handler.ts`). It has one `state`: `thinking`, `working` with `words`, `waiting_for_you`, or
`done`. It's sent only when it changes, and a line holds at least a second (`STATE_HOLD_MS`), so it
doesn't flicker. Waiting for the person and the end go at once.

On Android, a small spinner sits beside the line while the taf works. With the phone's animations turned off (the
animator scale at 0), a spinner stands still and reads as stuck, so there's none: the line counts the time instead, a
second at a time ("Thinking · 12 s", `Chat.elapsed`), which is a change of words, not an animation. The typing dots before
the line begins do the same.

`working`'s `words` are the step's, or the model's own short progress note before a tool call.
On Claude Opus 5.5 a line Coach writes before a tool call comes back as such a note, not as text
(kiff/agents' `update`, with the definition's `thinking: "updates"`). tafs cloud puts it on the
line as one line, cut at a word past 90 characters, without its closing mark, since the app adds
"…" after a working line's words (`noteWords`). A note replaces `thinking` at once, whatever the
hold: it's the owner's first words. The note is all of the model's the line may carry: its
thinking text is never in it, and an app doesn't draw the `thinking` events. When the run ends,
the line becomes the message's "Worked … · N steps".

The same line can come back as text instead of a note, run to run. So tafs cloud holds a turn's
text while it is still one short line (`heldLine`: no line break, at most 90 characters), and puts
it on the live line as it's written, the same as a note. If anything but a tool call comes in that
turn (more than a line, a component, the end), it was the answer: the line goes to `thinking` at
once, with no hold, then the held words go as `text`, so they never show twice, and the rest
streams. An answer waits for at most its first line. At a tool call the held text is kept as a
note: it's dropped if the run writes again after its tools or shows a card (the card speaks for
itself), and goes out as `text` only if the run ends first, and then only the last one. In the
stored thread a message its run's tool calls follow (`preToolLines`) is a note too, however long:
it isn't a message when anything follows those calls (the run writing again, a card, the owner's
answer to one, a pause). kiff/agents marks such a message `before_calls`, and one without the mark was its turn's last
(`NOTES_SAID_SINCE`), so it stays whatever comes after: the words that asked for an approval stand above what the run said
once it was given, though the approved call is recorded again between them. Only a run's final words reach the chat, so a retry or a self-correction
Coach wrote before a card never does. A run that ends with no words after its tools keeps its last
note as its message. One that ended in an error (`ERROR`, its `error` event) keeps none: the note breaks off in the
middle of the work, and `failed` says that there's no answer, and why. Read while the run is still going (kiff/agents says `RUNNING` or `PENDING`), that last note
is still a note: it isn't the run's message until the run ends (`trailingNoteRuns`, then `preToolLines` with the runs
still going). A run that waits on the owner (`PAUSED`) keeps it, as it would when ended. Only a run whose calls are
still `tool_call` events may be going (kiff/agents turns them into `called` when the run ends), and one thread read
asks about at most five such runs across all its sessions, the newest (`noteStatusReads`, `NOTE_STATUS_READS`); an
older one keeps its note as its message.

## The thread in one order

The thread also comes as one ordered list, `items` (`threadItems` in `handler.ts`). Each entry
is `{type: "message", message}` or `{type: "card", card}`, by time. A card shown again (the same id
in the same chat, in any run of it) replaces its earlier version where it first appeared, while it waits. Coach's
model names its cards, and may name a new one as it named one already answered: that is a new card, waiting, with
no answer of the old one's. Each card carries `key`, unique in the thread, and an app keys a card, and what it
took or is answering, by `key`, never by the model's `id` (which it still sends to answer). A call KIFF held is
`{type: "held", held: {exception, invocation?, run, session, at}}`, at the point it was held: only
KIFF's keys, and the app reads the call itself from KIFF. In Coach's chat, a drive's end is
`{type: "drive", drive: {id, session, task, why, words, steps, at}}`, at the time it ended: the request, why
it ended in the person's words, and each step from tafs cloud's record (kiff/tafs#568, [drive.md](drive.md)).
Every card carries `waits` when its run waits on it (`owner`, or `service` for a result tafs cloud answers), as
kiff/agents marks it; a card from before kiff/agents marked them gets the mark from its type, as kiff/agents'
lists were then (`waitsOf`). An app places a card by it, with no list of its own. An app draws `items` as
they come, and places or folds nothing itself. `messages` and `components` stay, for apps from
before.

## When each message was sent

Every chat shows when each message was sent (row 44, the owner's review; the placement follows hermes-agent's chat, a time per
message and a line where a day starts, with none of its code). Coach's chat is the same view as a taf's.

- **Under each message, its time, small:** the person's under their bubble on the right, the taf's or Coach's under its words on
  the left; a run's kickoff keeps its own line. It's `at` from the thread, in the account's zone, in the device's 12- or 24-hour
  setting and the app's language ("14:05", "2:05 PM").
- **Every other time of day on a screen follows the same setting** (kiff/tafs#2195): the decision line under a held call
  ("Approved once by you · 10:22 PM"), "next run at", "halted since" and the rest, so one screen never shows two clock styles.
  Android: `shortTime` (`model/AccountTime.kt`) reads the device's setting when the app starts and each time it comes back
  (`ShortTimeClockTest`); a line already stored keeps the time it was written with. iOS: `Date.shortTime`
  (`Design/Components.swift`), the hold alert's deadline (`HoldNotification.time`) and the alert extension's own
  `shortTime` all go through `ChatTime.time`, the chat's stamps' own clock, read each time it's drawn
  (`TimeZoneTests.testEveryTimeOfDayFollowsTheDevicesClockAsTheChatDoes`); a line already stored keeps its time too.
- **A header where a day starts:** over the chat's first message and each first message of a new day: **Today**
  (`calendar.today`), **Yesterday** (`chat.day.yesterday`), then the date in the language's own order from the platform's
  skeleton (`EEEMMMd`: "Wed, Nov 18", "Mi., 18. Nov."), with the year (`EEEMMMdy`) when it isn't this one. It replaces the
  time Android drew between parts of a thread an hour apart.
- **One rule for the phone and the watch:** `ChatTime` in `android/watchlink` (`ChatTimeTest`), with the patterns from
  `DateFormat.getBestDateTimePattern`; a pattern `java.time` can't read falls back to the language's short form. Android:
  `messageTime` and `chatDay` (`model/AccountTime.kt`), drawn in `TafChatView` (`ChatTimesTest`). The watch: docs/watch-wear.md,
  in the same account's zone, which the phone sends it (`WatchReply.Tafs.zone`), so a message reads the same time on both.
- **iPhone, iPad, the Mac and the Apple Watch:** `ChatTime` (`ios/WatchShared/ChatTime.swift`, `ChatTimeTests`), the same rule with
  `setLocalizedDateFormatFromTemplate` (`Hm`/`hm` from the device's `j`, `EEEMMMd`/`EEEMMMdy`), drawn as `ChatDayHeader` and
  `ChatSentTime` in `TafChatView` and Coach's `SetupChatView`. It replaces the time iOS drew between parts an hour apart.
  On the Apple Watch, a taf's chat (`TafChatPage`) shows the time under each earlier turn, the turn's time over each new
  one, and a header per day, in the account's zone, which the phone sends with the chat (`WatchReply.zone`), as Wear OS does;
  a phone too old to send it leaves the watch's own. A reply saying the phone is signed out drops it (`WatchAccountZone.heard`),
  so the next account reads in the watch's own zone until its first reply names one, as Wear OS does.
- **The Chrome side panel** (0.2.24, `chrome/src/chatrow.js`, [chrome.md](chrome.md)): the same time under each message and
  header per day, through `Intl` in the panel's language and the computer's zone, with the language's own 12- or 24-hour
  clock, since a browser doesn't say the computer's.

## What I'm handling

The taf's open work, one line beside its chat, so the person reads what it's on without opening Activity. Every account
has it, and no other block reads it.

- **`handling_count`** on `GET /v1/tafs/{id}/conversation`: `{open, need_you, line}`, from every open item. `line` is the
  chat's line whole, in the person's language, from `handling_line` ("Handling 11 · 2 need you", "Handling 3"): each
  language puts its own order, separator and plurals, and no app joins them. A tap opens [the full page](#the-full-page).
  With nothing open it isn't served.
- **What it counts:** the taf's open cases (waiting on the person, working, or waiting on the other side), and its
  paused scheduled runs. A paused run a case stands for is counted once, as that case. A run paused on the person (a card
  for their answer, or a call KIFF holds for them) waits on them; one that waits on nothing but a vendor's event waits on
  the other side.
- **Computed on each read, never stored:** a case that's handled or closed leaves the count on the next read. It's read
  beside the thread, each case once and none of them worded, so the chat waits no longer for it, however many there are.
- **Who sees it:** someone who manages the taf. A runs read that fails leaves the runs out; anything else that fails
  serves no line, never a failed chat.
- **The rows that stood in the chat** (`handling` and `more`, at most 20) aren't served any more: the page holds them. An
  app that knows only those draws nothing.

### The full page

`GET /v1/tafs/{id}/handling?cursor=&limit=`, for the same people (anyone else: `{groups: []}`). It answers `{groups: [{group, title, items}], next?}`.

- **Items** are what the line counts, with closed cases too: `{item, kind, state, line, since, door?, open}`.
  - `item` is a case's id (`kind: "case"`) or a run's (`kind: "run"`). `state` is `waiting_on_you`, `working`,
    `waiting_on_them`, `handled` or `closed`, and `line` is tafs cloud's own words for it, in the person's language ("Needs
    you", "Working on it"). It never holds a writer's name, subject or words, or a taf's reason. `since` is when it last moved.
  - `door`, on a case only, is the door it came in by, in the person's language, as the case list names it. The apps draw it
    as "From {door}" (`chat.handling.case_from`). It's left out when the door can't be named, and is never an address.
  - `open` is where a tap goes: `{screen: "case", taf, case}`; for a run waiting on the person, `{screen: "needs_you", taf, run, hold?}`,
  Needs you at that run's card, where its answer is (`hold`: KIFF's id for the first held call it waits on, the id Needs
  you's held cards are keyed by; none for a card, whose answer is in the chat, and then Needs you opens at the top) (Activity is a record with no buttons); for a run waiting on
  someone else, `{screen: "activity", taf, run}`, its record.
- **Groups:** `need_you` comes first and holds the items waiting on the person, whatever their date. Then
  `today`, `this_week` and `earlier`, newest first: today is the calendar day in the account's time zone (the day a
  Card's day is), and the week starts on the first weekday of the person's locale (CLDR; Monday when it can't say).
  `title` is tafs cloud's word for each ("Needs you", "Today", "This week", "Earlier"). The apps draw the titles and
  never count a week themselves.
- **Paging:** 20 items a page (every list pages at 20); `limit` 1–20 (20 when none, anything else
  clamped). The items waiting on the person count in the 20 and come first, so past 20 of them they go on, under the
  same `need_you` group, on the next page. `next` is an opaque keyset on (`since`, `item`) and which part it ended in, so
  a newer item never shifts a later page; a cursor tafs cloud didn't make is a 400. An app refreshes the head with no
  cursor, and de-duplicates by `item` across pages, keeping the newest.
- A taf keeps its newest 100 cases, so a page holds at most a few pages' worth.
- **How the apps draw it:** the chat's line above the thread, while `handling_count` is served; a tap opens the page. A
  page's row shows its `line` as served, then what names it in the account's own words only: a case's door ("From email",
  `chat.handling.case_from`, only once `door` is served) or "A scheduled run" (`chat.handling.run`, since a schedule has no
  name that is words in every language), and when it last moved. On Android a run's row opens what its `open` names: the
  run's own steps over the taf's Activity, or, for a run waiting on the person, Needs you, where its answer is (at the top:
  Android doesn't scroll to `hold`'s card yet). A row whose target names another taf, or a screen the build doesn't know,
  opens nothing and draws no chevron. On Android a read of the page that fails says why with Try again (the head again when
  none was read, else the next page) (Android: `HandlingPage.Open`, `HandlingScreenTest`). A row with no id, no line or an
  unknown kind is left out, and the rest still draw. Direction marks are dropped from what's shown, and a line of only
  marks is none. It's never in Coach's chat.

## State lines

One line in the taf's chat for each case and each paused scheduled run, written by tafs cloud from the
item's state and never by a model, so it uses no credits. It's one block of the chat: served only while
`TAFS_CHAT_STATE_LINES` is on (off by default), and it reads the cases and the runs, never the running list's output.
With `TAFS_CHAT_STATE_LINES_TENANTS` set (tenant ids, `;` between them), only those accounts get it; on with no list,
every account; off, none, whatever the list says.

- **`chat_lines`** on `GET /v1/tafs/{id}/conversation`: `[{id, kind, item, item_kind, words, at}]`, in thread order.
  - `kind` is `needs_you` (the item waits on the person), `update` (it's working, or waiting on the other side, as a
    run that waits on nothing but a vendor's event does) or `done` (the case was handled or closed, or the run ended).
  - `item` is the case's or the run's id (`item_kind`: `case` or `run`); the apps open the item by its id for the rest.
  - `words` is tafs cloud's own words for the item's state, in the person's language ("Needs you", "Working on it",
    "Waiting for them", "Handled", "Closed", and "Stopped" for a run that failed or was cancelled, never "Handled").
    It never holds a writer's name, subject or words, or a taf's reason.
  - A line carries no action. Send comes only from the case's own served actions, never from a line or its words.
- **One line per item, updated in place:** a new state for the same item replaces its line (the same `id`, a new `at`),
  so a case that goes working, then needs you, then handled is one row that changes, never three.
- **Never a turn in the taf's session:** a line is a served field of the read, kept beside the session. Reading the
  chat starts no run and says nothing to the taf, so a stranger's words never reach its model through a line.
- **Done only when a read shows it:** a line turns `done` when the read lists its case as handled or closed, or its run
  as ended (finished is "Handled"; failed or cancelled is "Stopped"). An item the read doesn't list (a run past the latest 20, or a read that failed) keeps its line as it was,
  so no line says done for something still open. An item already closed the first time it's read gets no line.
- **Kept:** up to 50 lines a taf. An open item's line is never dropped; past 50, the oldest done lines go first, and a
  done line is kept 7 days. All of it is under the account's prefix, so deleting the account erases it. The lines are written back in one conditional write; two reads at once never write twice.
- **Who sees them:** someone who manages the taf. Anyone else reads none, and nothing is kept for them. A store that
  fails gives none, never a failed chat.
