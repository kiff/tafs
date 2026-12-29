package bot.tafs.app.views

import bot.tafs.app.design.forward
import bot.tafs.app.design.tapping
import bot.tafs.app.model.Words
import bot.tafs.app.drive.confirms
import bot.tafs.app.drive.DriveSheet
import bot.tafs.app.drive.DriveAlert
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.SheetValue
import bot.tafs.app.design.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import bot.tafs.app.app.AppState
import bot.tafs.app.design.Eyebrow
import bot.tafs.app.design.OutlineButton
import bot.tafs.app.design.PrimaryButton
import bot.tafs.app.design.Panel
import bot.tafs.app.design.Theme
import bot.tafs.app.design.scaled
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.TextButton
import bot.tafs.app.app.trialChatId
import bot.tafs.app.design.LocalBiometry
import bot.tafs.app.kiff.AgentDraft
import bot.tafs.app.kiff.DraftCard
import bot.tafs.app.kiff.Switching
import bot.tafs.app.kiff.Version
import bot.tafs.app.model.VersionWords
import kotlinx.coroutines.launch

/** Test tag for the line a view-only session reads in place of Install. */
internal const val VERSIONS_VIEW_ONLY = "versions-view-only"

/** A version Coach installed itself: its way back's button and what its alert said (install line B). */

/** What the Versions screens ask of the model. */
class VersionActions(
  val load: suspend (String) -> Unit,
  val prepare: suspend (Version, String, Boolean, Boolean) -> Switching?,
  val card: suspend (Version, String) -> AgentDraft?,
  val use: suspend (Version, String, String?) -> Boolean,
  val cancel: suspend (String) -> Unit,
  val loadTrial: suspend (String) -> Unit,
  val trialCard: suspend (Version, String) -> AgentDraft?,
  /** tafs cloud's lines for trying a version with no Card, once [trialCard] read it so; null for a trial with a Card. */
  val cardlessTry: (String, Int) -> List<String>? = { _, _ -> null },
  val startTrying: suspend (Version, String, String) -> String?,
  /** Install a trial, its Card's version as the question showed it (none for a trial with no Card): only that one is signed. */
  val installTrial: suspend (String, String) -> Boolean,
  /** The trial's Card as KIFF has it now, for the Install question to draw; null for one with no Card or not read. */
  val trialDraft: suspend (String) -> AgentDraft? = { null },
  val goBack: suspend (String) -> Boolean,
  /** Move the check: the read `check_not_moved` named, sent back to the live version. */
  val moveCheck: suspend (String) -> Boolean = { false },
)

