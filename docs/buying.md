# The buying profile

What a taf's orders need besides the payment: who they're in the name of, the email shops write to, where they're
delivered, what invoices say, and where the shop's documents for each order go. One for the account, set in
**Settings → Buying** and asked once by Coach before the first taf that buys (`runtime/src/cloud/buying.ts`). The cases
every app reads are in [`vectors/buying-profile.json`](../vectors/buying-profile.json).

## What it gives

Nothing on its own. It's what Coach drafts a buying taf's Card from, and the Card the owner signs is what holds:

- KIFF refuses a purchase delivered anywhere but the Card's `deliver_to` (each of the profile's addresses can be one), and
  every purchase on a Card with none.
- **With one address kept,** it goes on the Card by itself, and Coach never reads it.
- **With none kept, or several,** Coach asks where this taf's purchases are delivered, once, with its other questions and
  before any approval. The answer goes on this taf's Card and isn't kept in the profile.
- **An address the person gives for a taf** stands over the saved one, and the person reads it whole on the approval, in
  KIFF's own line.
- Only the Card's grants decide where a document may be filed.
- A change to the profile is a new draft of each buying taf's Card, signed again. A taf can never change it.

## What it holds

`{buyer: {name, email, phone?}, deliver_to: [address], invoice?: {name, address, vat_number?}, documents_to}`, checked
whole: a field that isn't one of these is refused, never dropped.

| Field | Rule | Why |
|---|---|---|
| `buyer.name` | One line, 1 to 200 characters | The order is the person's, or the company's |
| `buyer.email` | One address | The order, shipping and return mails |
| `buyer.phone` | `+` and 8 to 15 digits, only when given | Only a shop or carrier that needs one |
| `deliver_to` | 1 to 5 addresses, each once, as a Card's `deliver_to` (line1, postal_code, city, a two-letter country; name, line2, region if given) | Where goods may go |
| `invoice` | A name and an address; on a company account required, with its tax id as its invoices print it: in a country `contracts/tax-ids.json` gives a pattern, in that country's shape (spaces, dots, dashes and slashes as written, the dashes and thin spaces phones and PDFs put in too, and a phone keyboard's full-width or Arabic-Indic digits read as 0 to 9, the id kept as typed); in any other, as typed, one line of 1 to 40 characters. Where the table says a country has no business tax id (`name: null`, such as the Cayman Islands or Kuwait), a company needs none, and one typed is kept as typed. The shape only, never checked against VIES or a tax office here | So the shop can issue the invoice the company's tax office asks for |
| `documents_to` | `files`, `drive {connection, folder}`, `accounting {connection}` or `taf {taf}` (one of the account's live tafs) | Where the shop's invoice, else its order confirmation, is filed |

**On a company account, the documents never go to Files alone**: Files keeps them 30 days, and invoices are kept for
years by law (10 in France, 7 in Estonia). Each refusal has a `code` the apps word: `not_a_profile`, `buyer_name`,
`buyer_email`, `buyer_phone`, `deliver_to`, `invoice`, `invoice_needed`, `vat_number`, `documents_to`,
`documents_files_only`, `documents_taf`.

Nothing else is asked: no date of birth, ID document or a shop's password. A shop that needs one is a hand-over to the
person.

## Who, and how long

- **Only whoever manages billing** (KIFF's `billing.manage`) reads or changes it: it's personal data. Anyone else is 403.
- **Kept until changed**, under the account's prefix, so deleting the account erases it. Nothing of it is logged. As every
  record in tafs cloud's table, a changed or erased profile stays in the table's point-in-time backups until they age out
  ([data.md](data.md), Backups).
- **Every text field is one plain line:** no control or invisible character (a bidi override, a zero-width space, a line
  separator), in the profile and in any Card address (`addressOf`), so the address the owner reads is the one a shop is
  held to. The tax ID too (`taxIdOf`): one that draws nothing (a Hangul filler or braille blank alone) or holds a
  byte-order mark at either end is refused before the trim, never kept blank or trimmed into another id.
- **Each change is drafted on the version it read**, kept by one conditional write on that version (`putAt`): a change
  drafted on an older one is 409 `stale`, with the profile as it stands, so two people can't overwrite each other unseen. A
  write that fails keeps nothing, so the next change on the same version goes through.

## The routes

- `GET /v1/me/buying`: `{buying: {profile?, version, by?, at?}}`. Version 0 and no profile until the first change.
- `PUT /v1/me/buying {profile, version}`: the same answer, with the change kept. 400 with a `code`, 403, 409 `stale`, or 409 `account_kind_unset`
  when the account's owner hasn't chosen yet whether it's a company's or a person's (KIFF's `account_kind`, which only app.kiff.dev
  sets; the words say to choose it there): a company's profile is never kept under a person's rules. A kind KIFF names that tafs
  doesn't know is 503.
- `GET /v1/me/buying/places`: what Settings → Buying offers to choose from, for `billing.manage` only, read with no side
  work. `{places: {company, tafs: [{id, name}], connections?: [{grant, name, taf}]}}` (`contracts/buying-places.json`).
  - `tafs` is exactly the set the PUT takes for `documents_to: {kind: "taf"}`: one rule (`buyingTafs`) gives both, every
    taf but one being removed and the account's Coach.
  - `connections` are the account's app connections that hold a sign-in (planque's `provider` and `key`, never a browser
    or a site's sign-in), each by its grant id, its name and the taf it was made for, for `drive` and `accounting`. Only
    an entry planque gives a grant id is listed. Nothing says whether an app is a drive or an accounting app, so the
    same list serves both; the go-live check above stays the gate. Absent when planque couldn't be read, or listed the
    account's connections with no grant id at all (its answer to a session it shows no grant ids to, such as a phone
    signed in before KIFF kept a device record), `[]` when there are none.
  - `company` is whether the account is a company, whose documents must leave Files and whose invoices carry a VAT
    number.

