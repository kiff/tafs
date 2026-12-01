# The app's screens: the bar, a taf's tabs and Setup

How the app is laid out for the person using it, on iPhone, iPad and Android. Every
line it shows about how a taf runs is tafs cloud's (`GET` and `PUT /v1/tafs/{id}/knob`,
`PUT …/results`, `…/follow-ups/{fid}`, `…/pause` and `…/resume`, in [api.md](api.md)).

## The bar

Five items, always in reach: **Account · Tafs · Needs you · Record · Coach**. On a
phone they run along the foot; on a tablet or in landscape they make a rail down the left,
with Coach at its bottom.

- **Account** holds the account's settings: alerts, time zone, people and groups,
  devices, signing out.
- **Tafs** lists your tafs.
- **Needs you** holds what waits for your answer, with its count.
- **Record** is everything your tafs did, asked or were refused.
- **Coach** is a filled button, not a tab: it opens Coach mode. It shows only to someone
  who may use Coach; for anyone else the bar has four items.

## Record

A row of chips filters it by taf: **All tafs**, then one chip per taf with its colour. It
combines with the filter by kind. Each entry starts with its taf ("Chargebacks · Refund
€120"), and each day's heading shows the money spent that day.

## A taf's four tabs

Each tab has one job.

- **Chat**: talk to the taf, or tell it to work differently. It works inside its Card
  either way.
- **Activity**: what it's waiting for from you (its Needs you items) at the top, then
  **Runs**: when it runs next, with **Run now** and **Pause** (or Resume), or for a taf that
  works from its chat, that no schedule runs it. Then what it did, day by day, filtered
  **All / Done / Held / Refused**. An entry opens the request step by step. The call's receipt opens from its Activity entry. Pages and filters
  come from cloud; recent runs open their request steps.
- **Card**: the Card itself, its limits, how they're counted, what it has used,
  **Changes to how it runs**, **Halt** and **Revoke**.
- **Setup**: how it runs, in sections:
  - **The job**, with **Improve in Coach**;
  - **Starts when** and **Results go to** (below), each opened with **Open**;
  - **Connected apps**, a ring of apps around the taf's plain letter tile, with a
    dashed + for another app (see [connect-apps.md](connect-apps.md));
  - **Workflow**, folded by default;
  - **What it remembers**, a summary with **See all**, and **Remove for good**.

## Setup › Starts when

- **Its schedule**: when it runs ("Every 4 hours, 9:00–17:00") and the next run in the
  account's time zone. **−** and **+** move it to the next choice tafs cloud offers. Under
  it, **If it is still working when the next start comes**: **Skip it** or **Run after**.
  A taf that works from its chat has no schedule. Its line on Home is tafs cloud's (`work.line`:
  "Works from its doors and its chat" for one with an open door); Android writes its own "Works from its
  chat" only where tafs cloud sends none (`KiffMapping.taf`, `MappingTest`). Its Runs panel draws the same line
  (`Taf.workLine`) in place of the app's "It works when you tell it, in its chat".
- **App events**: each event a connected app can wake it on, with its filter in words. One
  that needs you shows **Approve**: you approve its exact filters with Face ID, Touch ID or
  your fingerprint, and only then does the app start telling the taf. An approved one shows
  **Listening** and **Stop**.
- **Doors**: each [door](doors.md), open or closed, with **Edit**, then **Add a door…**.
- **Follow-ups it set itself**: each with its time and **Remove**.
- **Pause every start** at the bottom stops every schedule and follow-up, and the taf stays
  paused until **Resume every start**. If one couldn't be switched, it says so, and trying
  again finishes it.

A change to how it starts makes the taf's next version, shown as **not live** until you
make it live; where its Card changes, that asks for Face ID or your fingerprint. A change
never goes live by itself. Only someone who manages the taf can change Setup.

## Setup › Results go to

Where the taf's answers go. Each place is a switch. At least one of tafs' own places stays
on: the last of them can't be turned off, even while a place in a connected app is on.

- **From tafs**:
  - **Reply to the sender**: on the same thread, through the door it came in on;
  - **Alert our phones**: who was answered and through which door, never its words;
  - **Email me**: its answer to your email address.
- **In your connected apps**: each place by its name ("Notion · Support log"), then
  **Add a place from a connected app…**, which goes through Coach. The taf writes there
  itself, through KIFF, inside its Card.
- **Not sent**: a reply given up on after its tries shows **Send again**.

## Account › Alerts

Two examples at the top show what alerts look like on the lock screen: one with sound
("Chargebacks needs you · Dispute #4825 · €640 is over its limit") and one silent
("Refunds answered maria@… · By email"). Then:

