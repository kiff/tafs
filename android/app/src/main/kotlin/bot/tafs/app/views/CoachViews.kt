package bot.tafs.app.views

import bot.tafs.app.design.tapping
import bot.tafs.app.model.Words
import bot.tafs.app.drive.driveTyped
import bot.tafs.app.drive.DriveMenu
import bot.tafs.app.drive.confirms
import bot.tafs.app.drive.approvalTerms
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.widthIn
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material3.CircularProgressIndicator
import bot.tafs.app.design.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import bot.tafs.app.app.AppState
import bot.tafs.app.app.COACH_CHAT
import bot.tafs.app.design.LocalBiometry
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.platform.testTag
import kotlinx.coroutines.launch
import bot.tafs.app.design.Eyebrow
import bot.tafs.app.design.OutlineButton
import bot.tafs.app.design.Panel
import bot.tafs.app.design.PrimaryButton
import bot.tafs.app.design.Theme
import bot.tafs.app.design.scaled
import bot.tafs.app.kiff.SetupComponent
import bot.tafs.app.kiff.rowsByRule
import bot.tafs.app.kiff.rulesRowsShown
import bot.tafs.app.kiff.servesRows
import bot.tafs.app.kiff.SetupQuestion
import bot.tafs.app.kiff.ShownComponent
import bot.tafs.app.model.ChatMessage
import bot.tafs.app.model.CoachWords
import bot.tafs.app.model.QuestionAnswers
import bot.tafs.app.model.QuestionSelection
import bot.tafs.app.model.setupShape
import androidx.compose.foundation.layout.size
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.contentDescription

/**
 * Coach: where tafs are made, connected and changed (docs/coach.md). Its conversation is the taf's chat screen on Coach's own
 * chat, under a compact header: back, Coach, and a menu with its conversations; under it, the plan in one line, which folds away
 * while the owner scrolls down the thread and comes back on the way up, so a card has the screen. Before its first message,
 * Coach is started once per account.
 */
@Composable
fun CoachScreen(
  state: AppState,
  actions: TafActions,
  loadCoach: suspend () -> Unit,
  onBack: () -> Unit,
  chats: CoachChatActions = CoachChatActions(),
  /** In a tablet's panel ([CoachPanel]): whether it takes the whole screen, and ⤢, which switches. Null on a phone. */
  full: Boolean = false,
  onToggleFull: (() -> Unit)? = null,
  /** tafs cloud's talks-first start is served ([bot.tafs.app.app.AppModel.coachTalksFirst]): the box shows before any fingerprint. */
  talksFirst: Boolean = false,
) {
  LaunchedEffect(Unit) { loadCoach() }
  // Folded while the thread scrolls toward its end, shown again as soon as it scrolls back.
  var folded by remember { mutableStateOf(false) }
  var toolsOpen by remember { mutableStateOf(false) }
  // With the keyboard open, what sits above the conversation steps aside: the box keeps its room.
  val keyboard = LocalKeyboardOpen.current ?: (androidx.compose.foundation.layout.WindowInsets.ime.getBottom(androidx.compose.ui.platform.LocalDensity.current) > 0)
  val folding = remember {
    object : androidx.compose.ui.input.nestedscroll.NestedScrollConnection {
      override fun onPreScroll(available: androidx.compose.ui.geometry.Offset, source: androidx.compose.ui.input.nestedscroll.NestedScrollSource): androidx.compose.ui.geometry.Offset {
        if (available.y < -4f) folded = true else if (available.y > 4f) folded = false
        return androidx.compose.ui.geometry.Offset.Zero
      }
    }
  }
  Column(Modifier.fillMaxSize().statusBarsPadding()) {
    val started = state.mayUseCoach && state.coachChecked && state.coachCloudId != null
    // New conversation always does something: on a plain conversation with nothing in it yet, it stays there and shows its
    // top; on an empty one about a taf, it opens a plain new one.
    val newChat = { if (CoachWords.newChatStays(state)) folded = false else chats.newChat() }
    // Coach's bar from the first screen on, as the iPad's; its conversations (new, earlier) once Coach has started.
    CoachHeader(state, chats, newChat, onBack, full, onToggleFull, conversations = started)
    when {
      !state.mayUseCoach -> Note(CoachWords.NOT_ALLOWED)
      // The sample, for the store's screenshots: what Coach is, as a new account first sees it. Nothing to read from tafs cloud.
      state.mode != bot.tafs.app.app.Mode.kiff -> CoachIntro(state)
      !state.coachChecked -> Row(Modifier.fillMaxWidth().padding(24.dp), horizontalArrangement = Arrangement.Center) {
        CircularProgressIndicator(strokeWidth = 2.dp, color = Theme.dim)
      }
      // A phone that can't approve yet can't start Coach: it says why, as before. Unless Coach talks first: its start asks
      // nothing, so the conversation shows with its box, and the fingerprint is asked at the first approval (docs/coach.md).
      state.coachCloudId == null && !talksFirst && LocalApprovalReadiness.current != bot.tafs.app.model.ApprovalReadiness.Ready -> CoachIntro(state)
      else -> androidx.compose.foundation.layout.BoxWithConstraints(Modifier.weight(1f).fillMaxWidth()) {
        // On a wide screen, what Coach has made so far stands beside the conversation (as iPad's), once Coach is started here
        // and planque has answered: the cards to answer stay in the conversation.
        val width = maxWidth
        val shaping = state.coachCloudId != null && state.planqueReady && width >= WIDE_COACH
        Row(Modifier.fillMaxSize()) {
          Column(Modifier.weight(1f).fillMaxHeight()) {
            val biometry = LocalBiometry.current
            val start = state.coachStart
            val tools = state.coachTools
            // Coach's box, locked until its tools are approved (docs/coach.md, "Coach's tools step").
            val lock = when {
              // The Card step is on screen: nothing is typed to Coach until it's approved, and tafs cloud's line says so (or the
              // app's own, when none came).
              state.coachCloudId == null && start != null && start.cardStep(biometry) ->
                ComposerLock(start.words?.locked?.ifBlank { null } ?: Words.Coach.Tools.writeAfter)
              // Once Coach exists its box stays open while its tools are to give: Coach talks first, for every account, and asks for
              // its tools when its plan first needs one (tafs cloud serves `talks_first` on every tools step).
              else -> null
            }
            // Coach's tools card: asked for, and not behind the open step, which draws the same words and its own Give. With no step
            // words from tafs cloud, the locked box alone, as before, so the app's one line isn't drawn twice.
            val toolsCard = !toolsOpen && !state.coachToolsAsked && !(lock != null && tools?.step == null)
            // Coach's empty conversation, where its starts show (TafChatView's own test).
            val startsShown = state.chatItems(COACH_CHAT).isEmpty() && !state.thinking(COACH_CHAT) && !coachChatUnread(state)
            // Not started on this phone: the conversation shows anyway, with what the person brought (a job's words) in its box,
            // and the first Send starts Coach behind one fingerprint. What Coach is, and that it asks once, stay above it.
            if (state.coachCloudId == null) StartNote(state, chats, wide = width >= WIDE_COACH)
            else androidx.compose.animation.AnimatedVisibility(visible = !folded && !keyboard) {
              Column {
                // Coach's tools, a Needs you card above the conversation and its suggestions, never among them. The box keeps its
                // own locked line: the card says what's asked, the box why it waits. Never behind the open step, which draws the
                // same words and its own Give; and with no step words from tafs cloud, the locked box alone, as before, so the
                // app's one line isn't drawn twice.
                // While Coach's conversation is empty its starts lead, and this card sits under them (the design book's page 5).
                if (toolsCard && !startsShown) CoachToolsCard(state) { toolsOpen = true }
                // Beside the conversation, the plan is in the panel.
                if (!shaping) CoachWords.plan(state.coachComponents)?.let { PlanPanel(it.component, Modifier.padding(horizontal = 12.dp, vertical = 2.dp)) }
              }
            }
            // Started, with nothing said yet: the owner's board 7, when it isn't about improving a taf and there's at most one.
            if (state.coachCloudId != null && state.chats[COACH_CHAT].isNullOrEmpty() && coachFirst(state)) {
              bot.tafs.app.design.Illustrated(Modifier.padding(top = 12.dp), height = 150.dp) { bot.tafs.app.design.CoachStartArt(it) }
            }
            androidx.compose.runtime.CompositionLocalProvider(
              LocalComposerLock provides lock,
              LocalCoachStartTools provides if (state.coachCloudId != null && !folded && !keyboard && toolsCard && startsShown) {
                { CoachToolsCard(state) { toolsOpen = true } }
              } else {
                null
              },
            ) {
              TafChatView(COACH_CHAT, state, actions, Modifier.weight(1f).nestedScroll(folding))
            }
          }
          if (shaping) {
            Box(Modifier.width(1.dp).fillMaxHeight().background(Theme.line))
            SetupShapePanel(state.setupShape, Modifier.width((width * 0.4f).coerceIn(SHAPE_MIN, SHAPE_MAX)).fillMaxHeight())
          }
        }
      }
    }
  }
  // The tools step: asked at the end of a first Start, and from its row after.
  if (toolsOpen || state.coachToolsAsked) CoachToolsSheet(state, chats) {
    toolsOpen = false
    if (state.coachToolsAsked) chats.notNowTools()
  }
}

/** From this width Coach's screen shows what Coach has made so far beside the conversation, as the brief's two columns do. */
internal val WIDE_COACH = 600.dp

/** The "Taking shape" panel's width beside the conversation: two fifths of the screen, from 240 dp up to iPad's 420. */
private val SHAPE_MIN = 240.dp
private val SHAPE_MAX = 420.dp

/** A group of the bar's buttons in one capsule, as the iPad's toolbar draws them. */
@Composable
private fun BarCapsule(modifier: Modifier = Modifier, content: @Composable () -> Unit) {
  Row(
    modifier.clip(androidx.compose.foundation.shape.CircleShape).background(Theme.panel)
      .border(androidx.compose.foundation.BorderStroke(1.dp, Theme.line), androidx.compose.foundation.shape.CircleShape)
      .padding(horizontal = 4.dp),
    verticalAlignment = Alignment.CenterVertically,
  ) { content() }
}

/** Whether the keyboard is open, where a screen test says so; else read from the keyboard's own inset. */
val LocalKeyboardOpen = androidx.compose.runtime.compositionLocalOf<Boolean?> { null }

/** Coach's header, one row: back, its name, and a menu with a new conversation and the earlier ones. */
@Composable
private fun CoachHeader(
  state: AppState,
  chats: CoachChatActions,
  onNewChat: () -> Unit,
  onBack: () -> Unit,
  full: Boolean = false,
  onToggleFull: (() -> Unit)? = null,
  /** New conversation and ⋯: only once Coach has started, since before it there's nothing to start anew or look back on. */
  conversations: Boolean = true,
) {
  var menu by remember { mutableStateOf(false) }
  var listing by remember { mutableStateOf(false) }
  // As the iPad's bar: Back in a capsule at the start, the name centred, new conversation and ⋯ in one at the end, in Coach's blue.
  Box(Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 12.dp, vertical = 6.dp), contentAlignment = Alignment.Center) {
    BarCapsule(Modifier.align(Alignment.CenterStart)) {
      // In a tablet's panel, ⤢ first: the whole screen, and back to its width (as the iPad's).
      onToggleFull?.let { toggle ->
        val words = if (full) Words.Coach.backWidth else Words.Coach.fullScreen
        Box(Modifier.size(44.dp).tapping(onClickLabel = words, onClick = toggle).semantics { contentDescription = words }, contentAlignment = Alignment.Center) {
          androidx.compose.material3.Icon(
            androidx.compose.ui.res.painterResource(if (full) bot.tafs.app.R.drawable.ic_collapse else bot.tafs.app.R.drawable.ic_expand),
            contentDescription = null, tint = Theme.coach, modifier = Modifier.size(20.dp),
          )
        }
      }
      Box(
        Modifier.size(44.dp).tapping(onClickLabel = Words.Common.back, onClick = onBack).semantics { contentDescription = Words.Common.back },
        contentAlignment = Alignment.Center,
      ) {
        androidx.compose.material3.Icon(androidx.compose.ui.res.painterResource(bot.tafs.app.R.drawable.ic_back), contentDescription = null, tint = Theme.coach, modifier = Modifier.size(20.dp))
      }
    }
    Text(Words.Coach.title, style = scaled(17, FontWeight.SemiBold, Theme.ink), maxLines = 1)
    if (conversations) BarCapsule(Modifier.align(Alignment.CenterEnd)) {
      Box(
        Modifier.size(44.dp).tapping(onClickLabel = Words.Coach.newConversation, onClick = onNewChat).semantics { contentDescription = Words.Coach.newConversation },
        contentAlignment = Alignment.Center,
      ) {
        androidx.compose.material3.Icon(androidx.compose.ui.res.painterResource(bot.tafs.app.R.drawable.ic_new_conversation), contentDescription = null, tint = Theme.coach, modifier = Modifier.size(20.dp))
      }
      Box {
        Box(
          Modifier.size(44.dp).tapping(onClickLabel = Words.Coach.conversations) { menu = true }.semantics { contentDescription = Words.Coach.conversations },
          contentAlignment = Alignment.Center,
        ) { Text("⋯", style = scaled(20, FontWeight.Bold, Theme.coach)) }
        DriveMenu(expanded = menu, onDismissRequest = { menu = false }, containerColor = Theme.panel) {
          androidx.compose.material3.DropdownMenuItem(
            text = { Text(Words.Coach.Chats.previous, style = scaled(15, color = Theme.ink)) },
            onClick = { menu = false; listing = true },
          )
        }
      }
    }
  }
  if (listing) PreviousConversations(state, chats) { listing = false }
}

