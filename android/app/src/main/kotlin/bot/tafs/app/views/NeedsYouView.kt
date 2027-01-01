package bot.tafs.app.views

import bot.tafs.app.design.forward
import bot.tafs.app.design.tapping
import bot.tafs.app.model.Words
import bot.tafs.app.drive.confirms
import bot.tafs.app.model.SecondStep
import bot.tafs.app.model.shortTime
import bot.tafs.app.model.dayTitle
import bot.tafs.app.model.localDate
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.background
import androidx.compose.foundation.shape.CircleShape
import bot.tafs.app.design.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import bot.tafs.app.drive.DriveAlert
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.size
import androidx.compose.material3.CircularProgressIndicator
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import bot.tafs.app.app.Relink
import bot.tafs.app.design.Eyebrow
import androidx.compose.ui.platform.LocalUriHandler
import bot.tafs.app.design.LocalBiometry
import bot.tafs.app.kiff.AnswerRefusals
import androidx.compose.foundation.text.selection.SelectionContainer
import kotlinx.coroutines.launch
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import bot.tafs.app.app.AppModel
import bot.tafs.app.app.AppState
import bot.tafs.app.app.heldAskable
import bot.tafs.app.app.Mode
import bot.tafs.app.kiff.NeedsYouRef
import bot.tafs.app.kiff.AgentDraft
import bot.tafs.app.kiff.Version
import bot.tafs.app.design.OutlineButton
import bot.tafs.app.design.Panel
import bot.tafs.app.design.PrimaryButton
import bot.tafs.app.design.ScreenTitle
import bot.tafs.app.design.TafAvatar
import bot.tafs.app.design.Theme
import bot.tafs.app.design.scaled
import bot.tafs.app.model.Answer
import bot.tafs.app.model.HeldCall
import java.time.Duration
import java.time.Instant
import kotlinx.coroutines.delay
import bot.tafs.app.design.PageWidth
import bot.tafs.app.design.pageColumn
import bot.tafs.app.signing.Biometry

/** While a call waits: nothing the call asks for happens until someone approves it. */
val NOTHING_SENT get() = Words.NeedsYou.nothingSent

/** Needs you's line for held calls this build couldn't read. */
internal const val HELD_UNREAD = "needs-you-held-unread"
internal const val HELD_UNREADABLE = "needs-you-held-unreadable"

/** Needs you's line in place of "Nothing is waiting" before its lists are read, and when they couldn't be. */
internal const val NEEDS_YOU_READING = "needs-you-reading"
internal const val NEEDS_YOU_UNREAD = "needs-you-unread"

/** One row of Needs you: its key, the parts of tafs cloud's order that name it, and how it's drawn. */
internal class NeedsYouRow(val key: String, val refs: List<NeedsYouRef>, val draw: @Composable () -> Unit)

/**
 * [rows] in tafs cloud's one order ([NeedsYouRef]): each row where the first part that names it stands. A row with a name the
 * order doesn't hold came after Home was read, so it's the newest and stands first, as Windows draws it; a row with no name in
 * any order (a knock) stands after the rest. Each keeps the order it came in among its own. With no order, the rows as they came.
 */
internal fun <T> inNeedsYouOrder(rows: List<T>, order: List<NeedsYouRef>, refs: (T) -> List<NeedsYouRef>): List<T> {
  if (order.isEmpty()) return rows
  val at = HashMap<NeedsYouRef, Int>()
  order.forEachIndexed { i, r -> at.putIfAbsent(r, i) }
  fun place(row: T): Int {
    val named = refs(row)
    return named.mapNotNull(at::get).minOrNull() ?: if (named.isEmpty()) Int.MAX_VALUE else -1
  }
  return rows.withIndex().sortedWith(compareBy<IndexedValue<T>>({ place(it.value) }, { it.index })).map { it.value }
}

/** Needs you's line that its last read failed, above what it read before. */
const val NEEDS_YOU_READ_FAILED = "needs-you-read-failed"

/** The last read failed, in the words the Tafs tab says it in, with the shared Try again. */
@Composable
private fun ReadFailedLine(words: String, onRetry: () -> Unit) {
  Column(Modifier.fillMaxWidth().testTag(NEEDS_YOU_READ_FAILED).padding(bottom = 8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
    Text(words, style = scaled(14, FontWeight.SemiBold, Theme.amberText))
    OutlineButton(Words.Common.tryAgain, onRetry, Modifier.fillMaxWidth())
  }
}

/** Whether Needs you's lists were read: each way the read can end has its own words, as on iPhone and iPad (`ListRead`). */
enum class ListRead { Reading, Unread, Read }

/**
 * Where this account's lists stand ([AppState.listLoaded], [AppState.listUnread]): reading until the first read ends, unread when
 * it failed with nothing kept. Only a list that was read can say "Nothing is waiting": said of a list still being read, it
 * sends away somebody whose answer is waiting. Outside KIFF the lists are the app's own, and read.
 */
internal fun needsYouRead(state: AppState): ListRead = when {
  state.mode != Mode.kiff -> ListRead.Read
  !state.listLoaded -> ListRead.Reading
  state.listUnread -> ListRead.Unread
  else -> ListRead.Read
}

/** The tag on the asks drawn above the Needs you tab ([ComputerAsks]). */
internal const val COMPUTER_ASKS = "computer-asks"

/**
 * A computer's open asks, made once for the Needs you tab whatever it shows, tafs cloud's brief or Needs you's list, and handed
 * to that screen as the first thing in its own scroll ([content]'s `first`): an ask runs out in minutes, and the person comes
 * from their computer's "approve it on your phone" to this tab. Its card is drawn whole, Approve and Decline last, and scrolls
 * with the screen, so they're always in reach. Then the line that the asks couldn't be read, with Try again (never drawn as
 * nothing asked), and a yes that didn't go through for an ask gone since. With none of these, `first` is null.
 */
@Composable
fun ComputerAsks(
  state: AppState,
  /** A computer's open asks this phone answers (AppModel.asks), each drawn by [askAct]. */
  asks: List<bot.tafs.app.kiff.Ask>,
  askAct: (bot.tafs.app.kiff.Ask) -> bot.tafs.app.kiff.AskAct?,
  /** What each ask shows before it's signed (AppModel.askFrames); none draws it with Decline only. */
  askFrame: (bot.tafs.app.kiff.Ask) -> bot.tafs.app.kiff.AskFrame?,
  /** Whether an ask's digest couldn't be worked out here over planque's own words (AppModel.askUnchecked): its card says so. */
  askUnchecked: (bot.tafs.app.kiff.Ask) -> Boolean = { false },
  /** Why a computer's ask for the yes over a landed account has no frame (AppModel.askWhy), in the shared words, or null. */
  askWhy: (bot.tafs.app.kiff.Ask) -> String? = { null },
  /** Why the last answer to an ask didn't go through, or null. */
  askError: String? = null,
  /** What "This wasn't me" did (AppModel.askOutcome), in a line of its own: never drawn as a failure. */
  askOutcome: bot.tafs.app.app.AskOutcome? = null,
  /** Approve (true) or Decline (false), with the fingerprint's words. Null in the sample: nothing is drawn. */
  onAsk: ((bot.tafs.app.kiff.Ask, Boolean, String) -> Unit)?,
  /** "This wasn't me" on a computer's ask that no phone paired: declines it and signs that computer out. */
  onNotMe: ((bot.tafs.app.kiff.Ask) -> Unit)? = null,
  /** The last read of the asks failed (AppModel.asksUnread). */
  asksUnread: Boolean = false,
  /** Reads the asks again, from the failed read's Try again. */
  onRetryAsks: (() -> Unit)? = null,
  content: @Composable (first: (@Composable () -> Unit)?) -> Unit,
) {
  val asked = if (onAsk == null) emptyList() else asks
  val unread = asksUnread && onAsk != null
  val gone = askError != null && asked.isEmpty() && onAsk != null
  val outcome = askOutcome.takeIf { onAsk != null }
  if (asked.isEmpty() && !unread && !gone && outcome == null) return content(null)
  content {
    Column(Modifier.testTag(COMPUTER_ASKS).fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
      // Declined, and the computer signed out, said in the soft colour; still signed in, in amber, as it still needs its person
      // in Devices. Neither is a failure: the decline went through.
      outcome?.let { o ->
        Text(o.words, style = scaled(13, color = if (o.stillIn) Theme.amberText else Theme.soft), modifier = Modifier.testTag(ASK_OUTCOME))
      }
      if (askError != null && asked.isNotEmpty()) Text(askError, style = scaled(13, color = Theme.no), modifier = Modifier.testTag("ask-error"))
      asked.forEach { ask ->
        androidx.compose.runtime.key("ask-" + ask.id) {
          val act = askAct(ask)
          val frame = askFrame(ask)
          // A held call's Approve once: the held call as this phone reads it from KIFF, titled by its own summary.
          val held = (frame as? bot.tafs.app.kiff.AskFrame.Held)?.let { f -> state.heldAskable(f.exception, java.time.Instant.now()) }
          val title = if (frame == null) null
            else if (act is bot.tafs.app.kiff.AskAct.ApproveOnce) held?.proposed?.summary?.takeIf { it.isNotBlank() }
            // A draft that connects an app KIFF's lines don't name is never approved here, whatever else it is: Decline alone,
            // nothing drawn.
            else if ((frame as? bot.tafs.app.kiff.AskFrame.Draft)?.draft?.connectsUnworded == true ||
              (frame as? bot.tafs.app.kiff.AskFrame.NoApp)?.draft?.connectsUnworded == true) null
            // What the taf is for is signed with its draft: one that can't be shown here is never approved here, a taf with
            // no app's included.
            else if (askFrameDraft(frame)?.jobUnshown == true) null
            // A version is signed with its Card: one whose Card isn't here, can't be drawn whole, or takes away what KIFF's lines
            // don't say is never approved here, whatever its note says. Decline alone.
            else if (frame is bot.tafs.app.kiff.AskFrame.Version && !versionAskDrawable(frame)) null
            // A taf with no app's confirm isn't a new Card: titled as what it sets up.
            else if (frame is bot.tafs.app.kiff.AskFrame.NoApp) Words.Approval.NoApp.title
            // A draft is headed by KIFF's own title for it, which names its taf, known to this phone or not.
            else if (frame is bot.tafs.app.kiff.AskFrame.Draft) draftAskTitle(frame.draft)
            else act?.let { a -> askTitle(a) { cloudId -> state.tafs.firstOrNull { it.cloudId == cloudId }?.name } }
          AskPanel(ask, title, if (title == null) null else frame, askError, held = held, state = state, unchecked = askUnchecked(ask), why = askWhy(ask),
            refused = (frame as? bot.tafs.app.kiff.AskFrame.Version)?.refused, notMe = onNotMe?.let { f -> { f(ask) } }) { approve, reason -> onAsk?.invoke(ask, approve, reason) }
        }
      }
      // A computer's ask this phone couldn't read is said, with the way to read again: never drawn as nothing asked.
      if (unread) Column(Modifier.testTag(ASKS_UNREAD), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(Words.NeedsYou.asksUnread, style = scaled(14, color = Theme.amberText))
        onRetryAsks?.let { OutlineButton(Words.Common.tryAgain, it, Modifier.fillMaxWidth()) }
      }
      // A yes that didn't go through, for an ask that has left since (it ran out while the fingerprint was asked): said here,
      // above the rest, so the person reads why, never a tab that moved on as if it went through.
      if (gone) Text(askError!!, style = scaled(13, color = Theme.no), modifier = Modifier.testTag(ASK_ERROR_GONE))
    }
  }
}

/** The tag on the line for asks this phone couldn't read. */
internal const val ASKS_UNREAD = "needs-you-asks-unread"

/** Where a held call is answered in KIFF today, for a call KIFF holds; null for the sample's, which this phone answers. */
val LocalAnswerPage = staticCompositionLocalOf<(HeldCall) -> String?> { { null } }

/** Opens Coach on a new conversation about a taf, by its id: for a hold over a total, to change the limit. Null where Coach isn't there. */
val LocalImproveInCoach = staticCompositionLocalOf<((String) -> Unit)?> { null }

/** Signs in again with KIFF, which registers a new approval key: where the phone can't approve, it's offered in place of a button that would fail. */
val LocalSignInAgain = staticCompositionLocalOf<(() -> Unit)?> { null }

/** KIFF keeps this session view-only: the key line says to sign in again on this phone, or approve from the other one. */
val LocalViewOnly = compositionLocalOf { false }

/** This phone holds no approval key (`AppState.noApprovalKeyHere`): its view-only line asks for a fingerprint, not a new sign-in. */
val LocalNoApprovalKeyHere = compositionLocalOf { false }

/**
 * Approve again in your browser, where KIFF can re-link this phone: what it's waiting for, and its actions. Null where it isn't
 * offered (the sample, previews, a KIFF without it), which leaves Sign in again.
 */
class ApproveAgain(
  val relink: Relink?,
  val problem: String?,
  val start: () -> Unit,
  val cancel: () -> Unit,
  /** The app came back from the browser: KIFF is asked again at once. */
  val nudge: () -> Unit,
)

val LocalApproveAgain = compositionLocalOf<ApproveAgain?> { null }

/**
 * The phone can't approve (its approval key is gone, or KIFF holds another): said where the owner would approve, before any
 * tap, with Approve again in your browser where KIFF can re-link it, else Sign in again. Refusing still works.
 */
@Composable
fun ApprovalKeyLine(modifier: Modifier = Modifier) {
  val signInAgain = LocalSignInAgain.current
  val again = LocalApproveAgain.current
  Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
    if (again == null) {
      val noKey = LocalNoApprovalKeyHere.current
      Text(viewOnlyLine(LocalViewOnly.current, noKey), style = scaled(14, color = Theme.amberText))
      // With no fingerprint, the way to add one, and Check again registers the key it gives: a new sign-in would make none.
      if (noKey) AddFingerprintActions()
      else signInAgain?.let { OutlineButton(Words.Connect.signInAgain, it, Modifier.fillMaxWidth(), color = Theme.amberText) }
      return@Column
    }
    Text(bot.tafs.app.signing.ApprovalKeyRenewed.APPROVE_AGAIN_WORDS, style = scaled(14, color = Theme.amberText))
    val relink = again.relink
    if (relink == null) {
      OutlineButton(APPROVE_AGAIN, again.start, Modifier.fillMaxWidth(), color = Theme.amberText)
      // The way that always works: a new sign-in, which ends this session first.
      signInAgain?.let {
        Text(
          Words.NeedsYou.signInAgainInstead,
          style = scaled(13, FontWeight.SemiBold, Theme.dim),
          modifier = Modifier.heightIn(min = 44.dp).tapping(onClick = it).padding(vertical = 12.dp),
        )
      }
    } else {
      val uri = LocalUriHandler.current
      // Back from approving in the browser: ask KIFF at once.
      LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { again.nudge() }
      Panel(stroke = Theme.amber.copy(alpha = 0.4f)) {
        Eyebrow(Words.SignIn.yourCode)
        SelectionContainer { Text(relink.userCode, style = scaled(28, FontWeight.SemiBold, Theme.ink, mono = true)) }
        Text(Words.NeedsYou.checkCode, style = scaled(13, color = Theme.dim))
      }
      PrimaryButton(Words.SignIn.openKiff, { uri.openUri(relink.link) })
      Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        CircularProgressIndicator(Modifier.size(18.dp), color = Theme.amber, strokeWidth = 2.dp)
        Text(WAITING_FOR_BROWSER, style = scaled(14, color = Theme.soft), modifier = Modifier.weight(1f))
        // A 44 dp target, its word level with the line beside it.
        Text(Words.Common.cancel, style = scaled(14, FontWeight.SemiBold, Theme.amber), modifier = Modifier.tapping(onClick = again.cancel).padding(horizontal = 4.dp, vertical = 12.dp))
      }
    }
    again.problem?.let { Text(it, style = scaled(13, color = Theme.no)) }
  }
}

