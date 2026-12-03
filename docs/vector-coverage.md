# Shared vectors and contracts: which client runs each

Made by `scripts/vector_coverage.py`; don't edit by hand. The rows are kiff/tafs's files at the commit named below, and each cell names the test files that read the file, at its repository's commit named below. "—" means no test there names it: the client's lane says whether that's a gap or **not for it** (then `NOT_FOR` in the script says why, and the cell shows it). "not yet" means the only test naming it is the client's own list of files it doesn't read yet (`NOT_YET_LISTS`): a gap the lane has named. A file is named as `name.json`, or, when its name has a hyphen, as the quoted name alone in a test that names its folder or calls `contract(`/`vector(`. "not at its pin" means the file is newer than the kiff/tafs commit that client's repository pins, so its pin moves first. A test that walks a whole folder without naming a file isn't counted, so its file shows "—" here.

**Read at:** kiff/cloud `2a4106a`, kiff/planque `3c522c0`, kiff/tafs `697d539`, kiff/tafs-linux `854a773` (pins kiff/tafs `04c98b5`), kiff/tafs-macos `32b494b` (pins kiff/tafs `27ce9b1`), kiff/tafs-windows `2d78d34` (pins kiff/tafs `04c98b5`).

## vectors/

| File | iPhone, iPad, Mac 13+ | macOS 12 | Windows | Linux | Android | Chrome | tafs cloud | planque | KIFF |
| :- | :- | :- | :- | :- | :- | :- | :- | :- | :- |
| `agent-draft-keys.json` | `AllowFromNowOnTests.swift` | `HoldAllowTests.swift` | `HoldAllowKeysTests.cs` | `allow.rs`<br>`allow_keys.rs` | `AllowFromNowOnTest.kt` | — | `agent-draft-keys.test.ts` | — | — |
| `api-door-endpoint.json` | `DoorsTests.swift` | `APIDoorTests.swift` | `ApiDoorTests.cs` | `at_the_pin.rs` | `ApiDoorVectorTest.kt` | — | — | — | — |
| `browser-offer.json` | not for it: the page is read by the Chrome extension and planque's hosted browser, never by the app | not for it: the page is read by the Chrome extension and planque's hosted browser, never by the app | not for it: the page is read by the Chrome extension and planque's hosted browser, never by the app | not for it: the page is read by the Chrome extension and planque's hosted browser, never by the app | — | `page.test.js` | not for it: tafs cloud reads no page; the extension and planque's browser do, and tafs cloud only passes on planque's answer | — | — |
| `browser-read.json` | not for it: the page is read by the Chrome extension and planque's hosted browser, never by the app | not for it: the page is read by the Chrome extension and planque's hosted browser, never by the app | not for it: the page is read by the Chrome extension and planque's hosted browser, never by the app | not for it: the page is read by the Chrome extension and planque's hosted browser, never by the app | — | `pageread.test.js`<br>`runner.test.js` | not for it: tafs cloud reads no page; the extension and planque's browser do, and tafs cloud only passes on planque's answer | `tree_test.go`<br>`tree_test.go`<br>`view_test.go` | — |
| `browser-search.json` | not for it: the page is read by the Chrome extension and planque's hosted browser, never by the app | not for it: the page is read by the Chrome extension and planque's hosted browser, never by the app | not for it: the page is read by the Chrome extension and planque's hosted browser, never by the app | not for it: the page is read by the Chrome extension and planque's hosted browser, never by the app | — | `page.test.js` | not for it: tafs cloud reads no page; the extension and planque's browser do, and tafs cloud only passes on planque's answer | — | — |
| `chrome-grant.json` | `ChromePairingTests.swift` | not for it: signed with the phone's approval key; this app signs none | not for it: signed with the phone's approval key; this app signs none | not for it: signed with the phone's approval key; this app signs none | `ChromePairingTest.kt` | `vectors.test.js` | not for it: signed and checked between the phone, the extension and planque; tafs cloud neither signs nor checks these bytes | — | — |
| `chrome-pairing.json` | `ChromePairingTests.swift`<br>`ChromeQRPairingTests.swift` | not for it: signed with the phone's approval key; this app signs none | not for it: signed with the phone's approval key; this app signs none | not for it: signed with the phone's approval key; this app signs none | `ChromePairingTest.kt`<br>`ChromeQrPairingTest.kt` | `qrpair.test.js`<br>`vectors.test.js` | not for it: signed and checked between the phone, the extension and planque; tafs cloud neither signs nor checks these bytes | — | — |
| `chrome-qr-pairing.json` | `ChromeQRPairingTests.swift` | not for it: signed with the phone's approval key; this app signs none | not for it: signed with the phone's approval key; this app signs none | not for it: signed with the phone's approval key; this app signs none | `ChromeQrPairingTest.kt` | `qrpair.test.js` | not for it: signed and checked between the phone, the extension and planque; tafs cloud neither signs nor checks these bytes | `chrome_qr_test.go` | — |
| `chrome-relay.json` | not for it: the step transport between the extension and planque, which the app never sees | not for it: the step transport between the extension and planque, which the app never sees | not for it: the step transport between the extension and planque, which the app never sees | not for it: the step transport between the extension and planque, which the app never sees | — | `vectors.test.js` | not for it: signed and checked between the phone, the extension and planque; tafs cloud neither signs nor checks these bytes | `chrome_relay_vector_test.go` | — |
| `chrome-release.json` | not for it: the sealed sign-in release card is held off (no password goes through the extension), so the phone signs none | not for it: signed with the phone's approval key; this app signs none | not for it: signed with the phone's approval key; this app signs none | not for it: signed with the phone's approval key; this app signs none | `SealedReleaseTest.kt` | `vectors.test.js` | not for it: signed and checked between the phone, the extension and planque; tafs cloud neither signs nor checks these bytes | — | — |
| `chrome-sensitive.json` | `ChromePairingTests.swift` | not for it: signed with the phone's approval key; this app signs none | not for it: signed with the phone's approval key; this app signs none | not for it: signed with the phone's approval key; this app signs none | `ChromePairingTest.kt` | `vectors.test.js` | — | — | — |
| `door-draft-keys.json` | `DoorsTests.swift` | `APIDoorTests.swift` | — | not for it: Linux drafts no API door: a door is only turned on or off, and nothing drafted is signed | `DoorsTest.kt` | — | — | — | — |
| `door-send-connect.json` | — | not for it: `send_connect` is signed with the phone's approval key; this app signs none | not for it: `send_connect` is signed with the phone's approval key; this app signs none | not for it: `send_connect` is signed with the phone's approval key; this app signs none | `DoorSendCheckTest.kt` | — | `door-send-connect-vector.test.ts` | — | — |
| `offering-buy.json` | `OfferingBuyVectorTests.swift` | `OfferingTests.swift` | `OfferingTests.cs` | `usage.rs`<br>`offering.rs` | `OfferingBuyVectorTest.kt` | — | `offering-buy.test.ts` | — | `upgrade_vector_test.go` |
| `passkey-registration.json` | `PasskeyRegistrationTests.swift` | not for it: this computer's key is registered through pairing's `credential_proof`, a different contract | not for it: this computer's key is registered through pairing's `credential_proof`, a different contract | not for it: this computer's key is registered through pairing's `credential_proof`, a different contract | `PasskeyRegistrationTest.kt` | — | not for it: between an app and KIFF; tafs cloud takes no part in registering a passkey | — | — |
| `ready-read.json` | — | not at its pin | `ReadyTests.cs` | `ready.rs` | — | — | `ready-read.test.ts` | — | — |