@Composable
private fun Note(text: String) {
  Panel(Modifier.padding(12.dp)) { Text(text, style = scaled(15, color = Theme.soft)) }
}

/** Above a conversation Coach isn't started for yet: what it is, that the first message asks for one fingerprint, and why a Start didn't go. */
@Composable
private fun StartNote(state: AppState, chats: CoachChatActions, wide: Boolean) {
  // Coach not started here: the owner's board 9 on a wide screen, board 7 on a phone when it's a first taf (as iOS).
  when {
    wide -> bot.tafs.app.design.Illustrated(Modifier.padding(top = 12.dp)) { bot.tafs.app.design.CoachLoadingArt(it) }
    coachFirst(state) -> bot.tafs.app.design.Illustrated(Modifier.padding(top = 12.dp), height = 150.dp) { bot.tafs.app.design.CoachStartArt(it) }
  }
  val start = state.coachStart
  if (start != null) {
    StartScreen(state, start, chats)
    return
  }
  Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
    // That each connection and Card waits for approval is said where one does: the first approval card, not here too.
    Text(CoachWords.INTRO, style = scaled(14, color = Theme.soft))
    // No line of the app's own about what starting asks: tafs cloud's Start says it when it applies (StartScreen, `words.does`).
    if (state.startingCoach) Text(Words.Common.starting, style = scaled(12, color = Theme.dim))
    (state.coachStartError ?: state.chatErrors[COACH_CHAT])?.let { Text(it, style = scaled(13, color = Theme.no)) }
  }
}

/**
 * Start, with tafs cloud's first start (docs/coach.md): its line, then what Coach is given, the Cards in KIFF's own words and the
 * tools folded under their details, then what Start does and its button. One tap, or the first Send, signs it all under one
 * fingerprint: nothing is signed unread, and there's no second screen. tafs cloud's words; the app's own only before them.
 */
@Composable
private fun StartScreen(state: AppState, start: bot.tafs.app.kiff.CoachStart, chats: CoachChatActions) {
  val biometry = LocalBiometry.current
  if (start.cardStep(biometry)) {
    CardStepScreen(state, start, chats, biometry)
    return
  }
  val scope = rememberCoroutineScope()
  var folded by remember { mutableStateOf(true) }
  val words = start.words
  val tools = start.tools
  Column(
    Modifier.fillMaxWidth().heightIn(max = 360.dp).verticalScroll(androidx.compose.foundation.rememberScrollState()).padding(horizontal = 16.dp, vertical = 8.dp),
    verticalArrangement = Arrangement.spacedBy(6.dp),
  ) {
    Text(words?.lead?.ifBlank { null } ?: CoachWords.INTRO, style = scaled(14, color = Theme.soft))
    // The Cards, in KIFF's own words: what the one fingerprint gives Coach.
    tools.card?.let { card ->
      card.cardTitle?.let { Text(it, style = scaled(14, FontWeight.SemiBold, Theme.ink), modifier = Modifier.padding(top = 4.dp)) }
      card.words.forEach { (title, lines) ->
        if (title.isNotEmpty()) Text(title, style = scaled(13, FontWeight.SemiBold, Theme.ink))
        lines.forEach { Text(it, style = scaled(13, color = Theme.soft)) }
      }
    }
    // Coach's tools, each with what it does and why, folded under the step's details.
    val step = tools.step
    if (step != null && step.details.isNotBlank() && step.groups.isNotEmpty()) {
      Text(
        step.details + if (folded) " ⌄" else " ⌃",
        style = scaled(13, FontWeight.SemiBold, Theme.amberText),
        modifier = Modifier.heightIn(min = 44.dp).tapping { folded = !folded }.padding(vertical = 10.dp),
      )
      if (!folded) step.groups.forEach { g ->
        Text(g.name, style = scaled(13, FontWeight.SemiBold, Theme.ink))
        g.tools.forEach { t ->
          Text(t.name, style = scaled(13, FontWeight.SemiBold, Theme.ink))
          if (t.does.isNotBlank()) Text(t.does, style = scaled(13, color = Theme.ink))
          if (t.why.isNotBlank()) Text(t.why, style = scaled(13, color = Theme.soft))
        }
      }
    } else tools.connect?.lines?.forEach { Text("· $it", style = scaled(13, color = Theme.ink)) }
    // tafs cloud's line about what starting asks, only when it sends one: the app's own ("asks for your fingerprint once") was
    // drawn after tafs cloud stopped sending it, and no longer held.
    words?.does?.takeIf { it.isNotBlank() }?.let { Text(it, style = scaled(12, color = Theme.dim)) }
    // Why the last tap didn't start Coach, above the button: under it, inside this capped scroll, it was off screen.
    StepError(state)
    bot.tafs.app.design.PrimaryButton(
      if (state.startingCoach) Words.Common.starting else words?.start?.ifBlank { null } ?: Words.Coach.start,
      { scope.launch { chats.giveTools() } },
      enabled = !state.startingCoach, modifier = Modifier.confirms(),
    )
  }
}

/**
 * The Card step before Coach's first fingerprint (docs/coach.md, "Coach's tools step"), every word tafs cloud's: the title, what
 * the approval allows, what always waits for the person, how it signs and how to stop it; Coach's tools in plain groups, each with
 * what it does and its limit a day; Coach's Cards in KIFF's own words, as signed, folded under "Exactly what you sign"; and one
 * button with the whole sentence for this phone's way of approving. The button is there only when the list is exactly what the
 * draft signs ([bot.tafs.app.kiff.CardStepCheck]): otherwise the step says it changed, and asks for no signature.
 */
@Composable
private fun CardStepScreen(state: AppState, start: bot.tafs.app.kiff.CoachStart, chats: CoachChatActions, biometry: String) {
  val scope = rememberCoroutineScope()
  var folded by remember { mutableStateOf(true) }
  val words = start.words ?: return
  val tools = start.tools
  Column(
    Modifier.fillMaxWidth().heightIn(max = 420.dp).verticalScroll(androidx.compose.foundation.rememberScrollState())
      .padding(horizontal = 16.dp, vertical = 8.dp).testTag(CARD_STEP),
    verticalArrangement = Arrangement.spacedBy(8.dp),
  ) {
    Text(words.title, style = scaled(20, FontWeight.SemiBold, Theme.ink))
    listOf(words.lines.allows, words.lines.asks, words.lines.sign, words.lines.stop).forEach {
      Text(it, style = scaled(14, color = Theme.soft))
    }
    // KIFF's own lines for the exact bytes Give signs, from this phone's preview ([bot.tafs.app.kiff.SignCheck]). With no check
    // that passed, no figure is drawn anywhere on the step: not the Cards, and not a tool's line, which carries its Card's limit
    // in tafs cloud's words until that goes (docs/coach.md); and Give isn't offered.
    val checked = chats.draftCheck?.collectAsState()?.value
    val signs = checked?.out as? bot.tafs.app.kiff.SignCheck.Out.Sign
    // Coach's tools in plain words: each group, each tool with what it does.
    tools.step?.groups?.forEach { g ->
      Text(g.name, style = scaled(14, FontWeight.SemiBold, Theme.ink), modifier = Modifier.padding(top = 4.dp))
      g.tools.forEach { t ->
        Text(t.name, style = scaled(13, FontWeight.SemiBold, Theme.ink))
        // Only a tool whose Card this draft signs: an item tool's line is its Card's figure alone (`in_draft: false`, signed on each
        // taf's own Card), held by nothing on this step.
        if (signs != null && start.cardStepSigns && t.inDraft != false && t.does.isNotBlank()) Text(t.does, style = scaled(13, color = Theme.soft))
      }
    }
    // Exactly what the fingerprint signs: the Cards in KIFF's own words, folded.
    Text(
      words.exact + if (folded) " ⌄" else " ⌃",
      style = scaled(13, FontWeight.SemiBold, Theme.amberText),
      modifier = Modifier.heightIn(min = 44.dp).tapping { folded = !folded }.padding(vertical = 10.dp).testTag(CARD_STEP_EXACT),
    )
    if (!folded) signs?.let { s ->
      tools.card?.cardTitle?.let { Text(it, style = scaled(14, FontWeight.SemiBold, Theme.ink)) }
      s.lines.forEach { lines -> lines.forEach { Text(it, style = scaled(13, color = Theme.soft)) } }
    }
    // Why the last Approve didn't go ("Sign in with KIFF again…"), above the button: under it, inside this capped scroll, it was
    // drawn off screen and Approve looked like it did nothing.
    StepError(state)
    if (start.cardStepSigns && signs != null) {
      bot.tafs.app.design.PrimaryButton(
        if (state.startingCoach) Words.Common.starting else words.give(biometry),
        { scope.launch { chats.giveTools() } },
        enabled = !state.startingCoach, modifier = Modifier.confirms().testTag(CARD_STEP_GIVE),
      )
    } else {
      // Shown = signed failed: no signature is asked for what the list doesn't match.
      Text(bot.tafs.app.model.VersionWords.OUT_OF_DATE_CARD, style = scaled(13, color = Theme.no), modifier = Modifier.testTag(CARD_STEP_CHANGED))
    }
  }
}

/** Why Coach's Start or Card step didn't go, drawn above its button. */
@Composable
private fun StepError(state: AppState) {
  (state.coachToolsError ?: state.coachStartError ?: state.chatErrors[COACH_CHAT])?.let {
    Text(it, style = scaled(13, color = Theme.no), modifier = Modifier.testTag(CARD_STEP_ERROR))
  }
}

/** The Card step's parts, for the screen tests. */
const val CARD_STEP = "card_step"
const val CARD_STEP_EXACT = "card_step_exact"
const val CARD_STEP_GIVE = "card_step_give"
const val CARD_STEP_CHANGED = "card_step_changed"
const val CARD_STEP_ERROR = "card_step_error"

/** Before Coach is started on this account, on a phone that can't approve yet: what it is for, and why it can't start. */
@Composable
private fun CoachIntro(state: AppState) {
  val biometry = LocalBiometry.current
  Column(Modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
    Text(Words.Coach.title, style = scaled(30, FontWeight.Bold, Theme.ink, display = true))
    // What Coach is, before it has started: the owner's board 7.
    bot.tafs.app.design.Illustrated(height = 150.dp) { bot.tafs.app.design.CoachStartArt(it) }
    Text(CoachWords.INTRO, style = scaled(16, color = Theme.soft))
    (state.coachStartError ?: state.chatErrors[COACH_CHAT])?.let { Text(it, style = scaled(13, color = Theme.no)) }
    // Starting issues Coach's own Cards, an approval: before the first taf, say so while this phone can't approve yet.
    Text(bot.tafs.app.model.ApprovalWords.FIRST_TAF, style = scaled(15, color = Theme.ink))
    ApprovalsUnavailable(LocalApprovalReadiness.current)
  }
}

/**
 * The plan, pinned above the thread in one line, tafs cloud's ("Step 3 of 6 · Your rules"); tapped, it opens to the steps, each
 * pending, active, done, failed or skipped. The phone never counts the steps: the line says where the plan is.
 */
@Composable
fun PlanPanel(plan: SetupComponent, modifier: Modifier = Modifier) {
  var open by remember { mutableStateOf(false) }
  val steps = plan.steps.orEmpty()
  Column(modifier.fillMaxWidth()) {
    Row(
      Modifier.fillMaxWidth().heightIn(min = 36.dp).tapping(onClickLabel = if (open) Words.Coach.Plan.fold else Words.Coach.Plan.show) { open = !open },
      horizontalArrangement = Arrangement.spacedBy(8.dp),
      verticalAlignment = Alignment.CenterVertically,
    ) {
      Text(CoachWords.planLine(plan), style = scaled(13, FontWeight.SemiBold, Theme.soft), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
      Text(if (open) "⌃" else "⌄", style = scaled(13, FontWeight.Bold, Theme.dim))
    }
    if (open) {
      Panel {
        steps.forEach { step ->
          Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            StepMark(step.status)
            Text(step.label, style = scaled(14, if (step.status == "active") FontWeight.SemiBold else FontWeight.Normal, if (step.status == "pending" || step.status == "skipped") Theme.dim else Theme.ink))
          }
        }
      }
    }
  }
}

