package bot.tafs.app.views

import bot.tafs.app.design.tapping
import bot.tafs.app.model.Words
import bot.tafs.app.drive.confirms
import bot.tafs.app.drive.DriveAlert
import bot.tafs.app.model.Chat
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import bot.tafs.app.design.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import bot.tafs.app.R
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.design.Eyebrow
import bot.tafs.app.design.MarkdownText
import bot.tafs.app.design.OutlineButton
import bot.tafs.app.drive.DriveMenu
import bot.tafs.app.design.Panel
import bot.tafs.app.design.Segmented
import bot.tafs.app.design.StateChip
import bot.tafs.app.design.TafAvatar
import bot.tafs.app.design.Theme
import bot.tafs.app.design.scaled
import bot.tafs.app.model.Answer
import bot.tafs.app.model.AppRoute
import bot.tafs.app.model.HeldCall
import bot.tafs.app.model.MemoryNote
import bot.tafs.app.model.RunReport
import bot.tafs.app.model.ChatMessage
import bot.tafs.app.model.ReportResult
import bot.tafs.app.model.Taf
import bot.tafs.app.model.TafCard
import bot.tafs.app.model.TafState
import bot.tafs.app.model.shortTime
import kotlinx.coroutines.launch

/**
 * Chat first: talking to a taf is the main thing. Each tab has one job: Activity, what it did and what waits for you; Card, only
 * what's on its Card; Setup, how it runs.
 */
private enum class Section {
  Chat, Activity, Card, Setup;

  val title: String get() = when (this) {
    Chat -> Words.Taf.Section.chat
    Activity -> Words.Taf.Section.activity
    Card -> Words.Taf.Section.card
    Setup -> Words.Taf.Section.setup
  }
}

/** What the screen asks of the model: its changes, so the screen holds no state of the app's. */
class TafActions(
  val answer: suspend (HeldCall, Answer) -> Unit,
  val togglePause: (String) -> Unit,
  val revoke: (String) -> Unit,
  val loadMemory: (String) -> Unit,
  val forget: (MemoryNote, String) -> Unit,
  val loadChat: suspend (String) -> Unit,
  /** Sends a message: its words, the chat, whether the tray's files go with it (Send), and what to do with words that didn't go. */
  val sendChat: (String, String, Boolean, (String) -> Unit) -> Unit,
  val issuer: String,
  val doors: DoorActions,
  /** What Coach's cards ask of the model: answers, and approvals. */
  val coach: CoachActions,
  /** The taf's connections, read from planque, and ending one. */
  val connections: ConnectionActions,
  /** Stops what the taf is doing in its chat. */
  val stopChat: suspend (String) -> Unit = {},
  /** A message that wasn't sent: Retry sends it once; Edit gives its words back for the box, or null when it went already. */
  val retryUnsent: (String, ChatMessage) -> Unit = { _, _ -> },
  /** Try again under a failed run's line (tafs cloud's `retry`): its message, once, as a new one; not sent, the words go back. */
  val retryFailed: (String, (String) -> Unit) -> Unit = { _, _ -> },
  val editUnsent: (String, ChatMessage) -> String? = { _, _ -> null },
  /** Deletes a message that wasn't sent, for good. */
  val deleteUnsent: (String, ChatMessage) -> Unit = { _, _ -> },
  /** Resumes a halt (the account's with null), behind the owner's confirmation: a message refused for it offers this. */
  val resumeHalt: suspend (String?) -> Boolean = { false },
  /** Photos and files on a message (docs/attachments.md). */
  val files: FileActions = FileActions(),
  /** Runs it now, outside its schedule (tafs cloud). */
  val runNow: suspend (String) -> Unit = {},
  /** Reads its latest run and report. */
  val loadReport: suspend (String) -> Unit = {},
  /** What the owner wrote in a chat and hasn't sent, kept by the app: the chat, and its words. */
  val setDraft: (String, String) -> Unit = { _, _ -> },
  /** Reads where its work stands (docs/reliability.md), and sends a delivery again by its run and place. */
  val loadWork: suspend (String) -> Unit = {},
  /** Reads what it may do by its Cards in force, in KIFF's words, for its Card tab. */
  val loadCardInForce: suspend (String) -> Unit = {},
  /** Reads what it made (its items): the first page, or with true the next. */
  val loadItems: suspend (String, Boolean) -> Unit = { _, _ -> },
  /**
   * One page of an Activity section (taf, kind, cursor): none where tafs cloud serves no sections yet, which is everywhere today
   * (the app doesn't ask until the route is served), so Activity draws the case list as its record.
   */
  val loadSection: suspend (String, String, String?) -> bot.tafs.app.kiff.SectionRead = { _, _, _ -> bot.tafs.app.kiff.SectionRead() },
  val sendAgain: suspend (String, String, String) -> Unit = { _, _, _ -> },
  /** Opens Coach about a taf with tafs cloud's words in the message box (taf, words). */
  val askCoachAbout: (String, String) -> Unit = { _, _ -> },
  /** Plan & usage, from a health fix that asks for credits, or a chat refused for no plan. */
  val openPlan: () -> Unit = {},
  /** An open chat's own look (taf), each [OPEN_CHAT_LOOK_MS] while it's open: what a live update would have brought. */
  val lookAgain: suspend (String) -> Unit = {},
  /** Talking to a taf (docs/voice.md): consent A and a call; none where calls aren't drawn. */
  val voice: bot.tafs.app.app.VoiceCalls? = null,
  /** Watching a run in planque's hosted browser (Coach step 4b); none where the watch isn't drawn. */
  val runWatch: RunWatchActions? = null,
  /** Puts away a chat's Choose a plan prompt (Not now). */
  val dismissPlanPrompt: (String) -> Unit = {},
  /** Sets how long a case may wait, in whole hours, or clears it (null). */
  val setPromise: suspend (String, Int?) -> Unit = { _, _ -> },
  /** Opens a request step by step (taf, run). */
  val openRequest: suspend (String, String) -> Unit = { _, _ -> },
  /** Pauses or resumes its schedule. */
  val setPaused: suspend (String, Boolean) -> Unit = { _, _ -> },
  /** Removes it for good, after one confirmation: what to tell the owner, null when nothing was done. */
  val remove: suspend (String) -> String? = { null },
  /** The taf's own Connect again: signs in again the connection tafs cloud names on its Setup page (`connect_again`). */
  val connectAgain: (String) -> Unit = {},
  /** tafs cloud's words for what removing it takes with it; null when it sends none. */
  val removalWords: suspend (String) -> String? = { null },
  /** Reports an answer Coach or the taf wrote: the chat, the answer, a reason and an optional note. */
  val report: suspend (String, ChatMessage, String, String?) -> ReportResult = { _, _, _, _ -> ReportResult.NotSent("") },
  /** Where its results go, of tafs' own places (taf, places). */
  val setResults: suspend (String, List<String>) -> Unit = { _, _ -> },
  val loadSetup: suspend (String) -> Unit = {},
  val loadActivity: suspend (String, String, Boolean, String) -> Unit = { _, _, _, _ -> },
  val loadRuns: suspend (String, Boolean, Boolean) -> Unit = { _, _, _ -> },
  val loadAllMemory: (String) -> Unit = {},
  /** Its versions, read for the head's version line ("Version 2 · live ›"). */
  val loadVersions: suspend (String) -> Unit = {},
  /** Answers a card in the taf's own chat, the loop card's Read on or Stop here (taf, type, card, answer). */
  val answerCard: (String, String, String, String) -> Unit = { _, _, _, _ -> },
  /** The screen a route asked for (AppModel.open) is on screen: the request is taken. */
  val routeTaken: () -> Unit = {},
  /** The taf's page has left: a request for it that nothing took is dropped. */
  val routeLeft: (String) -> Unit = {},
  /** Questions that ran out ([AppModel.ranOut]): each drawn in its taf's chat. */
  val ranOut: kotlinx.coroutines.flow.StateFlow<List<bot.tafs.app.kiff.RanOut>>? = null,
  val ranOutErrors: kotlinx.coroutines.flow.StateFlow<Map<String, String>>? = null,
  /** Do it now (true) or Leave it on one ([AppModel.pressRanOut]). */
  val pressRanOut: suspend (bot.tafs.app.kiff.RanOut, Boolean) -> Boolean = { _, _ -> false },
  /** No internet ([AppModel.offline]): the chat says so above its box. */
  val offline: kotlinx.coroutines.flow.StateFlow<Boolean>? = null,
  /** What waits for the internet ([AppModel.waiting]), each in the chat it was written in. */
  val waiting: kotlinx.coroutines.flow.StateFlow<List<bot.tafs.app.app.AppModel.Waiting>>? = null,
  /** Don't send, under one that waits ([AppModel.dontSend]). */
  val dontSend: (bot.tafs.app.app.AppModel.Waiting) -> Unit = {},
)

