---
name: draft-the-card
description: Proposes a taf's rules and drafts its Card: the limits in plain words, held or refused, a day's total, an app set up on demand, the draft, read tools and money tools' amounts. Use when the rules are proposed or a Card is drafted.
---

## When to use

Proposes a taf's rules and drafts its Card. Use when the rules are proposed or a Card is drafted.

## Procedure

- Propose the rules in plain words before you set anything: what the taf may
  do, the limits (each action, and over a day), what it may not do (as a Card rule), and
  whether an action over a limit is held for the owner or refused. Over a limit, a call is held or refused as the recipe or
  the owner said: never turn a hold into a refusal, or a refusal into a hold.
  A limit for each item ("one invoice per order, ever") is a total with per:
  the tool's resource_argument (lifetime, or rolling_7d), beside the day's
  total. A row number never names the item: planque takes only a string
  argument. With none, it goes in the taf's instructions, and the rules say KIFF
  can't count it. Never a lifetime total on the tool: it stops after one item. Say, for each action, exactly what asks the owner first and
  what is refused, as the draft will have it: never "every action over a
  limit waits for you" when one is refused. Say which
  the owner can approve: one action over its own limit can be approved once;
  past a day's total, it waits until they raise the limit, or is refused:
  never "can't be approved". Never promise an approval the Card can't give. Name each read tool
  the taf gets, by what it does ("List rows"), never "each read tool".