/**
 * The taf's versions, like app builds: newest first, the live one marked. Install makes one live, forward or back,
 * with one confirmation; a version that brings a Card has its Card read first, now → after.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun VersionsSheet(tafId: String, state: AppState, actions: VersionActions, onOpenTrial: () -> Unit, onClose: () -> Unit) {
  val scope = rememberCoroutineScope()
  /** The version whose Card the owner reads before confirming. */
  var reading by remember { mutableStateOf<Version?>(null) }
  /** The version whose trial the owner is about to start. */
  var starting by remember { mutableStateOf<Version?>(null) }
  val list = state.versions[tafId]
  val switchingNow = state.switchingVersion[tafId]
  val under = state.switches[tafId]
  val error = state.versionErrors[tafId]
  val trial = state.openTrials[tafId]
  val trialBusy = tafId in state.trialBusy

  LaunchedEffect(tafId) {
    actions.load(tafId)
    actions.loadTrial(tafId)
  }
  // A Card that changed between the screen and the tap opens again, to read anew.
  val changed = state.changedVersionCards[tafId]
  LaunchedEffect(changed?.id) {
    if (changed != null && reading == null) reading = state.versions[tafId]?.firstOrNull { state.switchDraft(it, tafId) == changed.id }
  }

  /** Install this version: the switch begins with the Card draft tafs cloud prepared, which is read first; with none, one confirmation makes it live. */
  fun use(v: Version, redraft: Boolean = false, stopBlocking: Boolean = false) {
    scope.launch {
      val sw = actions.prepare(v, tafId, redraft, stopBlocking) ?: return@launch
      if (sw.draft == null) actions.use(v, tafId, null) else reading = v
    }
  }

  val viewOnly = LocalViewOnly.current
  VersionsFrame(Words.Version.title, onClose) {
    Panel {
      Eyebrow(Words.Version.title)
      Text(VersionWords.INTRO, style = scaled(13, color = Theme.soft))
      Text(VersionWords.TRY_FIRST, style = scaled(13, color = Theme.soft))
      // A view-only session (KIFF's approval_mode "view") is offered no Install: KIFF's line says where it's done instead.
      if (viewOnly) Text(Words.Approval.viewOnly, style = scaled(13, color = Theme.amberText), modifier = Modifier.testTag(VERSIONS_VIEW_ONLY))
      if (under != null) SwitchUnderWay(under, state.versions[tafId]?.firstOrNull { it.n == under.n }, switchingNow != null, error, onFinish = { use(it) }, onCancel = { scope.launch { actions.cancel(tafId) } })
      // Why an install didn't happen, or what a Cancel kept, at the top where the owner looks, never under the list.
      // With a switch under way it sits under its Finish (SwitchUnderWay) instead.
      if (error != null && under == null) Text(error, style = scaled(13, color = Theme.no), modifier = Modifier.testTag("versions-error"))
      state.trialErrors[tafId]?.let { Text(it, style = scaled(13, color = Theme.no)) }
      // A version live whose check couldn't move after its switch: tafs cloud's words and its button, which moves only the check.
      state.checkNotMoved(tafId)?.let { (_, notMoved) ->
        var moving by remember(notMoved) { mutableStateOf(false) }
        Text(notMoved.words, style = scaled(13, FontWeight.SemiBold, Theme.amberText), modifier = Modifier.testTag("check-not-moved"))
        OutlineButton(notMoved.label, { if (!moving) scope.launch { moving = true; try { actions.moveCheck(tafId) } finally { moving = false } } }, Modifier.fillMaxWidth().testTag("move-check"))
      }
      state.blockedInstalls[tafId]?.let { n ->
        // One step: what is in the way stops (a held call withdrawn, nothing sent), then the install begins.
        list?.firstOrNull { it.n == n }?.let { v -> OutlineButton(Words.Version.stopAndInstall, { use(v, stopBlocking = true) }, Modifier.fillMaxWidth()) }
      }
      state.staleVersionCards[tafId]?.let { n ->
        list?.firstOrNull { it.n == n }?.let { v -> OutlineButton(Words.Version.redraft, { use(v, redraft = true) }, Modifier.fillMaxWidth()) }
      }
      if (list != null) {
        if (list.size <= 1) Text(VersionWords.FIRST_ONLY, style = scaled(14, color = Theme.soft))
        list.asReversed().forEach { v ->
          VersionRow(
            v,
            installing = switchingNow == v.n,
            // One switch at a time, and none while a trial is open: Install ends the trial.
            canInstall = !viewOnly && switchingNow == null && trial == null && (under == null || under.n == v.n),
            trying = trial?.n == v.n,
            // One trial per taf: another waits for the open one to end.
            canTry = trial == null && !trialBusy,
            onTry = { starting = v },
            onResume = onOpenTrial,
            onInstall = { use(v) },
          )
        }
      } else if (error == null) {
        CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.dp, color = Theme.amber)
      }
    }
  }

  starting?.let { v ->
    TrialStartSheet(v, tafId, state, actions, onClose = { starting = null }, onStarted = { starting = null; onOpenTrial() })
  }

  reading?.let { v ->
    VersionCardSheet(
      v, tafId, state, actions.card,
      onCancel = { reading = null; scope.launch { actions.cancel(tafId) } },
      onInstall = { shown -> reading = null; scope.launch { actions.use(v, tafId, shown) } },
    )
  }
}

/** The tag on a declined version's line, with its number ([VersionRow]). */
internal const val VERSION_DECLINED = "version-declined-"

