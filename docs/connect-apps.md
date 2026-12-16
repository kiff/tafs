# Connect apps

A guide for the person running tafs: what connecting an app means, what you approve, and
what a taf can then do with it. The code and routes behind each step are in
[coach.md](coach.md#connect-apps), [api.md](api.md#connect-apps), and the app pages
([iPhone and iPad](ios-app.md), [Android](android-app.md#connect-apps)).

## What Connect apps is

A taf works in your business's own apps: your email, your shop, your accounting, your CRM, your
helpdesk, your team chat, your sheets and documents. **Connect apps**, in Settings, is where
you give a taf one of them.

The list shows what tafs can connect. The apps you've connected come first, with any that
need you to sign in again at the top. Type to search by name. Apps fall into kinds, for
example:

- **email and calendar**, such as Gmail, Outlook and Google Calendar;
- **documents and sheets**, such as Notion, Google Sheets, Google Drive, Excel and OneDrive;
- **team chat**, such as Slack and Teams;
- **shops and payments**, such as Shopify;
- **accounting and invoicing**, such as QuickBooks, Zoho Books and Moneybird;
- **CRM and support**, such as Pipedrive, Intercom and Gorgias;
- **forms**, such as Typeform.

An app shows on the list only once tafs can sign you in to it, so everything you see can be
connected.

## How connecting works

1. **Pick the app**, then the taf it's for. A connection belongs to one taf.
2. **Approve on your phone.** The approval says what you're connecting, in words: "Connect
   Gmail for Refunds. Your sign-in to Gmail stays with the connection service; the taf never
   sees it." You approve with Face ID or Touch ID, or your fingerprint on Android. Nothing
   happens before you do.
3. **Sign in on the app's own page.** Your password goes to that app, never to tafs.
4. **Confirm.** The app comes back to tafs, and the connection is ready for that taf.

When the connection service already holds your sign-in at that app, there's no second sign-in
page: it answers that you're signed in, with a one-use code, and your phone confirms with it
and goes on to the app's tools. That's never a failure. In Coach's thread, a card you approve
again after it didn't go through shows only its last answer.

Only someone who manages Cards on the account can connect an app.

On Android, Connect opens one screen, **Connect <app>** ("Pick the taf, then sign in."):
- **For** lists the tafs tafs cloud says need the app (`needed_by`), with none picked, even
  when there's one.
- Then come the ways to connect, in tafs cloud's order (`routes`, the chosen one first: a
  sign-in before a key; the app reorders nothing). The first is **Sign in to <app>** (or
  **Use a key** under Key on a key route). The others are under **Other ways**, each named in
  the shared words ("<app>'s server", "Sign in to <app>", "<app> key"), with the route's own
  words for what it can do under its name.
- Each way says how it connects and who keeps it, in one line: "Sign-in · Composio holds it",
  "Key · tafs keeps it encrypted". The who is tafs cloud's `holder_words` as sent. When it
  names nobody, the line says how alone ("Sign-in", "Key"), and nothing of who keeps it.
- A Discover row's whole body opens the screen too, as its Connect does.
- Nothing starts until a taf is tapped, and each way starts on its own route.
- An app you've already connected also offers **Connect <app> for another taf** under its
  connections, which opens the same screen.
- "A new taf" under For waits until tafs cloud says how Coach is opened for it.


### Apps that use a key

Some apps don't have a sign-in page. They use a key or a token you create in the app.

- **In the tafs sheet:** for some apps, you type the key on the approval sheet itself, and
  give it with Face ID or your fingerprint. It goes once to the vault that keeps your
  connections, sealed. The phone signs only a hash of it, and neither the phone nor tafs
  keeps it.
- **On the connection service's page:** for others, the approval tells you that you'll
  enter your key or token on the connection service's page, which keeps it. The taf never
  sees it either way.

The approval's words always say which one it is.

## What a taf can do with a connection

A connection gives the taf the app's actions: read an order, refund a payment, file an
invoice, post in a channel, add a row to a sheet. Coach picks the actions the taf's job
needs, and you approve them.

**The Card still decides every action.** Each call the taf makes goes through KIFF first,
and is checked against the taf's Card: what it may do, how much per action and in total,
and until when. Within the Card, it goes ahead. Anything over a limit waits for you in Needs
you, and anything the Card refuses is refused, whatever the app would allow. Two tafs
connected to the same app each work inside their own Card.

### Why the app's consent screen lists broad access

When you sign in, the app's own screen may ask for wide access: all your orders, your whole
mailbox, the field settings. That's the app asking for what the connection could ever use,
so you don't have to reconnect each time a taf's job grows. It isn't what a taf may do.
What a taf does is decided action by action by its Card.

### Google Sheets: only the spreadsheets you pick

Google Sheets is the exception: its sign-in asks only for the files you use with tafs
(Google's `drive.file`), not all your spreadsheets.

1. **The pick.** After you sign in to Google, planque's page opens Google's own picker in the
   same sheet, showing spreadsheets only. Nothing is connected until you pick.
2. **Your Face ID names them.** Back in the app, Face ID asks "Let Google Sheets reach only:
   Budget, Leads", with exactly the spreadsheets you picked. That signature confirms the
   sign-in with those files and no others. Cancel it and nothing is connected.
3. **Every call names one of them.** A taf's read or new row must be on a spreadsheet you
   picked, or planque sends nothing to Google, whatever the Card allows.
4. **The connection's screen** says "Reaches only: …", by the spreadsheets' titles.
5. **Choose which files it reaches** changes them:
   - one Face ID opens planque's picker page (the app opens only planque's own page);
   - you pick, then close the page;
   - a second Face ID names exactly the new files and signs them.
   Until that second Face ID, the old files stay. If nothing was picked, nothing changes.

A Sheets connection made before this keeps its earlier sign-in and works as it did until you
connect Sheets again. The iPhone and Android have this, with the same steps and words; on Android
each Face ID is a fingerprint, and the fingerprint's approval key signs the request itself, so the
files signed are the ones sent (`PickedFilesTest`, `PickedFilesFlowTest`).

## App events: a taf that wakes on something in an app

A taf can start when something happens in a connected app: a new deal, a new ticket, a
message in a channel. Coach sets it up in the taf's
[Setup › Starts when](taf-screen.md#setup--starts-when), with the event's
filters, for example "deals in the Sales pipeline over €5,000".

Each event needs **your approval of those exact filters**, with Face ID or your fingerprint.
Until you approve, the event shows **Approve** there, and nothing wakes
the taf. Once you have, the taf wakes only on events that match what you approved, and the
same event never starts it twice.

## The Slack door, or an action in Slack

Slack can be two different things for a taf:

- **A [door](doors.md#slack):** messages in one channel reach the taf as work. People you
  pair give it work, and anyone else knocks for your answer. The taf answers in the thread.
- **An action:** the taf posts in Slack as part of its job, for example a daily summary in
  a channel, as a place in the taf's Setup › Results go to. It's a call through KIFF like any other,
  inside the taf's Card.

Both use the taf's Slack connection.

## Disconnecting

A taf's connections are on its **Card** tab: whose sign-in, which actions, and what
happened last. **Disconnect**, with Face ID or your fingerprint, takes the app's actions
away from that taf at once, and only that taf: it asks first, “Disconnect Stripe from Refunds?”, and other tafs'
connections to the app stay connected. New actions stop through that connection; an action already sent may still
finish. When no other taf uses the same sign-in, it also asks the app to revoke it; that part may finish later, on the
app's side. If the app signs you out on its side (a
changed password, an expired session), the taf says so and waits for you: **Sign in again**
shows the connection's approval first, planque's words for it as it is now, then asks for one approval, then the app's own
page. The approval signs only what that sheet showed: if the connection asks for more meanwhile, nothing is signed and the
sheet shows it again. (Android `startReconnect`; iPhone and iPad `AppModel.reconnectStart`, with the sheet wherever Sign in
again is: Connect apps, a connection's page, a taf's page and its connected app, an Activity row's next step, and a taf's own
Connect again.)

### An app's connections, taf by taf

In Connect apps, an app you've connected (“Connected ✓”) opens its connections, one section
per taf. The tafs with a connection that needs you come first: a sign-in still waiting, an app
that signed you out, or a last call that failed. Each row says whose account it is and how
it's doing, and “Also on Chargebacks' Card” when another taf's Card uses it. If you manage
the account's Cards, a row has **Sign in again** and **Disconnect**, or **Cancel** on a
sign-in that never came back. Disconnect also names any other taf whose Card draws on that
connection, which stops too (“Chargebacks stops too.”).

**Other connections** comes last: connections the app can't put under a taf you see. It
doesn't say the taf was removed, because it may be one you don't see.

When tafs cloud places the connections itself (`connections`, sent only with the phone's
signed grants read; [api.md](api.md)), Android takes its tafs as the sections, in its order and
under its names. tafs cloud sends only live connections, so one it leaves out that the
phone can place (a request still pending, a sign-in listed or ending) joins the taf tafs cloud
placed the same agent's other connections under, under tafs cloud's name for it, else the
taf you see it for, and a taf only the phone places gets its own section after tafs cloud's. The
tafs with a connection that needs you still come first. Only what neither can place is under
**Other connections**. Each row is still the phone's own read of that connection, so its actions are on
a connection the phone read itself: one that tafs cloud lists and the phone didn't read
isn't drawn. A row also says who keeps its sign-in or key, in tafs cloud's words
(`holder_words`: “tafs keeps it encrypted”, “Composio holds it”). Without `connections` (no
proof, or tafs cloud couldn't read the tafs), Android groups by its own list, as above. The
day a connection was made (`since`) isn't drawn until tafs cloud words it.

On iPhone and iPad, where tafs cloud places a connection under a taf (`connections`, sent only
with the device's signed grants read; [api.md](api.md)), its name for that taf heads the
section. A connection it doesn't place, such as a request nobody answered yet or a kept
sign-in, joins its taf's section under that same name, whichever comes first and even when the
device can't name the taf. Only a taf tafs cloud places nothing of goes by the device's name. So
a taf's connections are never split, and the ones that need you still come first. Each row also says who keeps its sign-in or key, in tafs
cloud's words (`holder_words`: “Composio holds it”, “tafs keeps it encrypted”), and nothing when
it names nobody.

On iPhone and iPad every Connect opens the app's **Connect** screen (`ConnectScreen`): an app's row, its Connect, and
**Connect <app> for another taf** under its connections. It reads **Pick the taf, then sign in.**, then **For**, the tafs
that need the app (`needed_by`), and nothing is picked, even when there's only one taf. A taf's own Connect apps picks that
taf already. tafs cloud's first route leads, since it ranks a sign-in before a key: **Sign in** with **Sign in to <app>**,
or **Key** with **Use a key** when there's no sign-in, or when the account already holds a key route. Then come **Other ways**:
each other route in tafs cloud's order, as the app's server, a sign-in through a provider, or the app's key (**Use a key**),
with its own subtitle. Each way's line says how it connects ("Sign-in" or "Key") and then who keeps it, in tafs cloud's words
(“Sign-in · Composio holds it”, “Key · tafs keeps it encrypted”). Every way waits for a taf, then starts on its own route
(`POST /v1/connect/apps/{route entry}`), asking first for the owner's login where that route takes one (`login`). Its
approval opens over the screen. A row whose only action is Ask Coach opens Coach from that button alone; its body opens
nothing. A route not set up yet isn't offered. With no taf that needs the app, the screen says to set one up and offers
Coach. Some parts aren't drawn until something backs them: **A new taf** waits until Coach can be opened with the app
named, “Every <app> tool” waits for the tools list, and there's no approval on another device because the phone approves
in place.

Every sign-in the account holds is under **Yours**, one no taf uses included: a sign-in Coach
made in a chat whose actions are still to choose (planque's `signed_in`) reads “Sign in ·
Signed in · Not used by any taf”, and a connected app no taf uses says “Not used by any taf”
too. It opens the same connections, where its row has **Remove unfinished connection** (or
**Disconnect**, once it has actions), so the owner can always end it. “Not used by any taf” is
said only when no live taf uses the app, one you can't see included; when tafs cloud can't
read the connections, nothing is said. tafs cloud also sends who uses it on its own (`used_by_words`), and Android draws that
alone as the row's grey line, since the status and its action are beside it. Only a taf you can't see uses it: it's sent
empty, and Android's grey line says how it connects and whose it is. A build before it, iPhone, iPad and the
Mac draw `line`, which stays whole.

### Connections from removed tafs

When you remove a taf for good, tafs cloud ends its connections with it, under the same
confirmation: every one only that taf used, whatever its state; one another taf uses stays.
The confirmation says which go and which stay before the fingerprint. If they couldn't be
ended, the result says so, and tafs tries again each time it refreshes. Neither phone
disconnects them itself (Android from 1.17.1; iOS `AppModel.removeTaf`).

Connections left by a taf that was removed earlier show under **From removed tafs**, with
that taf's name. **Clear these connections** ends the ones no live taf uses, after one
question (“Clear 2 connections from removed tafs?”) and one Face ID or fingerprint. A
connection another taf's Card still uses is kept, and says so (“Kept: Chargebacks' Card
uses it”). The line under them says how it went (“Cleared 1. Kept 1 for Chargebacks, whose
Card uses it.”). When tafs can't tell which ones are still used, there's no Clear.
When tafs couldn't read which tafs were removed, none are listed, and the app's connections say
so in tafs cloud's words (“Removed tafs couldn't be read just now, so none are offered to clear.
Try again later.”) where **From removed tafs** would be.

How the apps build these lists is in [api.md](api.md#connect-apps),
[ios-app.md](ios-app.md#connect-apps) and [android-app.md](android-app.md#connect-apps).

## When an app isn't on the list

Ask Coach: **Not listed? Ask Coach** in Connect apps, or tell Coach what you need. Coach can
connect some apps that aren't on the list, and tells you when one isn't available yet.
