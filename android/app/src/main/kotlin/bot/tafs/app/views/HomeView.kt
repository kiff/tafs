package bot.tafs.app.views

import bot.tafs.app.design.forward
import bot.tafs.app.model.Words
import bot.tafs.app.model.HomeWords
import bot.tafs.app.model.TafState
import bot.tafs.app.model.ListOrder
import androidx.compose.runtime.SideEffect
import bot.tafs.app.model.answerByWords
import bot.tafs.app.model.dayTitle
import bot.tafs.app.model.localDate
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.heightIn
import androidx.compose.ui.graphics.Color
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.clearAndSetSemantics
import bot.tafs.app.R
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import bot.tafs.app.design.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import kotlinx.coroutines.launch
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.design.Panel
import bot.tafs.app.design.tapping
import bot.tafs.app.design.Dot
import bot.tafs.app.design.Eyebrow
import bot.tafs.app.design.Mascot
import bot.tafs.app.design.Meter
import bot.tafs.app.design.OutlineButton
import bot.tafs.app.design.PrimaryButton
import androidx.compose.ui.platform.testTag
import bot.tafs.app.drive.confirms
import bot.tafs.app.design.StateChip
import bot.tafs.app.design.TafAvatar
import bot.tafs.app.design.Theme
import bot.tafs.app.design.scaled
import bot.tafs.app.model.HeldCall
import bot.tafs.app.model.Money
import bot.tafs.app.model.Taf
import bot.tafs.app.model.UsageWords
import bot.tafs.app.design.PageWidth
import bot.tafs.app.design.pageColumn

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HomeView(
  state: AppState,
  onNeedsYou: () -> Unit,
  onPlayNext: suspend () -> Unit,
  onOpenTaf: (String) -> Unit,
  /** Opens the calendar of the tafs' scheduled work (kiff/tafs#534); null when there's none to open (the sample, or no tafs). */
  onCalendar: (() -> Unit)? = null,
  onHaltAll: () -> Unit,
  /** A halted taf's chip: Halt, where it's resumed ("Halted · resume it from Halt"). */
  onHalted: (String) -> Unit = {},
  /** "Finish setting up" on another agent whose setup stopped partway: Coach's chat where it stopped. */
  onFinishSetup: ((bot.tafs.app.kiff.HomeFinish) -> Unit)? = null,
  /** Discard on a taf being set up, for the person who started it: asked first in tafs cloud's words; null in the sample. */
  onDiscardSetup: ((String) -> Unit)? = null,
  /** Opens Plan & usage, from the plan's line when it needs the owner. */
  onUsage: () -> Unit = {},
  /** Opens a recipe's sheet, from Home's list with no taf, or the strip under the tafs list. */
  onRecipe: (bot.tafs.app.kiff.Recipe) -> Unit = {},
  /** + New: every job a taf can take (docs/android-app.md); null where there's no gallery to open. */
  onNewTaf: (() -> Unit)? = null,
  /** Explore jobs and See all jobs: every job, to browse, with nothing created; null where there's no gallery to open. */
  onExplore: (() -> Unit)? = null,
  /** "Say it in your own words", first on Home: Coach, empty, to build the taf with the person. */
  onOwnWords: (() -> Unit)? = null,
  /** A first taf to try's Set it up with Coach: its words into Coach's box. */
  onFirstTaf: ((String) -> Unit)? = null,
  /** A mission's Log, from its row on the list filtered to its label (Missions v2.1); null where there's none to open. */
  onMissionLog: ((bot.tafs.app.kiff.HomeLabelMission) -> Unit)? = null,
  /** How tafs works (docs/onboarding.md): the cards again, from the first Home. */
  onHowItWorks: (() -> Unit)? = null,
  /** "Get tafs ready" (app 1.2): tafs cloud's steps while Home shows them (null otherwise), a step's button, and Hide. */
  ready: bot.tafs.app.kiff.Ready? = null,
  onReadyStep: (String) -> Unit = {},
  readyWorking: String? = null,
  onReadyHide: () -> Unit = {},
  /** The computer whose ask waits for this phone's yes, named as Needs you names it; null when none waits. */
  askWaiting: String? = null,
  modifier: Modifier = Modifier,
) {
  // Pulling to refresh plays the sample's next round; signed in, it reads KIFF again.
  val sample = state.mode == Mode.sample
  var refreshing by remember { mutableStateOf(false) }
  val pullScope = rememberCoroutineScope()
  // The order the list last showed, held while it's on screen (ListOrder): starting afresh on a pull, and when the app comes back.
  val shownOrder = remember { mutableStateOf<ListOrder.Shown?>(null) }
  val waiting = state.waitingOnOwner
  val order = ListOrder.hold(shownOrder.value, state.listedTafs.map { it.id }, waiting)
  SideEffect { shownOrder.value = ListOrder.Shown(order, waiting) }
  androidx.lifecycle.compose.LifecycleEventEffect(androidx.lifecycle.Lifecycle.Event.ON_RESUME) { shownOrder.value = null }
  PullToRefreshBox(
    isRefreshing = refreshing,
    onRefresh = {
      pullScope.launch {
        refreshing = true
        try { onPlayNext() } finally {
          refreshing = false
          shownOrder.value = null
        }
      }
    },
    modifier = modifier.fillMaxSize(),
  ) {
    // The label the list is filtered to: All every time the list opens (docs/android-app.md, Labels).
    var labelId by remember { mutableStateOf<String?>(null) }
    val label = chosenLabel(state.labels, labelId)
    LazyColumn(
      Modifier.pageColumn(PageWidth.List).fillMaxSize().statusBarsPadding(),
      contentPadding = PaddingValues(horizontal = 20.dp, vertical = 12.dp),
      verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
      item {
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
          Header(state.accountLabel, onCalendar)
          // KIFF can't be reached just now: said quietly, under the account's name.
          state.unreachable?.let { UnreachableLine(it, state.retryingRefresh) }
          // The phone can't approve until a new sign-in: one calm line, said at launch rather than after a tap.
          if (state.mode == Mode.kiff && state.approvalKeyLost) ApprovalKeyLine(Modifier.padding(top = 4.dp))
          // A computer waits for this phone's yes: said first, since it runs out in minutes, and a tap opens Needs you, where it stands first.
          askWaiting?.let { device ->
            Text(Words.Approval.askWaitingHome(device), style = scaled(15, FontWeight.SemiBold, Theme.amberText),
              modifier = Modifier.heightIn(min = 44.dp).tapping { onNeedsYou() }.padding(vertical = 10.dp).testTag(HOME_ASK_WAITING))
          }
          // The plan, only when it needs the person (tafs cloud's `home_line`). Home stays about the tafs.
          if (state.mode == Mode.kiff) state.balance?.let { b -> b.homeLine?.let { PlanLine(it, b.planTone, onUsage) } }
          // A newer tafs on the track: one tap to update, then one to restart into it.
          UpdateLine()
        }
      }
      // "Get tafs ready", at the top of Home until every step tafs cloud lists is done or this phone hides it.
      if (state.mode == Mode.kiff && ready != null) item { ReadyChecklist(ready, onStep = onReadyStep, onHide = onReadyHide, working = readyWorking) }
      if (sample) {
        item {
          // The welcome's line isn't repeated here: Home says what's running (the tagline is in Settings, About).
          Headline(state)
        }
        // Needs you, one entrance (the design book's page 2, as the iPhone's): the count, then up to two waiting jobs whole.
        homeQueue(state).takeIf { it.isNotEmpty() }?.let { queue -> item { NeedsYouQueue(state.needsYouWords, queue, onNeedsYou) } }
        item { Column(verticalArrangement = Arrangement.spacedBy(8.dp)) { state.tafs.forEach { taf -> TafRow(taf, onHalted = { onHalted(taf.id) }) { onOpenTaf(taf.id) } } } }
        item { OutlineButton(Words.Sample.playNext, { pullScope.launch { onPlayNext() } }, Modifier.fillMaxWidth(), color = Theme.soft) }
        item {
          Text(
            HomeWords.SAMPLE_FOOT,
            style = scaled(12, color = Theme.dim),
          )
        }
      } else {
        item {
          Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
              Spacer(Modifier.weight(1f))
              // + New: the gallery of every job, also once a taf runs. tafs cloud's words, else the app's own.
              if (onNewTaf != null && state.mayUseCoach) {
                Text(
                  "+ " + HomeWords.newTaf(state.gallery),
                  // "+ taf …" starts with a Latin word: drawn in the screen's direction, the + leads an Arabic line too.
                  style = scaled(15, FontWeight.SemiBold, Theme.amberText),
                  modifier = Modifier.heightIn(min = 44.dp).tapping(onClick = onNewTaf).padding(horizontal = 4.dp, vertical = 10.dp),
                )
              }
            }
            // A new account's Home leads with the jobs: "0 tafs working" and "Nothing needs you" say nothing yet.
            if (!state.homeLeadsWithRecipes) Headline(state, label)
            // The account's labels: All, then each with its count; none, and no row.
            if (state.mode == Mode.kiff && state.listLoaded) LabelRow(state.labels, allWords(state.labelsAll), state.listedTafs.size, label?.id) { labelId = it }
            // Explore jobs: every job to read, with nothing created, with or without a taf, and with no Coach needed. Only when tafs
            // cloud sends its words: it leaves them out while Home already lists every job.
            if (onExplore != null) HomeWords.exploreRow(state.gallery)?.let { ExploreRow(it, onExplore) }
          }
        }
        // Filtered to a mission's label: the mission's row, with its goal and Log (Missions v2.1, mockup §3).
        label?.mission?.takeIf { it.id.isNotBlank() && onMissionLog != null }?.let { mission ->
          item { MissionRow(mission) { onMissionLog?.invoke(mission) } }
        }
        // Needs you, one entrance (the design book's page 2, as the iPhone's): the count, then up to two waiting jobs whole.
        homeQueue(state).takeIf { it.isNotEmpty() }?.let { queue -> item { NeedsYouQueue(state.needsYouWords, queue, onNeedsYou) } }
        // Theirs first, then, apart, the ones shared with them to use (as on iPhone and iPad, kiff/tafs#306). Each keeps the
        // list's order, and the label filters both.
        val byId = onLabel(state.listedTafs, label?.id).associateBy { it.id }
        val listed: @Composable (Taf) -> Unit = { taf ->
          TafRow(taf, state.signedOut(taf.id)?.let(bot.tafs.app.model.ConnectionWords::signedOut), onHalted = { onHalted(taf.id) }, tags = labelTags(taf, state.labels)) { onOpenTaf(taf.id) }
        }
        val (own, shared) = state.sections(order.mapNotNull(byId::get))
        item {
          Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            own.forEach { taf -> listed(taf) }
          }
        }
        if (label == null && state.settingUp.isNotEmpty()) {
          // Tafs whose setup stopped partway, among the tafs: by name, tafs cloud's "Finish setting up", and no state, since it
          // doesn't run yet. A tap opens Coach where it stopped, for someone who may use Coach.
          item {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
              state.settingUp.forEach { taf ->
                val finish = taf.finish?.takeIf { state.mayUseCoach && it.taf == state.coachCloudId }
                // Only a Finish opens it; with none, tafs cloud's note says why, and the row takes no tap.
                val opens = finish != null && onFinishSetup != null
                TafRow(taf, showState = false, tappable = opens, lineLines = 3) { if (finish != null && onFinishSetup != null) onFinishSetup(finish) }
                // Discard beside it, only when tafs cloud sends it (to the person who started it), with every word its own.
                val discard = taf.discard
                if (discard != null && onDiscardSetup != null) DiscardSetup(taf.id, discard.words, onDiscardSetup)
              }
            }
          }
        }
        if (shared.isNotEmpty()) {
          // Shared with this person to use, not theirs to manage: under its own heading, after their own and those being set up.
          item {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
              Eyebrow(Words.Home.sharedYou)
              shared.forEach { taf -> listed(taf) }
            }
          }
        }
        // A few jobs the account doesn't run yet, under its tafs, as tafs cloud picks them (docs/android-app.md).
        val gallery = state.gallery
        if (gallery != null && state.tafs.isNotEmpty() && state.mayUseCoach && gallery.stripRecipes.isNotEmpty()) item { JobStrip(gallery, onRecipe, onExplore) }
        if (label == null && state.otherAgents.isNotEmpty()) {
          // Agents made through KIFF's API, not run by tafs: their Cards, apart.
          item {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
              Eyebrow(Words.Home.otherAgents)
              state.otherAgents.forEach { taf ->
                // Only Coach's own chat, for someone who may use Coach (as on iPhone and iPad): anything else opens as before.
                val finish = taf.finish?.takeIf { state.mayUseCoach && it.taf == state.coachCloudId }
                TafRow(taf, onHalted = { onHalted(taf.id) }) { if (finish != null && onFinishSetup != null) onFinishSetup(finish) else onOpenTaf(taf.id) }
              }
            }
          }
        }
        if (state.listLoaded && !state.listUnread && state.tafs.isEmpty()) {
          // tafs cloud says what Home shows with no taf: the recipes under its line, or its empty line (docs/android-app.md).
          val recipes = state.recipes
          val labels = recipes?.labels
          item {
            if (state.homeLeadsWithRecipes && recipes != null && labels != null) {
              HomeRecipes(recipes, labels, onRecipe, onOwnWords.takeIf { state.mayUseCoach }, onFirstTaf.takeIf { state.mayUseCoach })
            } else {
              // No taf and no job listed: the owner's board 2, above Home's own line.
              bot.tafs.app.design.Illustrated(Modifier.padding(bottom = 12.dp)) { bot.tafs.app.design.NoTafsArt(it) }
              // The first Home, for someone who may use Coach, whatever tafs cloud says there (docs/onboarding.md).
              if (state.mayUseCoach && onOwnWords != null) {
                // The first Home (docs/onboarding.md): tafs cloud's line first, else the app's; Ask Coach; the cards again.
                val (title, lead) = bot.tafs.app.model.firstHomeLines(recipes?.home?.words)
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                  Panel {
                    Text(title, style = scaled(15, FontWeight.SemiBold, Theme.ink))
                    lead?.let { Text(it, style = scaled(14, color = Theme.soft)) }
                  }
                  FirstTafCard(recipes?.home, onFirstTaf.takeIf { state.mayUseCoach })
                  PrimaryButton(Words.Coach.ask, onOwnWords, Modifier.testTag(HOME_ASK_COACH))
                  onHowItWorks?.let { OutlineButton(Words.Onboarding.howItWorks, it, Modifier.fillMaxWidth().testTag(HOME_HOW_IT_WORKS)) }
                }
              } else Panel {
                val words = recipes?.home?.words?.takeIf { it.isNotBlank() }
                if (words != null) {
                  // tafs cloud's empty line, whoever reads it: it has no words from the app.
                  Text(words, style = scaled(15, FontWeight.SemiBold, Theme.ink))
                } else {
                  // A tafs cloud from before Home's line: the app's own. Setting one up is Coach's, so someone a taf is shared
                  // with who can't use Coach waits for one instead.
                  Text(Words.Home.noTafs, style = scaled(15, FontWeight.SemiBold, Theme.ink))
                  Text(HomeWords.empty(state.mayUseCoach), style = scaled(14, color = Theme.soft))
                }
              }
            }
          }
        }
        // Stopping every taf at once is one row away, with where it stands; and resuming an account halted with no taf left.
        if (state.showsAccountHalt) item { HaltRow(null, state.haltOf(null), onHaltAll) }
        item { Text(Words.Home.footer, style = scaled(12, color = Theme.dim)) }
      }
    }
  }
}