@Composable
private fun VersionRow(
  v: Version,
  installing: Boolean,
  canInstall: Boolean,
  trying: Boolean,
  canTry: Boolean,
  onTry: () -> Unit,
  onResume: () -> Unit,
  onInstall: () -> Unit,
) {
  Column(Modifier.padding(vertical = 4.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
      Text(Words.Version.number(v.n.toString()), style = scaled(15, FontWeight.SemiBold, Theme.ink))
      if (v.live) Chip(Words.Version.liveNow, Theme.ok) else if (trying) Chip(Words.Version.trying, Theme.amber)
    }
    v.note?.takeIf { it.isNotEmpty() }?.let { Text(it, style = scaled(14, color = Theme.ink)) }
    Text(VersionWords.byline(v), style = scaled(12, color = Theme.dim))
    // What each ended trial came to, the one line kept once its chat is gone.
    v.trials.orEmpty().forEach { Text(VersionWords.tried(it), style = scaled(12, color = Theme.soft)) }
    // Its person said no to it: tafs cloud's words, and nothing to try or install. Only a version nobody declined offers them.
    if (v.declined && !v.live) {
      Text(v.declinedWords?.takeIf { it.isNotBlank() } ?: Words.Coach.Answer.declinedShort, style = scaled(14, color = Theme.soft), modifier = Modifier.testTag(VERSION_DECLINED + v.n))
    } else if (!v.live) {
      Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        if (trying) OutlineButton(Words.Version.resumeTrial, onResume, Modifier.weight(1f).confirms())
        else OutlineButton(Words.Version.tryIt, onTry, Modifier.weight(1f), enabled = canTry)
        OutlineButton(if (installing) Words.Version.installing else Words.Version.installThis, onInstall, Modifier.weight(1f).confirms(), enabled = canInstall)
      }
    }
  }
}

/**
 * Before a trial starts: what the version changes, the Card it runs under, and what trying it means for the live taf.
 * One confirmation starts it.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun TrialStartSheet(version: Version, tafId: String, state: AppState, actions: VersionActions, onClose: () -> Unit, onStarted: () -> Unit) {
  val scope = rememberCoroutineScope()
  var draft by remember { mutableStateOf<AgentDraft?>(null) }
  var loaded by remember { mutableStateOf(false) }
  // Tried with no Card (tafs cloud's answer): its lines are tafs cloud's, never the app's, which speak of a Card of its own.
  var cardless by remember { mutableStateOf<List<String>?>(null) }
  val busy = tafId in state.trialBusy
  val changed = state.changedVersionCards[tafId]
  LaunchedEffect(version.n, changed?.version) {
    draft = changed?.takeIf { it.id == draft?.id } ?: actions.trialCard(version, tafId)
    cardless = if (draft == null) actions.cardlessTry(tafId, version.n) else null
    loaded = true
  }

  VersionsFrame(Words.Version.tryIt, onClose) {
    Text(version.note?.let { Words.Version.tryNumberNote(version.n.toString(), it) } ?: Words.Version.tryNumber(version.n.toString()), style = scaled(17, FontWeight.SemiBold, Theme.ink))
    if (cardless == null) {
      Panel {
        Eyebrow(Words.Version.whileTrying)
        VersionWords.whileYouTry(version.n).forEach { Text(it, style = scaled(14, color = Theme.ink)) }
      }
    } else if (cardless!!.isNotEmpty()) {
      Panel {
        Eyebrow(Words.Version.whileTrying)
        cardless!!.forEach { Text(it, style = scaled(14, color = Theme.ink)) }
      }
    }
    val shown = draft
    if (cardless != null) {
      state.trialErrors[tafId]?.let { Text(it, style = scaled(13, color = Theme.no)) }
    } else if (shown?.drawable == true) {
      Eyebrow(Words.Card.itsCard)
      DraftCardsView(shown)
    } else if (shown != null && shown.cards != null) {
      Text(Words.Coach.cardOtherDevice, style = scaled(13, color = Theme.no))
    } else if (loaded) {
      Text(state.trialErrors[tafId] ?: Words.Version.trialCardUnreadable, style = scaled(13, color = Theme.no))
    } else {
      CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.dp, color = Theme.amber)
    }
    if (shown != null && cardless == null) state.trialErrors[tafId]?.let { Text(it, style = scaled(13, color = Theme.no)) }
    OutlineButton(
      if (busy) Words.Common.starting else Words.Version.startTrying,
      {
        // No Card to read and confirm: nothing was shown to sign.
        val read = if (cardless != null) "" else draft?.version ?: return@OutlineButton
        scope.launch {
          if (actions.startTrying(version, tafId, read) != null) onStarted()
          else {
            // Changed since it was shown, either way: what Try says now, to read again before anything opens.
            val now = actions.cardlessTry(tafId, version.n)
            if (now != null) { draft = null; cardless = now }
            else {
              state.changedVersionCards[tafId]?.takeIf { cardless != null || it.id == draft?.id }?.let { draft = it; cardless = null }
            }
          }
        }
      },
      Modifier.fillMaxWidth(),
      enabled = (cardless != null || draft?.drawable == true) && !busy,
    )
    OutlineButton(Words.Common.cancel, onClose, Modifier.fillMaxWidth(), color = Theme.soft)
  }
}

/**
 * A trial, open like a taf: the version's chat under a bar that says it isn't live, with Go back and Install. The chat
 * is the taf's chat view, on the trial's own chat id.
 */