@Composable
fun TafDetailView(
  tafId: String,
  state: AppState,
  actions: TafActions,
  onBack: () -> Unit,
  onHalt: (String) -> Unit,
  onUsage: (String) -> Unit,
  onVersions: (String) -> Unit,
  people: PeopleActions? = null,
  /** Connect apps, from Setup's "Connect an app…". */
  onConnectApps: () -> Unit = {},
  /** Back to the list; not shown beside it, on a tablet. */
  showBack: Boolean = true,
  /** Open on Activity, once: a case or a run from the running list opened the taf. */
  openActivity: Boolean = false,
  onActivityOpened: () -> Unit = {},
  /** Open on Setup, once: a knock (from Needs you or a door's alert) opened the taf, and it's answered at the door there. */
  openSetup: Boolean = false,
  onSetupOpened: () -> Unit = {},
  /** Opens on Chat whatever section was last kept (a taf's question in Needs you): its question waits there. */
  openChat: Boolean = false,
  onChatOpened: () -> Unit = {},
  /** Remove for good was tapped: what's open stays on this taf, even where it's shown only as the list's first. */
  onRemoving: (String) -> Unit = {},
  modifier: Modifier = Modifier,
) {
  val taf = state.taf(tafId)
  DisposableEffect(tafId) { onDispose { actions.routeLeft(tafId) } }
  // What removing it did, with the taf's name: shown once it's done, even when the taf is gone from Home by then.
  var removal by rememberSaveable { mutableStateOf<String?>(null) }
  var removedName by rememberSaveable { mutableStateOf("") }
  // What sits above the tabs folds away while the page scrolls down, and comes back on the way up, so the chat has the screen.
  var folded by remember { mutableStateOf(false) }
  val folding = remember {
    object : androidx.compose.ui.input.nestedscroll.NestedScrollConnection {
      override fun onPreScroll(available: androidx.compose.ui.geometry.Offset, source: androidx.compose.ui.input.nestedscroll.NestedScrollSource): androidx.compose.ui.geometry.Offset {
        if (available.y < -4f) folded = true else if (available.y > 4f) folded = false
        return androidx.compose.ui.geometry.Offset.Zero
      }
    }
  }
  Column(modifier.fillMaxSize().statusBarsPadding()) {
    if (taf == null) {
      if (showBack) BackBar(onBack)
      Text(Words.Taf.gone, style = scaled(15, color = Theme.dim), modifier = Modifier.padding(16.dp))
      removal?.let { RemovalAlert(removedName, it) { removal = null } }
      return@Column
    }
    val canChat = state.canChat(taf.id)
    val sections = Section.entries.filter { it != Section.Chat || canChat }
    var section by rememberSaveable { mutableStateOf(sections.first()) }
    LaunchedEffect(openActivity) {
      if (openActivity) {
        section = Section.Activity
        onActivityOpened()
      }
    }
    LaunchedEffect(openSetup) {
      if (openSetup) {
        section = Section.Setup
        onSetupOpened()
      }
    }
    // A question from Needs you opens Chat, never the section kept from the last visit.
    LaunchedEffect(openChat) {
      if (openChat) {
        if (canChat) section = Section.Chat
        onChatOpened()
      }
    }
    // A screen asked for by its route (AppModel.open): its section here; a sheet on it (Starts when, Results go to, the workflow,
    // the memory signed in, Share) opens itself and takes the request.
    LaunchedEffect(state.requestedRoute) {
      val (route, values) = state.requestedRoute ?: return@LaunchedEffect
      if (values["taf"] != taf.id) return@LaunchedEffect
      val signedIn = state.mode == Mode.kiff && taf.cloudId != null
      when (route) {
        AppRoute.Taf -> { section = sections.first(); actions.routeTaken() }
        AppRoute.TafActivity -> { section = Section.Activity; actions.routeTaken() }
        AppRoute.TafCard, AppRoute.TafHalt -> { section = Section.Card; actions.routeTaken() }
        AppRoute.TafSetup, AppRoute.TafSetupVersions -> { section = Section.Setup; actions.routeTaken() }
        AppRoute.TafMemory -> { section = Section.Setup; if (!signedIn) actions.routeTaken() }
        AppRoute.TafSetupStartsWhen, AppRoute.TafSetupResultsGoTo, AppRoute.TafWorkflow -> section = Section.Setup
        // Share is on the page only where ShareLine is drawn; elsewhere nothing would take it.
        AppRoute.TafShare -> { folded = false; if (people == null || taf.cloudId == null) actions.routeTaken() }
        // The account's screens and the tabs, which the root opens.
        AppRoute.Tafs, AppRoute.NeedsYou, AppRoute.Record, AppRoute.Calendar, AppRoute.Coach, AppRoute.HaltAll, AppRoute.Account,
        AppRoute.AccountPeople, AppRoute.AccountDevices, AppRoute.AccountApps, AppRoute.AccountUsage, AppRoute.AccountUsageRequests,
        AppRoute.AccountAlerts, AppRoute.AccountTimeZone, AppRoute.AccountLanguage, AppRoute.AccountTheme, AppRoute.AccountVoice,
        AppRoute.AccountDelete -> Unit
      }
    }
    var activitySelection by rememberSaveable(taf.id) { mutableStateOf("") }
    // tafs cloud's setup words a connection's state ("Connected"); planque's state is read on its own. Read the setup again
    // whenever planque's state for one of the taf's connections changes, so the two never disagree on screen.
    val grantsNow = bot.tafs.app.model.ConnectionWords.setupKey(taf.id, state.grants)
    if (state.mode == Mode.kiff && taf.cloudId != null) LaunchedEffect(taf.id, grantsNow) { actions.loadSetup(taf.id) }
    var frontCard by rememberSaveable { mutableStateOf<String?>(null) }
    var confirmRevoke by rememberSaveable { mutableStateOf(false) }
    // The taf Remove for good was asked for, by its id when the dialog opened: the dialog removes that taf and no other.
    var removeAsked by rememberSaveable { mutableStateOf<String?>(null) }
    // What goes with it, in tafs cloud's words: read before the question opens, so its text never changes under a tap.
    var removalGoes by rememberSaveable { mutableStateOf<String?>(null) }
    val removeScope = rememberCoroutineScope()
    // Remove for good reads tafs cloud's words before its confirmation opens: a tap meanwhile takes nothing more, and the button
    // reads as working until the confirmation is up (the owner tapped it twice on Android 97).
    var removeOpening by remember { mutableStateOf(false) }
    val cards = taf.shownCards
    // A wide screen in landscape (as iOS on an iPad): beside the chat or the activity, a second column with the call waiting for
    // the owner and the Cards, when the chat keeps at least a phone's width beside it.
    val config = androidx.compose.ui.platform.LocalConfiguration.current
    val pageWidth = config.screenWidthDp - (if (showBack) 0 else 361)
    val side = config.orientation == android.content.res.Configuration.ORIENTATION_LANDSCAPE &&
      section != Section.Card && section != Section.Setup && pageWidth - SIDE_WIDTH - 32 >= CHAT_AT_LEAST

    // Starts when or Results go to, beside a tablet's sidebar: in the page's place, as the iPad pushes them; Back returns to Setup.
    var setupPage by rememberSaveable(taf.id) { mutableStateOf<SetupPage?>(null) }
    val knob = state.knobs[taf.id]
    if (!showBack && knob != null) when (setupPage) {
      SetupPage.StartsWhen -> { StartsWhenSheet(taf, knob, state, actions, pushed = true) { setupPage = null }; return@Column }
      SetupPage.ResultsGoTo -> { ResultsSheet(taf, knob, state, actions, pushed = true) { setupPage = null }; return@Column }
      null -> Unit
    }

    Header(taf, if (showBack) onBack else null)
    Column(Modifier.padding(start = 12.dp, end = 12.dp, bottom = 4.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
      // One line: Files first (its one way into its files, for anyone with Files), then its live version, opening Versions, for
      // whoever manages it on KIFF (as the iPad's head): "Files · Version 5 · live". It folds with the page.
      val manages = state.mode == Mode.kiff && taf.cloudId != null && state.manages(taf.id)
      val withFiles = LocalFiles.current != null && taf.cloudId != null
      if (manages) LaunchedEffect(taf.id) { actions.loadVersions(taf.id) }
      if (manages || withFiles) {
        androidx.compose.animation.AnimatedVisibility(visible = !folded) {
          Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            TafFilesEntry(taf.cloudId)
            if (manages && withFiles) Text("\u00b7", style = scaled(13, FontWeight.SemiBold, Theme.dim))
            if (manages) VersionLine(state.versions[taf.id]?.firstOrNull { it.live }?.n) { onVersions(taf.id) }
          }
        }
      }
      // Who it's shared with, and Share: the taf's manager's to see. It folds with the page.
      if (people != null && taf.cloudId != null) {
        androidx.compose.animation.AnimatedVisibility(visible = !folded) { ShareLine(taf.id, state, people, routeTaken = actions.routeTaken) }
      }
      Segmented(sections, section, { it.title }) { section = it }
      // The Cards are one line above the chat and the activity; it opens the Card tab (kiff/tafs#211), and folds with the page.
      if (section != Section.Card && !side) {
        (cards.firstOrNull { it.id == frontCard } ?: cards.firstOrNull())?.let {
          androidx.compose.animation.AnimatedVisibility(visible = !folded) {
            CardBar(it, cards.size, Theme.tafColor(taf.colorIndex), taf.card.revoked) { section = Section.Card }
          }
        }
      }
    }

    Row(Modifier.weight(1f).nestedScroll(folding)) {
    Column(Modifier.weight(1f).fillMaxHeight()) {
    if (section == Section.Chat) {
      // The thread scrolls on its own, with the field under it.
      TafChatView(taf.id, state, actions, Modifier.weight(1f))
    } else if (section == Section.Activity && state.mode == Mode.kiff && taf.cloudId != null) {
      TafActivityList(
        taf, state, actions, activitySelection, { activitySelection = "" }, Modifier.weight(1f), onConnectApps = onConnectApps,
        onOpenChat = { if (canChat) section = Section.Chat }, onOpenDoor = { section = Section.Setup },
      )
    } else {
      Column(
        Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 12.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
      ) {
        when (section) {
          Section.Activity -> Activity(taf, state, actions)
          Section.Card -> {
            // Only what's on its Card: the Card, its limits and how they're counted, its usage, Halt and Revoke.
            val managesHere = state.mode == Mode.kiff && taf.cloudId != null && state.manages(taf.id)
            // The clock its limits' days and its times are in, in tafs cloud's words: above the Card, as the iPad's.
            taf.timeZoneWords?.let { Text(it, style = scaled(13, color = Theme.soft), modifier = Modifier.padding(horizontal = 4.dp)) }
            taf.scheduleTimeZoneWords?.let { Text(it, style = scaled(13, color = Theme.amberText), modifier = Modifier.padding(horizontal = 4.dp)) }
            // As KIFF says it of the Cards in force; the sample's, a revoked taf's, and where KIFF has nothing of it to draw, as before.
            // Only where the app keeps KIFF's answers: with nothing to keep them in, nothing could end the wait.
            val cardsInForce = LocalCardsInForce.current.orEmpty()
            val asks = LocalCardsInForce.current != null && state.mode == Mode.kiff && taf.cloudId != null && taf.state != TafState.revoked
            if (asks) LaunchedEffect(taf.id, taf.kiffCards) { actions.loadCardInForce(taf.id) }
            val inForce = if (asks) cardsInForce[taf.id] else null
            if (inForce != null && !inForce.failed) CardInForceTab(taf, state, actions, inForce, manages = managesHere)
            else if (asks && taf.id !in cardsInForce) CircularProgressIndicator(Modifier.size(24.dp).testTag(CARD_READING), color = Theme.amber, strokeWidth = 2.dp)
            else {
              // A first read that failed is said, and the Cards this phone keeps stand under it as before.
              if (inForce?.failed == true) {
                val retry = rememberCoroutineScope()
                CardInForceUnread { retry.launch { actions.loadCardInForce(taf.id) } }
              }
              CardTab(taf, state.issuer(taf), actions, frontCard, { frontCard = it }, manages = managesHere)
            }
            // Halting is a job of its own: its row opens its screen. Its usage is the account's Usage, with this taf's count.
            // Only what this person manages, as KIFF says: a Viewer sees no Halt, refused only once tapped.
            // In the iPad's order: Halt, Changes to how it runs, Usage, then Revoke last.
            if (state.canHalt(taf.id) && state.manages(taf.id) && taf.state != TafState.revoked) HaltRow(taf.id, state.haltOf(taf.id), { onHalt(taf.id) })
            if (state.canHalt(taf.id) && state.manages(taf.id)) {
              val version = state.tafSetups[taf.id]?.versions
              VersionsRow({ onVersions(taf.id) }, title = version?.title ?: Words.Version.changesRow, summary = version?.summary)
            }
            if (state.canHalt(taf.id)) UsageRow { onUsage(taf.id) }
            RevokeRow(taf, managesHere, onRevoke = { confirmRevoke = true })
          }
          Section.Setup -> {
            // How it runs; removing it for good (its Cards revoked, its schedule, chats, run reports, memory and key deleted, its
            // name freed) is its last row.
            val managesHere = state.mode == Mode.kiff && taf.cloudId != null && state.manages(taf.id)
            SetupTab(taf, state, actions, onVersions = { onVersions(taf.id) }, onConnectApps = onConnectApps, onRemove = if (managesHere) ({
              if (!removeOpening) {
                removeOpening = true
                onRemoving(taf.id)
                removeScope.launch { try { removalGoes = actions.removalWords(taf.id); removeAsked = taf.id } finally { removeOpening = false } }
              }
            }) else null, removeOpening = removeOpening, onActivity = { activitySelection = it; section = Section.Activity },
              onOpenPage = if (!showBack) ({ setupPage = it }) else null)
          }
          Section.Chat -> Unit
        }
      }
    }
    }
    if (side) {
      Box(Modifier.width(1.dp).fillMaxHeight().background(Theme.line))
      SideColumn(taf, state, actions, frontCard, { frontCard = it }) { section = Section.Card }
    }
    }

    if (confirmRevoke) {
      DriveAlert(
        onDismissRequest = { confirmRevoke = false },
        title = { Text(Words.Taf.revokeTitle(taf.name)) },
        text = { Text(Words.Taf.revokeBody) },
        confirmButton = {
          TextButton({ confirmRevoke = false; actions.revoke(taf.id) }, modifier = Modifier.confirms()) { Text(Words.Taf.revokeAndStop, color = Theme.no) }
        },
        dismissButton = { TextButton({ confirmRevoke = false }) { Text(Words.Common.cancel, color = Theme.soft) } },
        containerColor = Theme.panel,
      )
    }
    removeAsked?.let { asked ->
      // Home as it was when the dialog opened: if a refresh changes the list under it, it closes, and the tap meant for it removes
      // nothing. Its button takes a tap only once the dialog has been up a moment, so a tap aimed at what was there before can't
      // confirm.
      val listAtOpen = remember(asked) { state.tafs.map { it.id } }
      var ready by remember(asked) { mutableStateOf(false) }
      LaunchedEffect(asked) {
        kotlinx.coroutines.delay(REMOVE_CONFIRM_DELAY_MS)
        ready = true
      }
      if (asked != taf.id || state.tafs.map { it.id } != listAtOpen) {
        LaunchedEffect(asked) { removeAsked = null }
        return@let
      }
      val goes = removalGoes
      DriveAlert(
        onDismissRequest = { removeAsked = null },
        title = { Text(Words.Taf.removeTitle(taf.name)) },
        text = { Text(goes?.let { Words.Taf.removeBody + "\n\n" + it } ?: Words.Taf.removeBody) },
        confirmButton = {
          TextButton({
            removeAsked = null
            val name = taf.name
            removeScope.launch { actions.remove(asked)?.let { removedName = name; removal = it } }
          }, enabled = ready, modifier = Modifier.confirms()) { Text(Words.Taf.Remove.button, color = if (ready) Theme.no else Theme.dim) }
        },
        dismissButton = { TextButton({ removeAsked = null }) { Text(Words.Common.cancel, color = Theme.soft) } },
        containerColor = Theme.panel,
      )
    }
    removal?.let { RemovalAlert(removedName.ifEmpty { taf.name }, it) { removal = null } }
  }
}