## contracts/

| File | iPhone, iPad, Mac 13+ | macOS 12 | Windows | Linux | Android | Chrome | tafs cloud | planque | KIFF |
| :- | :- | :- | :- | :- | :- | :- | :- | :- | :- |
| `ai-consent.json` | `ContractTests.swift` | `AccountControlsTests.swift`<br>`AccountScreenTests.swift`<br>`ContractTests.swift` | `AccountSettingsTests.cs`<br>`ContractTests.cs` | `contracts.rs` | `ContractAppsTest.kt` | — | `contract_apps.test.ts` | — | — |
| `brand-kit-check.json` | `BrandEditTests.swift`<br>`BrandSlotsTests.swift`<br>`BrandViewTests.swift`<br>`ContractTests.swift` | `BrandCheckMacTests.swift`<br>`ContractTests.swift` | — | — | `BrandSheetTest.kt`<br>`BrandTest.kt` | — | `brand.test.ts` | — | — |
| `brand-kit-refused.json` | `ContractTests.swift` | `BrandLogoTests.swift`<br>`BrandCheckMacTests.swift`<br>`BrandEditMacTests.swift`<br>`ContractTests.swift` | — | — | `BrandTest.kt` | — | `brand.test.ts` | — | — |
| `brand-kit-v2-check.json` | `BrandSlotsTests.swift` | `BrandCheckMacTests.swift`<br>`BrandEditMacTests.swift`<br>`ContractTests.swift` | — | — | `BrandSlotsTest.kt` | — | `brand.test.ts` | — | — |
| `brand-kit-v2.json` | `BrandEditTests.swift`<br>`BrandSlotsTests.swift` | `BrandEditMacTests.swift`<br>`BrandKitMacTests.swift`<br>`ContractTests.swift` | — | — | `BrandSlotsTest.kt` | — | `brand.test.ts` | — | — |
| `brand-kit.json` | `BrandEditTests.swift`<br>`ContractTests.swift` | `BrandKitTests.swift`<br>`BrandLogoTests.swift`<br>`BrandEditMacTests.swift`<br>`BrandKitMacTests.swift`<br>`ContractTests.swift` | — | — | `BrandPickerTest.kt`<br>`BrandSheetTest.kt`<br>`BrandSlotsTest.kt`<br>`BrandTest.kt` | — | `brand.test.ts` | — | — |
| `chrome-connections.json` | — | not yet (`ContractTests.swift`) | — | — | — | `planque-contracts.mjs` | — | `chrome_relay_connections_test.go` | — |
| `chrome-welcome.json` | — | not yet (`ContractTests.swift`) | — | — | — | `planque-contracts.mjs` | — | `chrome_relay_connections_test.go` | — |
| `coach-chats.json` | `ContractTests.swift` | not yet (`ContractTests.swift`) | `ChatDeleteTests.cs`<br>`CoachContractTests.cs` | `coach.rs` | — | — | `cloud.test.ts` | — | — |
| `coach-conversation.json` | `ContractTests.swift` | `ApprovalTests.swift`<br>`CardTests.swift`<br>`ContractTests.swift` | `CoachContractTests.cs`<br>`CoachShapeTests.cs` | `coach.rs`<br>`coach_lines.rs`<br>`coach_send.rs`<br>`at_the_pin.rs` | — | — | `cloud.test.ts` | — | — |
| `coach-result-fields.json` | — | not yet (`ContractTests.swift`) | — | — | — | — | `cloud.test.ts` | — | — |
| `coach-wider.json` | `ContractTests.swift` | `ContractTests.swift` | `CoachContractTests.cs` | `coach.rs`<br>`at_the_pin.rs` | `ContractAppsTest.kt` | — | `approval.test.ts` | — | — |
| `coach-wording.json` | — | not yet (`ContractTests.swift`) | — | — | — | — | `coach-wording.test.ts` | — | — |
| `commerce-v1.json` | — | not yet (`ContractTests.swift`) | — | — | `CommerceContractTest.kt` | — | `commerce-contract.test.ts` | — | — |
| `connect-apps-next.json` | `ContractTests.swift` | not yet (`ContractTests.swift`) | — | `connect.rs` | — | — | `cloud.test.ts` | — | — |
| `connect-apps-removed.json` | `ContractTests.swift` | not yet (`ContractTests.swift`) | — | `connect.rs`<br>`connections.rs` | — | — | `cloud.test.ts` | — | — |
| `connect-apps-saved-sign-ins.json` | — | not yet (`ContractTests.swift`) | `SavedSignInsTests.cs` | `browser_ways.rs` | — | — | `cloud.test.ts` | — | — |
| `connect-apps-search.json` | `ContractTests.swift` | not yet (`ContractTests.swift`) | — | `connect.rs` | — | — | `cloud.test.ts` | — | — |
| `connect-apps.json` | `ContractTests.swift`<br>`ReferenceScreensTests.swift` | `AppsTests.swift`<br>`ConnectAppsScreenTests.swift`<br>`ContractTests.swift` | `BrowserWaysTests.cs` | `browser_ways.rs`<br>`connect.rs`<br>`at_the_pin.rs` | `ConnectAppsScreenshot.kt` | — | `cloud.test.ts` | — | — |
| `conversation-failed.json` | `ChatTests.swift`<br>`SetupTests.swift` | not yet (`ContractTests.swift`) | `RunFailedTests.cs` | — | `RunFailedTest.kt` | `coach.test.js`<br>`coachchat.test.js` | `chat.test.ts` | — | — |
| `disconnect-check-in-use.json` | — | not yet (`ContractTests.swift`) | `UnusedConnectionTests.cs` | `disconnect_check.rs` | — | — | `cloud.test.ts` | — | — |
| `disconnect-check.json` | — | not yet (`ContractTests.swift`) | `UnusedConnectionTests.cs` | `disconnect_check.rs` | — | — | `cloud.test.ts` | — | — |
| `doors-api-draft.json` | `ContractTests.swift`<br>`DoorsTests.swift` | `ContractTests.swift`<br>`APIDoorTests.swift` | `ApiDoorDraftTests.cs` | — | `DoorsTest.kt` | — | `doors.test.ts` | — | — |
| `doors-api.json` | — | not yet (`ContractTests.swift`) | `ApiDoorDraftTests.cs`<br>`ApiDoorTests.cs` | `doors.rs`<br>`at_the_pin.rs` | — | — | `doors-api.test.ts` | — | — |
| `files-download.json` | `FilesTests.swift` | not yet (`ContractTests.swift`) | `FilesTests.cs` | `files.rs` | `TafsCloudFilesStoreTest.kt` | — | `files.test.ts` | — | — |
| `files-file.json` | `FilesTests.swift` | not yet (`ContractTests.swift`) | `FilesTests.cs` | `files.rs`<br>`files.rs` | `TafsCloudFilesStoreTest.kt` | — | `files.test.ts` | — | — |
| `files-list.json` | `FilesTests.swift` | not yet (`ContractTests.swift`) | `FilesTests.cs` | `files.rs`<br>`files.rs` | `TafsCloudFilesStoreTest.kt` | — | `files.test.ts` | — | — |
| `held-arguments.json` | `ContractTests.swift`<br>`KIFFTests.swift` | `HeldCallTests.swift`<br>`ContractTests.swift` | `KiffHeldTests.cs` | `held.rs` | `ContractAppsTest.kt` | — | — | — | `held_words_test.go` |
| `held-sign-in-skip.json` | — | not yet (`ContractTests.swift`) | `SignInNeedsTests.cs` | `sign_in_needs.rs` | — | — | `cloud.test.ts` | — | — |
| `home-paused.json` | `ContractTests.swift` | `ContractTests.swift` | `HomeListTests.cs` | `contracts.rs` | — | — | `cloud.test.ts` | — | — |
| `home-sign-ins.json` | — | not yet (`ContractTests.swift`) | `SignInNeedsTests.cs` | `home.rs`<br>`sign_in_needs.rs` | — | — | `cloud.test.ts` | — | — |
| `home.json` | `ContractTests.swift`<br>`WatchRelayTests.swift` | `CoachWaitingTests.swift`<br>`ContractTests.swift`<br>`HomeTests.swift`<br>`ListOrderTests.swift`<br>`OverviewScreenTests.swift` | `ContractTests.cs`<br>`HomeListTests.cs`<br>`TafCardsTests.cs`<br>`TafKnobTests.cs`<br>`TafRemovalTests.cs` | `home.rs`<br>`receipts.rs`<br>`contracts.rs` | `ContractAppsTest.kt` | — | — | — | — |
| `kiff-agent-draft-from-hold.json` | `AllowFromNowOnTests.swift` | `HoldAllowTests.swift`<br>`ContractTests.swift` | `HoldAllowKeysTests.cs` | `allow_keys.rs` | `AllowFromNowOnTest.kt` | — | — | — | — |
| `kiff-offering-apple-billed-elsewhere.json` | — | not yet (`ContractTests.swift`) | — | — | `OfferingReadyTest.kt`<br>`PlanCardsTest.kt` | — | — | — | — |
| `kiff-offering-apple.json` | — | not yet (`ContractTests.swift`) | — | — | `OfferingReadyTest.kt` | — | — | — | — |
| `kiff-offering-google.json` | — | not yet (`ContractTests.swift`) | — | — | `OfferingReadyTest.kt`<br>`PlanCardsTest.kt` | — | — | — | — |
| `kiff-offering-none.json` | — | not yet (`ContractTests.swift`) | `OfferingTests.cs` | `offering.rs` | `OfferingReadyTest.kt`<br>`PlanCardsTest.kt` | — | `offering-buy.test.ts` | — | `upgrade_test.go` |
| `kiff-offering-web-billed-elsewhere.json` | — | `ContractTests.swift` | `OfferingTests.cs` | `offering.rs` | — | — | — | — | `upgrade_test.go` |
| `kiff-offering-web-no-plan.json` | — | `ContractTests.swift` | `OfferingTests.cs` | `offering.rs` | — | — | — | — | `upgrade_test.go` |
| `kiff-offering-web.json` | — | `ContractTests.swift` | `OfferingTests.cs` | `offering.rs` | — | — | `coach.test.ts` | — | `offering_test.go`<br>`upgrade_test.go` |
| `kiff-usage-plans.json` | `PlansTests.swift`<br>`TierPurchaseTests.swift` | `ContractTests.swift`<br>`PlansTests.swift` | — | — | `PlansTest.kt` | — | — | — | — |
| `needs-you-sign-in-later.json` | — | not yet (`ContractTests.swift`) | `SignInNeedsTests.cs` | `sign_in_needs.rs` | — | — | `cloud.test.ts` | — | — |
| `purchase.json` | `PurchaseApprovalTests.swift`<br>`PurchaseReceiptTests.swift` | `PurchaseTests.swift`<br>`NeedsYouTests.swift`<br>`ContractTests.swift` | — | — | `PurchaseCardTest.kt`<br>`PurchaseHoldTest.kt`<br>`PurchaseReceiptCardTest.kt`<br>`PurchaseReceiptTest.kt` | — | `commerce-contract.test.ts`<br>`purchase-contract.test.ts` | `thune_cards_test.go` | `proposals_purchase_test.go`<br>`purchase_merchants_test.go`<br>`answer_test.go`<br>`case_test.go`<br>`money_receipt_test.go`<br>`view_test.go` |
| `recipes-home.json` | `ContractTests.swift` | `ContractTests.swift`<br>`HomeTests.swift` | `ContractTests.cs` | `contracts.rs` | `ContractAppsTest.kt` | — | `cloud.test.ts` | — | — |
| `setup-coach.json` | `ContractTests.swift` | `CoachToolsTests.swift`<br>`ContractTests.swift` | `CoachContractTests.cs`<br>`CoachStartTests.cs`<br>`CoachToolsTests.cs` | `coach.rs`<br>`coach_tools.rs`<br>`home.rs` | — | — | `cloud.test.ts` | — | — |
| `setup-start-draft-alone.json` | `ContractTests.swift` | not yet (`ContractTests.swift`) | `CardStepTests.cs`<br>`CoachStartTests.cs`<br>`ContractTests.cs` | — | `ContractAppsTest.kt` | — | `cloud.test.ts` | — | — |
| `setup-start.json` | `ContractTests.swift` | not yet (`ContractTests.swift`) | `CardStepTests.cs`<br>`CoachStartTests.cs`<br>`CoachToolsTests.cs`<br>`ContractTests.cs` | — | `CardStepTest.kt`<br>`CoachStartTogetherTest.kt`<br>`CoachStepErrorTest.kt`<br>`ContractAppsTest.kt` | — | `cloud.test.ts` | — | — |
| `setup-time-zone.json` | `ContractTests.swift` | not yet (`ContractTests.swift`) | `ContractTests.cs` | — | `ContractAppsTest.kt` | — | `cloud.test.ts` | — | — |
| `sign-in-view-refused.json` | — | not yet (`ContractTests.swift`) | `SiteSignInTests.cs` | — | — | — | — | `browser_signin_test.go` | — |
| `sign-in-view-signing-in.json` | — | not yet (`ContractTests.swift`) | `SiteSignInTests.cs` | — | — | — | — | `browser_signin_test.go` | — |
| `sign-in-view.json` | — | not yet (`ContractTests.swift`) | `SiteSignInTests.cs` | — | — | — | — | `browser_signin_test.go` | — |
| `taf-activity.json` | `ContractTests.swift` | `ContractTests.swift`<br>`RecordReadsTests.swift`<br>`TafPageScreenTests.swift`<br>`TafScreenTests.swift` | `ActivityPagesTests.cs`<br>`TafActivityTests.cs` | `activity.rs`<br>`record.rs`<br>`contracts.rs` | — | — | `activity.test.ts` | — | — |
| `taf-run-report-running.json` | `ContractTests.swift` | `ContractTests.swift` | `TafRunsTests.cs` | — | — | — | `cloud.test.ts` | — | — |
| `taf-run-report-terminated.json` | `ContractTests.swift` | `ContractTests.swift` | `TafRunsTests.cs` | — | — | — | `cloud.test.ts` | — | — |
| `taf-run-report.json` | `ContractTests.swift` | `ContractTests.swift` | `TafRunsTests.cs` | `contracts.rs` | — | — | `cloud.test.ts` | — | — |
| `taf-runs.json` | `ContractTests.swift` | `ContractTests.swift` | `TafRunsTests.cs` | `contracts.rs` | — | — | `cloud.test.ts` | — | — |
| `taf-setup-connected.json` | `ContractTests.swift` | `ContractTests.swift`<br>`TafPageScreenTests.swift`<br>`TafProofScreenTests.swift`<br>`TafScreenTests.swift` | `TafSetupTests.cs` | `setup.rs`<br>`contracts.rs` | — | — | `cloud.test.ts` | — | — |
| `taf-setup-reconnect-fresh.json` | — | not yet (`ContractTests.swift`) | — | — | — | — | `cloud.test.ts` | — | — |
| `taf-setup-reconnect.json` | `ContractTests.swift` | `ContractTests.swift`<br>`TafScreenTests.swift` | `TafSetupTests.cs` | `contracts.rs` | — | — | `cloud.test.ts` | — | — |
| `taf-setup-sign-in-health.json` | — | not yet (`ContractTests.swift`) | `SavedSignInsTests.cs` | `browser_ways.rs`<br>`setup.rs` | — | — | `cloud.test.ts` | — | — |
| `taf-setup-unused.json` | — | not yet (`ContractTests.swift`) | `UnusedConnectionTests.cs` | `browser_ways.rs`<br>`disconnect_check.rs`<br>`setup.rs` | — | — | `cloud.test.ts` | — | — |
| `taf-setup.json` | `ContractTests.swift`<br>`SetupTests.swift`<br>`WatchRelayTests.swift` | `ContractTests.swift`<br>`TafPageTests.swift`<br>`TafProofScreenTests.swift`<br>`TafScreenTests.swift` | `TafSetupTests.cs` | `contracts.rs` | — | — | `cloud.test.ts` | — | — |
| `taf-try-cardless.json` | `TrialTests.swift` | not yet (`ContractTests.swift`) | `TafTrialsTests.cs` | `versions.rs` | `TrialsTest.kt` | — | `cloud.test.ts` | — | — |
| `tafs-balance-buy-tiers.json` | — | `ContractTests.swift`<br>`PlansTests.swift` | — | — | — | — | `balance.test.ts` | — | — |
| `tafs-paused.json` | `ContractTests.swift` | not yet (`ContractTests.swift`) | — | — | — | — | `cloud.test.ts` | — | — |
| `tafs-ready-some.json` | — | not yet (`ContractTests.swift`) | `ReadyTests.cs` | `ready.rs` | `OfferingReadyTest.kt`<br>`ReadyChecklistTest.kt` | — | `ready.test.ts` | — | — |
| `tafs-ready.json` | — | not yet (`ContractTests.swift`) | `ReadyTests.cs` | `ready.rs` | `OfferingReadyTest.kt`<br>`ReadyChecklistTest.kt` | — | `ready-read.test.ts`<br>`ready.test.ts` | — | — |
| `tafs.json` | `ContractTests.swift`<br>`ExportChatsTests.swift` | not yet (`ContractTests.swift`) | — | — | — | — | — | — | — |

