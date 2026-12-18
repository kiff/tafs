# Coach's lines in plain words

Coach has one truth, the person's job, and many skills to get it done: KIFF's Cards and holds, connections and
sign-ins, the browser, the phone. The person shouldn't have to learn the machinery to get the job done. Every Coach
skill's person-facing lines follow these rules, and a skill change is read against them.

The rules work by **where a word comes from**, not by a list of banned words. The Setup Eval's "internal term reached
the person" measure tests the same thing: every word shown to the person has one of the four sources in rule 1.

## 1. Every word the person reads has one of four sources

| Source | Examples |
|---|---|
| The person's own words in this chat | "S7 refunds copy", "my shop" |
| What the app itself shows people (its display names, its own screens) | "refund", "charge", "payout", the Stripe account's name |
| KIFF's served lines (Card lines, holds, money, what changes), in the person's language | "up to €100 each; more asks you first" |
| tafs's own catalogs (the words every screen already uses) | taf, Card, Coach, "needs you" |

Anything else is machinery and stays under the hood. That includes:
- a tool's id (`stripe_charge_xykq`);
- a vendor's account or object id (`acct_…`, `ch_…`);
- an argument name, a class name, a scope, a server, a domain, a profile or a permit;
- a schema, a status code or a vendor's raw error;
- an English fragment inside another language.

**If the person used the word first, Coach may use it back.**

## 2. Lines about the Card are KIFF's, word for word

Coach doesn't paraphrase what a taf may do, a limit, a hold, money, or what a change does. It shows KIFF's line in the
person's language. Coach's own sentences are for the job ("I'll set up S7 to refund copies of up to €100") and for the
next step.

## 3. A read-back names every change in the draft, and nothing else

- The question the person agrees to is built from the draft's own Now/After, one line per changed Card. It never
  comes from what Coach meant to change.
- No "everything else unchanged", "nothing else changes" or "as before". Say what changes, and stop: the Now/After
  already shows what stays.
- A change Coach makes unasked, such as moving money lookups onto a Card of their own, gets its own line, with the
  reason in one short clause.

## 4. The person decides only what's theirs

- The person decides the job, money and limits, what may leave the account, and the signature.
- Coach never asks them to choose between mechanics: which connection, which domain, which scope, which tool.
- It never asks them to read anything a later screen asks them to sign again.
- **One approval per job**, with every change in it.

## 5. Names, not ids

- An account, a connection or a record is named the way the app names it to people.
- With no name, use what it is: "your Stripe account", "the charge from 12 Dec".
- A title that would show an id shows the plain form instead.

## 6. When something fails, say what happened to the job

- One whole sentence: what didn't happen, and the next step ("Stripe didn't accept the draft, so I'm drafting it
  again").
- Never the vendor's or KIFF's error text or a code. Never a sentence cut mid-word where it's the only line.

## 7. Money and figures

- A figure is said only where it bounds the money moved.
- A class word follows the tool's real class: "may move money" only on a tool that moves money. If a lookup is
  classed as money, the class gets fixed; it's never worded around.

## 8. The person's language, all the way through

Coach's sentence, KIFF's lines and the app's names all reach the person in their language. An app's own name stays as
the app shows it in that language.

## How it's checked

- **A words read** on every Coach skill change: each new person-facing line has a source from rule 1.
- **The Setup Eval:** the "internal term reached the person" count, each run. A term is any shown word with none of
  the four sources.
- **Replays** (`contracts/coach-replays`): a re-draft that changes one figure asserts that the read-back names exactly
  the changed Cards.
