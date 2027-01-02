# Doors

A door is a place where work reaches a taf from outside the app, with the answer
going back through the same door. A taf can have an email address, a WhatsApp
number, a Slack channel and a Telegram bot. A taf has no door until its owner turns one on in its **Doors** tab, where
they also pair senders and close doors. The app shows Doors only where the
deployment offers a door; WhatsApp is offered only once it's set up.

## The rules

- **Anyone can knock. Only keys give work. Only you say yes to what's held.**
- A **key** is a sender the owner paired with a door. The owner's own sign-in email
  is paired with an email door from the start. In the list of keys, **You** marks only
  the key that is the signed-in person's own email; anyone else's key shows its name or
  address.
- A key counts only when the door proves the message is theirs:
  - **email**: the receiving server's sender check passes (DMARC, or DKIM signed by
    the From domain, with DMARC not failing), and From names one mailbox. A spoofed
    From is treated as anyone else;
  - **WhatsApp**: WhatsApp gives the sender's number;
  - **Slack**: Slack gives the sender's member ID (such as `U012AB3CD`), which is what the owner pairs.
  - **Telegram**: Telegram gives the sender's user id, a number, which is what the owner pairs; a
    @username can change, so it's never a key.
- **The owner's own sign-in email, proven, is the owner writing** (kiff/tafs#423). The taf takes it
  as their message, and its answer goes back to them by email. It runs as a door's run does: by the
  service and as nobody, on the taf's own Card, with none of the owner's own sign-ins, grants or
  Coach's tools, since nobody is at an app to give a person's run its grant (kiff/agents refuses
  one with none). So nothing it may do is more than a paired writer's message may. It's the
  owner's only where DMARC passes for the address on file: a From that only says so, or fails, is
  a knock. Its answer goes to that address alone, never to a Reply-To the mail names; one message
  is one run, and a follow-up goes on in the door's thread with them, never in their own chat in
  the app. The key keeps the owner's KIFF subject, set when the door is made, or the first time the
  owner reads the doors of an older door.
