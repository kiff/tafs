# The apps' words

Every line the apps write themselves is here once, by key, in each language: the iPhone and iPad, Android, the Apple
Watch and Wear OS, the Chrome extension, and the Mac, Windows and Linux apps. The phones', the watches' and the
extension's files are generated from these; the desktop apps read these files at their pin (`shared.pin`,
`shared-pin.json`). So a fix is made once and the apps can't drift. The servers' lines are not here: tafs cloud and KIFF
keep their own catalogs.
The terms, the voice and the rules are in [docs/languages.md](../../docs/languages.md).

## The files

- **One folder per language, one file per feature:** `en/drive.json`, `fr/drive.json`, and so
  on. A key's first part is its feature and names its file: `drive.paused` is in
  `<lang>/drive.json`. So two PRs on different features never touch the same file.
- **`en/`** is the source and the list of keys.
- **`de/`, `fr/`, `es/`, `it/`, `pt/`, `nl/`, `pl/`, `ko/`, `ja/`, `et/`, `lt/`, `lv/`, `cs/`, `sk/`, `sl/`, `hu/`,
  `ro/`, `bg/`, `hr/`, `tr/`, `id/`, `vi/`, `th/`, `zh-Hant/`** hold the same keys in each language (Korean shipped 20 Nov,
  tafs#1572; Japanese 21 Nov; Estonian, Lithuanian and Latvian with batch 1; Czech, Slovak, Slovenian, Hungarian, Romanian,
  Bulgarian and Croatian with batch 2; Turkish, Indonesian, Vietnamese, Thai and Traditional Chinese with batch 3).
- **`el/`** (batch 1, with et, lv and lt) is in `all`, not `shipped`, until its review. It ships by its own PR. It lacks
  the keys `waits.json` names, and only those: a test holds it to that list, so a new key is written in Greek or named there.
- **A new feature** is a new file in each language's folder, named as its keys begin.
- **A key in another feature's file, or in two files,** is refused: the generator and its
  checks fail.
- **`ages.json`** is the minimum age by country: `default` (16) and each
  country whose law asks for more. It generates `ios/Tafs/Design/MinimumAge.swift`, which the
  welcome's age line reads (`onboarding.age_n`), and a test keeps every row above the default.
- **`languages.json`** lists the languages (`all`) and the ones the apps ship (`shipped`). A
  shipped language must have every key. Only shipped languages are generated.
- **`generate.save(lang, lines)`** writes a language's lines back, one sorted file per feature,
  for a script that changes many lines at once.

## A line

```json
"needs_you.approve_once": "Approve once"
```

- **A key** is `area.meaning`, lower case with underscores, named by what the line says and
  never by the screen it's on. Both apps use the same key for the same line.
- **A value** inside a line is a named placeholder: `"{name} is waiting on you"`. A language
  may put its placeholders in any order.
- **A count** is an object with the plural forms the language has (CLDR: `zero`, `one`,
  `two`, `few`, `many`, `other`), on `{count}`:

```json
"work.requests_need_you": {
  "one": "{count} request needs you",
  "other": "{count} requests need you"
}
```

  Polish has `one`, `few`, `many` and `other`.

- **A possessive** is `{name|possessive}`: `"Also on {taf|possessive} Card"`. The app passes
  the name as it is, and the line gets its possessive by the rule of the language it's in
  (`POSSESSIVE` in `generate.py`: "Refunds'", "Rae's"; German "Klaus'", "Raes"). Only
  English and German have a rule. Any other language writes `{taf}` and words the line around
  it ("la Carte de {taf}"); a test fails if it writes `|possessive`. Both apps give a line its
  own values first, then each derived value (`derived(key)`: possessives and "this"), in the
  same order everywhere.