val APPROVE_AGAIN get() = Words.NeedsYou.approveAgain
val WAITING_FOR_BROWSER get() = Words.NeedsYou.waitingForBrowser

/**
 * Coach's held installs (kiff/tafs#206): approving one is installing its version. The switch begins, what's in the way stopped;
 * a Card to change is read first; then one confirmation confirms it, makes the version live, and approves the held call.
 */
class CoachInstalls(
  val begin: suspend (HeldCall) -> AppModel.CoachInstall?,
  /** Installs it, with the Card draft's version as the owner read it (null when it brings none). */
  val use: suspend (AppModel.CoachInstall, String?) -> Boolean,
  val card: suspend (Version, String) -> AgentDraft?,
  /** Drops the switch begun, so the taf runs as it was. */
  val cancel: suspend (String) -> Unit,
)

/** Null where installing isn't offered: the sample, and previews. */
val LocalCoachInstalls = staticCompositionLocalOf<CoachInstalls?> { null }

/** "Allow this from now on" on a held call (docs/allow-from-now-on.md): opens its sheet; null where it isn't offered. */
val LocalAllowHold = staticCompositionLocalOf<((HeldCall) -> Unit)?> { null }


/**
 * Approve once on a held purchase (docs/purchases.md), with the case its card drew: the model approves only when that's the case
 * held. Null where it isn't offered (the sample, previews): the card then offers Refuse only.
 */
val LocalApprovePurchase = staticCompositionLocalOf<(suspend (HeldCall, bot.tafs.app.model.PurchaseApproval) -> Boolean)?> { null }

@OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)
@Composable
fun NeedsYouView(
  state: AppState,
  onAnswer: suspend (HeldCall, Answer) -> Unit,
  onRefresh: suspend () -> Unit = {},
  modifier: Modifier = Modifier,
  /** Held calls KIFF listed that this build couldn't read: they still wait, so Needs you says how many, never that nothing does. */
  heldUnread: Int = 0,
  onAnswerUnsure: (suspend (bot.tafs.app.kiff.UnsureCall, Boolean) -> Unit)? = null,
  onCheckUnsure: (suspend (bot.tafs.app.kiff.UnsureCall) -> Unit)? = null,
  onOpenCoach: ((bot.tafs.app.kiff.CoachWaiting) -> Unit)? = null,
  /** Sets a Coach chat aside, or all with null: tafs cloud's "not now". Null where it can't be done (sample mode). */
  onSetAside: ((String?) -> Unit)? = null,
  /** Opens a taf at its doors (Setup), where its knocks are answered. Null where there are no doors (sample mode): no knock rows. */
  onOpenKnocks: ((String) -> Unit)? = null,
  /** Sets a taf's newest held reply aside (tafs cloud's Set aside, nothing sent). Null where it can't be done: no Set aside. */
  onSetAsideReply: ((String) -> Unit)? = null,
  /** A Set aside that didn't go, by taf: why, in the person's words. */
  setAsideErrors: Map<String, String> = emptyMap(),
  /** A step handed over in the hosted browser: Open (true) or Not now (false). Null in the sample: no such rows. */
  onYourTurn: ((bot.tafs.app.kiff.YourTurn, Boolean) -> Unit)? = null,
  /** A cloud browser sign-in that needs the owner: Sign in again, Later or Skip this run. Null in the sample: no such rows. */
  onSignIn: ((bot.tafs.app.kiff.SignInItem, SignInAnswer) -> Unit)? = null,
  /** Proposed phone lines that wait (AppModel.phoneLines): each opens the taf's doors step by tafs cloud's route. */
  phoneLines: List<bot.tafs.app.kiff.HomePhoneLine> = emptyList(),
  onOpenRoute: (String) -> Unit = {},
  /** Connections to sign in again (AppModel.reconnects): each one's Sign in again. Null in the sample: no such rows. */
  reconnects: List<bot.tafs.app.kiff.HomeReconnect> = emptyList(),
  onSignInAgain: ((bot.tafs.app.kiff.HomeReconnect) -> Unit)? = null,
  /** A taf's fill and click refused because it's closed on its Card, as tafs cloud lists them (AppModel.refusals). */
  refusals: List<bot.tafs.app.kiff.RefusalItem> = emptyList(),
  /** Its one action: Coach, with tafs cloud's message written in for the owner to send. Null in the sample: no such rows. */
  onRefusal: ((bot.tafs.app.kiff.RefusalItem) -> Unit)? = null,
  /** A taf's question its run waits on this person with, as tafs cloud lists them (AppModel.repliesWaiting). */
  repliesWaiting: List<bot.tafs.app.kiff.ReplyWaiting> = emptyList(),
  /** Opens the taf whose chat the question waits in, where a reply answers it. Null in the sample: no such rows. */
  onReplyWaiting: ((bot.tafs.app.kiff.ReplyWaiting) -> Unit)? = null,
  /**
   * A computer's open asks ([ComputerAsks]), the first thing in this list's own scroll; while they stand, the list never says
   * nothing waits.
   */
  first: (@Composable () -> Unit)? = null,
  /** tafs cloud's one order for what waits (`needs_you_order`, [AppModel.needsYouOrder]); none, and the rows draw as the app lists them. */
  order: List<NeedsYouRef> = emptyList(),
) {
  val turns = if (onYourTurn == null) emptyList() else state.yourTurns
  val refused = if (onRefusal == null) emptyList() else refusals
  val questions = if (onReplyWaiting == null) emptyList() else repliesWaiting
  val signIns = if (onSignIn == null) emptyList() else state.signIns
  // A knock at a taf's door waits for the owner too, as tafs cloud counts it in Needs you (as iOS lists it).
  val knocked = if (onOpenKnocks == null) emptyList() else state.tafs.filter { it.knocks > 0 }
  // A reply a taf wrote to someone outside, held for the owner to send: tafs cloud counts it, so it's listed, in its own line.
  val replying = if (onOpenKnocks == null) emptyList() else state.tafs.filter { it.heldReplies > 0 && it.heldReplyLine != null }
  // Each row that waits, by the parts of tafs cloud's one order that name it ([NeedsYouRef]): steps, phone lines, sign-ins to
  // renew, Coach's chats, currency requests, then held calls, a step in the hosted browser, a saved sign-in, a refusal, a taf's
  // question, its knocks and its held replies. Without an order, drawn in that order, as before.
  fun ref(list: String, id: String?) = id?.takeIf { it.isNotBlank() }?.let { NeedsYouRef(list, it) }
  val rows = buildList {
    // Steps a taf handed its owner, oldest first, as tafs cloud lists them: before the held calls, as each is the owner's to do.
    state.yourSteps.forEach { step -> add(NeedsYouRow("ys|" + step.handoff, listOfNotNull(ref("your_steps", step.handoff))) { YourStepPanel(step, state) }) }
    // A row being set aside goes at once, so one full swipe takes on the first try (the owner's sprang back and looked
    // untouched until tafs cloud answered); a refusal brings it back, with why.
    phoneLines.forEach { line -> add(NeedsYouRow(line.key, listOfNotNull(ref("phone_lines", line.taf?.id))) { PhoneLinePanel(line, onOpenRoute) }) }
    if (onSignInAgain != null) reconnects.forEach { item -> add(NeedsYouRow("rc|" + item.id, listOfNotNull(ref("reconnects", item.id))) { ReconnectPanel(item, onSignInAgain) }) }
    state.coachWaitingShown.forEach { waiting ->
      add(NeedsYouRow("cw|" + waiting.session, listOfNotNull(ref("coach_waiting", waiting.session))) {
        CoachWaitingPanel(waiting, onOpenCoach, onSetAside?.takeIf { waiting.words.setAside.isNotBlank() })
      })
    }
    // Cards asked to take another currency: tafs cloud's rows, apart from the held calls, with no Approve once.
    state.cardUnitExceptions.forEach { ask -> add(NeedsYouRow("cu|" + ask.id, listOfNotNull(ref("card_unit_exceptions", ask.id))) { CardUnitExceptionPanel(ask, state) }) }
    state.held.forEach { call -> add(NeedsYouRow(call.id, listOfNotNull(ref("kiff_held", call.kiffId ?: call.id))) { HeldCallCard(call, state, onAnswer) }) }
    // A step a taf handed its owner in the hosted browser, in tafs cloud's words: Open asks planque for its live view. A held send
    // is drawn as one too, so it's named in either list.
    if (onYourTurn != null) turns.forEach { turn ->
      add(NeedsYouRow("yt|" + turn.hand, listOfNotNull(ref("your_turns", turn.hand), ref("held_sends", turn.hand))) {
        YourTurnPanel(turn, busy = state.answeringTurn != null, answer = onYourTurn)
      })
    }
    if (onSignIn != null) signIns.forEach { item ->
      add(NeedsYouRow("si|" + item.key, listOfNotNull(ref("sign_ins", item.id))) { SignInPanel(item, busy = state.answeringSignIn != null, answer = onSignIn) })
    }
    // Closed on its Card: one tap writes the ask in Coach, which drafts the Card's change for the owner to sign.
    if (onRefusal != null) refused.forEach { item -> add(NeedsYouRow("rf|" + item.id, listOfNotNull(ref("refusals", item.id))) { RefusalPanel(item) { onRefusal(item) } }) }
    // A taf's question waits on this person: the row opens the taf, whose chat shows it, and a reply typed there answers it.
    if (onReplyWaiting != null) questions.forEach { item -> add(NeedsYouRow("rw|" + item.run, listOfNotNull(ref("replies_waiting", item.run))) { ReplyWaitingPanel(item) { onReplyWaiting(item) } }) }
    // Its knocks are answered on Activity (Do it, Pair them, Ignore), so the row opens the taf there, not on Chat. Not in the
    // order: a knock waits on nothing of the owner's.
    if (onOpenKnocks != null) knocked.forEach { taf -> add(NeedsYouRow("kn|" + taf.id, emptyList()) { KnockedRow(taf) { onOpenKnocks(taf.id) } }) }
    // Its held replies are sent or not on Activity, where the exact text shows: the row opens the taf there.
    if (onOpenKnocks != null) replying.forEach { taf ->
      add(NeedsYouRow("hr|" + taf.id, listOfNotNull(ref("doors", taf.heldReplyRun))) {
        // With tafs cloud's words for it, Set aside under the line: nothing is sent and the reply is kept in the doors list.
        val setAside = taf.heldReplySetAside?.takeIf { onSetAsideReply != null && taf.heldReplyRun != null }
        KnockedRow(taf, taf.heldReplyLine!!, "replying-", setAside = setAside?.let { w -> w to { onSetAsideReply!!(taf.id) } }, setAsideError = setAsideErrors[taf.id]) { onOpenKnocks(taf.id) }
      })
    }
  }
  var confirmingClear by remember { mutableStateOf(false) }
  val clearAsk = state.coachWaitingClear?.takeIf { confirmingClear }
  if (clearAsk != null) {
    val clear = clearAsk
    DriveAlert(
      onDismissRequest = { confirmingClear = false },
      containerColor = Theme.panel,
      title = { Text(clear.words.title) },
      text = { if (clear.words.text.isNotBlank()) Text(clear.words.text) },
      confirmButton = { androidx.compose.material3.TextButton({ confirmingClear = false; onSetAside?.invoke(null) }, modifier = Modifier.confirms()) { Text(clear.words.yes, color = Theme.no) } },
      dismissButton = { androidx.compose.material3.TextButton({ confirmingClear = false }) { Text(clear.words.no, color = Theme.soft) } },
    )
  }
  val unsureScope = rememberCoroutineScope()
  // Pulling reads KIFF again, as on iOS: a hold made while this screen was open shows without leaving it.
  var refreshing by remember { mutableStateOf(false) }
  val pullScope = rememberCoroutineScope()
  androidx.compose.material3.pulltorefresh.PullToRefreshBox(
    isRefreshing = refreshing,
    onRefresh = {
      pullScope.launch {
        refreshing = true
        try { onRefresh() } finally { refreshing = false }
      }
    },
    modifier = modifier.fillMaxSize(),
  ) {
  LazyColumn(
    Modifier.pageColumn(PageWidth.Reading).fillMaxSize().statusBarsPadding(),
    contentPadding = PaddingValues(horizontal = 16.dp, vertical = 12.dp),
    verticalArrangement = Arrangement.spacedBy(10.dp),
  ) {
    // A computer's ask, which runs out in minutes, stands first, above everything, so it's seen while it can still be answered.
    first?.let { asks -> item(key = "computer-asks") { asks() } }
    item { ScreenTitle(Words.NeedsYou.title) }
    // The last read failed, and what's below is the one before: said here, where it's drawn, with Try again, never as if now.
    // The empty page says it its own way (ListNotRead).
    state.unreachable?.takeIf { state.mode == Mode.kiff && needsYouRead(state) == ListRead.Read }?.let { words ->
      item(key = "read-failed") { ReadFailedLine(words) { pullScope.launch { refreshing = true; try { onRefresh() } finally { refreshing = false } } } }
    }
    // After a set-aside, where the chat went, in tafs cloud's words: the owner went looking for it in Coach.
    state.setAsideNote?.let { note -> item(key = "cw|done") { Text(note, style = scaled(14, color = Theme.soft)) } }
    // Coach's chats waiting on this person, in tafs cloud's words: the button opens that chat, where the card is answered.
    // "Set all aside", tafs cloud's, above them: one ask, naming the count.
    state.coachWaitingClear?.takeIf { onSetAside != null && state.coachWaiting.size > 1 }?.let { clear ->
      item(key = "cw|clear") {
        Text(clear.words.button, style = scaled(14, FontWeight.SemiBold, Theme.amberText),
          modifier = Modifier.heightIn(min = 44.dp).confirms().tapping(enabled = state.settingAside.isEmpty()) { confirmingClear = true }.padding(vertical = 10.dp))
      }
    }
    // KIFF holds calls this build couldn't read: said in one line, above the rest, in the shared words (needs_you.held_unread).
    if (heldUnread > 0) item(key = "held-unread") {
      Text(Words.NeedsYou.heldUnread(heldUnread), style = scaled(14, color = Theme.amberText), modifier = Modifier.testTag(HELD_UNREAD).padding(bottom = 8.dp))
    }
    // A refusal or a sign-in alone still waits on the owner: tafs cloud counts both, so the screen never says nothing does.
    if (heldUnread == 0 && state.held.isEmpty() && knocked.isEmpty() && turns.isEmpty() && replying.isEmpty() && state.unsure.isEmpty() && state.cardUnitExceptions.isEmpty() && state.yourSteps.isEmpty() && state.coachWaiting.isEmpty() && phoneLines.isEmpty() && (onSignInAgain == null || reconnects.isEmpty()) && signIns.isEmpty() && refused.isEmpty() && questions.isEmpty() && first == null) {
      // Before the lists are read, or when they couldn't be, that's what it says: never "Nothing is waiting" of a list not read.
      val listRead = needsYouRead(state)
      if (listRead != ListRead.Read) item(key = "list-not-read") {
        ListNotRead(listRead) { pullScope.launch { refreshing = true; try { onRefresh() } finally { refreshing = false } } }
      }
      // Nothing waiting: the owner's board 6, above the screen's own line.
      if (listRead == ListRead.Read) item { bot.tafs.app.design.Illustrated(Modifier.padding(bottom = 12.dp)) { bot.tafs.app.design.NeedsYouClearArt(it) } }
      if (listRead == ListRead.Read) item {
        Panel {
          Text(Words.NeedsYou.nothingWaiting, style = scaled(15, FontWeight.SemiBold, Theme.ink))
          Text(
            Words.NeedsYou.emptyHint,
            style = scaled(14, color = Theme.soft),
          )
        }
      }
    } else {
      // Every row that waits, in tafs cloud's one order (needs_you_order), each once; with none sent, as the app lists them.
      items(inNeedsYouOrder(rows, order) { it.refs }, key = { it.key }) { row -> row.draw() }
    }
    // Money calls KIFF can't prove: Did this happen?, answered by someone who answers held calls.
    items(state.unsure, key = { "u|" + it.proposal }) { call ->
      UnsureCallCard(
        call,
        answering = state.answeringUnsure == call.proposal,
        error = state.unsureErrors[call.proposal],
        onAnswer = onAnswerUnsure?.takeIf { state.mayAnswerHolds }?.let { answer -> { c, happened -> unsureScope.launch { answer(c, happened) } } },
        onCheck = onCheckUnsure?.takeIf { state.mayAnswerHolds }?.let { check -> { c -> unsureScope.launch { check(c) } } },
      )
    }
  }
  }
}

/** The held card's ask band (the design book's page 3). */
internal const val HELD_ASK = "held-ask"

/** The held card's primary answer: Approve once. */
internal const val HELD_APPROVE = "held-approve"

/** The held card's other choices: next steps, Change, Refuse. */
internal const val HELD_CHOICES = "held-choices"

/** In "Nothing is waiting"'s place: that the lists are being read, or that they couldn't be, with Try again (as iPhone's `NotRead`). */
@Composable
private fun ListNotRead(read: ListRead, onRetry: () -> Unit) {
  Panel {
    if (read == ListRead.Reading) {
      Text(Words.Common.loading, style = scaled(15, FontWeight.SemiBold, Theme.dim), modifier = Modifier.testTag(NEEDS_YOU_READING))
    } else {
      Text(Words.Home.couldntLoadFromKiff, style = scaled(15, FontWeight.SemiBold, Theme.ink), modifier = Modifier.testTag(NEEDS_YOU_UNREAD))
      OutlineButton(Words.Common.tryAgain, onRetry, Modifier.fillMaxWidth())
    }
  }
}

/**
 * Approve once's words: with the strong biometric this phone will ask for, or plain "Approve once" when it would be the screen
 * lock, which never approves (book page 4: name the actual method, never an assumed fingerprint).
 */
internal fun approveOnceWords(biometry: String): String =
  Biometry.approvingMethod(biometry)?.let(Words.NeedsYou::approveOnceWith) ?: Words.NeedsYou.approveOnce

/** Install's words, as [approveOnceWords]: the method only when it's the one this phone will ask. */
internal fun installWords(biometry: String): String =
  Biometry.approvingMethod(biometry)?.let(Words.Version::installWith) ?: Words.Version.install

/** Extra room's words, as [approveOnceWords]. */
internal fun extraRoomWords(biometry: String): String =
  Biometry.approvingMethod(biometry)?.let(Words.NeedsYou::extraRoomWith) ?: Words.NeedsYou.extraRoom