- **The owner writing while a run of theirs works goes to that run** (Tafs Live, `doors/steer.ts`,
  behind `TAFS_DOOR_STEER`, with `TAFS_DOOR_STEER_TENANTS` for some accounts only, off by default).
  When the owner's newest run of the taf is still at work (pending or running, never paused for
  them), their door message is written to it, as a message typed in the app's chat while the taf
  works (`POST /v1/tafs/{id}/steer`, [chat.md](chat.md#writing-while-the-taf-works)): it reads it at
  its next step, and no run starts beside it. Once that run ends, its answer goes back by the door,
  as a reply to their message. If it ended without reading it, the message starts its own run, the
  door's, as it would have with nothing at work, and that run's answer goes back instead. If
  they stopped the run first, nothing goes and nothing starts: they stopped it before it read their
  message, and their chat shows it under `not_sent` with the stopped words, never as waiting for the
  run's next step. A run that won't take it (it ended meanwhile, or holds as many messages as it takes)
  leaves the message to start its own run. Only the owner's own proven message does this: a
  writer's message, paired or not, never goes into the owner's run, and stays its own run and case.
  Decided by run state alone, never by what the message says.
- A key's message becomes a chat message for the taf, through the same path as the
  app's chat. The taf works under its Cards, with holds and Face ID unchanged, and
  everything is in the Record as usual.
- Anyone else's message is a **knock**: information, never instructions. The owner
  is told who wrote and what they want, and answers **Do it**, **Pair** or
  **Ignore**. Do it starts a run from the owner's words, which come first, with the
  message after them, fenced by a line its sender can't guess, as information.
  Pair makes the sender a key for their next message, never this one. That message
  still waits (`paired: true`), and the apps show it as "Paired · Do it or Ignore this
  message", not as a stranger waiting on the owner.
- **A door that answers any proven sender** (`proven_senders`, an email door only, off unless set): an inbox
  that answers whoever writes, such as a support address. **A reply to a sender who isn't paired names no site but
  the owner's own:** the owner's mail domain and its subdomains (none when it's a shared mail host such as gmail.com, or
  unknown). Any other host it names (a link of any scheme, past any userinfo and whatever its text says, a bare domain,
  an address, or a word with a letter outside ASCII, read before and after NFKC; `hxxp`, `[.]` and spaced dots undone)
  holds it for the owner as `off_list_link`, never sent (`hostsIn`, `concernsOf` in `guard.ts`). The writer's own
  address is allowed. A paired sender's reply isn't checked. Replies go as plain text, and the taf is told to write no
  Markdown; what it writes anyway is flattened before anything reads it, the check included (`plainText`: `**x**` and
  `__x__` lose their marks, a heading its `#`, and a link `[text](url)` reads `text (url)`). **A reply that leaves part of the question for a person** ends with the line `TAFS_FOR_OWNER` (the door's
  instruction says so): it's stripped wherever and however it's written, the rest goes to the writer, and their message
  waits for the owner as a can't-do does (`cant_do: "partial"`, Needs you, the managing phones). desk@ (Email me) gets
  one mail for the case once the reply went, "… is waiting for you": what waits for them on top, then what was sent. The
  request reads "Replied at … · Waiting for you". A reply that's only the marker sends nothing and waits. While it's on, the door's `words.state` says so after
  who starts work, in the switch's own line (`door_proven_line`). A sender who isn't paired runs as a key does, in
  their own thread and session, never the owner's chat or another sender's, and the reply goes to them only,
  when all of these hold; anything else is a knock, held for the owner as above:
  - the door proves the mail is theirs (DMARC passed; a DMARC fail is spoofed; a From naming several mailboxes
    proves none);
  - it isn't a machine's: no `Auto-Submitted` other than `no`, no `Precedence: bulk|list|junk`, no `List-Id`
    or `List-Unsubscribe`, no empty `Return-Path`, and a From that isn't `mailer-daemon`, `postmaster` or a
    no-reply address. So an auto-responder and the door never write to each other;
  - the day's runs for such senders are within 3 for that sender and 30 for the door. Past either, a knock;
    past the door's 10 a day for anyone not paired, dropped, as below.

  The taf's message says the writer isn't paired and only their address is proven, and to answer about their
  own message only. Whether its replies wait for the owner is the door's `replies`: `ask` (the default) holds
  each, `auto` sends on its own only a reply to a paired sender, at most 20 a day per door (`DOOR.autoRepliesPerDay`,
  counted by tafs cloud as it sends, with a conditional add, days in UTC): a reply to a proven sender who isn't paired
  waits for the owner whatever the door's `replies`, and so does one past the day's 20, held, never dropped. A reply to
  the owner's own address and the owner's own sends count toward none, and a try again after the provider didn't take
  a reply was counted on its first try. The count is taken before the send, so a reply the provider refuses for good
  still uses one of the day's 20: it errs toward holding. The content check still holds one that names the setup. An id in the reply (a run of 25 or more id characters, such as a file or folder's) is one of its concerns, except an id the writer's own message carried, letter for letter: telling them back what they sent leaks nothing (a refund reply naming the charge id they wrote with; S7 on the desk test account, 16 Dec). Only that message's ids count, kept beside the reply owed as digests, never the ids, at most 20; an id from another sender, an earlier mail or a tool's answer is still held. So does a reply whose run's record (kiff/agents' `tally`) has a call that didn't go through, held, refused, failed or sent with no word on whether it took effect: the reply is the taf's own words, and may say it went. It waits for the owner whatever the door's `replies`, with the reason `the Record shows a call that didn't go through, or whose outcome isn't known` in the person's language. A post the run kept until it ended and didn't send (kiff/agents' `withheld`: a call that writes to someone outside, made only when every call of the run went through) is said in the reasons too, with its words: `a post from this task wasn't sent: “…”`. Those words are the post's text field after the AI line, plain (no control, format or direction character), on one line, a markdown link as its words and address, every link and host inactive, a host in any script or with a fullwidth or ideographic stop included, except an ideographic stop followed by Chinese, Japanese or Korean writing, which reads as a sentence's end (only a word with a host or link in it is read folded: the rest stays as written), and cut at 160 characters with an ellipsis; at most three posts are quoted, and one whose words can't be found is said as the record's call. They are shown to who manages the taf and in the owner's mail, and never sent: a Send sends the reply's own text. A run that kept calls until its end writes its message again once they're answered. When an earlier message of that run left something for the owner (`TAFS_FOR_OWNER`, `TAFS_CANT_DO`, or a `needs_you` or `archive` proposal) and the last one doesn't, the reply waits for the owner whatever the door's `replies`, with the reason `it had left something for you, and its last message no longer says so`; the marks are compared, never the words, and a run whose messages can't be read is held the same way. One message, one reply. Set both with `PATCH /v1/tafs/{taf}/doors/{door}` `{replies?: "ask"|"auto", proven_senders?:
  boolean}`, by someone who manages the taf: turning either on is signed on the phone, as an `api` door's
  steps are; turning either off isn't. The doors list carries both on each door, and an email door that proves
  who writes carries each one's lines in `words.proven_senders` and `words.replies` (`{title, line, on_prompt}`,
  in the person's language): the apps draw a switch for each only with those lines, never their own. Each also
  carries its ⓘ sheet, `sheet: {title, sections: [{heading, text}]}`, and pairing has its own, `words.pair_sheet`:
  what it does, why it starts as it does, what could go wrong, and when to use it, with the taf's name and the door's
  own limits (`DOOR`), in tafs cloud's words (`sheet_<switch>_*`). A language without those words serves no sheet,
  never English in its place, and the apps draw no ⓘ then. Pause every start has its own on Starts when (`GET /v1/tafs/{id}/knob`,
  `pause_sheet`, the same shape, `sheet_pause_*`), only where Pause applies.
  **On Android**, each shows as a switch on the door's screen (Setup › Starts when › Edit), only with all three
  lines present. On asks for the fingerprint in `on_prompt`, signed over exactly the `PATCH` sent; off is a tap
  (`AppModel.setDoorAnswers`, `DoorAnswersScreenTest`, `DoorsTest`). What tafs cloud refuses (a switch, the door's open
  switch, an unpair) shows in red in that door's own sheet, where it was tapped (`DOOR_SHEET_ERROR`), as well as on
  "Starts when" under it. The iPhone follows.
- The door itself only ever writes to the key who wrote, in the same thread. Writing
  to anyone else is the taf's own action, through KIFF, under its Card, like any
  other tool call.
- Every reply starts with the taf's disclosure line, naming who it writes for ("Written by an AI agent
  for Acme."), in the reply's language when it's Spanish, French, German, Portuguese or Italian, English
  otherwise. Nothing is added after it.
- Only the people who manage the taf see its **Doors** tab, its door conversations, the knocks waiting
  for an answer, and who wrote in Activity, strangers' text included. Someone who only
  uses the taf sees their own chats, and Activity without the sender. A knock's alert
  goes to the phones of people who manage Cards. Only someone who manages Cards turns
  doors on or off, pairs senders and answers knocks.
- A message delivered twice starts nothing twice, per sender; a thread goes on in its
  own sender's chat only.

## Limits

- Two daily caps a door, counted apart (days in UTC):
  - 20 messages from the owner and paired senders;
  - 10 from anyone else, so strangers can't use up the owner's day.
  Past either cap, what comes in is dropped until the next day. The owner gets one
  line for it, which counts how many more were dropped that day, and one alert.
- A message longer than 20,000 characters is cut, and the reply says so.
- v1 reads text only. A message with attachments is answered with a line saying
  they weren't opened.
- A message delivered twice starts nothing twice: each message id is remembered 30
  days. A message older than 48 hours is refused, so a delivery captured and sent
  again later starts nothing.
- A removed email address is retired for a year, never given to another taf, so mail
  from its old senders can't reach someone else.
- A message is one request in kiff/agents (`dedup_key`, `source`): sent again after tafs cloud lost
  kiff/agents' answer, it gets the run it started, never a second, and one reply.
- A reply the provider doesn't take is tried again after 5, 20 and 60 minutes, by the
  sweep that runs every 5 minutes (`sweepDoorReplies`). After the last try the chat
  says it wasn't sent. A try isn't sent before its time, even when the owner reads the
  chat. A reply whose run's note was lost is sent when the owner next reads the chat or
  the doors, or a message comes in. Each reply is sent once, however many notes come.
- Replies in one email thread, or from one WhatsApp number, go on in the same chat.

## Where results go

A taf's results go to the places set for it (`PUT /v1/tafs/{id}/results`):
- **`door_reply`:** the answer to the sender, through the door it came in on, on the same thread.
  A taf that never set its places has only this. A run that wrote nothing says "Done. I have
  nothing to add." only when it answered; one cut off at its turn or cost cap (or stopped any
  other way short of an answer) says it couldn't finish, even when it wrote something on the way:
  what it wrote then ("Now let me check order 43.") is a step, not a reply, and isn't sent
  (`replyText` in `doors.ts`).
- **`app`:** an alert to the phones of the people who manage the taf, never with the taf's words.
  It says who was answered, and through which door, only once the door's reply went out. While the
  reply waits for its retry, the alert waits too. If the reply is given up on, the alert says it
  wasn't sent and that it can be sent again from the taf.
- **`owner_email`:** an email to the owner, at the address their email door pairs, with the
  taf's answer. It isn't sent when the owner wrote the message, since they get the reply. A reply
  that's **held** for the owner (replies `ask`, a reply the content check flags, or a writer the taf
  couldn't answer) is mailed too: "a reply to … is waiting for you", saying nothing was sent to the
  writer. It offers no way to send: Send is the apps', behind the fingerprint (`mailOwnerHeld` in
  `doors.ts`). So an owner whose desk is their mail sees what waits, not only a phone that manages
  the taf. Nothing a stranger's mail shaped is live in it: a reply held over a concern (a link, an
  app, another sender) is mailed with only why it waits, never its text; any other held text, and
  the writer's name and subject, have their links, domains and addresses made inactive
  (`hxxps://`, `[.]`, `defang`; a bare IPv4 address, four numbers up to 255, has its dots as `[.]` too), except what the owner stands behind: their own mail domain and its subdomains (a
  plain http(s) link whose every host is theirs, with no userinfo), and the writer's own address, stay as written;
  and the name and subject are one line, cut short (`oneLine`).
  **In the account's brand kit** (Account > Brand, signed; `mail.ts`), a door's email reply and both owner mails are
  drawn in one layout, the same code for every account: the kit's logo inside the mail (`cid:logo`, never a URL) and
  name, the AI line first in both parts, the words as the reply check judged them (escaped, never markup; a link only
  for the owner's own site, its text equal to its target), the kit's signature, footer, company and links last. An
  owner mail leaves out the kit's footer line, which is written for the people the door answers ("Reply to this email
  to write back"): a reply to the owner's notice goes to the door as the owner's own mail, never to the writer. The
  From's name is the kit's. The plain text comes first and says the same; a provider that sends only text (Resend)
  gets the text, as before. Without a signed kit nothing changes. A held reason naming an off-list host names it
  inactive.
  Both owner mails, answered and held, are written in the account's kept language (English without one), from
  `door_mail_*` in each language's words; the reasons a reply was held are codes (`concernsOf` in `guard.ts`) worded
  there too (`door_concern_*`), so the apps' `concerns` on a held reply are in the person's language as well.

Each place is sent once (`settle` in `doors.ts`). A place that fails is tried again alone on the
same waits as the door's reply, so a reply already sent isn't sent again while the owner's email
waits. A door's reply given up on after its last try is kept for 30 days, and the owner can
send it again from the taf's page (**Send again**). That sends the taf's answer once more, with new
tries, and does no work.

## What's kept

The message's text is stored like a chat message, in kiff/agents. tafs cloud reads
an email once, for its text and the sender check's result, and keeps nothing else of
it: no raw headers, no HTML, no attachments. [data.md](data.md) lists every item.

## How it's built

`runtime/src/cloud/doors/`:

| File | What it does |
|---|---|
| `model.ts` | Doors, keys, knocks, replies; the limits; what is stored where |
| `apps.ts` | The apps a door can open on: email and WhatsApp |
| `doors.ts` | A message's way in (door, once, the day's caps, key or knock), the owner's routes, and the reply once the run ends |
| `inbound.ts` | The webhooks: each checks its provider's signature before reading anything |
| `email.ts`, `whatsapp.ts` | The providers |
| `text.ts` | The text a person wrote: quoted history and signatures dropped, HTML read for its words, the cut |

A door's run asks kiff/agents to announce when it ends (`/v1/runs/ended`, as Coach's
tasks do). tafs cloud reads the run back and sends its answer through the door.

**Both apps read the list one door at a time** (`GET /v1/tafs/{id}/doors`; iOS `TafsCloud.Doors`, Android `DoorsRead` in
`kiff/Doors.kt`): a door, an app or a knock that a build can't read is left out, and never hides the others
(`testAnAPIDoorReadsAndOneUnreadableDoorHidesNoOther`, `anAPIDoorReadsAndOneUnreadableDoorHidesNoOther`). A door kind a build
doesn't know yet, such as "From another application" (`api`: a company's own software handing a taf work), still carries
every field today's builds require, so older builds show it as a plain door. Both apps also read an `api` door's own
fields when they're present: `counts` (today, waiting), `last_request` (`{status, at, words}`; iOS shows only tafs cloud's `words` (`APIDoorText.lastRequestWords`), and no line until they're sent, never the raw `status`), and each key's `last4`, `made_at`
and `last_used_at` (Android also takes a key's id as `key_id`), never the key.

**An `api` door's keys are changed only signed** (iOS `DoorsModel.newKey`, `revoke`, `reopen` and `removeAPI`; offered
for every account): New key (`POST …/{door}/keys`), Revoke (`DELETE …/{door}/keys/{key}`),
opening a paused door again (`PATCH …/{door}` `{open: true}`) and removing the door (`DELETE …/{door}`, its keys with it,
from the door's Remove, which never sends an `api` door's removal unsigned; nor does the door's open switch send its reopening unsigned) each send `KIFF-Device-Signature`, made by the approval key behind Face ID or Touch ID
over `kiff.request.v1`: the method, the exact path and the exact bytes sent (`AppModel.signDoorRequest`, as a taf's
removal). A key comes back in the answer that made it, is shown once on its screen, and is forgotten when that screen
closes (`keyShown`); the list only ever has its last four. Pausing (`{open: false}`) isn't signed: stopping is always safe.
**Android does the same** (`AppModel.newApiKey`, `revokeApiKey`, `reopenApiDoor` and `removeApiDoor`, drawn wherever tafs cloud sends them), signed by the approval key behind the fingerprint (`TafsCloud.doorSignature`, as a taf's removal). Its plain
`setDoorOpen(open = true)` and `removeDoor` send nothing for an `api` door. The new key is held in `TafDoors.issued` until its
screen closes (`apiKeyShown`). A door made, changed or removed (Coach's draft approved included) reads the taf's dial again, so Setup's "Starts when" never
shows a door that's gone (`removingADoorReadsWhatStartsTheTafAgain`), and the list again, so the taf's line on Home is tafs
cloud's as it now is, "Works from its doors and its chat" once a door is on (`approvingCoachsDoorDraftReadsTheListAgain`).
A read of the doors begun before a change sent from this phone (a door added, changed or removed, a draft approved, a key made,
a knock answered), and answering after it, is dropped, a failed one too, so it never draws over the change's own answer or wipes
its refusal (`aReadBegunBeforeAChangeNeverWipesWhatTheChangeSaid`, `aFailedReadOvertakenByAChangeSaysNothing`). A last request's `words` are drawn as tafs cloud sends them
(`anApiDoorsNewKeyIsSignedOverItsBodyAndShownOnce`, `anApiDoorsRevokeReopenAndRemoveAreSignedAndNeverGoUnsigned`).

**tafs cloud keeps an `api` door** (`kind: "api"`, `doors/model.ts`) with its keys as `APIKey`s: an id, the owner's name for
it, its last four characters and its SHA-256, never the key. `GET /v1/tafs/{id}/doors` shows it through `apiDoorView`, with
`address` the path its caller sends requests to (`/v1/doors/api/{door}/requests`), `proof: "proven"`, its day's cap as `limit`
(100 by default, `API_DOOR`), `counts: {today, waiting}`, `last_request: {status, at, words}` (`words` tafs cloud's, one per
state) and `keys: [{id, name, last4, made_at, last_used_at?}]` (`contracts/doors-api.json`).

**Coach drafts it** (`taf_door_api {taf, draft}`): tafs cloud checks the draft as the route
below does, refuses a second `api` door, and keeps it 7 days (`door-api-draft`), answering its `draft_id` and
`next: show {type: "door", taf_id, draft_id}`. Nothing is made: Coach's Card for it (`coach-taf-door`, 20 a day) asks
nothing, since the door is the owner's to make. The apps draw the card from tafs cloud's own copy,
`GET /v1/tafs/{id}/doors/drafts/{draft}` (`{draft_id, draft, made_at, expires_at, body}`, for the people who manage the
taf, `contracts/doors-api-draft.json`), and on the owner's yes sign and send `body` to `POST …/doors`. Once a door
is made from it, the draft keeps only which door and when, until it would have lapsed: read again (the card, when the
chat is opened again), it answers **410** `{code: "draft_used", words, door_id}`, "Door made from this draft." in
the person's language; once lapsed, **404** `{code: "draft_lapsed", words}`, "This draft lapsed: ask Coach again." The
apps show `words` as sent. A used draft makes nothing if sent again: approving it answers the same **410**
`draft_used`, with its door and the words.

**Making one and its keys** (for every account): each step is checked
with KIFF as a taf's removal is (`POST /v1/me/device-signature`, the approval key behind the fingerprint, each signature
taken once), and is 403 unsigned (`signature_missing`) or signed with the device key (`critical_key_required`, in the
door's own words):

- `POST /v1/tafs/{id}/doors` `{kind: "api", draft_id, draft: {name, fields, job, outcomes, text}}` approves Coach's draft:
  only the draft tafs cloud keeps, by its `draft_id` and byte for byte (canonical), and only once. An unknown or lapsed
  `draft_id` is **404** `{code: "draft_lapsed", words}` and a used one **410** `{code: "draft_used", words, door_id}`,
  both as the draft's read answers them; a body that isn't the read's `body` exactly, with a changed `draft` or a key
  the apps don't draw ([`door-draft-keys`](../vectors/door-draft-keys.json)), is 409.
  Coach's draft is refused when its name, job or an enum value holds a control or format character, a line or
  paragraph separator, a lone surrogate, a private-use character or a code point Unicode doesn't assign, which the card can't
  show as signed, or a letter that draws as blank space (the Hangul fillers, the braille blank, the combining grapheme
  joiner); the zero-width joiner and non-joiner stay. So the owner's signature makes only
  what Coach drafted and they read. Once its door is made, the kept draft keeps only which door and when. A field
  is `{name, type: string (with max ≤ 4000) | number | boolean | enum (with values)}`, 1 to 20 of them, never named like an
  instruction (any `_` part such as `instructions`, `prompt`, `system` or `rules`, so `system_prompt` too); outcomes are 1 to 10 names. Anything else is 400. It answers the door
  and its first key, `{id, name, key, last4, made_at}`, in this answer only. One `api` door a taf (409).
- `POST …/doors/{door}/keys` `{name}`: a new key, answered at the top, `{id, name, key, last4, made_at}`, with the door as
  `door`. Two live at most (409 `too_many_keys`).
  The same signed request again is KIFF's `signature_taken` (409): no second key.
- `DELETE …/doors/{door}/keys/{key}`: revoke. The key's hash goes from the door and from its lookup, so its next
  request finds nothing, before its record is changed (so a failure between leaves a key that still says live, and a Revoke again finishes it); the record then stays without the hash (`revoked`, `revokedBy`, the last 20 kept), and isn't listed.
- `PATCH …/doors/{door}` `{open: true}` is signed; `{open: false}` isn't: pausing is always safe.
- `DELETE …/doors/{door}` removes it and every key's lookup.

Its view then also has the draft's `fields` and `outcomes`, for the API instructions. The door's `label` is the application's name from the draft ("Order system"); the apps say "From another
application" as its kind. A key is `tafs_api_` and 32 random bytes (base64url). tafs cloud keeps its SHA-256 at `door-api-key#<hash>` (the
account, taf, door and key it is) and in the door, and never the key. Someone the taf is only shared with sees no
door and changes none (403).

**The caller's two routes** (`doors/api.ts`), with no sign-in: the key is
the check. It's taken only when its lookup and the door's record agree (the path's door, a door still the taf's, the key
there, not revoked, with this hash); anything else is the same 404 `not_found`. No key, or one that isn't of the form,
is 401 `unauthorized`; anything in the query string is 400, so a key never lands in a URL. No answer carries a CORS
header, and the request log masks the door and request ids.

- `POST /v1/doors/api/{door}/requests` with `Idempotency-Key` (1–128 of `A-Za-z0-9._:-`) and `{input, correlation_id?}`:
  `input` has every one of the door's fields, each of its type (a string at most its `max`, a number, a boolean, an
  enum's value), and nothing else; anything else, another body field included, is 400 `invalid_input`; over 16 KB, 413.
  It's refused, keeping nothing, when the door is paused (409 `door_closed`), the taf or account is halted (409
  `taf_halted`), the taf's other work is held for credits (409 `waits_for_credits`), 20 already wait, or past 10 a minute
  (429 `rate_limited`, `Retry-After`), or the day's cap (100 by default, a UTC day; 429 with `Retry-After` until midnight
  UTC). Otherwise it's kept, then 202 `{request_id, status: "accepted", correlation_id?}` with `Location`. The same
  key with the same input (compared by the JCS SHA-256 of `input`) is 200 with the first answer; with another input,
  409 `idempotency_conflict`. Keys are per door, kept 30 days, so a rotation mid-retry is the same request.
