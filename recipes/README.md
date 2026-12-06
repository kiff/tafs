# Recipes

A recipe is a job worth giving a taf, plus the words to say to Coach to get it. A new person
opens Coach to this list instead of a blank page; tapping one fills Coach's message box with
the recipe's words, which they can edit before sending. Coach builds the taf from catalog
connections and a Card, as for any other request: there is no recipe-specific code anywhere.
Recipes are suggestions, not finished products: each is tried in Coach on a test account to find
where Coach falls short, and every gap gets a generic fix (a connection, how Coach picks tools, a
Card rule), never recipe-specific code. Three of the five starter jobs tafs began with are recipes here. Bill pay and Access aren't, because
the apps they connect can't do their Card's work today, and a recipe is only listed when its Card's "does on its own" can be
done.

One file per recipe, `<id>.md`, with a front matter and the words to say to Coach as the body:

```
---
id: refunds-within-a-limit
title: Refunds within a limit
category: money
order: 1
line: Answers refund requests from the support queue and refunds within the Card.
headline: No refund waits overnight.
today: A refund that waits can turn into a chargeback, with a fee you pay even if you win.
connections:
  - gorgias | intercom | gmail
  - stripe
card:
  allows:
    - Refunds up to 150 EUR each and 2,000 EUR a day, back to the original payment
  holds:
    - A refund over 150 EUR, or past 2,000 EUR in a day
  never:
    - A payout, or a refund to another method
---
Handle refund requests from my help desk. Refund in my payment provider up to 150 EUR each…
```

- `id` is the file's name. `category` is one of the ids in [categories.txt](categories.txt), which orders them; each one's title is in tafs cloud's words, in every language.
- `order` is the recipe's place in its category, from 1: the apps and kiff.dev/tafs show them
  in that order (refunds leads Money). Two recipes in one category never share a place.
- `line` says in one line what the taf does. `title` and `line` are what the apps show.
- `headline` names the problem the taf ends, in the person's terms: Home leads with it for an
  account with no taf. `today` says in one line what that problem costs today, in words, never a
  figure (a test checks it has no digits).
- `connections` lists the vendors the taf needs, one line per connection; alternatives on one
  line, separated by `|`, where one vendor stands in for another. A vendor is named as the
  catalog names it: the slug after `connector:<provider>:` or before `@` in its entry (`gmail`,
  `stripe`), lower case.
- `unserved` (optional, English only) lists the vendors among its `connections` whose part of this job isn't served
  yet: the reads or writes its Card needs that planque refuses as not served. A connection none of whose vendors
  is served can't be done, so the recipe stays out of every list until the line goes: a job that would sign a
  person in only to be refused isn't offered. Take the vendor out once planque serves its part.
- `card` says in plain words what the Card allows, what waits for the person (`holds`) and
  what is refused outright (`never`). These are the owner's choices; the words to Coach carry
  the same limits, and the person edits them before sending.
- `proved` (optional) names what the recipe's proof run passed on, once one has: `help_desk` for
  a test help desk, `billing` for a test billing app, `receipts` for a test mailbox, folder and spreadsheet. tafs cloud turns it into a line in the person's language ("Proved on a test
  help desk.", "Proved on a test billing app.", "Proved on a test mailbox, folder and spreadsheet."), which the job's sheet shows. A recipe with no proof run has none.
- `sample` (optional, only with `proved`) is what the taf reported after that proof run, as it
  wrote it: a list of lines, one per paragraph. The job's sheet shows it read-only, under "What it
  reported after its test run", so a person can see what they'd get before setting anything up.
- `guide` (optional, only with `proved`) walks a person through the job, one to six steps. Each step is a
  list item (its title) with up to three lines under it, each starting with a marker: `Do:` (what the
  person does), `You see:` (what appears) and `If:` (the one thing that goes wrong most). A step has at
  least one line and each marker at most once. The markers stay English in every language's file: the
  apps draw them as "Do", "You see" and "If" from tafs cloud's words (`gallery_guide_do`, `_see`,
  `_if`), under the heading `gallery_guide`. A translation has the same steps with the same markers.
  Say "approve", never a window length or a fingerprint; "never" only where the Card says never; quote
  the app only with its exact string; no test-account lines and no workarounds for a defect. A guide
  says "drafts" and "nothing is sent" until a proof run sent something.
- The body is the words to say to Coach, in the person's own voice. **It names the kind of
  app, never a brand** ("my accounting app", "my email", "my help desk"): an app sold in one
  country isn't in another, and the account may already have a different one. Coach finds the
  apps by those words and proposes the ones the account has first. The brands live only in
  `connections`, which filter the list to what the catalog can connect.

## Languages

Each recipe's words are in the eight languages the apps speak: English in `<id>.md`, and each
other language in `<lang>/<id>.md` (`de`, `fr`, `es`, `it`, `pt`, `nl`, `pl`). Arabic (`ar`), Hebrew (`he`) and Urdu (`ur`) are written too,
ahead of their other lines, right-to-left languages first. A translation has
`title`, `headline`, `today`, `line`, `card`, its own `sample` where English has one, and the words
to say to Coach, nothing else: `id`, `category`, `connections` and `proved` are English's alone. Its Card lists have as many lines as English's
and say the same limits; amounts are written as the language writes them (`2.000 EUR`, `2 000 EUR`).
The words to say to Coach use the person's own voice in that language, and the app's register
(formal in French and Portuguese, as the apps are). A recipe missing a language, or a translation
whose Card lists don't match, fails the script and the test.

## Serving

tafs cloud serves them at `GET /v1/recipes`, in the person's language (`Accept-Language`),
filtered to those whose every connection has at least one vendor the account's catalog lists, and served (not in `unserved`)
([docs/api.md](../docs/api.md#recipes), [docs/coach.md](../docs/coach.md#recipes)). The files are
read at build time into `runtime/src/recipes.ts`: after changing one, run

```sh
cd runtime && node scripts/recipes.mjs
```

and commit the generated module with it. A test fails when they differ.