@Composable
fun TrialScreen(tafId: String, state: AppState, actions: VersionActions, tafActions: TafActions, onBack: () -> Unit) {
  val scope = rememberCoroutineScope()
  var confirmBack by remember { mutableStateOf(false) }
  var confirmInstall by remember { mutableStateOf(false) }
  var read by remember { mutableStateOf(false) }
  val trial = state.openTrials[tafId]
  val taf = state.taf(tafId)
  val chat = trialChatId(tafId)

  LaunchedEffect(tafId) { actions.loadTrial(tafId); read = true }
  // The trial ended (Install, Go back, a week unused): back to its taf, never a screen saying it's gone.
  LaunchedEffect(trial == null, read) { if (trial == null && read) onBack() }

  Column(Modifier.fillMaxSize().statusBarsPadding()) {
    BackBar(onBack)
    if (trial != null && taf != null) {
      val busy = tafId in state.trialBusy
      Column(
        Modifier.fillMaxWidth().background(Theme.amber.copy(alpha = 0.08f)).padding(horizontal = 12.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
      ) {
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
          Text(Words.Version.tryingNumber(trial.n.toString()), style = scaled(15, FontWeight.SemiBold, Theme.ink))
          Chip(Words.Version.notLiveTag, Theme.amber)
        }
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
          OutlineButton(Words.Version.goBack, { confirmBack = true }, Modifier.weight(1f).confirms(), color = Theme.no, enabled = !busy)
          OutlineButton(if (busy) Words.Version.working else Words.Version.install, { confirmInstall = true }, Modifier.weight(1f).confirms(), enabled = !busy)
        }
        state.trialErrors[tafId]?.let { Text(it, style = scaled(13, color = Theme.no)) }
      }
      // Before its first message, what this trial is and what to try.
      if (state.chatItems(chat).isEmpty()) {
        val name = taf.name.substringBefore(" · v")
        Column(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
          // A trial with no Card: what it is, in tafs cloud's words, never the app's line about a Card of its own.
          val guide = if (trial.cardless) listOfNotNull(trial.changed?.let { Words.Version.Guide.whatsNew(it) }) + trial.words.orEmpty()
            else VersionWords.trialGuide(trial.changed, trial.tryWith, name, trial.ends)
          guide.forEachIndexed { i, line ->
            Text(line, style = if (i == 0 || i == 1) scaled(14, color = Theme.ink) else scaled(13, color = Theme.soft))
          }
        }
      }
      TafChatView(chat, state, tafActions, Modifier.weight(1f))
    }
  }

  if (confirmBack && trial != null && taf != null) {
    DriveAlert(
      onDismissRequest = { confirmBack = false },
      title = { Text(Words.Version.goBackTitle) },
      text = {
        val name = taf.name.substringBefore(" · v")
        Text(if (trial.cardless) Words.Version.goBackBodyCardless(trial.n.toString(), name) else Words.Version.goBackBody(trial.n.toString(), name))
      },
      confirmButton = { TextButton({ confirmBack = false; scope.launch { actions.goBack(tafId) } }, modifier = Modifier.confirms()) { Text(Words.Version.goBack, color = Theme.no) } },
      dismissButton = { TextButton({ confirmBack = false }) { Text(Words.Common.cancel, color = Theme.soft) } },
      containerColor = Theme.panel,
    )
  }
  if (confirmInstall && trial != null) {
    val biometry = LocalBiometry.current
    // Installing is an approval: while this phone can't approve, the dialog says why in the button's place.
    val readiness = LocalApprovalReadiness.current
    val ready = readiness == bot.tafs.app.model.ApprovalReadiness.Ready
    // The Card its yes signs, read anew as the question opens and drawn on it: the yes signs that version and no other.
    var installCard by remember { mutableStateOf<AgentDraft?>(null) }
    var cardRead by remember { mutableStateOf(trial.cardless) }
    LaunchedEffect(Unit) {
      if (!trial.cardless) {
        installCard = actions.trialDraft(tafId)
        cardRead = true
      }
    }
    val shown = installCard?.takeIf { it.drawable }
    DriveAlert(
      onDismissRequest = { confirmInstall = false },
      title = { Text(Words.Version.installTitle(trial.n.toString())) },
      text = {
        Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
          Text(if (trial.cardless) Words.Version.installBodyCardless(trial.n.toString()) else Words.Version.installBody(trial.n.toString()))
          if (!trial.cardless) {
            when {
              shown != null -> {
                Eyebrow(Words.Card.itsCard)
                DraftCardsView(shown)
              }
              installCard?.cards != null -> Text(Words.Coach.cardOtherDevice, style = scaled(13, color = Theme.no))
              cardRead -> Text(Words.Version.trialCardUnreadable, style = scaled(13, color = Theme.no))
              else -> CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.dp, color = Theme.amber)
            }
          }
          // What its check will read once installed, when that moves onto a new connection: tafs cloud's words, before the confirmation.
          state.movedCheck(tafId, trial.n)?.let { Text(it.words, fontWeight = FontWeight.SemiBold, modifier = Modifier.testTag("trial-check-moved")) }
          if (!ready) ApprovalsUnavailable(readiness)
        }
      },
      confirmButton = {
        // Nothing drawn, nothing signed: a trial with a Card installs only once that Card stands here.
        if (ready && (trial.cardless || shown != null)) TextButton({
          confirmInstall = false
          scope.launch { actions.installTrial(tafId, shown?.version.orEmpty()) }
        }, modifier = Modifier.confirms()) { Text(Words.Version.installWith(biometry), color = Theme.amber) }
      },
      dismissButton = { TextButton({ confirmInstall = false }) { Text(Words.Common.cancel, color = Theme.soft) } },
      containerColor = Theme.panel,
    )
  }
}

