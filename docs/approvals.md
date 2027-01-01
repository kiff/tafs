# Held calls and approvals

When a taf asks for something outside its Card, KIFF holds the call. Nothing is sent
until the owner answers, and nobody answering means refused. This page covers how a held
call reaches the owner, how an answer is signed, and what happens next. Why KIFF decides
every action, and the first held calls on a phone, are in
[kiff-decides.md](kiff-decides.md).

Code: in the app, `NeedsYouView` (`HeldCallCard`, `AlertsCard`, `AlertsOfferSheet`),
`HaltScreen`, and the "Owner answers", Alerts and Halt sections of `AppModel`;
`Services/ApprovalSigner.swift`, `AlertAnswers.swift`, `HoldNotification.swift`,
`LockScreen.swift`, `PushDelegate.swift`, `HaltAllIntent.swift`; `KIFFClient`'s
card-exception routes. In tafs cloud, `runtime/src/cloud/push.ts`, `forward.ts`,
`accounts.ts`, `levels.ts`, and `alert`, `push`, `alerts`, `goOn` and `haltRoute` in
`handler.ts`.

## Where held calls come from

The app reads the held calls from KIFF itself, with the person's session
(`GET /v1/me/card-exceptions?status=held`), with amounts in the unit KIFF declares. tafs
cloud never vouches for one. On iPhone and iPad each held call is read on its own (`KIFFClient.heldRead`): one of a
shape the app doesn't read is left out and counted, and the others still show. One call can't empty Needs you or fail
the whole refresh. Only a body that isn't KIFF's list fails the read. The count of calls left out goes to the device's
log (category `held`, no call content), and Needs you says how many (`needs_you.held_unread`: "2 held calls can't be
shown here. None of them goes ahead without your approval."), never "Nothing is waiting" while one does.

A held call is approved only when everything the owner must see before saying yes reads. That's the same field list on
every app, from what KIFF writes for the call (`withHeldWords`): its line (`summary`), the amount (`amount`,
`amount_text`), every argument written out (`details`, and the call's own `arguments`, where a send's recipient is),
and the mail (`mail`). When one of these was sent and doesn't read, when KIFF wrote argument lines but no arguments
reached the app, or when KIFF couldn't read the arguments itself (`arguments_unavailable`), the card says "This held
call can't be read, so it can't be approved. You can still refuse it." (`needs_you.held_unreadable`) and offers Refuse
only: Refuse stays on the card, and there's no Approve once, Extra room, next step, Change or Allow, on the card, its notification or anywhere else. The taf's own
words (`taf_about`, `taf_reason`) count neither way. On iPhone and iPad it's `CardException.partlyRead`; on Android, `HeldCall.unreadable` (`KiffMapping.unreadable`), and `AppModel.answer` takes nothing but Refuse for it. On iPhone and iPad the list is read again when the app comes back on screen, on a pull, on a
held call's alert, and each time Needs you opens: a hold that comes while the app is open and no alert arrives still
shows once Needs you is opened. A held call shows:

- in **Needs you**, the tab of everything waiting;
- in the taf's **chat**, where the taf made it ([chat.md](chat.md#held-calls-in-the-chat));
- on the **lock screen**: a notification for each new one, and a Live Activity counting
  down the first one, in the Dynamic Island too (`LockScreen`).

Each held call is read on its own. One the app can't read is left out and counted, and it
never hides the others or stops the account's read. On Android the list is read again when a
held-call push arrives with the app open, and each time Needs you opens, so a call KIFF held
since the last read shows while it waits.

Each card says what the taf asks (the action, the amount and on what), why KIFF held it,
and how long is left before it lapses. While the call waits, the card says "Nothing is
sent until you approve.", and so do its notification and VoiceOver's reading of it. The
taf's own message about the hold leaves that out: it's said where the owner answers.

## Answering

| Answer | When it's offered | What KIFF does |
|---|---|---|
| **Approve once** | The call is over a per-call limit, so approving this one is enough | Sends this call, once |
| **Refuse** | Always | Refuses it; nothing is sent |
| A **next step** | When the hold offers some | Refuses it, with the step for the taf |
| **Extra room** | The call is over a total the Card keeps across calls (a day's), and the person manages the account's Cards | Gives the Card just the room this call needs, until that total resets |

**Over a total and a limit for one call, it takes two answers,** as KIFF keeps them: extra
room raises the total and doesn't itself pass the limit for one call. KIFF keeps the hold's
id: after extra room it's `changed`, and when the taf tries the call again it's back as
`held`, over the limit for one call only. The card then says plainly that the first step
went through and why one more is needed, in KIFF's own words (`reason_text`): "Extra room
went through. This call is held again for a limit of its own: €60 is over the €50 limit
for one call. Approve it once to let it go, or refuse it." (Android: `SecondStep`,
`roomGiven`). A held call's reason is KIFF's `reason_text` wherever KIFF sends it. One KIFF writes on
several lines (a per-send ask: what it sends, to whom, the subject, the message) keeps its line breaks on the card, drawn
whole in a box, where a one-line reason is a pill (on the iPhone, the iPad and Android, either sits in one amber band right above the answers, and on Android a purchase's too; iPhone: `HeldCall.reasonLines`, from `KIFFMapping.visibleLines`, which keeps only the breaks and drops
direction marks and other controls as `visible` does). `reason` itself stays one line, for the notification, the watch,
the Record and every sentence it's put in. **A held mail send KIFF names whole** (`mail` on the held call, read from the call's own arguments: cloud#407) is drawn
as it will leave instead of the reason's lines (iPhone and Android: `HeldMailView`): To, and Cc, Bcc and From when sent; the subject on
one line; the body with its breaks, the disclosure line included, as plain text (HTML shown as written, never rendered);
KIFF's flags as lines (replies in the thread, saves a draft, adds the signature); and each file as **the taf's own label**
("Attached by the taf: agenda.pdf") with **the file it actually sends** under it, whole ("File it sends: …"), never as a
checked file; `mimetype` is left out, since it's the taf's word too. A `size` is read as KIFF writes it (digits in a string,
or a number) and shown with a unit after the file's line, in the system's words ("· 2 KB"). A `mail` that doesn't read whole (no To, a field of the wrong shape, a file with no name or no `s3key`) is none, and the
card draws `reason_text` as before. **Change** (a mail card only) refuses the send with the person's own words for the taf:
KIFF's reject with `note` and no `next_step`, at most 280 code points (iPhone `KIFFClient.changeNote`, Android
`HeldMail.changeNote`, one rule for both apps: control characters dropped but a newline, a tab too; the bidi embeddings,
overrides and isolates (U+202A-202E, U+2066-2069) and the tag characters (U+E0000-E007F) dropped; every other character kept,
ZWNJ, ZWJ, LRM and RLM among them), shown back exactly as it will be signed and sent, before Face ID or the fingerprint, and
signed by the note's hash in `kiff.answer.v1`.
The Record keeps the refusal with those words as signed, as what happened ("Refused, with your words for the taf: “…”", `record.refused_with_words`), never as a Card next step.
The words only refuse; a changed send is a new hold and a new card. Why a call is held is
KIFF's own words for it (`reason_text`, in the reader's language), else KIFF's outcome in the
shared words ("Over the Card's limit for one action", "Outside the Card"), never KIFF's machine
reason and never the app's own wording of a breach's figures. A hold KIFF sent no `reason_text`
for, or sent only blank or invisible characters (direction marks, controls), is Refuse only:
approving a hold whose why the owner can't read is never offered. Android (`KiffMapping.held`),
iPhone and iPad draw it the same way, and the Mac does for a missing or blank one. A draft Card
with terms and none of KIFF's own lines for it (even when the draft has `category_lines`) is
refused, "KIFF's words for this Card are missing", never drawn blank and signed. A call Coach's
own agent holds is titled **Coach**, with Coach's mark, never "A taf" (`AppState.holder`).

