package bot.tafs.app.views

import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import bot.tafs.app.design.tapping
import bot.tafs.app.model.Words
import bot.tafs.app.drive.confirms
import bot.tafs.app.drive.driveTyped
import bot.tafs.app.drive.DriveSheet
import bot.tafs.app.drive.DriveAlert
import android.content.ClipData
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import bot.tafs.app.design.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.ClipEntry
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import bot.tafs.app.app.AppState
import bot.tafs.app.app.TafDoors
import bot.tafs.app.design.Eyebrow
import bot.tafs.app.design.Meter
import bot.tafs.app.design.OutlineButton
import bot.tafs.app.design.Panel
import bot.tafs.app.design.PrimaryButton
import bot.tafs.app.design.Theme
import bot.tafs.app.design.scaled
import bot.tafs.app.kiff.Door
import bot.tafs.app.kiff.DoorApp
import bot.tafs.app.kiff.DoorKey
import bot.tafs.app.kiff.Knock
import bot.tafs.app.model.DoorMark
import bot.tafs.app.model.DoorNames
import bot.tafs.app.model.DoorWords
import bot.tafs.app.model.SetupWords
import bot.tafs.app.model.Taf
import kotlinx.coroutines.launch

/** What the Doors screens and the chat's knocks ask of the model. */
class DoorActions(
  val load: suspend (String) -> Unit,
  val add: suspend (String, DoorApp) -> Door?,
  val setOpen: suspend (String, Door, Boolean) -> Unit,
  val remove: suspend (String, Door) -> Unit,
  val pair: suspend (String, Door, String, String) -> Unit,
  val unpair: suspend (String, Door, DoorKey) -> Unit,
  val answer: suspend (String, Knock, String, String?) -> Unit,
  val dismissError: (String) -> Unit,
  /** A Slack door: the channels a Slack bot connection sees (grant id), and adding the door on one (taf, app, grant, channel). */
  val loadSlackChannels: suspend (String) -> Unit = {},
  val addSlack: suspend (String, DoorApp, bot.tafs.app.kiff.Grant, bot.tafs.app.kiff.SlackChannel) -> Door? = { _, _, _, _ -> null },
  /** A bot door, such as Telegram's, on one of the taf's bot connections (taf, app, grant). */
  val addBot: suspend (String, DoorApp, bot.tafs.app.kiff.Grant) -> Door? = { _, _, _ -> null },
  /** The taf's dial, read again; and Run now, from its face. */
  val loadKnob: suspend (String) -> Unit = {},
  val runNow: suspend (String) -> Unit = {},
  /** Approves a held call once, from the dial's face. */
  val approveOnce: suspend (bot.tafs.app.model.HeldCall) -> Unit = {},
  /** The remote's − and +: a stop's next choice, as its whole setting (taf, setting); making the changes live; Pause. */
  val changeKnobSize: suspend (String, kotlinx.serialization.json.JsonObject) -> Unit = { _, _ -> },
  val confirmKnobChange: suspend (String) -> Unit = {},
  val setPaused: suspend (String, Boolean) -> Unit = { _, _ -> },
  /** "Ask Coach or find anything", "Add a door" and "Ask Coach to change": Coach, about this taf. */
  val askCoach: (String) -> Unit = {},
  /** An app's event on the dial approved (taf, trigger): its filters subscribed at planque, then recorded by tafs cloud. */
  val approveEvent: suspend (String, String) -> Boolean = { _, _ -> false },
  /** Removes a follow-up the taf set itself (taf, follow-up id). */
  val removeFollowUp: suspend (String, String) -> Unit = { _, _ -> },
  /** Opens the request the dial's rim points at. */
  val openRimRequest: suspend (String) -> Unit = {},
  /** A door "From another application" (`api`): its keys, opening it again and removing it, each signed. */
  val api: ApiDoorActions = ApiDoorActions(),
  /** A Card step's draft as this phone checked it against KIFF's own preview, by its exact bytes ([bot.tafs.app.app.AppModel.draftChecks]). */
  val draftChecks: kotlinx.coroutines.flow.StateFlow<Map<String, bot.tafs.app.kiff.SignCheck.Out>>? = null,
  /** A held reply: Send (signed over the text's hash, behind the fingerprint) and Don't send (taf, reply). */
  val sendReply: suspend (String, bot.tafs.app.kiff.HeldReply) -> Boolean = { _, _ -> false },
  val discardReply: suspend (String, bot.tafs.app.kiff.HeldReply) -> Boolean = { _, _ -> false },
  /** A door's mail threads (docs/doors.md#cases): open one (taf, case), back to the list (taf), and take an action it offers. */
  val openCase: suspend (String, String) -> Unit = { _, _ -> },
  val closeCase: (String) -> Unit = {},
  val actOnCase: suspend (String, bot.tafs.app.kiff.CaseView, bot.tafs.app.kiff.CaseAction, String?) -> Boolean = { _, _, _, _ -> false },
  /** A writer the taf couldn't answer: the owner's own answer (signed over its hash), Ignore, and Connect an app. */
  val answerUnanswered: suspend (String, bot.tafs.app.kiff.Unanswered, String) -> Boolean = { _, _, _ -> false },
  val ignoreUnanswered: suspend (String, bot.tafs.app.kiff.Unanswered) -> Boolean = { _, _ -> false },
  /** Null where this person can't connect apps (only those who manage the account's Cards can). */
  val connectApp: (() -> Unit)? = null,
  /** Add to the setup: the taf's Improve in Coach, with tafs cloud's need in the message box (taf, words). Nothing is sent. */
  val addToSetup: ((String, String) -> Unit)? = null,
  /** The taf's door tools, or their Cards (`send_connect`), given behind the fingerprint (taf). */
  val giveDoorTools: suspend (String) -> Boolean = { false },
  /** The one step a taf's proposed phone line still needs (`phone_connect`): [AppModel.givePhoneStep]. */
  val givePhoneStep: suspend (String) -> Boolean = { false },
  /**
   * An email door's answer settings (taf, door, replies, proven senders, the fingerprint's words): on behind the fingerprint, off a
   * tap. Only one of the two is given at a time.
   */
  val setAnswers: suspend (String, Door, String?, Boolean?, String) -> Unit = { _, _, _, _, _ -> },
  /** A phone door's greeting (taf, door, opening, language, the fingerprint's words): set behind the fingerprint; cleared a tap. */
  val setGreeting: suspend (String, Door, String, String, String) -> Unit = { _, _, _, _, _ -> },
  val clearGreeting: suspend (String, Door) -> Unit = { _, _ -> },
)