/** A row that opens every job to browse: Explore jobs on Tafs, See all jobs under the strip. */
@Composable
internal fun ExploreRow(words: String, onClick: () -> Unit) {
  Row(
    Modifier.fillMaxWidth().heightIn(min = 44.dp).tapping(onClick = onClick).padding(vertical = 8.dp),
    verticalAlignment = Alignment.CenterVertically,
  ) {
    Text(words, style = scaled(15, FontWeight.SemiBold, Theme.ink), modifier = Modifier.weight(1f))
    bot.tafs.app.design.Caret(forward(), scaled(17, FontWeight.SemiBold, Theme.dim))
  }
}

/** KIFF's status page, served apart from KIFF, so it answers when KIFF doesn't. */
private const val STATUS_PAGE = "https://status.kiff.dev"

/** The plan's line on Home, in its tone, opening Plan & usage. */
@Composable
fun PlanLine(words: String, tone: String, onUsage: () -> Unit) {
  val color = planColor(tone, calm = Theme.amberText)
  Row(
    Modifier.fillMaxWidth().tapping(onClick = onUsage).padding(vertical = 6.dp).semantics { contentDescription = Words.Home.planLineDescription(words) },
    horizontalArrangement = Arrangement.spacedBy(6.dp),
    verticalAlignment = Alignment.CenterVertically,
  ) {
    Box(Modifier.size(7.dp).clip(CircleShape).background(color))
    Text(words, style = scaled(13, color = color), modifier = Modifier.weight(1f))
    Text(UsageWords.TITLE, style = scaled(12, FontWeight.SemiBold, Theme.amberText))
  }
}