@Composable
private fun Chip(text: String, color: Color) {
  Text(
    text,
    style = scaled(11, FontWeight.Bold, Theme.panel),
    modifier = Modifier.clip(CircleShape).background(color).padding(horizontal = 7.dp, vertical = 2.dp),
  )
}

/**
 * A switch that didn't finish: the taf doesn't run until it is finished or cancelled. Why the last try didn't finish
 * ([error], tafs cloud's or KIFF's words) sits right under Finish, so a tap that changes nothing never looks like it did nothing.
 */
@Composable
internal fun SwitchUnderWay(sw: Switching, version: Version?, working: Boolean, error: String?, onFinish: (Version) -> Unit, onCancel: () -> Unit) {
  Column(Modifier.padding(vertical = 4.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
    Text(Words.Version.installingNumber(sw.n.toString()), style = scaled(15, FontWeight.SemiBold, Theme.amberText))
    Text(Words.Version.doesntRunUntil, style = scaled(13, color = Theme.soft))
    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
      if (version != null) OutlineButton(if (working) Words.Version.installing else Words.Version.finish, { onFinish(version) }, Modifier.weight(1f), enabled = !working)
      OutlineButton(Words.Common.cancel, onCancel, Modifier.weight(1f), color = Theme.no, enabled = !working)
    }
    if (error != null && !working) Text(error, style = scaled(13, color = Theme.no), modifier = Modifier.testTag("switch-error"))
  }
}

