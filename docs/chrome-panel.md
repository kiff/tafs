# The Chrome panel: watching a taf work (design)

**Status: design, not built.** tafs in Chrome should feel like an assistant working in the browser with a person beside
it. This page is the design the code follows. The extension's contract stays [chrome.md](chrome.md); KIFF's passkey part
is designed on its side, and linked here when it lands.

## Why Chrome

To give a taf a hand on the web without our own hosted browser. The taf works in the owner's own Chrome, in its own tabs,
only on the sites its connection lists.

## What the panel is

The panel is mainly for **watching a taf work**, with the person beside it. Coach is no longer its main chat.

- **The taf in this Chrome.**
  - The panel shows the tafs whose connections run in this Chrome. planque gives the list in the relay's `welcome`, and
    again when one is approved, ends or moves (a planque change).
  - With one taf, it opens on it. With several, a picker sits at the top, with the one at work first.
  - **Several tafs, several tabs: the panel follows the tab** (`panel.js` `follow`, `coachchat.js` `tafOfTab`). On a tab a
    taf is working in, the panel shows that taf's chat, and its run's card first; on any other tab, the person's own pick
    stays. A tab is a taf's by its run: each run carries the grant its steps came under, and the taf offered here is the one
    whose connection holds that grant (`tafsHere` keeps each taf's grants). Never by the taf's name: a run whose grant no
    taf here holds is no taf's. The panel listens only to its own window's tab changes, and the tab ids never leave Chrome.
  - **The tafs at work, at the top** ("Working in this Chrome", `tafsAtWork`): one button per taf with a live run, its
    name, an amber dot when one of its runs waits on the person, and a ring on the taf whose tab is in front. A click
    brings that taf's tab to the front, in its window (`go_to_run`, `Runner.goTo`), and does nothing else: no read, no act.
    Hidden when no taf works.
  - **The list is for display only, never authority.** What a step may do still comes only from the signed step and the
    connection's phone-signed sites. The extension never takes a site from the list as allowed.
- **Its work, live.** While it runs, the panel shows each step as it happens: opened, read, typed, clicked, held. The
  run's tab group ("tafs · {taf} is working", grey "· done" once it ends) sits beside the person's tabs, and **Show** brings the run's tab to the front. Pause and
  Stop stay.
- **Its chat.** The person talks to the taf below its work. It's the same taf chat as the phone's
  (`GET /v1/tafs/{id}/conversation`, `POST …/messages`), read on each event: the panel shown, a send, a step seen on the
  relay. Then it's read every 4 s while it works or for a minute after a send. Idle, it backs off from 60 s to 5 minutes, each
  wait jittered, and nothing is read while the panel is hidden.
- **Coach is a button:** "Set up a new taf for this site" opens **Coach's own view** (`showCoach`) on **a new conversation**,
  every time (`startFresh`). The taf's chat goes out of sight rather than staying underneath, and **← Back** returns to it.
  The runs stay below either view, since Pause, Stop and a hand-over are never hidden.
  - **The person's conversations are listed** (Previous conversations, newest first). A tap opens one, and the one on show
    is marked.
  - **Archive** takes one out of the list (`POST /v1/tafs/{coach}/chats/{session}/archive`). **Archived** lists those, with
    **Put back** (`…/unarchive`). Nothing is deleted, so the button never says Delete: an archived conversation is kept 30
    days, then deleted, as the privacy page says. Archiving gives nothing, so it isn't signed, as on the phone. Archiving
    the conversation on show starts a new one.
- **Remove this taf** says where a taf is removed: on the phone. tafs cloud takes a removal (`DELETE /v1/tafs/{id}`) only
  signed with the phone's approval key or a computer's passkey, and this Chrome has neither. The button removes nothing.

## A step handed to the person

A taf sometimes needs the person to do one thing in the page: fill in a card number, solve a check, click Send. It hands
it over and carries on after.

- **planque sends it as a step,** `op: "hand"`, signed like every step, with the taf's words ("Fill in the card number,
  then tap Done"). It may also name the field or button, by a `ref` that must be in the run's last read. Anything else
  refuses the step. Its sites are the connection's, so a hand-over on a page off them is refused, as any step is.
- **The taf's words are the taf's,** never KIFF's or the extension's: plain text, at most 280 characters, shown under "The
  taf says", never as a line the extension or KIFF would write.
- **The panel shows "Your turn"** with those words. **Show me** brings the run's tab to the front and only outlines the field
  or button. When it can't (the page changed, the field isn't on screen, or the taf named none), the card says so. The toolbar badge says the taf waits.