/**
 * A taf's doors (docs/doors.md), in Setup › Starts when: each door, open or closed, with Edit for its own screen (its address,
 * who may give it work, its day), then Add a door….
 */
@Composable
fun DoorsList(taf: Taf, state: AppState, actions: DoorActions, myEmail: String?) {
  val doors = state.doors[taf.id] ?: TafDoors()
  val scope = rememberCoroutineScope()
  var adding by rememberSaveable { mutableStateOf(false) }
  var editing by rememberSaveable { mutableStateOf<String?>(null) }
  var pairing by remember { mutableStateOf<Door?>(null) }
  var removing by remember { mutableStateOf<Door?>(null) }
  LaunchedEffect(taf.id) { actions.load(taf.id) }
  // A door's own sheet reads the doors again as it opens: what tafs cloud counts moves while the list stays drawn (an API key's
  // last use, today's requests), and the sheet shows tafs cloud's state as it is now, not as the list first read it.
  LaunchedEffect(editing) { if (editing != null) actions.load(taf.id) }

  doors.doors.forEach { door ->
    Row(
      Modifier.fillMaxWidth().heightIn(min = 48.dp),
      horizontalArrangement = Arrangement.spacedBy(8.dp),
      verticalAlignment = Alignment.CenterVertically,
    ) {
      DoorBadge(door.app, door.open, 28)
      Column(Modifier.weight(1f)) {
        Text(door.label, style = scaled(15, FontWeight.SemiBold, Theme.ink))
        Text(door.words?.state ?: DoorWords.status(door), style = scaled(13, color = Theme.soft))
      }
      Text(
        SetupWords.EDIT,
        style = scaled(14, FontWeight.SemiBold, Theme.amberText),
        modifier = Modifier.heightIn(min = 44.dp).tapping { editing = door.id }.padding(horizontal = 6.dp, vertical = 12.dp),
      )
    }
  }
  if (doors.loaded && doors.addable.isNotEmpty()) {
    androidx.compose.material3.TextButton(onClick = { adding = true }, modifier = Modifier.fillMaxWidth()) {
      Text("+", style = scaled(22, FontWeight.SemiBold, Theme.amberText))
      Text(SetupWords.ADD_DOOR, style = scaled(15, FontWeight.SemiBold, Theme.amberText), modifier = Modifier.padding(start = 8.dp))
    }
  }
  doors.error?.let { Text(it, style = scaled(13, color = Theme.no)) }
  val checks = actions.draftChecks?.collectAsState()?.value.orEmpty()
  doors.sendConnect?.let { step ->
    SendConnectStep(step, doors.busy, doors.sendError, step.card?.let { card -> bot.tafs.app.kiff.SignCheck.keyOf(card.body)?.let { checks[it] } }) { scope.launch { actions.giveDoorTools(taf.id) } }
  }
  doors.phoneConnect?.let { step ->
    PhoneConnectStep(step, doors.busy, doors.phoneError, step.card?.let { card -> bot.tafs.app.kiff.SignCheck.keyOf(card.body)?.let { checks[it] } }) { scope.launch { actions.givePhoneStep(taf.id) } }
  }

  editing?.let { id -> doors.doors.firstOrNull { it.id == id } }?.let { door ->
    @OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)
    DriveSheet(
      onDismissRequest = { editing = null },
      sheetState = androidx.compose.material3.rememberModalBottomSheetState(skipPartiallyExpanded = true),
      containerColor = Theme.background,
    ) {
      Column(
        Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 12.dp).padding(bottom = 16.dp).navigationBarsPadding(),
        verticalArrangement = Arrangement.spacedBy(12.dp),
      ) {
        if (door.kind == "api" && bot.tafs.app.kiff.ApiDoorFeature.on) ApiDoorPanels(taf, door, doors, actions.api, onRemove = { removing = door })
        else DoorPanels(taf, door, doors, myEmail, actions, onPair = { pairing = door }, onRemove = { removing = door })
        // What the door's service refused (a switch, open, unpair), in the sheet where it was tapped: the list's own line is under it.
        doors.error?.let { Text(it, style = scaled(13, color = Theme.no), modifier = Modifier.testTag(DOOR_SHEET_ERROR)) }
        Text(DoorWords.footer(taf.name), style = scaled(13, color = Theme.dim))
      }
    }
  }
  if (adding) AddDoorSheet(
    doors,
    slack = SlackPicking(state.slackBots(taf.id), state.slackChannels, actions.loadSlackChannels) { app, grant, channel ->
      scope.launch { if (actions.addSlack(taf.id, app, grant, channel) != null) adding = false }
    },
    bots = BotPicking({ provider -> state.bots(taf.id, provider) }) { app, grant ->
      scope.launch { if (actions.addBot(taf.id, app, grant) != null) adding = false }
    },
    onClose = { adding = false },
  ) { app ->
    scope.launch { if (actions.add(taf.id, app) != null) adding = false }
  }
  pairing?.let { d ->
    PairDialog(d, doors.busy, onClose = { pairing = null }) { sender, name ->
      scope.launch {
        actions.pair(taf.id, d, sender, name)
        if (state.doors[taf.id]?.error == null) pairing = null
      }
    }
  }
  removing?.let { d ->
    DriveAlert(
      onDismissRequest = { removing = null },
      title = { Text(DoorWords.removeTitle(d)) },
      // An `api` door's keys stop working with it, and it goes only signed.
      text = { Text(if (d.kind == "api") Words.Door.Api.removeBody(app = d.label, taf = taf.name) else DoorWords.removeBody(taf.name)) },
      confirmButton = {
        TextButton({
          removing = null
          editing = null
          scope.launch { if (d.kind == "api") actions.api.remove(taf.id, d, DoorWords.removeTitle(d)) else actions.remove(taf.id, d) }
        }, Modifier.confirms()) { Text(Words.Door.remove, color = Theme.no) }
      },
      dismissButton = { TextButton({ removing = null }) { Text(Words.Common.cancel, color = Theme.soft) } },
      containerColor = Theme.panel,
    )
  }
}

/**
 * A taf's door tools and their Cards to give (`send_connect`, docs/doors.md, "Connecting them"), all in tafs cloud's and KIFF's
 * words: the step's title and why, then a line for each tool to connect, or each Card in KIFF's own lines, and what any other
 * address does. One button gives it behind the fingerprint; the app decides nothing about what's offered.
 */