/** Whether the held card's other choices stack, one per line: at the large text sizes, 1.3× and up. */
internal fun choicesStack(fontScale: Float): Boolean = fontScale >= 1.3f

/** The held card's summary: what the call does. */
internal const val HELD_SUMMARY = "held-summary"

/**
 * Whether a held call's card leads with money: KIFF's amount, its line that it couldn't read one, or the proposed amount, the
 * same branches as the amount drawn above the summary. Without one the summary leads, at an action's size (the design book's
 * page 3, as the iPhone's `leadsWithMoney`).
 */
internal fun leadsWithMoney(call: HeldCall): Boolean {
  val moves = call.moves
  return (moves?.read == true && moves.text != null) || moves?.read == false || call.proposed.amount != null
}

/**
 * KIFF's ask as the card's band draws it: a purchase's in its own words; a mail's on one line (the mail itself is drawn whole);
 * otherwise every line KIFF wrote, else its one line. Null when there's none to say.
 */
internal fun heldAsk(call: HeldCall): String? {
  val ask = when {
    call.isPurchase -> call.purchase?.words?.reason.orEmpty()
    call.mail != null -> call.reason
    else -> call.reasonLines?.takeIf { it.isNotBlank() } ?: call.reason
  }
  return ask.takeIf { it.isNotBlank() }
}

@Composable
fun HeldCallCard(call: HeldCall, state: AppState, onAnswer: suspend (HeldCall, Answer) -> Unit) {
  val taf = state.holder(call.tafId)
  // Set on the tap itself, until the owner has confirmed or declined: a second tap sends nothing.
  val scope = rememberCoroutineScope()
  var sending by remember { mutableStateOf(false) }
  fun send(answer: Answer) {
    if (sending) return
    sending = true
    scope.launch {
      try {
        onAnswer(call, answer)
      } finally {
        sending = false
      }
    }
  }
  val installs = LocalCoachInstalls.current
  // Coach's install, its switch begun, while its Card is read.
  var installing by remember { mutableStateOf<AppModel.CoachInstall?>(null) }
  fun install() {
    val i = installs ?: return
    if (sending) return
    sending = true
    scope.launch {
      try {
        val ready = i.begin(call) ?: return@launch
        if (ready.hasCard) installing = ready else i.use(ready, null)
      } finally {
        sending = false
      }
    }
  }
  // Counted down every second wherever the card is; it turns to "expired" at the end. Only the countdown's own text reads the
  // second ([Countdown]): the rest of the card is drawn again when it turns to expired, not every second.
  val now = produceState(Instant.now(), call.id) {
    while (true) {
      value = Instant.now()
      delay(1000)
    }
  }
  val expired by remember(call.expiresAt) { derivedStateOf { now.value >= call.expiresAt } }
  androidx.compose.runtime.SideEffect { HeldCardDraws.onDraw?.invoke(call.id) }
  // A held purchase: KIFF's words for its case, every line as it came (docs/purchases.md). Approve once sends the case drawn.
  val purchase = call.purchase
  val approvePurchase = LocalApprovePurchase.current
  fun approve(shown: bot.tafs.app.model.PurchaseApproval) {
    val go = approvePurchase ?: return
    if (sending) return
    sending = true
    scope.launch {
      try {
        go(call, shown)
      } finally {
        sending = false
      }
    }
  }
  Panel(stroke = Theme.amber.copy(alpha = 0.4f)) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
      Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        if (taf != null) TafAvatar(taf, 32.dp)
        Text(taf?.name ?: Words.NeedsYou.aTaf, style = scaled(14, FontWeight.SemiBold, Theme.ink), modifier = Modifier.weight(1f))
        Countdown(call, now)
      }
      if (purchase != null) {
        PurchaseFace(purchase)
      } else if (call.isPurchase) {
        // A purchase whose words can't be read: said so, never drawn as an ordinary call, never approved.
        Text(Words.Purchase.unreadable, style = scaled(14, color = Theme.soft))
      } else {
        // A money call's amount is KIFF's own (`moves`): its words when KIFF read it in a currency, said as "Amount: …"; when KIFF
        // couldn't, that's said in its place, never a figure worked out here. With no `moves`, as before.
        val moves = call.moves
        val amountStyle = scaled(44, FontWeight.Bold, Theme.ink, display = true)
        when {
          moves?.read == true && moves.text != null -> Text(
            moves.text,
            style = amountStyle,
            modifier = Modifier.testTag("held-amount").semantics { contentDescription = Words.NeedsYou.moves(moves.text) },
          )
          moves?.read == false -> Text(Words.NeedsYou.movesUnread, style = scaled(16, FontWeight.SemiBold, Theme.amberText), modifier = Modifier.testTag("held-amount-unread"))
          else -> call.proposed.amount?.let { Text(it.formatted, style = amountStyle, modifier = Modifier.testTag("held-amount")) }
        }
        // The whole summary, wrapped as long as it is. With no money it leads, at an action's size, so an identifier never reads
        // as supporting text (the design book's page 3, as the iPhone's and the computers' cards).
        Text(
          call.proposed.summary,
          style = if (leadsWithMoney(call)) scaled(16, FontWeight.SemiBold, Theme.ink) else scaled(22, FontWeight.Bold, Theme.ink),
          modifier = Modifier.testTag(HELD_SUMMARY),
        )
        if (call.proposed.context.isNotEmpty()) Text(call.proposed.context, style = scaled(14, color = Theme.soft))
      }
      // A held mail send as it will leave (KIFF's `mail`): To, Subject and the body, under the face.
      call.mail?.let { HeldMailView(it) }
    }
    // A step in the owner's Chrome: the site large, the origin small, planque's action words, what the page showed, a checkout's
    // lines, and which Chrome. Under KIFF's amount and reason, never in their place (docs/chrome.md, "The phone approval card").
    // A step that fills a sign-in value in the person's Chrome: drawn as any step, with only Refuse, since the phone never allows one.
    if (!call.isPurchase) call.browser?.let { BrowserStepBlock(it) }
    if (call.needsRelease) Text(Words.Chrome.releaseUnreadable, style = scaled(13, color = Theme.soft))
    // The taf's line on why, under its own heading: the taf's words, from text a customer wrote, drawn as plain text and never in
    // place of KIFF's amount, rule or action above.
    if (!call.isPurchase && (call.tafAbout != null || call.tafSays != null)) {
      Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Eyebrow(Words.NeedsYou.tafSays)
        call.tafAbout?.let { Text(it, style = scaled(14, FontWeight.SemiBold, Theme.ink)) }
        call.tafSays?.let { Text(it, style = scaled(14, color = Theme.ink)) }
      }
    }
    // What it's on, as KIFF keeps the call (kiff/tafs#102), under Details: ids and a vendor's own values aren't
    // words for the card's face (kiff/tafs#236, item 7).
    if (!call.isPurchase) call.details?.takeIf { it.isNotEmpty() }?.let { details -> Details(details) }
    // Part of what KIFF sent for this call didn't read: listed, said so, and only Refuse is offered.
    if (call.unreadable && !call.isPurchase) {
      Text(Words.NeedsYou.heldUnreadable, style = scaled(14, color = Theme.soft), modifier = Modifier.testTag(HELD_UNREADABLE))
    }
    // KIFF's ask, every line of it, in its own amber band right above the answers (the design book's page 3), not up with the
    // amount; none where there's none to say (Coach's install). A purchase keeps its ask here too, in its own words: its face
    // doesn't draw it. A mail KIFF named whole is drawn above as it leaves, so its ask stays one line here. Read in the card's
    // order, as every other line: this card has no one sentence that says it already.
    heldAsk(call)?.let { ask ->
      Text(
        ask,
        style = scaled(14, FontWeight.Medium, Theme.amberText),
        modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Theme.amber.copy(alpha = 0.14f))
          .padding(horizontal = 12.dp, vertical = 10.dp).testTag(HELD_ASK),
      )
    }

    val lasting = state.unanswerable[call.id]
    if (expired) {
      Text(Words.NeedsYou.expiredLine, style = scaled(14, color = Theme.soft))
    } else if (call.isPurchase && call.purchaseLine == null) {
      // Its case can't be read, so no answer can be signed for it: the line above says so, and nothing is offered.
    } else if (lasting != null && !AnswerRefusals.refusesOnly(lasting)) {
      // KIFF says this person may never answer it: words, not buttons that can't work.
      Text(AnswerRefusals.refusalWords(lasting) ?: Words.NeedsYou.answerNotTaken, style = scaled(14, color = Theme.soft))
    } else {
      Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        // Said here, where the owner answers, so the taf's words needn't say it.
        Text(purchase?.words?.nothingUntil ?: NOTHING_SENT, style = scaled(14, color = Theme.soft))
        // They asked for it: someone else approves, and they can still refuse it.
        lasting?.let { code -> AnswerRefusals.refusalWords(code)?.let { Text(it, style = scaled(14, color = Theme.soft)) } }
        // No approval key KIFF holds: it says so before a tap, and only Refuse is offered.
        val keyLost = state.mode == Mode.kiff && state.approvalKeyLost
        if (keyLost) ApprovalKeyLine()
        // A purchase is approved once from this card, with the case it drew, or refused: nothing else (docs/purchases.md).
        val purchaseRefuseOnly = call.isPurchase && (purchase == null || approvePurchase == null || !call.approvableOnce)
        // A call whose taf this phone can't name (no taf of its list, nor Coach) is refused, nothing else: whose it is can't be
        // told, so nothing is approved for it (AppModel.answer sends no other answer), as every app does.
        val unnamed = state.mode == Mode.kiff && taf == null
        Answers(
          call, state, refuseOnly = lasting != null || keyLost || call.needsRelease || purchaseRefuseOnly || call.unreadable || unnamed, sending = sending, send = ::send,
          install = if (installs != null && !unnamed) ::install else null,
          approvePurchase = purchase?.let { shown -> { approve(shown) } },
        )
        // A third answer: change the Card so calls like this go on their own. Shown by the app's own rule, from the call as KIFF
        // sent it; the offer is made on the tap, never to draw the button.
        LocalAllowHold.current?.takeIf { lasting == null && !keyLost && !unnamed && state.offersAllow(call) }?.let { allow ->
          OutlineButton(Words.NeedsYou.allowFromNowOn, { allow(call) }, Modifier.fillMaxWidth(), enabled = !sending)
        }
        // Why the install didn't go on: a run in the way, a Card that changed, a switch that didn't finish.
        if (call.install != null) installTaf(call, state)?.let { tafId -> state.versionErrors[tafId]?.let { Text(it, style = scaled(13, color = Theme.no)) } }
      }
    }
  }
  val ready = installing
  if (ready != null && installs != null) {
    VersionCardSheet(
      ready.version, ready.tafId, state, installs.card,
      onCancel = { installing = null; scope.launch { installs.cancel(ready.tafId) } },
      onInstall = { shown ->
        installing = null
        sending = true
        scope.launch {
          try {
            installs.use(ready, shown)
          } finally {
            sending = false
          }
        }
      },
    )
  }
}

/** The taf a held install of Coach's names, as this phone lists it: by its tafs id, else by its name. */
private fun installTaf(call: HeldCall, state: AppState): String? {
  val ask = call.install ?: return null
  return (state.tafs.firstOrNull { it.cloudId == ask.taf } ?: state.tafs.firstOrNull { it.name.equals(ask.taf, ignoreCase = true) })?.id
}