@Composable
internal fun StepMark(status: String) {
  Text(
    CoachWords.stepMark(status),
    style = scaled(14, FontWeight.SemiBold, when (status) {
      "done" -> Theme.ok
      "failed" -> Theme.no
      "active" -> Theme.amberText
      else -> Theme.dim
    }),
  )
}

/** What Coach's cards ask of the model. */
class CoachActions(
  /** The owner's answer to a card: its type, its id and the answer. */
  val answer: (String, String, String) -> Unit,
  /**
   * The owner's Agree on a confirm, with the digest of KIFF's rows this screen drew above it (none: no rows drawn). It goes as drawn,
   * never as the thread reads at the send, so a reload between the draw and the tap can't agree to rows the owner didn't see: tafs
   * cloud refuses other rows (409 `rows_changed`) and the thread is read again.
   */
  val agree: (String, String?) -> Unit = { id, _ -> answer("confirm", id, "agree") },
  /** Approves a card's connection or Cards, as shown: its grant's digest and its draft's version. */
  val approve: (SetupComponent, String?, String?) -> Unit,
  /** The owner gave up waiting on the vendor's sign-in page. */
  val cancelSignIn: () -> Unit,
  /** Opens the vendor's page again, for a sign-in the owner came back from with no link. */
  val reopenSignIn: () -> Unit = {},
  /** Signs in again at the vendor, for a sign-in card: a new approval, one confirmation. */
  val signInAgain: (SetupComponent) -> Unit = {},
  /** A new conversation about improving one taf, by its id: Coach starts from what it did and what its Card allows. */
  val improve: (String) -> Unit = {},
  /** Tries again to make the version an improvement names. */
  /** Opens a screen by the route tafs cloud names (app/routes.json), such as a proposed phone line's doors step. */
  val openRoute: (String) -> Unit = {},
  /** Opens a taf, by its KIFF agent; and a taf's versions. */
  val openTaf: (String) -> Unit = {},
  /** Opens a taf's own chat, by its tafs cloud id, with the person's words ready in its box: nothing is sent. */
  val openTafChat: (String, String) -> Unit = { _, _ -> },
  val openVersions: (String) -> Unit = {},
  /** Reads KIFF's words for a grant's profile, by grant id. */
  val loadProfileWords: suspend (String) -> Unit = {},
  /** Reads KIFF's draft for an approval card again, by draft id: its Try again. */
  val loadDraft: suspend (String) -> Unit = {},
  /** Reads Coach's thread again for a card that couldn't be read: its Try again ([AppModel.retryCards]). */
  val retryCards: () -> Unit = {},
  /**
   * Reads this thread again, for a confirm whose rules didn't come through: its Try again, so the notice shows if it arrives (Coach's
   * chat, [AppModel.retryCards]). Null where there's no such read (a taf's own chat): then no Try again is offered.
   */
  val rereadThread: (() -> Unit)? = null,
  /** A taf's dial, read again; and Coach's dial draft made live (the version switch), both by taf id. */
  val loadKnob: suspend (String) -> Unit = {},
  /** A card names a taf this phone's list doesn't hold, by its id: the list is read again for it ([AppModel.readTafsFor]). */
  val readTafsFor: suspend (String) -> Unit = {},
  /**
   * The tafs a card named that the list still didn't hold once looked for, by the card's taf id, with the line it says
   * ([AppModel.tafsMissing]); Try again looks once more ([AppModel.readTafsAgain]).
   */
  val tafsMissing: kotlinx.coroutines.flow.StateFlow<Map<String, String>>? = null,
  val readTafsAgain: suspend (String) -> Unit = {},
  /** Dials that couldn't be read, by taf id, with why ([AppModel.knobUnread]): said on the card, with Try again. */
  val knobUnread: kotlinx.coroutines.flow.StateFlow<Map<String, String>>? = null,
  val confirmKnob: suspend (String) -> Boolean = { false },
  /** Approves an app's event on a taf's live dial, by taf id and stop id: the dial's own approval ([AppModel.approveKnobEvent]). */
  val approveEvent: suspend (String, String) -> Boolean = { _, _ -> false },
  /** Approves a drive card: the approval key, behind the fingerprint, signs the drive's Start (docs/drive.md). */
  val approveDrive: (SetupComponent) -> Unit = {},
  /**
   * A card for an app connected with a key: opens the Connect sheet's key screen, full screen, outside the chat. The key is given
   * there, never in Coach's chat, and the card is answered once it went. With the card's draft version.
   */
  val openKeySheet: (SetupComponent, String?) -> Unit = { _, _ -> },
  /** Alerts, offered on a new taf's card: turned on as from Settings, or put off for good on this phone. */
  val turnOnAlerts: () -> Unit = {},
  val notNowAlerts: () -> Unit = {},
  /** A taf made with no plan: Plan & usage, where a plan is chosen. */
  val openPlan: () -> Unit = {},
  /** Closes the "What I did" card. */
  /** Coach's drafted door "From another application": read by taf and draft, approved signed, and where its caller sends work. */
  val doorDraft: suspend (String, String) -> bot.tafs.app.kiff.DoorDraft? = { _, _ -> null },
  val approveDoorDraft: suspend (String, bot.tafs.app.kiff.DoorDraft, String) -> bot.tafs.app.kiff.AddedApiDoor? = { _, _, _ -> null },
  val endpoint: (bot.tafs.app.kiff.Door) -> String = { it.address },
  /** The drafts whose lines changed on a card already drawn ([bot.tafs.app.app.AppModel.draftsChanged]): Approve held, and said. */
  val draftsChanged: kotlinx.coroutines.flow.StateFlow<Map<String, Long>>? = null,
)

/** A notice's text, and a confirm held back because the rules it agrees to weren't drawn. */
const val NOTICE_TEXT = "notice-text"
const val CONFIRM_NO_RULES = "confirm-no-rules"
const val CONFIRM_RULES_TRY_AGAIN = "confirm-rules-try-again"

/** One of Coach's cards in its thread. What grants authority is read from planque and KIFF, and signed there. */
@Composable
fun CoachCard(shown: ShownComponent, state: AppState, actions: CoachActions) {
  val c = shown.component
  // Answered once the thread says so, in kiff/agents' words; on its way while tafs cloud takes it. By this conversation's card,
  // never another's that had the same id.
  val key = shown.ref
  val answered = shown.answer?.let(CoachWords::answered)
    ?: if (key in state.cardsAnswering) CoachWords.ANSWERING else if (key in state.cardsTaken) CoachWords.TAKEN else null
  val error = state.cardErrors[key]
  when (c.type) {
    "notice" -> NoticeCard(c)
    "confirm" -> {
      // Whether its Agree is taken is tafs cloud's answer (`agreeable`). Without one (a tafs cloud from before it), only a confirm
      // that agrees to no rules and offers no Agree is offered: an Agree is never offered unseen.
      // A notice tafs cloud served with `lines_error` has no rows to agree to (it answers any Agree with `rows_none`), so it offers none.
      // tafs cloud's `agreeable` reads the notice in its own record of the chat, not whether this phone drew it: a confirm that agrees
      // to a notice this phone doesn't hold (its read behind or paged, or the id not matching) offers no Agree, whatever it says.
      val notice = if (c.agrees != null) bot.tafs.app.kiff.agreedNotice(shown, state.coachComponents + state.tafCards.values.flatten()) else null
      // Over a notice tafs cloud served rows on (`cards`, `lines_error` or a digest), Agree stands only on rows drawn (servesRows), as
      // the iPhone's `drawn && agreeable`; a notice served as before (none of them) leaves tafs cloud's verdict alone.
      // Served as before (no rows), its own text still needs a row that draws something per rule (rulesRowsShown), beside
      // `agreeable`, until tafs cloud counts rows with the same hidden set.
      val rowsKept = notice?.component?.let { n ->
        if (n.cards == null && n.linesError == null && n.rowsDigest == null) n.rulesRowsShown() else n.servesRows()
      } ?: true
      val agreeable = (c.agrees == null || notice != null) && notice?.component?.linesError == null && rowsKept &&
        (c.agreeable ?: (c.agrees == null && c.options.orEmpty().none { it.value == "agree" }))
      // Whether the rules it agrees to are drawn above it: then a refused Agree says the rules can't be agreed to yet, never that
      // they weren't shown.
      val rulesDrawn = notice != null
      // The digest of the rows drawn now, kept with this drawing: the Agree sends it.
      val drawn = notice?.component?.takeIf { it.servesRows() }?.rowsDigest
      val onAnswer: (String, String, String) -> Unit = { type, id, value -> if (value == "agree") actions.agree(id, drawn) else actions.answer(type, id, value) }
      ConfirmCard(c, answered, error, onAnswer, agreeable = agreeable, rulesDrawn = rulesDrawn, onTryAgain = actions.rereadThread)
    }
    "questions" -> QuestionsCard(c, answered, error, actions.answer)
    bot.tafs.app.app.ASK_OWNER -> AskOwnerCard(c, answered, error, actions.answer)
    "approval" -> ApprovalCard(c, shown.session.ifEmpty { null } ?: state.coachChat, state, answered, error, actions, settled = shown.answer?.answer)
    "sign_in" -> SignInCard(c, state, answered, error, actions)
    "knob" -> KnobDraftCard(c, state, answered, error, actions)
    "app_event" -> AppEventCard(c, state, answered, error, actions)
    // Coach's drafted door "From another application" (ApiDoorViews.kt): drawn whenever tafs cloud sends one.
    "door" -> DoorDraftCard(c, state, actions)
    "drive" -> DriveCard(shown, state, answered, error, actions)
    "result" -> if (c.taf?.improves != null) ImprovementCard(shown, state, actions) else HandOverCard(shown, state, actions)
    "phone_line" -> c.phoneLine?.let { PhoneLineCardView(it, answered, actions.openRoute) }
    bot.tafs.app.app.ASK_TAF -> AskTafCard(c, state, actions.openTafChat)
    // A kind this app doesn't know: never nothing, since it may wait on the person. Once answered, it's left out.
    else -> if (c.type !in bot.tafs.app.kiff.SetupComponent.KINDS && answered == null) UnknownCard(c)
  }
}

const val ASK_TAF_CARD = "coach-ask-taf"
const val ASK_TAF_OPEN = "coach-ask-taf-open"
const val ASK_TAF_GONE = "coach-ask-taf-gone"

/**
 * Coach's card naming the taf that does a job (`ask_taf`): the taf, by the name the list gives it, never Coach's; the person's
 * words; and "Open in the taf's chat", which opens it with those words in its box. Nothing is sent: the person sends it there.
 * A taf this person may not use has no button. One the list doesn't hold, once read, says the taf is gone; before the list is
 * read, the words stand alone.
 */
@Composable
internal fun AskTafCard(c: SetupComponent, state: AppState, open: (String, String) -> Unit) {
  val words = c.text?.takeIf { it.isNotBlank() } ?: return
  val cloudId = c.tafId
  val taf = cloudId?.let(state::tafByCloudId)
  Panel(modifier = Modifier.testTag(ASK_TAF_CARD)) {
    taf?.let { Eyebrow(it.name) }
    Text(words, style = scaled(15, color = Theme.ink))
    if (taf == null) {
      if (state.listLoaded || cloudId == null) Text(Words.Taf.gone, style = scaled(14, color = Theme.soft), modifier = Modifier.testTag(ASK_TAF_GONE))
    } else if (taf.mayAsk) {
      bot.tafs.app.design.OutlineButton(Words.Record.openTafChat, { open(cloudId, words) }, Modifier.fillMaxWidth().testTag(ASK_TAF_OPEN))
    }
  }
}

const val UNKNOWN_CARD = "coach-unknown-card"
const val UNKNOWN_CARD_BY = "coach-unknown-card-by"

/** A card of a kind this app can't draw: that it's there, to open on another device or after an update, and when it stops waiting. */
@Composable
internal fun UnknownCard(c: SetupComponent) {
  val by = c.expires?.let { runCatching { java.time.Instant.parse(it) }.getOrNull() }
  Panel(stroke = Theme.amber.copy(alpha = 0.45f), modifier = Modifier.testTag(UNKNOWN_CARD)) {
    Text(Words.Coach.cardOtherDevice, style = scaled(14, color = Theme.soft))
    by?.let { Text(Words.NeedsYou.answerBy(bot.tafs.app.model.answerByWords(it)), style = scaled(14, FontWeight.SemiBold, Theme.amberText), modifier = Modifier.testTag(UNKNOWN_CARD_BY)) }
  }
}