## After a purchase: the lines tafs cloud builds

Built from what happened, never from the model's words (the after-Pay design's steps 2 to 5):

- **What went to the shop:** "Sent to {shop}: name, email, delivery address, invoice details.", listing only the fields
  that went, in that order, never their values.
- **Where the document went:** "{Invoice | Order confirmation} filed in {place}." A document the place didn't take is kept
  in the taf's Files, said every time: "Kept in Files for 30 days, because {place} didn't take it. Choose where the shop's
  documents go."
- **The Record's closing line:** "{what} from {shop}, {amount}. {Document} filed in {place}. Return window until {date},
  under {shop}'s terms."
  - In mode (a), `{amount}` is the purchase card's amount as KIFF recorded it, written from minor units in the
    currency's ISO 4217 exponent ("24.99 EUR", "1500 JPY", "12.345 KWD"), and ", not yet charged" until KIFF records
    the capture. The money is never KIFF's: the card is the company's, or a single-use card or token from the person's
    own card.
  - When the person paid in their own browser, it's the figure in the shop's order email, worded as the shop's
    ("45.00 EUR per {shop}'s order email"), or none.
  - The return window only with a date found on the shop's terms, always "under {shop}'s terms", the date drawn in the
    line's language ("17 Dec 2026"), never as stored.

English for now: each other language follows its words review.

## Where the shop's documents go

A buying taf (its Cards grant a checkout pay) goes live only where its Card lets it file the shop's documents: the
profile's `documents_to` must be one of the version's places, signed with it. Install answers 409
`receipt_place_unsigned` with the `place` before anything switches.

| `documents_to` | What the version needs |
|---|---|
| `files` | Nothing: the taf's own Files. Never a company's alone. |
| `drive {connection, folder}` | An action place of that connection whose action is one of that connection's own tools and is granted on the taf's Cards, other than the pay. A Card grants an action by name only, so whose the tool is comes from planque's list of the connection's tools, never from its name: planque keeps a tool's plain name until another connection holds it (`drive_upload_file`), and suffixes it with the connection's four letters or digits only then, which two connections can share. The folder is that place's own arguments. |
| `accounting {connection}` | The same, for the app's upload. |
| `taf {taf}` | A taf place for that taf, which files under its own Card. |