- **"This" before a name** is `{name|this}`, or `{name|This}` to open a sentence, where the
  word for "this" changes with the name: French "ce Mac", "ce PC", "cet appareil" (`THIS` in
  `generate.py`: "cet" before a vowel or a mute h). The app passes the name as it is, and
  `Words.demonstrative` gives "ce"/"cet" by the line's language. Only French has a rule; any
  other language writes its own word in the line ("this {device}", "dieses {device|possessive}"),
  and a test fails if it writes `|this`. The Mac, Windows and Linux apps read these files too, so
  each keeps the same rule beside its possessive one.

## The generated files

`python3 app/strings/generate.py` writes:

- **iPhone and iPad:** `ios/Tafs/Localizable.xcstrings`, and `ios/Tafs/Design/Words.swift`
  with a typed accessor for each key (`Words.NeedsYou.approveOnce`,
  `Words.Work.requestsNeedYou(count:)`). A key that isn't here doesn't compile.
  A count has one catalog entry per plural form (`work.requests_need_you|one`), and the
  catalog's own `_plural` entry says which form a number takes in the app's language.
- **Android:** its resources and typed accessors, written by `android.py` beside the
  generator. A key that isn't here doesn't compile there either.
- **The Wear OS watch:** `android.py` also writes the watch's own resources and accessors, for its
  `watch.*` lines and the phone's lines it shows (`WEAR_KEYS`, docs/watch-wear.md).
- **The Chrome extension:** `chrome.py` writes `chrome/_locales/<lang>/messages.json`, for its own
  `extension.*` lines, under their names there without the area (`extension.pair_title` is `pair_title`), and the
  phones' lines it shows, under its own name for each (`EXTENSION_KEYS`). A count is its six `_zero` … `_other` lines,
  and `{name}` is Chrome's `$NAME$`. English's notes for translators are in `extension_notes.json`. The `extension.*`
  lines are in no other app's files. It also writes `chrome/src/wordkeys.js`, the served words reader's map: each
  name's shared key, each count's forms in each language, and `held.json`'s rules.

**Nobody edits the generated files by hand.** `python3 app/strings/generate.py --check`
fails when one differs from what the generator writes, and CI runs it.

## The checks

`python3 -m unittest discover -s app/strings` checks, over these files:

- every key is well formed, and no two keys collide once written for an app;
- a shipped language has every key, and no language has a key English (`en/`) lacks;
- each feature's lines are in their own file, sorted by key, and no key is in two files;
- a line has the same placeholders in every language;
- a count has the plural forms its language needs, and `other`;
- a shipped language's line isn't left in English, unless `same_as_english.json` keeps it, on purpose (a name, a
  unit, a line that is only its values, a word the language shares), and a line kept there still is English;
- in a language not written in Latin letters (ar, he, ur, hi, ja, zh-Hant and the rest in `latin_words.json`), every
  Latin word in a line is a kept name or example (`all`) or a word that language keeps on purpose, so a single English
  word ("key", "card") left in a translated line fails; a kept word no line writes any more leaves the list;
- `common.didnt_go_through` and its `_unconfirmed` line quote `{what}` in the language's own marks (the prompt or title
  that didn't go through, whatever its grammar), isolated in ar, he and ur;
- in fr, the space before `:` is a no-break space (U+00A0), and the one before `;`, `?` and `!` and inside « » a narrow
  no-break space (U+202F), so a line never breaks before its mark or strands a «;
- in nl, a taf is neuter: "het taf", "elk taf", "dit taf", "dat taf", "welk taf" and "een ander taf", never "de taf";
- in ar, he and ur, a line writes "›" or "‹" only where English writes it: "›" and "‹" mirror with the text, so a
  path stays "Account › Devices" and a Back stays "‹ Back";
- a line that is exactly a glossary term is that term in every language
  (`docs/languages.md`, Terms), or its plural where the line names a group, as the Record's
  "Done" filter does beside "Held" and "Refused" (`TERM_AS_PLURAL` in the test).
- no English is left in the iPhone and iPad app's code (`ios_literals.py`), nor in the Android app's
  (`android_literals.py`, with `android_kept.json`).

## Served words

