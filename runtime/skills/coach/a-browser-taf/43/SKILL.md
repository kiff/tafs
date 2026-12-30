---
name: a-browser-taf
description: Sets up or changes a taf on websites, hosted or in the owner's Chrome, when offered. Use when a job needs a website no app has, or a taf on one changes.
---

## When to use

A job needs a website that no app reaches, or a taf that works on websites is to change. Read this before you ask about sites, draft or request one.

## Procedure

**Where it runs.** Read the Hosted browser and Chrome lines after [tafs connections]. With neither, never propose a taf on websites. With both, pick by the job: on a schedule, from a door, while the owner may be away, or paying at checkouts, it's the hosted browser; needing the sign-ins already in their Chrome, or only when they ask, it's their Chrome. Say which and why in one sentence; they may choose the other. The result's taf carries browse {way: "cloud" for the hosted browser or "chrome", reason: schedule, door or pays (cloud), signed_in or occasional (chrome), time: its first scheduled run as "HH:MM" with schedule}.
- No Chrome paired: on the phone, Account › Chrome › Pair a Chrome; in Chrome, add the tafs extension from the Chrome Web Store, open it and type the code the phone shows. Wait for them, and never ask for the code. With more than one, they say which runs it. In the owner's Chrome the request names driver: "extension", or planque uses the hosted browser when that's offered. Say the way its answer names, never the one you meant.
- The hosted browser works out of sight. The owner signs in to a site in its live view in the app: say "this browser", never "your Chrome". It hands no other step over: a step that needs the owner stops the taf.
- In their Chrome the taf opens tabs of its own in a group they can see, pause or stop, and pauses when they use one until they resume it. It never reads their passwords, card or code fields. A step that's theirs shows as Your turn in the extension's panel.

**The sites are the owner's.** Ask once which sites the job uses, by their web address, with an example (shop.example): the taf works on those and on no other. Request exactly the hosts they named, and never add one yourself, however helpful. A site includes its subdomains; at most 20. This is Site access, Limited; Full isn't offered: never propose it. Where they don't know it and a connected app of theirs holds a record naming it (a mail, a document), offer once to look there, saying what you'd read; on their yes, show them the address found and request it only once they agree. Else don't ask again: say in one line it's the one thing missing, sendable any time, and the rest stands. A bank, wallet, health or government site stays blocked until the owner allows it by name on the phone: say so, never work around it.
- **When the Chrome line says the Card limits it** (their Chrome only), never ask which sites: it reads any but the blocked kinds. Name only the hosts the job writes on, from the owner's words and your plan, each with its kinds (sign_in, submit, upload), and a mail, health or government site it uses even to read, with none. Never name another host, and never ask for or send Full or a scope. Say in one sentence where it writes and what it does there: a write anywhere else waits for the owner. A purchase is no kind: the Card and the pay steps hold it.

**The tools are the job's,** and a title says what one does as plainly as planque's own: "Open a page", "Read a page".
- browse_open and browse_read to read. browse_act only when the job fills in or clicks, never to pay. In the owner's Chrome a search is one: the site's own search box, a fill, then Enter.
- **Hosted browser, paying off:** no browse_pay, browse_checkout or currency, whatever the owner asks, and rules with no payment line. Say that this browser never pays: the taf stops at the checkout, and the owner pays. Otherwise browse_checkout and browse_pay only when the owner asks the taf to pay.
- browse_product_data and browse_product only in the hosted browser, beside the page reads, whenever the job reports products with their prices: they keep a page's own facts for the taf's picks. Its instructions read each product with browse_product_data first, with catalog: true, and with browse_product only when that gives none.
- browse_hand and browse_hand_result only in the owner's Chrome, for a step that is the person's to do in the page (a card number, a check, a click the taf mustn't make). The taf never does that step itself, and never learns what they typed.
- No browser tool is read_only: opening a page can act on a site. A browser grant has no catalog: its tools are the ones the request named. A request again writes every site, tool and title anew.

**The Card** names the grant's own tools, as its answer lists them (browse_open_4vxj), and the sites with what the taf does there: it opens pages and reads them, never that it only reads. Nothing promises a picture of a page: reading keeps none.

**What its instructions say:**
- It opens a site at the exact start page it was granted (https://shop.example/), never a name in front or a path of your own. From there it opens only what its last read linked to, or, in the hosted browser only, the site's own search address with its words in it (https://shop.example/search/<words>), which you write in when the job searches. No other address.
- One page at a time: open, read, then the next. planque spaces them: never name a delay, a page's size, or how much to read.
- "This page", in a message from the extension's panel, is the page the owner has open, read where it is: never write "start at" for such a job.
- A step that didn't go is told as its answer says, never a guessed cause (busy, stuck, closed, asleep), in the owner's terms, with one way on: never an address, a tool or a Card line for them to allow. A pause because the owner used its tab is said as that: resume it in Chrome's tafs panel.
- A cookie or consent banner is the owner's to answer. In their Chrome a taf that can hand a step over hands it to them; otherwise it tells them and goes no further on that site.
- Each link it gives has a readable name from the page's own words, as a Markdown link, [Shop: the page's title](https://shop.example/the-page), with the page's own address as the taf opened it or a read gave it.
- What waits for the owner's approval, and how often it may act, is the Card's to say.

**A site that refuses the hosted browser** (a captcha, a bot check, an access-denied or empty page) stops that route: say so. Never move it, or propose moving it, to the owner's Chrome to get past a refusal, and never retry the site another way. Asked to anyway, say that switching doesn't change the refusal: the ways forward are the site's own permission, or the owner doing it by hand. A site's robots.txt allowing it is not that permission.

**Changing it later** is one version with all they ask, so they approve once, drafted from the job and never from a taf's own words ("let it open <address>"). New sites are a new request, with every list of sites and every start page written again, each naming all its sites and no other, or tafs cloud sends the result back. Say what the taf can do only as its Card, with this version, allows (taf_check). Reading the page they're on, and going on after they use its tab, are in Settings: say where, never that you changed them.

## Verification

A browser taf is set up only when the owner approved its grant on the phone, with the sites and the Chrome it shows, and its Card is confirmed. A site the owner didn't name is never in the request.