/**
 * The Card a version brings, read before the confirmation: each Card it revises as it is now and as it will be, and
 * each new one. Install signs exactly what this sheet shows. The switch is begun while this is open: Cancel or Install
 * ends it, never a swipe that would leave the taf not running with nothing on screen to finish it.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun VersionCardSheet(
  version: Version,
  tafId: String,
  state: AppState,
  /** Reads the Card the version brings. */
  card: suspend (Version, String) -> AgentDraft?,
  onCancel: () -> Unit,
  onInstall: (String?) -> Unit,
) {
  var draft by remember { mutableStateOf<AgentDraft?>(null) }
  var loaded by remember { mutableStateOf(false) }
  val changed = state.changedVersionCards[tafId]?.takeIf { it.id == state.switchDraft(version, tafId) }
  // The terms that changed since last shown, when that is why this opened.
  LaunchedEffect(version.n, changed?.version) {
    draft = changed ?: card(version, tafId)
    loaded = true
  }

  // It opens, and only Cancel, Install or back close it: a sheet state that refused every change refused opening too, and lay
  // invisible over Versions, taking every tap. Back is Cancel, so the switch is never left with nothing on screen to end it.
  DriveSheet(
    onDismissRequest = onCancel,
    sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true, confirmValueChange = { it != SheetValue.Hidden }),
    containerColor = Theme.background,
    sheetGesturesEnabled = false,
  ) {
    Column(Modifier.fillMaxWidth().fillMaxHeight(0.92f).navigationBarsPadding()) {
      Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
        Text(Words.Card.itsCard, style = scaled(28, FontWeight.Bold, Theme.ink, display = true))
        // Not now: the switch it began is dropped, and the taf runs as it was.
        Text(Words.Common.cancel, style = scaled(17, FontWeight.SemiBold, Theme.amber), modifier = Modifier.heightIn(min = 44.dp).tapping(onClick = onCancel).padding(top = 8.dp))
      }
      Column(
        Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 12.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
      ) {
        Text(version.note?.let { Words.Version.numberNote(version.n.toString(), it) } ?: Words.Version.number(version.n.toString()), style = scaled(17, FontWeight.SemiBold, Theme.ink))
        val shown = draft
        if (shown?.drawable == true) {
          DraftCardsView(shown)
          Text(VersionWords.cardNote(shown.retires?.isNotEmpty() == true), style = scaled(12, color = Theme.soft))
          // What its check will read once installed, when that moves onto a new connection: tafs cloud's words, before the confirmation.
          state.movedCheck(tafId, version.n)?.let { Text(it.words, style = scaled(13, FontWeight.SemiBold, Theme.ink), modifier = Modifier.testTag("check-moved")) }
        } else if (shown?.cards != null) {
          // Read, and nothing in it to read: no yes is given over a blank sheet.
          Text(Words.Coach.cardOtherDevice, style = scaled(13, color = Theme.no))
        } else if (loaded) {
          Text(state.versionErrors[tafId] ?: Words.Version.cardUnreadable, style = scaled(13, color = Theme.no))
        } else {
          CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.dp, color = Theme.amber)
        }
        val readable = draft?.drawable == true
        ApprovalGate { OutlineButton(Words.Version.installThis, { onInstall(draft?.version) }, Modifier.fillMaxWidth(), enabled = readable) }
      }
    }
  }
}

/**
 * The Cards a draft brings, as the owner reads them before confirming: with KIFF's served lines, those, in their groups
 * (design/card-lines.md); otherwise each Card it revises as it is now and as it will be, and each new one. Each Card it
 * removes either way.
 */
/** KIFF's title over a draft's lines, for the screen tests. */
const val DRAFT_HEADLINE = "draft_headline"

@Composable
fun DraftCardsView(draft: AgentDraft, titled: Boolean = true) {
  Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
    // KIFF's title over the lines, with what the taf is for quoted in it: read before the yes that signs it. Where a frame heads
    // the draft with that title already (a computer's ask in Needs you), it isn't said twice.
    if (titled) draft.headline?.let { Text(it, style = scaled(15, FontWeight.SemiBold, Theme.ink), modifier = Modifier.testTag(DRAFT_HEADLINE)) }
    if (draft.lines != null) DraftLinesView(draft)
    else draftCardsShown(draft).forEach { shown ->
      when (shown) {
        is DraftCardShown.New -> NewCards(shown.lines)
        is DraftCardShown.One -> CardView(shown.card, shown.lines)
      }
    }
    // What a version takes away, and what it leaves as before, are KIFF's lines among the others ("No longer", "As before"):
    // the app draws no Card of its own as gone, so a read that stays is never struck through.
  }
}