tafs cloud serves these lines too (`GET /v1/app/words?lang=`, docs/api.md), so a merged words fix reaches every app at the
next runtime deploy, with no build. The pack is built with the runtime from the tafs commit it runs, one per shipped
language (a regional variant over its base), and each app shows a served line only where its own build's line for the
same key allows it (`vectors/served-words.json`, with `served.py` as its reference): the key is in the build and not
held, with the build's placeholders token for token, its plural forms, and no new hidden character, markup, address or
phone number. A pack can fix a word or a translation; it can't add a line, so a new screen still needs a build.

- **A held line is never served** (`held.json`): a line a person acts on with a signature, a consent, money or their
  security, or that says what happens to their data at a consent or a deletion. Its record is the build the person ran,
  so it changes only with a build. `held.json` holds whole features (`files`), key prefixes (`prefixes`) and single keys
  (`keys`); the pack leaves them out, and each app's reader refuses them from any pack. Every line either app passes
  as the title of a fingerprint, Face ID or passcode prompt is held: `python3 app/strings/signed.py` reads both apps'
  signing calls and lists any reason that isn't, and the strings checks fail on one.
- **A key's meaning never changes.** Every older build shows a served line on its own old screen, so a sentence that
  says something new is a new key, and the old key is removed once no supported build reads it. An English line that
  changes under the same key needs a commit message in its pull request naming it: `same-meaning: <key>` on a line of
  its own (several keys may share the line, split by commas). The Words read checks it. A held key needs none. A
  translation's line can change its meaning too, with no English change to flag it: so the Words read reads every
  language's changed lines in a pull request that changes these files, and a sentence that says something new in any
  language is a new key.
- **Every new key is decided.** A key that isn't on main yet, outside a held file, is listed in `held.json` or in
  `served_ok.json`, as the Words read decides. No list of words decides it.

`python3 app/strings/served_check.py --base <the pull request's base>` refuses both, and CI runs it on every pull request
that changes these files.

## English left in code

`python3 app/strings/ios_literals.py` lists the string literals in `ios/Tafs` that read as
English and aren't data. Each literal is judged on its own: one that is compared
(`== "declined"`) is data, and the words beside it on the same line are not. Both sides of a
ternary, an array of words and a count made in code (`"\(n) thing\(n == 1 ? "" : "s")"`) are
all found. The test fails while it lists anything. A single lowercase word with no value beside it (`"installed"`)
can't be told from an id, so it isn't flagged: review those by eye.

What must stay in code is kept by a rule in `ios_literals.py` (a compared value, a key, a URL, a
header, a signed message) or by name in `ios_kept.json`, with the reason: the sample's names,
words for dictation, an answer sent to tafs cloud, a markdown link, a developer-only line. A
kept entry that is no longer in its file fails the test too.

## What a taf may do, and a step it can't take

`may_do.json` labels the approval card ("What this taf may do"), its categories, and the line under its one approval
(changing what a taf may do means telling Coach). `protect.json` holds the words for an uncertain step's question ("Just
this", "For this job", "Always"), a wall that stops a step, a run that stopped because it was stuck, the step before the
first run, and the end of a run.

- **Where each value comes from:** `{site}` is the act's host as the grant lists it; `{recipient}` the address or host the
  send goes to; `{app}` the connection's name as the person connected it; `{time}` the `Retry-After` header in the person's
  time zone. Never a page's title, a name a page shows, a time in a page's text, or the taf's own words.
- `{action}` is one of the `protect.action.*` words, picked by the act's category; `{fields}` each field the request
  sends with its value, from the request itself, secret fields as `••••`. A message too long for the line is behind
  `protect.ask.see_sent`, which opens the request as it would go: the host, the message, each field and its value.
- `{fields}` joins its items with the platform's own list formatter (Android and iOS `ListFormatter`, `Intl.ListFormat`
  on the web), and quotes each value with the language's own marks from the same locale data: never an English ", … and".
- No line carries a count, a cap of tries or a retry, in any language (`test_no_protect_line_carries_a_count_or_a_retry`).