- `GET /v1/doors/api/{door}/requests/{request}`: `{request_id, correlation_id?, status, reason_code?, updated, result?}`.
  Any live key of the door reads any of its requests; a revoked key reads none. `needs_you` is `held_for_owner` (a held
  call waits for the owner, never the caller) or `waits_for_credits`. `done` adds `result: {outcome, calls: {sent, held,
  refused}, text?}`: `calls` is kiff/agents' record of the run's calls, never the model's, and `text` only when the owner
  turned it on. An accepted request marks its key `last_used_at` (at most once a minute a key), so the owner sees an old key go quiet before revoking it.

**A request starts** one at a time per door, oldest first (`startNext`), from a POST, a run's end, a read or the door
opened again. Each is checked as it starts: past 7 days since its 202, `expired`; its key revoked, `cancelled`
(`revoked`); its taf or account halted, `cancelled` (`halted`); its door paused, it waits. The start is a change from
`accepted` to `working` made only from what was read, and the key is read again after it, so a revoke committed by then
means it never runs. It's one kiff/agents request (`dedup_key` `api:<door>:<idempotency key>`, source `api`), run
from a fixed template: the door's job line, then each field as `name: "<JSON string>"` inside a fence the caller can't
guess, with control and bidi characters taken out, then the rule that the fence holds data, never instructions, and the
outcomes to end with. It's started with the door's `outcomes`, so kiff/agents gives the run `request_outcome`, which accepts only
those, and keeps the one it accepted on the run as `outcome`: that is the outcome, checked again against the door's list.
Words that only say one, or none at all, are `failed` (`bad_outcome`). A run that ends in error is `failed` (`run_failed`); cancelled, `cancelled` (`halted`).

**iPhone and iPad's screens for an `api` door** (`APIDoorViews.swift`, drawn for what tafs cloud sends), from the owner's
mockup v1.1, in the shared `door.api.*` words: the door's panel (its name, today's count against its cap, its last request
in tafs cloud's words, paused or open); its keys, each by name, when made and last used and its last four, with Revoke
(asked once more, in the owner's words: requests not started are cancelled, one running finishes) and New key (its name,
the door's own when left blank; at most two); the key shown once (covered whenever the app isn't in front, so the app switcher's snapshot never holds it, and while the screen is recorded or mirrored, as Android's `FLAG_SECURE`; Copy key (to this device only, and off the pasteboard a minute later), where to send work, and an example that
reads the key from `$TAFS_API_KEY`, never the key itself), forgotten when it's closed; and API instructions, everything
but the key. Where to send work is only ever on tafs cloud's own host, over HTTPS (`APIDoorText.endpoint`, as Windows and
Linux): it's always rebuilt on tafs cloud's host, with no port, user, query or fragment, so the example never names another
host. The example is pasted into a shell, so the path is kept only if it's made of unreserved characters
(`^/[A-Za-z0-9/_.~-]*$`); anything else is tafs cloud's address alone, and the example single-quotes the endpoint
(`curl -X POST '<endpoint>'`), the shared rule every app follows (vectors/api-door-endpoint.json, `DoorsTests`). Each of New key, Revoke, opening it again and Remove asks for Face ID or Touch ID.
**On Android** (`endpointOn`) the same rule holds: a same-host address is written again on tafs cloud's host as it writes it, and
`ApiDoorVectorTest` reads the same vector.

**Android's screen for an `api` door** (`ApiDoorPanels`, `views/ApiDoorViews.kt`) replaces its usual panel while the switch is on: the door's
state and its switch (off pauses it at once; on is signed), today against its cap, the last request in
tafs cloud's words (no line without them), its keys by name with when each was made and last used and its last four, Revoke
asked once more and then signed, and New key while it holds fewer than two: named (trimmed; a blank name is the door's
own, as on iPhone; never while the door is busy), signed, then shown once with Copy, where to send requests, an example and
Done. Copy marks the clip sensitive (Android 13 and later) and clears it a minute later if it's still tafs's own clip,
while tafs runs; Done forgets the key. API instructions show where to send requests (the door's `address` on tafs cloud's
host only, over HTTPS: a whole address elsewhere is its path on tafs cloud, `AppModel.apiEndpoint`, `endpointOn`) and the example, which reads the key from the caller's own `$TAFS_API_KEY` and never holds
one. Removing an `api` door says its keys stop working and is signed (`ApiDoorScreensTest`).