/**
 * A phone line Coach proposed for the taf (`phone_connect`, docs/doors.md, "A line proposed, signed and claimed"), one step at a
 * time, every word tafs cloud's or KIFF's: the callers' notice to confirm; the relay tools' lines; the phone Card in KIFF's words;
 * then the claim. Connect and card are approved with the fingerprint, as a door's tools are; the notice and the claim are the
 * person's press. The claim's own yes comes after, from KIFF, in Needs you.
 */
@Composable
internal fun PhoneConnectStep(step: bot.tafs.app.kiff.PhoneConnect, busy: Boolean, error: String?, check: bot.tafs.app.kiff.SignCheck.Out?, give: () -> Unit) {
  // A Card step draws only KIFF's lines from this phone's own preview of its exact bytes, and offers to sign only on a passed check.
  val signs = check as? bot.tafs.app.kiff.SignCheck.Out.Sign
  val cardHolds = step.card == null || signs != null
  Column(Modifier.fillMaxWidth().testTag(PHONE_CONNECT), verticalArrangement = Arrangement.spacedBy(6.dp)) {
    Text(step.words.title, style = scaled(15, FontWeight.SemiBold, Theme.ink))
    if (step.words.intro.isNotBlank()) Text(step.words.intro, style = scaled(13, color = Theme.soft))
    step.notice?.takeIf { it.isNotBlank() }?.let { Text(it, style = scaled(13, color = Theme.ink), modifier = Modifier.testTag(PHONE_NOTICE)) }
    step.connect?.lines?.forEach { Text("\u00b7 $it", style = scaled(13, color = Theme.ink)) }
    if (step.card != null) signs?.lines?.forEach { lines -> lines.forEach { Text(it, style = scaled(13, color = Theme.ink)) } }
    val label = when {
      !step.notice.isNullOrBlank() -> step.words.confirm.ifBlank { Words.Common.`continue` }
      step.claim -> step.words.claim.ifBlank { Words.Common.`continue` }
      else -> Words.Approval.approveWith(bot.tafs.app.design.LocalBiometry.current)
    }
    bot.tafs.app.design.PrimaryButton(label, give, enabled = !busy && cardHolds, modifier = Modifier.confirms().testTag(PHONE_CONNECT_GIVE))
    if (!cardHolds && check != null) Text(Words.Approval.cardWordsMissing, style = scaled(13, color = Theme.no))
    error?.let { Text(it, style = scaled(13, color = Theme.no)) }
  }
}

const val PHONE_CONNECT = "phone-connect"
const val PHONE_NOTICE = "phone-notice"
const val PHONE_CONNECT_GIVE = "phone-connect-give"

@Composable
internal fun SendConnectStep(step: bot.tafs.app.kiff.DoorSendConnect, busy: Boolean, error: String?, check: bot.tafs.app.kiff.SignCheck.Out?, give: () -> Unit) {
  val signs = check as? bot.tafs.app.kiff.SignCheck.Out.Sign
  val cardHolds = step.card == null || signs != null
  Column(Modifier.fillMaxWidth().testTag("send-connect"), verticalArrangement = Arrangement.spacedBy(6.dp)) {
    Text(step.words.title, style = scaled(15, FontWeight.SemiBold, Theme.ink))
    if (step.words.intro.isNotBlank()) Text(step.words.intro, style = scaled(13, color = Theme.soft))
    step.connect?.lines?.forEach { Text("\u00b7 $it", style = scaled(13, color = Theme.ink)) }
    if (step.card != null) signs?.lines?.forEach { lines -> lines.forEach { Text(it, style = scaled(13, color = Theme.ink)) } }
    // What any other send does: tafs cloud's rule with door_answer's count from the Card signed here, else its `other`.
    step.anyOtherLine.takeIf { it.isNotBlank() }?.let { Text(it, style = scaled(13, color = Theme.dim)) }
    bot.tafs.app.design.PrimaryButton(
      Words.Approval.approveWith(bot.tafs.app.design.LocalBiometry.current),
      give,
      enabled = !busy && cardHolds,
      modifier = Modifier.confirms().testTag("send-connect-give"),
    )
    if (!cardHolds && check != null) Text(Words.Approval.cardWordsMissing, style = scaled(13, color = Theme.no))
    error?.let { Text(it, style = scaled(13, color = Theme.no)) }
  }
}

/**
 * What waits for the owner at the taf's doors, on its Activity: strangers' knocks (Do it, Pair them, Ignore), then a paired
 * sender's message kept from its knock.
 */
/** A case's own screen: Back, then its thread with the actions allowed now (Send, Edit, Reply myself, Close), in tafs cloud's words. */
@Composable
internal fun CaseScreen(taf: Taf, open: bot.tafs.app.kiff.CaseView, state: AppState, actions: DoorActions) {
  val doors = state.doors[taf.id] ?: return
  OutlineButton(Words.Common.back, { actions.closeCase(taf.id) }, Modifier.testTag("case-back"))
  CaseThread(open, doors.busy, doors.error) { action, text ->
    if (action.id == "connect_app") { actions.connectApp?.takeIf { state.canManageCards }?.invoke(); false }
    else actions.actOnCase(taf.id, open, action, text)
  }
}

/**
 * The case list as Activity's record, while tafs cloud serves no sections yet: each case as it's served (its subject or
 * writer, its state, why it waits), with no buttons. A tap opens its case screen, where its actions are.
 */
@Composable
internal fun CaseListAsRecord(taf: Taf, state: AppState, actions: DoorActions) {
  val doors = state.doors[taf.id] ?: return
  val scope = rememberCoroutineScope()
  Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
    doors.casesError?.let { Text(it, style = scaled(13, color = Theme.no), modifier = Modifier.testTag("cases-error")) }
    doors.cases.forEach { row -> CaseRowCard(row, doors.busy, { scope.launch { actions.openCase(taf.id, row.id) } }, buttons = false) }
  }
}