/**
 * A connection or a Card for the owner to approve, with planque's own words and KIFF's draft: nothing here is Coach's. The owner
 * reads it, and the one confirmation signs exactly what is shown. Coach's own description of it is never what is approved.
 */
@Composable
private fun ApprovalCard(c: SetupComponent, setup: String?, state: AppState, answered: String?, error: String?, actions: CoachActions, settled: String? = null) {
  val grant = state.grants.firstOrNull { it.id == c.grant }
  val draft = c.draft?.let { state.setupDrafts[it] }
  val busy = approvalHeld(state, c.grant)
  var details by remember { mutableStateOf(false) }
  // Its lines changed while it was shown: Approve is held a moment, and the card says so (AppModel.draftsChanged).
  val changed = c.draft != null && c.draft in actions.draftsChanged?.collectAsState()?.value.orEmpty()
  // Answered, it keeps one line saying what it was: several in a row each say what was approved. One line, whatever the words'
  // length: with no title, planque's text can run to paragraphs. With a Card, a tap opens it again to read the Card that was
  // approved, KIFF's draft at the version signed, with nothing to answer; another tap folds it. planque's grant isn't shown
  // there: it reads as it is now, and a later approval can widen it past what this one approved.
  // A connection from an earlier chat or another taf (`asked again`), or an approval checked before the rules were agreed
  // (`rules first`), both answered by tafs cloud before any fingerprint: its line alone. Nothing was approved or failed, and
  // the grant's own text ("You're already signed in") would contradict it.
  if (answered != null && settled in CoachWords.NOTE_ALONE) {
    Text(answered, style = scaled(14, FontWeight.Medium, Theme.dim), modifier = Modifier.testTag("asked-again-" + c.id))
    return
  }
  if (answered != null) {
    // A signed Card is named, and its lines, KIFF's own from the draft this phone read, stay under it: what the fingerprint signed.
    val signed = draft?.signedCard == true
    val line = CoachWords.answeredApproval(answered, c, grant?.text, draft?.label, cardSigned = signed)
    if (draft == null) {
      Text(line, style = scaled(14, FontWeight.Medium, Theme.dim), maxLines = 1, overflow = TextOverflow.Ellipsis)
      return
    }
    var open by remember(c.id) { mutableStateOf(false) }
    Column(Modifier.fillMaxWidth().heightIn(min = 44.dp).tapping { open = !open }, verticalArrangement = Arrangement.spacedBy(6.dp)) {
      Text(bot.tafs.app.design.disclosure(open) + line, style = scaled(14, FontWeight.Medium, Theme.dim), maxLines = if (open) Int.MAX_VALUE else 1, overflow = TextOverflow.Ellipsis)
      if (open) DraftCardsView(draft) else if (signed) DraftLinesFolded(draft, scaled(13, color = Theme.soft))
    }
    return
  }
  Panel(stroke = Theme.amber.copy(alpha = 0.45f)) {
    Eyebrow(Words.Coach.Approval.title, Theme.amberText)
    // A grant its vendor signed out reads as planque says it ("Signed out by Stripe · sign in again"), not as Coach titled it.
    // A taf with no app draws only tafs cloud's checked words, below: never a title the card came with.
    (grant?.takeIf { it.needsReconnect }?.statusWords ?: c.title.takeUnless { bot.tafs.app.app.AppModel.isNoAppCard(c) })
      ?.let { Text(it, style = scaled(15, FontWeight.SemiBold, Theme.ink)) }
    when {
      state.approvalKeyLost -> ApprovalKeyLine()
      !state.planqueReady -> Text(CoachWords.NOT_CONNECTABLE, style = scaled(14, color = Theme.soft))
      // A taf with no app: KIFF's draft and no grant, so there's no connection to draw, only its Card.
      bot.tafs.app.app.AppModel.isNoAppCard(c) -> NoAppApproval(c, draft, state, actions, busy, setup)
      // Still not drawable a minute after the phone began reading it again: said, with Try again, never "Reading…" for ever.
      grant == null && c.id in state.cardsNotRead ->
        DraftNotRead(Words.Connect.approveNotRead(why = state.connectionsError ?: Words.Error.onOurSide)) { actions.retryCards() }
      grant == null -> Text(Words.Connect.readingAsks, style = scaled(14, color = Theme.soft))
      else -> {
        // Already connected, as tafs cloud marks it: its one line, then Its Card; the connection's text isn't asked again.
        val done = c.connection?.takeIf { it.done && bot.tafs.app.kiff.KiffMapping.shows(it.words) }
        if (done != null) Text(done.words, style = scaled(14, FontWeight.Medium, Theme.ink))
        // planque's own words for what it will do, never Coach's. An open approval's terms are the person's to read: blanked for
        // a drive, named only by its vendor (docs/drive.md).
        if (done == null) {
          Text(grant.text, style = scaled(14, color = Theme.ink), modifier = Modifier.approvalTerms(grant.vendor))
          Text(grant.vendor, style = scaled(13, color = Theme.dim, mono = true))
        }
        // KIFF's words for the connection's profile, verbatim and in order (KIFF's profile contract, `kiff.words.v1`): what the owner's approval signs.
        val profiled = grant.request.profile != null
        val words = state.profileWordsFor(grant)
        if (profiled) {
          LaunchedEffect(grant.id, state.profileDigest(grant)) { actions.loadProfileWords(grant.id) }
          when {
            done != null -> Unit
            words != null -> ProfileWordsLines(words)
            state.profileWordsErrors[grant.id] != null -> Text(state.profileWordsErrors.getValue(grant.id), style = scaled(13, color = Theme.no))
            else -> Text(CoachWords.READING_KIFF_WORDS, style = scaled(13, color = Theme.soft))
          }
        }
        grant.terms?.takeIf { it.isNotEmpty() && done == null }?.let { terms ->
          Text(if (details) Words.Coach.detailsOpen else Words.Coach.detailsClosed, style = scaled(13, FontWeight.Medium, Theme.dim), modifier = Modifier.heightIn(min = 36.dp).tapping { details = !details })
          if (details) Column(Modifier.approvalTerms(grant.vendor)) { terms.forEach { Text(it, style = scaled(12, color = Theme.soft, mono = true)) } }
        }
        // What this fingerprint covers is tafs cloud's to say (`signs`): the app learns the step only after the tap.
        // - It signs the Card: KIFF's own lines (its limits, what it never does) stay on screen until the fingerprint, connected
        //   or not, so the tools and their Card under one fingerprint (`tools_and_cards`) show what they sign. Until KIFF's
        //   draft is read, it says so, and Approve waits.
        // - The Card comes next: under tafs cloud's words, its lines dimmed, never under its own title as if signed now; with no
        //   words, not drawn (as on iPhone and iPad).
        // - No mark (a tafs cloud from before it): as before, the Card once the grant is connected.
        val signsCard = c.signs?.card ?: (grant.connected && draft != null)
        // planque asks again for Setup's reads on a connection already signed in: its read Card as KIFF previews it, and where KIFF
        // offers it, "It only reads" on a tool it doesn't know. The fingerprint signs the re-ask, with any pick.
        val reask = grant.setupReadsAsk?.takeIf { grant.connected && c.draft == null }
        val picking = LocalKindPicking.current
        val reaskCard = reask?.let { a -> picking.reasks[grant.id]?.takeIf { it.version == a.digest } }
        if (reask != null) {
          LaunchedEffect(grant.id, reask.digest) { picking.loadReask(grant.id) }
          Eyebrow(Words.Card.itsCard)
          if (reaskCard == null) Text(CoachWords.READING_KIFF_WORDS, style = scaled(13, color = Theme.soft))
          else {
            val kindKey = bot.tafs.app.model.ToolKinds.pickKey(reaskCard)
            val picked = picking.picked(kindKey)
            DraftCardsView(picked ?: reaskCard)
            val kindRows = bot.tafs.app.model.ToolKinds.rows(reaskCard.cards.orEmpty())
            // With KIFF's lines, those say what it may do, by category: no row per tool under them (design/card-lines.md).
            if (reaskCard.asksToolKinds) ToolKindsSection(
              // Each row's gate from the same read as the lines above it: the picked one once it's read for these picks.
              bot.tafs.app.model.ToolKinds.withGatesOf(kindRows, picked?.cards), bot.tafs.app.model.ConnectionWords.appName(grant, state.connectApps),
              picks = picking.picks[kindKey].orEmpty(),
              onPick = { action, kind -> picking.pick(kindKey, kindRows, action, kind) },
            )
          }
        } else if (c.draft != null && draft?.confirmed != true) {
          when {
            signsCard -> {
              ServedWords(c)
              Eyebrow(Words.Card.itsCard)
              when {
                draft != null -> {
                  // With the person's picks, the Cards as KIFF answers them with those picks written in ("You said…" lines included),
                  // once read for exactly these picks; otherwise the draft as drafted.
                  val kindKey = bot.tafs.app.model.ToolKinds.pickKey(draft)
                  val picked = LocalKindPicking.current.picked(kindKey)
                  DraftCardsView(picked ?: draft)
                  // What the taf is for is signed with it and can't be put before the person: said, with Try again, and Approve waits.
                  if (draft.jobUnshown) DraftNotRead(Words.Error.onOurSide) { actions.loadDraft(c.draft) }
                  // It connects an app that no line above names (this build couldn't read KIFF's lines): said, and no Approve.
                  else if (draft.connectsUnworded) Text(Words.Coach.cardOtherDevice, style = scaled(13, color = Theme.no), modifier = Modifier.testTag(DRAFT_CONNECTS_UNWORDED))
                  // What it may do, by kind, as KIFF classes each tool (design/coach-tool-kinds.md §2).
                  val kindRows = bot.tafs.app.model.ToolKinds.rows(draft.cards.orEmpty())
                  val picking = LocalKindPicking.current
                  // With KIFF's lines, those say what it may do, by category: no row per tool under them (design/card-lines.md).
                  if (draft.asksToolKinds) ToolKindsSection(
                    // Each row's gate from the same read as the lines above it: the picked one once it's read for these picks.
                    bot.tafs.app.model.ToolKinds.withGatesOf(kindRows, picked?.cards), bot.tafs.app.model.ConnectionWords.appName(grant, state.connectApps),
                    picks = picking.picks[bot.tafs.app.model.ToolKinds.pickKey(draft)].orEmpty(),
                    // The change sheet only while the draft isn't confirmed: a pick is signed with the confirm.
                    onPick = if (draft.confirmed != true) ({ action, kind -> picking.pick(bot.tafs.app.model.ToolKinds.pickKey(draft), kindRows, action, kind) }) else null,
                  )
                }
                // KIFF didn't give the draft: why, and Try again; Approve still waits, since the fingerprint signs its lines.
                state.draftErrors[c.draft] != null -> DraftNotRead(state.draftErrors.getValue(c.draft)) { actions.loadDraft(c.draft) }
                else -> Text(CoachWords.READING_KIFF_WORDS, style = scaled(13, color = Theme.soft))
              }
            }
            c.signs?.words?.let(bot.tafs.app.kiff.KiffMapping::shows) == true -> {
              Text(c.signs!!.words!!, style = scaled(13, FontWeight.Medium, Theme.dim))
              draft?.let { DraftLinesFolded(it, scaled(13, color = Theme.dim.copy(alpha = 0.7f))) }
            }
          }
          // Whatever tafs cloud marks it, Approve waits for the draft the card names (AppModel.approveWaits): said, never a button that
          // stays off unexplained.
          if (!signsCard && draft == null) {
            val why = state.draftErrors[c.draft]
            if (why != null) DraftNotRead(why) { actions.loadDraft(c.draft) } else Text(CoachWords.READING_KIFF_WORDS, style = scaled(13, color = Theme.soft))
          }
        } else if (c.draft == null && c.signs?.card != true && done == null) {
          // An app's first sign-in has no draft yet (a Card is drafted over the tools it brings): tafs cloud's words still say a
          // Card comes next ("Its Card: you approve it next"), so the owner knows a second approval follows.
          c.signs?.words?.takeIf(bot.tafs.app.kiff.KiffMapping::shows)?.let { Text(it, style = scaled(13, FontWeight.Medium, Theme.dim)) }
        }
        // A sign-in that asks for more than the job, said above the buttons, in tafs cloud's words (docs/chat.md).
        c.wider?.let { WiderLine(it) }
        if (changed) Text(bot.tafs.app.model.VersionWords.OUT_OF_DATE_CARD, style = scaled(13, color = Theme.amberText))
        if (!grant.digestMatches) {
          Text(CoachWords.DIGEST_MISMATCH, style = scaled(13, color = Theme.no))
        } else {
          val biometry = LocalBiometry.current
          // Approving signs with the approval key: while this phone can't, its state in the button's place. Decline still works.
          val readiness = LocalApprovalReadiness.current
          if (readiness != bot.tafs.app.model.ApprovalReadiness.Ready && !grant.needsReconnect) ApprovalsUnavailable(readiness)
          // An app connected with a key, not connected yet: the chat never takes a secret. The card opens the key sheet, outside it.
          val needsKey = grant.takesKey && !grant.connected && !grant.needsReconnect
          // The window's words only where Approve is a tap, as tafs cloud marks the card: never over one that takes the fingerprint.
          val windowWords = windowWordsFor(c, state.windowWords, state.windowSetup, setup)
          Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            if (readiness == bot.tafs.app.model.ApprovalReadiness.Ready || grant.needsReconnect) OutlineButton(
              when {
                state.connecting == grant.id -> state.connectStep ?: Words.Approval.approving
                grant.needsReconnect -> Words.Connect.signInAgain
                needsKey -> Words.Connect.giveKeyOnSheet
                windowWords != null -> Words.Approval.approve
                // Approve signs nothing on this card (`takes: "none"`): tafs cloud answers it with no step, or reads it again, so
                // the button never names the fingerprint (docs/chat.md). The fingerprint is asked only for a step that signs.
                c.signs?.nothingToSign == true -> Words.Approval.approve
                else -> Words.Approval.approveWith(biometry)
              },
              { if (needsKey) actions.openKeySheet(c, draft?.version) else if (reask != null) actions.approve(c, reask.digest, null) else actions.approve(c, grant.digest, draft?.version) },
              Modifier.weight(1f).confirms(),
              // With a profile, nothing is approved before KIFF's words for it are read and shown; with a draft, nor before it's read,
              // whatever the card's mark, nor for a moment after its lines changed.
              enabled = !busy && !bot.tafs.app.app.AppModel.approveWaits(
                c, draftRead = draft != null && draft.signable, profiled = profiled, wordsRead = words != null,
                reask = reask != null, reaskRead = reaskCard != null, changed = changed,
              ),
            )
            OutlineButton(Words.Coach.Approval.decline, { actions.answer("approval", c.id, "declined") }, Modifier.weight(1f), color = Theme.no, enabled = !busy)
          }
          // While this phone holds an approval window, KIFF's words for the next tap (kiff/tafs#494).
          windowWords?.takeIf { state.connecting == null }?.let { Text(it, style = scaled(12, color = Theme.dim)) }
          // Held by another card's approval still on its vendor's page: said, never a button that stays off unexplained.
          if (busy && state.connecting != grant.id) Text(Words.Connect.anotherApproval, style = scaled(12, color = Theme.dim))
          if (state.connecting == grant.id) {
            val app = bot.tafs.app.model.ConnectionWords.appName(grant, state.connectApps)
            if (state.vendorPageOpen) Text(waitingWords(app), style = scaled(12, color = Theme.dim))
            if (state.vendorPageLeft) ReopenSignIn(app, actions)
            Text(Words.Common.cancel, style = scaled(13, FontWeight.Medium, Theme.soft), modifier = Modifier.heightIn(min = 36.dp).tapping { actions.cancelSignIn() })
          }
        }
      }
    }
    state.coachNotes[c.id]?.let { Text(it, style = scaled(13, color = Theme.no)) }
    error?.let { Text(it, style = scaled(13, color = Theme.no)) }
  }
}