/** The way back to the list: the screens inside a tab keep the tab bar, as a navigation stack does. */
@Composable
internal fun BackBar(onBack: () -> Unit) {
  Row(
    Modifier.fillMaxWidth().heightIn(min = 44.dp).tapping(onClick = onBack).padding(horizontal = 8.dp),
    verticalAlignment = Alignment.CenterVertically,
  ) {
    Icon(painterResource(R.drawable.ic_back), contentDescription = null, tint = Theme.amber, modifier = Modifier.size(20.dp))
    Text(Words.Common.back, style = scaled(17, color = Theme.amber))
  }
}

/**
 * The taf's header, one row: back (where the page isn't beside the list), its avatar and name, and its state. Its tools aren't
 * listed here: the Card tab says what it may do, in KIFF's words.
 */
@Composable
private fun Header(taf: Taf, onBack: (() -> Unit)?) {
  Row(
    Modifier.fillMaxWidth().heightIn(min = 52.dp).padding(start = if (onBack == null) 12.dp else 0.dp, end = 12.dp),
    horizontalArrangement = Arrangement.spacedBy(8.dp),
    verticalAlignment = Alignment.CenterVertically,
  ) {
    if (onBack != null) {
      Box(Modifier.size(44.dp).tapping(onClickLabel = Words.Common.back, onClick = onBack), contentAlignment = Alignment.Center) {
        Icon(painterResource(R.drawable.ic_back), contentDescription = Words.Common.back, tint = Theme.amber, modifier = Modifier.size(20.dp))
      }
    }
    // As the iPad's head: its avatar and its name, large, then its state.
    TafAvatar(taf, 34.dp)
    Text(taf.name, style = scaled(20, FontWeight.Bold, Theme.ink), maxLines = 1, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
    if (!taf.attention) StateChip(taf.state)
  }
}

/** The head's way into its versions: the live one's number, quiet, with its mark and a caret; "Versions" before they're read. */
@Composable
private fun VersionLine(live: Int?, onOpen: () -> Unit) {
  val words = live?.let { Words.Version.liveNumber("$it") } ?: Words.Version.title
  Row(
    Modifier.heightIn(min = 48.dp).tapping(onClickLabel = words, onClick = onOpen)
      .semantics { contentDescription = words },
    horizontalArrangement = Arrangement.spacedBy(6.dp),
    verticalAlignment = Alignment.CenterVertically,
  ) {
    Icon(painterResource(R.drawable.ic_history), contentDescription = null, tint = Theme.soft, modifier = Modifier.size(15.dp))
    Text(words, style = scaled(13, FontWeight.SemiBold, Theme.soft), maxLines = 1)
    // The text caret every row uses, chosen from this screen's direction as it's drawn. The auto-mirrored drawable here still
    // drew "›" after Arabic words on one phone (178, an OPPO, also after a fresh start), where every text caret drew "‹".
    bot.tafs.app.design.Caret(bot.tafs.app.design.forward(), scaled(13, FontWeight.SemiBold, Theme.dim), Modifier.testTag(VERSION_CARET))
  }
}

/** The version line's caret, for tests: it points towards the line's end in both directions. */
internal const val VERSION_CARET = "version-caret"

/**
 * The Activity of a taf tafs cloud doesn't run (the sample's, or an agent with Cards only): what waits for you, then its Record by
 * day. A taf on tafs cloud draws [TafActivityList] instead, with its runs and its work.
 */
@Composable
private fun Activity(taf: Taf, state: AppState, actions: TafActions) {
  state.heldCalls(taf.id).forEach { HeldCallCard(it, state, actions.answer) }
  ActivityRecord(state.entries(taf.id), state)
}

/** The Card tab before KIFF has answered for it. */
internal const val CARD_READING = "card-reading"

/** The line a view-only session gets where Revoke would be. */
internal const val REVOKE_NEEDS_APPROVER = "taf.revoke_needs_approver"

@Composable
private fun CardTab(taf: Taf, issuer: String, actions: TafActions, front: String?, onFront: (String) -> Unit, manages: Boolean) {
  val cards = taf.shownCards
  val shown = cards.firstOrNull { it.id == front } ?: cards.firstOrNull()
  if (cards.isNotEmpty()) Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
    CardStack(cards, issuer, Theme.tafColor(taf.colorIndex), front, onFront, revoked = taf.card.revoked)
  }
  // All of the front Card's limits: in KIFF's own words when it sends them (what it opens, its purchase rule, its totals), a block
  // per Card and never merged; else the app's, from the rules. The face shows the main one.
  val kiff = shown?.kiffBlocks.orEmpty()
  if (kiff.isNotEmpty()) KiffCardLines(kiff) else if (shown != null) CardLines(shown.rules)
  // Its totals for each item apart ("1 call in any 7 days for each invoice id"), as tafs cloud says them.
  shown?.eachItem?.forEach { Text(it, style = scaled(14, color = Theme.ink), modifier = Modifier.fillMaxWidth()) }
  if (shown != null) CardNotes(taf, shown, manages)
}