@Composable
fun KnocksPanel(taf: Taf, state: AppState, actions: DoorActions) {
  val doors = state.doors[taf.id] ?: return
  val scope = rememberCoroutineScope()
  val (paired, waiting) = doors.openKnocks.filter { !it.isLine }.partition { it.paired }
  // At the door, in Setup: what waits there. The mail threads aren't drawn here: they're Activity's, as its record and its case
  // screen. tafs cloud leaves out of the lists below whatever a case covers, so nothing shows twice and the app sorts nothing.
  // Replies the taf wrote to someone outside, held for the owner: the exact text that would go, then Send or Don't send, in
  // tafs cloud's words. One from a tafs cloud that sends no words isn't drawn: the app has none of its own for it.
  doors.shownReplies.filter { it.words != null }.forEach { reply -> HeldReplyCard(reply, doors.busy, { actions.sendReply(taf.id, reply) }, { actions.discardReply(taf.id, reply) }) }
  // Writers the taf couldn't answer: nothing was drafted, so the owner answers in their own words, ignores it, or connects the
  // app it needs. One from a tafs cloud that sends no words isn't drawn.
  doors.shownUnanswered.filter { it.words != null }.forEach { writer ->
    UnansweredCard(
      writer, doors.busy,
      answer = { text -> actions.answerUnanswered(taf.id, writer, text) },
      ignore = { actions.ignoreUnanswered(taf.id, writer) },
      connect = actions.connectApp?.takeIf { state.canManageCards },
      setup = actions.addToSetup?.takeIf { state.mayAskCoachAbout(taf.id) }?.let { add -> { need -> add(taf.id, need) } },
    )
  }
  if (waiting.isNotEmpty()) {
    Panel(stroke = Theme.amber.copy(alpha = 0.45f)) {
      Eyebrow(Words.Door.knocksWaiting, Theme.amber)
      waiting.forEach { KnockCard(it, taf.name, doors.busy, compact = true) { action, say -> scope.launch { actions.answer(taf.id, it, action, say) } } }
    }
  }
  if (paired.isNotEmpty()) {
    Panel {
      Eyebrow(Words.Door.paired)
      paired.forEach { KnockCard(it, taf.name, doors.busy, compact = true) { action, say -> scope.launch { actions.answer(taf.id, it, action, say) } } }
    }
  }
}

/** One held reply: tafs cloud's line, its subject, the exact text that would go, and Send (behind the fingerprint) or Don't send. */
@Composable
internal fun HeldReplyCard(reply: bot.tafs.app.kiff.HeldReply, busy: Boolean, send: suspend () -> Boolean, discard: suspend () -> Boolean) {
  val words = reply.words ?: return
  val scope = rememberCoroutineScope()
  Panel(stroke = Theme.amber.copy(alpha = 0.45f), modifier = Modifier.testTag("reply-" + reply.run)) {
    Text(words.line, style = scaled(14, FontWeight.SemiBold, Theme.ink))
    // Why it waits, in tafs cloud's words, before the text and Send (one tap would send what they name): a site, an id or a person
    // the reply names. Drawn with no direction character, since a host in it came from the reply. As the iPhone draws them.
    reply.concerns.forEach {
      Text(it, style = scaled(13, FontWeight.SemiBold, Theme.amberText), modifier = Modifier.testTag("reply-concern"))
    }
    // A reason tafs cloud sent that this build couldn't read: said, so it never reads as held only because the door asks first.
    if (reply.heldConcerns.unread) Text(Words.Door.heldReasonUnread, style = scaled(13, FontWeight.SemiBold, Theme.amberText), modifier = Modifier.testTag("reply-concern-unread"))
    reply.subject?.takeIf { it.isNotBlank() }?.let { Text(it, style = scaled(13, FontWeight.Medium, Theme.soft)) }
    // The exact text: what Send signs the hash of, and all that goes.
    androidx.compose.foundation.text.selection.SelectionContainer {
      Text(reply.text, style = scaled(14, color = Theme.ink), modifier = Modifier.testTag("reply-text"))
    }
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
      Box(Modifier.weight(1f)) {
        ApprovalGate { PrimaryButton(words.send, { scope.launch { send() } }, Modifier.fillMaxWidth().confirms(), enabled = !busy) }
      }
      OutlineButton(words.discard, { scope.launch { discard() } }, Modifier.weight(1f).confirms(), enabled = !busy)
    }
  }
}

/**
 * A writer the taf couldn't answer, in tafs cloud's words: its line and subject, Connect an app (only when tafs cloud offers it, to whoever can connect one),
 * Answer them yourself, which opens a field for the owner's own words and Send (behind the fingerprint, signed over exactly what
 * was typed), and Ignore.
 */
@Composable
internal fun UnansweredCard(writer: bot.tafs.app.kiff.Unanswered, busy: Boolean, answer: suspend (String) -> Boolean, ignore: suspend () -> Boolean, connect: (() -> Unit)?, setup: ((String) -> Unit)? = null) {
  val words = writer.words ?: return
  val scope = rememberCoroutineScope()
  var answering by rememberSaveable(writer.run) { mutableStateOf(false) }
  var text by rememberSaveable(writer.run) { mutableStateOf("") }
  Panel(stroke = Theme.amber.copy(alpha = 0.45f), modifier = Modifier.testTag("unanswered-" + writer.run)) {
    Text(words.line, style = scaled(14, FontWeight.SemiBold, Theme.ink))
    writer.subject?.takeIf { it.isNotBlank() }?.let { Text(it, style = scaled(13, FontWeight.Medium, Theme.soft)) }
    // Only for someone who can connect an app: anyone else would open a list they can't add to.
    if (connect != null) words.connect?.takeIf { it.isNotBlank() }?.let { PrimaryButton(it, connect, Modifier.fillMaxWidth(), enabled = !busy) }
    // Add to the setup (a folder, a sheet): tafs cloud's need, written in, opens the taf's Improve in Coach's message box for the
    // owner to read and send. Nothing is sent from here.
    val need = words.setupText?.takeIf { it.isNotBlank() }
    if (setup != null && need != null) words.setup?.takeIf { it.isNotBlank() }?.let { PrimaryButton(it, { setup(need) }, Modifier.fillMaxWidth().testTag("unanswered-setup"), enabled = !busy) }
    if (answering) {
      // The owner's words exactly as typed: what Send signs the hash of, and all that goes.
      Box(Modifier.testTag("unanswered-text")) { Field(text, { text = it }, hint = "", minHeight = 80) }
      Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Box(Modifier.weight(1f)) {
          // tafs cloud sends no word for this button yet; the app's own "Send" stands in.
          ApprovalGate { PrimaryButton(Words.Common.send, { scope.launch { if (answer(text)) answering = false } }, Modifier.fillMaxWidth().confirms(), enabled = !busy && text.isNotBlank()) }
        }
        OutlineButton(Words.Common.cancel, { answering = false }, Modifier.weight(1f), enabled = !busy)
      }
    } else {
      Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        OutlineButton(words.reply, { answering = true }, Modifier.weight(1f), enabled = !busy)
        OutlineButton(words.ignore, { scope.launch { ignore() } }, Modifier.weight(1f).confirms(), enabled = !busy)
      }
    }
  }
}

