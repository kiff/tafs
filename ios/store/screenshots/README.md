# App Store screenshots

`<version>/<locale>/<device>/NN.png`: one folder per App Store version, locale and device, read in file order by the
store workflow's `screenshots` mode, which replaces that version's sets (docs/ios-app.md).

| Folder | Display type | Size |
|---|---|---|
| `iphone` | iPhone 6.9" (`APP_IPHONE_67`) | 1320 × 2868 |
| `ipad` | iPad 13" (`APP_IPAD_PRO_3GEN_129`) | 2064 × 2752 |
| `mac` | Mac (`APP_DESKTOP`) | 1440 × 900 |

**1.1** (en-US, fr-FR, de-DE): five frames, in this order.

| # | Line (en-US) | Screen under it |
|---|---|---|
| 01 | Go home on time. The agents stay late. | the tafs list (iPhone), the Overview (iPad, Mac) |
| 02 | Say the job. Coach builds the agent. | Coach's chat |
| 03 | Nothing big happens without your yes. | Needs you |
| 04 | Every move, on the record. | the Record |
| 05 | Works in the apps you already use. | Connect apps |

- **Every screen is the app itself,** in sample mode, from iOS CI's `screenshots: full` run and the Mac's screenshot
  run; nothing of the app is drawn. The frame around it (the colours, the typeface, the giant word and the stickers) is
  kiff.dev's own.
- **The Mac frames are 1440 × 900** because the Mac's captures are taken at 1×, so they draw at their own size.
- **The French and German frames show the English app.** The screenshot runs take English only.
- **The frames are made by `frames/make.py`,** from the two runs' artifacts, so the next version's set is made the same
  way. `--only iphone:2,5` renders just those frames; `--after-chrome` gives 05 its "it never sees your passwords"
  sticker, for once the Chrome fix is published. The typeface is vendored in `frames/fonts/` under the SIL Open Font
  License (`frames/fonts/OFL.txt`).

## Google Play

The same generator draws Play's images, from the Android app's own captures in `android/play/phone-screenshots/<locale>/`:

    python3 ios/store/screenshots/frames/make.py --play android/play/phone-screenshots --play-out android/play --after-chrome

| Written to | What | Size |
|---|---|---|
| `android/play/phone-frames/<locale>/0N.png` | phone frames 01 to 05 | 1080 × 1920 |
| `android/play/feature-graphic/<locale>.png` | the feature graphic, from shot 1 | 1024 × 500 |

- **Eight locales:** en-US, fr-FR, de-DE, es-ES, it-IT, nl-NL, pl-PL and pt-PT. Unlike the iOS runs, Android's captures are in
  each locale's own words.
- **Frames 01 to 05** are drawn over `2-tafs`, `4-coach`, `3-needs-you`, `7-record` and `8-connect-apps`.
- **05 carries the "it never sees your passwords" sticker** in every locale: Play's images are rendered with `--after-chrome`.
- **A giant word on two lines ends above the sticker** on Play (05's "your apps"), so the sticker and the phone don't hide its second line.

## Languages beyond Latin

- **Schibsted Grotesk draws Latin only.** For another script (Korean first), the frames use Noto Sans under the SIL Open
  Font License (`frames/fonts/OFL-Noto.txt`), cut down to the characters the frames' words use: `frames/fonts/<script>-<weight>.woff2`.
- **`frames/fonts/subset.py` writes them** from the pinned typeface (checked by its sha256). Run it again after the words
  of a language in `SCRIPT` change.
- **`make.py` refuses to draw a character no vendored typeface has,** so a store image never takes whatever typeface the
  computer happens to have. This check needs `pip install fonttools brotli`.
- **Korean wraps between words,** never inside one.
- **`--locales pt-BR ko-KR`** renders one batch's languages only. A language's key can be its own tag (`pt-BR` next to
  `pt`).