/** What a Card says beside its lines: how it's counted, what a refused call still counts, and why an amount has no currency. */
@Composable
internal fun CardNotes(taf: Taf, shown: TafCard, manages: Boolean) {
  // How this is counted: KIFF's lines for each tool's profile, as approved, under its limits.
  shown.counted.takeIf { it.isNotEmpty() }?.let { HowCounted(it) }
  // How much of its totals is from calls the tool refused, in KIFF's words: for a live, active Card only.
  shown.takeIf(::countsForReal)?.let(::pendingOf)?.forEach { Text(it, style = scaled(13, color = Theme.soft)) }
  // Why its amount has no currency, in KIFF's words, and where to fix it: Coach, for whoever manages the taf.
  shown.total?.unitWords?.let { words ->
    Text(words, style = scaled(13, color = Theme.soft), modifier = Modifier.fillMaxWidth())
    LocalImproveInCoach.current?.takeIf { manages }?.let { improve ->
      Text(
        bot.tafs.app.model.ConnectionWords.RECONNECT_IN_COACH,
        style = scaled(13, FontWeight.SemiBold, Theme.amberText),
        modifier = Modifier.fillMaxWidth().heightIn(min = 44.dp).tapping { improve(taf.id) }.padding(vertical = 12.dp),
      )
    }
  }
}