@Composable
private fun DoorPanels(taf: Taf, door: Door, doors: TafDoors, myEmail: String?, actions: DoorActions, onPair: () -> Unit, onRemove: () -> Unit) {
  val scope = rememberCoroutineScope()
  val clipboard = LocalClipboard.current
  var copied by remember { mutableStateOf(false) }
  Panel {
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
      DoorBadge(door.app, door.open, 34)
      Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Eyebrow(Words.Door.named(door.label))
        Text(door.words?.state ?: DoorWords.status(door), style = scaled(13, FontWeight.Medium, Theme.soft))
      }
      Switch(
        checked = door.open,
        onCheckedChange = { on -> scope.launch { actions.setOpen(taf.id, door, on) } },
        enabled = !doors.busy,
        colors = SwitchDefaults.colors(checkedTrackColor = Theme.ok),
      )
    }
    Text(door.address, style = scaled(15, FontWeight.Medium, Theme.ink, mono = true))
    if (door.kind == "email") {
      OutlineButton(
        if (copied) Words.Common.copied else Words.Door.copyAddress,
        {
          scope.launch {
            clipboard.setClipEntry(ClipEntry(bot.tafs.app.model.Res.clip("address", door.address)))
            copied = true
            kotlinx.coroutines.delay(1_400)
            copied = false
          }
        },
        Modifier.fillMaxWidth(),
      )
    }
    Meter(door.today.toDouble() / maxOf(door.limit, 1), if (door.resting) Theme.dim else Theme.tafColor(taf.colorIndex))
    Text(DoorWords.dayLine(door), style = scaled(12, color = Theme.dim))
    DoorWords.othersLine(door)?.let { Text(it, style = scaled(12, color = Theme.dim)) }
  }
  Panel {
    Eyebrow(DoorWords.keysTitle(door))
    if (door.holdsKeys) {
      door.keys.forEach { key ->
        val (name, address) = DoorWords.keyName(key, myEmail)
        Row(verticalAlignment = Alignment.CenterVertically) {
          Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(name, style = scaled(15, FontWeight.SemiBold, Theme.ink))
            address?.let { Text(it, style = scaled(12, color = Theme.dim, mono = true)) }
          }
          if (!key.auto) {
            Text(
              Words.Door.unpair,
              style = scaled(13, FontWeight.Medium, Theme.soft),
              modifier = Modifier.heightIn(min = 44.dp).confirms().tapping { scope.launch { actions.unpair(taf.id, door, key) } }.padding(start = 8.dp, top = 8.dp),
            )
          }
        }
      }
      Text(DoorWords.keysFoot(door), style = scaled(12, color = Theme.dim))
      door.words?.pairFromKnock?.let { Text(it, style = scaled(13, color = Theme.soft)) }
      // Pairing's ⓘ beside it, only with tafs cloud's whole sheet.
      Row(verticalAlignment = Alignment.CenterVertically) {
        OutlineButton(Words.Door.pairSomeone, onPair, Modifier.weight(1f).confirms())
        SheetInfo(door.words?.pairSheetShown, SHEET_PAIR)
      }
    } else {
      Text(DoorWords.noKeys(door, taf.name), style = scaled(15, color = Theme.ink))
    }
    Text(Words.Door.removeDoor, style = scaled(14, FontWeight.Medium, Theme.no), modifier = Modifier.heightIn(min = 44.dp).confirms().tapping(onClick = onRemove).padding(top = 8.dp))
  }
  DoorAnswers(taf, door, doors.busy, actions)
  DoorGreetingPanel(taf, door, doors.busy, actions)
}

/**
 * A phone door's own greeting (docs/doors.md): what every caller hears first. Drawn only with tafs cloud's whole words for it
 * ([bot.tafs.app.kiff.GreetingText]). The owner writes the opening (at most [bot.tafs.app.kiff.GREETING_OPENING_MAX] characters)
 * and picks one of the languages tafs cloud offers today; tafs cloud's own line follows it, drawn read-only, as callers hear it.
 * Save asks for the fingerprint in tafs cloud's prompt; clearing it is a tap.
 */
@Composable
internal fun DoorGreetingPanel(taf: Taf, door: Door, busy: Boolean, actions: DoorActions) {
  if (door.kind != "phone") return
  val w = door.words?.greetingShown ?: return
  val scope = rememberCoroutineScope()
  val offered = w.languages.map { it.code }
  var opening by remember(door.id, door.greeting) { mutableStateOf(door.greeting?.opening.orEmpty()) }
  var language by remember(door.id, door.greeting) { mutableStateOf(door.greeting?.language?.takeIf { it in offered } ?: offered.first()) }
  val trimmed = opening.trim()
  val changed = trimmed != door.greeting?.opening || language != door.greeting?.language
  // Markup is refused by tafs cloud, so it's never sent behind the fingerprint: Save stays off, with tafs cloud's reason when served.
  val markup = bot.tafs.app.kiff.greetingHasMarkup(trimmed)
  val ready = trimmed.isNotEmpty() && changed && !busy && !markup
  Panel(Modifier.testTag(DOOR_GREETING)) {
    Text(w.title, style = scaled(15, FontWeight.SemiBold, Theme.ink))
    Text(w.line, style = scaled(13, color = Theme.soft))
    Box(Modifier.testTag(DOOR_GREETING_FIELD)) {
      Field(opening, { opening = it.replace(Regex("\\s+"), " ").take(bot.tafs.app.kiff.GREETING_OPENING_MAX) }, w.hint)
    }
    if (markup && w.markup.isNotBlank()) Text(w.markup, style = scaled(13, color = Theme.amberText), modifier = Modifier.testTag(DOOR_GREETING_MARKUP))
    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
      w.languages.forEach { l ->
        val picked = l.code == language
        Text(
          l.name,
          style = scaled(13, FontWeight.Medium, if (picked) Theme.ink else Theme.soft),
          modifier = Modifier.heightIn(min = 44.dp).testTag(DOOR_GREETING_LANGUAGE + l.code)
            .semantics { selected = picked; role = Role.RadioButton }
            .tapping { language = l.code }.padding(horizontal = 8.dp, vertical = 10.dp),
        )
      }
    }
    // tafs cloud's own line, after the opening: callers hear it as it is, and nobody edits it here.
    Text(w.fixedLineIn(language), style = scaled(12, color = Theme.dim), modifier = Modifier.testTag(DOOR_GREETING_FIXED))
    PrimaryButton(Words.Common.save, { scope.launch { actions.setGreeting(taf.id, door, trimmed, language, w.onPrompt) } },
      Modifier.fillMaxWidth().testTag(DOOR_GREETING_SAVE), enabled = ready)
    if (door.greeting != null && w.clear.isNotBlank()) {
      Text(
        w.clear,
        style = scaled(14, FontWeight.Medium, Theme.soft),
        modifier = Modifier.heightIn(min = 44.dp).testTag(DOOR_GREETING_CLEAR)
          .tapping { if (!busy) scope.launch { actions.clearGreeting(taf.id, door) } }.padding(top = 8.dp),
      )
    }
  }
}