/** While a refresh can't get through: one quiet line under the account's name, with the status page beside it. */
@Composable
fun UnreachableLine(words: String, retrying: Boolean) {
  val uri = androidx.compose.ui.platform.LocalUriHandler.current
  Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
    Box(Modifier.size(7.dp).clip(CircleShape).background(Theme.amber))
    Text(if (retrying) Words.Home.statusRetrying(words) else words, style = scaled(12, color = Theme.dim))
    Text(Words.Home.status, style = scaled(12, FontWeight.SemiBold, Theme.amberText), modifier = Modifier.tapping { uri.openUri(STATUS_PAGE) }.padding(vertical = 6.dp))
  }
}

/** The bar above the list: the mascot and the account it is in. Account and Coach are in the tab bar; a new taf starts in Coach. */
@Composable
private fun Header(accountLabel: String?, onCalendar: (() -> Unit)? = null) {
  Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
      Mascot(34.dp)
      // The account this is, always in sight.
      accountLabel?.let { Text(it, style = scaled(13, FontWeight.SemiBold, Theme.soft), maxLines = 1, overflow = TextOverflow.Ellipsis) }
    }
    // The calendar of the tafs' scheduled work (kiff/tafs#534): the phone has no Overview, so it opens from here.
    if (onCalendar != null) {
      Box(
        Modifier.size(36.dp).clip(CircleShape).tapping(onClick = onCalendar).semantics { contentDescription = Words.Calendar.heading },
        contentAlignment = Alignment.Center,
      ) {
        Icon(painterResource(R.drawable.ic_calendar), contentDescription = null, tint = Theme.ink, modifier = Modifier.size(22.dp))
      }
    }
  }
}