- **The extension never acts for the person here.** It types nothing, clicks nothing and fills nothing, and it
  keeps no sign-in: at a sign-in page, signing in is the person's own hand-over.
- **A hand-over isn't an ordinary step.** planque waits for a step's signed result inside one call, far shorter than a
  person needs to find a card and type it. So the hand-over is answered at once as **handed**, and the run waits. The
  person's **Done** or **Not now** comes back later as its own signed result. planque keeps that result until the taf asks
  for it, as it keeps a late result today. The taf decides what to do if none comes.
- **Done reads the page back to the taf, without what the person typed.** The read after a hand-over leaves out the
  **values** of every field the person filled: any input, select or editable, not only those a pattern would mask. The taf
  learns only that each is filled. A card number or a one-time code never reaches the taf, KIFF or planque, even masked.
  **Not now** answers the hand-over as declined.
- **A checkout can be handed over in the owner's Chrome, and the person pays.** The taf never presses Pay (`payment_step`)
  and never sees what's typed. planque's hosted browser never hands over a page that takes a payment.
- **The checkout card** (0.2.32): on a page that takes a payment, "Your turn" shows, above the taf's words, the shop's
  host, the total in the page's currency and its first lines (at most 5, then "and N more"), all read by the extension
  from the page itself, never from the taf, so a taf that says "€12" on a €49 checkout is contradicted on screen. With no
  single total read, it says to check the total on the page. The run's tab comes forward once when such a hand-over
  arrives; elsewhere it stays where it is.
- **What the page says after Done** (0.2.32): Done's answer carries `page_says`, either `order_confirmed` (a page that takes
  no payment thanks for the order, confirms it or gives its number, or sits at a confirmation address) or `not_seen`. It's
  the page's own claim, which a page can fake: the taf words it as "the shop's page says the order is placed", and it is
  never a purchase or a spend against a Card. A hand-over that began on a paying page keeps Done to its facts while the tab
  is at that address, and says `not_seen`.
- **On a page that takes a payment, Done answers its facts only** (a checkout read, a payment frame, or a card field on the
  page itself, which a checkout showing no single total still has; or a hand-over that began on one of those): the address, the title, and the checkout's lines,
  total and currency as the extension read them, with no text, fields or controls (`checkout_only`). A card preview can
  redraw what the person typed (the expiry, the security code) as the page's own text, so none of the text goes.
- **After a Done that answered facts only, every page the run returns stays so while the tab is at that address:** a read (or the read that ends an act) answers
  `checkout_only`, and a structured read, a find or a look answers `payment_page`, whatever the page looks like now (a
  card preview may stay after its field is gone). An open, or a read that worked of another address (the shop's
  confirmation), ends it; a read that fails keeps it. A Done whose read failed, on a hand-over begun on a page taking a
  payment, starts it all the same.
- **While a step is handed to the person, the run reads and does nothing on its own:** a read, a find, a look, an act or
  an open answers `hand_open` until Done, Not now or the 30 minutes. A new hand-over (which ends the open one) and close
  still go.
- A hand-over never approves anything held. A held step is still a card (below).

## Approving in the panel