## Files with no test, by client

| Client | — |
| :- | -: |
| iPhone, iPad, Mac 13+ | 30 |
| macOS 12 | 39 |
| Windows | 23 |
| Linux | 29 |
| Android | 43 |
| Chrome | 72 |
| tafs cloud | 18 |
| planque | 75 |
| KIFF | 77 |

## Pin drift

What changed in kiff/tafs's `vectors/` and `contracts/` between each pin and the kiff/tafs commit named above: a file listed here is tested at its pinned bytes, not at kiff/tafs's, until the pin moves.

| Repository | Pins | Commits behind | Shared files changed since |
| :- | :- | -: | :- |
| kiff/tafs-linux | `04c98b5` | 6 | none |
| kiff/tafs-macos | `27ce9b1` | 29 | `contracts/kiff-offering-apple-billed-elsewhere.json` (changed)<br>`contracts/kiff-offering-apple.json` (changed)<br>`contracts/kiff-offering-google.json` (changed)<br>`contracts/kiff-offering-none.json` (changed)<br>`contracts/kiff-offering-web-billed-elsewhere.json` (changed)<br>`contracts/kiff-offering-web-no-plan.json` (changed)<br>`contracts/kiff-offering-web.json` (changed)<br>`contracts/setup-coach.json` (changed)<br>`contracts/setup-start-draft-alone.json` (changed)<br>`contracts/setup-start.json` (changed)<br>`vectors/offering-buy.json` (changed)<br>`vectors/ready-read.json` (new) |
| kiff/tafs-windows | `04c98b5` | 6 | none |