/**
 * Revoke, the Card tab's last row, as the iPad's (under Halt, Changes to how it runs and Usage): in the sample its own; signed in,
 * KIFF's, for whoever manages it. Pausing is in Setup.
 */
@Composable
private fun RevokeRow(taf: Taf, manages: Boolean, onRevoke: () -> Unit) {
  if (taf.state != TafState.revoked && (taf.cloudId == null || manages)) {
    if (taf.cloudId != null && LocalViewOnly.current) {
      // A view-only session (KIFF's approval_mode "view") isn't offered Revoke, on every device alike: the line every app
      // shares says where it's done instead.
      Text(Words.Taf.revokeNeedsApprover, style = scaled(13, color = Theme.soft), modifier = Modifier.fillMaxWidth().testTag(REVOKE_NEEDS_APPROVER))
    } else {
      OutlineButton(Words.Taf.revoke, onRevoke, Modifier.fillMaxWidth().confirms(), color = Theme.no)
    }
  }
}

/** When it runs, with Run now and Pause or Resume; a taf that works from its chat has no schedule to run or pause. */
@Composable
internal fun RunsPanel(taf: Taf, inFlight: Boolean, actions: TafActions, quiet: String? = null) {
  val scope = rememberCoroutineScope()
  // Set on the tap itself, before the request starts, so a second tap can't send one.
  var tapped by remember { mutableStateOf(false) }
  Panel {
    Eyebrow(Words.Taf.runs)
    if (taf.worksFromChat) {
      // tafs cloud's line ("Works from its doors and its chat"), the app's own sentence only where it sends none.
      Text(taf.workLine ?: Words.Taf.worksFromChat, style = scaled(15, color = Theme.ink))
    } else {
      // tafs cloud's words for the next run, with its day ("Next run Mon 08:00"); the app's own format only where an older tafs cloud
      // sends none.
      Text(if (taf.paused) Words.Taf.State.paused else if (taf.attention) taf.now else taf.nextRunWords ?: taf.nextRun?.let { Words.Taf.nextRunAt(shortTime(it)) } ?: Words.Taf.onItsSchedule, style = scaled(15, color = Theme.ink))
      Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        val busy = inFlight || tapped
        OutlineButton(if (busy) Words.Taf.startingRun else Words.Taf.runNow, {
          if (!tapped) {
            tapped = true
            scope.launch {
              actions.runNow(taf.id)
              tapped = false
            }
          }
        }, Modifier.weight(1f), enabled = !busy)
        OutlineButton(if (taf.paused) Words.Taf.resume else Words.Taf.pause, { scope.launch { actions.setPaused(taf.id, !taf.paused) } }, Modifier.weight(1f).confirms())
      }
      // Run now found nothing new: tafs cloud's words, as they are.
      quiet?.let { Text(it, style = scaled(13, color = Theme.soft)) }
    }
  }
}

