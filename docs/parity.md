# Parity: every feature on every device

One row per feature, one column per device: **done**, **partial** (what's missing is named), **not started**, or **not for it** (and why); a watch row reads **built** while its code has merged but the owner hasn't seen it work ([Watches](#watches)). The iPad's view files are the feature list for the apps with screens; the phones, the watches and the Chrome extension have their own tables below. A PR that moves a row updates this page, and the desktop columns follow each repo's `docs/port-checklist.md`.

**Read from:** kiff/tafs main `ab36368` (iOS, Android, Wear OS, Apple Watch, the extension, docs); kiff/tafs-macos `56da6cf`, kiff/tafs-windows `e5441d8` and kiff/tafs-linux `2f80ca8` (tafs-linux#151, against the iPad at tafs `f72a945`), each `docs/port-checklist.md` (judged against the iPad at the pin `9843655`). The table's 12 newest rows (the iPad files it lacked) were read in each repository's code at kiff/tafs `dc082ec`, kiff/tafs-macos `260a9a8`, kiff/tafs-windows `2aad994` and kiff/tafs-linux `4e0c417`. Linux's lines for how a taf uses websites (tafs#2349) and for Plan were read again in its code at kiff/tafs-linux `8a6cc85`: the ways, the saved sign-ins and their health, and the sign-in needs are drawn (tafs-linux#154, tafs-linux#156), and Choose a plan buys on kiff.dev (tafs-linux#159). The HeldMailViews and PageLinks rows were read again at kiff/tafs-windows `4e40098` (tafs-windows#408, tafs-windows#409) and kiff/tafs-linux `125c05c` (tafs-linux#186). Linux's PageLinks and TafChatView rows were read again at kiff/tafs-linux `ef26f75` (tafs-linux#188). Whether a bare `https://…` address is made a link (tafs#2862) was read in each app's code: kiff/tafs-macos `260a9a8`, kiff/tafs-windows `4e40098`, kiff/tafs-linux `ef26f75`, and Android here. Windows' PageLinks row was read again at kiff/tafs-windows `09ddd3e` (tafs-windows#410: a bare address is a link). Linux's was read again at kiff/tafs-linux `d1b1b6e` (tafs-linux#190), and at kiff/tafs-linux `c4bfaa8` (tafs-linux#191: link words that name another site get the real one after them, as the iPad's `ChatLinks.linked` does). Windows' was read again at kiff/tafs-windows `d947c41` (tafs-windows#412: a link's note names the registrable site, written as the iPad's `ChatLinks.linked` writes it; Windows notes any words that aren't the host or the address, where the iPad notes only words that name another site), and Linux's at kiff/tafs-linux `f0ff3be` (tafs-linux#193: a bare address is cut to length as the iPad cuts it). Phone gaps were checked in the code, not only in the docs; a doc note that the code contradicts is listed under [Docs that say otherwise](#docs-that-say-otherwise).

- **Mac 13+** is the iPad app built with Mac Catalyst ([mac-app.md](mac-app.md)): it follows the iPad unless that page says it differs.
- **macOS 12, Windows, Linux** are native ports ([kiff/tafs-macos](https://github.com/kiff/tafs-macos), [kiff/tafs-windows](https://github.com/kiff/tafs-windows), [kiff/tafs-linux](https://github.com/kiff/tafs-linux)).
- **Wear OS and Apple Watch** are companions to the phone: a glance, Needs you, Refuse, Halt and asking by voice. They never approve and have no sign-in of their own ([watch-app.md](watch-app.md), [watch-wear.md](watch-wear.md)). The iPad's screens are **not for them**; their own table is [Watches](#watches).
- **The Chrome extension** is a view-only KIFF device and a second browser driver ([chrome.md](chrome.md)). It never approves, so the iPad's screens are **not for it**; its own table is [Chrome extension](#chrome-extension).
- **Shared vectors and contracts:** which client's tests run each file in `vectors/` and `contracts/` is [vector-coverage.md](vector-coverage.md), made by `scripts/vector_coverage.py` at each repository's commit and pin. A "—" there is a gap for that client's lane, unless the script names it **not for it**.

## Totals

| Device | Totals | Counted over |
| :- | :- | :- |
| iPhone/iPad | done 71 | the 71 iPad view files |
| Mac 13+ | done 69, partial 2 | the 71 iPad view files |
| macOS 12 | done 60, partial 1, not started 2, not for it 8 | the 71 iPad view files |
| Windows | done 55, partial 4, not started 4, not for it 8 | the 71 iPad view files |
| Linux | done 40, partial 22, not started 4, not for it 5 | the 71 iPad view files |
| Android | done 68, not for it 3 | the 71 iPad view files |
| Wear OS | built 20, partial 3, broken 7, not for it 4 | the [Watches](#watches) table |
| Apple Watch | built 25, partial 4, not started 1, not for it 4 | the [Watches](#watches) table |
| Chrome extension | done 11, partial 2, not for it 2 | the [Chrome extension](#chrome-extension) table |

**Linux, read again on 11 Dec:** its own checklist at tafs-linux `1a25fcd` reads done 37, partial 18, not started 5 and not for it 6, over the 66 iPad files it lists. The iPad has 76 view files now. Of the 10 that checklist doesn't list, 9 are drawn on Linux: VoiceViews (tafs-linux#219, tafs-linux#221), DownloadMyDataView (tafs-linux#224), ResultCardView (tafs-linux#214), TafItemViews (tafs-linux#213, tafs-linux#236), AppEventCard, CaseViews, HeldMailViews, ConnectScreen and PlanCards. RunWatchView is the tenth: Watch the run says this computer can't (tafs-linux#229). The Linux row above is from 9 Dec. What moved on 11 Dec is in [11 Dec, device by device](#11-dec-device-by-device).

**The three biggest gaps**
1. **The desktops are behind the iPad's newest screens.** The table had 59 of the iPad's 71 view files; the other 12 are in it now. **macOS 12** has 60 done and 8 not for it: the held mail card and RunWatchView aren't started, and the alerts prompt is partial. **Windows** has 55 done and 8 not for it: Account › Brand, its mail preview and RunWatchView aren't started, and four are partial (the alerts prompt, Connect's routes, the held mail card's Change, a held reply's unread reason). **Linux** has 40 done: 22 are partial, each naming what it lacks, and 4 aren't started (Account › Brand and its preview, and RunWatchView).
2. **Mac 13+ and the Chrome extension** are what's partial on a computer: Mac 13+'s 2 wait on the owner's check on a signed Mac ([mac-app.md](mac-app.md#the-owners-check-on-a-signed-mac)), and the extension's 2 are named in its [table](#chrome-extension).
3. **The watches wait on the owner's own checks**: every merged row reads built until the owner has seen it work, and Wear OS's 7 broken rows are the owner's findings on 0.4.9, each rebuilt in 0.4.10 and waiting on their check. **Apple Watch is behind Wear OS** ([Watches](#watches)): the complication's count, and two switches built but off until the owner's yes or the privacy page (the brief, and the phone making the text). (iPhone/iPad and Android are level: the loop card landed last, tafs#1861.)

## The iPad's screens

Each cell is the device's state; "Missing" lines below the table name what a partial lacks and why a device has no such screen.

| iPad view file | What | iPhone/iPad | Mac 13+ | macOS 12 | Windows | Linux | Android |
| :- | :- | :- | :- | :- | :- | :- | :- |
| AIConsentView | The AI-data consent screen, and Account's row for it | done | done | done | done | done | done |
| APIDoorViews | A door "From another application": its count and cap, last request, keys, New key, Revoke, the instructions | done | done | done | done | partial | done |
| AccountPreferencesView | Account's theme and time zone pickers | done | done | done | done | done | done |
| AlertsPrompts | Alerts blocked in the system's settings, said over any screen with the way to tafs's own switch and a check on return; once per phone, that its watch is using tafs | done | done | partial | partial | partial | done |
| AllowSheetView | "Allow this from now on" | done | done | done | done | done | done |
| AppEventApprovalSheet | An app event's filters before signing a subscription | done | done | done | done | done | done |
| AppEventCard | Coach's app event card: an app event a live version waits on, approved where the person is | done | done | done | done | done | done |
| ApprovalSetupView | This device's approval readiness, and the gate in place of an approval's button | done | partial | done | done | done | done |
| AttachViews | Attaching photos and files in a chat | done | done | done | done | done | done |
| BrandEditView | Account › Brand's editor: the kit's fields, tafs cloud's check, and the normalised form signed | done | done | done | not started | not started | done |
| BrandView | Account › Brand: the signed brand kit as tafs cloud reads it, in its words | done | done | done | not started | not started | done |
| BriefView | "Your brief": decisions first with Coach's recommendation, the next move, what got done | done | done | done | done | done | done |
| BrowserWaysViews | A saved sign-in that needs the owner (Sign in again, Later or Skip this run, Why?), and the two browser ways at the account level | done | done | done | done | done | done |
| CalendarView | Calendar: Day, Week, Month | done | done | done | done | done | done |
| ChromeShotView | Screenshots of a run's acts in the owner's Chrome | done | done | done | done | done | done |
| ChromeViews | Account › Chrome: paired Chromes, Pair a Chrome, Unpair, once planque offers it | done | done | done | done | partial | done |
| CoachMode | Coach mode over the app: the panel, its toolbar, the phone's sheet | done | done | done | done | done | done |
| CoachToolsStep | Coach's tools still to give, and what's given as Start's screen draws it | done | done | done | done | done | done |
| ConnectAppsView | Connect apps, a connected app's detail, connecting's approval | done | done | done | done | partial | done |
| ConnectScreen | Connect an app: tafs cloud's chosen route first (a sign-in before a key), then the other ways, in its order | done | done | done | partial | partial | done |
| CreditsViews | The credits the account's tafs used, and one taf's runs | done | done | done | done | done | done |
| DeleteAccountView | Deleting the account | done | done | not for it | done | done | done |
| DevicesView | Account › Devices | done | done | done | done | done | done |
| DiscardSettingUp | Discard a taf being set up | done | done | done | done | done | done |
| DoorsView | A taf's Doors tab | done | done | done | done | partial | done |
| DriveViews | The phone's: Coach drives the phone's own screen (docs/drive.md is the iOS and Android contract)… | done | done | not for it | not for it | done | done |
| ExportChatsView | Export my chats | done | done | done | done | done | done |
| FilesViews | Files: the account's or a taf's, newest first, the list beside the open file | done | done | done | done | done | done |
| HaltScreen | A halt of one taf or every taf | done | done | done | done | done | done |
| HeldMailViews | A held mail send as it will leave (To, Cc, Bcc, From, the subject, the body, each file), and Change in the person's own words | done | done | not started | partial | partial | done |
| HeldReplyViews | A reply to someone outside held for the owner (Send signed over tafs cloud's hash, Don't send), and a writer the taf couldn't help | done | done | done | partial | partial | done |
| HomeRecipes | Home with no taf: the recipes | done | done | done | done | done | done |
| HomeSplitView | The sidebar for the whole app and what it opens | done | done | done | done | partial | done |
| HomeView | The phone's Home. A wide window uses HomeSplitView. Its first Home (lines 137–152: Ask Coach and How tafs work… | done | done | not for it | not for it | not for it | done |
| MailPreviewView | A brand kit's draft drawn as the real mail, in a view that runs no script and loads nothing | done | done | done | not started | not started | done |
| MicButton | The iPad's promise is that recognition runs on the device only… | done | done | done | not for it | not for it | done |
| NeedsYouView | Needs you: held calls, "Did this happen?", steps, Coach's waits, knocks, alerts | done | done | done | done | partial | done |
| NotificationSettingsView | Account › Alerts | done | done | done | done | done | done |
| OnboardingCards | The three cards on how tafs works, after sign-in and from How tafs works | done | done | done | done | partial | done |
| OnboardingView | The welcome: what tafs is, the tick for both Terms with the privacy links and the age line… | done | done | done | done | done | done |
| PageLinks | Links in an answer: one that isn't a clean `https` address opens nothing ("This link won't open"), and a clean one asks first | done | done | done | done | done | done |
| PairComputerView | The phone's side of pairing: the camera reads a computer's code. | done | done | not for it | not for it | not for it | done |
| PairSignInView | Signing in from another phone | done | partial | done | done | done | done |
| PeopleViews | People & groups, naming a group, adding someone (adding someone or naming a manager is approved as sharing is) | done | done | done | done | done | done |
| PlanCards | The plans as one column of full-width cards: name, who it's for, price and period, one button, what it adds | done | done | done | done | done | done |
| PlanViews | Buying credits and Solo, asking an admin, declining a request | done | done | done | done | partial | done |
| PurchaseReceiptPanel | A purchase's receipt in its Record line, under this device's check of KIFF's signature | done | done | done | done | done | done |
| QuestionsCard | Several questions Coach asks at once: each question's choices, Something else…, Send answers… | done | done | done | done | done | done |
| RecipeGallery | The jobs' gallery | done | done | done | done | done | done |
| RecordSearchViews | The Record's search, its results and a case | done | done | done | done | done | done |
| RecordView | The Record, its rows, filters and receipts | done | done | done | done | partial | done |
| ReportAnswerSheet | Report an answer | done | done | done | done | done | done |
| ReportPaymentSheet | "Report this payment" from a receipt: KIFF marks it and the taf is halted | done | done | done | done | done | done |
| RunWatchView | Watching a cloud-browser run as it goes, from the taf's setup: the covered picture of the latest step, payment pages never shown, nothing kept, as planque's `PLANQUE_WATCH` | done | done | not started | not started | not started | done |
| SetupChatView | Coach's conversation | done | done | done | done | partial | done |
| SetupShapePanel | What Coach has made so far | done | done | done | done | done | done |
| ShareViews | Sharing a taf (`ShareLine`, `ShareTafSheet`), and the Overview (`OverviewView`) | done | done | done | done | partial | done |
| SignInView | `SignInView`: Sign in with KIFF. Also `SettingsView`, `PlanRow`, `AccountView`, `AccountLines` (Account) | done | done | done | done | partial | done |
| TafChatView | A taf's chat | done | done | done | done | done | done |
| TafDetailView | A taf's page: head, tabs, Card bar, Activity, Card, Setup, panels | done | done | done | done | partial | done |
| TafDialPanel | Not reachable at the pin: the iPad opens `DoorsView` only as `.only(door.id)` from Setup › Starts when… | done | done | not for it | not for it | done | not for it |
| TafKnobRemote | Not reachable at the pin, as `TafDialPanel`. Reopen it if the iPad turns it on. | done | done | not for it | not for it | not for it | not for it |
| TafKnobView | Not reachable at the pin, as `TafDialPanel` (only `TafKnobView.color` is reused, by Coach's chat)… | done | done | not for it | not for it | done | not for it |
| TafPresentationViews | A taf's Activity list and its rows, from tafs cloud; Setup's ring and memory | done | done | done | done | partial | done |
| TafSetupViews | A taf's Setup: Starts when, Results go to, the pending dial | done | done | done | done | done | done |
| TafsBar | The phone's bar along the foot. A wide window has the sidebar. | done | done | not for it | not for it | not for it | done |
| TrialViews | Trials of a new version | done | done | done | done | partial | done |
| UsageView | Plan & usage: the balance, buying, who bills, members' requests | done | done | done | done | partial | done |
| WatchDaysViews | "From your watch" in Coach's Previous conversations | done | done | done | done | done | done |
| WorkLog | What a taf or Coach does while it answers, and what it did | done | done | done | done | partial | done |
| YourStepCard | A step a taf hands the person | done | done | done | done | partial | done |

### Missing, and why not

Per file, each device that isn't done. The desktop lines are short forms of the checklist's own; the checklist has the whole line.

- **APIDoorViews**
  - **Linux** (partial): A drafted API door is signed only when every key of its body is drawn (tafs#2602).
- **AlertsPrompts**
  - **macOS 12** (partial): Account › Alerts says when macOS's setting for tafs is off; nothing says so over any screen, and nothing checks on return. The watch line is the phone's.
  - **Windows** (partial): Account › Alerts says when Windows' setting for tafs is off; nothing says so over any screen, and nothing checks on return. The watch line is the phone's.
  - **Linux** (partial): Account › Alerts, with no read of the desktop's own setting for tafs. The watch line is the phone's.
- **ApprovalSetupView**
  - **Mac 13+** (partial): Touch ID approval not yet checked on a real signed Mac (CI only); a Mac signed in through the browser is view-only. The owner's check, steps 2 to 4 ([mac-app.md](mac-app.md#the-owners-check-on-a-signed-mac))
- **BrandEditView**
  - **Windows** (not started): No Account › Brand.
  - **Linux** (not started): No Account › Brand.
- **BrandView**
  - **Windows** (not started): No Account › Brand.
  - **Linux** (not started): No Account › Brand.
- **ChromeViews**
  - **Linux** (partial): A paired Chrome's name drawn with no direction character (tafs#2526). Pairing from the code Chrome shows, with the match question first (tafs#2429), is the phone's side: not for Linux.
- **ConnectAppsView**
  - **Linux** (partial): Google Sheets reaching only the spreadsheets the owner picks (tafs#2529); a connection's words read with no direction character (tafs#2525); tafs cloud's line when removed tafs couldn't be read (tafs#2440).
- **ConnectScreen**
  - **Windows** (partial): One way per app: tafs cloud's routes (a sign-in or a key, its own app or a provider's, then the other ways) aren't read.
  - **Linux** (partial): One way per app: tafs cloud's routes (a sign-in or a key, its own app or a provider's, then the other ways) aren't read.
- **DeleteAccountView**
  - **macOS 12** (not for it): KIFF takes a deletion only when its intent (`tafs.delete-account.v2`) is signed by the session's approval key (`acceptDeletion`), with no security-key path…
- **DoorsView**
  - **Linux** (partial): Held replies and writers it couldn't help, on a door (tafs#2381).
- **DriveViews**
  - **macOS 12** (not for it): The phone's: Coach drives the phone's own screen (tafs docs/drive.md is the iOS and Android contract). As Windows (tafs-windows#242).
  - **Windows** (not for it): The phone's: Coach drives the phone's own screen (docs/drive.md is the iOS and Android contract), so there's nothing on Windows for it to drive.
- **HaltScreen**
  - **Mac 13+** (done): no Siri tip (`SiriTipView` isn't on Mac Catalyst)
- **HeldMailViews**
  - **macOS 12** (not started): No held mail card.
  - **Windows** (partial): The held mail card is drawn on Needs you (tafs-windows#408: To, Cc, Bcc, From, the subject, KIFF's flags, the body as plain text, and each file beside the file it sends). There's no Change: refusing a held send with the person's own words, so that the taf drafts again (`ChangeSheet`, `needs_you.change*`).
  - **Linux** (partial): The held mail card is drawn on Needs you (tafs-linux#186: To, Cc, Bcc, From, the subject, KIFF's flags, the body as plain text, and each file beside the file it sends), and a call read only in part is refused only. There's no Change (`ChangeSheet`, `needs_you.change*`).
- **HeldReplyViews**
  - **Windows** (partial): No line for a held reason tafs cloud couldn't read (`door.held_reason_unread`).
  - **Linux** (partial): No line for a held reason tafs cloud couldn't read (`door.held_reason_unread`).
- **HomeSplitView**
  - **Linux** (partial): The first-run v2 and the first taf from tafs cloud (tafs#2255); a sidebar item with no count carries no badge (tafs#2305); one click on Plan & usage opens it (tafs#2289).
- **HomeView**
  - **macOS 12** (not for it): The phone's compact home (`TafsTab` draws it only below regular width, HomeSplitView.swift:10-14). This Mac always has the sidebar: its Overview is `ShareViews`' `OverviewView`…
  - **Windows** (not for it): The phone's Home. A wide window uses HomeSplitView. Its first Home (lines 137–152: Ask Coach and How tafs works over an empty Home) is every desktop's, and is on Windows (`OverviewPage`…
  - **Linux** (not for it): The phone's Home. A wide screen uses HomeSplitView. Its first Home (Ask Coach and How tafs works with no taf, lines 137–152) is on Linux's Overview, as on every desktop: `overview.rs` › `first_home`.
- **MailPreviewView**
  - **Windows** (not started): No Account › Brand, so no preview.
  - **Linux** (not started): No Account › Brand, so no preview.
- **MicButton**
  - **Windows** (not for it): The iPad's promise is that recognition runs on the device only, so no audio leaves it (`Dictation.swift`: "no audio leaves the phone"; `voice.voice_becomes_text_device_not`)…
  - **Linux** (not for it): The iPad's dictation is on the device only (`requiresOnDeviceRecognition`), and a Linux desktop has no on-device speech recognition: no mic, as the iPad draws none where no on-device locale exists…
- **NeedsYouView**
  - **Linux** (partial): Held replies (tafs#2381); the held purchase's seller, Card and statement line (tafs#2484); sending invoices (tafs#2348); Card windows and tool names read right to left (tafs#2399).
- **OnboardingCards**
  - **Linux** (partial): The first-run v2 cards (tafs#2255).
- **PairComputerView**
  - **macOS 12** (not for it): The phone's side of pairing: its camera reads a computer's code. This Mac is the computer being added.
  - **Windows** (not for it): The phone's side of pairing: the camera reads a computer's code.
  - **Linux** (not for it): The phone's side of pairing: the camera reads a computer's code, and pairing grants approval authority, which KIFF takes only signed by a phone's approval key (`approval_key_required`)…
- **PairSignInView**
  - **Mac 13+** (partial): built (the iPad's "from another phone"); not yet tried on a real Mac. The owner's check, step 2 ([mac-app.md](mac-app.md#the-owners-check-on-a-signed-mac))
- **PlanViews**
  - **Linux** (partial): 12/24-hour times (tafs#2280): Linux writes every time as 24-hour (`account_time::short_time`). Solo, Solo Plus and Solo Max are on Linux's Choose a plan, from KIFF's offering and bought on kiff.dev (tafs-linux#159, tafs-linux#163). Confirming a store purchase (tafs#2280) and subscribing at the App Store's price (tafs#2578) are the App Store's: not for Linux.
- **RecordView**
  - **Linux** (partial): A purchase's receipt in its Record line, checked against KIFF's pinned key (tafs#2339; `PurchaseReceiptPanel`).
- **SetupChatView**
  - **Linux** (partial): A no-app card approved only under tafs cloud's checked words and KIFF's own draft (tafs#2539, tafs#2551); why Approve didn't go, above the button (tafs#2490); a confirm offering Agree only under the rules it shows, and saying so when they didn't come (tafs#2432, tafs#2442); right-to-left Card windows and tool names (tafs#2399).
- **ShareViews**
  - **Linux** (partial): The first-run v2's share line (tafs#2255).
- **SignInView**
  - **Linux** (partial): Account's Brand row (tafs#2542).
- **TafDetailView**
  - **Linux** (partial): A taf with no schedule reads tafs cloud's line (tafs#2521); the Card in force in KIFF's words (tafs#2473); why an install didn't finish, next to Finish (tafs#2379); where a version's check moves on Install (tafs#2375).
- **TafDialPanel**
  - **Android** (not for it): not reachable on the iPad at the pin (it opens `DoorsView` only as `.only(door.id)`)
  - **macOS 12** (not for it): Not reachable on the iPad at the pin: it opens `DoorsView` only as `.only(door.id)`, so the remote never shows. To reopen if the iPad turns it on. As Windows (tafs-windows#242).
  - **Windows** (not for it): Not reachable at the pin: the iPad opens `DoorsView` only as `.only(door.id)` from Setup › Starts when, so the remote's panel never shows. Reopen it if the iPad turns it on.
- **TafKnobRemote**
  - **Android** (not for it): not reachable on the iPad at the pin (it opens `DoorsView` only as `.only(door.id)`)
  - **macOS 12** (not for it): Keeps the remote above the phone's tab bar. The Mac has no tab bar.
  - **Windows** (not for it): Not reachable at the pin, as `TafDialPanel`. Reopen it if the iPad turns it on.
  - **Linux** (not for it): Keeps the remote above the phone's tab bar.
- **TafKnobView**
  - **Android** (not for it): not reachable on the iPad at the pin (it opens `DoorsView` only as `.only(door.id)`)
  - **macOS 12** (not for it): The same as `TafDialPanel` (only `TafKnobView.color` is reused, by Coach's chat). As Windows (tafs-windows#242).
  - **Windows** (not for it): Not reachable at the pin, as `TafDialPanel` (only `TafKnobView.color` is reused, by Coach's chat). Reopen it if the iPad turns it on.
- **TafPresentationViews**
  - **Linux** (partial): Held replies (tafs#2381); Remove access says what stops (tafs#2380); a removed connection no longer Connected (tafs#2371).
- **TafsBar**
  - **macOS 12** (not for it): The phone's bar along the foot. The Mac has the sidebar (`HomeSplitView`).
  - **Windows** (not for it): The phone's bar along the foot. A wide window has the sidebar.
  - **Linux** (not for it): The phone's bar along the foot. A wide screen has the sidebar.
- **TrialViews**
  - **Linux** (partial): Install shows where a version's check moves (tafs#2375).
- **UsageView**
  - **Linux** (partial): Plan & usage's tiers (tafs#2567); Manage on an App Store plan (tafs#2576) is the App Store's: not for Linux.
- **WorkLog**
  - **Linux** (partial): Each step in tafs cloud's words, never a tool's name (tafs#2337); links (tafs#2384); right to left (tafs#2399).
- **YourStepCard**
  - **Linux** (partial): Right to left (tafs#2399).

## Phones: iPhone and Android, feature by feature

What one phone has and the other doesn't, beyond the screens above. Each was checked in the code on main, not only in the docs.

| # | Feature | iPhone/iPad | Android | Where it's said |
| -: | :- | :- | :- | :- |
| 1 | KIFF's words for a connection, v2 (`POST /v1/profiles/words?v=2`) | done (tafs#1762) | done (1.27.7) | coach.md, "KIFF's words for a connection" |
| 2 | A failed run's refused line, with Retry; Try again under it only on tafs cloud's `failed.retry`, in its `retry_label` | done (a taf's chat: tafs#1766; Coach's: tafs#1867); Try again on `retry`: not yet | done (`chatFailed`, `ChatEnd.Failed`; Try again: `failedRetry`) | android-app.md:24-30, ios-app.md |
| 3 | An answered connect card: its Card line opens that Card as signed | done (tafs#1771) | done | coach.md:55-60 |
| 4 | View-only read from `approval_mode` in `GET /v1/me` | done (tafs#1772) | done | approvals.md:158-162 |
| 5 | A removed taf's connections ended by tafs cloud, not the phone | done (`AppModel.removeTaf`) | done (1.17.1) | connect-apps.md:128-133 |
| 6 | planque's `vendor_refused_client` in planque's own words | done (tafs#1765) | done (`ErrorWords.PLANQUE_WORDED`) | android-app.md:708, ios-app.md |
| 7 | The approval window (one Face ID or fingerprint, then taps) | done (`KIFFClient.window`) | done | approvals.md:182-190 |
| 8 | A taf's loop card ("Still reading": Read on, Stop here) | done (tafs#1861) | done | chat.md:587 |
| 9 | Following a run to its end (long follow, a stale stream dropped) | done (tafs#1860) | done (1.22) | chat.md:515-525 |
| 10 | Coach's answered card pinned | done | done (tafs#1832) | chat.md:254 |
| 11 | How tafs works: Chrome and the emailed code | done (tafs#1758) | done (tafs#1759, with #1758) | onboarding.md |
| 12 | Coach's Start screen: its tools and Cards signed in one go | done (`start.words`, `/v1/connections/batch`) | done (1.20) | coach.md:140-159 |
| 13 | An API door's address only ever on tafs cloud's own host, with only a plain path, and its example quoted for a shell | done (host: tafs#1768; the plain path and quotes: tafs#1875) | done (host: tafs#1770; the plain path and quotes: tafs#1874) | doors.md, `vectors/api-door-endpoint.json` |
| 14 | A re-pairing reads the Chromes and connections again, and signs only what it showed | done (tafs#1859) | done (tafs#1761) | android-app.md, ios-app.md, "Pairing a Chrome" |
| 15 | A re-pairing after a reinstall starts on the one Chrome alike | done (tafs#1780) | done (tafs#1781) | chrome.md, "Your Chrome" 1 |
| 16 | The release card: Allow a saved sign-in into the owner's Chrome (`tafs-chrome/release/v1`) | held by the owner's decision: no passwords go through the extension (built on a branch, not opened) | built and off, and stays off by the same decision (tafs#1830, #1837, tafs#1882) | chrome.md, "The phone's release card" |
| 17 | Delete a Coach conversation for good (`DELETE /v1/tafs/{id}/chats/{session}`, tafs cloud's words in each chats-list read's `delete`; the 409's `error`) | done for iOS 1.0 (4247 on) (tafs#2107: `AppModel.deleteSetupChat`; only in tafs cloud's words, no stand-ins; the watch drops its kept Coach thread) | done (`AppModel.deleteCoachChat`; the watch's copy put empty) | android-app.md, "Deleting a conversation" |
| 18 | A phone that serves a watch registers for background pushes only while alerts are off (`alerts: false`, tafs#2100), so the watch stays in step; the blocked-alerts prompt with a settings link and a re-check; the one-time "Your watch is using tafs" prompt | done for iOS 1.0 (4247 on) (tafs#2101) | done (146, tafs#2115) | ios-app.md, android-app.md; privacy line: kiff/cloud#165, merged with the first of the two builds |
| 19 | The Card step before Coach's first approval (tafs#2091's words; what's shown equals what's signed, compared on structured fields, failing closed), and Coach takes no typing until its tools are approved | done for iOS 1.0 (4247 on) (tafs#2112: `CardStepCheck`, failing closed; a phone that can't approve with Face ID or Touch ID gets no button and signs nothing). The box stays locked, under tafs cloud's `locked`, or the app's own line when none came (tafs#2123) | done (146, tafs#2115): `CardStepScreen`, `CardStepCheck` on the iPhone's allowlist, failing closed; no strong biometric, no step (Open Settings); the box stays locked, under `locked` or the app's `coach.tools.write_after` | coach.md, "Coach's tools step"; ios-app.md, "The Card step" |
| 20 | The first approval's tools batch (`POST /v1/connections/batch`) held to the Card step: each connection one of its tools, Coach's own control server at this app's tafs cloud, only the keys tafs cloud writes | done for iOS 1.0 (4247 on) (tafs#2116: `CardStepCheck.batchMatches`) | done on main for the next build (`CardStepCheck.batchMatches`, at Start and a later Give) | ios-app.md, "The Card step"; coach.md, "On Android" |
| 21 | The First month pack (`bot.tafs.credits.firstmonth`, bought once per account, offered first while Solo runs) | not yet: KIFF's catalog lists it with no App Store product, so iPhone and iPad never show it (a pack with no `apple_product` isn't decoded); Solo and the 500, 1,500 and 5,000 credit packs are sold on both | done (Google Play, `PlayBillingStore`) | accounts.md, "The First month pack"; ios-app.md, "The packs" |
| 22 | KIFF's alert target kept after each signed step when tafs cloud keeps none (`GET /v1/alerts` false: register and hand it over), so a paused run hears the owner's answer even if no phone turned alerts on. Turn on alerts registers on both phones without asking first | done (`AppModel.keepKIFFAlerts`, after six signed steps: a version installed, a connection confirmed, and four more) | not yet: only Turn on alerts registers one (`TafsCloud.alertsKept` is never called) | approvals.md, "Alerts while tafs is closed" |
| 23 | A run that failed part-way: each call that went through before it, **with the amount KIFF recorded for it** (its Record line, read by the call's key) | done (`AppModel.failedWords`, `recordEntry(forCall:)`) | partial: the calls that went through are listed (`failedWords`), without KIFF's amount; `recordEntry` is there and unused | chat.md, a failed run's `done` |
| 24 | The sample's taf page: its connected apps (`ConnectionsPanel`). Signed in, both phones draw tafs cloud's `ConnectedToolsRing` instead | done (`TafDetailView`, sample only) | not on Android: the sample's page only. Signed in, Android draws tafs cloud's `ConnectedToolsRing`, as the iPhone does; the unused `ConnectionsPanel` is deleted | ios-app.md, "Connected apps (`ConnectionsPanel`" |
| 25 | A sign-in card or Connect apps on a connection already connected with no Card left to sign: nothing is approved, and it's said (`coach.nothing_to_approve`), never "signed in" | tafs#2608 (open) | done (`Connected.Failed(nothingToApprove)`) | coach.md, "answered" |
| 26 | A chat's round arrow back to the newest never covers a card that waits for an answer (a held call, or a card with its buttons): it waits while such a card reaches into its place, and comes back once the card has scrolled out from under it | not yet: `SetupChatView` and `TafChatView` draw the same arrow at the bottom, over any card; the iPhone follows | done (tafs#2737: `Chat.overCard`, `ArrowOverCardTest` at 360 × 800 dp) | android-app.md, "The way back to the newest" |

## Your Chrome

The design's six items (chrome.md, "Your Chrome"). The desktops' Account › Chrome is the ChromeViews row above.

| # | Item | iPhone/iPad | Android | Chrome extension |
| -: | :- | :- | :- | :- |
| 1 | Re-pairing replaces, never adds; only what this phone signed moves | done (tafs#1755) | done (tafs#1756) | done |
| 2 | Use another Chrome for a connection (planque's `use_another_chrome`, signed for the new Chrome) | done (tafs#1776) | done (tafs#1783) | not for it: planque tells it |
| 3 | Unpairing ends its connections, and says which | done (tafs#1751) | done (tafs#1756) | not for it |
| 4 | Each Chrome says what it's used for; a connection names its Chrome | done (tafs#1751, #1776) | done (tafs#1756, #1777) | not for it |
| 5 | One fingerprint for pairing and the extension's KIFF device | done (tafs#1865, `pairChromeOneTouch`) | done (`confirmChromeOneTouch`) | done |
| 6 | Isolation: each connection's sites signed per Chrome | done | done | done (`checkSites`, `checkAllowances`) |

## Chrome extension

| Feature | State | Why, or what's missing |
| :- | :- | :- |
| Pairing: the code typed in the side panel, confirmed on the phone | done | |
| Its own view-only KIFF device | done | KIFF refuses it every approval route |
| Connecting to planque (hello, welcome, keepalive) | done | |
| Steps and runs in the owner's Chrome (its own tabs, the guard, signed sites) | done | |
| Masking what a page read shows | done | |
| Coach in the side panel | done | reading and chatting; a card that needs approving sends the owner to the phone |
| A step handed to the person ("Your turn": the taf asks, the person does it) | done (tafs#1806) | the extension types, clicks and fills nothing; planque's `browse_hand` tools are still to land |
| A run in the owner's window, its tabs kept as "· done" until that taf's next run | done (tafs#1782, #1813, #1815) | a tab the person moved or is using is never closed |
| Re-pairing replaces (Your Chrome 1), one fingerprint (5), isolation (6) | done | |
| A taf on the tab you're on: a message from the side panel joins that tab, and carries the page only on the taf's own signed sites | done (tafs#2024, #2025, #2030, #2040, #2048, #2051) | Chrome 0.2.12–0.2.22, with page consent "2"; the taf reads a joined tab only at its exact address and opens anything else in a tab of its own; tafs cloud checks the sites again and gives a page turn only `browse_open` and `browse_read`. Since 0.2.17, in any tab of a run: only the run's own step moves it, and the person's own move hands the tab back to them as it is (`given_back`); the extension never asks for a blocked address again; the fence covers navigations only, and what an allowed site's page sends by itself is that site's own (`requests.e2e.test.js`). Since 0.2.18, a step the taf couldn't do says why in plain words in the side panel, in the person's language (`step_refused_<code>`, tafs#2049, #2054, #2055). Since 0.2.19, Chrome's own fence blocks a sensitive site under a taf's site (a bank label, Chrome's own pages, a site under a listed public suffix, an address with user info) before any request, with the code the extension's own check gives (tafs#2059). Since 0.2.20, a taf never acts on a control the page made unusable (disabled, in a disabled fieldset, inert, `aria-disabled`, a read-only text field, a disabled option), and can't "uncheck" a radio (tafs#2061). Since 0.2.21, a step that ran (a click, Back or a hand-over) whose page is then too large to send is answered done with no page (`page_dropped`), never as a failure, so the taf reads again and never repeats it; planque tells the taf it ran (tafs#2068, planque#431). Since 25 Nov, planque's list of a Chrome's connections carries each one's phone-signed sites (planque#433); before it, the extension never had them, so no taf message ever carried the page in production. Since 0.2.22, the side panel says why a message went without the page (no page consent, with a banner above the message box; a sensitive site; a site switched off; not the taf's site), and a turn that failed says so under the message in tafs cloud's words, with Try again only where nothing was done (tafs#2077, #2075). planque allows no build from 0.2.12 to 0.2.18 (planque#424, #425, #429), and allows 0.2.19 to 0.2.22 (planque#428, #430, #432, #434). Open: a dialog a page raises as it loads reaches Chrome as a real dialog, and the run waits; the guard goes in once the page has committed (`docs/chrome.md`). It reaches the Web Store with the current build's package (the store row below) |
| Sealed values (Saved sign-ins) | partial | the extension checks the release; the phone's card that signs `tafs-chrome/release/v1` is designed ([chrome.md](chrome.md), "The phone's release card") and isn't built |
| Screenshots of a run's acts | partial | built; off (`config.js`) until planque keeps them and the privacy words are live |
| In the Chrome Web Store | done | 0.2.24 is public on the Chrome Web Store, first seen public on 27 Nov (listing `lgdfeikagklmfjobgednngcjjhgknfdl`, "Updated November 26, 2026"); CI builds each package (`chrome-package.yml`), and each new version is uploaded by hand. kiff.dev/tafs/download links the listing with Google's badge and the listing's own line, in every language of the page, since 27 Nov (kiff/cloud#195) |
| Approving a held step in Chrome | not for it | the extension is view-only; the card is the phone's (iOS `BrowserStepBlock`, Android `NeedsYouView`) |
| Everything else the phone has (Card, alerts, devices, money) | not for it | a second browser driver and a view-only Coach device, never an approval device |

## Watches

A watch row is **done** only once the owner has seen it work: on their Galaxy Watch 5 for Wear OS, and for the Apple Watch, which they don't own, in Xcode's simulator. Merged code isn't enough. Until the owner's checks of the current builds come back (the Apple Watch app in the iPhone's TestFlight build 1.0 (4280) (26 Nov, which carries everything 4247 had, plus the purchase flow's fixes and the approval prompt's reason); Wear 0.4.11 with Android 148, on Play's internal tracks since 26 Nov, which carry everything 0.4.10 and 147 had, plus row 34's fixes and the held-call log), a row whose code has merged reads **built**. Each row then moves to done, or to "broken on the owner's check" with the build and the fix, from the owner's result; a row whose code isn't in the build they checked stays built.

| # | Feature | Apple Watch | Wear OS | Why, or what's missing |
| -: | :- | :- | :- | :- |
| 1 | Needs you on the wrist: the count and each held call | built (26 Nov, tafs#2129: the phone pushes its held calls, `needs_you`, with no amount; held calls sit on top of the Inbox, leave when answered or past their time on the watch's clock, and the count shows on the Inbox page); with tafs closed on the iPhone, a new held call reached the watch only once the iPhone app was opened, since the hold's alert didn't wake it (found 26 Nov, as on Wear): it does now, with `content-available` on tafs cloud's held alert, so the iPhone hands it on in the background; the count on the watch face waits on an App Group (row 24) | broken on the owner's check of Wear 0.4.9 (26 Nov: a held call reached the Inbox only on a read, with no alert or tile count); rebuilt in 0.4.10, on the internal track since 26 Nov (tafs#2131: `kept/needs-you` pushed by the phone, the watch's own alert, the tile); on the owner's pair with 148 / 0.4.11 (26 Nov, `tafs.held`), a new held call reached the watch only once the phone's app was opened, since its alert read nothing again: a held call's alert or answer now reads Needs you again for the watch with the app in the background (tafs#2182, in 149, in production on Google Play since 27 Nov) | |
| 2 | Refuse a held call | built | broken on the owner's check of Wear 0.4.9 (26 Nov: a Refuse the phone couldn't make said only "Open on phone"); rebuilt in 0.4.10, on the internal track since 26 Nov (tafs#2131: "Not refused. Refuse it on your phone.") | takes power away, so the watch may; needs the watch's lock |
| 3 | Halt a taf, or every taf | built | built | |
| 4 | Approve anything | not for it | not for it | the approval key lives on the phone, behind Face ID or the fingerprint |
| 5 | Resume a halted taf | not for it | not for it | it gives power back: phone only |
| 6 | Ask by voice or text | built | built | |
| 7 | Check before sending (Re-record, Delete, Type, Quick reply) | built | built | Edit before sending (the owner's ask, 26 Nov): on Wear 0.4.10 tapping the words opens them to change, and the recording goes once they change (tafs#2131); the Apple Watch next, after the iPhone build in App Review (1.0), with the same `watch.edit_words` |
| 8 | Keep for later | built | built | Apple Watch: on, with the privacy page's line and the owner's yes |
| 9 | Send, then "Coach is answering" | built | built | |
| 10 | The answer: Hear it, Reply, and Read more for the whole answer | built (Hear: tafs#1868, `WatchHear`, a voice of the app's own language only); Read more on a taf's cut line from before the visit, missing until 26 Nov (as on Wear 0.4.9), built since tafs#2133 (Wear's `line-full` shape: the taf's own message, whole, held for the visit only) | broken on the owner's check of Wear 0.4.9 (26 Nov: no Read more on a taf's cut answer from the phone's thread; Coach's took two taps); rebuilt in 0.4.10, on the internal track since 26 Nov (tafs#2131: `line-full`, one tap) | Read more reads the whole answer, Coach's too (`?full=1`, tafs#2020), on both watches and the phones' From your watch days (tafs#2021, tafs#2018). Wear 0.4.9: answers drawn and spoken as plain text (no raw markdown); the Apple Watch follows. |
| 11 | An answer you can't miss, with the app put away | built | built | failed on the owner's Galaxy Watch 5 check of Wear 0.4.7 (25 Nov); both rebuilt to the owner's 8 calls. Apple Watch: the iPhone posts the answer, a taf chat's under the taf's name, and the watch shows the iPhone's notification (`CoachFollow`, tafs#2018). Wear OS: the push starts a job on the phone that hands the answer to the watch as a Data Layer item, delivered and notified with the watch's app closed (tafs#2021). Android 146: a phone that serves the watch registers for its background pushes with alerts off (`alerts: false`), so the answer reaches a watch whose phone never turned alerts on (the owner's S23, 25 Nov); the iPhone follows with the same rule (tafs#2101). Android 146 also keeps the taf list for the watch as it changes (`kept/tafs`) and answers the watch's reads within its 10 s; the phone's blocked-alerts dialog has Open notification settings and a re-check, and "Your watch is using tafs" shows once (the iPhone in tafs#2101) |
| 12 | Coach as one conversation, opening on the newest, in step with the phone | built | built | failed on the owner's Galaxy Watch 5 check of Wear 0.4.7 (25 Nov); rebuilt in tafs#2021 and tafs#2018: one thread with the phone's, pushed live, opening at the bottom |
| 13 | Chat with one taf: send in the thread with your time and ✓, the answer under it | built | built | failed on the owner's Galaxy Watch 5 check of Wear 0.4.7 (25 Nov) (Send gave "Open on phone"); rebuilt in tafs#2021 and tafs#2018. A message from another device reaches the watch by tafs cloud's `taf_chat` push (tafs#2022). tafs cloud's switch still decides per account, and the watch says it's off before recording Wear 0.4.9: while the chat shows "answering", the watch follows the answer itself (every 5 s, 2 minutes at most), and the words just sent show whole; the Apple Watch follows. |
| 14 | A taf's page and its settings | built | built | |
| 15 | Your tafs, with their state | built | built | |
| 16 | Today's calendar | built | built | |
| 17 | The Account page | built | built | |
| 18 | Sign out on this watch alone | built; one tap on the watch alone signed it back in (found 26 Nov, the same gap as Wear's); the phone's Allow before it signs in again, built since tafs#2132 (a one-time ask, Allow behind the phone's lock, a swipe is Deny, unanswered after ten minutes it lapses). A signed-out watch takes none of the phone's pushes (tafs#2129). The phone's Allow is no longer lost when it starts the iPhone app from cold: it waits until the watch link is active, and goes out only under the same account (tafs#2149) | broken on the owner's check of Wear 0.4.9 (26 Nov: one tap on the watch alone signed it back in); rebuilt in 0.4.10, on the internal track since 26 Nov (tafs#2131: the phone's Allow before it signs in again); the Allow counts only with the phone's account mark, heard as an account change, as on the Apple Watch (built after 0.4.10). An older phone's line ("Update tafs on your phone") and the phone keeping the ask across a restart, built after 0.4.10 (found on a real Galaxy Watch 5, 26 Nov) | |
| 19 | Sign in, pair a device, add a passkey, change a Card | not for it | not for it | no sign-in of its own; the keys stay on the phone |
| 20 | The inbox kept on the watch | built | built | Wear OS: failed on the owner's Galaxy Watch 5 check of Wear 0.4.7 (25 Nov); rebuilt in tafs#2021, kept encrypted (AES-GCM under the watch's Keystore key), only on a watch with a screen lock Wear 0.4.9: a reopen no longer drops lines the encrypted store missed, and a taf's answer is never filed here; the Apple Watch follows if its store can fail the same way. |
| 21 | The inbox's read and dismissed, in step with the phone | built (`InboxModel.sync`, `inbox_marks` / `inbox_mark`) | built (`WatchModel.syncInbox`, `inbox-marks` / `inbox-mark`) | tafs cloud keeps them (`/v1/watch/inbox`), by id alone |
| 22 | Your brief | partial | partial | not on the watches: deleted on the owner's word (17 Dec; Wear OS's `BRIEF_ON_WATCH` goes in Android's batch) |
| 23 | "From your watch" on the phone | built | built | |
| 24 | A complication or tile (count, Ask tafs) | partial | broken on the owner's check of Wear 0.4.9 (26 Nov: the count stayed 0 with a call held); rebuilt in 0.4.10, on the internal track since 26 Nov (tafs#2131: the count follows `kept/needs-you`, the tile redrawn) | Apple Watch: Ask tafs on the face and in the Smart Stack (`TafsWatchWidgets`), opening Coach's home listening; the count of what waits comes with an App Group |
| 25 | The phone makes the text when the watch's recognizer gives up | built | built | Apple Watch: built and in every build, since the privacy page's line and the owner's yes (`WatchVoice`, `WatchVoiceInbox`); the system's dictation stays for a chat that doesn't listen first. Wear 0.4.10: the seconds left show while recording, and a stop at the 30 s limit says so and keeps what was heard (tafs#2131). |
| 26 | Play and Pause the recording before sending | not started | partial | Apple Watch: W12 held for the owner's yes. Wear: test builds only (`KEEP_AUDIO`) |
| 27 | Opening at once from what the watch kept, with no "Asking your phone…" | built | built | Wear OS: failed on the owner's Galaxy Watch 5 check of Wear 0.4.7 (25 Nov). Both rebuilt to keep Coach's and each taf's thread (30 messages, 20 threads, 30 days unopened, no amounts), at rest encrypted on Wear and protected on the Apple Watch (tafs#2021, tafs#2018), and on with the Privacy line (kiff/cloud#151): Wear 0.4.8 (`KEEP_THREADS`, tafs#2027) and the Apple Watch (`WatchThreads`, tafs#2028; in every build) Wear 0.4.9: a slow list read keeps the last taf list (never empties) and is read again; the phone pushes the list as `kept/tafs` on change (Android 146); the Apple Watch follows. |
| 28 | Open on phone, and "The rest is on your phone" in the thread | built; nothing showed after View on phone or Approve on your phone (found 26 Nov); "Opened on your phone" for a moment once the phone says it opened, built since tafs#2134. Approve on your phone opens the held call on the phone (tafs#2129) | broken on the owner's check of Wear 0.4.9 (26 Nov: nothing showed on the watch after Open on phone); rebuilt in 0.4.10, on the internal track since 26 Nov (tafs#2131: Wear's Open on phone confirmation) | Wear OS: failed on the owner's Galaxy Watch 5 check of Wear 0.4.7 (25 Nov); rebuilt in tafs#2021. Apple Watch: the iPhone opens the chat when tafs is in front, else posts a notification whose tap opens it (`WatchOpen`, tafs#2018) Wear 0.4.9: a message sent from the watch keeps its turn, so a cut answer has Read more; a cut line from the phone has Open on phone; the Apple Watch follows. |
| 29 | The all-clear picture | built; an ended hold stayed in the Inbox (found 26 Nov, as on Wear 0.4.9); it leaves since tafs#2129, and Needs you's list, brief and counts drop it at its end on the watch's clock since tafs#2133 | broken on the owner's check of Wear 0.4.9 (26 Nov: an ended hold stayed in the Inbox with Refuse); rebuilt in 0.4.10, on the internal track since 26 Nov (tafs#2131: a call the phone no longer lists leaves); **the picture itself is gone on Wear**: only v1's screen drew it, and v2's Inbox never has, so it went with v1 (tafs#3798). A gap to the Apple Watch's `AllClearArt`, to draw on v2's Inbox when it's next worked on | |
| 30 | Saying the phone can't be reached, with retries on their own | built | built | the owner's call: no Try again. One calm "Linking tafs. Keep your phone nearby and connected." (`watch.linking`) on the first link, retries with backoff (tafs#2021, tafs#2018) Wear 0.4.9: a send with no receipt shows the calm linking screen and sends again by itself under the same id (no Retry until 10 minutes pass); the pages' and a taf page's small line is the calm one, retrying by itself; the Apple Watch follows. |
| 31 | Working without the phone | not for it | not for it | the phone holds the session and the keys |
| 32 | In the store | partial | partial | Apple Watch: only the TestFlight build carries it. Wear: the internal track (0.4.11 since 26 Nov); production has no Wear release: 0.4.0, rejected on 26 Nov (row 34), was discarded, and 0.4.11 goes to production review on the owner's yes |
| 33 | One account's data never shows under another's: a change of the phone's sign-in, or a sign-out the watch didn't hear, wipes what it kept | built (tafs#2092: the mark checked before anything is drawn, Retry only where safe; tafs#2097: the person's acts go only to the sign-in they were made under) | built (tafs#2093) | Wear OS: the phone's random account mark on every reply and kept item, checked before anything is drawn and failing closed, and `kept/signed-out` at sign-out (docs/watch-wear.md). Apple Watch: the same rule (docs/watch-app.md), in iOS 1.0 (4247 on). Both read built until the owner's check |
| 34 | Shows where you are in a scrolling screen, and fits a round or small screen at the default and largest text size | built (read in the code, 26 Nov: every scrolling screen is a SwiftUI `List` or `ScrollView`, which draw watchOS's own scroll indicator by the Digital Crown, and none hides it; the paged screens are vertical `TabView`s with their page dots; text uses the system's text styles, which follow the watch's text size, and nothing is drawn outside the safe area) | built (tafs#2161, 26 Nov: every scrolling screen in Wear's `ScreenScaffold`, with its scroll indicator; lists held in from the round edge and stopped above the page dots, a taf's pages given their own dots; the one-piece screens open at their top and scroll at the largest font; the recording screen's heard words never meet Cancel; checked at 192, 198 and 225 dp, default and largest font). Google Play's Wear quality review had rejected Wear 0.4.0 (version code 400000005) for the missing indicator and a cut at a round screen's edge; the fix is in Wear 0.4.11, on the internal track since 26 Nov, and goes to production review on the owner's yes | Google Play's Wear app quality rules, which also ask the listing to name the tile (row 24). Apple Watch: the largest text size is still to be seen in the simulator |

## One layout on every app

The rule: on a wide window, every app draws a page the same way: the iPad, the Mac, Windows, Linux and an Android tablet. The widths are the iPad's and the Mac's caps as they stood, now centred.

Where each app stands: done on the iPhone, iPad and Mac 13+ (tafs#2009), Android (tafs#2011, and the brief's own cap, 1100, in tafs#2013), macOS 12 (tafs-macos#264), Linux (tafs-linux#136) and Windows (tafs-windows#342).

- **A centred column, capped.** Each page is one column, centred in the window, at most:
  - 720 points for reading pages: Account, Devices, People, Alerts, Chrome, Needs you, Connect apps, Plan & usage;
  - 980 for list pages: Overview, sharing, an app's connections;
  - 640 for the recipe gallery;
  - 1100 for the Brief and 1180 for Calendar.

  Text and rows inside the column stay aligned left, and a window narrower than the cap is unchanged. Each app keeps these caps as named constants, in one place, so no page sets its own number.
- **An explanation sits beside its action.** On Account, Chrome's text goes under the Chrome row, with its button. How sign-in works goes into the sign-in section, said once. How it works is one entry. No section is only an explanation.

## The owner's findings of 24–25 Nov, device by device

Every finding from the owner's walk-throughs of the Chrome extension, the Galaxy Watch 5 and Windows, read again on each repo's main. Each cell is **fixed** (with the change), **n/a** (and why), **built** (a watch's code merged, before the owner's check) or **open** (what's left). "—" means the device has nothing that finding is about.

**Chrome extension (A–F)**

| Finding | iPhone/iPad, Mac 13+ | Android | macOS 12, Windows, Linux | Chrome extension |
| :- | :- | :- | :- | :- |
| A. Coach said it never read a page it had read | — | — | — | fixed in tafs cloud: Coach's history says which of its turns read a page, and the host (tafs#2000) |
| B. A Wikipedia taf refused an article's address | — | — | — | fixed for new tafs: planque opens `https://<language>.wikipedia.org/wiki/<Title>` for a grant on wikipedia.org (planque#411), and `a-browser-taf@5`, `@6` say so (tafs#2002, tafs#2019). **Open** for tafs already set up: they keep their old instructions until the tafs upgrade runs, which waits on the owner |
| C. The box still said "working" after the taf's last answer | n/a: the panel's own state (the fix is in the extension only) | n/a, same | n/a, same | fixed (tafs#2001, 0.2.9) |
| D. The tab group kept "· working" after Stop | — | — | — | fixed: "is done" on Stop (tafs#2001) |
| E. Chat as the apps do it: the composer pinned, your message at once with a working line, attachments, microphone | the reference | the reference | the reference; no microphone on Windows or Linux (speech would leave the device) | fixed: pinned composer and your message at once (tafs#2001, and with a short chat tafs#2017), attachments (tafs#2005). Microphone n/a, as on Windows and Linux: Chrome's speech recognition sends the audio off the device |
| F. Back, New conversation and ⋮ scroll away | n/a: the system's own bar | n/a, same | n/a, same | fixed: a sticky header (tafs#2001) |

**Your tab and the page (Chrome 0.2.12–0.2.22)**

| Finding | Chrome extension |
| :- | :- |
| A run started from the side panel should work in the tab you're on | fixed (tafs#2024, 0.2.12) |
| A step of another run must never work in a tab joined by an earlier one | fixed (tafs#2025, 0.2.13) |
| A joined tab was sent to another address | fixed for an open: a joined tab is read only at its own address, and any other open goes to the run's own tab (tafs#2030, 0.2.14). An act (a link clicked, a form sent, back) moving a joined tab within the run's sites is the feature: the work happens in your tab, where you see it. The store and Privacy words say so |
| A taf's message carries the page you're on | fixed: only on that taf's phone-signed sites, under page consent "2", checked again by tafs cloud, and a page turn only reads (tafs#2030) |
| The person's own Back in a joined tab, to a page they had before the run, was read and acted on | fixed: only the run's own step adds a page the taf may read; any other move hands the tab back (tafs#2040, 0.2.15), and planque passes the taf no page at another address (planque#422) |
| In a tab of the run's own, an address the person typed, or their Back or Forward, was read | fixed: the same rule in every tab of a run (tafs#2048, 0.2.16) |
| Two tafs of the same name shared a kept tab and group | fixed: kept by grant, never by name (tafs#2048, 0.2.16) |
| After the fence stopped a navigation, the extension asked for that address again, unfenced | fixed: it never does, in any tab; the tab goes back to the person as it is, and their own next try loads (tafs#2051, 0.2.17). planque allows no build from 0.2.12 to 0.2.16 (planque#424, #425) |
| A sensitive site under a taf's site (`bank.example.com` under `example.com`) could be reached once by a link | fixed: Chrome's own fence blocks it before any request, in a run's own tab and in a joined one (tafs#2059, 0.2.19). planque allows no build from 0.2.12 to 0.2.18 (planque#429). Open: planque still allows 0.1.0–0.2.11, whose fence has the same gap |
| A taf's act landed on a control the person can't use (a field in a disabled fieldset, a read-only field, a disabled option), or answered ok to "uncheck" a radio that stayed checked | fixed: refused `disabled`, or `bad_step` for the radio (tafs#2061, 0.2.20) |
| A click that ran was answered as a failure when the page then grew too large to send, so the taf could click Submit again | fixed: answered done with no page (`page_dropped`), and planque tells the taf it ran and not to repeat it; a Pay or order click was already refused before anything is pressed (tafs#2068, planque#431, 0.2.21) |
| A taf message never carried the page in production: planque's connections had no phone-signed sites, which the extension reads them from (its e2e's fake planque sent them, so every test passed) | fixed: planque sends each connection's `sites_signed`, the same pair its steps carry (planque#433); the extension's tests and fake planque are now built from planque's own contract files (tafs#2077) |
| A message sent without the page, or a turn that failed, said nothing in the side panel | fixed: a banner above the message box when there's no page consent, a line under the message saying why the page didn't go, and the failed turn's line in tafs cloud's words, with Try again only when the run's record shows nothing was done (tafs#2077, 0.2.22; tafs#2075) |
| A dialog a page raises as it loads (an `alert`, a `confirm`) reaches Chrome as a real dialog, and the run waits until it's answered | open: the guard goes in once the page has committed, so the page's own script comes first (`gaps2.e2e.test.js` pins it). A sandbox on a run's own tabs closed it in a spike, but it could answer a page the person opened in that tab, so it doesn't ship |
| What an allowed site's page sends by itself (a `fetch`, an image, a beacon) after the taf typed there | not a gap: the fence covers navigations only, by design, as when the person types there; the store and Privacy words say so (tafs#2052) |

The other devices have no tab to join: — on each.

**The watch (the owner's 8 calls)**

| Call | Apple Watch | Wear OS | Phones |
| :- | :- | :- | :- |
| 1. Kept on the watch, opening at once | built (tafs#2018, #2028) | built (tafs#2021, #2027) | — |
| 2. One thread with the phone's, live | built | built | fixed: the phones push it (tafs#2018, tafs#2021) |
| 3. Opens on the newest message | built | built | fixed: both phones' taf chats open at the bottom (`TafChatView`) |
| 4. Send in the thread, with your time and ✓ | built | built | — |
| 5. Nothing replaces the chat; Open on phone opens it | built (`WatchOpen`) | built | — |
| 6. No Try again: retries on their own, one calm "Linking tafs" | built | built | — |
| 7. An answer you can't miss, with the app put away | built (the iPhone's notification) | built (tafs#2021) | — |
| 8. The whole answer from its preview | built (`?full=1`, tafs#2020) | built | fixed: the phones' From your watch (tafs#2020) |

Each watch cell moves to done, or to "broken on the owner's check", from the owner's check of the current builds ([Watches](#watches)).

**Windows (notes 1–5)**

| Note | iPhone/iPad, Mac 13+ | Android | macOS 12 | Windows | Linux |
| :- | :- | :- | :- | :- | :- |
| 1. One centred column on every page | fixed (tafs#2009) | fixed (tafs#2011, #2013) | fixed (tafs-macos#264) | fixed (tafs-windows#342) | fixed (tafs-linux#136) |
| 2. Plan & usage and Calendar cut off when maximized | fixed by note 1's caps | fixed by note 1's caps | fixed by note 1's caps | fixed (tafs-windows#342) | fixed by note 1's caps |
| 3. Connect apps: a long status ("Volver a conectar") cut, and Ask Coach over it | fixed: a long button goes under the status (`BesideOrUnder`, tafs#2035) | n/a: a row has one action at a time (Connect, Sign in again or Ask Coach), and every line wraps; drawn whole at 360 dp in es, de, fr, pl and en (`ConnectAppsNarrowTest`) | fixed: the button goes under a worded status (tafs-macos#268) | fixed (tafs-windows#342) | fixed: the status wraps, the button under it (tafs-linux#139) |
| 4. Account's explanations beside their actions | fixed (tafs#2009) | fixed (tafs#2011) | fixed (tafs-macos#264) | fixed (tafs-windows#342) | fixed (tafs-linux#136) |
| 5a. Overview cut "1 persona" in a medium window | fixed: two lines, the count held whole (`peopleLine`, tafs#2035) | fixed: who uses a taf, under its name, two lines, the count held whole (`PeopleWords.peopleLine`, tafs#2042; Android 144 on Play's internal track) | fixed: two lines, the count held whole (tafs-macos#268) | fixed: it wraps (tafs-windows#342) | fixed: two lines, the count held whole (tafs-linux#139) |
| 5b. Connect apps' lines in English in another language | fixed at the source: planque's catalogue in every app language (planque#414), asked in the person's language (tafs#2015) | fixed, same | fixed, same | fixed, same; checked in Spanish | fixed, same |

**Cut answers**

| Finding | Where | State |
| :- | :- | :- |
| Coach's answer to a watch ask stopped at 140 characters, with nothing to open it | both watches, and the phones' From your watch | fixed in tafs cloud: `?full=1` gives the whole answer (tafs#2020); built on the watches |
| A taf said its read was cut, in bytes | every taf, on any device | fixed for new tafs: the tafs' shared instructions read on and never talk about size (tafs#2019, `a-browser-taf@6`). **Open** for tafs already set up, until the tafs upgrade runs |

**Coach, from the end-to-end runs (tafs cloud, so every device alike)**

| Finding | State |
| :- | :- |
| Coach drafted a held Card with no total, KIFF refused it ("a mandate with no aggregate bounds nothing"), and Coach asked the owner to change their own rule | fixed: the held Card's one total is KIFF's own count, which KIFF adds itself (tafs#2045) |
| Coach added four letters to a tool's name, and KIFF refused it ("not declared") | partial: tool names are copied from planque letter for letter, with no example to build from (tafs#2045, #2047), and the draft still lands. But the E2E of 25 Nov on those skills was still refused twice first (`read_charge_…` and `stripe_api_read_…`, once each), so fewer, not none |
| "Every refund held, over €50 refused" was drafted by hand eleven times: KIFF refused a held Card with no amount cap, tafs cloud refused each way out, and Coach asked the owner to change their rules, said it waited for an approval that had been refused, and answered "what was refused?" with a new choice | fixed: tafs cloud builds a money tool's Cards from the agreed rules, the held Card carrying the refused Card's cap (refused past it, never held), and Approve answers any other draft with the exact Cards; Coach says nothing after an approval, its line on a refused card leaves the chat, and a refusal asked about is quoted (`cardsFromRules`) |

**Open, in one place:**
1. Tafs set up before tonight keep their old instructions (B, and the cut read) until the tafs upgrade runs. That waits on the owner.

## Today's cross-device work

What landed on 23 Nov, device by device, read again against each repo's main on 25 Nov. "—" means the feature isn't that device's. What's still open is listed under the table.

| Feature | iPhone/iPad | Android | macOS 12 | Windows | Linux | Chrome extension |
| :- | :- | :- | :- | :- | :- | :- |
| Trials of a new version on the security key | done | done | done (tafs-macos#182) | done | done (tafs-linux#96) | — |
| Sign in again and Replace the key on a connection | done | done | not for it: made on the phone (planque takes no security key) | done (tafs-windows#268) | done: drawn up to planque's signature, which is the phone's (granting access is never done from a computer; its checklist's ConnectAppsView) | — |
| Sign in again shows the connection's approval sheet first, and signs only the request it showed | done (tafs#1878) | done (tafs#1826) | as the row above | as the row above | as the row above | — |
| A sealed sign-in fill's release card | held: no passwords go through the extension (the owner's decision) | merged and off, stays off (tafs#1882) | — | — | — | — |
| "Allow this from now on" checks its own `matches`: a revision Card's `current.id`, when sent, must equal `revises`; and a Card key the check doesn't read is refused (`vectors/agent-draft-keys.json`, over KIFF's draft pinned in `contracts/kiff-agent-draft-from-hold.json`) | done (tafs#1891, tafs#2006) | done (tafs#1893, tafs#2006) | done (tafs-macos#222, tafs-macos#265) | done (tafs-windows#330, tafs-windows#343) | done (tafs-linux#121, tafs-linux#137) | — |
| A connection's own page from planque's row, with its actions | done | done | done: its approvals are the phone's, since planque takes no security key (its checklist's ConnectAppsView) | done (tafs-windows#269) | done: Remove access with the security key, Sign in again drawn up to the phone's signature | — |
| An approval that lands after its run ended says so (tafs cloud's `run_ended`, tafs#1812) | done (tafs#1814: the chat's line, with Retry) | done (tafs#1816: the chat's line, with Retry) | done (tafs-macos#263: said on Needs you, not in the chat) | done (tafs-windows#271: said on Needs you, not in the chat) | done (tafs-linux#99) | — |
| An app's key and the taf's Card under one signature (`key_and_cards`, [secure-connection.md](secure-connection.md)) | done | done | not yet: two approvals, the connection's given on the phone | not yet: two approvals | not yet: two approvals, the connection's given on the phone | — |
| An API door's example safe to paste into a shell (a plain path only, quoted; `vectors/api-door-endpoint.json`, tafs#1877) | done (tafs#1875) | done (tafs#1874) | done (tafs-macos#205) | done (tafs-windows#323) | done (tafs-linux#111) | — |
| The side panel is the taf in this Chrome (tafs#1799), no client named (tafs#1810), the read after an act waits for its navigation (tafs#1811) | — | — | — | — | — | done |
| Try again under a failed run's line, shown only when tafs cloud's `failed` says `retry`, in its `retry_label` (`contracts/conversation-failed.json`) | not yet: Retry shows on every failed run and sends the message again, even after the run acted; `retry` isn't read (`AppModel.retryChatRun`) | done (tafs#2084) | not yet: the pin has `retry` since tafs-macos#271, nothing reads it | done (tafs-windows#351): until then nothing read `failed` at all | not yet: the pin has `retry` since tafs-linux#141, nothing reads it | done (0.2.22, tafs#2077) |
| A door read begun before a change never wipes the change's answer (a read a change from this device overtook drops its answer and its failure) | done (tafs#2659) | done (tafs#2657) | not yet: `TafDoorsModel.load()` has no guard; its PR is coming | not yet: `TafPage.LoadDoorsAsync` reads again after each change, but an older read can still land after it | not checked | — |

**Still open:** Try again on a failed run's line, on the iPhone and iPad and on the three desktops; the door-read guard on macOS 12, Windows and Linux; one signature for a key and its Card on the three desktops. Every other row above is done on each device it's for, except the sealed sign-in fill's release card, which stays held and off.

## The chat, on every surface that draws it

The chat is one thing drawn in several places: Coach's chat and a taf's on the phones, and the Chrome extension's side panel. It follows the same rules everywhere ([chat.md](chat.md)). **From 25 Nov, a pull request that changes the chat on a phone sets its Chrome cell here in the same change**, as done or not yet, so the panel never silently falls behind. The desktops follow their own `docs/port-checklist.md`.

| Feature | iPhone/iPad | Android | Chrome side panel |
| :- | :- | :- | :- |
| Each message's time, and a header where a day starts | done | done | done (0.2.24): in the panel's language and the computer's zone; the language's own 12- or 24-hour clock (a browser doesn't say the computer's) |
| Every other time of day on a screen in the same 12- or 24-hour clock as the chat's stamps: a decision line, "next run at", "halted since" (tafs#2195) | done in the next iOS build: `Date.shortTime`, the hold alert's deadline and the alert extension's times follow the device's setting through `ChatTime.time`, as the chat's stamps do | done in 149, in production on Google Play since 27 Nov (tafs#2196) | done: every time in the panel is the language's own clock (`panel.js`, `chatrow.js`), one style per screen |
| Copy an answer | done | done | done (0.2.24): no permission asked for; a refused clipboard selects the words and says so |
| Report this answer (⋯) | done | done | done (0.2.24): only on a message the panel may show (its own chats, and a run's turn shown there), always with the chat's session (the route open to the panel, tafs#2119) |
| Your own message: Send again, Edit and send, Copy | done | done | done (0.2.24): Send again and Edit and send only in a chat begun in this Chrome (a taf's chat always; a Coach chat once a send from here went into it); a run's turn from another device gets Copy only (a failed turn has Retry, 0.2.22) |
| A run's work folded into "Worked 12 s · N steps", which opens the steps again | done | done | done (0.2.24): the run's card gives way to it once tafs cloud says the turn is over; a run that works, is paused or waits on the person keeps its card |
| Answers in markdown, drawn as the phones draw them | done | done | done (0.2.24): the phones' rules in the panel's own reader (`chatmd.js`); a link shows its address and never opens |
| The working line, and a failed turn's line with why | done | done | done (0.2.22) |
| Try again under a failed turn, only on tafs cloud's `failed.retry` | not yet: Retry shows on every failed run | done (tafs#2084) | done (0.2.22) |
| A chat refused for no plan keeps tafs cloud's words as a prompt, with Choose a plan (Plan & usage) and Not now, naming no plan, until one is tapped or the next send | done in the next iOS build (#2190): `PlanPrompt` over a taf's chat and Coach's; from Coach, Choose a plan closes Coach on the way; it still draws Solo's line (`billing.tafs_kiff_one_person_every`) until #2661 | done (#2193, #2198); Solo's line dropped (#2652) | the plain line: tafs cloud's words under the message, as for any refusal; no Choose a plan, since the panel has no Plan & usage (a plan is chosen on the phone or kiff.dev) |
| Delete a conversation for good | done for iOS 1.0 (4247 on) (tafs#2107) | done (tafs#2099) | not yet: the panel's chats can't delete; a deleted chat leaves the panel with it (no copy kept by the extension) |
| A run that worked in this Chrome, started by you from another device: its message, steps and answer | — | — | done (kiff/cloud#169, planque#439, tafs#2119; the Privacy line kiff/cloud#167): only that run's turn, never the rest of its chat, read as the person; it leaves when the chat is deleted, the Chrome is unpaired, or its connection moves to another Chrome; an existing Chrome pairs once more. No extension release: the panel's chats list carries it |
| Asked what was done over a time, a taf answers from a record that covers it (its Card's use, or the app's own list) and says which it read; a chat shows only what was done in it | done once each taf's definition is rewritten (tafs cloud: `SHARED_INSTRUCTIONS`) | done, the same | done, the same: the panel's taf chats run the same taf |

**macOS 12** (the Mac app, tafs-macos) draws Coach's chat and a taf's too, and isn't a column in this table. Two of its rows are done there:
- Every other time of day on a screen in the same clock as the chat's stamps: done (tafs-macos#281). Every time follows the Mac's own 12- or 24-hour setting, in the app language's pattern (`HourCycle`).
- A chat refused for no plan keeps tafs cloud's words as a prompt, with Solo's line, Choose a plan and Not now: done (tafs-macos#282), in Coach's chat and a taf's.

**22 Dec: what's typed, attached and seen in a chat.** Each cell names the version that brings it; a version still in our own testing isn't with people yet.

| What a person gets | iPhone/iPad, Mac 13+ | macOS 12 | Windows | Linux | Android |
| :- | :- | :- | :- | :- | :- |
| Words typed and photos picked, not sent yet, stay in their own conversation, Coach's and each taf's | 1.3.8 (tafs#3960, tafs#3967) | v0.1-28 (tafs-macos#533, tafs-macos#535) | v1.2.30 (tafs-windows#600) | partial, v1.2.22 (tafs-linux#376): in a taf's chat the words stay and a picked photo doesn't; the version after | 204 (tafs#3945, tafs#3970) |
| A message that couldn't be sent waits in its conversation, ready to send | the same versions | the same | the same | v1.2.22 | the same |
| A photo that didn't upload holds its message, says why, and has Try again | the same | the same | the same | v1.2.22 | partial: it says why, but the message goes without it, and there is no Try again |
| A photo in a chat is a picture, and opens at a tap with Zoom, Download, Share and Close; Share gives the photo itself, never a link | not started: the version after | not started: the version after | not started: the version after | partial: a tap opens it in the computer's own viewer, and nothing says so when there's none; the rest in the version after, with Copy in Share's place, since Linux has no share window | not started: the version after |

## 25 Nov, device by device

What merged or opened on 25 Nov, read against kiff/tafs main `954be1a` and each desktop repo's main. **done** means merged on main (a phone or watch row still waits for its build to ship); **not yet** says what's missing. "—" means the feature isn't that device's.

| Feature | iPhone/iPad | Android | Apple Watch | Wear OS | macOS 12 | Windows | Linux | Chrome extension |
| :- | :- | :- | :- | :- | :- | :- | :- | :- |
| A watch wipes what it kept when the phone's sign-in changes or it signs out | — | — | done (tafs#2092, #2097) | done (tafs#2093) | — | — | — | — |
| Background-only pushes for a phone that serves a watch, with alerts off (tafs#2100, live) | done (tafs#2101) | done (146, tafs#2115) | — | — | — | — | — | — |
| The alerts prompts: blocked alerts with a settings link, and "Your watch is using tafs" once | done (tafs#2101) | done (146, tafs#2115) | — | — | — | — | — | — |
| Delete a Coach conversation for good (tafs#2095 live; words tafs#2096, live) | done for iOS 1.0 (4247 on) (tafs#2107) | done (tafs#2099) | done for the phone's conversation (tafs#2107: `WatchPush.forget` drops the kept Coach thread); its own conversations can't be deleted yet | done for the phone's conversation (tafs#2099: the kept copy put empty); its own conversations can't be deleted yet | done (tafs-macos#280): Delete conversation in both lists and their right-click menus, only in tafs cloud's words; 404 gone, 409 in its own words, else `failed`; ships in the next host release | done (tafs-windows#351): only in tafs cloud's words; a delete that goes through also empties the files opened from a chat and the last export | not yet: as macOS 12 (the pin is at `2bda52b`, tafs-linux#145) | not yet: the side panel's chats can't delete |
| The Card step before Coach's first approval (tafs#2091's words, tafs#2109's fields), shown = signed | done for iOS 1.0 (4247 on) (tafs#2112; its tools batch too, tafs#2116) | done (146, tafs#2115); its tools batch: not yet (not in 147; the next build) | — | — | not yet: the pin at `2bda52b` predates tafs#2109's fields (a computer signs with its passkey: `card_step_give_passkey`) | done (tafs-windows#352's pin, tafs-windows#351): this PC's passkey, shown = signed checked before Windows Hello, its tools batch too | not yet: as macOS 12 | — (never approves) |
| Coach's own approvals say why before the fingerprint, face or key: "Coach can act only within what you approve." (`coach.prompt.why`; giving Coach its Card: `coach.prompt.give_card_why`, on a Mac `give_card_why_mac`) | partial: giving Coach its Card says why in the Face ID or Touch ID sheet, in 1.0 (4280) (tafs#2175; Mac 13+ the same, with `give_card_why_mac`); Start Coach and Connect your apps show their own reason alone | done in 149, in production on Google Play since 27 Nov: Start Coach, Give Coach its Card and Connect your apps say it under the prompt's title (tafs#2174); not in 148 | — (never approves) | — (never approves) | done: Coach's start says it under the security key's PIN sheet title (tafs-macos#278) | not yet | not yet | — (never approves) |
| Plan & usage says what credits buy before where to buy them: what a run costs, that a quiet check costs nothing, and the set-ups Solo includes (`billing.credits_buy`) | done in 1.0 (4280): Add credits (tafs#2177) | done in 149, in production on Google Play since 27 Nov: the plan and buy panel (tafs#2178); not in 148 | — | — | done: where "buy on the phone" shows (tafs-macos#279) | not yet | not yet | — (no Plan & usage: a plan is chosen on the phone or kiff.dev) |
| Coach takes no typing until its tools are approved; the box never opens without a line | done for iOS 1.0 (4247 on) (tafs#2112); the app's own line when `locked` is blank (tafs#2123) | done (146, tafs#2115): `locked` or the app's `coach.tools.write_after`, then the step's `row` or "Coach's tools" | — | — | not yet | done (tafs-windows#351): `locked`, else `coach.tools.write_after`; `row`, else "Coach's tools" | not yet | not yet: the side panel's Coach |
| Try again under a failed run's line, only on tafs cloud's `failed.retry` | not yet (see the row above, 23 Nov) | done (tafs#2084) | — | — | not yet | done (tafs-windows#351) | not yet | done (0.2.22) |
| Sign-out leaves nothing of the account: its alerts and the files opened from its chats | done (`AppModel.forgetSession`) | opened files: done (`openedFiles` at sign-out); its token is taken back, and alerts already in the shade are cleared (146: `clearShown`) | — | — | alerts: done (tafs-macos#272), shipped in v0.1-7 | done | opened files: done (tafs-linux#142), shipped in v1.1.2; alerts were already withdrawn | — |
| The fence: kiff.dev never opened, merchant consoles sensitive, money sent out refused as a payment step | done (sensitive list, tafs#2103) | done (sensitive list, tafs#2103) | — | — | — | — | — | done on main (tafs#2103); ships in 0.2.23. tafs cloud's page reads match (tafs#2105) |
| The page shows a taf at work: a glow, "… is working here" at the top, a drawn pointer, and no act without its aim | — | — | — | — | — | — | — | done on main (tafs#2108); ships in 0.2.23 |

**Still open from 25 Nov:**
- The Card step and the composer lock on macOS 12 and Linux: each needs a pin at or after tafs#2109, then the port, as Windows did (tafs-windows#351). Windows ships them with its signed installer.
- The Card step's tools batch on Android (not in 147; the next build).
- Delete on Linux, and in Chrome (macOS 12: done, tafs-macos#280).
- Try again on `failed.retry`: iOS, macOS 12 and Linux.

## 27 Nov, device by device

Read against kiff/tafs main and each desktop repo's main. **done** means merged on main; a phone row still waits for its build to ship.

| Feature | iPhone/iPad | Android | Apple Watch | Wear OS | macOS 12 | Windows | Linux | Chrome extension |
| :- | :- | :- | :- | :- | :- | :- | :- | :- |
| The approval window is one taf's: one fingerprint or Face ID covers that taf's next approvals for up to 5 minutes. The button says "Approve" only inside it, and names the fingerprint or Face ID everywhere else. Another taf's approval, leaving the app or locking the screen ends it. Widening a Card always asks again. KIFF holds the window to its taf and to 5 minutes (kiff/cloud#189, live since 27 Nov). | done on main (tafs#2207: the window is the taf's, the opening names its agent); ships in the iOS build after 1.0 | in 149, in production on Google Play since 27 Nov (tafs#2208; the opening names its agent, tafs#2215); the first live test on 149 drew the fingerprint on the second card: planque's grants read took about 3 s, past tafs cloud's 1.5 s, so the card came without its `signs`. Fixed in tafs cloud, live since 27 Nov (tafs#2243): a late read marks from this person's last grants, so no app change. The owner's re-test on 149 is next | — (never approves) | — (never approves) | done: no window; a Card is the security key's, behind its PIN and a touch | done: no window; every approval is the passkey, with user verification | done: no window; every approval is the passkey, with user verification | — (never approves) |
| "{amount} moved" only when KIFF says money moved. tafs cloud marks a done call `money_moved` only when KIFF's `payment` says the tool moved money (tafs#2206). The receipt and the Record's Money moved count it only then; an invoice written or a transfer requested reads "Done." | done on main (tafs#2212); ships in the iOS build after 1.0 | done in 149, in production on Google Play since 27 Nov (tafs#2206) | — | — | not yet: any amount reads "moved" | not yet: any amount reads "moved" | not yet: any amount reads "moved" | — |
| "Approved once by you" only when KIFF's answer says the owner approved it. A held call that went through because its Card changed reads "Done within the Card", as KIFF's own trail on its receipt does (tafs#2225); tafs cloud's Activity names it `done`, not `approved` | done on main (tafs#2230, with tafs cloud's Activity); ships in the iOS build after 1.0 | done in 150 (tafs#2229), in production on Google Play since 27 Nov | — (the phone's Record) | — | done (tafs-macos#283) | done (tafs-windows#355) | done (tafs-linux#147) | — |
| The first-run card "You stay in control" names only a way this device approves. iPhone and iPad: Face ID or Touch ID (`control_lead`; the approval key is `.biometryCurrentSet`), and Touch ID or the phone for the iPad app on a Mac (`control_lead_mac`). Android: "fingerprint or face", never the screen lock, which never approves, and the card's sample button names the fingerprint where no strong biometric is enrolled (tafs#2236, #2239). Desktops: "on your phone, or on this computer if you signed it in with a passkey or security key" (`control_lead_desktop`, tafs#2236) | done (already true) | done in 150 (tafs#2236, #2239), in production on Google Play since 27 Nov | — (no first-run cards) | — (no first-run cards) | done (tafs-macos#285, the pin at tafs `883eb20`) | done (tafs-windows#357, the pin at `883eb20`) | done (tafs-linux#148, the pin at `883eb20`) | — (no first-run cards) |
| First-run v2: four cards (Your tafs, Coach, the Card with how this device approves, Credits), each line its own paragraph, and on an empty Home "A first taf to try" from tafs cloud's `home.first_taf` (tafs#2250), served only where a proved recipe is written in the person's language (none yet in Korean, for one), whose button only puts its words in Coach's box | not yet: tafs#2255 is open | done in 151 (tafs#2256), on the internal track since 27 Nov (tafs#2262) | — (no first-run cards) | — (no first-run cards) | done (tafs-macos#286, with the arrow keys; the pin past tafs#2252, Portuguese "o Card", with tafs-macos#287) | not yet | not yet | — (no first-run cards) |
| A held call's Details write every argument in full, never "…": each item and field on its own line, keys in code point order, every digit as sent, a number past 100 written digits as sent and a zero as 0 (`contracts/held-arguments.json`), and one unreadable number never empties the held list. KIFF's own `details` do the same, live since 27 Nov (kiff/cloud#200, #201, #203, #204) | done on main (tafs#2253); ships in the iOS build after 1.0 | done in 151 (tafs#2249, #2254, #2257, #2259, #2260), on the internal track since 27 Nov; 150 in production still folds `steps` to "…". Keys mixing an emoji and U+E000–U+FFFF sort in code point order only after tafs#2261 (not in 151) | — (no Details on the watch) | — (no Details on the watch) | done (tafs-macos#287) | not yet: tafs-windows#358 is open | not yet: tafs-linux#149 is open | — (answers on the phone) |

**Still open from 27 Nov:**
- The approval window on iPhone and iPad reaches people with the iOS build after 1.0 (tafs#2207 is merged); Android has it in 149, and the second card's fingerprint on 149 is fixed in tafs cloud (tafs#2243), with the owner's re-test next.
- "Money moved" from `money_moved` on the three desktops. iPhone and iPad have it on main (tafs#2212), for the build after 1.0.
- "Approved once by you" from KIFF's answer, not from `held` alone (tafs#2225): done on main on every app and in tafs cloud's Activity. Android has it in 150, in production on Google Play since 27 Nov; iPhone and iPad get it with the iOS build after 1.0.
- The first-run approval line (tafs#2236, #2239): done on main everywhere. Android has it in 150, in production on Google Play since 27 Nov; macOS 12, Windows and Linux have it on main with their pins at tafs `883eb20` (tafs-macos#285, tafs-windows#357, tafs-linux#148), for their next builds.
- First-run v2: Android has it in 151, on the internal track since 27 Nov (production waits for the owner); macOS 12 on main, its Portuguese first run saying "Um Card" (tafs-macos#287); iPhone and iPad wait on tafs#2255; Windows and Linux are still to build.
- A held call's Details in full: Android has it in 151 (on the internal track since 27 Nov), iPhone and iPad on main for the build after 1.0, macOS 12 on main (tafs-macos#287), and kiff.dev's held page since kiff/cloud `d2c2694` went live. Windows and Linux wait on tafs-windows#358 and tafs-linux#149. On a phone still on 150, a held browser call's `steps` fold to "…", so the owner reads the steps on kiff.dev's held page.

## 6 Dec, device by device

Read against kiff/tafs main and each desktop repo's main. **done** means merged on main; a phone row still waits for its build to ship.

| Feature | iPhone/iPad | Android | Apple Watch | Wear OS | macOS 12 | Windows | Linux | Chrome extension |
| :- | :- | :- | :- | :- | :- | :- | :- | :- |
| Raise the limit is offered, confirmed and signed only with the current limit drawn: the limit in the account's currency, with digits from the ISO 4217 table. Without it, the row says `card.limit_can_not_raised_right` in Raise's place | done on main (tafs#2916, `7a75daf`); ships in the next TestFlight build | done on main (tafs#2918, `fa2625a`); ships in 175 | — | — | done (tafs-macos#381, `2bd7459`) | done (tafs-windows#336, #403) | done (tafs-linux#124, #181) | — |
| A language picked in Account › Language reaches every label with no sign-out, and the layout turns for a language read right to left (Arabic, Hebrew and Urdu ship) | in review: tafs#2938, the owner's pick: every label at once, the layout the next time tafs is opened, and the language screen says so | done in 176: at once, the screen recreated by the app when Android doesn't (an OPPO on Android 15 didn't, on 175) | — | — | done: at once, the window back on Account in the new language and direction (`LanguagePickerView`) | done: tafs starts again in the new language and direction (`AppInstance.Restart`) | done: at once, the window drawn again with no relaunch (`language_picker.rs`) | — (no picker: Chrome's language; the panel and the bar take the direction of the words served, tafs#2949) |
| Voice calls: Talk on a taf, consent A, the call screen and Account › Voice | not yet | the call's consent and start on main (tafs#2939, no screen); the screen and Account › Voice in review (tafs#2945) | — | — | not yet | not yet | not yet | — |
| A mail item on a case this app drew from `GET …/cases` shows only on its thread (`contracts/doors-covered.json`); one on another case, or on none, still shows, and a failed or 404 read hides nothing. A held reply's concerns are drawn above Send, or the line that they couldn't be read (`contracts/door-case-concerns.json`) | in review: tafs#2948 (knocks, held replies and writers); the concerns on the doors' held-reply cards (`ConcernList`), not yet on the case thread (`CaseViews`), where a covered held reply is drawn with Send | in review: Android 177 (knocks, held replies and writers on a drawn case left to its thread; the concerns above Send on the case thread, `CaseViews`) | — | — | not yet | in review: tafs-windows#414 (knocks, the only mail items Windows draws), with the concerns | in review: tafs-linux#195 (knocks, as on Windows), with the concerns | — |

**Still open from 6 Dec:**
- **Where the direction comes from.** iPhone and iPad (`Locale.Language.characterDirection`) and Chrome (`Intl.Locale`'s text info, tafs#2949) read it from CLDR, and Android from the system's locale. macOS 12 (`Words.rightToLeft`), Windows (`Locale.RightToLeft`) and Linux (`locale::right_to_left`) read a list of codes. Each list holds every right-to-left language that ships, so nothing reads wrong today. But a language added later would need all three lists changed, so each moves to its platform's locale data in its next batch.
- **The language switch on iPhone and iPad** lands with tafs#2938. Every other app already switches in place, apart from Windows, which starts again.
- **Voice calls:** Android first (tafs#2945). iPhone, iPad and the desktops follow. On 11 Dec, Talk is on main for every app with a screen; see [11 Dec, device by device](#11-dec-device-by-device).
- **Mail on its thread:** iPhone and iPad (tafs#2948), Windows (tafs-windows#414) and Linux (tafs-linux#195) are in review. Android and macOS 12 are still to build.
- **A held reply's concerns on the iPhone and iPad case thread.** With tafs#2948, a held reply that a drawn case covers is shown only on its thread. `CaseViews` draws Send there without `proposal.concerns`, which `contracts/door-case-concerns.json` forbids. It has to land, with a contract test, before cases are switched on.

## 11 Dec, device by device

Read against kiff/tafs main `8713ca9` (live in tafs cloud), tafs-macos main `c29e4bd`, tafs-windows main `5563fa5` and tafs-linux main `1a25fcd`. **done** means merged on main. A phone row still waits for its build to ship, and a desktop row for its next release: macOS 12 v0.1-14, Windows v1.2.13 and Linux v1.2.6 are the latest published.

| Feature | iPhone/iPad | Android | Apple Watch | Wear OS | macOS 12 | Windows | Linux | Chrome extension |
| :- | :- | :- | :- | :- | :- | :- | :- | :- |
| Voice calls: Talk on a taf, consent A and the call screen (the 6 Dec row) | done (tafs#3074) | done (tafs#2945, tafs#3090) | — | — | done on main (tafs-macos#413, tafs-macos#414); not in a published build yet | done (tafs-windows#438) | done (tafs-linux#219, tafs-linux#221; one redial for a cold relay, tafs-linux#225), in v1.2.6 | — |
| After a call, the taf's chat opens at its newest message | in review: tafs#3242 | done (tafs#3244); ships in Android 185 | — | — | in review: tafs-macos#417 | done (tafs-windows#450) | done (tafs-linux#226) | — |
| A call says dates and times in the person's own zone. tafs cloud takes the start's `time_zone`, else `X-Time-Zone`, else the account's (tafs#3229) | in review: tafs#3242 (`X-Time-Zone` wherever `Accept-Language` is) | done (tafs#3244: the call's start, a taf's message and the streamed send) | — | — | in review: tafs-macos#417 | not yet: the start's body is the language only and no request sets `X-Time-Zone`, so a call speaks in the account's zone | not yet: as Windows (`voice::start_body` is `{lang}`, and `cloud_send` sets no `X-Time-Zone`) | — |
| A call tells the relay what its microphone did: `{type: mic}` every 5 s, whole numbers only, logged on the call's end (the relay's half is tafs#3229) | in review: tafs#3242, with the iPad's capture fix | not yet: Android sends the call's audio frames only, no `{type: mic}` counts | — | — | in review: tafs-macos#417 | not yet | not yet | — |
| A run that stopped on an error says why on its taf's line (the run's error kept; the report's first line, else that error, else when it ran) | in review: tafs#3242 | done (tafs#3245); ships in Android 185 | — | — | done already (`LastResult.line`) | done (tafs-windows#474) | done (tafs-linux#248) | — (no last result) |
| Voice messages from the watch: the watch records, the paired phone turns it into text and deletes it | the phone's side is in the Apple Watch cell | the phone's side is in the Wear OS cell | done: tafs#3242 (`WatchVoiceInbox`; copies older than 2 minutes are deleted whenever an app runs again, and the whole folder at each start) | done: the watch sends the recording over a Data Layer channel, then asks the phone for its text. The phone keeps it in its private cache and deletes it once transcribed, after 2 minutes if no request comes, and at the relay service's start (`VoiceInbox.kt`) | — | — | — | — |

**Still open from 11 Dec:**
- **The call's zone and its microphone counts on Windows and Linux:** one batch on each, then a release of each.
- **iPhone, iPad and Apple Watch** wait on tafs#3242, and **macOS 12** on tafs-macos#417 and its next published build.
- **Words served by tafs cloud** (`GET /v1/app/words`): Android (tafs#3251), Windows (tafs-windows#476) and Linux (tafs-linux#250) read them on main, and the Chrome extension's side panel with this change (`chrome/src/served.js`; its page bar and toolbar title keep the catalog's words). iPhone, iPad and the Mac are in review (tafs#3260). Each shows a served line only where `vectors/served-words.json` allows, else its own build's line.

## Counting checks

The desktops count a row as ported when the only things missing are this device's real limits, each with why (no API, no
hardware, the act signed only by the phone's key); "not built yet" is never one. Read against the checklists on 23 Nov:
- **Linux, AllowSheetView** was counted not started, not "not for Linux", while Linux answered held calls in KIFF. It's
  done now (tafs-linux#120): the sheet, KIFF's draft checked as the iPad's `HoldAllow.matches`, one security-key signature.
- **macOS 12, DeleteAccountView** is "not for macOS 12", as its checklist says. KIFF takes a deletion only signed by
  the session's approval key, with no security-key path, so the Mac draws Account's Delete row saying to approve on
  another device and sends nothing. Linux draws the whole sheet (the warning, what goes) with that line and counts it
  ported. Earlier versions of this page counted the Mac's as done too, but the Mac has no sheet.
- **Linux's five rows moved to Ported by tafs-linux#112** (APIDoorViews, HomeSplitView, AppEventApprovalSheet, DriveViews,
  CoachToolsStep): each item left out is a real limit. A key is shown once and Linux can't hide a window from screen
  recording; Discard and Approve are signed, and Linux signs only with a security key; no drive runs on a computer; access
  is never granted from a computer.
- Every other "not for it" (the phone's Home and bar, pairing from the phone's camera, Coach driving the phone, the
  unreachable dial, on-device dictation on Linux and Windows) is a real limit of the device.
- **DevicesView, on every computer:** Add a device and Add a security key are the phone's. KIFF pairs a device or registers a
  passkey only when a phone's approval key signs it (`approval_key_required`): each grants approval authority, and that starts
  on the phone. A service refusal, so DevicesView counts ported on macOS 12, Windows and Linux alike.

## Docs that say otherwise

What a doc says that the code on main doesn't. Each gets its fix in the PR that touches it. (drive.md, connect-apps.md, coach.md and chrome.md's planque line were fixed with this page's second PR.)