- **Alerts on this phone** is a switch; Off unregisters only this phone. **Sound**
  controls a hold or a halt's sound.
- **What alerts you** is four switches while alerts are on, as tafs cloud sends it:
  - **A taf needs you** and **All your tafs halted**: with sound when Sound is on;
  - **A taf answered someone**: silent, from the tafs whose Results go to includes
    Alert our phones;
  - **A reply wasn't sent**: silent.

## Dark

Every screen follows the saved Light, Dark or System choice; System is the default. In dark, the ground is a warm near-black, and
green, amber and red are brighter. Secondary text keeps at least 4.5:1 contrast in both.

## Account and taf details

Account groups account details, people and apps, Plan, Alerts, Theme, Time zone,
export and Legal; Sign out is last, with one account per phone. Version includes the build. A bottom fade
shows when more content remains. Light, Dark and System apply immediately and
are saved on this device. Time zone offers a searchable cloud list, plus this
device's zone; changing it uses KIFF's signed setup call.

Alerts can be disabled for this phone without removing the account's alert
secret. The four alert-kind switches are phone-specific and checked by cloud
before delivery. The answered-kind link opens the taf's Results go to.

Activity loads server-filtered pages of 20, keeps pages per taf and view, and
refreshes the first page conditionally with its ETag. A changed snapshot restarts
paging. Its work previews three runs and pages recent runs on its secondary
screen. The upstream runs API currently exposes the latest 100 runs; older
history is not available through this view.

Connected apps shows a ring: a plain letter tile opens the job, app nodes show
cloud-provided names and action counts, and the dashed + opens Connect apps.
An active-step arc uses cloud state. Each app's draggable sheet shows actions,
Card limits, workflow steps and seven-day statistics; its statistics link to
filtered Activity. Managers can add actions through Coach or disconnect an app.
Workflow is folded by default, with the cloud's step count and app order. A step's words show under its title only when the cloud sends some.

An action's workflow reference is only its step numbers, since its title is already shown.
A zero-call Card says **Not allowed by this Card** when it refuses beyond its limit, or
**Needs your approval for every call** when it holds instead. Consecutive steps in one
app share one app name in the workflow summary; returning to it after another app remains
visible. When no numbered version is live, the version summary says **Runs its original
definition**, matching the definition the service runs.

A workflow is a saved recipe in its original order. A connection's tools are not a
recipe and their listing order is never presented as one; without a saved recipe,
Setup asks Coach to set the workflow. A custom taf's job uses its own summary or
owner notes, rather than the starter template's job description. No live definition
or account data is changed just by reading either view.

What it remembers previews the cloud's note count and newest note, limited to
two lines. See all opens full notes and Forget. Changes to how it runs is on
Card, with the cloud's live-version and earlier-version summary. Cards behind
the front Card are full faces with their own corners and shadow.

Coach opens from the right and Back restores the same taf and tab. Its
bar button on a taf keeps a conversation already about that taf, and starts one about
the new taf when opened from a different taf. Old thread reads and streams cannot replace
the newly selected conversation. Outside a taf it reopens the current conversation. Its
new-conversation button uses the square-and-pencil icon; previous conversations
remain in the adjacent menu. Both chats use one rounded composer, text above
the attach, mic and send row, growing to six lines. Avatars remain plain letter
tiles; Android now draws the same animated door rim as iOS, using cloud state.

When KIFF reports a persistent currency exception for a mismatch between work currency and its Card, Needs you
and Setup show the same cloud-composed question once per action/currency, with its attempt
history. Managers can open Coach for that taf with the proposed limit request; this does
not approve a Card or change its limits. Dismiss sends the exception's signed reject answer. Approve once is never offered. KIFF keeps each decision in the
Record and closes the exception when the Card gains the unit or a call is allowed.
Activity reads that same exception with each page and collapses only the matching
typed refusals from its open episode. Other decisions stay visible; Record retains
all of them. Each Activity page refreshes the panel independently of its history cursor;
exception changes do not discard older pages. If the panel cannot be read, Activity
still shows its decisions and the cloud's small notice instead of hiding the history.
Once KIFF confirms a dismissal, its question also clears from cached views immediately.

Halt names the connection in its status rows. A failed Halt or Resume, including a resume
that was not confirmed on the device, leaves its reason on that screen beside the control.
The app checks the session again after each awaited resume step, so an old session cannot
resume a different account after sign-out.
Resume stops an unresolved biometric confirmation after ten seconds, invalidates the
pending authentication, shows a retry message and frees the button. A late confirmation
cannot send Resume. iOS cannot observe when the system prompt became visible, so its
deadline covers the unresolved confirmation attempt, including a prompt that never opens.