/**
 * Where the taf's work stands, as tafs cloud says it: its line, then its recent requests and skipped firings, newest first, each in
 * tafs cloud's words. A request needing the owner is amber, a failed one red; a skipped firing isn't a failure, so it's dim. A door
 * reply given up on offers Send again to whoever manages the taf.
 */
@Composable
internal fun WorkPanel(taf: Taf, state: AppState, actions: TafActions) {
  val scope = rememberCoroutineScope()
  LaunchedEffect(taf.id) { actions.loadWork(taf.id) }
  val work = state.works[taf.id]
  val error = state.workErrors[taf.id]
  if (work == null && error == null) return
  Panel {
    Eyebrow(Words.Taf.itsWork)
    // An idle taf's work line is its first health reason: said once, under its health.
    work?.summary?.line?.takeIf { it.isNotBlank() && work.health?.repeats(it) != true }?.let { Text(it, style = scaled(15, color = Theme.ink)) }
    work?.health?.let { h ->
      HealthLines(h, canUseCoach = state.mayAskCoachAbout(taf.id), onCoach = { say -> actions.askCoachAbout(taf.id, say) }, onPlan = actions.openPlan)
    }
    // Its oldest waiting case, in tafs cloud's words, amber once it's past the promise.
    work?.oldestWaiting?.words?.takeIf { it.isNotBlank() }?.let { words ->
      Text(words, style = scaled(14, if (work.oldestWaiting.late) FontWeight.SemiBold else FontWeight.Normal, if (work.oldestWaiting.late) Theme.amberText else Theme.soft))
    }
    if (work != null && state.mode == Mode.kiff && state.manages(taf.id)) {
      PromiseRow(work.promise?.hours) { hours -> scope.launch { actions.setPromise(taf.id, hours) } }
    }
    work?.let { Chat.workRows(it) }?.forEach { row ->
      when (row) {
        is Chat.WorkRow.Skipped -> Text(row.firing.words, style = scaled(13, color = Theme.dim))
        is Chat.WorkRow.Request -> Column(
          // A tap opens it step by step, as from the dial's rim.
          Modifier.fillMaxWidth().tapping { scope.launch { actions.openRequest(taf.id, row.request.id) } },
          verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
          val r = row.request
          Text(r.line, style = scaled(14, color = when (r.state) {
            "needs_you" -> Theme.amberText
            "failed" -> Theme.no
            else -> Theme.soft
          }))
          // What it used, tafs cloud's line from KIFF's usage record; none until KIFF has counted it.
          r.credits?.words?.takeIf { it.isNotBlank() }?.let { Text(it, style = scaled(12, color = Theme.dim)) }
          r.deliveries.forEach { d ->
            Text(d.line, style = scaled(12, color = if (d.sendAgain) Theme.amberText else Theme.dim))
            if (d.sendAgain && state.manages(taf.id)) {
              OutlineButton(
                if (r.id in state.sendingAgain) Words.Work.sendingAgain else Words.Work.sendAgain,
                { scope.launch { actions.sendAgain(taf.id, r.id, d.sendPlace) } },
                Modifier.fillMaxWidth(),
                enabled = r.id !in state.sendingAgain,
              )
            }
            // Still not delivered: Coach, asked in tafs cloud's words.
            d.coachWords?.takeIf { d.openCoach && state.mayAskCoachAbout(taf.id) }?.let { words ->
              Text(
                RequestWords.ASK_COACH,
                style = scaled(14, FontWeight.SemiBold, Theme.amberText),
                modifier = Modifier.heightIn(min = 44.dp).tapping { actions.askCoachAbout(taf.id, words) }.padding(vertical = 10.dp),
              )
            }
          }
        }
      }
    }
    error?.let { Text(it, style = scaled(13, color = Theme.no)) }
  }
}

