package bot.tafs.app.views

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.Alignment
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.OutlinedTextField
import bot.tafs.app.design.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import bot.tafs.app.design.OutlineButton
import bot.tafs.app.design.Panel
import bot.tafs.app.design.PrimaryButton
import bot.tafs.app.design.Theme
import bot.tafs.app.design.scaled
import bot.tafs.app.design.tapping
import bot.tafs.app.drive.confirms
import bot.tafs.app.drive.driveTyped
import bot.tafs.app.kiff.CaseAction
import bot.tafs.app.kiff.CaseMessage
import bot.tafs.app.kiff.CaseRow
import bot.tafs.app.kiff.CaseView
import bot.tafs.app.kiff.DoorCases
import bot.tafs.app.kiff.KiffMapping
import bot.tafs.app.model.DoorWords
import bot.tafs.app.model.Words
import kotlinx.coroutines.launch

/**
 * A case on Activity, as an item's card is drawn (frame 2 of the typed-items mockup), all in tafs cloud's words: the subject (else
 * who wrote) with its state's pill when tafs cloud sends one, the writer's words as a quote and the facts marked for the card when
 * it sends them, then the actions the card offers ([DoorCases.onCard]: never a signed one), and last who wrote, by which app, when.
 * A case waiting on the owner has the amber edge every "needs you" has. A tap elsewhere opens [CaseThread], where the rest are.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun CaseRowCard(row: CaseRow, busy: Boolean = false, open: () -> Unit, buttons: Boolean = true, act: suspend (CaseAction, String?) -> Boolean = { _, _ -> false }) {
  val scope = rememberCoroutineScope()
  // Do it carries the owner's words for the taf, as on the thread: a first tap opens them, a second sends them.
  var say by rememberSaveable(row.id) { mutableStateOf(DoorWords.DO_IT_DEFAULT) }
  var asking by rememberSaveable(row.id) { mutableStateOf(false) }
  Panel(stroke = if (row.waitsOnYou) Theme.amber.copy(alpha = 0.45f) else Theme.line, modifier = Modifier.testTag("case-" + row.id).tapping(onClick = open)) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
      Text(row.subject?.takeIf { it.isNotBlank() } ?: row.who, style = scaled(16, FontWeight.Bold, Theme.ink), maxLines = 2, modifier = Modifier.weight(1f))
      row.pill?.let { state ->
        val tone = toneColor(state.tone)
        Text(
          KiffMapping.visible(state.label.orEmpty()),
          style = scaled(12, FontWeight.SemiBold, tone),
          modifier = Modifier.testTag(CASE_PILL).background(tone.copy(alpha = 0.14f), RoundedCornerShape(50)).padding(horizontal = 8.dp, vertical = 3.dp),
        )
      }
    }
    row.whyLines.forEach { Text(KiffMapping.visible(it), style = scaled(13, FontWeight.SemiBold, Theme.amberText), modifier = Modifier.testTag(CASE_WHY)) }
    row.preview?.let { ItemPreview(it) }
    row.cardFacts.takeIf { it.isNotEmpty() }?.let { ItemFacts(it) }
    // As Activity's record (no [buttons]): what the case is and where it stands, and a tap to its screen; nothing to answer here.
    if (buttons) {
    if (asking) {
      OutlinedTextField(say, driveTyped({ say = it }), Modifier.fillMaxWidth().testTag("case-card-say"), label = { Text(Words.Door.whatShouldItDo) }, textStyle = scaled(14, color = Theme.ink))
    }
    // Each button as wide as its words, side by side, as frame 2 draws Do it; they wrap when they don't fit.
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
      DoorCases.onCard(row).forEach { action ->
        val tap: () -> Unit = if (action.id == "do_it") ({ if (!asking) asking = true else scope.launch { if (act(action, say.trim())) asking = false } })
          else ({ scope.launch { act(action, null) } })
        val enabled = !busy && (action.id != "do_it" || !asking || say.isNotBlank())
        // Each answers the case (Do it, Pair, Close, Archive): marked, as every answer to a knock is (docs/drive.md).
        val modifier = Modifier.widthIn(min = 112.dp).testTag("case-card-action-" + action.id).confirms()
        // At least a thumb's width beyond its words, so a short label (Do it) reads as frame 2's button, not a square.
        Box(Modifier.width(IntrinsicSize.Max).widthIn(min = 112.dp)) {
          if (action.id == "do_it") PrimaryButton(action.label, tap, modifier, enabled = enabled) else OutlineButton(action.label, tap, modifier, enabled = enabled)
        }
      }
    }
    }
    Text(
      listOf(row.who, row.label, caseWhen(row.at)).filter { it.isNotBlank() }.joinToString(" · ") { KiffMapping.visible(it) },
      style = scaled(12, color = Theme.dim), maxLines = 1, modifier = Modifier.testTag(CASE_SOURCE),
    )
  }
}

internal const val CASE_PILL = "case-pill"
internal const val CASE_SOURCE = "case-source"
internal const val CASE_WHY = "case-why"

/** When a case last moved, in the account's time: the time of day for today, else the date. Nothing when it doesn't read. */
internal fun caseWhen(at: String): String {
  val instant = runCatching { java.time.Instant.parse(at) }.getOrNull() ?: return ""
  val day = instant.atZone(bot.tafs.app.model.zone).toLocalDate()
  return if (day == java.time.LocalDate.now(bot.tafs.app.model.zone)) bot.tafs.app.model.shortTime(instant) else bot.tafs.app.model.shownDate(instant)
}