/** Test tags for a phone door's greeting panel. */
const val DOOR_GREETING = "door-greeting"
const val DOOR_GREETING_FIELD = "door-greeting-field"
const val DOOR_GREETING_LANGUAGE = "door-greeting-language-"
const val DOOR_GREETING_FIXED = "door-greeting-fixed"
const val DOOR_GREETING_SAVE = "door-greeting-save"
const val DOOR_GREETING_CLEAR = "door-greeting-clear"
const val DOOR_GREETING_MARKUP = "door-greeting-markup"

/**
 * An email door's answer settings (docs/doors.md): "answers anyone proven" and "sends its replies by itself", each a switch drawn
 * only with tafs cloud's words for it ([DoorSettingText.whole]). On asks for the fingerprint in tafs cloud's prompt; off is a tap.
 */
@Composable
internal fun DoorAnswers(taf: Taf, door: Door, busy: Boolean, actions: DoorActions) {
  if (door.kind != "email" || door.proof != "proven") return
  val proven = door.words?.provenSenders?.takeIf { it.whole }
  val replies = door.words?.replies?.takeIf { it.whole }
  if (proven == null && replies == null) return
  val scope = rememberCoroutineScope()
  Panel {
    proven?.let { w ->
      DoorSettingRow(w, door.provenSenders, busy, Modifier.testTag(DOOR_PROVEN_SENDERS), SHEET_PROVEN_SENDERS) { on ->
        scope.launch { actions.setAnswers(taf.id, door, null, on, w.onPrompt) }
      }
    }
    replies?.let { w ->
      DoorSettingRow(w, door.replies == "auto", busy, Modifier.testTag(DOOR_REPLIES_AUTO), SHEET_REPLIES) { on ->
        scope.launch { actions.setAnswers(taf.id, door, if (on) "auto" else "ask", null, w.onPrompt) }
      }
    }
  }
}

@Composable
private fun DoorSettingRow(words: bot.tafs.app.kiff.DoorSettingText, on: Boolean, busy: Boolean, modifier: Modifier, sheetTag: String, change: (Boolean) -> Unit) {
  Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
      // Its ⓘ beside its name, only with tafs cloud's whole sheet.
      Row(verticalAlignment = Alignment.CenterVertically) {
        Text(words.title, style = scaled(15, FontWeight.SemiBold, Theme.ink), modifier = Modifier.weight(1f, fill = false))
        SheetInfo(words.sheetShown, sheetTag)
      }
      Text(words.line, style = scaled(13, color = Theme.soft))
    }
    Switch(
      checked = on,
      onCheckedChange = change,
      enabled = !busy,
      colors = SwitchDefaults.colors(checkedTrackColor = Theme.ok),
      modifier = modifier.semantics { contentDescription = words.title },
    )
  }
}

/** Test tags for an email door's two answer switches, and for what its service refused, drawn in the door's own sheet. */
const val DOOR_PROVEN_SENDERS = "door-proven-senders"
const val DOOR_SHEET_ERROR = "door-sheet-error"
const val DOOR_REPLIES_AUTO = "door-replies-auto"

/** A door's app, as a small round badge: filled while open. */
@Composable
fun DoorBadge(app: String, open: Boolean, size: Int = 24) {
  val fill = if (app == "+") Color.Transparent else if (open) doorColor(app) else Theme.panel
  Box(
    Modifier
      .size(size.dp)
      .clip(CircleShape)
      .background(fill)
      .border(BorderStroke(1.5.dp, if (open && app != "+") Color.Transparent else Theme.ink.copy(alpha = 0.25f)), CircleShape),
    contentAlignment = Alignment.Center,
  ) {
    Text(
      if (app == "+") "+" else DoorNames.mark(app),
      style = scaled((size * 0.46f).toInt(), FontWeight.ExtraBold, if (open && app != "+") Color.White else Theme.dim, display = true),
    )
  }
}

private fun doorColor(app: String): Color = when (app) {
  "email" -> Theme.blue
  "whatsapp" -> Theme.ok
  // The same colour on every launch: from the name's letters, not its hash.
  else -> Theme.tafColor(app.sumOf { it.code })
}