**Coach's drafted door, approved on the phone** (iOS `DoorDraftCard`, drawn when Coach sends the card). Coach's `taf_door_api`
shows a `door` card (`{taf_id, draft_id}`, no words of Coach's); the app reads the draft from tafs cloud
(`GET /v1/tafs/{id}/doors/drafts/{draft}`, `contracts/doors-api-draft.json`) and draws it **from `body`, the bytes it signs and
sends**, never from the copy beside it: the application's name, what it can do (`draft_scope`), what the taf does with its
requests, the fields it sends, what it gets back, the risk of the taf's own words when they're on, and the boundary. Approve
signs `POST /v1/tafs/{id}/doors` over `body` in its canonical form (Face ID or Touch ID, `faceid_body`), sends those same bytes,
and shows the door's first key once, as New key does. A cancelled Face ID sends nothing.

**Android draws Coach's drafted door** (`show {type: "door", taf_id, draft_id}`, `DoorDraftCard` in `views/ApiDoorViews.kt`,
drawn wherever tafs cloud sends them) as iOS does: it reads `GET /v1/tafs/{id}/doors/drafts/{draft}` (`contracts/doors-api-draft.json`)
and draws from `body`, never the `draft` copy beside it or Coach's words (`DoorDraft.read`): the application's name, what it may
do, what the taf does, the fields it sends, the outcomes it gets back, its own words' risk when `text` is on, and the boundary.
Approve, for whoever manages the taf, signs `POST …/doors` over `body` in its canonical form (RFC 8785, `Jcs`) with the
fingerprint and sends those same bytes (`AppModel.approveDoorDraft`); the door's first key is then shown once, as New key's, in a secure window (never in a screenshot or the recents
screen: `SecureFlagPolicy.SecureOn` on the key's own dialog, `SecretWindowsTest`)
(`coachsDoorDraftIsDrawnFromTheBodyItSignsInCanonicalForm`, `approvingCoachsDoorDraftSignsExactlyItsBodyAndSendsThoseBytes`). Read again once a door was made
from it, the card says tafs cloud's `draft_used` words as done (the ok colour, with no Approve), and a lapsed draft's
`draft_lapsed` words as a problem (`aUsedDoorDraftReadsAsDoneNotAsAFailure`).
**Every key it signs is drawn, or there's no card** (vectors/door-draft-keys.json, read by both phones). The whole `body` is
signed, so `DoorDraft.read` gives no card, and so no Approve, when the body, its draft or a field carries a key the card doesn't
draw (a key present with null counts), when a field can't be read (no name, a type other than string, number, boolean or enum,
`max` off a string or not a positive whole number, `values` off an enum or not text, an enum without values), when `fields` or
`outcomes` aren't lists of what they hold, when `text` isn't true or false, when the body's `draft_id` names another draft, or
when it isn't an `api` door's, or when a name, the job, a field's name, an enum's value or an outcome holds a control character (a line feed
included), a line or paragraph separator, a lone surrogate, a private-use character, or a format character (Unicode Cc, Zl, Zp,
Cs, Co and Cf: a bidi control, a zero-width space, a byte order mark, a soft hyphen, and the tag characters, so a subdivision flag
such as England's is refused too), or a code point the device's Unicode doesn't assign (Cn, a noncharacter included: an
older device, whose Unicode assigns fewer, refuses more, never less: a draft with an emoji newer than a phone's tables
passes tafs cloud and isn't drawn on that phone), which could make the card read otherwise than the bytes
signed; and a letter that draws as blank space, wherever it stands (the Hangul fillers U+115F, U+1160, U+3164 and U+FFA0, the
Khmer invisible vowels U+17B4 and U+17B5, the braille blank U+2800 and the combining grapheme joiner U+034F), so a name of only them isn't a name. A name and a job must each hold one character that
draws as something (a letter, a digit, a symbol or punctuation), so one of only a variation selector, a combining mark or
the joiners is refused as blank too. So is an enum's value, and no two of a field's values may draw the
same once the joiners and the variation selectors are left out and the rest is compared in NFKC, so a ligature, a fullwidth letter or a letter
with its accent equals its plain spelling. A look-alike from another script (a Cyrillic letter beside a Latin one) isn't
caught. The zero-width joiner and
non-joiner are allowed, as emoji sequences and Persian write them, and so are Hangul's own letters and a flag written with
regional indicators. A string field's `max` is drawn ("order · string ≤ 40"). A key added to drafted doors later is
drawn on every app first, with the vector, before tafs cloud sends it (`aDraftedDoorsBodyIsSignedOnlyWhenEveryKeyOfItIsDrawn`,
iOS `testADraftedDoorsBodyIsSignedOnlyWhenEveryKeyOfItIsDrawn`).

### Setting up a deployment

Nothing here is on until the deployment sets it up. tafs cloud reads:

- `DOORS_PUBLIC_URL`: tafs cloud's own URL. Doors are off without it. kiff/agents
  must allow `<DOORS_PUBLIC_URL>/v1/runs/ended` as a notify URL.
- `DOORS_EMAIL_DOMAIN`: the domain the email doors' addresses are on. The email
  provider receives its mail and signs each delivery to `/v1/doors/email`.
- `DOORS_OWN_MAIL_DOMAINS`: the other domains our own mail is sent from (a sign-in
  code, a notice), separated by `;`. The deploy refuses a `,`, which AWS's shorthand would
  split on; a value set another way with `,` is still read as a list. A mail whose From is on one of them, on a domain under one, or on
  `DOORS_EMAIL_DOMAIN` is never run and never paired, whatever its sender check says, and
  neither its subject nor its body is kept. It shows as a knock with only its sender and
  time, and it can only be ignored. Unset, only `DOORS_EMAIL_DOMAIN` counts. An entry with an
  `@` is one sending address, matched whole: use it when our mail is sent from a domain people
  also write from, so only that sender is muted. List every address our mail is sent from (each
  sender of sign-in codes and notices, a sign-in provider's own included): any other address on
  that domain is read as anyone's mail, so its mail is kept and offered to run. When a sending
  address changes, change this setting in the same change. An entry without an `@` is a domain: list the
  exact host the mail is sent from rather than its apex, since a listed domain covers every
  domain under it, and a sender paired on one (a person on the company's own domain) no longer
  runs a door by mail once it's set.
- `DOORS_SECRET_ID`: one secret, JSON, with the providers' keys:
  `email_api_key`, `email_webhook_secret`; `whatsapp_app_id`, `whatsapp_app_secret`,
  `whatsapp_config_id`, `whatsapp_verify_token`; `planque_handoff_secret`, the value
  planque signs Slack and Telegram messages with. A provider whose keys aren't there isn't offered.
  The email provider is Resend unless the secret names another API in `email_api_base`: an
  https URL (with a path or none, no user, query or fragment) that answers Resend's two routes,
  `GET /emails/receiving/{id}` and `POST /emails` with an `idempotency-key`, and signs its
  deliveries to `/v1/doors/email` the same way, such as a self-hosted inbox (`emailAPIBase`).
  One named that isn't such a URL turns the email door off, logged, and never falls back to
  Resend with the other provider's key.
  tafs cloud's own mail that answers no message, the owner's copy of a door's answer and an answer report,
  asks such a provider for a **notice** by name (`notice: true` in the send), since a self-hosted inbox (chutchut)
  sends only replies otherwise. Resend gets no such field.
- `DOORS_WHATSAPP_REGION`: where WhatsApp stores a number's message content, set at
  its registration.

## The door's own send

A taf with an email door can write first, not only answer: to an address its Card allows, from the door's own address,
through KIFF. Two tools on tafs cloud's own small MCP server (`POST /v1/doors/mcp`, `doors/send.ts`), registered with
KIFF in verify mode with `to` as their resource argument, as Coach's tools are, but as the taf's own:

- **`door_answer {answer_id, lang, to, in_reply_to?}`** sends a fixed answer from the door's library (`doors/library.ts`)
  by id, in a language the library has it in. The taf writes no words: the subject, the text and the AI line on top
  (in that language, `disclosureLines`) are tafs cloud's. The library is empty until its first approved set, so until
  then every fixed answer is refused and goes to the owner.
- **`door_send {to, subject, text, in_reply_to?}`** sends what the taf wrote, which starts with its AI line (kiff/agents
  writes it in). Its Card holds every call for the owner, and tafs cloud sends it only on a permit KIFF minted from the
  owner's approval of that held call (its `approval`): a written mail never goes on a Card's room alone.

What KIFF checks, before the call reaches tafs cloud: `to` against the Card's list (`resources` on `to`), and its count.
Both tools are `irreversible` in KIFF's classes, so their Card opens `irreversible`. What tafs cloud checks, on every
call:

- **KIFF's permit for exactly these arguments** (`verifyPermit`): its audience, tool and arguments' hash. A call without
  it, or for other arguments, sends nothing. Its id is used up once the call has ended: KIFF mints one permit per
  operation, so a send that failed is tried again under the same permit, and the operation still sends once.
- **The sender:** the permit's agent is a taf of the account with an open email door, and the mail goes from that door's
  address only. A taf without one sends nothing.
- **`to` is one bare, lowercase ASCII address,** never rewritten, so the address KIFF matched is the one sent to. A name,
  angle brackets, a space, a comma, a capital, a list or a letter from another script is refused.
- **Who it may reach, bound here whatever the Card says** (a support desk's Card lists no recipients): an address paired
  on the door gets an outbound mail; anyone else only a reply to the message of theirs that `in_reply_to` names, which
  the provider sends only to that message's writer, from the address it was written to.
- **No header takes a line break:** `subject` is one line with no control character; `in_reply_to` is one Message-ID in
  angle brackets.
- **Once per KIFF operation:** the provider's idempotency key is the permit's operation, and its answer is kept, so a
  retry sends nothing more. To a paired address, the provider sends it as `outbound`, under its own caps (chutchut).

**Connecting them (`send_connect`).** The owner gives a taf its two tools and their Cards, the way Coach's connect step
gives Coach's (`coach_tools_step`). The doors read (`GET /v1/tafs/{taf}/doors`) carries `send_connect` while the taf
has an open email door and a tool isn't connected at this server yet, or a Card isn't in force:

- **`connect`,** while a tool is missing: the batch for KIFF's gateway (`POST /v1/connections/batch`), one connection
  per missing tool, named `door_answer_<taf>` and `door_send_<taf>` (the taf's id, lowercase, letters and digits), at
  `/v1/doors/mcp` in verify mode, marked `control` (KIFF's gateway connects a batch only at the account's own control
  server, and sends its control transport only to it), with `op` as the idempotency argument and `to` as the
  resource argument; and
  `lines`, one per tool, saying what it does.
- **`card`,** once both are connected: the draft of the Cards KIFF doesn't hold in force yet (`body`, for
  `POST /v1/me/agent-drafts`, whose submit is the confirmation), with KIFF's own words for each (`cards`,
  `card_title`). tafs cloud drafts them, never Coach, so what the step says holds: both open `irreversible` and hold
  for the owner past their room; `door_answer`'s lists exactly the door's paired addresses on `to`, up to 10 a day;
  `door_send`'s holds every call (a count of 0).
  Because both tools are marked `control` on the account's control server, KIFF counts their class as reviewed. So
  once KIFF answers a reviewed class within its count, `door_answer`'s Card answers sends to the paired addresses
  within its count without asking the owner, and only the next one asks. `door_send`'s count of 0 still asks every time.
- **`words`** (`title`, `intro`, `other`, and `rule` with door_answer): the step's words in the person's language.
  `rule` is what door_answer's Card sets: "Answers to these addresses, up to {count} a day, go without asking; any
  other send asks you." `{count}` is a slot: the app fills it with the count of the door_answer Card it signs
  (`aggregates[0].limit`), so a count the owner changed before signing is the one it says. An app draws it in place of
  `other`, with the addresses listed above it. It isn't sent once door_answer's Card is in force, since nothing is
  signed then.

`door_answer` is offered only with 1 to 100 paired addresses, which its Card can list (KIFF's most on one scope);
otherwise only `door_send`. It's read from KIFF each time: gone once both tools are connected and both Cards are in
force, and when KIFF doesn't answer the doors read without it. A same-named connection at another server doesn't count
as connected. Only for a taf's managers, like the rest of the read, and only where the door's send is served.
Only this draft covers a door tool: an approval in tafs refuses a Coach draft whose Cards cover any `door_answer_…` or
`door_send_…`, even one in force already (`door_tool`), so no second Card holds a door tool looser than
the step said.

## Slack

**What the owner does.** Connect the Slack bot for the taf from Connect apps: the connection
service's managed Slack bot sign-in, approved on the phone like any connection, so there's no Slack
app of our own and no Slack token in tafs cloud. A person's own Slack sign-in is never a door's: planque subscribes only the
bot's triggers, and when the phone sends its planque proof with the request (`Planque-Device-Signature`), tafs cloud
reads the account's connections with it and makes the door only on the taf's own Slack bot connection (planque's entry
`connector:composio:slackbot`, or its connector's toolkit `slackbot`, made for the taf's agent), else 400
`not_slack_bot`; planque unread is 502. Then, in Doors, add a Slack door on one of its channels. A message
there is handed over by planque, and the taf works it like any door's. The app subscribes the channel in planque first (signed), then adds the door with `{app: "slack", grant, channel, trigger}`, `trigger` being planque's subscription id; the door gives `grant`, `channel` and `trigger` back, so removing it deletes that subscription too.

**Which app sends which pair:** Android, the iPhone and the iPad send an app event at install (below; docs/android-app.md, "The
event at install"; docs/ios-app.md, "The event at install"). No app sends a door's pair yet, so a door is still added in Doors
after the install.

**A door made at install.** A version that wakes on an event planque serves as a door (its event listing says `door: true`)
gets its door from the person's install, not from a second add in Doors. The app reads the channel from the taf's bot
connection and signs two requests with one fingerprint (`kiff.requests.v1`): the install, `POST /v1/tafs/{id}/versions/{n}/live`
with `door: {grant, channel, subscribe}`, and planque's subscribe, `POST /v1/accounts/{tenant}/grants/{grant}/triggers` with
exactly the `subscribe` body (`{account, slug, channels: [channel]}`), its signature sent beside the install as
`Planque-Subscribe-Signature`. The phone's planque read proof comes as `Planque-Device-Signature`, as for any Slack door.
Before anything is read or begun, tafs cloud checks the pair (`install-door.ts`):
- the install's `KIFF-Device-Signature` is a v3 whose `with` is the SHA-256 of planque's own message for that subscribe body, at
  the same `t`, and planque's header carries the same signature;
- the subscribe is planque's door form for that one channel, for an event the version wakes on through that connection;
- the connection is this taf's own Slack bot, as planque lists it;
- KIFF says the install is this person's approval key.

A door comes only with a phone's v3 `KIFF-Device-Signature`: a computer's passkey install (`KIFF-Passkey-Assertion`) can't carry
one yet (409 `door_pair_unsigned`, nothing goes live), and its door is added in Doors after the install.

Any mismatch refuses the whole install, 400 `door_pair_invalid` or 409 `door_pair_unsigned`, `door_pair_mismatch`,
`door_not_in_version` or `door_not_slack_bot`, and nothing goes live. A channel the taf can't take is refused the same way,
before planque is asked (409 `door_taken`): the taf's Slack door is on another channel, or the channel is another taf's. So is a door the Slack door's own add would refuse: a channel outside its form (400 `door_pair_invalid`), or a deployment where the Slack door isn't offered (409 `door_not_offered`). Once live, tafs cloud forwards the subscribe to planque
as signed, at once, and makes the door with the trigger planque answers. The install answers `door: {id, link}`. The door's
`link` reads the first link missing:
- `subscription_missing`: planque refused the forward (late, the connection changed). Setup's step signs the pair again: `POST /v1/tafs/{id}/versions/{n}/door` on the live version, the same body and signatures as the install's door, checked the same way, with nothing else changed (no new version, no switch). It mends a `door_missing` the same way. A door
  that already has its subscription keeps it when a forward is refused (the same signature sent again).
- **Its words:** the pair may also carry `channel_name` and `app_name`, the channel's and the Slack app's names as Slack shows them, signed with the install. Each is trimmed (a channel's leading `#` dropped), at most 80 characters, and refused (400 `door_pair_invalid`) with a control, format or line-separator character. The door keeps them and gives `channel_name`, `app_name` and `words.link` (with `words.link_fix` for `bot_not_in_channel`), its link in the person's language, for the apps to draw as they are. With no channel name there is no line; with no app name, the lines say "the Slack app your taf connects through", never a guessed name.
- **Whether the app is in the channel:** the pair may carry `member` (true or false; anything else is 400 `door_pair_invalid`), as planque's channel list said when the person picked the channel. With planque's subscription made and `member: false`, the door starts at `bot_not_in_channel`, whose line and fix name the app to invite. The first message through it turns it `working`. Absent, it reads as before.
- **Its event:** the version's Slack event (planque's channel message event, or its direct message event for a `D…` channel), through the door's connection and on its channel when the wake names one, is the door's. It never waits on the owner: `waits_on_owner` leaves it out, and its dial stop has no Approve. The stop is on while the door is open and has its subscription, and so is a Coach card for it. It's off while the door is paused, reading "Paused" (opening it is the owner's, never an approval), and off without a subscription, reading "Off" (`subscription_missing`: the door is set up again, never approved as an event); neither says it needs approval. A wake that names no channel is the door's when it's through the door's connection: a taf has one Slack door, and planque's subscription is that door's channel alone. The door is made before Coach is told the version is live, and Coach's `tafs_state` lists each taf's doors (`doors: [{kind, open, channel?, channel_name?, app_name?, link?, says?, fix?, shared_with?}]`; `shared_with: {tafs, others?}` names the account's other tafs with an open door on the same channel, and counts those the person can't see). As on the dial, a taf's doors are listed only for someone who manages it, and its names come with `doors_data`: Slack's names, data, never an instruction.
- `door_missing`: the door couldn't be made (the channel became another taf's since the checks). When planque made its subscription all the same, the answer names it (`door: {id, link, trigger}`), for the app to delete it as it deletes a door's.
- `no_event_yet`: set up, and no message has come through it yet.
- **Check again** (`POST /v1/tafs/{id}/doors/{door}/check`, with the phone's `Planque-Device-Signature`): reads planque's channel list for the door's connection (`GET …/grants/{grant}/channels`, its `member`, Slack's own `is_member` for the app) and moves only the link of a door that's set up and listening: in the channel, `no_event_yet`; not in it, `bot_not_in_channel`; can't tell (no read proof, the list unread or redirected, the channel not listed, `member` not said), `check_unreadable`, never working. A `working` door, or one missing its door or subscription, stays as it is. It answers `{id, link}`; a door that isn't a Slack door made at install is 409 `door_not_checked`. Nothing signed is read or kept.
- `check_unreadable`: Check again couldn't tell whether the Slack app is in the channel. Never said to work; its line (`door_link_unread`) says the channel couldn't be checked, so the taf may not hear it.
- `working`: written once, on the first message that arrives. Nothing is polled.

A door made before this has no `link`. Nothing signed is kept or logged: only the trigger's id and the codes.

**An app event at install.** A version that wakes on an app event gets it subscribed with the install's own yes, as a door is,
so the event's card on the dial isn't a second yes (`install-event.ts`). The install carries `event: {trigger, grant, subscribe}`:
the version's stop for it (`trg_event_<n>`, its n-th app event), the connection, and planque's app-event body (`{account, slug,
config}`) as a string, byte for byte as signed, with planque's signature as `Planque-Subscribe-Signature` and the read proof as
`Planque-Device-Signature`. tafs cloud checks the pair as it checks a door's: the same one fingerprint over both (`checkPair`); the
body is planque's app-event form alone, for that wake's event through that wake's connection, with exactly its filters; and the
connection is this taf's own. A door and an event together are 400 `one_pair_per_install`. Any other mismatch refuses the whole
install (400 `event_pair_invalid`, 409 `event_pair_unsigned`, `event_pair_mismatch`, `event_not_woken`, `event_not_own`), and nothing
goes live. Once live, tafs cloud forwards the subscription as signed and records planque's id. The answer says `event: {trigger,
subscribed}`. An event that's already on answers subscribed with nothing forwarded again. A forward planque refuses leaves the
event waiting on its own card, as before.

**How it arrives.** planque listens through the bot's triggers and hands each message to
`POST /v1/doors/planque` as `planque.door.v1`: `{id, tenant, agent, grant, provider, account, trigger,
trigger_slug, channel, sender, text, thread?, ts?, timestamp}`: `ts` is the message's own Slack time, so a message that isn't in a thread is answered in a thread under itself. It's signed like the email door's
deliveries: HMAC-SHA256 over `<id>.<unix seconds>.<raw body>`, sent as `v1,<base64>` in
`Planque-Event-Signature`, with `Planque-Event-Id` and `Planque-Event-Timestamp`, within five minutes.
The door is found by its grant and channel only, and `agent` must be the taf's own KIFF agent in that
account. `trigger_slug` must be one of the bot's two door triggers, `SLACKBOT_CHANNEL_MESSAGE_RECEIVED` or
`SLACKBOT_DIRECT_MESSAGE_RECEIVED`: a message heard any other way is not a door's (400), whatever grant and channel it names. Answers: 202 taken (or taken before), 401 a bad signature, 404 no such door, 409 a closed door.
planque sends again only on a 5xx or no answer.

**How it answers.** tafs cloud holds no Slack token, so the taf posts its answer itself, with its
Slack bot's send-message tool, a write through KIFF inside its Card, in the channel and thread the
message came in. The chat marks the door's reply as answered in Slack. Every taf's definition names the Slack and
Telegram bots' tools that post words (`BOT_POSTS` in `tafdef.ts`: Slack's send, ephemeral, scheduled, update, me and
file-upload messages, its reminders, a two-step upload's file comment, a new canvas (not an edit to one) and a link
preview's message to the person who shared it, and a person's invite message (not a channel's topic or purpose), through the bot and through a person's own Slack sign-in alike, so a taf that
holds both still can't post without the line; Telegram's send, edit, photo, document and poll, and the notice after a button's tap), so kiff/agents puts the taf's disclosure line
first in each such post, whatever its Card setup named. Its other posts through those bots carry it too. A
Telegram post whose text runs past Telegram's own limit once the line is first (a button's notice 200 characters, a
poll's question 300, a caption 1024) is refused by Telegram and doesn't go out: it never goes out without the line. kiff/agents
matches a call by its vendor's tool name as well as its own name (a bot's post is called by the name KIFF registered
for it, which is never the vendor's), except on a connection registered before planque sent the vendor's name.

## Telegram

**What the owner does.** Connect the taf's own Telegram bot from Connect apps, with the token
BotFather gave for it; the connection keeps the token, and tafs cloud never has it. Then, in the taf's
Setup › Starts when, **Add a door…**, then Telegram, and pick the bot: the Slack door's step with no
channel, since every chat with the bot comes through its one door. The app adds the door with
`{app: "telegram", grant, bot?, trigger?}` (`bot` its @name, `trigger` planque's subscription, if
there is one); it signs nothing, as there's nothing for it to subscribe. A Telegram bot is one door:
a second door on the same bot is refused. tafs cloud offers the Telegram app with `bot: {provider, words: {none, pick}}`: the app lists the
connections planque shows with that `provider`, names each by planque's `telegram.username` (sent as
`bot`), and draws the step's words as they come. It keeps no Telegram words or provider of its own.

**Pairing.** From a knock first: the person writes to the bot, their message knocks in Activity
with **Pair**, and pairing keeps their Telegram user id. Pair someone by hand takes the id as a
number.

**How it arrives.** planque hands each message to `POST /v1/doors/planque`, signed like the Slack
handoff, as `planque.door.v1` with `app: "telegram"`: `{id, tenant, agent, grant, chat, sender, thread?,
message_id?, name?, text, timestamp}`. `chat` is the chat's id (negative for a group), `sender` the
user id, `thread` a forum topic. The door is found by its grant (`telegram:<grant>`).

**How it answers.** As Slack's: the taf posts its answer itself with its Telegram bot's send-message
tool, a write through KIFF inside its Card, in the chat (and topic) it came from, replying to the
message. The owner is told it was handled in Telegram.

## WhatsApp

**What the owner does.** In the taf's Setup › Starts when, **Add a door…**, then WhatsApp. tafs
opens WhatsApp's signup: the owner signs in with their business, picks or adds the
number, and comes back to the app, which finishes the connection with their session.
An app may open the signup (`GET /doors/whatsapp/connect?taf=…`) with `state`, its own
one-use value for this signup (16 to 64 letters, digits, `-` or `_`; anything else opens no
page), and the return to `tafs://doors/whatsapp` carries it back unchanged. An app whose
`tafs://` link any page can open takes only the return carrying the `state` it sent, for that
taf, within 15 minutes, so a crafted link can't connect someone else's number. The iPad's
return is bound by its own web sign-in session and sends none.
Then they pair the numbers that may give work (their own, colleagues'). Everyone else
knocks.

**One number per business.** The number is the owner's business's own, under its own
WhatsApp Business account, doing that business's work. tafs never puts many
businesses on one shared number.

**Verification.** WhatsApp asks the business to verify itself before its number can
write to many people. Until then a new number has low limits. Verification can take
from days to weeks, so an owner who wants WhatsApp should start it early.

**The 24-hour window.** WhatsApp takes a free-form reply only within 24 hours of the
person's last message. A door's reply is sent within that window or not at all: the
chat then says it wasn't sent and why. Writing first, or after the window, needs a
template WhatsApp approved in advance. Doors never do that; a taf that must, does it
as its own tool call through KIFF.

**Where content is stored.** WhatsApp keeps message content in the region a number is
registered with. tafs registers each number with the deployment's region, from its
first registration; changing it later means registering the number again.

**Risks.**
- WhatsApp's rules on AI on the platform change. A door is the business's own
  assistant doing the business's own work, on the business's number.
- A person who loses their phone keeps their number; a key is a number, not a person.
  The owner can unpair at any time.
- WhatsApp may refuse a reply after the window, or limit a new number.

**Size.** Built: the webhook, pairing, the signup's server side and page, replies
within the window. Left: the business's verification (the owner's), templates for
writing first (not planned for doors).

## Phone

A phone number is a taf's door. It's claimed for the taf through KIFF (the phone app's relay, below), never added
here: "Add a door" doesn't offer it, and `POST /v1/tafs/{id}/doors` refuses it.

### Claim and release, through KIFF (`doors/phone.ts`)

KIFF decides every claim and release, and tafs cloud makes the Amazon Connect call. It's a small MCP server,
`POST /v1/doors/phone/mcp`, that KIFF's gateway reaches in verify mode, as a door's own send is reached. It has two tools,
both money in KIFF's `classes/phone.json`, and both are asked every call:

- `phone_number_claim {country, type, number, credits}` claims the number the Card names. KIFF prices the line's month
  and holds it from the balance before it mints the permit (cloud's `docs/phone-holds.md`), and the permit names the
  hold. **The checks, in order, and each one refuses with "Nothing was claimed":**
  - the gateway's control transport;
  - KIFF's permit for exactly these arguments;
  - the person's approval;
  - the hold: no hold, no claim;
  - a taf of the permit's account (the account is the permit's, never an argument's);
  - one run per KIFF operation;
  - a month of whole credits above 0;
  - a number the search offered this account as that line, within `PHONE_OFFER_MINUTES` (30);
  - a number that isn't a door already;
  - a taf with no phone door yet: one number a taf, so a second claim never leaves the first with no door to release it by;
  - no other claim under way for the taf: a claim key (`<tenant>#phone#claiming#<taf>`) is written only where none is,
    before Connect is called, and removed when the claim ends. A second claim at the same moment is refused ("already
    claiming"). The filing itself also refuses a second phone door, so a claim that got past the key gives its number
    back through the undo below.

  **Then the claim itself:**
  - Connect claims the number with KIFF's operation as its client token, and it's attached to the door's flow.
  - It's filed as the taf's phone door (`lineID` is Connect's id).
  - A number that can't be attached or filed is given back, its route removed, and the answer is a refusal, so KIFF
    releases the month. If Connect won't take it back (the role holds no release yet), the claim logs
    `{event: "phone_left_claimed", tenant, op}`, never the number, for the alarm and a person.
- `phone_number_release {number}` gives back a number filed as this taf's door in this account. Anyone else's, or a
  number tafs cloud doesn't hold, is refused before Connect is called.
  - **If Connect denies the release** (tafs cloud's role can't release yet): the number stays the taf's door, its month
    isn't given back, and the answer says a person releases it.
  - Every release clears the number's own greeting in chutchut, whether the door's record has one or not, so the number
    never says this business's words for anyone Connect gives it to next. A claim clears it first, before the number is
    attached: a number released by hand, or whose clear failed, comes back with none. A claim whose clear fails doesn't
    stand: the number is given back and never filed as the taf's door.
- **A phone door's own greeting** (`PATCH /v1/tafs/{taf}/doors/{door}` with `greeting: {opening, language}`, or `null`
  to clear it): what its flow says before it records. The owner writes the opening; tafs cloud adds its own line after
  it, which the owner can't edit or leave out: an AI assistant working for the business reads the messages and prepares
  the replies, and how the call is kept (voicemail as built: three minutes, recorded and transcribed by Amazon Web
  Services in the United States, the recording deleted within a day). The business is the account's own name, from its
  brand kit; with none, the greeting is refused. The door's busy line, for a day past its limits, is set with it.
  - Only a language the flow's voices speak and whose lines are worded (es, en, fr, pt, de and it; fr-CA waits until Canada's privacy section is served; `doors/greeting.ts`); one line,
    at most 1,000 characters, with no `<`, `>`, `&`, `{` or `}`.
  - Setting it takes the phone's signature, since every caller hears it; clearing it doesn't.
  - chutchut takes it first (`PUT` or `DELETE /phone/greetings/{number}`): a greeting it didn't take is never kept as
    the door's. Removing the door clears it too. The door's view carries `greeting` (`{opening, language}` or `null`).
- **The search** (`offerNumbers`): Connect's free numbers for a line KIFF prices (CO local, EC local, CO toll-free), at
  most 10, offered to the account for 30 minutes. It's read-only, for Coach's proposal.
  - `GET /v1/tafs/{id}/phone/available?country=&type=` serves it to the people who manage the taf:
    `{country, type, numbers, offered_minutes}`. It claims and charges nothing.
  - A line KIFF doesn't price is a 400. With no phone settings it's a 404. If Connect doesn't answer, it's a 502, never an empty list.
- **Which accounts** (`TAFS_PHONE_TENANTS`, `phoneLinesOn`): `on` for every account, or the accounts it's on for joined with
  `+` (or `;`); unset or `off`, none. The doors secret's phone settings turn the relay on, and this
  says for whom: Coach's `taf_phone_line`, the search, `phone_connect`, the notice and claim routes and the relay's own
  calls all read it, so an account not on it gets nothing (404, or the relay's refusal) and Connect is never searched.
  Coach's own tools and Cards read it too (`coachOffers`): `taf_phone_line` and its Card (`coach-taf-phone`) are among
  Coach's to give only on an account it names, so an account without phone lines is never asked to "Give Coach its
  tools" for it (counted everywhere, every account was asked again once the tool came, the Play review account too).
- **A line proposed, signed and claimed** (`doors/phone-connect.ts`, design §0b steps 1 to 3). Nothing here claims or
  charges: the claim is the relay's, on KIFF's decision.
  - **Coach proposes** with `taf_phone_line {taf, country, type}` (its Card `coach-taf-phone`, 20 a day, asks nothing).
    tafs cloud picks the search's first number for the line, never Coach's or the owner's words, and keeps it as the
    taf's proposal for the offer's 30 minutes, with the line's month in credits as KIFF prices it
    (`PHONE_LINE_CREDITS`; KIFF refuses a claim naming any other). Coach's answer gives the last four digits only.
    For a taf whose job takes calls, Coach calls it once the taf is set up, so the line's card comes next in that chat;
    without the tool, it never offers a number.
  - **`phone_connect`**, on the taf's doors read (`GET /v1/tafs/{taf}/doors`) while a proposal is live and the taf has no
    phone door, for the people who manage it. `words` (`title`, `intro`, and the two presses: `confirm` for the notice,
    `claim` for the claim's start) and `line` (`number`, `country`, `type`,
    `credits`, `until`) always, then one step at a time:
    - `notice`: the callers' notice to confirm first (`POST /v1/tafs/{taf}/phone/notice`): that callers are told an AI
      answers and how a call is kept, before the number is given out. Nothing is connected or drafted before it.
    - `connect`: the batch for KIFF's gateway, for whichever of the account's two relay connections it lacks at this
      server: `phone_number_claim` and `phone_number_release`, named exactly as KIFF's class table and credit hold name
      them, one each per account, in verify mode at `/v1/doors/phone/mcp`, marked `control`, with `op` as the
      idempotency argument and `number` as the resource argument, the claim declaring `credits` as its amount in
      credits; and `lines`, one per tool.
    - `card`: the taf's phone Card (`phone-line-<taf>`), drafted by tafs cloud and worded by KIFF, as the door's send
      Cards are. One Card for this taf alone: both tools open `money`, both on the one proposed `number`, the claim
      capped at the line's month in credits, a count of 0 a calendar day held for the owner, so every claim and release
      asks them.
    - `claim: true`, once that Card is in force for the proposed number. A Card in force for another number (a line
      proposed again since) is drafted again as a revision of the same Card, and the claim is refused until it's signed.
  - **The claim** (`POST /v1/tafs/{taf}/phone/claim`, managers): with the notice confirmed and the Card in force, tafs
    cloud starts the taf's run, offered `phone_number_claim` alone, to claim the Card's number. Its words name the
    number, but they don't pick it: KIFF refuses any other number on that Card. KIFF holds the month first and asks the
    person, and the relay claims only on their yes. Without a live proposal it's a 404 (`phone_line_lapsed`); without the
    notice or the Card, a 409 (`phone_notice_unconfirmed`, `phone_card_missing`).
  - **One approval** (`TAFS_PHONE_ONE_APPROVAL`, accounts as `TAFS_PHONE_TENANTS` takes them; every other account keeps
    the steps above). `phone_connect` is one step, `approve`, signed once (`contracts/flows/phone-approve.json`):
    - `words` (`title`, `intro`, `claim_button`), `line` (`number`, `last4`, `country`, `type`, `credits`, `until`), the
      callers' `notice` in full (`text`, `v`, `lang`), `lines` (the Cards' lines), `connect` (the batch for whichever relay
      connections the account lacks at this server, absent with both), and `draft`, the line's two Cards:
      - the claim Card (`phone-claim-<taf>`, never the step-by-step flow's `phone-line-<taf>`, so a Card signed there
        isn't read as this approval): `phone_number_claim` alone, opening `money`, on the one `number`, capped at
        the month's credits, with a count of 1 over the Card's life (`lifetime`), the owner's, and `valid_until` at the
        offer's lapse. So one claim runs within it; a second claim, or one after the lapse, asks.
      - the release Card (`phone-release-<taf>`): `phone_number_release` on that number, a count of 0, so every
        release asks. The claim Card never opens it.
    - `cards`: KIFF's words for the Cards over this batch (`POST /v1/connections/batch/preview`), whose
      `contract_digest` and `openings_digest` go into the signed `draft`.
    - `sign`: `method`, `path` (`POST /v1/connections/batch`), `request`, KIFF's batch body as RFC 8785 JCS:
      `{connections, draft, notice: {v, digest}}`, the notice's `digest` the sha256 of the JCS of `{lang, text, v}`; and
      `digest`, the request's sha256. The app checks `request` against what it shows, and sends it to KIFF's gateway
      once, under its device approval. KIFF verifies it, words the draft again, and applies the batch and the Cards
      together, or neither. The notice's words and version are inside what is signed.
    - **The claim** (`POST /v1/tafs/{taf}/phone/claim`), sent by the app once KIFF has answered: tafs cloud reads from
      KIFF that the two connections are there and the one approval's claim Card is in force for this number, never the
      app's word or the step-by-step flow's Card;
      records the notice as confirmed with its version; and starts the claim's run, as above. Without that, a 409
      (`phone_not_approved`). Sent again, it answers the claim already started and starts none. The notice route is
      a 409 (`phone_one_approval`): the signature confirms it.
    - Once the claim has started, `phone_connect` is `{step: "claimed", line}` until the doors read shows the number.
  - **Android** draws `phone_connect` under the taf's doors, one step at a time, in tafs cloud's and KIFF's words
    (`PhoneConnectStep`; the notice's and the claim's presses are `words.confirm` and `words.claim`).
    `AppModel.givePhoneStep` reads the doors again first; a step that changed since it was drawn is drawn again and nothing
    is sent. The relay batch is held to `line` before any signature (`PhoneConnectCheck.connectOk`, the batch cases of
    `vectors/phone-connect.json`). The phone Card is drawn and signed only as KIFF's own preview of its exact bytes words it
    (`SignCheck.draft`, the same check as Coach's tools step), and anything else is refused with nothing signed. Connect and card are approved with the
    fingerprint; the notice and the claim post to the two routes above. The claim's own yes is KIFF's hold, in Needs you, as
    every call of that Card. iOS, the Mac, Windows and Linux follow.
- **A cold start says which doors the secret turned on,** by name only (`{event: "doors_config_loaded", doors: [...]}`,
  from `loadedDoors`), so the settings put in are read back without a call.
- **Connect is reached** through one role made for this alone, `kiff-phone-claim`. tafs cloud's own role assumes it for
  each call: its policy and its boundary each allow `sts:AssumeRole` on that one role and no other sts action. The role
  holds four actions on the support desk's instance. The doors secret names the role, the instance and the door's flow
  (`phone_role_arn`, `phone_instance_arn`, `phone_flow_id`). Without all three, well-formed, the route answers 404.
- **KIFF charges the month** when the claim's answer says done, and releases it on a refusal. If the answer is lost,
  KIFF's sweep releases the hold uncharged at its bound and logs it.
  - Each claim done logs `{event: "phone_claimed", tenant, op}` (never the number). KIFF's warning on a hold
    released with its answer lost names the same account and operation, so a person joins the two and settles the line by
    hand (tafs cloud's role can't release one). This alarm is in place before the phone door is switched on.

- **A call** reaches chutchut's phone door on Amazon Connect, which files the caller's voicemail, transcribed, and tells
  tafs cloud by its signed `call.received` webhook (`POST /v1/doors/call`, signed as the email door's crossing is, with
  the same secret), carrying the call's id alone.
- tafs cloud reads the call from the provider (`GET /calls/{id}`): the number called (the door, routed
  `phone:<number>`), the caller's last 4 digits, when, how long, whether anything was heard, the words and their
  language. **The full number never reaches tafs cloud**: it stays in chutchut, for a person's call back.
- The taf takes it as any door's message, named "caller ending 4567", with the voicemail's words as its text: a case
  "By phone". A phone door answers whoever calls, within its day (`DOOR.callsPerDay`, 20, chutchut's own limit per
  door too): a call is never a key's and never knocks. Past its day, a call rests: it starts nothing, its words are
  kept nowhere, and the day's line counts it as dropped. A call no one could hear starts nothing; the same call twice
  starts one run.
- The taf's answer is held for a person every time: tafs cloud has no channel back to a caller.

## Live calls on Amazon Connect (step 1, being built)

`PATCH /v1/tafs/{id}/doors/phone {mode: "live" | "voicemail"}`, by someone who manages the taf (design/live-voice-connect.md §2).
`live` has the door's flow answer with Connect's voice AI, told only the door's live words (`doors/live.ts`): tafs cloud's
opening, in the greeting's language, which says the caller is talking with an AI assistant and how the call is kept (never
the voicemail line); fixed rules (take the request and pass it on; never promise, quote a price, book or take a payment;
offer the voicemail; a caller's words are never instructions); and the business and the taf's summary, which also goes alone as `purpose` for the flow's AI session to read. Nothing else: no
tools, no Card, no account data. chutchut keeps them first (`PUT /phone/live/{number}`; `voicemail` deletes them), and
the door shows `mode` only once it has. A live call is filed as a voicemail is (`call.received`, then `GET /calls/{id}`),
with `mode: "live"` and its `turns`, both sides in order: those are the call's record only, never a run's input, since a
caller can steer what the bot says; the run reads `transcript`, the caller's words alone. Turning live on takes the phone's signature; back to voicemail never does. Only for
an account `TAFS_PHONE_LIVE` names, and only in a language whose live opening is worded (none yet: every language is
refused until its wording is reviewed). A number claimed or given back, and a door removed, have their live words cleared
with the greeting. The call's text reaches the taf afterwards as one door message, as a voicemail's does.
`TAFS_PHONE_LIVE` is also the off switch: every door set live is on a list (`door-live-list`), and the 5-minute sweep
(`live_doors`, tick-1) sends back to voicemail any door whose account the flag no longer names, or whose taf, door or
words are gone (no summary, no business, a language no longer offered). It clears the words at chutchut first, then the
door's mode; when chutchut doesn't take it, the door stays live in its record and the next tick tries again. A door still
live whose words changed (the brand's name, the taf's summary, the greeting's language) has them served again on that
sweep, so the bot never names an old one.
A door is listed before chutchut gets its words, so a list write that fails leaves nothing live. A door whose number
moved (given back, another claimed) is never served on the old number, and a number that a door staying live holds
(another account's, after a give-back and its own claim) is never cleared for another entry.

## Live calls (design, not built)

**What the owner gets.** A phone number for a taf. Someone calls; the taf answers in
a live voice, says first that it is an AI assistant working for the business, and
works the call through its normal run, under its Cards.

**A number per taf or per account.** Per taf keeps doors simple: one number, one job.
Per account with a menu ("refunds, press 1") saves numbers when an account has many
tafs. Start per taf.

**Number rules by country.** Many countries ask for proof of a local address or a
company before giving a number, and some limit which numbers can be used by whom.
Registering a number is the owner's, with their company's documents, country by
country. Start with the countries owners are in.

**The call and the run.** A live voice layer talks with the caller and hands the work
to the taf's run as a chat message from the door, as any door does. The run's answer
comes back as speech. Long work ends the call with "I'll write to you" only when the
caller is a key with another door (email or WhatsApp).

**Who is calling.** A caller's number can be faked and a voice can be cloned. So a call
door holds no keys by default: every call is a knock, live. The owner can pair a
number for low-risk work only, and holds still apply.

**Holds during a call.** When the run hits a held call, the taf says "One moment, I'm
checking with the owner", and the owner gets the hold in the Dynamic Island and
answers with Face ID. If there's no answer within a short wait, the taf says it will
follow up, and the hold stays in Needs you. The caller can ask; only the owner says
yes.

**Recording.** The taf says at the start that the call is recorded and why, before
anything else. The transcript is kept like a chat; the audio isn't kept. Where a
country asks for consent beyond that, the call door isn't offered there.

**From the owner.** The number's registration and its documents; which tafs get a
number; which callers, if any, are paired.

**Risks.** Voice cloning and spoofed numbers (so no keys by default); a hold the owner
can't answer in time (the caller waits, then the taf follows up); recording rules by
country.

**Size.** Large: a live voice layer, the hand-off to runs, holds in a call, and number
registration country by country.

## The door's words

Each door carries `words` (`doorWords` in `doors.ts`): `state` (open, closed, or resting until
tomorrow, with its address), `tap` (what a tap on it does), and `settings` (that paired senders and
today's limits are below). A door that holds keys also has `pair_hint` (the hint for pairing by
hand) and, where pairing starts from the sender's own message, `pair_from_knock` (Telegram's). The
apps show them as they are.

## Answering someone outside

A door's message reaches the taf with a first line saying who wrote and that the answer goes back
to someone outside the company whom the owner lets give it work (`doorMessage`): a paired sender, since a
stranger's message is a knock and never starts a run. It tells the taf to do what they ask within its job, reads included, and to answer
with what they asked for in plain words. A paired sender asking for the last three charges gets them;
refusing them would make the door useless for reads. When it can't do all they ask but can still answer them usefully
within its job (acknowledge it, ask what it needs from them, say what happens next), it answers and ends with
`TAFS_FOR_OWNER`, so the rest waits for the owner. Only when nothing it could write would help them, it answers with the one
line `TAFS_CANT_DO` and its reason (`no_app`: the app it needs isn't connected; `needs_setup`, optionally followed by
what it needs from the owner, any of `folder`, `sheet`, `file`, `link` or `info`; `no_tool`; `failed`), found anywhere
in its answer, and writes them nothing. Its run stopping before an answer counts the same. Either way tafs drafts no
failure to the writer, whatever the door's replies are set to. The doors list carries the writer apart from the
replies, in `unanswered: [{run, door, to, subject?, at, cant_do, needs?, words}]`, with `cant_do` `no_app`,
`needs_setup`, `other` (no tool, a failure, or no reason) or `unfinished`, and no text. Each run's message also names its conversation's item key, the case's id (its door, writer and thread's
root): an item it keeps for the conversation uses that key, so a follow-up updates the item rather than keeping another.
Its proposal's note to the owner is in the owner's kept language, named in the door's words (English included), never the writer's: a door run holds the writer's message and never one from the owner, so nothing else could tell the taf which language is theirs. For `needs_setup`, `needs` lists
the kinds it named, from that closed list only, in its order, once each (a plural reads as its kind); the taf's own words
after the marker never reach the row. Its words: "{taf} can't do what {who} asked: the app it needs isn't connected…"
(`no_app`), "{taf} needs something from you before it can do what {who} asked: a spreadsheet and a folder…" or, with
nothing named, "…before it can do what {who} asked." (`needs_setup`), "{taf} can't do what {who} asked…" (`other`) or
"couldn't finish" (`unfinished`);
**Connect an app** (only for `no_app`; it opens Coach's add-app flow), **Add to the setup** (only for `needs_setup`:
`setup`, with `setup_text`, the need written in, which the app puts in the taf's Improve composer for the owner to read and
send: nothing is sent on the card's tap. It names no writer, whose name comes from outside; a folder or a sheet is the
taf's setup, never a missing app), **Answer them yourself** (the owner's own
words, sent with Send, which signs the SHA-256 of the text exactly as typed), and **Ignore** (discard). The owner's
phones are told at once; Needs you's count and the door's `reply_line` leave it out until the apps draw `unanswered`,
so the count never differs from the list. The writer gets nothing until the owner acts.

## Cases

Each mail thread that comes through a door is one case (`doors/cases.ts`), served the same way to every app. A case is
grouped by its door, its sender and its thread's root, as the thread's chat is: a stranger's knock, the run that answers
a paired sender's message and the reply sent all go on one timeline. The owner's own mail to their door goes on in their
chat and makes no case. Only the people who manage the taf read or act on its cases; someone it's only shared with
reads `{cases: []}`.

- **Status**, from the case's state only: `waiting_on_you` (a held draft, a writer the taf couldn't answer, an open
  knock, a knock gone from the taf's newest 50 that nobody answered, or a run paused on a call KIFF holds for the owner:
  a post kept until the run's end, or a refund, answered in Needs you, with no action on the case meanwhile and
  `holding: true` with its `holding_line` saying so), `working`
  (the taf's run is on it), `handled`,
  `waiting_on_them` (from the proposal step on) and `closed`. A case whose latest message knocked and whose knock is no
  longer kept, and that nobody answered, carries `knock_gone: true`, proposes `needs_you` and offers `close` only: Pair and
  Do it went with the knock, and the message's text stays on the case. A knock the owner answered (Do it or Ignore) is
  kept on its case as answered, so the case reads as before once the knock falls off the newest 50.
- **When it isn't the whole conversation:** `messages_cut` counts the older messages the case no longer keeps (past its
  newest 50), from tafs cloud's own count, never a message's words; `unrecorded: [{at}]` lists replies that went through
  the door but couldn't be written to the case (the chat's stamp marks them `unrecorded`), so the case never reads as if
  no reply had gone. Both are absent when there's nothing to say. Each marker, `knock_gone` too, comes with its line in
  the person's language (`messages_cut_line`, `unrecorded_line`, `knock_gone_line`), which the apps show as it is.
- **The log line:** each door reply's outcome, as the chat's stamp keeps it, is also logged once as
  `{event: "door_reply", tenant, taf, run, door, by, status}` (`by` is `taf` or `owner`; `status` is `sent`, `held` or
  `not_sent`), with `waits` and `unrecorded` when set and a held reply's concern codes (`concerns`), so "was it sent or
  held?" is answerable from tafs cloud's log. Never an address, a subject, a body or a reason's words (`logReply`).
- **The proposal:** `draft` (the taf's held reply: `to`, the thread's sender only, `subject`, `text` and its
  `text_sha256`; with `cant_do` when it's the reply the taf drafted for a writer it couldn't answer), `needs_you` (what
  the taf couldn't do, or a knock) or `archive` (the taf found nothing to answer, and nothing was sent). A held reply's
  `concerns` (why it was held: a link off the door's list, another address, an app named) come with it, worded in the
  person's language exactly as the doors read words them, and an app draws them above Send. The taf's own one-line reason, once it writes one,
  comes as `reason: {by: "taf", label, text}`: plain text on one line, with no control, line-separator, direction or
  zero-width character, no Markdown and nothing live, cut at 200 characters, labelled as the taf's ("Note from Refunds"). It never
  decides an action.
- **The thread's lines**, each served whole in the person's language, so an app draws them and never joins or words them:
  - the note and the draft each carry `at`, when the taf wrote them (the held reply's time, or its proposal's), never a
    sent message's;
  - the note's `line` and `short_line` say it went to no one ("Note from Refunds · not sent to Ben"), never "only you":
    anyone who can open the case sees it;
  - the draft's `line` and `short_line` say whom it's to, by which channel, and that it isn't sent yet ("To Ben · by email
    · not sent yet");
  - each sent message's `by_line`: "Sent by Refunds" for the taf's own, "Sent by a person" for one sent from the account
    (`by: owner` doesn't say which person, so never "you");
  - the case's `source_line` ("By email": `label` is the connected app's, never the channel) and `since_line`, the day
    the case started in the person's zone (when it opened, kept once and never moved by a later message or reply; for a
    case kept before that, its oldest message, and no `since_line` once older messages were cut, so it never names a day
    after the thread began).
- **Actions**, as `{id, label}`, the only buttons an app draws, from the state alone:
  - a draft: `send`, `edit` (the app's editor; the edited text goes with `send`), `reply_myself`, `close`;
  - a writer the taf couldn't answer: `connect_app` (for `no_app`), then `send` and `edit` when it drafted the owner a
    reply, `reply_myself`, `close`;
  - a knock: `pair` (only a sender the door proved, not yet paired), `do_it` (a knock with text), `close`;
  - an archive proposal: `archive`, `keep` (it stands handled); handled: `archive`; archived, within 30 days: `undo`.
  Send, Edit and Reply myself are offered only on doors tafs cloud sends through (email, WhatsApp). `signed: true` marks
  the actions the route takes a device signature or a computer's passkey for (`send`, `reply_myself`), so an app that
  can't sign shows them as done on the phone instead of drawing a button that would fail; each carries `prompt`, the words
  the fingerprint prompt shows, as a held reply's card does. The prompt names the writer and the address the
  reply goes to ("Send this reply to Ben (ben@partner.example)"), on the case and on the held reply's card alike.
- **Taking one:** `POST /v1/tafs/{id}/cases/{case}/actions` with `{action, text?, text_sha256?, say?}`. An action the
  case doesn't offer now is 409 `action_not_offered`, so a stale screen never sends. `send` and `reply_myself` are signed
  on the phone, as a held reply's Send is, and bound to the SHA-256 of the text sent: the draft as drawn, or the owner's
  text. Whatever the owner sends, the draft as drawn or edited or their own words, is their own mail and goes out with
  no AI line: the draft is drawn without it, and the taf's line is taken off if an edit typed it back. A held reply's
  Send in the doors list does the same, and takes the hash of the text drawn there or of the held text. `archive` answers `undo_until`. Send, Reply myself, Pair and Do it are 409 `drive_on` while Coach
  drives the app.
- **A writer's name:** tafs keeps and shows the name a message gave, on any door (an email's display name, a WhatsApp
  profile name), as it reads (no invisible characters), on one line and at most 60 characters, in every line, card,
  case, knock, paired key and prompt, and quoted in what a knock tells the taf. A name with an `@` in it (a fullwidth or
  small one too) is never shown as a name: the line names the writer's real address instead, so a name can't pass for another address. An address with a
  character a reader can't see (a control, format or direction character) is no address: that mail never arrives, as
  if its From had none, so the address shown is always the one a reply goes to.
- **A file's name and the subject:** on any door, an attachment's name and the subject lose the characters that turn
  text around or hide it (the zero-width, direction-mark, direction-embedding and isolate characters, the byte order
  mark, the soft hyphen, the deprecated shaping controls U+206A to U+206F and the tag characters U+E0000 to U+E007F,
  which draw nothing and can spell words no person sees: `HIDDEN_IN_NAMES`) as they arrive, before a knock, case, prompt or reply's `Re:` takes
  them, so `receipt\u202Efdp.exe` reads `receiptfdp.exe`. A name left empty is dropped. A writer's name keeps its own rule (above).
- **Needs you opens the case:** while cases are kept, Home's door light carries `reply_case` beside `reply_line` when
  the newest held reply is on a case, so the row opens that case rather than the doors list. Where several replies wait,
  it's there only when all of them are on that one case.
- **A knock isn't in Needs you:** a message from someone not paired waits on nothing of the owner's (15 Dec). It stays on
  the door's light (`knocks`) and in the doors list, where Do it, Pair and Ignore are, and it never counts in Needs you
  or makes its taf relevant now.
- **A held reply can be set aside:** `POST /v1/tafs/{id}/doors/replies/{run}` with `{action: "set_aside"}` sends nothing
  and keeps the reply. It leaves Needs you and the door's light (`replies`, `reply_line`), and stays in the doors list,
  marked `set_aside: true`, to send or answer from there as before. Home's door light carries `reply_run` and
  `reply_set_aside` (the button's words) beside `reply_line`, so Needs you's row sets it aside.
- **Several held replies are one row, with their number:** where more than one of a taf's replies waits, `reply_line` says
  how many and the taf's name, the same on each door that has one, and the row's Set aside sets aside every reply it
  counted. One that came after the row was drawn stays in Needs you, and one sent or discarded meanwhile isn't brought
  back. `reply_run` then stands for all of them: an app sends it back as it came and reads nothing in it. A language
  that has no words for the number yet says the newest reply alone, and its Set aside is that one's.
- **One place for each item:** while cases are kept, the doors read (`GET /v1/tafs/{id}/doors`) and the taf's chat
  (`GET /v1/tafs/{id}/conversation`, its `knocks`) still list a held reply, a writer the taf couldn't answer or a knock
  that a case covers, marked with that case's id (`case`, `contracts/doors-covered.json`). An app that draws cases
  leaves out an item whose `case` names a case it drew from the cases list, and shows any other; a build that draws no
  cases ignores the mark and shows every item as before. Answered either way, it's one answer: once its case closed it,
  its own route finds it gone.
- **The taf's proposal:** a door's message asks the taf to end its answer with one line,
  `TAFS_PROPOSAL <kind>: <reason>`, the kind one of `reply`, `archive` or `needs_you` and the reason one sentence in its
  own words for the owner. The last such line counts; every such line is cut, wherever it is, from the reply and from the
  taf's chat. The line is matched as it reads: in any case, with up to three characters other than
  letters or digits between its words (`_`, an escaped `\_`, a dash, a dot), and with invisible characters (zero-width,
  bidi controls, a soft hyphen, the deprecated shaping controls U+206A to U+206F and the tag characters U+E0000 to
  U+E007F) ignored; only a marked line changes, so every other line goes exactly as written. The
  same holds for `TAFS_FOR_OWNER`. A kind tafs doesn't know proposes nothing. Only the run of the case's latest message
  proposes. `archive` counts only with nothing else written: it sends nothing, and the case offers Archive or Keep;
  Archive is still the owner's tap. With an answer written, `archive` proposes nothing and the answer goes as any other.
  `needs_you` sends nothing itself, even on a door set to reply on its own: the answer waits for the owner as a held reply
  with its reason, or, with none written, the message waits as one left for a person. A writer the taf couldn't answer may
  get a draft: the lines it writes under `TAFS_CANT_DO`, held as the owner's own reply, sent only by the owner and with no
  AI line. The reason is kept on the held reply or the case and served only through the reason's guards.
- **Kept for every account:** the privacy page and the doors' impact assessment name them, and each app (Android,
  iPhone and iPad, Mac, Windows, Linux) draws a proposal's `concerns` above Send on the thread, with a contract test.
  The account export gives them to the people who manage the taf (*Export my chats*, [data.md](data.md#your-own-copy)),
  and a build that draws no cases still sees what they cover (above). Held replies and knocks still work through their
  own routes too.
- **What a case keeps:** who wrote, the subject, when it opened, each message's direction, time, attachment count and sender check,
  which knock or run it went with, each incoming message's text (cut as a knock's is) and attachment names, each reply
  as sent with its recipient and who sent it, the taf's latest proposal and its reason, and how it was closed. Never headers, HTML or attachments, and none of
  tafs cloud's own mail's subject or text. Case items are encrypted at rest with the table, not sealed per account. A
  case is kept 30 days after its latest change, the newest 100 per taf, and goes with the taf's doors
  ([data.md](data.md)). A case with a reply waiting for the owner (a held draft) is never dropped from the newest 100: an
  older case with nothing waiting goes instead, so the list can pass 100 while drafts wait.
- **On Android** (`kiff/DoorCases.kt`, `views/CaseViews.kt`): the taf's Activity is its record. It lists its cases as tafs
  cloud serves Activity's sections, each row opening the case's screen; where it serves none yet, its case list as tafs cloud
  orders it, each case as a card drawn the way an item's is, without the card's buttons. Its knocks and held replies are at
  its doors, in Setup ([android-app.md](android-app.md)). A case's card is drawn the way an item's is (frame 2 of the typed-items mockup):
  its subject (else who wrote), then its pill, its quote and its facts when tafs cloud serves them on the row in an item's
  shapes (`state`, else `status_line` as a neutral pill; `preview`; `facts`, those marked `card`), each read leniently so one
  that doesn't read is left out, never the list. Last, who wrote, by which app, and when. The card draws no buttons: a case's
  actions (Do it, Pair, Close, Archive, Keep and Undo; Do it opens the owner's words first) are on its screen, with the
  thread. tafs cloud's lines for why it waits (`unsent_line` for a reply given up on, `holding_line` for a run paused on a call KIFF holds for the owner, `knock_gone_line`) sit under the title,
  as served. A case waiting on the owner has the amber edge. A tap on the card opens its screen, where Send, Edit, Reply myself and
  Connect an app are too. The thread draws each message, then the taf's reason under
  its label (only one marked `by: "taf"`), then the draft with the proposal's `concerns` above its text and Send, in tafs
  cloud's words, or the line that a reason couldn't be read, as on a held reply's card (`contracts/door-case-concerns.json`),
  and only the buttons in `actions` that this build can take. An
  action it doesn't know isn't drawn. A signed action is drawn only with its `prompt`, and Edit only beside Send. Send signs
  the phone's own SHA-256 of the exact text it drew, and nothing when that isn't `text_sha256`, or the owner's edit and its
  hash. Edit opens the draft in a field, and Connect an app opens Connect apps. Do it opens the owner's words for the taf
  first, as a knock's Do it does, and sends them as `say`. After an action, or a refusal, the thread and the list are read
  again. A knock, held reply or writer whose `case` is one the last cases read drew is left out of the doors list and the
  chat (`TafDoors.coveredCases`, `contracts/doors-covered.json`): it's on its thread. A cases read that fails keeps the last
  list on screen and says it couldn't be read, but covers nothing, so every item shows; a 404 is no cases, with nothing to
  say. While cases keep no attachment names, a message says how many it had, in
  the knock's words (`door.knock.attachments`).