/**
 * One case's thread, as tafs cloud serves it: each message as mail, then the taf's proposal (its reason, labelled as the
 * taf's, and the draft that would go), then the buttons tafs cloud offers now and no others. Edit opens the draft in a field;
 * Send then goes with the edited text and its own hash. Send and Reply myself sit behind the fingerprint ([ApprovalGate]).
 * Do it opens the owner's words for the taf first, as a knock's does. [act] returns whether tafs cloud took it; a refused one
 * leaves the screen to be read again.
 */
@Composable
fun CaseThread(view: CaseView, busy: Boolean, error: String?, act: suspend (CaseAction, String?) -> Boolean) {
  val scope = rememberCoroutineScope()
  var editing by rememberSaveable(view.id) { mutableStateOf(false) }
  var edited by rememberSaveable(view.id) { mutableStateOf(view.proposal?.draft?.text ?: "") }
  var own by rememberSaveable(view.id) { mutableStateOf("") }
  var replying by rememberSaveable(view.id) { mutableStateOf(false) }
  // Do it carries the owner's words for the taf, as a knock's Do it does: a first tap opens them, a second sends them.
  var say by rememberSaveable(view.id) { mutableStateOf(DoorWords.DO_IT_DEFAULT) }
  var asking by rememberSaveable(view.id) { mutableStateOf(false) }
  Column(Modifier.fillMaxWidth().testTag("case-thread"), verticalArrangement = Arrangement.spacedBy(10.dp)) {
    Text(view.who, style = scaled(16, FontWeight.Bold, Theme.ink))
    view.subject?.takeIf { it.isNotBlank() }?.let { Text(it, style = scaled(14, color = Theme.soft)) }
    view.messages.forEach { CaseMessageCard(it) }
    // The taf's own one-line reason: its words, under its label, plain, never the app's voice and never deciding a button.
    DoorCases.reasonShown(view.proposal)?.let { reason ->
      Panel(modifier = Modifier.testTag("case-reason")) {
        Text(reason.label, style = scaled(12, FontWeight.SemiBold, Theme.soft))
        Text(reason.text, style = scaled(14, color = Theme.ink))
      }
    }
    view.proposal?.draft?.let { draft ->
      Panel(stroke = Theme.amber.copy(alpha = 0.45f), modifier = Modifier.testTag("case-draft")) {
        // Why it was held, in tafs cloud's words, above the text and Send (contracts/door-case-concerns.json): Send is never drawn
        // without them. A reason this build couldn't read is said, as on the doors' held-reply card.
        view.proposal?.heldConcerns?.let { held ->
          held.lines.forEach { Text(it, style = scaled(13, FontWeight.SemiBold, Theme.amberText), modifier = Modifier.testTag("case-concern")) }
          if (held.unread) Text(Words.Door.heldReasonUnread, style = scaled(13, FontWeight.SemiBold, Theme.amberText), modifier = Modifier.testTag("case-concern-unread"))
        }
        draft.subject.takeIf { it.isNotBlank() }?.let { Text(it, style = scaled(13, FontWeight.Medium, Theme.soft)) }
        if (editing) {
          OutlinedTextField(edited, driveTyped({ edited = it }), Modifier.fillMaxWidth().testTag("case-draft-edit"), textStyle = scaled(14, color = Theme.ink))
        } else {
          // The exact text Send signs the hash of, and all that goes.
          SelectionContainer { Text(draft.text, style = scaled(14, color = Theme.ink), modifier = Modifier.testTag("case-draft-text")) }
        }
      }
    }
    if (replying) {
      OutlinedTextField(own, driveTyped({ own = it }), Modifier.fillMaxWidth().testTag("case-own-reply"), textStyle = scaled(14, color = Theme.ink))
    }
    if (asking) {
      OutlinedTextField(say, driveTyped({ say = it }), Modifier.fillMaxWidth().testTag("case-say"), label = { Text(Words.Door.whatShouldItDo) }, textStyle = scaled(14, color = Theme.ink))
    }
    error?.let { Text(it, style = scaled(13, color = Theme.no), modifier = Modifier.testTag("case-error")) }
    DoorCases.drawn(view).forEach { action ->
      val text = when (action.id) {
        "send" -> if (editing) edited else null
        "reply_myself" -> own
        "do_it" -> say.trim()
        else -> null
      }
      val tap: () -> Unit = when (action.id) {
        "edit" -> ({ editing = !editing })
        "reply_myself" -> ({ if (!replying) replying = true else scope.launch { if (act(action, own)) { replying = false; own = "" } } })
        "do_it" -> ({ if (!asking) asking = true else scope.launch { if (act(action, say.trim())) asking = false } })
        else -> ({ scope.launch { if (act(action, text)) editing = false } })
      }
      val enabled = !busy && (action.id != "reply_myself" || !replying || own.isNotBlank()) && (action.id != "do_it" || !asking || say.isNotBlank())
      val modifier = Modifier.fillMaxWidth().testTag("case-action-" + action.id)
      if (action.signs) {
        ApprovalGate { PrimaryButton(action.label, tap, modifier.confirms(), enabled = enabled) }
      } else {
        OutlineButton(action.label, tap, modifier, enabled = enabled)
      }
    }
  }
}

/**
 * One message on the thread: who wrote it and when, its text as kept, and its attachments by name only, or, while tafs cloud keeps
 * no names, how many there were, in the knock's words.
 */
@Composable
private fun CaseMessageCard(m: CaseMessage) {
  Panel(modifier = Modifier.testTag(if (m.incoming) "case-message-in" else "case-message-out")) {
    Text(m.name?.takeIf { it.isNotBlank() } ?: m.from, style = scaled(13, FontWeight.SemiBold, Theme.ink), maxLines = 1)
    m.text?.takeIf { it.isNotBlank() }?.let { SelectionContainer { Text(it, style = scaled(14, color = Theme.ink)) } }
    m.attachmentNames.forEach { Text(it, style = scaled(12, color = Theme.soft), maxLines = 1) }
    if (m.attachmentNames.isEmpty() && m.attachments > 0) {
      Text(Words.Door.Knock.attachments(m.attachments), style = scaled(12, color = Theme.soft), modifier = Modifier.testTag("case-attachments"))
    }
  }
}