Cards that wait for the owner (a held step, Coach's), drawn in KIFF's own words, are **approved in the panel with the
computer's Touch ID, Face ID or Windows Hello. The phone isn't needed.**

**This route is off by default.** It turns on only once the two gates below are answered: the test on real hardware, and the
product decision. Until then the panel works fully without it. Watching, the hand-over and the chat are all there, and its
cards say to approve on the phone.

- **The route:** an extension's own origin can't use a kiff.dev passkey. So **Approve** opens **KIFF's own approval
  page** (kiff.dev, as a sign-in's approval page) in a small popup window, for that one held call.
  - **The window shows only what KIFF built.** Its URL carries only the held call's id. The page draws KIFF's own words for
    it, and the extension passes no text. It's a popup window with its address bar, so the person sees `kiff.dev`.
  - The page asks for the computer's kiff.dev passkey with user verification required, over that call's exact message
    ([computer-passkeys.md](computer-passkeys.md), "What a passkey approval carries").
  - KIFF checks the assertion and approves. The window closes, and the panel reads the card again.
- **Refuse stays unsigned,** in the panel, as on the phone: refusing only takes power away.
- **Which passkey:** the computer's own kiff.dev passkey, never a synced one (backup eligible or backed up is refused, as
  today). A computer without one gets the phone route.
- **Gate 1, a test on real hardware, before any code turns the route on.** Chrome's passkeys on a Mac are mostly saved to
  Google Password Manager or iCloud Keychain, which sync, so their backup-eligible flag is set and today's rule would refuse
  them. Windows Hello's and a Secure Enclave key usually aren't synced. The test:
  - on a Mac with Touch ID and on Windows with Hello, register a kiff.dev passkey in Chrome;
  - read its backup-eligible and backup-state flags.

  If the Mac's are synced, the Mac route needs a decision. Either KIFF accepts a synced passkey for this route alone, or the
  Mac approves with the tafs Mac app's own approval key, or a Mac uses the phone.

### Never a password alone

The rule: a biometric (Touch ID, Face ID, a Windows Hello face or fingerprint) or a device-bound unlock, never a
computer's password alone.

**What the browser can and can't tell.**
- A WebAuthn assertion says only that the person was verified (`UV`), not how. The same flag comes from Touch ID, Windows
  Hello's PIN and a Mac password fallback.
- So the rule is kept by **which computers are offered the panel route**, not by reading the assertion:
  - **A Mac with Touch ID:** offered. Chrome's macOS passkeys use Touch ID. **Open question:** Chrome can fall back to the
    Mac's password after failed Touch ID tries, and the page can't see that.
  - **A Mac without Touch ID:** phone route only. There, Chrome's passkey would ask for the password.
  - **Windows with Windows Hello:** offered. Hello's PIN is bound to that computer's TPM, not a password. **Open
    question:** whether the owner counts Hello's PIN as allowed.
  - **Linux, and anything else:** phone route only.
- **How the panel tells which computer it's on:** the KIFF device record of the computer's passkey says what made it.
  The tafs desktop app knows whether Touch ID or Windows Hello biometrics are enrolled, and can mark it at pairing.
  Without that mark, it's the phone route.

## Open questions

1. **Gate 2, a product decision:** a Touch ID Mac whose Chrome falls back to the password after failed tries, and Windows Hello's PIN: allowed,
   or phone route?
2. **KIFF:** the approval page's route for one held call; how a computer's passkey is registered for a Chrome
   with no tafs desktop app; and where the "biometric" mark lives on the device record.
3. **planque:** the hand-over's own result, kept until read. Its step and result shapes, and how long it's kept, are planque's
   to design, along with the tool the taf asks it with.
4. **Gate 1's test:** a Mac with Touch ID and a Windows PC with Hello, each registering a kiff.dev passkey in Chrome.

## At 10,000 users

- **The panel:** reads on events. Idle, it falls back to one read every 60 s, backing off to every 5 minutes, jittered:
  under 1 read a minute per open idle panel, and none while hidden. Its list of tafs is pushed by planque, never polled.
- **A hand-over:** one step, like any other.
- **An approval:** one page load and one assertion, as a sign-in's approval.

Nothing new runs on idle.