private fun toneColor(tone: String?): Color = when (tone) {
  "success" -> Theme.ok
  "warning" -> Theme.amberText
  "error" -> Theme.no
  else -> Theme.dim
}

@Composable
private fun NoticeCard(c: SetupComponent) {
  Panel(stroke = toneColor(c.tone).copy(alpha = 0.4f)) {
    c.title?.let { Text(it, style = scaled(15, FontWeight.SemiBold, Theme.ink)) }
    // A rules notice's text is every rule, one a line, with where each is kept: what the owner agrees to. Served with KIFF's rows,
    // it's only the lead-in, and the rows below are what's agreed to.
    c.text?.let { Text(it, style = scaled(14, color = Theme.soft), modifier = Modifier.testTag(NOTICE_TEXT)) }
    if (c.servesRows()) NoticeRows(c)
  }
}

/**
 * KIFF's rows on a rules notice (docs/coach.md, "The notice's rows"): KIFF's title, then each rule's title with KIFF's lines for
 * the Cards under it, then the Cards under no rule. Every word is KIFF's or the rule's; every Card served is drawn.
 */
@Composable
private fun NoticeRows(c: SetupComponent) {
  // Every word as served words are drawn (shownRow): direction marks and characters that draw nothing out, a line left empty dropped.
  bot.tafs.app.kiff.shownRow(c.cardTitle)?.let {
    Text(it, style = scaled(14, FontWeight.SemiBold, Theme.ink), modifier = Modifier.testTag(NOTICE_CARD_TITLE))
  }
  c.rowsByRule().forEach { (title, under) ->
    title?.let { Text(it, style = scaled(14, FontWeight.SemiBold, Theme.ink), modifier = Modifier.padding(top = 6.dp).testTag(NOTICE_RULE_TITLE)) }
    under.forEach { card ->
      bot.tafs.app.kiff.rowLines(card.lines).forEach { line ->
        Text(line, style = scaled(14, color = Theme.soft), modifier = Modifier.testTag(NOTICE_ROW))
      }
    }
  }
}

internal const val NOTICE_CARD_TITLE = "coach-notice-card-title"
internal const val NOTICE_RULE_TITLE = "coach-notice-rule-title"
internal const val NOTICE_ROW = "coach-notice-row"

/**
 * A proposed phone line (`phone_line`), tafs cloud's own card: its title and line, and while it waits its button, which opens the
 * taf's doors step by the route tafs cloud names, where the notice, Connect, its Card and "Get this number" are. Answered
 * (claimed, or its offer lapsed), tafs cloud's words for what came of it, and no button. Every word is tafs cloud's.
 */
@Composable
internal fun PhoneLineCardView(card: bot.tafs.app.kiff.PhoneLineCard, answered: String?, onOpen: (String) -> Unit) {
  Panel(stroke = Theme.amber.copy(alpha = 0.45f), modifier = Modifier.testTag(PHONE_LINE_CARD)) {
    Text(card.title, style = scaled(15, FontWeight.SemiBold, Theme.ink))
    Text(card.line, style = scaled(14, color = Theme.soft))
    val route = card.route
    val open = card.open
    if (answered != null) {
      Text(answered, style = scaled(13, FontWeight.Medium, Theme.dim), modifier = Modifier.testTag(PHONE_LINE_ANSWERED))
    } else if (route != null && open != null) {
      PrimaryButton(open, { onOpen(route) }, Modifier.testTag(PHONE_LINE_OPEN))
    }
  }
}

internal const val PHONE_LINE_CARD = "coach-phone-line"
internal const val PHONE_LINE_OPEN = "coach-phone-line-open"
internal const val PHONE_LINE_ANSWERED = "coach-phone-line-answered"

/** A choice between a few answers: once chosen, its buttons go quiet and say what was picked. */
@Composable
private fun ConfirmCard(
  c: SetupComponent, answered: String?, error: String?, onAnswer: (String, String, String) -> Unit, agreeable: Boolean = true,
  rulesDrawn: Boolean = false, onTryAgain: (() -> Unit)? = null,
) {
  Panel(stroke = Theme.amber.copy(alpha = 0.45f)) {
    c.title?.let { Text(it, style = scaled(15, FontWeight.SemiBold, Theme.ink)) }
    c.text?.let { Text(it, style = scaled(14, color = Theme.soft)) }
    // An option whose label shows nothing once drawn (blank, or only characters that draw nothing) is no button: nothing is answered,
    // or agreed to, under a blank (table B, B2g/B2h).
    val options = c.options.orEmpty().filter { bot.tafs.app.kiff.KiffMapping.shows(it.label) }
    error?.let { Text(it, style = scaled(13, color = Theme.no)) }
    if (answered != null) {
      Text(answered, style = scaled(13, FontWeight.Medium, Theme.dim))
    } else if (!agreeable && options.any { it.value == "agree" }) {
      // tafs cloud doesn't take its Agree: no Agree, and the card says why, under its question. Over rules drawn above it, they
      // can't be agreed to yet (tafs cloud said so); over rules this phone didn't draw, they weren't shown, so they're never agreed
      // to unseen. Try again reads the thread again. Its other answers ("Change something") agree to nothing, so they stay: the
      // owner's way out. The not-shown line is the Mac's and the iPhone's too.
      Text(if (rulesDrawn) Words.Coach.rulesNotAgreeable else Words.Coach.rulesNotShown, style = scaled(14, color = Theme.amberText), modifier = Modifier.testTag(CONFIRM_NO_RULES))
      onTryAgain?.let { retry ->
        Text(Words.Common.tryAgain, style = scaled(15, FontWeight.SemiBold, Theme.amberText),
          modifier = Modifier.heightIn(min = 44.dp).confirms().tapping { retry() }.testTag(CONFIRM_RULES_TRY_AGAIN).padding(top = 10.dp))
      }
      options.filter { it.value != "agree" }.forEach { option -> OutlineButton(option.label, { onAnswer("confirm", c.id, option.value) }, Modifier.fillMaxWidth().confirms()) }
    } else {
      // Every answer is the person's own (docs/drive.md, "Coach never confirms"): Agree above all, and a choice Coach acts on.
      options.forEach { option -> OutlineButton(option.label, { onAnswer("confirm", c.id, option.value) }, Modifier.fillMaxWidth().confirms().testTag(confirmOptionTag(option.value))) }
    }
  }
}

/**
 * A taf's own question for the person its run acts for (kiff/agents' `ask_owner`, docs/chat.md "A taf's question"): its words and
 * its choices are the taf's. A choice answers it; with choices or none, a message typed in this chat answers it too, and the run
 * goes on where it stopped. It's words, never an approval: nothing here signs, and answering it widens nothing.
 */
@Composable
internal fun AskOwnerCard(c: SetupComponent, answered: String?, error: String?, onAnswer: (String, String, String) -> Unit) {
  Panel(stroke = Theme.amber.copy(alpha = 0.45f), modifier = Modifier.testTag(ASK_OWNER_CARD + c.id)) {
    c.title?.let { Text(it, style = scaled(15, FontWeight.SemiBold, Theme.ink)) }
    c.text?.let { Text(it, style = scaled(14, color = Theme.ink)) }
    error?.let { Text(it, style = scaled(13, color = Theme.no)) }
    if (answered != null) {
      Text(answered, style = scaled(13, FontWeight.Medium, Theme.dim))
    } else {
      c.options.orEmpty().forEach { option ->
        OutlineButton(option.label, { onAnswer(bot.tafs.app.app.ASK_OWNER, c.id, option.value) }, Modifier.fillMaxWidth().testTag(askOwnerOptionTag(option.value)))
      }
    }
  }
}

internal const val ASK_OWNER_CARD = "ask-owner-"
internal fun askOwnerOptionTag(value: String) = "ask-owner-option-$value"