/** Picks the app a new door opens on: those that can tell who's writing first. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun AddDoorSheet(doors: TafDoors, slack: SlackPicking, bots: BotPicking, onClose: () -> Unit, onPick: (DoorApp) -> Unit) {
  // Slack has a step of its own: the taf's Slack bot connection, then a channel it sees. A bot door's (tafs cloud says which) is the bot alone.
  var slackApp by remember { mutableStateOf<DoorApp?>(null) }
  var botApp by remember { mutableStateOf<DoorApp?>(null) }
  DriveSheet(
    onDismissRequest = onClose,
    sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
    containerColor = Theme.background,
  ) {
    Column(Modifier.fillMaxWidth().fillMaxHeight(0.6f).navigationBarsPadding()) {
      Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
        Text(Words.Door.addDoor, style = scaled(24, FontWeight.Bold, Theme.ink, display = true))
        Text(Words.Common.done, style = scaled(17, FontWeight.SemiBold, Theme.amber), modifier = Modifier.heightIn(min = 44.dp).tapping(onClick = onClose).padding(top = 8.dp))
      }
      Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 12.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        // WhatsApp's signup runs in a browser this app doesn't open yet.
        val offered = doors.addable.filter { it.kind != "whatsapp" }
        val pick: (DoorApp) -> Unit = { app ->
          when {
            app.bot != null -> { botApp = app; slackApp = null }
            app.kind == "slack" -> { slackApp = app; botApp = null }
            else -> onPick(app)
          }
        }
        slackApp?.let { app -> SlackDoorStep(app, slack, doors.busy) }
        botApp?.let { app -> BotDoorStep(app, bots, doors.busy) }
        AppSection(Words.Door.provenSection, offered.filter { it.proof == "proven" }, doors.busy, pick)
        AppSection(Words.Door.unprovenSection, offered.filter { it.proof != "proven" }, doors.busy, pick)
        if (offered.isEmpty()) Text(Words.Door.noMore, style = scaled(13, color = Theme.dim))
        if (doors.addable.any { it.kind == "whatsapp" }) Text(DoorWords.WHATSAPP_ELSEWHERE, style = scaled(12, color = Theme.dim))
        doors.error?.let { Text(it, style = scaled(13, color = Theme.no)) }
        Text(Words.Door.repliesOnly, style = scaled(12, color = Theme.dim), modifier = Modifier.padding(top = 6.dp))
      }
    }
  }
}

@Composable
private fun AppSection(title: String, apps: List<DoorApp>, busy: Boolean, onPick: (DoorApp) -> Unit) {
  if (apps.isEmpty()) return
  Eyebrow(title)
  apps.forEach { app ->
    val shape = RoundedCornerShape(14.dp)
    Row(
      Modifier
        .fillMaxWidth()
        .clip(shape)
        .background(Theme.panel)
        .border(BorderStroke(1.dp, Theme.line), shape)
        .tapping(enabled = !busy) { onPick(app) }
        .padding(8.dp),
      horizontalArrangement = Arrangement.spacedBy(8.dp),
      verticalAlignment = Alignment.CenterVertically,
    ) {
      DoorBadge(app.id, true, 32)
      Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(app.label, style = scaled(15, FontWeight.SemiBold, Theme.ink))
        Text(app.how, style = scaled(12, color = Theme.dim))
      }
    }
  }
}

/** Pairs a sender with a door: they can give the taf work from now on. */
@Composable
private fun PairDialog(door: Door, busy: Boolean, onClose: () -> Unit, onPair: (String, String) -> Unit) {
  var sender by remember { mutableStateOf("") }
  var name by remember { mutableStateOf("") }
  DriveAlert(
    onDismissRequest = onClose,
    title = { Text(Words.Door.pairSomeone) },
    text = {
      Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(DoorWords.pairIntro(door), style = scaled(14, color = Theme.soft))
        Field(sender, { sender = it }, DoorWords.pairHint(door))
        Field(name, { name = it }, Words.Door.nameOptional)
      }
    },
    confirmButton = { TextButton({ onPair(sender, name) }, enabled = sender.isNotBlank() && !busy, modifier = Modifier.confirms()) { Text(Words.Door.pair, color = Theme.amber) } },
    dismissButton = { TextButton(onClose) { Text(Words.Common.cancel, color = Theme.soft) } },
    containerColor = Theme.panel,
  )
}

/** A text field on a panel, with its hint while empty: the doors' dialogs and the group name's. */
@Composable
internal fun Field(value: String, onValue: (String) -> Unit, hint: String, minHeight: Int = 20) {
  val shape = RoundedCornerShape(12.dp)
  BasicTextField(
    value = value,
    onValueChange = driveTyped(onValue),
    textStyle = scaled(15, color = Theme.ink),
    cursorBrush = SolidColor(Theme.amber),
    modifier = Modifier.fillMaxWidth().clip(shape).background(Theme.background).border(BorderStroke(1.dp, Theme.line), shape),
    decorationBox = { field ->
      Box(Modifier.padding(horizontal = 8.dp, vertical = 8.dp).heightIn(min = minHeight.dp)) {
        if (value.isEmpty()) Text(hint, style = scaled(15, color = Theme.dim))
        field()
      }
    },
  )
}

/** Someone without a key wrote: who, what they want, and the owner's three answers. */
@Composable
fun KnockCard(knock: Knock, tafName: String?, busy: Boolean, compact: Boolean = false, onAnswer: (String, String?) -> Unit) {
  var asking by remember { mutableStateOf(false) }
  val shape = RoundedCornerShape(16.dp)
  // A paired sender's message waits too, but it isn't a stranger at the door: it reads calmly, not in amber.
  val tone = if (knock.paired) Theme.ink.copy(alpha = 0.2f) else Theme.amber.copy(alpha = 0.45f)
  Column(
    Modifier
      .fillMaxWidth()
      .clip(shape)
      .background(if (knock.paired) Theme.panel else Theme.amber.copy(alpha = 0.07f))
      .border(BorderStroke(1.dp, tone), shape)
      .padding(8.dp),
    verticalArrangement = Arrangement.spacedBy(6.dp),
  ) {
    Text(DoorWords.knockTitle(knock), style = scaled(10, FontWeight.SemiBold, if (knock.paired) Theme.soft else Theme.amberText, mono = true))
    if (knock.paired) Text(DoorWords.PAIRED_LINE, style = scaled(12, color = Theme.dim))
    if (knock.rest != null) {
      Text(DoorWords.restLine(knock), style = scaled(14, color = Theme.ink))
      OutlineButton(Words.Common.ok, { onAnswer("ignore", null) }, Modifier.fillMaxWidth(), enabled = !busy)
    } else {
      Text(DoorWords.wrote(knock), style = scaled(14, FontWeight.SemiBold, Theme.ink))
      Text(knock.text, style = scaled(14, color = Theme.soft), maxLines = if (compact) 3 else 8, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
      DoorWords.attachments(knock)?.let { Text(it, style = scaled(12, color = Theme.dim)) }
      DoorWords.proofNote(knock)?.let { Text(it, style = scaled(12, color = Theme.dim)) }
      Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
        if (DoorWords.canDoIt(knock)) {
          Text(
            Words.Door.doItButton,
            style = scaled(14, FontWeight.SemiBold, Theme.panel),
            modifier = Modifier.heightIn(min = 44.dp).clip(CircleShape).background(Theme.amberText).confirms().tapping(enabled = !busy) { asking = true }.padding(horizontal = 12.dp, vertical = 8.dp),
          )
        }
        DoorWords.pairLabel(knock)?.let { label ->
          Text(
            label,
            style = scaled(14, FontWeight.Medium, Theme.ink),
            modifier = Modifier.heightIn(min = 44.dp).clip(CircleShape).border(BorderStroke(1.dp, Theme.ink.copy(alpha = 0.2f)), CircleShape).confirms().tapping(enabled = !busy) { onAnswer("pair", null) }.padding(horizontal = 10.dp, vertical = 8.dp),
          )
        }
        Text(
          Words.Door.ignore,
          style = scaled(14, FontWeight.Medium, Theme.soft),
          modifier = Modifier.heightIn(min = 44.dp).tapping(enabled = !busy) { onAnswer("ignore", null) }.padding(horizontal = 8.dp, vertical = 8.dp),
        )
      }
    }
  }
  if (asking) DoItDialog(knock, tafName, busy, onClose = { asking = false }) { say -> asking = false; onAnswer("do", say) }
}