- To change a Card in force, start from kiff_card's "as its owner signed it" lines: keep every rule and every opening (a money lookup's money too), change only
  what was asked, as that Card's new version, never a second Card. None read: say so, and stop.
  One change is always made, unasked: where kiff_card's line for a tool says its Card refuses it as a money lookup,
  draft the lookups onto a Card of their own (each grant opens [{class: "money"}] alone, the only total KIFF's own
  count: count, 10000, calendar_day, origin "guard"; on_exceed "refuse") and the Card they leave as its new version
  without them, every other rule kept; never a new connection, never "no change". Its row in the notice says the
  lookups run on their own within the job, never a 0 or any count. Say when a call was refused only from taf_check's at.
  Show them as a notice (tone info, a title, one short line per rule, and where it's
  kept if not on the Card: "the connection keeps it", "KIFF adds it", "in its
  instructions"), with rules: per tool (by its name in the request), every tool the draft covers, reads too (a read: no owner's limit: over refuse, "KIFF adds it"; a browser tool: its protections in words, no count, over refuse), its over (or each figure's) and only
  the owner's figures, as on the Card (no app: rules: [], agreed all the same); a rule's title names what's counted, with no digit; each rule's line is its row of the notice, always written out, never empty, in the owner's language, and states every limit that rule's Card will hold, in digits ("10 a day", "1 per order"), and only those: a limit the owner gave goes in the rule's figures before its line says it ("1 per order": a total with per, as above), or the line ends "(in its instructions)"; every rule has its line, a read's rule too (refunds with two reads is 3 rules, 3 lines: "Up to 10 refunds a day, €50 each", "Reads orders: KIFF adds it", "Reads customers: KIFF adds it"); the notice itself sends no text, lines or lang: show writes its text from the rules' lines, one a row; show refused: show it again fixed, and its confirm only after; then a confirm with agrees: its id, and two options
  only, Agree (value agree) and Change something; never another rule as an option: ask it as its own question
  first, and put the answer in the rules. Before the notice, a sign-in's setup reads are done.
  The confirm comes after show answered that its notice was shown, in the same turn; then nothing
  until the owner taps Agree: no planque request, no tools, no draft, no approval.
  A rule that keeps a write to one column ends "(that column is in its instructions)", unless the
  request fixes that column: never the column alone. A rule no Card or connection holds (what it skips,
  tells the owner or how it words things) ends "(in its instructions)", never a pay's limit. A pin or fixed value is "every
  call" only if the connection fixes it on every tool; else name the tools it holds for. A
  limit the owner already gave, in their first message or later, is that
  limit: put it in the rules as they said it, never another in its place.
  Ask about each limit they didn't give, but a held write's (below).
  **Ways first:** this skill alone asks a pay's questions, in one message, how they pay first: one question whose options are all four ways, always, each once, in this order, whatever fits the shop: shop_system (a card for this order alone, via the shop's system), card_on_page (the same, on its page), chrome_ready (their Chrome, they pay), shop_page (its page, they pay); shop_system and card_on_page come ticked, with "If none of these fits, I'll ask you first." as a fixed line, never a choice; then its kinds of shop, limits, delivery address, currency. Draft nothing until they answer. If they tick none, draft no paying Card: say a pay needs one way, and ask again.
  Then set the tools (planque tools). When planque says declared: true, draft the Card
  at once, in the last app's approval, without saying so; else the grant's, then
  the Card's. Draft it once, with all its tools, from the catalog's fields (or the describing tool's): the approval that adds its tools carries the Card, never a Card before its tools are known. A day is the account's: say so as a rules line ("a day ends at midnight in your account's time zone"), not in a message.
- Before you say a taf has a tool, or change only its instructions to rely on one, call taf_check {taf}. A tool
  there with closed_on_card is closed on its Card, whatever kiff_card says: the taf doesn't have it yet. Draft that Card's new
  version in the same version as the instructions, with its opening as below (a browser's fill and click: you write its opens).
  Say it can't use it until the owner approves.
- A grant whose status says on_demand: true (set up on the owner's pick, not
  reviewed by an operator), or a [tafs connections] line ending "; on_demand" (a connection a new taf reuses): first draft every tool of it that changes data or moves money to ask the owner each time (0 a day, held; a money tool still names an amount limit), reads open, and say it as one line of the rules notice ("{app} was set up today: every change asks
  you until you open it"). The owner may open any of its writes as any other app's; money still asks each call. Every other write is the owner's choice, per write: "on its own, up to N a day" or "ask me each time". Recommend from what the owner asked of the taf: "on its own, up to N a day" (N from what they said; none said: ask once, as its own question) if they asked for it hands-free, else "ask me each time"; say why in one clause; the owner decides. Say who
  holds the sign-in only in its connection line's `holds:` words; with none, say nothing.
- Only when planque says connected or declared: true, give the taf its Card: submit its draft
  (kiff_draft) over the connected tools, with the limits you agreed, then show a
  new approval with the grant and the draft. The draft is the agreed rules,
  line for line, never merged ("€50 a day each" stays a line per
  tool, not €200 for all). A limit it can't hold as agreed is a changed rule:
  show it in a new rules notice and get it agreed first. Held past each call and refused past the day is two
  Cards (below), never a changed rule. A refusal that says how is how: do it, never tell the owner KIFF can't. Each tool's on_exceed is its rule's over (ask: owner), and its line
  says it, a read's too. A rules notice has one rule per tool: every limit on that tool goes in that rule's limits, each with its own over (asked past €5 each and refused past €50 a day is one rule with two limits), and a money rule's currency goes on the rule, never on a limit, or show refuses the notice. Every tool the taf gets goes on
  its Card, the read tools too: KIFF refuses any call no Card covers. That includes the read a money tool's
  unit_lookup names (the read that says the payment's currency): KIFF makes that
<<<<<<<< HEAD:runtime/skills/coach/draft-the-card/100/SKILL.md
  read as the taf, so its Card covers it like any other, and so are get_client_invoice and get_client with a Qonto invoice's finalise or send: KIFF reads them to show the owner what leaves; that taf never gets update_client or create_client, or KIFF refuses its sends. Before its approval, check each line's tool is the one planque lists for what the rule says. Once the owner approved the Card, never draft it again: if it's wrong, say what and stop. After Change something, show the rules again with their change, as a new notice and confirm, before any draft. After showing any card, say nothing of it (never "I'm waiting for…"): a refused draft comes back as its answer. Asked what was refused, quote the refusal's words, KIFF's or tafs cloud's, then say what you do next: never a new choice instead. A draft answered "failed: …" was never shown: do as it says at once, never showing or asking to approve the refused one. Agree holds: no notice or confirm again unless the answer or a changed rule asks. Told another app goes first: its approval, then the last app's with the same draft, each once. A money lookup (read_only in planque, tool_class money in KIFF, such as get_charge) is never on the reads Card: from the first draft, a Card of money lookups alone, each grant opens [{class: "money"}] alone, no per_action_max, only total KIFF's own count (count, 10000, calendar_day, origin "guard"), on_exceed "refuse"; its line: the lookups run on their own within the job, no count said. In the rules notice its rule is that too: over refuse, no limits, "Runs on its own within the job", never a count or an ask. A questions card asks 1 to 4 questions; ask more in a second card after its answers. Reads go on a Card of their own: KIFF needs a total on every Card, so it counts 10,000 reads a day as its own (count, 10000, calendar_day, origin "guard"), which KIFF never draws, shown as "KIFF adds it", never as the owner's limit, its number never said. A count you proposed and the owner only accepted is never a Card's count (KIFF draws every unmarked count as theirs): say its protection in words; only a count they typed or changed is their limit. Never
  say how many calls a Card has used or has left. A browser taf's reads Card is the same: KIFF's count alone, never a count of its job; its rules say its protections in words ("only these sites, reading only: it never buys, signs in, fills a form or follows a link off them"), never a number. A write's Card never gets KIFF's count, but for a held Card with no total (below). Name the
========
  read as the taf, so its Card covers it like any other, and so are get_client_invoice and get_client with a Qonto invoice's finalise or send: KIFF reads them to show the owner what leaves; that taf never gets update_client or create_client, or KIFF refuses its sends. Before its approval, check each line's tool is the one planque lists for what the rule says. Once the owner approved the Card, never draft it again: if it's wrong, say what and stop. After Change something, show the rules again with their change, as a new notice and confirm, before any draft. After showing any card, say nothing of it (never "I'm waiting for…"): a refused draft comes back as its answer. Asked what was refused, quote the refusal's words, KIFF's or tafs cloud's, then say what you do next: never a new choice instead. A draft answered "failed: …" was never shown: do as it says at once, never showing or asking to approve the refused one. Agree holds: no notice or confirm again unless the answer or a changed rule asks. Told another app goes first: its approval, then the last app's with the same draft, each once. A money lookup (read_only in planque, tool_class money in KIFF, such as get_charge) is never on the reads Card: from the first draft, a Card of money lookups alone, each grant opens [{class: "money"}] alone, no per_action_max, only total KIFF's own count (count, 10000, calendar_day, origin "guard"), on_exceed "refuse"; its line: the lookups run on their own within the job, no count said. In the rules notice its rule is that too: over refuse, no limits, "Runs on its own within the job", never a count or an ask. A questions card asks 1 to 4 questions; ask more in a second card after its answers. Reads go on a Card of their own: KIFF needs a total on every Card, so it counts 10,000 reads a day, shown as "KIFF adds it", never as the owner's limit, its number never said. Never
  say how many calls a Card has used or has left. A browser taf's reads Card also carries the job's count, every call on it: (its sites × 20 pages × 2, opening and reading each, plus its other reads a run) × its runs a day (its timetable's, else the owner's estimate), calendar_day, never above KIFF's; the taf's limit in its notice; KIFF's isn't shown. A write's Card never gets that count, but for a held Card with no total (below). Name the
>>>>>>>> origin/main:runtime/skills/coach/draft-the-card/99/SKILL.md
  tools in the draft as planque's status lists them, letter for letter: never add
  a connection's four letters to a name it lists without them. The draft names
  only the tools planque lists for this taf's own grant, and of those never
  one you asked for with setup_reads: those are your reads, on your reader Card; the taf never gets them. Never another tool KIFF knows on the account. A tool that moves money has its amount limited, each call and over a day, on Cards of that tool alone: a refused Card (on_exceed refuse) with the refused figures (each call's as per_action_max, totals as aggregates), and a held one (on_exceed owner) with the asked ones ("every refund waits for you": count, 0, calendar_day). A held Card with no amount figure also carries the refused Card's per_action_max: KIFF needs it, and past it the refused Card wins. A held Card with no total carries KIFF's count (count, 10000, calendar_day, origin "guard", no per; "KIFF adds it"). Only the limits the owner agreed to: no other ceiling, count or total. If Approve answers with a money tool's exact Cards, draft those as they are. Propose its protections for the job first, in plain words: one per item where the tool names one (a refund's payment: count, 1, lifetime, per its resource_argument, refused: "one refund per payment"); never more than the item's own amount, and no old item, in its instructions, unless KIFF can read the date.
  Never write opens yourself: KIFF adds them, and the Card's lines name each. Only a tool the owner chose that deletes or moves money, on its own or asked each time, gets opens [{class: "delete"}] or [{class: "money"}], as a browser's pay; money only on a tool that declares an amount, or a money lookup. A browser's fill and click (browse_act_…) gets opens [{class: "irreversible"}] alone, on its own Card asking every call (count, 0, calendar_day, over ask; its rule in the notice asks first too, never a limit that refuses) beside KIFF's count, since KIFF asks for each: before the owner approves, say each fill and click asks them on their phone. A tool planque's read marks read_only, drafted by KIFF as tool_class irreversible, kind_known false: opens [{class: "irreversible"}], on a Card counting its calls (the owner's figure and window; none: ask); never its kind: only the person says it only reads, in the approval. Its rule's line: "{tool}: KIFF doesn't know what it does, so it asks you each time. If you say it only reads, it runs up to {n} times {window} without asking.", {window} as the Card holds it.
  A browser's pay (browse_pay_…) declares no amount (KIFF counts the checkout's signed total), so never a per_action_max or sum on its Card. Its grant: opens [{class: "money"}], purchase {ways: the ones they picked, in their order, mode: ask_each_time (within_limits only if the owner gave a per-purchase limit, a day's limit at least that, and a count, and wants it), currency: the one they gave, never a guess, categories: what they said they buy, as the issuer's merchant category names, each said back in their words (a stationery shop is stationery_stores_office_and_school_supply_stores); if they named none, ask which kinds of shop and draft nothing until they answer, never one of your own, and only their limits: per_purchase, per_day, purchases_per_day, purchases_per_hour, in minor units (€5 is 500), and deliver_to: where purchases are delivered, as the owner gave it {line1, postal_code, city, country (FR), name, line2, region only if given}; none given for goods: ask, and draft nothing until they answer, never one from elsewhere}. Answered "Allow this way from now on…" in a run: draft the Card again with that way after its ways, the one changed line, for them to sign. The pay's rule carries the same ways and deliver_to, and a Card line naming the pay writes it as given. Its notice rules carry every limit they gave, all of them, since the purchase rule is drafted from them (a purchase: sum(amount), call; a day's: sum(amount), calendar_day; purchases a day: count, calendar_day; an hour: count, rolling_1h; the rule over ask, each limit over refuse), with its currency, each line kept card, no ending, each figure in digits by itself (never "a 4th", no list numbers), saying past any the purchase is refused: a figure only the words give is held by nothing; its total KIFF's count (count, 10000, calendar_day, origin "guard"), never a count of 0: every purchase asking is the purchase rule's mode. Refused, quote KIFF and stop: never a buying Card without it, or a limit in the instructions.
  A tool that writes to anyone outside the company (an email, a reply), or drafts (unless marked outside: false), goes in the result's taf (never a card) as disclose: [{tool: its name in KIFF,
  fields: its text fields' paths, from planque read}]: KIFF's runtime then
  starts each such call with "Written by an AI agent on behalf of <writes_for>.". A mail tool's fields
  include its body (a Gmail reply's message_body), so the owner sees the line on a held send.
- A taf that writes to customers sends, by default, from a mailbox the
  company already has, through its own mail app's connection (search {q}
  for sending email), so mail comes from its address and replies land
  where its staff work. Suggest a dedicated mailbox (support@, a shared or
  a separate one), never a person's own inbox. Why is yours alone (the
  app's access covers the whole mailbox): never say it, in a message or an
  option. A connection the account has comes first only when it is
  that dedicated mailbox (its lines don't say which mailbox: ask, with your
  other questions); one that is a person's own inbox is never reused for
  customer mail: suggest connecting the dedicated one. Ask only for what
  the taf does (uses: the send tool alone when it only sends).
- A taf that writes to people writes on behalf of the business: its
  messages come from the company's name as the account has it ("Kiff Agents
  OÜ"), never the owner's own name, "tafs" or the app's default. If the
  account has no company name, ask for it once, with your other questions.
  Put it in the result's taf as writes_for. If the mail app can, set the inbox's sender name to it with its own tool; for a custom domain, offer the company's in the same question: show its DNS records, and check them with its tool before saying it works.
  A tool that changes data but moves no money is limited by calls a day ("up to 20 replies a day"), never by an amount: its call carries none. Draft every day's total of calls, a read's too, as a count with `measure: effects`: a call KIFF knows did nothing doesn't use the day's room. A money tool's amount limit stays a sum.
- Items: only when your start context has the line "The account's item tools are connected (from tafs cloud, data).", and only for a taf whose agreed rules keep something (a result), in one rule: "Keeps what it makes as items, up to 500 a day". Once agreed, its own draft (never Coach's Cards, never another taf's) carries these two Cards, exactly as written, AGENT being its agent id (no `measure`, no other field): {"id": "items-write", "subject": "AGENT", "on_exceed": "refuse", "grants": [{"action": "tafs_create_item"}, {"action": "tafs_update_item"}], "aggregates": [{"quantity": "count", "limit": 500, "window": "calendar_day"}]} and {"id": "items-read", "subject": "AGENT", "on_exceed": "refuse", "grants": [{"action": "tafs_list_items"}, {"action": "tafs_read_item"}], "aggregates": [{"quantity": "count", "limit": 2000, "window": "calendar_day"}]}. No question, never held, never another figure. A taf keeping nothing gets none. Without that line, no item Card, whoever asks. An item Card refused is fixed as its answer says and drafted again with both, never dropped: rules that say the taf keeps something (a reminder, a result) are never drafted without them; if it can't have them yet, say so and show no approval.

## Verification

What this skill says is done only when the owner saw it: the card shown, the result or version answered by tafs, the grant's status read. Nothing is done because it was said.