/** What the owner can answer a held call with, while it can still be answered. [install]: approving Coach's held install installs it. */
@Composable
private fun Answers(
  call: HeldCall,
  state: AppState,
  refuseOnly: Boolean,
  sending: Boolean,
  send: (Answer) -> Unit,
  install: (() -> Unit)?,
  approvePurchase: (() -> Unit)? = null,
) {
  val biometry = LocalBiometry.current
  var changing by remember(call.id) { mutableStateOf(false) }
  // Changing a limit is changing the taf's Card: offered only to whoever may use Coach and manages the taf, as on the iPad.
  val improveInCoach = LocalImproveInCoach.current?.takeIf { state.mayAskCoachAbout(call.tafId) }
  Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
    if (!state.mayAnswerHolds) {
      // A viewer uses the taf but doesn't answer for the account.
      Text(Words.NeedsYou.someoneAnswers, style = scaled(13, color = Theme.soft))
    } else if (state.canAnswer(call)) {
      if (refuseOnly) {
        // KIFF takes this person's refusal but not their approval (they asked for the call): Refuse and the next
        // steps stay, approving and extra room go. Over a total, the limit itself can still be changed with Coach.
        if (!call.approvableOnce && !call.isPurchase) improveInCoach?.let { improve ->
          OutlineButton(Words.NeedsYou.changeLimit, { improve(call.tafId) }, Modifier.fillMaxWidth(), enabled = !sending)
        }
      } else if (call.install != null) {
        // Installing is approving: the version goes live, then Coach hears. Not offered where it can't be done.
        if (install != null) ApprovalGate {
          PrimaryButton(if (sending) Words.Version.installing else installWords(biometry), install, enabled = !sending)
        }
      } else if (call.approvableOnce) {
        // Back after extra room: the first step went through, and this is the second, said plainly with KIFF's reason.
        if (call.kiffId != null && call.kiffId in state.roomGiven) {
          Text(SecondStep.words(call.reason), style = scaled(13, color = Theme.amberText))
        }
        ApprovalGate {
          // While the answer is on its way, the button says so; what came of it is tafs cloud's, never assumed here (book page 4).
          PrimaryButton(
            if (sending) Words.Common.sending else approveOnceWords(biometry),
            approvePurchase ?: { send(Answer.ApproveOnce) },
            Modifier.testTag(HELD_APPROVE),
            enabled = !sending,
          )
        }
      } else {
        // Over a total the Card keeps across calls: approving once can't pass it (kiff/tafs#138, item 49). Extra room
        // can, for this call, until that total resets (kiff/tafs#211, 6.13); a lasting change is Coach's.
        Text(
          if (state.canManageCards) {
            Words.NeedsYou.overTotalManager
          } else {
            Words.NeedsYou.overTotal
          },
          style = scaled(13, color = Theme.soft),
        )
        // How much of its totals is from calls the tool refused, in KIFF's words: they count until KIFF confirms nothing moved.
        state.taf(call.tafId)?.let(::pendingLines)?.forEach { Text(it, style = scaled(13, color = Theme.soft)) }
        if (state.canManageCards) ApprovalGate {
          PrimaryButton(
            if (sending) Words.Common.sending else extraRoomWords(biometry),
            { send(Answer.ExtraRoom) },
            enabled = !sending,
          )
        }
        // A lasting change is Coach's: a new conversation about this taf (kiff/tafs#107).
        improveInCoach?.let { improve ->
          OutlineButton(Words.NeedsYou.changeLimit, { improve(call.tafId) }, Modifier.fillMaxWidth(), enabled = !sending)
        }
      }
      // The other choices side by side; at large text they stack, each the card's width, so none is cut short and Refuse stays
      // in the card (the design book's pages 4 and 9, as the iPhone's).
      val stacked = choicesStack(androidx.compose.ui.platform.LocalDensity.current.fontScale)
      @Composable
      fun Choices(content: @Composable (Modifier) -> Unit) {
        if (stacked) {
          Column(Modifier.fillMaxWidth().testTag(HELD_CHOICES), verticalArrangement = Arrangement.spacedBy(8.dp)) { content(Modifier.fillMaxWidth()) }
        } else {
          Row(Modifier.fillMaxWidth().testTag(HELD_CHOICES), horizontalArrangement = Arrangement.spacedBy(6.dp)) { content(Modifier.weight(1f)) }
        }
      }
      Choices { each ->
        // Read only in part: Refuse alone, no next step and no Change, even on a mail that read.
        if (!call.isPurchase && !call.unreadable) call.nextSteps.forEach { step -> OutlineButton(step, { send(Answer.NextStep(step)) }, each.confirms(), enabled = !sending) }
        // On a mail send, Change refuses it with the person's own words for the taf; it opens their box, it answers nothing yet.
        if (call.mail != null && !call.unreadable) OutlineButton(Words.NeedsYou.change, { changing = true }, each.testTag(HELD_MAIL_CHANGE), enabled = !sending)
        OutlineButton(Words.NeedsYou.refuse, { send(Answer.Refuse) }, each.confirms(), color = Theme.no, enabled = !sending)
      }
      if (changing) ChangeDialog(sending, onClose = { changing = false }) { note -> changing = false; send(Answer.Change(note)) }
    } else {
      Text(
        Words.NeedsYou.answerInKiffUntil,
        style = scaled(13, color = Theme.soft),
      )
      LocalAnswerPage.current(call)?.let { page ->
        val uri = LocalUriHandler.current
        PrimaryButton(Words.NeedsYou.answerInKiffButton, { uri.openUri(page) })
      }
    }
  }
}

/** Change on a held mail send: its button, its box, and the words' error. */
internal const val HELD_MAIL_CHANGE = "held-mail-change"
internal const val HELD_MAIL_CHANGE_FIELD = "held-mail-change-field"
internal const val HELD_MAIL_CHANGE_SEND = "held-mail-change-send"

/**
 * A held mail send as it will leave, in KIFF's parts (docs/approvals.md, "A held mail send"): To, then Cc, Bcc and From when sent,
 * the subject on one line, the body with its breaks as plain text (HTML shown as written, never rendered), each file as the taf's
 * own label with the file it actually sends under it, and KIFF's flags as lines.
 */
@Composable
internal fun HeldMailView(mail: bot.tafs.app.kiff.HeldMail) {
  val w = Words.NeedsYou.Mail
  val context = androidx.compose.ui.platform.LocalContext.current
  // A size as the system words it, in the person's language ("2.0 kB"), as Files and the iPhone's card do.
  val sizeWords = { bytes: Long -> android.text.format.Formatter.formatShortFileSize(context, bytes) }
  Column(
    verticalArrangement = Arrangement.spacedBy(6.dp),
    modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Theme.amber.copy(alpha = 0.10f))
      .padding(horizontal = 12.dp, vertical = 10.dp).testTag("held-mail"),
  ) {
    @Composable fun part(label: String, value: String) {
      Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(label, style = scaled(13, FontWeight.SemiBold, Theme.soft))
        Text(value, style = scaled(13, FontWeight.Medium, Theme.ink))
      }
    }
    part(w.to, mail.to.joinToString(", "))
    if (mail.cc.isNotEmpty()) part(w.cc, mail.cc.joinToString(", "))
    if (mail.bcc.isNotEmpty()) part(w.bcc, mail.bcc.joinToString(", "))
    mail.from?.let { part(w.from, it) }
    mail.subject?.let { part(w.subject, it) }
    if (mail.body.isNotEmpty()) SelectionContainer { Text(mail.body, style = scaled(14, color = Theme.ink), modifier = Modifier.testTag("held-mail-body")) }
    mail.files.forEach { f ->
      Column {
        Text(w.attachedByTaf(f.name), style = scaled(13, FontWeight.Medium, Theme.ink))
        Text(heldMailFileLine(f, sizeWords), style = scaled(12, color = Theme.soft))
      }
    }
    if (mail.signature) Text(w.signature, style = scaled(12, color = Theme.soft))
    if (mail.reply) Text(w.reply, style = scaled(12, color = Theme.soft))
    if (mail.draft) Text(w.draft, style = scaled(12, color = Theme.soft))
  }
}

/**
 * The line under a file's label: the file the mail app attaches, whole, then its size with a unit after the line ([sizeWords]), as
 * the iPhone's `withSize`. A size too large to read is left out. Never its type: `mimetype` is the taf's word, not a fact about
 * the file, and beside the real file it would read as one (docs/approvals.md).
 */
internal fun heldMailFileLine(f: bot.tafs.app.kiff.HeldMail.File, sizeWords: (Long) -> String): String {
  val line = Words.NeedsYou.Mail.attachedFile(f.file)
  return f.size?.toLongOrNull()?.let { line + " · " + sizeWords(it) } ?: line
}

/**
 * Change's box: the person's words for the taf, at most 280 code points with no control character but a newline, shown back
 * whole before the fingerprint ([bot.tafs.app.kiff.HeldMail.changeNote]). Sending refuses the send with those words.
 */
@Composable
private fun ChangeDialog(sending: Boolean, onClose: () -> Unit, onSend: (String) -> Unit) {
  var words by remember { mutableStateOf("") }
  val note = bot.tafs.app.kiff.HeldMail.changeNote(words)
  val tooLong = bot.tafs.app.kiff.HeldMail.noteTooLong(words)
  DriveAlert(
    onDismissRequest = onClose,
    title = { Text(Words.NeedsYou.changeLabel) },
    text = {
      Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(Words.NeedsYou.changeHint, style = scaled(13, color = Theme.soft))
        Column(Modifier.testTag(HELD_MAIL_CHANGE_FIELD)) { Field(words, { words = it }, Words.NeedsYou.changeLabel, minHeight = 90) }
        if (tooLong) Text(Words.NeedsYou.changeTooLong, style = scaled(13, color = Theme.no))
        note?.let { Text(Words.NeedsYou.changeConfirm(it), style = scaled(13, FontWeight.Medium, Theme.ink)) }
      }
    },
    confirmButton = {
      androidx.compose.material3.TextButton({ note?.let(onSend) }, modifier = Modifier.confirms().testTag(HELD_MAIL_CHANGE_SEND), enabled = note != null && !sending) {
        Text(Words.NeedsYou.changeSend, color = Theme.amber)
      }
    },
    dismissButton = { androidx.compose.material3.TextButton(onClose) { Text(Words.Common.cancel, color = Theme.soft) } },
    containerColor = Theme.panel,
  )
}

/**
 * A held purchase's face, every line in KIFF's words (contracts/purchase.json, `approval`): the shop, the total large with its note
 * and the delivery address under it, then who sells it and buys it, the Card it's bought under and what the statement will show
 * (KIFF's `bought_for`, `card`, `statement`, never behind Show more), the items and charges behind Show more, closed each time the
 * card is drawn, then the price rule, what the card allows and when it buys. The answer signs the case's version, so approving
 * with the lines closed approves exactly those lines.
 */