/** Several questions at once: every word is Coach's, and the owner may answer any in their own words. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun QuestionsCard(c: SetupComponent, answered: String?, error: String?, onAnswer: (String, String, String) -> Unit) {
  val questions = c.questions.orEmpty()
  var selection by remember(c.id) { mutableStateOf(QuestionSelection()) }
  // "Chat about this": the card folds away, and the owner talks the questions through in the chat instead (docs/coach.md).
  var chatting by remember(c.id) { mutableStateOf(false) }
  if (answered == null && chatting) {
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
      Text(Words.Coach.Questions.talking, style = scaled(13, color = Theme.soft), modifier = Modifier.weight(1f, fill = false))
      Text(Words.Coach.Questions.showAgain, style = scaled(13, FontWeight.SemiBold, Theme.amberText), modifier = Modifier.heightIn(min = 44.dp).tapping { chatting = false }.padding(top = 12.dp))
    }
    return
  }
  Panel(stroke = Theme.amber.copy(alpha = 0.45f)) {
    c.title?.let { Text(it, style = scaled(15, FontWeight.SemiBold, Theme.ink)) }
    c.text?.let { Text(it, style = scaled(14, color = Theme.soft)) }
    if (answered != null) {
      Text(answered, style = scaled(13, FontWeight.Medium, Theme.dim))
      return@Panel
    }
    error?.let { Text(it, style = scaled(13, color = Theme.no)) }
    questions.forEach { q ->
      Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(q.text, style = scaled(15, FontWeight.SemiBold, Theme.ink))
        q.note?.let { Text(it, style = scaled(12, color = Theme.dim)) }
        // A question with no choice is what only its person can type: its box stands open, with no "Something else…" to press.
        if (q.options.isNotEmpty()) FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
          q.options.forEach { option ->
            Choice(option.label, selected = option.value in selection.picked[q.id].orEmpty(), many = q.multi == true) { selection = selection.pick(q, option.value) }
          }
          Choice(Words.Coach.Questions.somethingElse, selected = q.id in selection.ownOpen, many = true) { selection = selection.toggleOwn(q) }
        }
        q.options.firstOrNull { it.value in selection.picked[q.id].orEmpty() }?.description?.let { Text(it, style = scaled(12, color = Theme.soft)) }
        if (selection.writes(q)) OwnAnswer(selection.own[q.id].orEmpty()) { selection = selection.write(q, it) }
      }
    }
    PrimaryButton(Words.Coach.Questions.send, { onAnswer("questions", c.id, selection.message(questions)) }, Modifier.confirms(), enabled = selection.complete(questions))
    Text(
      Words.Coach.Questions.chatAbout,
      style = scaled(15, FontWeight.SemiBold, Theme.amberText),
      modifier = Modifier.heightIn(min = 44.dp).tapping { chatting = true }.padding(top = 12.dp),
    )
  }
}

@Composable
private fun Choice(label: String, selected: Boolean, many: Boolean, onClick: () -> Unit) {
  val shape = RoundedCornerShape(50)
  Text(
    label,
    style = scaled(14, if (selected) FontWeight.SemiBold else FontWeight.Normal, if (selected) Theme.ink else Theme.soft),
    modifier = Modifier
      .heightIn(min = 44.dp)
      .clip(shape)
      .background(if (selected) Theme.amber.copy(alpha = 0.18f) else Color.Transparent)
      .border(BorderStroke(1.dp, if (selected) Theme.amber else Theme.line), shape)
      // TalkBack hears whether it's picked: a box where several may be, otherwise one of a few.
      .tapping(role = if (many) androidx.compose.ui.semantics.Role.Checkbox else androidx.compose.ui.semantics.Role.RadioButton, onClick = onClick)
      .semantics { this.selected = selected }
      .padding(horizontal = 10.dp, vertical = 8.dp),
  )
}

@Composable
private fun OwnAnswer(value: String, onValue: (String) -> Unit) {
  val shape = RoundedCornerShape(12.dp)
  BasicTextField(
    value = value,
    onValueChange = driveTyped(onValue),
    textStyle = scaled(15, color = Theme.ink),
    cursorBrush = SolidColor(Theme.amber),
    modifier = Modifier.fillMaxWidth().clip(shape).background(Theme.background).border(BorderStroke(1.dp, Theme.line), shape),
    decorationBox = { field ->
      androidx.compose.foundation.layout.Box(Modifier.padding(horizontal = 8.dp, vertical = 8.dp).heightIn(min = 40.dp)) {
        if (value.isEmpty()) Text(Words.Coach.Questions.inYourWords, style = scaled(15, color = Theme.dim))
        field()
      }
    },
  )
}

/** A sign-in card's line: the card's service, else the connection's app name, else "the vendor". */
/**
 * KIFF's approval-window words for [c], only when its Approve is a tap ([CoachWords.approvesAsTap]): the same answer signing
 * follows, so the button never says one thing and does another.
 */
internal fun windowWordsFor(c: SetupComponent, windowWords: String?, windowSetup: String?, setup: String?): String? =
  windowWords?.takeIf { CoachWords.approvesAsTap(c, it, windowSetup, setup) }

/**
 * Another approval holds this card's buttons: the one that runs at a time ([AppState.connecting]) is this card's own, or
 * another card's still on its vendor's page. One left (the owner came back with no link) gives way when this card is
 * approved (`AppModel.giveWayToNewApproval`), so it holds nothing here.
 */
internal fun approvalHeld(state: AppState, grantId: String?): Boolean =
  state.connecting != null && (state.connecting == grantId || !state.vendorPageLeft)

/**
 * A taf with no app's approval (docs/chat.md): it works only from its door, so its card names KIFF's draft and no grant. What's
 * drawn is KIFF's draft as read, and Approve signs that draft alone (`tafs.cards.v1`). It's offered only on tafs cloud's mark that
 * the fingerprint signs the Card (`signs.card == true`), with the draft read and holding no Card: unmarked, marked `false`, or a
 * draft with a Card, and there's no Approve, only Decline. The app infers nothing from the missing grant.
 */
@Composable
private fun NoAppApproval(c: SetupComponent, draft: bot.tafs.app.kiff.AgentDraft?, state: AppState, actions: CoachActions, busy: Boolean, setup: String?) {
  // A taf with no app: nothing of planque's to draw, so tafs cloud's checked words say what this fingerprint approves ("Set up ...",
  // no app and no Card). Only these, never words the card came with; without them, no Approve (docs/chat.md).
  val words = bot.tafs.app.app.AppModel.noAppWords(c)
  when {
    words != null -> {
      Text(words.title, style = scaled(15, FontWeight.SemiBold, Theme.ink), modifier = Modifier.testTag(NO_APP_TITLE))
      // tafs cloud's text is said of a draft with no Card: beside KIFF's Cards it isn't so, and isn't drawn.
      val beside = words.text != null && !draft?.cards.isNullOrEmpty()
      if (!beside) words.text?.let { Text(it, style = scaled(14, color = Theme.ink), modifier = Modifier.testTag(NO_APP_TEXT)) }
      ServedWords(c)
      // Its Cards, in KIFF's own lines (a phone line's number and price): what the fingerprint signs, drawn as any Card's.
      if (draft != null && !draft.cards.isNullOrEmpty() && noAppOffered(c, draft) != null) Box(Modifier.testTag(NO_APP_CARDS)) { DraftCardsView(draft) }
      // And the phone's own read of KIFF's draft, which the fingerprint signs: until it's read, or if it isn't what the words say
      // (a Card, signed already, another version), no Approve.
      val id = c.draft
      when {
        id == null -> Unit
        draft == null && state.draftErrors[id] != null -> DraftNotRead(state.draftErrors.getValue(id)) { actions.loadDraft(id) }
        draft == null -> Text(CoachWords.READING_KIFF_WORDS, style = scaled(13, color = Theme.soft))
        // A text beside Cards: the card can't be read whole, so no Approve, its words, and Try again.
        beside -> DraftNotRead(Words.Connect.approveNotRead(why = Words.Error.onOurSide), NO_APP_TEXT_BESIDE_CARDS) { actions.loadDraft(id) }
        noAppOffered(c, draft) == null -> Text(bot.tafs.app.model.VersionWords.OUT_OF_DATE_CARD, style = scaled(13, color = Theme.no), modifier = Modifier.testTag(NO_APP_DRAFT_DIFFERS))
        // What the taf is for is signed with it and can't be put before the person: said, with Try again, and Approve waits.
        draft.jobUnshown -> DraftNotRead(Words.Error.onOurSide) { actions.loadDraft(id) }
        // It connects an app that no line above names: said, and no Approve.
        draft.connectsUnworded -> Text(Words.Coach.cardOtherDevice, style = scaled(13, color = Theme.no), modifier = Modifier.testTag(DRAFT_CONNECTS_UNWORDED))
      }
    }
    // Read, and marked by tafs cloud as nothing this fingerprint can sign (`signs.card` false, no words of its own): said at once,
    // in tafs cloud's words when it sends some, with Try again for when it names what to approve. Never "Reading…" for a minute.
    bot.tafs.app.app.AppModel.unsignableNoAppCard(c) ->
      DraftNotRead(c.signs?.words?.takeIf(bot.tafs.app.kiff.KiffMapping::shows)?.let(bot.tafs.app.kiff.KiffMapping::visible) ?: Words.Connect.approveNotRead(why = Words.Error.onOurSide), NO_APP_UNSIGNABLE) { actions.retryCards() }
    // Still without its words a minute after the phone began reading it again: said, with Try again, never "Reading..." for ever.
    c.id in state.cardsNotRead -> DraftNotRead(Words.Connect.approveNotRead(why = state.connectionsError ?: Words.Error.onOurSide)) { actions.retryCards() }
    else -> Text(Words.Connect.readingAsks, style = scaled(14, color = Theme.soft))
  }
  // Approve only under both: tafs cloud's checked words and KIFF's draft as this phone read it, at the same version.
  val offered = noAppOffered(c, draft)
  val readiness = LocalApprovalReadiness.current
  if (offered != null && readiness != bot.tafs.app.model.ApprovalReadiness.Ready) ApprovalsUnavailable(readiness)
  val biometry = LocalBiometry.current
  val windowWords = windowWordsFor(c, state.windowWords, state.windowSetup, setup)
  Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
    if (offered != null && readiness == bot.tafs.app.model.ApprovalReadiness.Ready) OutlineButton(
      when {
        state.connecting == bot.tafs.app.app.AppModel.noAppConnecting(c) -> state.connectStep ?: Words.Approval.approving
        windowWords != null -> Words.Approval.approve
        else -> Words.Approval.approveWith(biometry)
      },
      { actions.approve(c, null, offered.draftVersion) },
      Modifier.weight(1f).confirms().testTag("no-app-approve-" + c.id),
      enabled = !busy && draft?.signable != false,
    )
    OutlineButton(Words.Coach.Approval.decline, { actions.answer("approval", c.id, "declined") }, Modifier.weight(1f), color = Theme.no, enabled = !busy)
  }
  windowWords?.takeIf { offered != null && state.connecting == null }?.let { Text(it, style = scaled(12, color = Theme.dim)) }
}

internal const val NO_APP_TITLE = "approval.no-app-title"
internal const val CARD_SERVED_WORDS = "approval.served-words"

/** The most of tafs cloud's line a card draws, in characters and in lines: past either it's cut, never run into the Card. */
internal const val SERVED_WORDS_MAX = 160
private const val SERVED_WORDS_LINES = 3

/**
 * tafs cloud's own line on an approval card it marks as signing (`signs.words`), such as what the taf hands its result to: drawn
 * as served, plain text, above the Card and apart from KIFF's lines (never under the Card's heading or in its style), so it's read
 * before the fingerprint and never taken for a term. It signs nothing. None served, or words that draw nothing: nothing is drawn.
 */
@Composable
private fun ServedWords(c: SetupComponent) {
  c.signs?.words?.takeIf(bot.tafs.app.kiff.KiffMapping::shows)?.let(bot.tafs.app.kiff.KiffMapping::visible)?.let {
    Text(
      it.take(SERVED_WORDS_MAX), style = scaled(13, FontWeight.Medium, Theme.dim), maxLines = SERVED_WORDS_LINES,
      overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(bottom = 6.dp).testTag(CARD_SERVED_WORDS),
    )
  }
}
internal const val NO_APP_TEXT = "approval.no-app-text"
internal const val NO_APP_CARDS = "approval.no-app-cards"
internal const val NO_APP_DRAFT_DIFFERS = "approval.no-app-draft-differs"

/** A no-app card with tafs cloud's text beside KIFF's Cards: not read whole, so no Approve, said with Try again. */
internal const val NO_APP_TEXT_BESIDE_CARDS = "approval.no-app-text-beside-cards"

/** A no-app card tafs cloud marked as nothing to sign: said at once ([AppModel.unsignableNoAppCard]). */
internal const val NO_APP_UNSIGNABLE = "approval.no-app-unsignable"

/**
 * What a no-app card offers Approve under, or none, and then no Approve. Both checks, neither alone: tafs cloud's checked words
 * (its mark, a title, a text and the version it read), and KIFF's draft as this phone read it, unsigned, holding no Card and at
 * that same version. So the "no Card" the fingerprint approves is never vouched for by the words' writer only.
 */
internal fun noAppOffered(c: SetupComponent, draft: bot.tafs.app.kiff.AgentDraft?): bot.tafs.app.app.NoAppWords? =
  bot.tafs.app.app.AppModel.noAppApprovable(c, draft)

/** Back in tafs with no link from the vendor's page: the same page again (planque takes it until its approve expires). */
@Composable
private fun ReopenSignIn(app: String?, actions: CoachActions) {
  Text(reopenWords(app), style = scaled(14, FontWeight.SemiBold, Theme.amberText), modifier = Modifier.heightIn(min = 44.dp).tapping { actions.reopenSignIn() })
}

