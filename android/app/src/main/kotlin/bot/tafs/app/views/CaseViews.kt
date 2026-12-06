package bot.tafs.app.views

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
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
import bot.tafs.app.model.DoorWords
import bot.tafs.app.model.Words
import kotlinx.coroutines.launch

/**
 * One row of a taf's mail threads on Activity: who wrote, the subject, and where it stands, all as tafs cloud sends them. A
 * thread waiting on the owner is drawn with the amber edge every "needs you" has; a tap opens [CaseThread].
 */
@Composable
fun CaseRowCard(row: CaseRow, open: () -> Unit) {
  Panel(stroke = if (row.waitsOnYou) Theme.amber.copy(alpha = 0.45f) else Theme.line, modifier = Modifier.testTag("case-" + row.id).tapping(onClick = open)) {
    Text(row.who, style = scaled(14, FontWeight.SemiBold, Theme.ink), maxLines = 1)
    row.subject?.takeIf { it.isNotBlank() }?.let { Text(it, style = scaled(13, color = Theme.soft), maxLines = 1) }
  }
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