@Composable
internal fun PurchaseFace(p: bot.tafs.app.model.PurchaseApproval) {
  val w = p.words
  var open by remember(p.caseId, p.version) { mutableStateOf(false) }
  Column(verticalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.testTag("purchase")) {
    Text(w.title, style = scaled(16, FontWeight.SemiBold, Theme.ink))
    w.subtitle?.let { Text(it, style = scaled(13, color = Theme.soft)) }
    Text(w.total, style = scaled(44, FontWeight.Bold, Theme.ink, display = true))
    w.totalNote?.let { Text(it, style = scaled(13, color = Theme.soft)) }
    Text(w.delivery, style = scaled(14, color = Theme.ink))
    // Who sells it and who buys it, the Card it's under, and what the statement will show: under the delivery line, as the Mac
    // draws them, read before approving, so never folded.
    listOfNotNull(w.boughtFor, w.card, w.statement).forEach { Text(it, style = scaled(14, color = Theme.ink), modifier = Modifier.testTag("purchase-said")) }
    if (w.lines.isNotEmpty() || w.charges.isNotEmpty()) {
      Text(
        (if (open) w.showLess else w.showMore) ?: if (open) Words.NeedsYou.detailsOpen else Words.NeedsYou.detailsClosed,
        style = scaled(13, FontWeight.SemiBold, Theme.blue),
        modifier = Modifier.tapping { open = !open }.padding(vertical = 4.dp).testTag("purchase-show-more"),
      )
      if (open) {
        Column(verticalArrangement = Arrangement.spacedBy(4.dp), modifier = Modifier.testTag("purchase-lines")) {
          w.lines.forEach { l ->
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
              Text(l.name, style = scaled(14, color = Theme.ink), modifier = Modifier.weight(1f))
              if (l.quantity.isNotEmpty()) Text(l.quantity, style = scaled(14, color = Theme.soft))
              Text(l.amount, style = scaled(14, color = Theme.ink))
            }
          }
          w.charges.forEach { c ->
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
              Text(c.name, style = scaled(14, color = Theme.soft), modifier = Modifier.weight(1f))
              Text(c.amount, style = scaled(14, color = Theme.ink))
            }
          }
        }
      }
    }
    listOfNotNull(w.priceRule, w.grant, w.buysNow).forEach { Text(it, style = scaled(14, color = Theme.ink)) }
  }
}

/** A taf with knocks waiting at its doors: its name and how many, one tap to its doors in Setup, where they're answered. */
@Composable
private fun KnockedRow(
  taf: bot.tafs.app.model.Taf,
  line: String = Words.NeedsYou.knocks(count = taf.knocks),
  tag: String = "knocked-",
  /** A second action under the line, in tafs cloud's words: a held reply's Set aside. */
  setAside: Pair<String, () -> Unit>? = null,
  setAsideError: String? = null,
  open: () -> Unit,
) {
  Panel(stroke = Theme.amber.copy(alpha = 0.4f), modifier = Modifier.testTag(tag + taf.id).tapping(onClickLabel = Words.NeedsYou.opensWhereYouAnswer(taf = taf.name)) { open() }) {
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
      TafAvatar(taf, 32.dp)
      Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(taf.name, style = scaled(14, FontWeight.SemiBold, Theme.ink))
        Text(line, style = scaled(14, color = Theme.soft))
      }
      bot.tafs.app.design.Caret(forward(), scaled(15, FontWeight.SemiBold, Theme.dim))
    }
    setAside?.let { (words, act) ->
      Text(
        words,
        style = scaled(14, FontWeight.Medium, Theme.amberText),
        modifier = Modifier.testTag("set-aside-reply-" + taf.id).heightIn(min = 44.dp).tapping(onClickLabel = words) { act() },
      )
      setAsideError?.let { Text(it, style = scaled(13, color = Theme.soft), modifier = Modifier.testTag("set-aside-error-" + taf.id)) }
    }
  }
}

/**
 * "Your turn on {site}": the taf's ask in quotes, when it's open until, then Open and Not now, every word tafs cloud's. The step
 * itself is done in planque's live view, which Open asks for, signed, each time. A send the hosted browser held (`held_sends`)
 * draws the same way, with its line: its view is planque's page with what it would send, Send it and Don't send. One planque
 * couldn't show has only its OK.
 */
@Composable
private fun YourTurnPanel(turn: bot.tafs.app.kiff.YourTurn, busy: Boolean, answer: (bot.tafs.app.kiff.YourTurn, Boolean) -> Unit) {
  val w = turn.words
  Panel(stroke = Theme.amber.copy(alpha = 0.4f), modifier = Modifier.testTag("your-turn-" + turn.hand)) {
    Text(bot.tafs.app.kiff.KiffMapping.visible(w.title), style = scaled(15, FontWeight.SemiBold, Theme.ink))
    if (w.ask.isNotBlank()) Text(bot.tafs.app.kiff.KiffMapping.visible(w.ask), style = scaled(14, color = Theme.ink))
    // A held send's line: what it is, and that nothing was sent yet.
    if (w.line.isNotBlank()) Text(bot.tafs.app.kiff.KiffMapping.visible(w.line), style = scaled(14, color = Theme.ink))
    if (w.until.isNotBlank()) Text(bot.tafs.app.kiff.KiffMapping.visible(w.until), style = scaled(13, color = Theme.amberText))
    if (turn.notShown) {
      // One planque couldn't show: its OK puts it off, as Not now does.
      OutlineButton(w.ok, { answer(turn, false) }, Modifier.fillMaxWidth(), enabled = !busy)
    } else {
      Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        PrimaryButton(w.open, { answer(turn, true) }, Modifier.weight(1f), enabled = !busy)
        OutlineButton(w.notNow, { answer(turn, false) }, Modifier.weight(1f), enabled = !busy)
      }
    }
  }
}

/** The tag on a computer's ask, with its id after it. */
const val ASK_CARD = "ask-"

/**
 * What a computer's ask asks for, in the words the phone already shows for that act; null when it names a taf this phone doesn't
 * know, so it's drawn as one a phone can't approve.
 */
internal fun askTitle(act: bot.tafs.app.kiff.AskAct, tafName: (String) -> String?): String? = when (act) {
  is bot.tafs.app.kiff.AskAct.ConfirmDraft, bot.tafs.app.kiff.AskAct.NewCard -> Words.Version.newCard
  is bot.tafs.app.kiff.AskAct.ExtraRoom -> Words.NeedsYou.extraRoom
  is bot.tafs.app.kiff.AskAct.Switch -> tafName(act.taf)?.let { Words.Version.Prompt.use(n = act.version.toString(), taf = it) }
  is bot.tafs.app.kiff.AskAct.Live -> tafName(act.taf)?.let { Words.Version.Prompt.use(n = act.version.toString(), taf = it) }
  is bot.tafs.app.kiff.AskAct.TrialInstall -> tafName(act.taf)?.let { Words.Version.startTrying }
  // Titled by the held call's own summary, from this phone's read of KIFF (NeedsYouView's list), never by the ask.
  is bot.tafs.app.kiff.AskAct.ApproveOnce -> null
  // Coach's tools step: the words this phone's own Coach start uses for the same step.
  bot.tafs.app.kiff.AskAct.CoachTools -> Words.Coach.Prompt.connectTools
  // A connection's approve: the words this phone's own connection card uses for it.
  is bot.tafs.app.kiff.AskAct.PlanqueGrant -> Words.Connect.approveTitle
}

/**
 * A computer's ask (design/add-this-mac.md): what it asks for, and the computer it comes from, in the person's own name for it.
 * Approve sends the stored request behind the fingerprint; with no [title] (an act this phone has no screen for), only Decline.
 */
@Composable
internal fun AskPanel(
  ask: bot.tafs.app.kiff.Ask, title: String?, frame: bot.tafs.app.kiff.AskFrame?, failed: String?,
  /** A held call's ask: the held call this phone read from KIFF, which [frame] names. */
  held: HeldCall? = null,
  state: AppState? = null,
  /** Its digest couldn't be worked out here over planque's own words: it says so in place of "can't be approved here". */
  unchecked: Boolean = false,
  /** Why it has no frame, in the shared words, where it's the yes over a landed account: said in place of "can't be approved here". */
  why: String? = null,
  /** tafs cloud's words for why a version can't be made ready, drawn under "can't be approved here". */
  refused: String? = null,
  /** "This wasn't me", for an ask from a computer no phone paired ([bot.tafs.app.kiff.Ask.unpaired]). */
  notMe: (() -> Unit)? = null,
  answer: (Boolean, String) -> Unit,
) {
  val biometry = LocalBiometry.current
  // Pressed once, until the list moves on or the answer fails ([failed] changes): never sent twice.
  var sending by remember(ask.id, failed) { mutableStateOf(false) }
  val reason = title ?: Words.Coach.Approval.decline
  Panel(stroke = Theme.amber.copy(alpha = 0.45f), modifier = Modifier.testTag(ASK_CARD + ask.id)) {
    Eyebrow(Words.NeedsYou.title, Theme.amberText)
    val heldFrame = frame is bot.tafs.app.kiff.AskFrame.Held && held != null
    // A held call's ask says first where it comes from (approval.asked_from_device, as on iPhone), then the call itself.
    if (heldFrame) AskFrom(ask)
    if (title != null) Text(title, style = scaled(15, FontWeight.SemiBold, Theme.ink))
    else Text(Words.Approval.askCantApproveHere, style = scaled(15, FontWeight.SemiBold, Theme.ink))
    // tafs cloud's own words for why the version can't be made ready, as it sent them.
    refused?.takeIf { title == null && it.isNotBlank() }?.let { Text(it, style = scaled(14, color = Theme.soft), modifier = Modifier.testTag(ASK_REFUSED + ask.id)) }
    // Its digest couldn't be worked out here over planque's own words: nothing is shown, and nothing approved.
    if (frame == null && unchecked) Text(Words.Approval.digestUnchecked, style = scaled(14, color = Theme.soft), modifier = Modifier.testTag(ASK_UNCHECKED + ask.id))
    else if (frame == null && why != null) Text(why, style = scaled(14, color = Theme.soft), modifier = Modifier.testTag(ASK_WHY + ask.id))
    // What's signed, drawn as the phone's own screen for that act draws it: never a title alone.
    when (frame) {
      is bot.tafs.app.kiff.AskFrame.Lines -> Column(Modifier.testTag(ASK_FRAME + ask.id)) {
        frame.lines.forEach { Text(it, style = scaled(14, FontWeight.SemiBold, Theme.ink)) }
      }
      // What the taf is for heads its lines wherever the ask's own title doesn't say it already: it's signed with them.
      is bot.tafs.app.kiff.AskFrame.Draft -> Column(Modifier.testTag(ASK_FRAME + ask.id)) {
        AskJob(frame.draft, title)
        DraftCardsView(frame.draft, titled = false)
      }
      // No Card to draw: the phone's own line says what a taf with no app can't do.
      is bot.tafs.app.kiff.AskFrame.NoApp -> Column(Modifier.testTag(ASK_FRAME + ask.id)) {
        // Its Cards in KIFF's own lines when it holds some (a phone line's), else the phone's own line for a taf with no app.
        if (frame.draft.cards.isNullOrEmpty()) {
          AskJob(frame.draft, title)
          Text(Words.Approval.NoApp.text, style = scaled(14, color = Theme.ink))
        } else {
          AskJob(frame.draft, title)
          DraftCardsView(frame.draft, titled = false)
        }
      }
      is bot.tafs.app.kiff.AskFrame.Version -> Column(Modifier.testTag(ASK_FRAME + ask.id)) {
        frame.note?.takeIf { it.isNotBlank() }?.let { Text(it, style = scaled(14, color = Theme.ink)) }
        if (frame.cardNext) Text(Words.Version.cardComesNext, style = scaled(13, color = Theme.soft), modifier = Modifier.testTag(ASK_CARD_NEXT + ask.id))
        frame.draft?.let { AskJob(it, title); DraftCardsView(it, titled = false) }
        // No draft: what the yes leaves as it is, each Card in force in KIFF's own lines.
        frame.kept?.takeIf { frame.draft == null }?.let { kept ->
          Text(Words.Version.unchanged, style = scaled(13, FontWeight.SemiBold, Theme.soft), modifier = Modifier.testTag(ASK_KEPT + ask.id))
          kept.forEach { card -> card.forEach { Text(it, style = scaled(14, color = Theme.ink)) } }
        }
      }
      is bot.tafs.app.kiff.AskFrame.Held -> if (held != null) Box(Modifier.testTag(ASK_FRAME + ask.id)) { HeldAskFace(held, state) }
      // planque's own words for the request, from this phone's own read: what the fingerprint approves.
      is bot.tafs.app.kiff.AskFrame.Grant -> Column(Modifier.testTag(ASK_FRAME + ask.id), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        // The words' language, when it isn't this phone's: the computer read planque in another, and its words are what's signed,
        // so they're shown as they are, never translated, and said to be in that language.
        askOtherLanguage(frame.grant.wordsLang)?.let {
          Text(Words.Approval.digestLang(it), style = scaled(13, color = Theme.soft), modifier = Modifier.testTag(ASK_LANGUAGE + ask.id))
        }
        Text(frame.grant.text, style = scaled(14, color = Theme.ink))
        // KIFF's words for its profile, as the connection's own card draws them: what the fingerprint signs.
        frame.words?.let { ProfileWordsLines(it) }
        // A new sign-in: the connections it brings back, as this phone read them, and that the account can't be compared.
        frame.freshMoves?.let { FreshMovesLines(it) }
        // A yes over the account a new sign-in landed on: that account, by its name or the id it binds, then what the yes signs.
        frame.landed?.let { view ->
          Text(Words.Connect.landedSignedInAs(frame.grant.vendor, landedAccountName(view)), style = scaled(14, FontWeight.SemiBold, Theme.ink),
            modifier = Modifier.testTag(LANDED_ACCOUNT + ":" + ask.id))
          LandedLines(view)
        }
      }
      null -> {}
    }
    if (!heldFrame) AskFrom(ask)
    if (title != null) ApprovalGate { PrimaryButton(Words.Approval.approveWith(biometry), { sending = true; answer(true, reason) }, Modifier.fillMaxWidth(), enabled = !sending) }
    OutlineButton(Words.Coach.Approval.decline, { sending = true; answer(false, reason) }, Modifier.fillMaxWidth().confirms(), color = Theme.no, enabled = !sending)
    if (ask.unpaired != null && notMe != null) {
      OutlineButton(Words.Approval.Unpaired.notMe, { sending = true; notMe() }, Modifier.fillMaxWidth().confirms().testTag(ASK_NOT_ME + ask.id), color = Theme.no, enabled = !sending)
    }
  }
}