internal fun reopenWords(app: String?): String = app?.takeIf { it.isNotBlank() }?.let { Words.Coach.SignIn.openAgainApp(it) } ?: Words.Coach.SignIn.openAgain

/** Under an open sign-in: the app by name ("If Gmail's sign-in page opened…"), "the vendor" only when no app is known. */
internal fun waitingWords(app: String?): String = app?.takeIf { it.isNotBlank() }?.let { Words.Coach.waitingForApp(it) } ?: CoachWords.WAITING_FOR_VENDOR

/**
 * Where Sign in goes: the card's service as it is (a host the owner can check), else the app by name ("Opens Gmail's sign-in"),
 * else [destination] ("the vendor's page").
 */
internal fun opensWords(service: String?, app: String?, destination: String): String = when {
  !service.isNullOrBlank() -> Words.Coach.SignIn.opens(service)
  !app.isNullOrBlank() -> Words.Coach.SignIn.opensApp(app)
  else -> Words.Coach.SignIn.opens(destination)
}

internal fun signInWords(service: String?, app: String?): String =
  (service?.takeIf { it.isNotBlank() } ?: app?.takeIf { it.isNotBlank() })?.let { Words.Coach.SignIn.at(it) } ?: Words.Coach.SignIn.atVendor

/**
 * The vendor's sign-in, for a connection the owner approved and whose sign-in was left: one confirmation opens the vendor's own
 * page. Where it goes is always the app's own words (the card's service), whatever Coach's button says.
 */
@Composable
private fun SignInCard(c: SetupComponent, state: AppState, answered: String?, error: String?, actions: CoachActions) {
  val grant = state.grants.firstOrNull { it.id == c.grant }
  // The app by name ("Sign in to Gmail"): the card's service, else the connection's app as planque and Connect apps name it;
  // "the vendor" only when neither is known (the owner's card read "Sign in at the vendor" for Gmail).
  val app = grant?.let { bot.tafs.app.model.ConnectionWords.appName(it, state.connectApps) }
  val signInAt = signInWords(c.service, app)
  val again = grant?.needsReconnect == true
  when {
    answered != null -> Text("$signInAt · $answered", style = scaled(14, FontWeight.Medium, Theme.dim))
    // A sign-in starts with an approval, which this phone can't give until a new sign-in with KIFF.
    state.approvalKeyLost -> Panel(stroke = Theme.amber.copy(alpha = 0.45f)) {
      Text(signInAt, style = scaled(15, FontWeight.SemiBold, Theme.ink))
      ApprovalKeyLine()
    }
    else -> {
      val busy = approvalHeld(state, c.grant)
      val waiting = c.grant != null && state.connecting == c.grant
      Panel(stroke = Theme.amber.copy(alpha = 0.45f)) {
        Eyebrow(Words.Coach.SignIn.eyebrow, Theme.amberText)
        Text(grant?.takeIf { again }?.statusWords ?: signInAt, style = scaled(20, FontWeight.Bold, Theme.ink, display = true))
        Text(c.note ?: CoachWords.SIGN_IN_NOTE, style = scaled(14, color = Theme.soft))
        c.wider?.let { WiderLine(it) }
        PrimaryButton(
          when {
            waiting -> state.connectStep ?: Words.Connect.openingSignIn
            again -> Words.Connect.signInAgain
            else -> c.yes ?: c.service?.let { Words.Coach.SignIn.open(it) } ?: Words.Coach.SignIn.openSignIn
          },
          { actions.signInAgain(c) },
          enabled = !busy && c.grant != null,
        )
        Text(opensWords(c.service, app, c.destination), style = scaled(12, color = Theme.dim, mono = true))
        if (busy && !waiting) Text(Words.Connect.anotherApproval, style = scaled(12, color = Theme.dim))
        if (waiting) {
          if (state.vendorPageOpen) Text(waitingWords(app ?: c.service), style = scaled(12, color = Theme.dim))
          if (state.vendorPageLeft) ReopenSignIn(app ?: c.service, actions)
          Text(Words.Common.cancel, style = scaled(13, FontWeight.Medium, Theme.soft), modifier = Modifier.heightIn(min = 36.dp).tapping { actions.cancelSignIn() })
        } else {
          Text(
            c.no ?: Words.Common.notNow,
            style = scaled(14, color = Theme.dim),
            modifier = Modifier.heightIn(min = 44.dp).tapping(enabled = !busy) { actions.answer("sign_in", c.id, "not now") },
          )
        }
        // A sign-in whose grant still can't be read a minute on: said, with Try again, never a button that stays off unexplained.
        if (grant == null && c.id in state.cardsNotRead) {
          DraftNotRead(Words.Connect.approveNotRead(why = state.connectionsError ?: Words.Error.onOurSide)) { actions.retryCards() }
        }
        state.coachNotes[c.id]?.let { Text(it, style = scaled(13, color = Theme.no)) }
        error?.let { Text(it, style = scaled(13, color = Theme.no)) }
      }
    }
  }
}

/**
 * Coach's hand-over of a new taf. tafs cloud sets it up and answers the card; the card says what came of it: set up, with Open;
 * why it wasn't, with no Try again, since Coach hands it over again itself; or, until the answer comes, that it's being set up.
 */
@Composable
private fun HandOverCard(shown: ShownComponent, state: AppState, actions: CoachActions) {
  val c = shown.component
  val taf = c.taf ?: return
  // The name the taf got, once listed: tafs cloud gives a taken name the first free "<name> 2", so Coach's may name another taf.
  val id = shown.answer?.outcome?.tafId
  val listed = state.tafs.firstOrNull { it.id == taf.agent || (id != null && it.cloudId == id) }
  val name = listed?.name ?: taf.name
  Panel(stroke = Theme.ok.copy(alpha = 0.45f)) {
    Eyebrow(Words.Coach.Result.setUp(name), Theme.ok)
    c.text?.let { Text(it, style = scaled(15, color = Theme.ink)) }
    // Coach's list of the taf's tools names them by id only: the taf's page has its Card in KIFF's words.
    when (val h = CoachWords.handOver(shown.answer, listed != null)) {
      CoachWords.HandOver.SetUp ->
        if (listed != null) {
          PrimaryButton(if (listed.name != taf.name) Words.Coach.Result.open(name) else c.yes ?: Words.Coach.Result.seeIt(name), { actions.openTaf(listed.id) })
          // Made, with no plan yet: nothing runs until there is one, in tafs cloud's words.
          shown.answer?.outcome?.planNeeded?.words?.takeIf { it.isNotBlank() }?.let {
            Text(it, style = scaled(14, FontWeight.SemiBold, Theme.amberText))
            // Where to do it, one tap away: Plan & usage, where a plan is chosen.
            OutlineButton(Words.Usage.choosePlan, actions.openPlan, Modifier.fillMaxWidth())
          }
          // The first run's one offer of alerts, now that a taf can ask for something: a held call never reaches nobody.
          if (state.offersAlerts) AlertsOffer(actions)
        } else Text(CoachWords.settingUp(name), style = scaled(13, color = Theme.dim))
      is CoachWords.HandOver.Failed -> {
        Text(CoachWords.notSetUp(taf.name, h.why), style = scaled(13, color = Theme.no))
        Text(CoachWords.COACH_KNOWS, style = scaled(13, color = Theme.dim))
      }
      CoachWords.HandOver.SettingUp -> Text(CoachWords.settingUp(name), style = scaled(13, color = Theme.dim))
    }
  }
}

/** Alerts, offered once on a new taf's card: what they're for, Turn on alerts, and Not now. */
@Composable
private fun AlertsOffer(actions: CoachActions) {
  Column(Modifier.fillMaxWidth().padding(top = 8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
    Text(Words.Alert.prompt, style = scaled(14, color = Theme.ink))
    OutlineButton(Words.Settings.AlertsOff.turnOn, actions.turnOnAlerts, Modifier.fillMaxWidth(), color = Theme.amberText)
    Text(
      Words.Common.notNow,
      style = scaled(14, color = Theme.dim),
      modifier = Modifier.heightIn(min = 44.dp).tapping(onClick = actions.notNowAlerts),
    )
  }
}

/**
 * An improvement's result: the taf's next version, which tafs cloud makes and answers the card with, to try and switch to from
 * its Versions. Nothing goes live. Its button says what it opens: the version, never the taf.
 */
@Composable
private fun ImprovementCard(shown: ShownComponent, state: AppState, actions: CoachActions) {
  val c = shown.component
  val taf = c.taf ?: return
  val improved = state.tafs.firstOrNull { it.cloudId == taf.improves || it.id == taf.improves || it.id == taf.agent }
  Panel(stroke = Theme.ok.copy(alpha = 0.45f)) {
    Eyebrow(Words.Coach.Result.newVersion(improved?.name ?: taf.name), Theme.ok)
    c.text?.let { Text(it, style = scaled(15, color = Theme.ink)) }
    taf.note?.takeIf { it.isNotEmpty() }?.let { Text(it, style = scaled(13, color = Theme.soft)) }
    when (val made = CoachWords.improvement(shown.answer)) {
      is CoachWords.Improvement.Made ->
        if (improved != null) PrimaryButton(Words.Coach.Result.seeVersion(made.version.toString()), { actions.openVersions(improved.id) })
        else Text(Words.Coach.Result.versionMade(made.version.toString()), style = scaled(13, color = Theme.dim))
      is CoachWords.Improvement.Failed -> {
        Text(CoachWords.notImproved(improved?.name ?: taf.name, made.why), style = scaled(13, color = Theme.no))
        Text(CoachWords.COACH_KNOWS, style = scaled(13, color = Theme.dim))
      }
      CoachWords.Improvement.Preparing -> PrimaryButton(Words.Coach.Result.preparing, {}, enabled = false)
    }
  }
}

/**
 * KIFF's words for a connection's profile (KIFF's profile contract, `kiff.words.v1`), each line verbatim and in KIFF's order. Its kind only styles it: what
 * KIFF can't check, probation and an unpinned vendor are in amber, so they're seen before approving.
 */
@Composable
fun ProfileWordsLines(words: bot.tafs.app.kiff.ProfileWords) {
  Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
    words.lines.forEach { line ->
      Text(line.text, style = scaled(13, color = if (line.caution) Theme.amberText else Theme.ink))
    }
  }
}

/**
 * Coach's app-event card (approvals in Coach): after a version goes live, one card for each app event it waits on, so the person
 * approves it where they are. Everything is the live dial's: the stop's label, words and state, and its Approve is the dial's own:
 * the same sheet as When's ([EventApprovalSheet]: what it listens to and its filters, exactly as they'll be subscribed), then
 * [CoachActions.approveEvent] (the approval key, then planque, then tafs cloud's record), so nothing is approved unseen. Only a
 * person who manages the taf gets Approve and Not now, as on the dial. Whether it's approved is tafs cloud's answer. A card whose
 * version is no longer the live one says a newer dial replaced it and approves nothing.
 */
@Composable
private fun AppEventCard(c: SetupComponent, state: AppState, answered: String?, error: String?, actions: CoachActions) {
  val taf = c.knobTaf?.let { id -> state.tafs.firstOrNull { it.cloudId == id || it.id == id } }
  val scope = rememberCoroutineScope()
  // The stop whose sheet is open: its filters shown before anything is signed.
  var approving by remember(c.id) { mutableStateOf(false) }
  if (taf != null) LaunchedEffect(taf.id, c.version) { actions.loadKnob(taf.id) }
  else c.knobTaf?.let { id -> LaunchedEffect(id) { actions.readTafsFor(id) } }
  val unread = taf?.let { (actions.knobUnread?.collectAsState()?.value ?: emptyMap())[it.id] }
  val missing = missingTaf(c, taf, actions)
  if (answered != null) {
    Text(answered, style = scaled(14, FontWeight.Medium, Theme.dim), maxLines = 1, overflow = TextOverflow.Ellipsis)
    return
  }
  val knob = taf?.let { state.knobs[it.id] }
  val stop = c.trigger?.let { knob?.item(it) }?.takeIf { it.kind == "app_event" }
  Panel(stroke = Theme.amber.copy(alpha = 0.45f)) {
    when {
      taf != null && knob == null && unread != null -> KnobUnread(unread) { scope.launch { actions.loadKnob(taf.id) } }
      taf == null && missing != null -> TafMissing(missing.second) { scope.launch { actions.readTafsAgain(missing.first) } }
      taf == null || knob == null -> Text(Words.Common.loading, style = scaled(14, color = Theme.soft))
      // Not the live dial's any more, no version to check it against, or no such stop on it: nothing to approve here.
      stop == null || c.version == null || knob.version != c.version -> Text(bot.tafs.app.model.KnobWords.REPLACED, style = scaled(14, color = Theme.soft))
      else -> {
        Eyebrow(stop.label, Theme.amberText)
        // Which taf this wakes, by its own name: Coach names the taf by id, and the person sees whose event they approve.
        Text(taf.name, style = scaled(15, FontWeight.Bold, Theme.ink))
        Text(stop.words, style = scaled(14, color = Theme.ink))
        if (stop.approval?.needed != true) {
          // Approved, in tafs cloud's word for it.
          stop.state?.takeIf { it.isNotBlank() }?.let { Text(it, style = scaled(13, FontWeight.SemiBold, Theme.soft)) }
        } else if (state.manages(taf.id)) {
          error?.let { Text(it, style = scaled(13, color = Theme.no)) }
          state.knobErrors[taf.id]?.let { Text(it, style = scaled(13, color = Theme.no)) }
          val busy = taf.id in state.approvingEvent
          Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            ApprovalGate {
              OutlineButton(
                stop.tap?.takeIf { it.isNotBlank() } ?: bot.tafs.app.model.KnobWords.APPROVE_ONCE,
                { approving = true },
                Modifier.weight(1f).confirms(),
                enabled = !busy,
              )
            }
            OutlineButton(Words.Common.notNow, { actions.answer("app_event", c.id, "declined") }, Modifier.weight(1f), color = Theme.soft, enabled = !busy)
          }
          if (approving) {
            EventApprovalSheet(
              stop, busy = busy, error = state.knobErrors[taf.id],
              onApprove = {
                scope.launch {
                  if (actions.approveEvent(taf.id, stop.id)) {
                    approving = false
                    actions.answer("app_event", c.id, "approved")
                  }
                }
              },
              onClose = { approving = false },
            )
          }
        }
      }
    }
  }
}