/**
 * Whether Home leads with the jobs a taf can take: an account read, with no taf, where tafs cloud lists them (`home.shown`) and
 * sends the sheet's words. Home then shows no count above them.
 */
internal val AppState.homeLeadsWithRecipes: Boolean
  get() = mode == Mode.kiff && listLoaded && !listUnread && tafs.isEmpty() && recipes?.home?.shown == true && recipes.labels != null

@Composable
private fun Headline(state: AppState, label: bot.tafs.app.kiff.HomeLabel? = null) {
  Column {
    // Never "0 tafs working" before the tafs are read (#91).
    if (state.mode == Mode.kiff && !state.listLoaded) {
      Text(Words.Home.loading, style = scaled(36, FontWeight.Bold, Theme.dim, display = true))
      return@Column
    }
    if (state.mode == Mode.kiff && state.listUnread) {
      Text(Words.Home.notLoaded, style = scaled(36, FontWeight.Bold, Theme.dim, display = true))
      return@Column
    }
    // Filtered to a label: tafs cloud's line for it ("2 tafs working · Money"), in place of the account's two.
    if (label != null) {
      Text(labelHeadline(label), style = scaled(36, FontWeight.Bold, Theme.ink, display = true))
      return@Column
    }
    // tafs cloud's line, counted from the tafs it lists: a new taf with no schedule reads "1 taf ready.", never "0 tafs working."
    // Both in the screen's direction: they're in the app's language, but may start with a figure or "taf".
    Text(state.headlineWords, style = scaled(36, FontWeight.Bold, Theme.ink, display = true))
    // tafs cloud's words for what Needs you holds, else the app's for its own count. While the queue's block shows, the count
    // leads it there instead, so it's said once.
    if (homeQueue(state).isEmpty()) Text(state.needsYouWords, style = scaled(36, FontWeight.Bold, Theme.dim, display = true))
  }
}