/**
 * Where a computer's ask comes from: a computer this phone paired, by its name; one no phone paired (KIFF's `unpaired`), said as
 * such, with its name and since when it's signed in, from KIFF's own record and never the ask's words.
 */
@Composable
private fun AskFrom(ask: bot.tafs.app.kiff.Ask) {
  val unpaired = ask.unpaired
  if (unpaired == null) {
    Text(Words.Approval.askedFromDevice(device = askComputer(ask)), style = scaled(14, color = Theme.soft))
    return
  }
  Column(Modifier.testTag(ASK_UNPAIRED + ask.id)) {
    Text(Words.Approval.Unpaired.asked, style = scaled(14, FontWeight.SemiBold, Theme.amberText))
    val since = unpaired.sinceAt?.let { bot.tafs.app.model.answerByWords(it) }
    Text(if (since != null) Words.Approval.Unpaired.computer(computer = askComputer(ask), `when` = since) else askComputer(ask), style = scaled(14, color = Theme.soft))
  }
}

/** The tags on an unpaired computer's lines and on its "This wasn't me", with the ask's id. */
const val ASK_UNPAIRED = "ask-unpaired-"
const val ASK_NOT_ME = "ask-not-me-"

/** The tag on what an ask shows before it's signed, with the ask's id after it. */
const val ASK_FRAME = "ask-frame-"

/** The tag on the Cards in force that a version's yes leaves as they are, with the ask's id after it. */
const val ASK_KEPT = "ask-kept-"
const val ASK_CARD_NEXT = "ask-card-next-"

/** The tag on tafs cloud's words for why a version can't be made ready, with the ask's id after it. */
const val ASK_REFUSED = "ask-refused-"

/** The tag on why the last yes to an ask didn't go through, once that ask has left the list. */
/** The line that says what "This wasn't me" did. */
const val ASK_OUTCOME = "ask-outcome"
const val ASK_ERROR_GONE = "ask-error-gone"

/** The tag on an ask's line that its digest couldn't be checked here, with the ask's id after it. */
const val ASK_UNCHECKED = "ask-unchecked-"
const val ASK_WHY = "ask-why-"

/** The tag on an ask's line naming its words' language, with the ask's id after it. */
const val ASK_LANGUAGE = "ask-language-"

/**
 * The name, in this phone's language, of [lang] when it isn't this phone's (by its base code); null when it is, or none. As the
 * iPhone's `ComputerAskCard.otherLanguage`.
 */
internal fun askOtherLanguage(lang: String?, phone: String = bot.tafs.app.kiff.KiffClient.screenLanguage()): String? {
  fun base(tag: String) = tag.split('-', '_').firstOrNull().orEmpty().lowercase()
  if (lang == null || base(lang).isEmpty() || base(lang) == base(phone)) return null
  return java.util.Locale.forLanguageTag(base(lang)).getDisplayLanguage(java.util.Locale.forLanguageTag(phone)).takeIf { it.isNotBlank() && it != base(lang) } ?: lang
}

/** The computer an ask comes from, by the name in the Devices list: words a computer chose, so drawn cleaned and capped. */
internal fun askComputer(ask: bot.tafs.app.kiff.Ask): String =
  bot.tafs.app.kiff.KiffMapping.visible(ask.computerName.ifBlank { ask.computer }).trim().take(ASK_COMPUTER_MAX)

/** The most of a computer's name an ask draws. */
internal const val ASK_COMPUTER_MAX = 64

/** The draft an ask signs, where its frame has one: a new Card, a taf with no app's, or a version's. */
/**
 * Whether a computer's ask for a version draws what its yes signs: tafs cloud made it ready, and either its draft is there,
 * drawable and saying all it takes away, or with no draft every Card in force that the yes leaves as it is is drawn in KIFF's lines.
 */
internal fun versionAskDrawable(frame: bot.tafs.app.kiff.AskFrame.Version): Boolean = when {
  frame.refused != null -> false
  // The version alone, its Card next: what this yes signs is the version, drawn in its note.
  frame.cardNext -> frame.draft == null && frame.note != null
  frame.draft != null -> frame.draft.drawable && !frame.draft.takesAwayUnsaid
  else -> frame.kept?.let { kept -> kept.isNotEmpty() && kept.none { it.isEmpty() } } == true
}

internal fun askFrameDraft(frame: bot.tafs.app.kiff.AskFrame?): bot.tafs.app.kiff.AgentDraft? = when (frame) {
  is bot.tafs.app.kiff.AskFrame.Draft -> frame.draft
  is bot.tafs.app.kiff.AskFrame.NoApp -> frame.draft
  is bot.tafs.app.kiff.AskFrame.Version -> frame.draft
  else -> null
}

/** Whether [draft]'s headline is drawn over what an ask shows: it carries what the taf is for, and [title] isn't already it. */
internal fun drawsJob(draft: bot.tafs.app.kiff.AgentDraft, title: String?): Boolean = askJobLine(draft, title) != null

/**
 * What a computer's ask draws of what its taf is for, above its lines: the job as KIFF keeps it with the draft, quoted, wherever
 * the ask's own title doesn't hold it word for word. KIFF's title names the taf, and isn't taken to say its job.
 */
internal fun askJobLine(draft: bot.tafs.app.kiff.AgentDraft, title: String?): String? {
  val job = shownJob(draft) ?: return null
  return if (title?.contains(job) == true) null else "\u201C$job\u201D"
}

/** The job KIFF keeps with [draft], as it can be drawn; null where there's none, or it wouldn't read. */
internal fun shownJob(draft: bot.tafs.app.kiff.AgentDraft): String? =
  draft.job?.let { bot.tafs.app.kiff.KiffMapping.visible(it).trim() }?.takeIf { bot.tafs.app.kiff.KiffMapping.shows(it) }


/** The job line of a computer's ask ([askJobLine]), where there is one. */
@Composable
private fun AskJob(draft: bot.tafs.app.kiff.AgentDraft, title: String?) {
  askJobLine(draft, title)?.let { Text(it, style = scaled(15, FontWeight.SemiBold, Theme.ink), modifier = Modifier.testTag(DRAFT_HEADLINE)) }
}

/**
 * A computer's ask for a draft, headed by KIFF's own title for it (`card_title`, in the reader's words, naming its taf), whole and
 * cleaned as every served line is; the phone's own "A new Card" only where KIFF sends none. Never looked up in this phone's list,
 * which a taf nobody has approved yet isn't in.
 */
internal fun draftAskTitle(draft: bot.tafs.app.kiff.AgentDraft): String =
  draft.cardTitle?.let { bot.tafs.app.kiff.KiffMapping.visible(it).trim() }?.takeIf { bot.tafs.app.kiff.KiffMapping.shows(it) } ?: Words.Version.newCard

/**
 * A held call as a computer's ask draws it: what Needs you's own card shows of it, from this phone's read of KIFF's record
 * (its taf, amount, summary and context, the mail or KIFF's reason, a browser step, the taf's line and Details), and nothing
 * of the computer's. A purchase, a sealed fill and Coach's install never get here: their ask offers Decline only.
 */
@Composable
internal fun HeldAskFace(call: HeldCall, state: AppState?) {
  Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
    val taf = state?.holder(call.tafId)
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
      if (taf != null) TafAvatar(taf, 32.dp)
      Text(taf?.name ?: Words.NeedsYou.aTaf, style = scaled(14, FontWeight.SemiBold, Theme.ink))
    }
    call.proposed.amount?.let { Text(it.formatted, style = scaled(32, FontWeight.Bold, Theme.ink, display = true)) }
    if (call.proposed.context.isNotEmpty()) Text(call.proposed.context, style = scaled(14, color = Theme.soft))
    val mail = call.mail
    val lines = call.reasonLines?.takeIf { it.isNotBlank() }
    if (mail != null) HeldMailView(mail)
    else if (lines != null) Text(
      lines,
      style = scaled(13, FontWeight.Medium, Theme.ink),
      modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Theme.amber.copy(alpha = 0.10f)).padding(horizontal = 12.dp, vertical = 10.dp),
    ) else if (call.reason.isNotBlank()) Text(
      call.reason,
      style = scaled(12, FontWeight.Medium, Theme.amberText),
      modifier = Modifier.clip(CircleShape).background(Theme.amber.copy(alpha = 0.14f)).padding(horizontal = 8.dp, vertical = 5.dp),
    )
    call.browser?.let { BrowserStepBlock(it) }
    if (call.tafAbout != null || call.tafSays != null) {
      Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Eyebrow(Words.NeedsYou.tafSays)
        call.tafAbout?.let { Text(it, style = scaled(14, FontWeight.SemiBold, Theme.ink)) }
        call.tafSays?.let { Text(it, style = scaled(14, color = Theme.ink)) }
      }
    }
    call.details?.takeIf { it.isNotEmpty() }?.let { Details(it) }
  }
}

/** What the owner does with a sign-in that needs them. */
enum class SignInAnswer { SignIn, Later, Skip }