Over a total, approving once can't pass it, and the card says so. Someone who may use
Coach also gets "Change the limit in Coach mode", which opens Coach on that taf
([coach.md](coach.md#improving-a-taf)).

Only someone whose role answers held calls (`holds.answer`) gets the buttons. Anyone else
on the account who sees the hold sees the card with no Approve or Refuse, and a line
saying someone who approves on the account answers it (`AppModel.mayAnswerHolds`). If
KIFF still refuses an answer for the role (`role_forbidden`), the card says so in words.

Coach's own held call to install a version is answered by installing it from its card:
the version goes live, then Coach hears. On Android the prompt that answers it says "as Coach
asked":

Installing that same version anywhere else answers it too (iPhone and iPad): from the taf's
dial, Setup or its page, once the version is live, Coach's held `version_install` for that taf
and version is approved (`AppModel.heldCoachInstall`), so it leaves Needs you. The match is
KIFF's own record of the held call (tafs cloud's id for the taf and the version, exactly, and
Coach's own call only), never a name. It's signed with the Face ID the install just asked for;
after a plain-tap install, the answer asks for its own. A held install read only in part
(`partlyRead`) stays its own item, Refuse only.

- **With a Card:** the draft's confirm names the held call
  (`{"version", "hold": {"id", "accounting_version"}}`), and KIFF approves it under the
  confirm's signature, answering `hold: {id, status}`. With `approved`, nothing else is
  signed or sent. Any other status, or no `hold` at all from a KIFF that ignores it, and the
  call is answered as any other once the version is live, behind its own fingerprint. KIFF
  takes the hold only with the approval key, so a confirm signed inside a window has no
  prompt of its own, and the call's is the only one.
- **Without a Card:** two fingerprints, because the approval key signs one message per
  fingerprint. First the approval of Coach's call ("Use version n of X, as Coach asked"),
  then the request that makes the version live ("Use version n of X"), signed as every
  install with no Card draft is ([api.md](api.md), `…/live`). Both are signed before
  either is sent, and the approval is sent only once the version is live. Backing out at
  either prompt sends neither: the switch it began is dropped, and the live version and
  Coach's call stay as they were. iPhone and iPad sign the same live request, then sign the
  approval under that same confirmation, with no second prompt.

### How an answer is signed

Every answer is signed on the phone and counts only once KIFF verifies the signature
against the phone's key (`ApprovalSigner`). A server never vouches for an owner's answer.

- The message is KIFF's `kiff.answer.v1`: the account, the hold, the answer
  (`approve-once`, `reject` or `change-card`), the next step if any, the hold's version as
  the owner saw it, and when it was signed (`KIFFClient.answerMessage`).
- On an iPhone or iPad the phone holds **two keys** in the Secure Enclave:
  - the **current key** has no access control. It signs what reads or takes authority
    away: Refuse, Halt all, Coach's and planque's requests.
  - the **approval key** signs only what grants authority: Approve, Extra room, issuing a
    Card, starting a trial, Resume, sharing, connecting a tool, starting Coach. Its own
    access control requires the faces or fingerprints enrolled when it was made
    (`.biometryCurrentSet`), never the passcode, so the key checks the prompt, not the app's
    code; each of those steps' prompts offers Face ID or Touch ID only. One confirmed Face ID
    covers one confirmed step. The screen lock never approves.
  - a face or fingerprint enrolled since the key was made ends it for good. The app finds
    that with no prompt, at each refresh: the enrolled set (`evaluatedPolicyDomainState`,
    saved with the key) differs. Only two known values that differ count, so a lockout after
    a few misses, or a face not available, leaves a good key alone. It then makes a new key
    and says so on the home screen and in Needs you, named by what this device asks for
    (`approval.key_gone_biometry`): "Your Face ID changed or wasn't recognized, so this device
    can't approve until you approve it again in your browser", with **Approve again in your
    browser**, in place of Approve; Refuse stays. While the device itself can't approve (Face ID
    off for tafs, none enrolled), its own words show instead, once (`showsApprovalKeyLost`):
    the two never show together.
  - **re-linking, with no sign-out** (`AppModel.startRelink`): the new key signs KIFF's
    `kiff.approval-key-relink.v1` message (the account, the SHA-256 of the device key and of
    the new key, the time) under Face ID or Touch ID, and the device key signs
    `POST /v1/me/device/relink`. The phone shows the code and opens KIFF's page, where the
    person approves it, only with the phone in hand. It polls `device/token` until
    `{"status":"relinked"}`, then approves with the new key. The session, its alerts and its
    list stay. "Waiting for your browser…" has **Cancel**. A KIFF without re-link (404) says to
    sign in again from Settings, and **Sign in again instead** stays under the line. A prompt closed unrecognized,
    while the key is still good, says "Try again, or sign in again if your Face ID
    changed" (`approval.not_recognized_biometry`).
  - the approval key is kept under `tafs.approval-key.v2`. The first key, under
    `tafs.approval-key`, also took the passcode; the app deletes it, so each iPhone and iPad
    signs in again once before approving. Its first launch finds that KIFF holds the old key
    (`registerApprovalKey` gets 409 with another fingerprint) and says so before any tap.
- On an Android phone the two keys are in the Android Keystore (StrongBox, else the TEE),
  and the approval key is stricter (`KeystoreKeys`, `DeviceSigner`):
  - it signs **once per fingerprint**: timeout 0, a strong biometric only, unlocked through
    `BiometricPrompt` with the signature as its `CryptoObject`. Unlocking the phone counts
    for nothing, and the screen lock never approves.
  - every request that grants authority asks for its own fingerprint, with the step's
    words. Approve, Resume, sharing a taf, adding someone to a group or changing their role
    there (`PUT /v1/groups/{id}/members/{subject}`, never a tap inside an approval window;
    taking them out stays the current key),
    starting a trial and installing a version with its Card each take one. Installing Coach's held version takes one too (see above; two
    with a KIFF that doesn't take the hold with the Card), and starting Coach the first time takes its "Connect your apps"
    confirmation and a fingerprint for each of its two drafts, then signs the connect batch
    tafs cloud gave and asks a fingerprint for Coach's Card ("Give Coach its Card").
  - a phone with no strong biometric enrolled has no approval key and approves nothing: it
    says to add a fingerprint, with **Open settings** and **Check again**. Refusing still works.
    A fingerprint added after sign-in makes the key, and Check again (or the app coming back
    from settings) registers it once, signed by the device key, with no new sign-in. KIFF
    takes a session's first approval key that way. Only a 409 with another key's fingerprint,
    or `view_only`, stops the phone asking.
  - adding a fingerprint turns the key off for good. The phone makes a new one and says it
    can't approve until a new sign-in. **Sign in again** in Settings ends the session at
    KIFF first, the old approval key with it, then signs out; the next sign-in, approved
    in the browser, registers the new key as a new device.
  - **said at launch, not after a tap** (Android): the app checks the key at start, with no
    prompt (`ApprovalSigning.approvalKeyUsable`). When it's off, or KIFF holds another, the home
    screen, Needs you and the approval cards say "Your fingerprints changed, or none was
    recognized, so this phone can't approve until you sign in again", with **Sign in again**,
    in place of a button that would fail; Refuse stays. A prompt closed without a recognized
    finger, while the key is still good, says "Try again, or sign in again if your fingerprints
    changed". The screen lock never approves, on either app.
  - **Approve again in your browser** (Android, `AppModel.relink`): where KIFF can re-link the
    phone, the line says "…so this phone can't approve until you approve it again in your
    browser", with that button and **Sign in again instead** under it. Its new approval key
    (already made when the old one was turned off) proves itself first, behind one fingerprint,
    and the device key signs the request, `POST /v1/me/device/relink`. The phone then shows KIFF's
    code ("approve only with this phone in your hands") with **Open KIFF to approve** and Cancel,
    and polls `device/token` until `relinked`. It counts only if KIFF's fingerprint is the new
    key's and the key still signs. The session, its alerts and its list stay; nothing is signed
    in anew. A code that expires, or isn't approved, leaves the phone as it was and says so; a
    KIFF without the route (404) leaves **Sign in again**. A phone with no fingerprint is told to
    add one, and no browser opens. iOS does the same.
- KIFF holds both keys for the session: the current one from sign-in, the approval key
  registered once (`POST /v1/me/device/approval-key`), or replaced by a re-link the owner
  approved in the browser. If KIFF holds an approval key that isn't this phone's, approving
  waits for Approve again or a new sign-in.
- **A view-only session** (`403 view_only` on registering the approval key): the phone signed in
  with no approval key while the person has another device that approves, so KIFF gives it none.
  Both apps also read it from KIFF's `approval_mode` in `GET /v1/me` (`"view"`), so they show view-only
  as soon as the account loads, not only once registering is refused (Android's `showAccount`, iOS's `refresh`).
  Both apps say "Sign in again on this phone to approve, or approve from your other phone.", offer
  **Sign in again** alone (no Approve again, which KIFF would refuse), keep Refuse, and ask KIFF
  nothing more until a new sign-in (`approvalViewOnly`). Pairing the phone from the other one is the
  way to approve on it (KIFF's pairing contract §5.8).
  **What its person approved on their phone, it finishes:** an install the phone said yes to goes on from the computer
  that asked for it, because KIFF's confirmed draft is the yes and the session only carries it home
  ([api.md](api.md), `POST …/versions/{n}/live`).
  A view-only session isn't offered **Revoke** either, on any device: where it would be, a taf's
  Card tab says "To revoke this Card, use a device that can approve." (`taf.revoke_needs_approver`).
  Revoking only takes authority away, but a session that can stop every Card shouldn't be one that
  approves nothing. Both apps do this (iOS in `TafDetailView`'s Card tab, by `approvalViewOnly`); the
  sample keeps its own Revoke. KIFF's revoke route itself is unchanged.
- A held call is answered on the phone only when KIFF checks the phone's signature on it:
  the session holds the phone's key, and the hold says which version the owner saw
  (`canAnswer`). Otherwise the card links to answering it in KIFF.
- KIFF may refuse one person's answer for good, for example approving a call they asked
  for themselves. The card then says why in words, never a code, and they may still
  refuse it (`refusalWords`, `refusesOnly`).

The simulator has no Secure Enclave; it uses a software key, fine for a demo and never
for production.

### One fingerprint, then taps: the approval window

KIFF keeps an approval window (kiff/tafs#494): one fingerprint opens it, and for a few
minutes a routine approval is a tap. Each approval is still signed on the phone, checked and
recorded; only the prompt goes. Which acts are routine is KIFF's and planque's to decide,
never the app's. On Android (`KiffClient.window`, `AppModel.holdWindow`) and on iPhone and iPad
(`KIFFClient.window`, `AppModel.windowWords`, with Face ID where Android asks for the fingerprint):

- **Opening.** Only on tafs cloud's hint: an approval card's ask with `key: window`
  (connecting an app; a draft KIFF says widens nothing). The approval key signs KIFF's
  `kiff.window.v1` (`POST /v1/me/window`, `{message, expires, nonce}`, five minutes at most),
  behind one fingerprint in the card's words. `expires` and `nonce` are set once the person
  approved, inside the prompt's success (`KiffClient.openWindow`), so a slow touch still opens a
  whole window: a prompt left up five minutes sent one already past, and KIFF refused it. A
  window KIFF won't open says KIFF's words, else "Nothing was approved. The request is kept:
  approve again when you're ready.", and the card stays to approve again. A KIFF that no longer
  takes the phone's approval key (403 `approval_key_required`) is told to the app as on every
  other request, so the person is asked to sign in again (`AppModel.windowRefused`), never "didn't understand each other". The
  app opens none on its own guess, and a KIFF without the route (404) leaves the step signing as it did. **One exception, on Android, iPhone
  and iPad:** a connection approved outside Coach's step (Connect apps, a taf's Connect again, an
  approval card's Connect: `AppModel.connect` on Android, `AppModel.connect(grantID:)` on iOS) has
  no ask from tafs cloud, so the connection's own
  fingerprint opens the window there, and planque's approve and confirm go as `v2` inside it.
  It's the connection's alone: a window held from an earlier approval is closed first, so a
  connection is never a tap, and the connection's window is closed when it ends. With a KIFF
  that has no window route, the window's fingerprint stands as the connection's, so the person
  is asked once.
  planque then holds them to an open window (`PLANQUE_WINDOW_REQUIRED`), where before they went
  as `v1` with the device key alone. Without a window (a KIFF without the route, no approval key,
  a drive), the phone asks for the fingerprint itself and signs `v1`, as before. On iPhone and
  iPad the connection's Face ID comes first, over `tafs.connect.v1`, and opens the window; any
  refusal of the open other than a KIFF without windows stops the connection with nothing sent to
  planque.
- **Inside it.** What the approval key would sign goes with the device key and the window's
  id, `t=…,v2=…,w=<id>`, over `kiff.request.v2` to KIFF or `planque.request.v2` to planque,
  the window's id last. planque's calls are signed this way only for the step that took the
  window. The report to tafs cloud is signed as before (v1). KIFF's calls too are signed in the
  window only for that step: on iPhone and iPad, and on Android around the one call whose
  Approve was a tap (`KiffClient.signsInWindow`, set by `AppModel.approveCoach`); anywhere else
  the approval key signs them, behind the fingerprint or Face ID, as before, and the window
  stays held. A tap there may confirm a new Card for the same taf.
- **One taf.** A window covers only the steps of the taf whose step opened it: on iPhone and
  iPad by that taf (`AppModel.windowTaf`), on Android by the setup (Coach's session) that opened
  it (`AppState.windowSetup`). Another taf's card names the fingerprint or Face ID, and its step
  closes the held window and opens its own behind a fresh one (`windowWords(forTaf:)` on iOS;
  `AppModel.approveCoach` and `CoachWords.approvesAsTap` on Android). This keeps the label true;
  KIFF holds the rule itself by the taf that opened the window. The opening names that taf: its
  `agent`, signed with the rest, is the KIFF agent the step is for, the agent of the KIFF draft it
  confirms or of the step's planque grant (iOS `AppModel.openWindow(for:agent:)`, Android
  `AppModel.stepAgent`; `openWindow` in both clients). A window with none, such as a connection's
  outside Coach, confirms no Card, and a Card step in it takes the fingerprint or Face ID. Raising
  a limit or anything else that widens a Card always takes the fingerprint or Face ID, window or
  not (`critical_key_required`).
- **Refused.** KIFF's `critical_key_required` (the act takes the fingerprint every time, such
  as **No** to "Did this happen?") is signed again by the approval key, once (on iPhone and
  iPad behind a new Face ID: the approval key signs only under one). KIFF's
  `window_required` forgets the window and does the same. KIFF's `window_scope` (the window was
  opened for another taf) is signed again by the approval key, once, on both phones, and the
  window stays for its own taf. planque's `window_required` on an
  approval card opens a new window, one fingerprint, and the call is made once more; on
  Android's direct connect, only the call it refused (most often the confirm, after a vendor
  sign-in that outlasted the window), never the approve again.
- **Words.** While a window is held, Approve on an approval card reads "Approve" and KIFF's
  words go under it ("No fingerprint for the next 4 minutes", `GET /v1/me/window`), read
  again after each approval and on coming back to the app. tafs cloud marks each waiting card
  with `signs.takes` ([chat.md](chat.md)): the words go only under a `"tap"` card, never under one
  whose Approve takes the fingerprint (a Card signed with its tools or key). Android 97 draws
  by it; on iPhone and iPad the line under Approve is KIFF's words on a `"tap"` card while a
  window is held (`SetupComponent.windowWords`, `SetupApproval.approveLine`), and names Face ID
  anywhere else.
- **Closing.** When the screen turns off the app closes it at once (`POST /v1/me/window/{id}/close`,
  device-signed); before a drive starts too. Leaving the app doesn't close it, on Android, iPhone
  and iPad alike: a vendor's sign-in page, the share sheet or a call doesn't end the fingerprint
  session, only the screen locking and KIFF's own clock do (Android's `wentToBackground` keeps it
  and `screenLocked` drops it; iPhone and iPad close it only in `screenLocked`, and read KIFF's words
  again in `cameToForeground`). While it's held, each touch renews it at KIFF (`POST /v1/me/window/{id}/renew`,
  device-signed), at most every 30 seconds (`usedApp`, from `UseWatcher` on iPhone and iPad), so it ends five minutes after
  the last use, with no cap; a renewal KIFF answers 409 or 404 forgets it. The lock is iOS's protected-data signal, which
  needs a passcode: on an iPhone or iPad with none, only the five minutes of no use (and KIFF's clock) end it. On a lock, the window's words and its taf or setup are forgotten on
  the phone before anything else runs, and the close goes to KIFF after (`AppModel.dropWindow` on
  Android; `screenLocked` on iPhone and iPad).
  It's the app that sees the background or a lock, not KIFF: a window the close never reached
  ends at KIFF's own time. The app forgets it at sign-out and at a new sign-in. KIFF ends it itself at sign-out,
  on a halt or a new approval key. Whether a window
  is open is never decided on the phone: an ended one comes back as `window_required`.
- **A sign-in's confirm, after the vendor's page.** On Android the session goes on while that page has the screen, so Coach's
  step (`makeAskedCall`) confirms as a tap in the window it rode: connecting asks for one fingerprint
  (`AppModel.confirmAfterVendor`). Only when KIFF's clock ended the window meanwhile does planque refuse the confirm
  (`window_required`, at the signature, before it reads the code); then the confirm asks for its **own fingerprint**, in the
  step's own words, and the approval key signs it with the same code (`PlanqueClient.confirmWithApprovalKey`). A step that rode
  no window, or a phone with no approval key, confirms as before. On iPhone and iPad the window is kept too, so the confirm
  (`routineInWindow`) is a tap in the window still held; if KIFF's clock ended it, planque's `window_required` takes one
  Face ID, in the step's own words, and a new window for the confirm. Before it (Android 160 and earlier), the confirm was refused, and the retry ran the whole step again,
  a new sign-in each time. A connection outside Coach's step (Connect again, Connect apps) opens a new window for the confirm
  instead (`ConnectWindowTest`); on iPhone and iPad, `routineInWindow` opens one.

## Set up approvals on this device

Approving needs the approval key, and the approval key needs a fingerprint or face the phone
counts as strong. The app asks the phone where it stands and says so before an approval is
needed, never only at a prompt that fails.

- **The states,** each in one line where the approval would be (`ApprovalReadiness`,
  `ApprovalWords.cantApprove` on Android):
  - set up: approvals work, and nothing stands in the button's place;
  - none enrolled: "Approving needs a fingerprint on this phone, or a face unlock that apps can use." (a face unlock
    the phone counts as weak can't approve, so the line never says any face will do), with **Open settings**, which
    on Android opens the phone's own screen to add one (`ACTION_BIOMETRIC_ENROLL`, asking for a
    strong biometric; its security settings where that screen isn't there), and **Check again**;
  - temporarily unavailable (the sensor locked after tries, busy, an update pending): try again
    in a moment, with **Check again**;
  - unsupported (no strong biometric at all): approve from another supported device, with
    neither button.
- **Naming the method** (`approval.biometry.*`, the `{biometry}` in "Approve with …", "… timed out",
  "signed with …" and the rest): only a method the phone is known to ask. On Android:
  - "your fingerprint" when the fingerprint service says one is set up;
  - "face unlock" when it says none is and the phone has a face sensor;
  - "your face or fingerprint" (`approval.biometry.face_or_fingerprint`) when it gives no answer, since all that's known
    then is that a strong face or fingerprint is set up;
  - "your screen lock" only where no strong method is set up, and an approve button then names no method.
- **No screen of its own on Android** (1.20): the states show where they're needed, at Coach's
  Start and at each approval, never as a step before sign-in.
- **Sign-in never waits on it** (Android 1.20). Without approvals the person can still sign in,
  review, refuse and halt.
- **At Coach's Start, approvals are set up:** while the phone can't approve, it says "Setting up
  a taf needs approvals" with the state and what to do, in Start's place. Once it can, Start
  registers the approval key with KIFF if KIFF doesn't hold it yet (a phone that signed in before
  it could approve), and signs nothing unless KIFF holds it.
- **At each approval** (Approve once, Extra room, Install, Issue, Resume, Coach's Approve, a
  trial's Install): while the phone can't approve, the state and what to do stand in the
  button's place (`ApprovalGate`). Refuse, Decline and Halt stay. When it can, the button
  says what it does, under the card that shows what is being approved, before the prompt.
- **After the prompt:** an answer that wasn't sent says why ("Not sent: it wasn't confirmed.", or
  the fingerprint's own words) and that the hold stays: "It's kept in Needs you." (`ApprovalWords.KEPT`).
- **The sample** signs nothing, so its buttons never wait on the phone (`gateReadiness`).
- **Read again** each time the app comes back, so returning from the phone's settings shows
  the new state at once.
- **A new fingerprint** ends the approval key, and the screen says so up front: "If you add
  another fingerprint later, approving on this phone stops until you approve it again."
  ([How an answer is signed](#how-an-answer-is-signed)).

### On iPhone and iPad

The same gates, from what `canEvaluatePolicy` says for Face ID or Touch ID
(`ApprovalReadiness` in `Biometry.swift`, the gates in `ApprovalSetupView.swift`):

- **The states,** each from its `LAError`:
  - set up: approvals work;
  - none enrolled (`biometryNotEnrolled`): the path in words, **Settings → Face ID & Passcode**
    (Touch ID & Passcode on a device with Touch ID), and no button: iOS opens no page of
    Settings for an app but its own, which can't add a face or a fingerprint;
  - no passcode (`passcodeNotSet`): set a passcode first, at the same path, then add Face ID
    or Touch ID;
  - turned off for tafs (`biometryNotAvailable` on a device that has Face ID or Touch ID):
    **Open Settings** opens tafs' settings, where its Face ID switch is;
  - temporarily unavailable: locked after too many tries (`biometryLockout`), "lock this
    iPhone, unlock it with its passcode, then check again"; anything else, "try again in a
    moment"; both with **Check again**;
  - unsupported (`biometryNotAvailable` with no Face ID or Touch ID): approve on another
    iPhone, iPad or Android phone signed in to the account.
- **Sign-in never waits on it** (as on Android 1.20): there's no screen of its own before
  sign-in. The states show where they're needed, at Coach's Start and at each approval.
- **Before the first taf:** Coach's start says approving is needed to finish it, and Start is
  gated, since it asks for Face ID. Once it can, Start registers the approval key with KIFF
  under its one Face ID when KIFF doesn't hold it yet (a phone that signed in before it could
  approve). The one-Face-ID start, the pair or the draft alone, signs nothing while KIFF doesn't
  hold the key, and says "KIFF didn't accept this device's approval key. Try again.", the line
  both apps use; from the second refusal in a row, with the support address under it
  (`AppModel.approvalKeyUnheld`, `approval.key_not_accepted`).
- **At each approval** (Approve once, Extra room, Install from Needs you, Coach's Approve,
  Issue): while the device can't approve, the state and what to do stand in the button's place
  (`ApprovalGate`). A version's or a trial's Install, in a toolbar or a confirmation, stays
  where it is, disabled, with the words beside it (`ApprovalNotice`).
- **One readiness for every screen:** the model's `approvalReadiness`, read again when the app
  comes back and on any **Check again**, so a notice and the button it stands for change
  together. Sample mode signs nothing for real and is never blocked. The Simulator counts as
  set up, as its signer lets the demo through.
- **After an approval:** "Cancelled", "didn't recognise you", or the device's state, each with
  "The request is kept".

## Did this happen?

A money call whose outcome KIFF can't prove is counted on its Card until the owner says it
didn't happen. KIFF lists them (`GET /v1/me/did-this-happen`) for whoever answers held calls:
its answer was lost, the tool refused it with nothing showing no money moved, or it's one of the
first three calls of a new money operation (`probation`). Each shows in Needs you in KIFF's
words (`words`, `status_words`), under the app's own "Did this happen?", with **No** and
**Yes, it did**.

Either answer is one fingerprint, signed by the approval key (`POST …/did-this-happen/{proposal}`
with `{happened}`): **No** gives the Card its room back, **Yes** keeps it counted, and KIFF keeps
the first answer. Answered, the call leaves the list and the Card's numbers are read again. On
Android: `AppModel.answerDidThisHappen`, `UnsureCallCard`.

Where KIFF sends each call's context, the card shows it as sent: which taf (`taf.name`), when
(`when_words`), the amount (`amount_words`), what it acted on (`counterparty`), why KIFF can't
tell (`why`), and **See it at …** for the vendor's own record (`record_url`, https only). Its
answers are then KIFF's (`answers`), in KIFF's order and words, each with its `detail` under it.
**Yes** and **No** go as above. **Not sure, help me check** decides nothing. It is signed by the
device key alone, with no fingerprint (`POST …/did-this-happen/{proposal}/check`), and KIFF
marks the call as being checked by this person for a day. Then tafs cloud opens a new conversation
with Coach on that one call (`POST /v1/setup/check-call {proposal}`), and the app shows it. The
card stays until it's answered. A KIFF that sends no `answers` gets the app's **No** and **Yes, it
did**, and no Not sure. On Android: `AppModel.checkDidThisHappen`.

## Your turn in the hosted browser

A taf working in planque's hosted browser can hand its owner a step it can't do itself, such as a cookie wall, a check or an
odd question (`browse_hand`). tafs cloud lists each one on Home as `your_turns`, and Needs you counts it. Each carries tafs
cloud's words, "Your turn on {site}", the taf's ask in quotes, "Open until {HH:MM}", **Open** and **Not now**, and the apps draw
them as they are.

- **Open** asks planque for the step's live view, signed by this device: `POST …/grants/{grant}/hands/{hand}/view`. It's asked
  fresh on each open, because a view URL is good once, for ten minutes. The app opens it as it opens a site's sign-in view, and
  only on planque's own address. The owner does the step there, and Done or Not now is the view page's own. planque ends the
  view on a page that pays, or off the connection's sites.
- **Not now** in the row is `POST …/hands/{hand}/decline`, signed: the view ends, nothing is kept, and the taf reads it as put
  off.
- **A step that no longer waits** (410: done, put off or lapsed) leaves the list.
- **Android:** `AppModel.openYourTurn` and `declineYourTurn`, and the row is `YourTurnPanel`. iOS and the Mac follow.

### A send the hosted browser held

When a step's page tries to send something the person must see first, the hosted browser holds the request and planque hands it
over (`kind: send`). Or, when it can't show it, planque says so (`kind: send_not_shown`). tafs cloud lists these on Home as
`held_sends`, apart from `your_turns`, each with its words: "Send to {host}?", a line, "Waits until {HH:MM}", **Open** and **Not
now**. One that couldn't be shown has its line and **OK**.

- **Open** is the same signed `…/hands/{hand}/view`. Its answer for a held send also names what it would send (`kind`, `digest`,
  `method`, `origin`, `to`, `path`, `fields`), and its view is planque's page: the held page, what its request would send, then
  **Send it** and **Don't send**. Nothing is sent until the person presses Send it there. So where Open asks for a fingerprint,
  its sheet says what it does, "See what it sends", and never the send's own title, which would read as if that fingerprint
  sent it (Android: `AppModel.openYourTurn`).
- **Not now**, or a not-shown send's **OK**, is the same signed `…/decline`.
- **Android** draws them in Needs you with Your turn (`AppModel.drawableHeldSend` folds each into `yourTurns`; `YourTurnPanel`
  draws its line, and a single OK for one that couldn't be shown). A held send is drawn only with its title, Open and Not now, and
  one that couldn't be shown only with its title and OK. iOS, the Mac, Windows and Linux follow.

## After the answer

1. The answer goes to KIFF: `POST /v1/me/card-exceptions/{id}/approve-once`, `reject` or `change-card`, with its signature.
2. The app asks tafs cloud to continue the paused run at once
   (`POST /v1/tafs/{id}/holds/{exception}/continue`). kiff/agents asks KIFF for the
   answer itself, so this only asks sooner; it vouches for nothing. It's asked whenever
   KIFF took the answer, even when the card left the list while the answer was on its way
   (a read of KIFF, or KIFF's own news of the answer, came first). On Android before
   1.82, that case sent no continue (`AppModel.answer`, `ContinueHeldTest`).
3. KIFF's signed alert also reaches tafs cloud, which hands it to kiff/agents as KIFF
   signed it. kiff/agents checks it again and the run goes on with the approved call,
   sent once. If kiff/agents doesn't take it, tafs cloud answers 502 so KIFF delivers it
   again, up to 5 times; after that, the run goes on when the hold expires, as without an
   answer (`alert`, `forward.ts`).
4. The decision stays where the card was, in the chat and in the Record:
   "Approved once by you · 22:41 · Refund €150.00". The Record says "approved once" only
   when KIFF's activity carries the owner's approval as the call's `answer`. A held call
   that went through some other way (its Card changed, room given) reads as the Card's,
   "Done within the Card", the same as KIFF's own trail on its receipt (Android:
   `KiffMapping.record`).

A draft's yes is told by KIFF's server too, with every app closed (`POST /v1/kiff-yes`, `approvedstep.ts`). The word is a
signed step for one account and one draft, and orders nothing: tafs cloud reads back from KIFF what was approved. It's
answered as taken where nothing waits for it here, as for a taf that's made already. One that couldn't be read, or whose
Cards aren't in force yet, comes again from KIFF.

**A card that holds its taf whole** (a new taf's approval with `taf` on it) has that word as the one thing that makes its
taf: from what the card held for that draft at that version, with no turn of Coach's, once. Before anybody can say yes,
tafs cloud checks that the taf can be made as it's written, and Coach gets every fault of it at once. From the yes on, the
card reads approved wherever it was given, with nothing to press, until its taf is made and the card shows it. An app that
reports the yes answers its person alone: it connects nothing and tells Coach nothing, so nobody writes the taf a second
time. KIFF tells a yes for a day. Where no taf came of it by then, the yes is spent (`YES_TOLD_MS`): Coach asks again with a
new draft, and a later word of the old one makes nothing.

**A yes that made nothing is given back to KIFF** before anybody hears of it (`DELETE /v1/approved-steps/{tenant}`, with
the step that told of it): KIFF spends the draft and ends the Cards it issued, so no Card stands for a taf that isn't there,
and the card Coach puts right has something to sign. KIFF answers `204`, or `409` where the draft stands (its agent has a
key, or it changes Cards in force), and either way Coach is then told why nothing was made. Any other answer, or none, leaves
the yes owed: tafs cloud answers KIFF's word with a 503, and KIFF tells it again with a fresh step, since it signs none once a
word is taken. A yes that made its taf gives nothing back. **Why it made nothing is kept before it's given back,** with
where its card stands: once KIFF has it back its draft reads spent, so a telling that didn't finish (kiff/agents down, the
server stopped) is finished by KIFF's next word from what was kept, once, and never judged or made again. A draft its person
discarded, with nothing kept of it here, is answered as taken and tells nothing.

**One version of a draft belongs to one such card,** since a yes names the draft and not the card. A second card over it that
would set up something else (another hour, name or instructions) goes back to Coach before anybody can say yes, and the first
one's yes makes the first one's taf. The same card shown again takes the first one's place, and the yes answers that one.

**Whose yes counts is KIFF's to say.** Whoever may approve on the account can say yes to a card that a colleague asked for.
The taf is made for the person who asked, and the card says "Approved by a colleague", never that its reader said yes.

**A yes that comes in after the person wrote under the card** has their message as the card's answer, so what came of the yes
is drawn beneath it in the chat, made or not, and Coach reads it with their next message. Where no taf was made, also because
the day ended (`lateYeses`), the chat stands in Needs you and the brief until Coach has been told, or it's set aside.

**The apps that such a card names** are connected as the taf's key is claimed (`claimTafDraft` with `connect`): kiff/agents asks
planque with that key, and planque connects what KIFF says was approved. No taf is made before all of them are connected:

- **One that failed, or that couldn't be read,** is asked for again with KIFF's next word of the same yes, a minute later. Past
  the first hour (`HANDOVER_FIRST_HOUR_MS`) the next failing try is the last: Coach is told which app it is and that this yes is
  spent, and asks again with a new draft.
- **One that isn't as its card said any more, or a yes that connects none,** goes back to Coach at once: only a new approval helps.

**A card that names only a draft** (its taf comes later, as a result of Coach's) has its apps connected on that word too, the
same way and before Coach hears that it's approved (`connectAtYes`). The yes may be given from a list, or on another device
than the one that asked, with no app there to connect anything. The key is claimed for the taf that's to come, and where it
went is kept on record (`claim-item.ts`), so the hand-over asks for that place and no other. While an
app waits (`appsWaitKey`) no taf is made of that draft, whoever hands it over. What fails is told as above, and the card
names the app. An app that reports the yes from its own chat connects them as before, and whichever comes first does it. A
change of a taf that's made already is connected as its chat is read.

A yes that made nothing leaves its name in the list for its Discard, since its key may be claimed by then.

**Nobody is waited for meanwhile.** From the first word of such a yes, KIFF's or the app's own report, the chat leaves Needs
you and the brief, and the taf's row on Home says that it's being set up, also once its key is claimed. tafs cloud keeps that
the yes came (`approvedYesKey`: the draft, and its agent once KIFF has named it) for the day KIFF tells it, and no longer.

## Alerts while tafs is closed

KIFF tells tafs cloud when a call is held, and tafs cloud tells the account's phones
through Apple push for an iPhone and Firebase Cloud Messaging for an Android phone (`runtime/src/cloud/push.ts`, `apns.ts`, `fcm.ts`).

**Apple's provider token is one for all of tafs cloud** (`apns.ts`, `TokenStore`). Apple answers `429
TooManyProviderTokenUpdates` to a key whose token changes more often than every 20 minutes, and every push failed that way
when each instance (a cold start, a deploy) minted its own. So one token is kept in the table (`apns#provider-token`) and
every instance uses it until it's 40 minutes old (`TOKEN_MINUTES`). Then one instance replaces it, swapped only if it's still
the token that instance read, and an instance that loses that race uses the winner's. Pushes sent together in one instance
wait on the same token. A push Apple refuses as one update too many is sent once more with the shared token. Without the
table (a test, a local run) an instance keeps its own token, as before.

1. The phone registers the account's **alert target** in KIFF, pointed at
   `/v1/kiff/alerts`, with a signed setup call. The device key signs it, not the approval key:
   it grants no authority. On iPhone and iPad there's no Face ID for it, so the offer of alerts
   a new person sees asks only for notifications; Android still asks the person to
   confirm it first. KIFF shows the target's signing secret once, to the phone.
2. The phone hands tafs cloud its push token and that secret (`POST /v1/push`; an Android phone says `platform: "android"` and gives Firebase's token). The
   secret checks KIFF's deliveries; the token is where they go. An account gets alerts on
   50 phones at most. A phone can also hand over the target alone (`POST /v1/alerts`), so a
   paused run hears the answer whether or not a phone turned on alerts. A secret tafs cloud
   didn't take is kept on the phone and handed over again with no new confirmation: by Turn on
   alerts, and on Android also at the next launch (`AppModel.syncPush`).
3. KIFF posts each held call, signed. tafs cloud checks the signature against the
   account's secrets, then pushes a visible alert when a call is held, and a silent one
   when it is answered so the phone clears its alert.

Only phones of people who may answer held calls (`holds.answer`) are alerted, and only
they may hand over the target's secret.

**A vendor signing a connection out.** When a vendor ends the sign-in planque holds for a
taf's connection, KIFF sends `connection_signed_out` with the grant, the taf's agent and the
vendor's name. tafs cloud finds the taf that runs that agent and alerts the same phones:
"Stripe signed Refunds out · sign in again". Tapping it opens the taf (`open: "taf"`), where
its Card tab offers **Sign in again**. It sounds but isn't Time Sensitive, since nothing waits on
a deadline. It never says why the vendor ended the sign-in, and no run waits on it, so it isn't
handed to kiff/agents. KIFF's resend of the same event tells nobody twice, and an agent that no
taf runs any more tells nobody.

**A refund that failed, or a charge refunded twice.** KIFF follows a refund a taf sent until
the payment processor says how it ended. It sends `refund_notice` when that refund failed or
was cancelled (KIFF gives its room on the Card back), and when a charge the taf refunded was
also refunded outside KIFF, for example in the processor's dashboard. It also sends it when the
owner answered "No" to "Did this happen?" about a refund that then shows up at the processor
after all: KIFF takes that refund's room on the Card again. The notice carries the kind
(`refund_failed`, `refunded_twice` or `refund_after_no`), the taf's agent and the call. tafs cloud alerts the
phones of the people who answer: "A refund Refunds sent failed at the payment processor. Its
room on the Card came back." or "A charge Refunds refunded was also refunded outside KIFF. Check
it before anything more is refunded." or "A refund Refunds sent, which you said didn't happen,
went through at the payment processor. Its room on the Card is taken again. Check the request
wasn't refunded twice." Tapping it opens the taf. Each phone hears it in its own
language. It sounds, and isn't Time Sensitive. No run waits on it, so it isn't handed to
kiff/agents. KIFF's resend of the same event tells nobody twice, and an agent that no taf runs
any more tells nobody.

**On Android** the push is a Firebase data message the phone builds its notification from:
`kind` (`alert` shows one, `answered` takes it away), the words, where tapping it goes
(`open`), the call or request it is about, and how loud it is (`level`). A door's alert
opens its taf (`open: "taf"` with `taf_id`, the taf's id in tafs cloud); the phone opens it
once the list has it, and a door's later alert for the same taf replaces the earlier one. It carries no
amount and no argument, as an iPhone's push doesn't. A phone whose Sound is off gets
`level: "quiet"`. Google refusing a token it no longer knows forgets that phone; any other
failure answers KIFF 502, so it sends the alert again. tafs cloud sends to Android only
where `FCM_PROJECT_ID` and `FCM_SECRET_ID` are set (the Firebase project's service-account
key in Secrets Manager); without them an Android phone's registration is refused (503).

**What an alert says.** KIFF's alert carries no request parameters, so the push says only
"A taf needs you" and what people call the tool, its title as KIFF sends it ("Draft an email waits
for your answer"), or "A call" when KIFF sends none: never the tool's name in KIFF, and never the
name its person signed, which can hold an account's. On an iPhone, the notification service extension reads
the hold from KIFF with the session the app keeps and fills in the taf, the amount and on
what, and when it lapses, in the account's time zone (`HoldNotification`). Whatever it
can't read leaves the push as sent. iOS's Show Previews setting applies as usual.

**Answering from the notification** (`AlertAnswers`): both need the device unlocked.
Refuse is signed and sent from the notification, with no Face ID: it only takes
authority away. Approve opens tafs on that hold, and is signed only once Face ID
confirms it there; the unlock that opened the app counts as that Face ID, for that one
answer.

Alerts are offered once, right after sign-in, before the first taf works
(`AlertsOfferSheet`); Needs you offers them again while they're off.

### Notifications

How loudly each notification reaches the owner is decided in tafs cloud as it's sent
(`runtime/src/cloud/levels.ts`):

| Level | For | How |
|---|---|---|
| interrupt | a hold waiting for the owner, a halt, a schedule whose runs keep failing to start | Time Sensitive: comes through a Focus |
| quiet | a task finished, a run that ended, a request answered | No sound or banner; the badge and the chat line update |
| later | anything not urgent while the owner is away | Nothing is pushed: it waits in Coach's chat, gathered into one "While you were away" message |

**A schedule whose runs keep failing to start** (`sweepFailingSchedules`, on the sweep). kiff/agents
keeps a schedule's `failing` when its runs fail before any turn (the model refusing them for want of
credits, say), and hands the same items to the next run, but it can't reach a phone. tafs cloud tells the
phones that answer holds, once for each run of failures, opening the taf:
- **a recurring schedule:** once two firings in a row failed, or one failed six hours ago with none working
  since. "Its last 2 scheduled runs couldn't start. It tries again at each scheduled time. Open it to see
  why." Not for one its owner turned off. A lone failure said after six hours is said once more when the next
  firing fails too (as two in a row), then nothing more for that run of failures. A check that couldn't read
  the app (`failing.outcome` is `failed_check`) says so in its own words, never that a run couldn't start:
  "Its scheduled check couldn't read the app 2 times in a row. …"
- **a run that stopped part-way with its work dropped** (kiff/agents' `failing.outcome` is
  `failed_unfinished`): at once, since the next run that works ends the run of failures, and even when
  that run of failures was already said as one that couldn't start. An app check's
  run failed or was cut short after it may have changed something, or three runs in a row didn't finish
  the same items, so kiff/agents doesn't hand them to another run. "Its scheduled run stopped part-way.
  What it was working on won't be tried again. Open it to see what it did."
  A later part-way stop in the same run of failures dropped other work, so it's said again, at most
  once in each six-hour window for that schedule, counted from the start of the run of failures.
- **a follow-up the taf set, or a one-time run:** at once, since it's off after its firing and its work
  won't run again by itself. "A follow-up it set for itself didn't run, and won't try again. Open it to
  see why." Not while it's still on (its owner moved it during the run), and never said again a month on.
- **nothing for a halted taf or account,** which tries nothing until it's resumed; it's said once it is.
- **nothing for our own outage:** a recurring schedule whose last counted run failed because the AI
  provider wasn't serving us (`code: "ai_unavailable"`) says nothing, and tries again at its next time. A
  failure of the taf's own later in the same run of failures is still said. A follow-up or a one-time run
  that didn't run for it is still said, since its work won't run again.

**A taf whose runs fail one after another** (`sweepHealth`, on the sweep). A taf that turns failing
([reliability.md](reliability.md#its-health)) is said once for that bad spell, to the same phones, opening
the taf: "Its last 3 runs failed. Open it to see why." Only what the alert above hasn't said already: a
run of failures at its schedule, and work a run dropped, are that alert's. One that recovers and fails
again is another spell, said again. At risk shows in the app and sends nothing. Runs started from the
taf's chat don't count toward this alert, since whoever asked saw them fail. Nothing is said while the
taf is halted or its schedule is off. The sweep reads a taf's runs only when its schedule has fired since
the last pass.

**Sound**, in Settings under **Notifications & haptics** (`NotificationSettingsView`), is
on by default and set for each device. Off, the phone says so when it registers
(`POST /v1/push` with `sound: false`), and tafs cloud sends every alert to that device
quietly (`silencing` in `push.ts`): it still arrives in Notification Center and Needs you,
with no sound, banner or Time Sensitive. **Haptics**, on the same screen, turns off the
app's taps on that device (`Haptics.enabled`).

## Halting

**Halt** takes all authority from one taf, or with none chosen from every taf, at once
(`HaltScreen`, `/v1/halt` and `/v1/tafs/{id}/halt`):

- It's one tap, no Face ID: it only takes authority away.
- tafs cloud halts it in KIFF and kiff/agents together, and every phone that answers
  hears it through a Focus. It reads **Halted** only once kiff/agents, KIFF's gateway and
  planque all hold it, **Halting…** until then.
- **Resume** is signed with Face ID in KIFF. KIFF keeps the halt; kiff/agents holds a copy, so
  that no run starts, and tafs cloud lifts the copy only by a resume that KIFF took a signature
  for, later than the halt's last press (`settlehalt.ts`). KIFF's server says so by itself
  (`POST /v1/kiff-halt`), so a resume holds with no app open; opening the halt settles it too.
  "Running" with no such resume lifts nothing: a halt pressed while KIFF didn't answer is brought
  to KIFF by the next person who opens it and may halt, and waits for the signature like any other.
  An account being deleted stays stopped whatever is resumed. What the taf was doing before the halt
  doesn't come back.
- **A message or Run now refused for a halt** answers 409 with `{code: "halted", halted: "account" | "taf",
  words}`: `halted` says what is halted, so the app offers that Resume on the refusal itself, and the words
  name no screen to resume from. When the account's halt can't be read, the words are the taf's and there's
  no `halted`, so no Resume is offered on a guess.
- "Halt all tafs" works from Siri and Shortcuts too (`HaltAllTafsIntent`), with the
  device unlocked. It says what happened, and when it can't finish it opens tafs on Halt
  all. Resume stays in the app.
- **Home's "Halt all" row** shows to someone who manages Cards while a taf runs, and
  whenever the account is halted or halting, with or without a taf: a halt outlives the
  tafs it was made over, and that row is where it is resumed from. On iPhone and iPad the
  account's halt is read with each refresh that finds no taf (`showsAccountHalt`).
- Halts and resumes show in Activity (`GET /v1/events`).

## Live updates

When something on the account changes, tafs cloud sends every phone of the account a silent push
(`tellChange` in `runtime/src/cloud/push.ts`), on APNs and FCM alike. It carries only `change` and
the taf's id (`taf_id`), never words, names or amounts:
- `taf`: a taf was made, changed (its version, where its results go, its schedule) or removed;
- `taf` too, for what ended or was added in a chat: a card was answered, approved, declined or put
  aside, on a phone or a computer, by its button or in words; a line came there that nobody wrote
  (how a task of Coach's ended, how a payment ended); a question that ran out was pressed;
- `halted` and `resumed`: a halt, of one taf or the account;
- `knock`: someone unpaired wrote to a door.

A held call and its answer already arrive this way (`hold_id`, `answered`). The phone reads again
what the kind names, with its own session, so a person who may not see the taf learns nothing from
the push. Coach's own id counts as a taf's here: on Android a `taf` change for it reads Coach's open
chat again, as a taf's open chat is read; the iPhone and iPad read only the list for it so far. The
same change is told at most once every few seconds. While the app is open it also reads
again when it comes to the front, which covers a push that came late or not at all. On Android a chat
that stands open also looks again by itself each minute while the app is in front, for a phone that
hears no live update (no push address, or alerts said no).

A computer has no push, so it asks. Each time that a phone would be told, by a silent push or by an alert, tafs cloud also
writes a mark (`runtime/src/cloud/changed.ts`): the account's in `tellChange`, in `phonesToTell`, where every alert of tafs
cloud's own takes its phones, and as an alert of KIFF's arrives; the person's own in `tellPersonsPhones`. It's written
before anything of the push, so an account with no phone has it, and two changes in a second move it twice.
`GET /v1/home/changed` gives a person both as one word. It says that something changed, and never what: no taf, no kind
and no time. The account's part moves for everybody on the account, also for a change to a taf that isn't shared
with them; all that they learn is to read their own Home again.

A chat is one person's, so what ends in it is told to that person's phones alone (`tellOwnChange` in
`runtime/src/cloud/handler.ts`), and each time: two cards that end in the same second are told twice.
The `taf_id` is the taf whose chat it is, which is Coach's own id for a card in Coach's chat. The app
reads that chat again and draws what stands. It is said once the card's end or the line is kept, so
that read has it. A question that ran out stands in the list of everybody who may see the taf, so all
of the account's phones hear of it. A card that runs out by itself sends nothing: it carries its own
end, and the app takes its buttons away then.

Coach isn't in Home's list, so on iPhone and iPad a `taf` or `taf_chat` naming Coach's own id reads
Coach's chat again where it has been read, and the dial of each change card waiting there: a card
answered on another device loses its buttons at once. The brief is asked with `can=ran_out`, as
Home is, so its last line counts the questions that ran out.