/** The held calls Home's queue shows: up to two, in Needs you's order, each with its taf. The rest are a tap away. */
internal fun homeQueue(state: AppState): List<Pair<HeldCall, Taf>> =
  state.held.mapNotNull { call -> state.taf(call.tafId)?.let { call to it } }.take(2)

/**
 * Needs you's one entrance on Home (the design book's page 2, as the iPhone's): tafs cloud's count with a forward caret, then each
 * waiting job's taf and the action it asks, never cut short. The whole block opens Needs you; the reason and the deadline are
 * on the call's card, one tap away.
 */
@Composable
private fun NeedsYouQueue(count: String, calls: List<Pair<HeldCall, Taf>>, onClick: () -> Unit) {
  val shape = RoundedCornerShape(16.dp)
  Column(
    Modifier
      .fillMaxWidth()
      .clip(shape)
      .background(Theme.amber.copy(alpha = 0.1f))
      .border(BorderStroke(1.dp, Theme.amber.copy(alpha = 0.4f)), shape)
      .tapping(onClick = onClick)
      .semantics(mergeDescendants = true) {}
      .padding(horizontal = 18.dp, vertical = 14.dp)
      .testTag(HOME_QUEUE),
    verticalArrangement = Arrangement.spacedBy(12.dp),
  ) {
    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
      Text(count, style = scaled(17, FontWeight.SemiBold, Theme.amberText))
      bot.tafs.app.design.Caret(bot.tafs.app.design.forward(), scaled(17, FontWeight.SemiBold, Theme.amberText), Modifier.clearAndSetSemantics {})
    }
    calls.forEach { (call, taf) ->
      Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Top) {
        bot.tafs.app.design.TafFace(taf, 30.dp)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
          Text(taf.name, style = scaled(13, FontWeight.SemiBold, Theme.soft))
          Text(call.proposed.summary, style = scaled(15, FontWeight.SemiBold, Theme.ink))
        }
      }
    }
  }
}