/** What the taf has written down about how the owner likes the job done. */
@Composable
internal fun MemoryPanel(tafId: String, notes: List<MemoryNote>?, error: String?, actions: TafActions, load: Boolean = true) {
  if (load) LaunchedEffect(tafId) { actions.loadMemory(tafId) }
  // The note waiting for the owner's yes: forgetting can't be undone (the 755 retest).
  var forgetting by remember { mutableStateOf<MemoryNote?>(null) }
  Panel {
    Eyebrow(Words.Taf.Memory.title)
    if (notes != null) {
      if (notes.isEmpty()) {
        Text(Words.Taf.Memory.empty, style = scaled(14, color = Theme.soft))
      }
      notes.forEach { note ->
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.Top) {
          Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(note.content, style = scaled(15, color = Theme.ink))
            Text("${note.title} · ${shortTime(note.updatedAt)}", style = scaled(12, color = Theme.soft))
          }
          Text(
            Words.Taf.Memory.forget,
            style = scaled(14, FontWeight.SemiBold, Theme.soft),
            modifier = Modifier.heightIn(min = 44.dp).confirms().tapping { forgetting = note },
          )
        }
      }
      Text(
        Words.Taf.Memory.explains,
        style = scaled(12, color = Theme.soft),
      )
    } else if (error == null) {
      CircularProgressIndicator(Modifier.size(18.dp), color = Theme.amber, strokeWidth = 2.dp)
    }
    error?.let { Text(it, style = scaled(13, color = Theme.no)) }
  }
  forgetting?.let { note ->
    DriveAlert(
      onDismissRequest = { forgetting = null },
      title = { Text(Words.Taf.Memory.forgetTitle) },
      text = { Text(Words.Taf.Memory.forgetBody(note.content)) },
      confirmButton = { TextButton({ forgetting = null; actions.forget(note, tafId) }, Modifier.confirms()) { Text(Words.Taf.Memory.forget, color = Theme.no) } },
      dismissButton = { TextButton({ forgetting = null }) { Text(Words.Common.cancel, color = Theme.soft) } },
      containerColor = Theme.panel,
    )
  }
}

/** The second column's width, and the least the chat keeps beside it: as iOS's, the largest iPhone's width. */
private const val SIDE_WIDTH = 360
private const val CHAT_AT_LEAST = 430

