# Asking from the watch

The owner taps the microphone on their Wear OS watch, says what they want, and lowers their wrist. The request goes to the
one taf that can do it, under that taf's own Cards, and its result comes back to the watch as one short line, shown and
spoken. Nothing on the phone's screens or in Coach's conversations on the phone changes.

This page is the service's half: tafs cloud's route, Coach's watch conversation, and the result. The watch and the phone's
relay are in [watch-wear.md](watch-wear.md).

## The path

1. **The watch** makes an id for the request (`client_id`) and keeps it for a retry. It sends the request's text to the
   phone over the Data Layer (Wear OS) or WatchConnectivity (Apple Watch, docs/watch-app.md). The watch holds no keys.
2. **The phone's relay** signs the request with the phone's **device key** (`KIFF-Device-Signature`, as a taf's removal is
   signed, never the approval key) and sends it to `POST /v1/watch/asks` with the person's session.
3. **tafs cloud** has KIFF check the signature, then opens a **new Coach conversation of the watch's own** with one skill,
   `ask-a-taf`, and answers at once with a receipt: the request's id and its state, `accepted` ("Sent").
4. **Coach** reads the tafs (`tafs_state`) with what each **can** do: its own words and the tools it holds. It hands the
   request to the one taf that can do it (`taf_task`), or, when none can or more than one could, hands it to none and
   says so in one sentence.
5. **The taf's run** pauses (a call held for the owner) or ends, and Coach's watch conversation gets one more turn, offered
   no tool, to say how it went in one line. Where that turn may not begin or is refused, tafs cloud's own line says how it ended.
6. **tafs cloud checks the line** and keeps it on the request. Each change of state is a background push to the person's
   phones, Android and iPhone, with the request's id alone; the relay reads the request and passes it to the watch.

## The watch mark

Only the route marks a conversation as the watch's: it is where the request came in, never a field, a header or a word a
message carries.

- `POST /v1/watch/asks` is the only way a conversation opens with the watch's skill. Its body is exactly
  `{client_id, text, reply_to?}`, plus `taf_id` where chatting with a taf is on (below): anything else is 400. A request with
  `taf_id` never opens a Coach conversation.
- The conversation's entry point is set by the route. The entry point read from a phone message's text (`entryOf`)
  is never `watch`, so no message, whatever it says, loads `ask-a-taf`.
- `ask-a-taf` is **named-only** in Coach's definition. Coach's map of skills never lists it, `read_skill` never reads it in
  another conversation, and no tool adds it.
- The watch's conversation is held to what it was opened with (kiff/agents' session `only`):
  - `read_skill` reads only its own skill, so the phone's connect and Card skills are out of reach;
  - the model is offered only `tafs_state`, `taf_task` and `read_skill`;
  - a tool's skills are never added to it.

## What a watch request may do

- **One taf, per request.** A second `taf_task` in the same conversation is refused, whichever taf it names, and Coach's
  turn that writes the result line hands nothing over at all: its input is the taf's own result. The task
  starts a new run of the person's own, never into a run at work.
- **Under the taf's own Cards.** `taf_task` is Coach's, under `coach-taf-task` (`{limit: 50, asks: true}`), and the taf's
  run is under its own Cards. Nothing on this path creates a grant, approves a Card, widens one or signs anything. A
  call the taf's Cards hold waits for the owner on the phone, and the watch's line says so.