@Composable
/** [onHalted]: a halted taf's chip opens Halt, where it's resumed; the rest of the row opens the taf. */
fun TafRow(
  taf: Taf,
  signedOut: String? = null,
  onHalted: (() -> Unit)? = null,
  showState: Boolean = true,
  tags: List<String> = emptyList(),
  /** Whether the row opens anything: a taf being set up with no Finish here has no way in, so no tap and no click role. */
  tappable: Boolean = true,
  /** The line's lines: one for a taf's state, more for tafs cloud's note on a taf being set up, never cut short. */
  lineLines: Int = 1,
  onClick: () -> Unit,
) {
  val shape = RoundedCornerShape(18.dp)
  Column(
    Modifier
      .fillMaxWidth()
      .clip(shape)
      .background(Theme.panel)
      .border(BorderStroke(1.dp, Theme.line), shape)
      .then(if (tappable) Modifier.tapping(onClick = onClick) else Modifier)
      .padding(18.dp),
    verticalArrangement = Arrangement.spacedBy(12.dp),
  ) {
    // One text edge for every row (the design book's page 2): an 18 dp inset, a 38 dp face and a 12 dp gap.
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
      bot.tafs.app.design.TafFace(taf, TAF_ROW_FACE)
      // The state beside the name while both fit on their lines, else under them: a longer translation stacks, never cut (page 2).
      BesideOrUnder(Modifier.weight(1f).testTag(TAF_ROW_TEXT), main = {
      Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
          Text(taf.name, style = scaled(15, FontWeight.SemiBold, Theme.ink))
          taf.badge?.let {
            Text(
              it,
              style = scaled(11, FontWeight.Bold, Theme.amberInk),
              modifier = Modifier.clip(CircleShape).background(Theme.amber).padding(horizontal = 7.dp, vertical = 2.dp),
            )
          }
        }
        // A connection its vendor signed out says so, in planque's words, in place of what it's doing: it waits on the owner.
        // At risk or failing, tafs cloud's first reason, amber or red.
        val tone = tafLineTone(taf, signedOut)
        (signedOut ?: taf.now).takeIf { it.isNotEmpty() }?.let { Text(it, style = scaled(13, color = tone), maxLines = lineLines, overflow = TextOverflow.Ellipsis) }
        // Its labels, as chips (docs/android-app.md, Labels).
        LabelTags(tags)
      }
      }, trailing = { if (showState && !taf.attention) StateChip(taf.state, onClick = onHalted?.takeIf { taf.state == TafState.halted }) })
    }
    val rule = taf.card.rules.firstOrNull { it.perWindow != null }
    val limit = rule?.perWindow
    if (rule != null && limit != null) {
      val used = taf.usedOf(rule)
      // KIFF couldn't read the use: say so, never show an empty meter.
      val unknown = taf.usageUnknown?.contains(rule.action) == true
      Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        // The label takes what the amount leaves: a long one never squeezes the amount to a digit a line.
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
          Text("${rule.label} · ${limit.formatted} ${rule.window.label}", style = scaled(12, color = Theme.dim), modifier = Modifier.weight(1f))
          Text(if (unknown) Words.Usage.useUnavailable else used.formatted, style = scaled(12, color = Theme.dim, mono = true), maxLines = 1, softWrap = false)
        }
        if (!unknown) Meter(used.minor.toDouble() / maxOf(limit.minor, 1L), Theme.tafColor(taf.colorIndex))
      }
    }
  }
}