/**
 * Coach's dial card (K4): the dial Coach drafted for a taf, drawn from that taf's knob `draft` while it's this card's version.
 * Wakes it, When and Results go in tafs cloud's words; one confirmation makes it live (the version switch, with the fingerprint
 * where the Card changes); Change goes back to Coach. Once its version is live it says so; a newer draft replaces it.
 */
/** A taf's dial that couldn't be read, on a card that waits for it: why, and Try again. */
@Composable
private fun KnobUnread(why: String, tryAgain: () -> Unit) {
  Text(Words.Knob.dialCouldNotRead(why = why), style = scaled(14, color = Theme.no), modifier = Modifier.testTag(KNOB_UNREAD))
  OutlineButton(Words.Common.tryAgain, tryAgain, Modifier.fillMaxWidth())
}

/** The tag on a card's line that its taf's dial couldn't be read ([KnobUnread]). */
internal const val KNOB_UNREAD = "knob-unread"

/**
 * A card's taf that the list still didn't hold once looked for: the card's taf id and the line it says ([AppModel.tafsMissing]),
 * or null while it's still looked for or is listed.
 */
@Composable
private fun missingTaf(c: SetupComponent, taf: bot.tafs.app.model.Taf?, actions: CoachActions): Pair<String, String>? {
  val all = actions.tafsMissing?.collectAsState()?.value ?: emptyMap()
  val id = c.knobTaf ?: return null
  if (taf != null) return null
  return all[id]?.let { id to it }
}

/** A card whose taf the list didn't hold once looked for: why, and Try again, which looks once more. */
@Composable
private fun TafMissing(line: String, tryAgain: () -> Unit) {
  Text(line, style = scaled(14, color = Theme.no), modifier = Modifier.testTag(TAF_MISSING))
  OutlineButton(Words.Common.tryAgain, tryAgain, Modifier.fillMaxWidth())
}

/** The tag on a card's line that its taf isn't on this phone's list ([TafMissing]). */
internal const val TAF_MISSING = "taf-missing"

@Composable
private fun KnobDraftCard(c: SetupComponent, state: AppState, answered: String?, error: String?, actions: CoachActions) {
  val taf = c.knobTaf?.let { id -> state.tafs.firstOrNull { it.cloudId == id || it.id == id } }
  val scope = rememberCoroutineScope()
  if (taf != null) LaunchedEffect(taf.id, c.version) { actions.loadKnob(taf.id) }
  else c.knobTaf?.let { id -> LaunchedEffect(id) { actions.readTafsFor(id) } }
  val unread = taf?.let { (actions.knobUnread?.collectAsState()?.value ?: emptyMap())[it.id] }
  val missing = missingTaf(c, taf, actions)
  if (answered != null) {
    Text(answered, style = scaled(14, FontWeight.Medium, Theme.dim), maxLines = 1, overflow = TextOverflow.Ellipsis)
    return
  }
  val draft = taf?.let { state.knobs[it.id]?.draft }
  Panel(stroke = Theme.amber.copy(alpha = 0.45f)) {
    Eyebrow(taf?.let { bot.tafs.app.model.KnobWords.draftTitle(it.name) } ?: bot.tafs.app.model.KnobWords.DRAFT, Theme.amberText)
    when {
      taf != null && state.knobs[taf.id] == null && unread != null -> KnobUnread(unread) { scope.launch { actions.loadKnob(taf.id) } }
      taf == null && missing != null -> TafMissing(missing.second) { scope.launch { actions.readTafsAgain(missing.first) } }
      taf == null || state.knobs[taf.id] == null -> Text(bot.tafs.app.model.KnobWords.READING_DRAFT, style = scaled(14, color = Theme.soft))
      // This card's version is the live one now.
      c.version != null && state.knobs[taf.id]?.version == c.version && draft?.version != c.version -> Text(bot.tafs.app.model.KnobWords.LIVE, style = scaled(14, color = Theme.soft))
      draft == null || (c.version != null && draft.version != c.version) -> Text(bot.tafs.app.model.KnobWords.REPLACED, style = scaled(14, color = Theme.soft))
      else -> {
        // By connection, as tafs cloud groups it (each app's lines, then This taf); by ring from one that doesn't group yet.
        val rings = listOf(bot.tafs.app.model.KnobRing.Kind.WakesIt, bot.tafs.app.model.KnobRing.Kind.What, bot.tafs.app.model.KnobRing.Kind.ResultsGo)
        if (draft.groups.isNotEmpty()) {
          draft.groups.forEach { group ->
            Text(group.name.ifBlank { bot.tafs.app.model.KnobWords.THIS_TAF }, style = scaled(14, FontWeight.Bold, Theme.ink))
            rings.zip(listOf(group.wakes, group.what, group.results)).filter { it.second.isNotEmpty() }.forEach { (ring, lines) ->
              Text(ring.title, style = scaled(12, FontWeight.SemiBold, KnobColors.of(ring)))
              lines.forEach { Text(it, style = scaled(14, color = Theme.ink)) }
            }
          }
        } else {
          rings.zip(listOf(draft.wakes, draft.what, draft.results)).filter { it.second.isNotEmpty() }.forEach { (ring, lines) ->
            Text(ring.title, style = scaled(13, FontWeight.SemiBold, KnobColors.of(ring)))
            lines.forEach { Text(it, style = scaled(14, color = Theme.ink)) }
          }
          if (draft.wakes.isEmpty() && draft.what.isEmpty() && draft.results.isEmpty()) draft.lines.forEach { Text(it, style = scaled(14, color = Theme.ink)) }
        }
        error?.let { Text(it, style = scaled(13, color = Theme.no)) }
        state.knobErrors[taf.id]?.let { Text(it, style = scaled(13, color = Theme.no)) }
        val busy = taf.id in state.switchingVersion
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
          ApprovalGate {
            OutlineButton(
              if (busy) Words.Coach.makingLive else bot.tafs.app.model.KnobWords.confirmWith(LocalBiometry.current),
              { scope.launch { if (actions.confirmKnob(taf.id)) actions.answer("knob", c.id, "approved") } },
              Modifier.weight(1f).confirms(),
              enabled = !busy,
            )
          }
          OutlineButton(bot.tafs.app.model.KnobWords.CHANGE, { actions.answer("knob", c.id, "change") }, Modifier.weight(1f), color = Theme.soft, enabled = !busy)
        }
        Text(bot.tafs.app.model.KnobWords.ONE_CONFIRMATION, style = scaled(12, color = Theme.dim))
      }
    }
  }
}

/**
 * Coach asks to drive the app for one request (docs/drive.md): the request in the person's words, Approve (the approval key, behind
 * the fingerprint: a driven touch on it is refused, as on every confirming control) and Not now. There's no standing approval:
 * the next request asks again.
 */
@Composable
private fun DriveCard(shown: ShownComponent, state: AppState, answered: String?, error: String?, actions: CoachActions) {
  val c = shown.component
  val task = (c.text ?: c.title).orEmpty()
  if (answered != null) {
    Text("${bot.tafs.app.drive.DriveWords.DRIVE_CARD} · $answered · $task", style = scaled(14, FontWeight.Medium, Theme.dim), maxLines = 1, overflow = TextOverflow.Ellipsis)
    return
  }
  val starting = state.driveStarting == shown.ref
  Panel(stroke = Theme.amber.copy(alpha = 0.45f)) {
    Eyebrow(bot.tafs.app.drive.DriveWords.DRIVE_CARD, Theme.amberText)
    Text(task, style = scaled(15, FontWeight.SemiBold, Theme.ink))
    Text(bot.tafs.app.drive.DriveWords.DRIVE_NOTE, style = scaled(13, color = Theme.soft))
    val biometry = LocalBiometry.current
    val readiness = LocalApprovalReadiness.current
    if (readiness != bot.tafs.app.model.ApprovalReadiness.Ready) ApprovalsUnavailable(readiness)
    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
      if (readiness == bot.tafs.app.model.ApprovalReadiness.Ready) OutlineButton(
        if (starting) Words.Approval.approving else Words.Approval.approveWith(biometry),
        { actions.approveDrive(c) },
        Modifier.weight(1f).confirms(),
        enabled = state.driveStarting == null,
      )
      OutlineButton(Words.Common.notNow, { actions.answer("drive", c.id, "declined") }, Modifier.weight(1f), color = Theme.soft, enabled = !starting)
    }
    state.coachNotes[c.id]?.let { Text(it, style = scaled(13, color = Theme.no)) }
    error?.let { Text(it, style = scaled(13, color = Theme.no)) }
  }
}

/**
 * A drive's end in Coach's chat, where it happened (kiff/tafs#568): the request, why it ended, and tafs cloud's record of each
 * step, in a line. It's the thread's, kept with it, so it never needs closing.
 */
@Composable
fun DriveRecapCard(recap: bot.tafs.app.drive.DriveRecap) {
  Panel {
    Eyebrow(bot.tafs.app.drive.DriveWords.WHAT_I_DID)
    Text(recap.task, style = scaled(15, FontWeight.SemiBold, Theme.ink))
    Text(recap.words, style = scaled(13, color = Theme.soft))
    if (recap.steps.isEmpty()) Text(bot.tafs.app.drive.DriveWords.NO_STEPS, style = scaled(13, color = Theme.dim))
    recap.steps.forEach { step ->
      val what = step.touched?.let { t -> listOfNotNull(t.words, t.taf).joinToString(" · ") }
      Text("• " + step.line + (what?.let { " · $it" } ?: ""), style = scaled(13, color = Theme.ink))
    }
  }
}

/** KIFF's draft for an approval card couldn't be read: why, in KIFF's words, and Try again. */
@Composable
private fun DraftNotRead(why: String, tag: String? = null, retry: suspend () -> Unit) {
  val scope = androidx.compose.runtime.rememberCoroutineScope()
  Text(why, style = scaled(13, color = Theme.no), modifier = if (tag != null) Modifier.testTag(tag) else Modifier)
  Text(
    Words.Common.tryAgain,
    style = scaled(13, FontWeight.SemiBold, Theme.amberText),
    modifier = Modifier.heightIn(min = 44.dp).tapping { scope.launch { retry() } }.padding(vertical = 10.dp).testTag("card.draft.retry"),
  )
}

/** A sign-in wider than the job, in tafs cloud's words (`wider.words`): above the card's buttons, so no card stands unsaid. */
@Composable
private fun WiderLine(words: String) {
  Text(words, style = scaled(14, FontWeight.Medium, Theme.amberText), modifier = Modifier.testTag("card.wider"))
}

/** Board 7's moment (as iOS's `SetupChatView.starts`): Coach isn't improving a taf, and there's at most one taf yet. */
internal fun coachFirst(state: AppState): Boolean = state.coachImproving == null && state.tafs.size <= 1

/** A Coach confirm card's answer button, by its value (`confirm-option-agree`). */
internal fun confirmOptionTag(value: String) = "confirm-option-$value"

/** Said on Coach's card in Approve's place when the draft connects an app that no line of KIFF's names. */
internal const val DRAFT_CONNECTS_UNWORDED = "draft-connects-unworded"