/** "Do it": what the owner tells the taf to do about a knock. Their words are the instruction. */
@Composable
private fun DoItDialog(knock: Knock, tafName: String?, busy: Boolean, onClose: () -> Unit, onSend: (String) -> Unit) {
  var say by remember { mutableStateOf(DoorWords.DO_IT_DEFAULT) }
  DriveAlert(
    onDismissRequest = onClose,
    title = { Text(DoorWords.doItTitle(tafName)) },
    text = {
      Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(DoorWords.doItIntro(knock, tafName), style = scaled(14, color = Theme.soft))
        Field(say, { say = it }, Words.Door.whatShouldItDo, minHeight = 90)
      }
    },
    confirmButton = {
      TextButton({ onSend(say.trim()) }, modifier = Modifier.confirms(), enabled = say.isNotBlank() && !busy) { Text(if (busy) Words.Common.sending else tafName?.let { Words.Door.sendTo(it) } ?: Words.Door.sendToYourTaf, color = Theme.amber) }
    },
    dismissButton = { TextButton(onClose) { Text(Words.Common.cancel, color = Theme.soft) } },
    containerColor = Theme.panel,
  )
}

/** One knock in a taf's chat, at its time among the messages (docs/doors.md): the owner answers it there. */
@Composable
fun ChatKnock(tafId: String, tafName: String?, knock: Knock, state: AppState, actions: DoorActions) {
  val scope = rememberCoroutineScope()
  val busy = state.doors[tafId]?.busy ?: false
  KnockCard(knock, tafName, busy) { action, say -> scope.launch { actions.answer(tafId, knock, action, say) } }
}

/** The line over a door's message, and under its answer: where it came from, and how it went back. */
@Composable
fun DoorStamp(mark: DoorMark, fromOwner: Boolean) {
  Text(
    DoorWords.stamp(mark, fromOwner),
    style = scaled(10, FontWeight.Medium, if (mark.reply == "not_sent") Theme.no else Theme.blue, mono = true),
    maxLines = 2,
    textAlign = if (fromOwner) TextAlign.End else TextAlign.Start,
    modifier = Modifier.fillMaxWidth(),
  )
}

/** What the Slack step needs: the taf's Slack bot connections, the channels read for each, reading them, and adding the door. */
class SlackPicking(
  val bots: List<bot.tafs.app.kiff.Grant>,
  val channels: Map<String, List<bot.tafs.app.kiff.SlackChannel>>,
  val load: suspend (String) -> Unit,
  val add: (DoorApp, bot.tafs.app.kiff.Grant, bot.tafs.app.kiff.SlackChannel) -> Unit,
)

/**
 * The Slack door's step: the taf's Slack bot connection (one is picked when there's one), then a channel it sees. Picking a
 * channel asks once, then planque's subscription and the door are made.
 */
@Composable
private fun SlackDoorStep(app: DoorApp, slack: SlackPicking, busy: Boolean) {
  var bot by remember { mutableStateOf(slack.bots.singleOrNull()) }
  Panel {
    Eyebrow(Words.Door.slackDoor)
    if (slack.bots.isEmpty()) {
      Text(DoorWords.SLACK_CONNECT_FIRST, style = scaled(14, color = Theme.ink))
      return@Panel
    }
    if (bot == null) {
      Text(DoorWords.SLACK_WHICH_BOT, style = scaled(14, color = Theme.ink))
      slack.bots.forEach { grant ->
        Text(
          grant.account ?: grant.vendor,
          style = scaled(15, FontWeight.SemiBold, Theme.amber),
          modifier = Modifier.fillMaxWidth().heightIn(min = 44.dp).tapping { bot = grant }.padding(top = 10.dp),
        )
      }
      return@Panel
    }
    val grant = bot!!
    LaunchedEffect(grant.id) { slack.load(grant.id) }
    val channels = slack.channels[grant.id]
    Text(DoorWords.SLACK_WHICH_CHANNEL, style = scaled(14, color = Theme.ink))
    when {
      channels == null -> Text(Words.Door.readingChannels, style = scaled(13, color = Theme.soft))
      channels.isEmpty() -> Text(DoorWords.SLACK_NO_CHANNELS, style = scaled(13, color = Theme.soft))
      else -> channels.forEach { channel ->
        Text(
          (if (channel.private) "🔒 " else "#") + channel.name.ifBlank { channel.id },
          style = scaled(15, FontWeight.SemiBold, if (busy) Theme.dim else Theme.amber),
          modifier = Modifier.fillMaxWidth().heightIn(min = 44.dp).tapping(enabled = !busy) { slack.add(app, grant, channel) }.padding(top = 10.dp),
        )
      }
    }
  }
}

/** What a bot door's step needs: the taf's connections from a provider, and adding the door on one. */
class BotPicking(
  val bots: (String) -> List<bot.tafs.app.kiff.Grant>,
  val add: (DoorApp, bot.tafs.app.kiff.Grant) -> Unit,
)

/**
 * A bot door's step, such as Telegram's: the Slack step without a channel. tafs cloud names the provider and every word; each bot
 * is one door, a tap adds it, and pairing comes from knocks.
 */
@Composable
private fun BotDoorStep(app: DoorApp, picking: BotPicking, busy: Boolean) {
  val door = app.bot ?: return
  val bots = picking.bots(door.provider)
  Panel {
    Eyebrow(Words.Door.named(app.label))
    if (bots.isEmpty()) {
      Text(door.words.none, style = scaled(14, color = Theme.ink))
      return@Panel
    }
    Text(door.words.pick, style = scaled(14, color = Theme.ink))
    bots.forEach { grant ->
      Text(
        grant.botName ?: grant.account ?: grant.vendor,
        style = scaled(15, FontWeight.SemiBold, if (busy) Theme.dim else Theme.amber),
        modifier = Modifier.fillMaxWidth().heightIn(min = 44.dp).tapping(enabled = !busy) { picking.add(app, grant) }.padding(top = 10.dp),
      )
    }
  }
}
