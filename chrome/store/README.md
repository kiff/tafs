# Chrome Web Store paperwork (draft, prep only)

What is ready for the day the owner registers the developer account. **Nothing here is submitted**, and nothing in it
runs: it is text.

| File | What it is |
|---|---|
| `listing/<code>.md` | The store listing in one language: name, short description (at most 132 characters, Chrome's limit) and the long description. English and the 39 other languages the apps ship (40 files, one per `shipped` language in `app/strings/languages.json`). |
| `privacy-practices.md` | The answers for the dashboard's Privacy practices tab: single purpose, each permission, remote code, data use, the three certifications, with the judgment calls for the reviewers. |
| `check.py` | `python3 chrome/store/check.py`: every shipped language has a listing, the short description is within 132 characters and is the manifest's own where the extension has the language, no placeholder is left, the privacy link is there. |
| `screenshots/*.png` | The listing's screenshots, 1280×800 (the store's size): pairing, a taf at work, and a step handed to you ("Your turn"). Each is the extension's own side panel, next to a made-up shop (`books.example`), with made-up tafs and messages: no real account, site or person. And the small promo tile, 440×280: the extension's icon and the listing's own words, on the dark ground with the one amber accent. |
| `screenshots.cjs` | `node chrome/store/screenshots.cjs` (with Playwright and its Chromium) draws them again: the side panel from `chrome/sidepanel`, in English from `_locales/en`, with a stand-in for Chrome's APIs that holds only the scenes' made-up state. Run it after the side panel changes. |

## Where the words come from

- **The short description** is the extension's own `description` message (`chrome/_locales/<lang>/messages.json`) for
  the ten languages the extension has (de, es, fr, it, ja, ko, nl, pl, pt-PT, pt-BR), so the store and the toolbar say
  the same thing. The other 29 are written here, in the app's terms, at most 132 characters.
- **The long description** is the same lines in every language, from `docs/chrome.md` and the tafs Privacy page's
  "Your browser (Chrome)" item: how it pairs, what it reads, what it never does, what is kept and for how long. The
  path to pairing is each language's own app words (`settings.title`, `chrome.title`, `chrome.pair`), and "Share this
  page" is the extension's own label where it has one.
- **First drafts:** no native speaker has read them, as with every language the apps ship (fixes go forward).

## One thing to decide: the store takes a listing only for a language the extension has

The Chrome Web Store dashboard lets a developer edit a listing in the languages whose `_locales/<code>/messages.json`
the extension holds (Chrome's i18n docs say each store language is one of the extension's `_locales` folders, and
developers report the dashboard offers only those; confirm it on the dashboard). The extension has ten today. The other 29 listings here can be pasted into the dashboard only
after the extension has those `_locales` folders, and the extension's own locale test wants every locale to have
English's keys (about 85 messages). That is one more translation job (the side panel's words, in the app's terms), and
this draft does not include it: say so and it is the next piece. Chrome falls back to English for a language the store
doesn't list, so nothing breaks without it.

The dashboard's own list of accepted languages is longer than the docs' list and is only shown once the developer
account exists, so it is checked then. Languages the Chrome Web Store may not offer as a listing language at all
(az, hy, ka, sq, mk, mn, ne, km, lo, among ours) keep their text here for the day it does, and read English in the
store until then.

## The package

`python3 chrome/store/package.py` writes `tafs-chrome-<version>.zip` from `chrome/` (the manifest at the zip's root, then
`_locales`, `icons`, `sidepanel` and `src`; never the tests, this folder or `package.json`). It is the same bytes every time
for the same files, and it prints the zip's size and SHA-256 and the SHA-256 of `manifest.json` (64 lower-case hex, the form
planque's allowlist keeps). `--check` only checks that every file the manifest names and every file a script imports is in the
package. `.github/workflows/chrome-package.yml` runs both, builds twice and compares, and keeps the zip as the run's artifact.
It holds no key and uploads nothing: **the upload and the submission are the owner's.**

**The build's name, for planque's allowlist.** The extension names its build by the SHA-256 of its manifest's canonical
JSON (RFC 8785), without `key` and `update_url` (`manifestHashOf` in `chrome/src/crypto.js`). The Chrome Web Store adds
`update_url` to the manifest it serves, and Chrome adds the listing's `key` at install and rewrites the file in its own
form. So the file's bytes differ between the zip and an install (0.2.24: `14aaac2d…` uploaded, `675bf200…` in the store's
package, `8f391012…` installed), but the name doesn't (`7115c37c…`, `chrome/test/fixtures`). From 0.2.25 on, a release's
line is known from the zip.

**At each release:**
1. Merge the version change. `.github/workflows/chrome-builds-line.yml` then packs the merged commit twice, checks the two
   zips are the same bytes, and opens planque's pull request adding the `builds line` the packing printed to
   `deploy/chrome-builds.txt` (`builds_pr.py`). That pull request keeps its Security read and two reviews, and planque's CI
   packs the same commit again before it can merge. A release never lists itself. Opening it takes a token that can write
   branches and pull requests in kiff/planque, kept as this repository's `PLANQUE_BUILDS_TOKEN` secret. Without it, the run
   prints the line and opens nothing, and the line is added by hand the same way. A run that stopped partway is re-run
   (Re-run jobs, which keeps its commit): it finishes on the same branch, and a branch that already has its pull request opens
   nothing. A branch with no pull request is finished only when it holds what a stopped run leaves, nothing or this one line
   added to the list; anything else fails the run, for a person to read the branch and delete it.
2. A version is listed for the commit that first set it. A change to the extension needs a new version to be listed: code
   that changes under the same version is never a build planque pairs.
3. Once the store's package is out, check that it names the same build. Download it from the store's update endpoint
   (`clients2.google.com/service/update2/crx`, the listing's id), take `manifest.json` from the CRX, and run `build_name` on
   it. A store change that alters the name is caught here, before an owner's pairing is refused for it.

Releases up to 0.2.24 sent the file's raw SHA-256, so their lines stay as they are: 0.2.24's zip and installed hashes are
both listed.