- **Only the tafs the person may use.** `tafs_state` in a watch conversation lists only those KIFF says they may use. A long
  list says how many it leaves out ([coach.md](coach.md#a-long-list-of-tafs)), and Coach then never says that no taf can do it.
- **No guessing.** A request no taf can do, or more than one could, is never handed to a taf: it ends `done`, with Coach's
  sentence saying so (`no_taf` only when Coach said nothing). One taf can do it when its `can` names the request's own
  job (renewing a domain is the taf that manages domains, not one that pays bills); one whose job is only near it
  doesn't count, so "more than one" is two tafs that each name it as their own. Coach never does, refuses or sets up the
  request itself (`ask-a-taf@3`). The skill's examples are jobs outside the Eval's Route tafs, so Route measures the rule.
- **"{taf}: working." is the whole line.** Once the request is handed over, Coach's answer is that line alone: no
  second sentence, no word on what the taf will do, and no promise to report back, since the taf's result comes back
  to Coach and its own line answers then (`ask-a-taf@4`; agents Eval 49497330812's Route ran to 172 characters with "I'll
  tell you when it's done").
- **Handed over as spoken, details missing or not.** A request that leaves something out (who, which day, which app) is
  still its taf's job: it goes over in the owner's words, and the taf asks for what it needs. Coach never asks the watch
  for a detail (`ask-a-taf@5`; agents Eval 49535481388's Route answered "Set up an interview with the candidate from
  this morning for Friday" with three questions, about 230 characters, and handed it to no taf).
- **An ambiguous request gets the names as one question.** When two tafs could, Coach's whole answer is the names
  as one question ("Inbox or Tickets? Say which."), each name once, with no reason and nothing each does. The skill
  holds every answer to one short line of at most 90 characters, the Eval's one short line, while the watch still cuts
  at 140 (`ask-a-taf@6`; agents Eval 49545185781's Route answered an ambiguous request in 132 characters, saying it twice).
- **Handed over only as the request's own.** A watch conversation's `taf_task` finds its request from the chat kiff/agents
  names (`agent_session`). KIFF keeps a tool's schema from when it was connected, so a Coach connection made before
  `taf_task` asked for its chat never names one: then, while one of the person's requests is choosing its taf (Coach's
  routing turn, at most 15 minutes), a `taf_task` that names no chat is refused, never sent the ordinary way into the taf's
  own chat, where the watch would never hear its answer. That refusal is what has Coach's tools step offer the connection again, replacing it,
  so the chat is named. A routing turn that sent a `taf_task` the request never took ends it `failed`, never `done` with
  Coach's own sentence (the 19 Nov 17:33 ask read "Morning inbox: working." while the taf answered in its own chat).
- **Once.** A request is claimed once per person and `client_id`: a retry gets the same request back and starts nothing.
- **A reply waits for its request's end.** `reply_to` goes on in that request's conversation only once it's `done`, `no_taf`,
  `failed` or `named`, with no turn of Coach's pending; before that it's 409 `reply_too_soon`, so a hand-over made for the earlier
  request can never count as the reply's.
- **Cut off with the phone.** Removing the phone under Settings → Devices revokes its device key, and every watch request
  through it is refused.

Each request is logged with its id and that the device's signature was checked, never with its words.

## The request

`POST /v1/watch/asks` answers, and `GET /v1/watch/asks?since=` and `GET /v1/watch/asks/{id}` read back, the person's own
requests:

```json
{"id": "wa_…", "client_id": "…", "state": "working", "taf": {"id": "taf-…", "name": "Calendar"},
 "line": "Moved your call to 18:00.", "words": "Working", "at": "…", "updated": "…"}
```

| State | Means | `words` (en) |
| --- | --- | --- |
| `accepted` | tafs cloud has it, and Coach's turn has started | Sent · {name} has it |
| `working` | the one taf has it; `taf` names it. A call held for the owner keeps it here, with a line | {name} is answering |
| `done` | the taf finished, `line` saying what it did; or Coach answered it itself, `line` being Coach's sentence (its answer, why none can, or which could) | Done |
| `no_taf` | no taf took it, and Coach's turn ended with nothing to show (no `line`) | No taf took it |
| `failed` | the taf's run failed or was stopped, or Coach couldn't route it, or its card named a taf that isn't the account's | That didn't work |
| `named` | Coach named the one taf with its card that opens a taf's chat (`ask_taf`), and started nothing; `taf` names it, and the phone sends the watch's own words there (below) | Sent · {name} has it |

`words` is in the request's language, in all eight (`runtime/src/cloud/words`). `{name}` is who holds the request: its taf
once `taf` names one, else Coach (one word in every language). The watch shows `line` when there is one, else `words`.

Until 19 Nov, a request Coach answered itself ended as `no_taf` with Coach's sentence, so the watch read "No taf took it"
over a full answer (W5, the owner's Galaxy Watch 5 test). Requests kept from before keep their state.

**The line** is at most 140 characters of plain text on one line: markdown marks, links' targets and control characters
go, and a longer line is cut at a word with an ellipsis (`checkedLine`). With no line from Coach, the state's words stand
in; if Coach's turn can't be started, the taf's own two sentences, checked the same way, are the line.

- **A cut line says so** (the owner's Watch 5 test, 25 Nov: an answer stopped at "…the computer is…" with no way to read
  the rest). When Coach's answer went on past 140 characters (`watchCoachLine`), the request carries `more: true`, as a
  taf chat's does, in `{ask}`, the list and a watch day's turns. The apps say the rest is there and open it whole.
- **The whole answer** is `GET /v1/watch/asks/{id}?full=1`'s `text`, as for a taf chat: each paragraph checked, none cut,
  at most 16 KB, read on the tap from the Coach run that gave the line and kept nowhere. tafs cloud keeps only which run
  that was (`line_run`, never shown). It's only for the person's own request, once it's final, and only while that run is
  the account's Coach's; anything else has no `text`.
- **Whether a watch may send to a taf** is read before any send: `GET /v1/watch/asks` answers `{asks, taf_chat}`, where
  `taf_chat` is always `true` now. The Wear OS watch doesn't read it: Send is always offered in a taf's chat.

## A taf Coach names

A Coach that opens a taf's chat with its card, `ask_taf {taf_id, text}`, never starts a taf's run itself. On the watch it
names the one taf with that card, and tafs cloud reads it when Coach's turn ends (`watchNamedTaf`): the last such card of
that turn, for a taf of the account that isn't Coach and isn't being removed, makes the request `named` with that `taf`.
A card for any other taf makes it `failed`. Nothing is sent from here: the paired phone, reading the request, sends the
watch's own words, as they came and never the card's `text`, to that taf with `POST /v1/watch/asks` and `taf_id`, under a
new `client_id` (below). That request is the taf's own, and whether this person may use the taf is checked there, with
their session. A Coach is given `ask_taf` only by its definition (`coach_types`), which every one of its chats shares, so
it's given once every app draws the card.

## Chatting with a taf

A watch can also send its words to **a taf the person chose**, into that taf's own chat, without Coach routing them.
It's the same route, signature and receipt, with `taf_id` added: `{client_id, text, reply_to?, taf_id?}`.

- **For every account.** A request without `taf_id` goes to Coach as before.
- **Checked in this order:**
  1. the body's shape: `taf_id` is a taf's id, and any other key is still 400;
  2. the phone's device signature, over the whole body with its `taf_id` (KIFF checks the body's sha256, so a body changed
     after signing is refused), and a view-only phone is refused as before;
  3. once per person and `client_id`;
  4. the person's AI consent;
  5. the taf.
- **Only a taf the person may use.** The taf must be in the person's account and not being removed, and KIFF must give the
  person a run grant for it: the same check the phone's own message to that taf meets. Any of those failing is the same
  404 `no_taf`, so the answer never says which. Coach's own taf is 400 `coach_taf`: Coach is asked without `taf_id`.
- **The phone's own path.** The words go through what `POST /v1/tafs/{id}/messages` does, as the person:
  - held for an approval the taf waits on, if there is one;
  - otherwise the taf's run, in the person's live chat with it (a reply goes on in its request's chat).
  
  The watch's `client_id` becomes the message's key, so the same message sent again never starts a second run, even
  after its claim lapsed. The words show in the person's chat with the taf on the phone as any message of theirs does.
- **The watch never approves.** A taf that waits on the person (a held call, a question, a paused run) ends the request
  `done` with `held: true`. The apps say to answer it on the phone.
- **The answer** is the taf's own, checked as Coach's line is (one line, no markdown, links' targets or control
  characters), at most **400** characters (`tafLine`). `more: true` says it went on, and the rest is on the phone. The watch
  may show an amount on screen and never stores it, as the watch's rule already is. A run that failed or was stopped is
  `failed`. Each change is pushed to the person's phones, Android and iPhone, by the request's id alone, as before.
- **`kind: "taf"`** marks such a request wherever it's read (`{ask}` and the list), so the watches
  tell it from a Coach request a taf handled. They keep nothing of it: never their Inbox, Coach's thread or a cache.
- **Read more** (the owner's pick, 20 Nov: a long answer is never trimmed, shown partly, then expanded):
  `GET /v1/watch/asks/{id}?full=1` adds `text`, the taf's whole answer.
  - It's read from the run on each tap and kept nowhere. The first read stays small (the line and `more`), and the whole
    answer is fetched only on the tap.
  - Each paragraph is checked as the line is, none is cut, paragraphs are kept apart by a blank line, and it's at most
    16 KB of UTF-8.
  - It's only for the person's own taf chat whose run finished, and only while KIFF gives them a run grant for the
    taf, read on the tap. It fails closed: KIFF refusing, unreachable or giving none means no `text`. Anything else has no `text`, and the watch keeps the line and "the rest is on your phone".
- **A paused taf takes the message.** Paused, its schedules are off, but a message from the phone or the watch starts its
  run now, as in its chat on the phone. A halted taf or account refuses as the phone's message is refused.
- **Not kept, not stuck.** If the request can't be written after its message went, the client id is freed: the watch's Send
  again comes through, and the message key gives back the same run, which reports to the same request (its run-ended ref
  is made from the person and the client id).
- **Replies** go only to the same taf's request, once it has ended; anything else is 404 `no_ask` or 409 `reply_too_soon`.
- **Not on the watch days.** A message to a taf is in that taf's own chat on the phone, so `/v1/watch/days` leaves it out
  of every day's turns and count.
- **Logged** as `watch_ask` with the taf's id and `signed: "device"`, never the words.
- **Live on the watch, with the phone app not running** (the owner's call 2b, 25 Nov). Each time a person's chat with a taf
  changes, their own phones get a silent push, `{change: "taf_chat", taf_id}`: no words, run or amount, and never another
  member's phones or Coach's chat. The phone reads that chat with its own session and puts it to the watch.
  - **When:** a message of theirs goes into the chat, from any device (`POST /v1/tafs/{id}/messages`, its stream, or the
    watch), and when the run it started answers, pauses or ends.
  - **How tafs cloud hears the end:** the run is started with a run-ended note to `/v1/runs/ended`, under a ref kept two
    days with whose chat and which taf it is (`taf-chat-ref#`). A note is told once per run and state. One whose ref names
    another taf is dropped, and an unknown ref is dropped as any is.
  - **Never in the way of the send:** the push gets a second and a half, then the answer goes on. A push that fails is
    logged.

## Watch days (W11)

The phone's "From your watch" (Coach's Previous conversations, [watch-app.md](watch-app.md)) reads the person's requests
one day at a time: `GET /v1/watch/days` and `GET /v1/watch/days/{yyyy-mm-dd}` ([api.md](api.md)).

- **A read, nothing new kept.** A day is the person's own requests whose `at` (when the request came in) falls on that
  date in the **account's time zone**, the one KIFF answers for the person's session (`time_zone`), UTC when it has none.
  `today` is today's date in that zone, so someone travelling sees "Today" on the account's day.
- **What they said** is the first message of the request's own Coach run, read as the person in the conversation the
  watch route opened and marked (`watch-session#`). Only tafs cloud's own lines are taken off it (language, time zone),
  as in any Coach chat. A conversation the route didn't mark is never read for it, whatever its messages say, and a reply's
  words are its own run's, not its request's.
- **A turn** is `{id, said, said_at, taf?, state, line?, more?, words, reply_to?}`: the state, line, `more` and words of `{ask}` above, in
  the reader's language. Turns go oldest first, a reply straight after the request it replies to, so the apps can show it
  under it. `reply_to` is sent only when that request is listed the same day.
- **The person's own only.** Another member of the account never sees them, the account's owner included, and another
  account's are never read. Tenant and person come from the session.
- **30 days.** A request's conversation is a run's chat, kept 30 days by kiff/agents' keep rules. A request whose
  conversation is gone, or holds no message of its run any more, isn't listed or counted, so a day goes when its
  conversations do. tafs cloud keeps the request, the person's list (their last 500) and the conversation's mark 30 days
  from the request's last change, then DynamoDB's ttl deletes them. Until 19 Nov they were kept 7 days.
- **Read only.** Neither route sends, approves or reopens anything; a reply goes from the watch, or from the phone in a
  Coach chat of its own.

## Where it's served

Every `/v1/watch` route is served for every account. Where tafs cloud keeps no store, each is 404 with `code: "watch_off"`.