/**
 * The colour of a taf's line under its name, on Home and in a tablet's sidebar: amber when it waits on the owner (a connection
 * signed out, a setup stopped partway), red when tafs cloud says it's failing, amber at risk, else dim.
 */
internal fun tafLineTone(taf: Taf, signedOut: String?): androidx.compose.ui.graphics.Color = when {
  signedOut != null || taf.finish != null -> Theme.amberText
  taf.nowHealth == "failing" -> Theme.no
  taf.nowHealth == "at_risk" -> Theme.amberText
  else -> Theme.dim
}

/** Play's newer version, in one line with one button: Update while it's offered, Restart once it's downloaded. */
@Composable
internal fun UpdateLine() {
  val row = bot.tafs.app.push.LocalAppUpdate.current ?: return
  val (words, button, action) = when (row.stage) {
    bot.tafs.app.push.UpdateStage.None -> return
    bot.tafs.app.push.UpdateStage.Available -> Triple(Words.Update.available, Words.Update.update, row.update)
    bot.tafs.app.push.UpdateStage.Downloading -> Triple(Words.Update.downloading, null, null)
    bot.tafs.app.push.UpdateStage.Ready -> Triple(Words.Update.ready, Words.Update.restart, row.restart)
  }
  Row(Modifier.fillMaxWidth().padding(top = 4.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
    Text(words, style = scaled(14, color = Theme.soft), modifier = Modifier.weight(1f))
    if (button != null && action != null) androidx.compose.material3.TextButton(action) { Text(button, style = scaled(14, FontWeight.SemiBold, Theme.amberText)) }
  }
}

/** Discard for a taf being set up: the button, then tafs cloud's question before anything is undone (docs/android-app.md). */
@Composable
fun DiscardSetup(agent: String, words: bot.tafs.app.kiff.HomeDiscardWords, onDiscard: (String) -> Unit) {
  var asking by remember { mutableStateOf(false) }
  OutlineButton(words.button, { asking = true }, Modifier.fillMaxWidth(), color = Theme.no)
  if (asking) {
    bot.tafs.app.drive.DriveAlert(
      onDismissRequest = { asking = false },
      title = { Text(words.title) },
      text = { Text(words.text) },
      confirmButton = {
        androidx.compose.material3.TextButton(onClick = { asking = false; onDiscard(agent) }, modifier = Modifier.confirms()) { Text(words.yes, color = Theme.no) }
      },
      dismissButton = { androidx.compose.material3.TextButton(onClick = { asking = false }) { Text(words.no) } },
    )
  }
}

/**
 * [main] with [trailing] at its end while [main]'s lines fit unwrapped beside it, else [trailing] under [main] at its start: so a
 * row's state goes under a long name in a longer language instead of either being cut (the design book's page 2). Placed in
 * the layout's direction, so it mirrors right to left.
 */
@Composable
internal fun BesideOrUnder(modifier: Modifier = Modifier, gap: androidx.compose.ui.unit.Dp = 8.dp, main: @Composable () -> Unit, trailing: @Composable () -> Unit) {
  androidx.compose.ui.layout.Layout(contents = listOf(main, trailing), modifier = modifier) { (mains, trailings), c ->
    val g = gap.roundToPx()
    val t = trailings.firstOrNull()?.measure(c.copy(minWidth = 0))
    val m0 = mains.first()
    val beside = t == null || stateBeside(m0.maxIntrinsicWidth(c.maxHeight), t.width, g, c.maxWidth)
    if (beside) {
      val m = m0.measure(c.copy(minWidth = 0, maxWidth = if (t == null) c.maxWidth else c.maxWidth - t.width - g))
      val h = maxOf(m.height, t?.height ?: 0)
      layout(c.maxWidth, h) {
        m.placeRelative(0, (h - m.height) / 2)
        t?.placeRelative(c.maxWidth - t.width, (h - t.height) / 2)
      }
    } else {
      val m = m0.measure(c.copy(minWidth = 0))
      layout(c.maxWidth, m.height + g + t!!.height) {
        m.placeRelative(0, 0)
        t.placeRelative(0, m.height + g)
      }
    }
  }
}

/** Whether a row's state fits beside its text: the text unwrapped, the gap and the state within the width. */
internal fun stateBeside(textWidth: Int, stateWidth: Int, gap: Int, width: Int): Boolean = textWidth + gap + stateWidth <= width

/** Home's queue: Needs you's one entrance (the design book's page 2). */
internal const val HOME_QUEUE = "home.needs-you"

/** A taf row's name, line and state, laid out together. */
internal const val TAF_ROW_TEXT = "taf-row-text"

/** A taf row's face (the design book's page 2: a 38 dp avatar on one text edge). */
internal val TAF_ROW_FACE = 38.dp

internal const val HOME_ASK_COACH = "home.ask_coach"
internal const val HOME_HOW_IT_WORKS = "home.how_it_works"

/** Home's line while a computer's ask waits for this phone. */
internal const val HOME_ASK_WAITING = "home.ask-waiting"