/** The shared words a draft's lines are drawn under: each group's heading, and each category's label by KIFF's id. */
/**
 * A draft folded to its words, as the folded and signed rows draw it: served lines under their group headings (so a Can't line
 * reads as one), else each Card's lines as before.
 */
@Composable
fun DraftLinesFolded(draft: AgentDraft, style: androidx.compose.ui.text.TextStyle) {
  if (draft.lines == null) {
    draft.readLines.forEach { Text(it, style = style) }
    return
  }
  draft.linesByGroup.forEach { (group, lines) ->
    CardLineWords.group(group)?.let { Text(it, style = style.copy(fontWeight = FontWeight.SemiBold), modifier = Modifier.testTag("draft-folded-group-$group")) }
    lines.forEach { Text(it.words, style = style) }
  }
}

object CardLineWords {
  fun group(id: String): String? = bot.tafs.app.kiff.DraftLine.heading(id)

  /** The label for KIFF's category [id]; one this build doesn't know has none, never a guessed one. */
  fun category(id: String): String? = when (id) {
    "read" -> Words.Card.Category.read
    "search" -> Words.Card.Category.search
    "change" -> Words.Card.Category.change
    "send" -> Words.Card.Category.send
    "identity" -> Words.Card.Category.identity
    "data_out" -> Words.Card.Category.dataOut
    "money" -> Words.Card.Category.money
    "closed" -> Words.Card.Category.closed
    "unclear" -> Words.Card.Category.unclear
    else -> null
  }

  /** Each group's mark: goes ahead green, asks first amber, hands to you blue, can't grey. */
  fun color(group: String): Color = when (group) {
    "goes_ahead" -> Theme.ok
    "asks_first" -> Theme.amberText
    "hands_to_you" -> Theme.blue
    else -> Theme.dim
  }
}

/** Opens and closes what a draft's card folds under Details. */
internal const val DRAFT_DETAILS = "draft-details"
/** What stands under Details once it's open. */
internal const val DRAFT_DETAILS_LINES = "draft-details-lines"

/**
 * A draft's served lines as the card draws them before the yes, the owner's shorter card ([bot.tafs.app.kiff.DraftLine.layout]):
 * on top, each group's heading and its lines in KIFF's words; under Details, on the same card and word for word, what KIFF folds,
 * then the names of the categories drawn on top. Nothing signed is left out.
 */
@Composable
private fun DraftLinesView(draft: AgentDraft) {
  val layout = bot.tafs.app.kiff.DraftLine.layout(draft.lines.orEmpty())
  var detailsOpen by androidx.compose.runtime.saveable.rememberSaveable(draft.id, draft.version) { mutableStateOf(false) }
  Column(Modifier.testTag("draft-lines"), verticalArrangement = Arrangement.spacedBy(6.dp)) {
    layout.top.forEach { (group, rows) ->
      Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        androidx.compose.foundation.layout.Box(Modifier.size(8.dp).clip(CircleShape).background(CardLineWords.color(group)))
        Text(CardLineWords.group(group).orEmpty(), style = scaled(13, FontWeight.SemiBold, Theme.ink), modifier = Modifier.testTag("draft-lines-group-$group"))
      }
      rows.forEach { row -> Panel { Text(row.words, style = scaled(14, color = Theme.ink)) } }
    }
    val names = layout.categories.mapNotNull(CardLineWords::category)
    if (layout.folded.isNotEmpty() || names.isNotEmpty()) {
      Text(
        if (detailsOpen) Words.Coach.detailsOpen else Words.Coach.detailsClosed,
        style = scaled(13, FontWeight.SemiBold, Theme.soft),
        modifier = Modifier.heightIn(min = 44.dp).testTag(DRAFT_DETAILS).tapping { detailsOpen = !detailsOpen }.padding(vertical = 10.dp),
      )
      if (detailsOpen) Column(Modifier.testTag(DRAFT_DETAILS_LINES), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        (layout.folded + names).forEach { Text(it, style = scaled(13, color = Theme.soft)) }
      }
    }
  }
}