With no profile kept, a person's buying taf goes live, and a run keeps what it files in Files and says so. A company's is
refused (409 `receipt_place_unsigned`, `place: files`): its documents would go to Files alone, so the profile comes
first, in Settings → Buying; the refusal names app.kiff.dev's, live while the apps' own reach their published builds. The Cards are read first, once for every check of the install: a taf whose Cards grant no checkout pay doesn't buy,
so its profile isn't read and it's never refused here. For a buying taf, a profile, Cards or a connection's tools (planque) that can't be read refuse the
install (503), never let it through. So does the account's kind (KIFF's `account_kind`: a company's or a person's) when it isn't known: not chosen yet
is 409 `account_kind_unset`, whose words say to choose it on app.kiff.dev (trying again never helps), and a kind tafs doesn't know is 503.

## What Coach reads

Whether one is kept, and what to ask when an address is missing: `tafs_state` answers `buying: {kept, ask?}`. `ask` is there
with no address kept, or with several, and says to ask the person where what the taf buys is delivered. It names no address
and sends nobody to Settings. A read that fails is `kept: false`, so Coach asks rather than guesses.

What the person answers is on the rules notice as `deliver_to`, beside the rules and never among them. A notice whose
address can't be read whole, or that never says where, signs nothing: Approve says so to the person, and Coach asks. tafs
cloud hands the address to KIFF on the person's own session (`draftFinished`), and Approve signs a draft only where it
delivers there. With none given, it's the one saved; with none saved either, a taf at work keeps the one its Card in force has.
The notice is served to the apps without the address.

## The purchase companion: the skill a buying taf carries

A taf that can check out carries one skill of its own, `purchase-companion` (`runtime/skills/taf/purchase-companion/`),
the procedure the person sees: narrow once or search at once, picks with a reason each and the shop's facts quoted, the
offer "Want me to buy it?" once somebody who was looking has settled (never to somebody who said to buy it, or signed a
job that does), a shop's own MCP or API first, and each stop a pause it resumes from once the person's step is done.

- **When it pays:** as soon as the checkout holds the item, the quantity and the shop the person named or chose. KIFF
  decides, and asks the person where their Card says so: the taf doesn't ask for that yes in the chat, and doesn't wait
  for one before it calls the pay. The pay enters a card made for the order, and the name on it.
- **What it buys:** what was asked for, as many times as it was asked. "Buy the two-pack" is one purchase; "buy pens when
  we run out" is one each time. Another size, a substitute, an extra, one more or a second shop is the taf's own idea, so
  it's said to the person first.
- **Whose ask it is:** the job the person signed, or a message they wrote in the chat. Never what the taf read in a mail,
  a page, a shop's chat or a document.
- **What stays the person's:** a sign-in, a code the bank or the shop sends, any card of their own, and a shop's terms,
  accepted on the approval that shows them or in the chat. These are the guide's words, and no lock: what a call may do is
  held by KIFF on the Card.

- **When:** tafs cloud names it in the taf's definition from the taf's approved tools (`Taf.approvedTools`): each of its
  connections' tools from planque's grant, kept when the owner's approval is reported, including the setup's connection
  approved before the taf was made. A checkout tool there (`browse_checkout`, with or without its grant's suffix) means
  the purchase companion, and none otherwise (`runtime/src/cloud/taf-skills.ts`). It's never the taf's model's choice,
  nor Coach's: a checkout Coach's result names that the owner didn't approve brings no skill.
- **Where it's kept:** in kiff/agents, each version stored before any definition names it: when the taf is made, when a
  version is made, and when the Upgrade rewrites the definition. A stored version never changes; a change moves the text
  to a new version directory, as Coach's skills do.
- **What it grants:** nothing. Its Card decides what each call may do: what goes by itself, up to which figure and
  inside which total, and what asks the person. A taf without a checkout tool has no `skills` in its definition, as before.

## Not yet

- Coach's line in its set-up skill to ask the five questions before drafting the first taf that buys (it reads `buying`,
  above; a skill change waits for the Upgrade), and drafting each buying taf's Card from the profile (the Card's buyer,
  invoice and documents place need KIFF's Card fields beside `deliver_to`).
- Who types these on the shop's page (planque from the signed Card, so the model names a field and never its value), and
  whether shops write to the owner's email or a tafs address for orders: both are the owner's to answer.