/** Beside the chat or the activity on a wide screen: what waits for the owner, then the Cards, and a way to all of them. */
@Composable
private fun SideColumn(taf: Taf, state: AppState, actions: TafActions, front: String?, onFront: (String) -> Unit, onAll: () -> Unit) {
  Column(
    Modifier.width(SIDE_WIDTH.dp).fillMaxHeight().verticalScroll(rememberScrollState()).padding(horizontal = 12.dp, vertical = 8.dp),
    verticalArrangement = Arrangement.spacedBy(12.dp),
  ) {
    val held = state.heldCalls(taf.id)
    if (held.isNotEmpty()) {
      Eyebrow(Words.NeedsYou.title, color = Theme.amber)
      held.forEach { HeldCallCard(it, state, actions.answer) }
    }
    val cards = taf.shownCards
    // A taf that never had a Card has none to head, stack or open.
    if (cards.isNotEmpty()) {
      Eyebrow(Words.Card.heading(count = cards.size))
      CardStack(cards, state.issuer(taf), Theme.tafColor(taf.colorIndex), front, onFront, revoked = taf.card.revoked)
      OutlineButton(Words.Card.allOf(count = cards.size), onAll, Modifier.fillMaxWidth())
    }
  }
}

/** "How this is counted": one row under the Card's limits that opens each tool's KIFF lines, shown as the owner approved them. */
@Composable
private fun HowCounted(counted: List<bot.tafs.app.kiff.CountedTool>) {
  var open by rememberSaveable { mutableStateOf(false) }
  Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
    Text(
      bot.tafs.app.design.disclosure(open) + bot.tafs.app.model.CardWords.HOW_COUNTED,
      style = scaled(14, FontWeight.SemiBold, Theme.ink),
      modifier = Modifier.fillMaxWidth().heightIn(min = 44.dp).tapping { open = !open }.padding(vertical = 12.dp),
    )
    if (open) counted.forEach { tool ->
      Text(tool.title.ifBlank { tool.tool }, style = scaled(13, FontWeight.SemiBold, Theme.ink))
      tool.lines.forEach { Text(it, style = scaled(13, color = Theme.soft)) }
    }
  }
}

/**
 * How the taf is doing, as tafs cloud decides it (docs/reliability.md › Its health): each reason in its words, amber when at risk and
 * red when failing, and under a line its fix, when tafs cloud sends one. `coach` opens Coach with tafs cloud's words in the box;
 * `credits` opens Plan & usage. A healthy taf with no lines shows nothing. The app works out no level and no fix.
 */
@Composable
internal fun HealthLines(health: bot.tafs.app.kiff.TafHealth, canUseCoach: Boolean, onCoach: (String) -> Unit, onPlan: () -> Unit) {
  if (health.lines.isEmpty()) return
  val color = when (health.level) {
    "failing" -> Theme.no
    "at_risk" -> Theme.amberText
    else -> Theme.soft
  }
  Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
    health.lines.forEachIndexed { i, line ->
      // tafs cloud's words, drawn with no direction character (KiffMapping.visible), as every other line from it.
      Text(bot.tafs.app.kiff.KiffMapping.visible(line), style = scaled(14, FontWeight.SemiBold, color))
      health.fixFor(i)?.takeIf { it.words.isNotBlank() }?.let { fix ->
        when (fix.kind) {
          "coach" -> fix.say?.takeIf { canUseCoach && it.isNotBlank() }?.let { say ->
            OutlineButton(bot.tafs.app.kiff.KiffMapping.visible(fix.words), { onCoach(say) }, Modifier.fillMaxWidth())
          }
          "credits" -> OutlineButton(bot.tafs.app.kiff.KiffMapping.visible(fix.words), onPlan, Modifier.fillMaxWidth())
          else -> Unit
        }
      }
    }
  }
}

/** The hours a case may wait, as the owner picks them: tafs cloud checks the range (1 to 168). */
internal val PROMISE_CHOICES = listOf(1, 2, 4, 8, 24, 48, 168)

/** A promise's hours in words: whole days read as days ("1 day", "7 days"), anything else as hours ("8 hours"). Sent as hours either way. */
internal fun promiseWords(hours: Int): String =
  if (hours >= 24 && hours % 24 == 0) Words.Work.answerWithinDays(count = hours / 24) else Words.Work.answerWithinHours(count = hours)

/**
 * "Answer within", for whoever manages the taf: the promise as tafs cloud keeps it, or Not set, and a menu of whole hours to change it
 * (or clear it). The phones that answer its holds are told when a case waits longer; tafs cloud sends that alert.
 */
@Composable
internal fun PromiseRow(hours: Int?, onPick: (Int?) -> Unit) {
  var open by remember { mutableStateOf(false) }
  Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
    Row(
      Modifier.fillMaxWidth().heightIn(min = 44.dp).tapping { open = true }.padding(vertical = 6.dp),
      horizontalArrangement = Arrangement.spacedBy(8.dp),
      verticalAlignment = Alignment.CenterVertically,
    ) {
      Text(Words.Work.answerWithin, style = scaled(15, color = Theme.ink), modifier = Modifier.weight(1f))
      // The menu opens under the value it changes, not at the row's start.
      Box {
        Text((hours?.let { promiseWords(it) } ?: Words.Work.answerWithinNone) + " ⌄", style = scaled(15, FontWeight.SemiBold, Theme.amberText))
        DriveMenu(expanded = open, onDismissRequest = { open = false }, containerColor = Theme.panel) {
          DropdownMenuItem(text = { Text(Words.Work.answerWithinNone) }, onClick = { open = false; if (hours != null) onPick(null) })
          PROMISE_CHOICES.forEach { h ->
            DropdownMenuItem(text = { Text(promiseWords(h)) }, onClick = { open = false; if (h != hours) onPick(h) })
          }
        }
      }
    }
    Text(Words.Work.answerWithinLine, style = scaled(12, color = Theme.dim))
  }
}

/** How long Remove for good's dialog is up before its button takes a tap. */
internal const val REMOVE_CONFIRM_DELAY_MS = 500L

/** What removing a taf did, under its name. */
@Composable
private fun RemovalAlert(name: String, words: String, onClose: () -> Unit) {
  DriveAlert(
    onDismissRequest = onClose,
    title = { Text(Words.Taf.removeNamed(name)) },
    text = { Text(words) },
    confirmButton = { TextButton(onClose) { Text(Words.Common.ok, color = Theme.amberText) } },
    containerColor = Theme.panel,
  )
}