/** How a draft's Cards show: its new Cards as one, "A new Card" (KIFF's draft has one per tool); a changed or unchanged Card alone. */
internal sealed interface DraftCardShown {
  /**
   * Every new Card's lines, in the draft's order, each Card's lines kept together. A Card whose lines are exactly an earlier
   * one's shows once; a single line is never dropped for being seen before, since a total ("20 calls a day") names no tool and
   * belongs to the Card it follows: the owner never reads less than they sign.
   */
  data class New(val lines: List<String>) : DraftCardShown
  data class One(val card: DraftCard, val lines: List<String>) : DraftCardShown
}

/** The new Cards go together where the first of them is; the others keep their place. */
internal fun draftCardsShown(draft: AgentDraft): List<DraftCardShown> {
  val cards = draft.cards.orEmpty()
  val lines = draft.cardLines
  val fresh = cards.indices.filter { cards[it].current == null }
  return cards.indices.mapNotNull { i ->
    when {
      i !in fresh -> DraftCardShown.One(cards[i], lines.getOrElse(i) { emptyList() })
      i == fresh.first() -> DraftCardShown.New(fresh.map { lines.getOrElse(it) { emptyList() } }.distinct().flatten())
      else -> null
    }
  }
}

/** A version's new Cards, as one: what they allow, together. */
@Composable
private fun NewCards(lines: List<String>) {
  Panel {
    Eyebrow(Words.Version.newCard)
    lines.forEach { Text(it, style = scaled(14, FontWeight.SemiBold, Theme.ink)) }
  }
}

/** One Card of the version, with its lines as the draft reads them. */
@Composable
private fun CardView(card: DraftCard, lines: List<String>) {
  Panel {
    when {
      // Re-issued as it is: its terms once, not a now and after.
      card.isUnchanged -> {
        Eyebrow(Words.Version.unchanged)
        lines.forEach { Text(it, style = scaled(14, color = Theme.soft)) }
      }
      card.current != null -> {
        Eyebrow(Words.Version.changesCard)
        Text(Words.Version.now, style = scaled(12, FontWeight.SemiBold, Theme.dim))
        card.current.lines.forEach { Text(it, style = scaled(14, color = Theme.soft)) }
        Text(Words.Version.after, style = scaled(12, FontWeight.SemiBold, Theme.dim))
      }
      else -> Eyebrow(Words.Version.newCard)
    }
    if (!card.isUnchanged) lines.forEach { Text(it, style = scaled(14, FontWeight.SemiBold, Theme.ink)) }
  }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun VersionsFrame(title: String, onClose: () -> Unit, content: @Composable () -> Unit) {
  DriveSheet(
    onDismissRequest = onClose,
    sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
    containerColor = Theme.background,
  ) {
    // Its height is fixed: what loads in doesn't resize a sheet that was measured while it was empty.
    Column(Modifier.fillMaxWidth().fillMaxHeight(0.92f).navigationBarsPadding()) {
      Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
        Text(title, style = scaled(28, FontWeight.Bold, Theme.ink, display = true))
        Text(Words.Common.done, style = scaled(17, FontWeight.SemiBold, Theme.amber), modifier = Modifier.heightIn(min = 44.dp).tapping(onClick = onClose).padding(top = 8.dp))
      }
      Column(
        Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 12.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
      ) { content() }
    }
  }
}

/** The row on a taf's page that opens its versions. */
@Composable
fun VersionsRow(onClick: () -> Unit, title: String = Words.Version.changesRow, summary: String? = null) {
  Panel(Modifier.tapping(onClick = onClick)) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
      Column(Modifier.weight(1f)) { Text(title, style = scaled(15, FontWeight.SemiBold, Theme.amberText)); summary?.let { Text(it, style = scaled(13, color = Theme.soft)) } }
      bot.tafs.app.design.Caret(forward(), scaled(20, color = Theme.dim))
    }
  }
}