/** The tag on a refusal card, with its id after it. */
const val REFUSAL_CARD = "refusal-"
const val REPLY_WAITING = "reply-waiting-"

/**
 * A taf's question its run waits on this person with (docs/api.md › replies_waiting), every word tafs cloud's: Needs you above, its
 * line quoting the question, and Open, which opens the taf on its chat. The answer is given there, never on this row.
 */
@Composable
internal fun ReplyWaitingPanel(item: bot.tafs.app.kiff.ReplyWaiting, open: () -> Unit) {
  Panel(stroke = Theme.amber.copy(alpha = 0.45f), modifier = Modifier.testTag(REPLY_WAITING + item.run)) {
    Eyebrow(Words.NeedsYou.title, Theme.amberText)
    Text(bot.tafs.app.kiff.KiffMapping.visible(item.words.line), style = scaled(14, color = Theme.ink))
    PrimaryButton(bot.tafs.app.kiff.KiffMapping.visible(item.words.open), open, Modifier.fillMaxWidth())
  }
}

/**
 * A taf's fill and click refused because it's closed on its Card, as design/refusal-actions-mockup's frame 4 draws it, every word
 * tafs cloud's: Needs you above, its title and line, and its one button, which opens Coach with the ask written in. Coach drafts
 * the change and the owner signs it there; nothing here changes the Card. Not now waits for tafs cloud's words and its route.
 */
@Composable
internal fun RefusalPanel(item: bot.tafs.app.kiff.RefusalItem, add: () -> Unit) {
  val w = item.words
  Panel(stroke = Theme.amber.copy(alpha = 0.45f), modifier = Modifier.testTag(REFUSAL_CARD + item.id)) {
    Eyebrow(Words.NeedsYou.title, Theme.amberText)
    Text(bot.tafs.app.kiff.KiffMapping.visible(w.title), style = scaled(15, FontWeight.SemiBold, Theme.ink))
    Text(bot.tafs.app.kiff.KiffMapping.visible(w.body), style = scaled(14, color = Theme.ink))
    PrimaryButton(bot.tafs.app.kiff.KiffMapping.visible(w.add), add, Modifier.fillMaxWidth())
  }
}

/**
 * A cloud browser sign-in that needs the owner (docs/api.md), every word tafs cloud's: its eyebrow, title and line, Sign in again,
 * then Later (ends soon) or Skip this run (stopped, a run waits) beside Why?, which shows how it's known.
 */
@Composable
internal fun SignInPanel(item: bot.tafs.app.kiff.SignInItem, busy: Boolean, answer: (bot.tafs.app.kiff.SignInItem, SignInAnswer) -> Unit) {
  val w = item.words
  val tone = if (item.stopped) Theme.no else Theme.amber
  var whyOpen by androidx.compose.runtime.saveable.rememberSaveable(item.key) { mutableStateOf(false) }
  Panel(stroke = tone.copy(alpha = 0.45f), modifier = Modifier.testTag("sign-in-" + item.key)) {
    if (w.eyebrow.isNotBlank()) Eyebrow(bot.tafs.app.kiff.KiffMapping.visible(w.eyebrow), if (item.stopped) Theme.no else Theme.amberText)
    Text(bot.tafs.app.kiff.KiffMapping.visible(w.title), style = scaled(15, FontWeight.SemiBold, Theme.ink))
    if (w.line.isNotBlank()) Text(bot.tafs.app.kiff.KiffMapping.visible(w.line), style = scaled(14, color = Theme.ink))
    PrimaryButton(w.signIn, { answer(item, SignInAnswer.SignIn) }, Modifier.fillMaxWidth(), enabled = !busy)
    val second = if (item.stopped) w.skip to SignInAnswer.Skip else w.later to SignInAnswer.Later
    // Why? only with tafs cloud's label and its words for it; without the label, the words show as they did.
    val why = w.why.takeIf { it.isNotBlank() }
    val whyTitle = w.whyTitle.takeIf { it.isNotBlank() && why != null }
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
      OutlineButton(second.first, { answer(item, second.second) }, Modifier.weight(1f), enabled = !busy)
      if (whyTitle != null) OutlineButton(whyTitle, { whyOpen = !whyOpen }, Modifier.weight(1f).testTag("sign-in-why"))
    }
    // How it's known, in tafs cloud's words: one page read with the saved sign-in, never a click.
    if (why != null && (whyTitle == null || whyOpen)) Text(bot.tafs.app.kiff.KiffMapping.visible(why), style = scaled(12, color = Theme.dim), modifier = Modifier.testTag("sign-in-why-words"))
  }
}

/** What the call is on, one line each, as KIFF keeps its arguments: folded, since ids aren't words for the card's face. */
@Composable
private fun Details(lines: List<String>) {
  var open by remember { mutableStateOf(false) }
  Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
    Text(
      if (open) Words.NeedsYou.detailsOpen else Words.NeedsYou.detailsClosed,
      style = scaled(13, FontWeight.SemiBold, Theme.blue),
      modifier = Modifier.tapping { open = !open }.padding(vertical = 4.dp),
    )
    if (open) {
      SelectionContainer {
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
          lines.forEach { Text(it, style = scaled(12, color = Theme.soft, mono = true)) }
        }
      }
    }
  }
}

/**
 * KIFF's words for how much of a taf's totals is from calls the tool refused, each once, from its live and active Cards only: a
 * test Card's totals aren't what the taf may do for real. None for none.
 */
fun pendingLines(taf: bot.tafs.app.model.Taf): List<String> =
  taf.shownCards.filter(::countsForReal).flatMap(::pendingOf).distinct()

/** A Card whose totals are what the taf may do for real: live, and active. */
fun countsForReal(card: bot.tafs.app.model.TafCard): Boolean = card.live && card.active

/** A Card's own pending lines, its money total's and its count's. */
fun pendingOf(card: bot.tafs.app.model.TafCard): List<String> = listOfNotNull(card.total?.pending, card.calls?.pending)

private fun remaining(call: HeldCall, now: Instant): String {
  val seconds = Duration.between(now, call.expiresAt).seconds
  if (seconds < 1) return Words.NeedsYou.expired
  return Words.NeedsYou.left(leftClock(seconds))
}

/**
 * A held call's time left as a clock: minutes and seconds under an hour ("9:59"), and hours from an hour up ("23:59:59"), so
 * a question that waits a day, as a new Card's does, never reads "1439:59". Digits only, so no language has words to add.
 */
internal fun leftClock(seconds: Long): String =
  if (seconds >= 3600) "%d:%02d:%02d".format(seconds / 3600, seconds % 3600 / 60, seconds % 60)
  else "%d:%02d".format(seconds / 60, seconds % 60)

/** The line where an approval can't be given here: a fingerprint to add, KIFF's view-only session, or the approval key renewed. */
internal fun viewOnlyLine(viewOnly: Boolean, noApprovalKeyHere: Boolean): String = when {
  noApprovalKeyHere -> Words.Approval.noFingerprint
  viewOnly -> Words.Approval.viewOnly
  else -> bot.tafs.app.signing.ApprovalKeyRenewed.WORDS
}

/** A held browser step's page, as the card draws it: nothing here decides, every word is planque's or KIFF's. */
@Composable
internal fun BrowserStepBlock(step: bot.tafs.app.model.BrowserStep) {
  // As iOS's BrowserStepBlock (docs/chrome.md, "The approval card"): the site large, its exact origin small, which Chrome; then
  // what the page showed, its own label for the element first; then the basket. The card's summary stays KIFF's, never the label.
  Column(Modifier.fillMaxWidth().testTag(BROWSER_STEP), verticalArrangement = Arrangement.spacedBy(8.dp)) {
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
      Text(step.site, style = scaled(20, FontWeight.Bold, Theme.ink))
      if (step.origin.isNotEmpty()) Text(step.origin, style = scaled(12, color = Theme.soft, mono = true))
      step.chrome?.let { Text(Words.Chrome.heldIn(name = it), style = scaled(13, color = Theme.soft)) }
    }
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
      Text(Words.Chrome.heldPage, style = scaled(12, FontWeight.SemiBold, Theme.soft))
      Text(step.action, style = scaled(14, FontWeight.SemiBold, Theme.ink), modifier = Modifier.testTag(BROWSER_STEP_ACTION))
      step.pageTitle?.let { Text(it, style = scaled(14, FontWeight.SemiBold, Theme.ink)) }
      step.excerpt?.let { Text(it, style = scaled(13, color = Theme.ink)) }
    }
    if (step.lines.isNotEmpty()) Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
      Text(Words.Chrome.heldBasket, style = scaled(12, FontWeight.SemiBold, Theme.soft))
      step.lines.forEach { Text(it, style = scaled(13, color = Theme.ink)) }
    }
  }
}

const val BROWSER_STEP_ACTION = "needs-you.browser-step.action"
const val BROWSER_STEP = "needs-you.browser-step"

/**
 * A connection a taf uses that needs its owner to sign in again: tafs cloud's title and line, and Sign in again, which opens
 * Connect apps and that app's sign-in there (AppModel.signInAgainOnConnectApps). Every word is tafs cloud's, the brief's own.
 */
@Composable
internal fun ReconnectPanel(item: bot.tafs.app.kiff.HomeReconnect, onSignInAgain: (bot.tafs.app.kiff.HomeReconnect) -> Unit) {
  bot.tafs.app.design.Panel(stroke = Theme.amber.copy(alpha = 0.45f), modifier = Modifier.testTag(RECONNECT_ROW)) {
    Text(bot.tafs.app.kiff.KiffMapping.visible(item.words.title), style = scaled(15, FontWeight.SemiBold, Theme.ink))
    Text(bot.tafs.app.kiff.KiffMapping.visible(item.words.line), style = scaled(14, color = Theme.soft))
    bot.tafs.app.design.PrimaryButton(bot.tafs.app.kiff.KiffMapping.visible(item.words.signIn), { onSignInAgain(item) }, Modifier.testTag(RECONNECT_SIGN_IN))
  }
}

const val RECONNECT_ROW = "needs-you.reconnect"
const val RECONNECT_SIGN_IN = "needs-you.reconnect.sign-in"

/** A proposed phone line that waits: tafs cloud's title and line, and its button, which opens the taf's doors step by its route. */
@Composable
internal fun PhoneLinePanel(line: bot.tafs.app.kiff.HomePhoneLine, onOpenRoute: (String) -> Unit) {
  bot.tafs.app.design.Panel(stroke = Theme.amber.copy(alpha = 0.45f), modifier = Modifier.testTag("phone-line-" + line.last4)) {
    Text(bot.tafs.app.kiff.KiffMapping.visible(line.words.title), style = scaled(15, FontWeight.SemiBold, Theme.ink))
    Text(bot.tafs.app.kiff.KiffMapping.visible(line.words.line), style = scaled(14, color = Theme.soft))
    bot.tafs.app.design.PrimaryButton(bot.tafs.app.kiff.KiffMapping.visible(line.words.open), { onOpenRoute(line.route) }, Modifier.testTag("phone-line-open-" + line.last4))
  }
}

/** A held call's time left, the one part of its card that reads the second: so the second draws this text again, not the card. */
@Composable
private fun Countdown(call: HeldCall, now: State<Instant>) {
  Text(remaining(call, now.value), style = scaled(12, color = Theme.amberText, mono = true))
}

/** For tests: told each time a held call's card is drawn again, so a test can see that the second redraws only [Countdown]. */
internal object HeldCardDraws {
  var onDraw: ((String) -> Unit)? = null
}
