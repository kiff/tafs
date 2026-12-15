package bot.tafs.app.views

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import bot.tafs.app.design.Text
import bot.tafs.app.design.Theme
import bot.tafs.app.design.scaled
import bot.tafs.app.design.tapping
import bot.tafs.app.model.Handling
import bot.tafs.app.model.Words
import kotlinx.coroutines.launch

/** Each taf's running list as its latest thread read served it, and how a case's row opens its case. */
class HandlingDraw(
  val lists: Map<String, Handling> = emptyMap(),
  val openCase: suspend (tafId: String, caseId: String) -> Unit = { _, _ -> },
)

val LocalHandling = compositionLocalOf { HandlingDraw() }

/**
 * The taf's running list above its chat (docs/chat.md, "What I'm handling"), drawn only when tafs cloud serves it: a heading, each
 * row's state in tafs cloud's own words, what names it in the account's words ("From email", "A scheduled run"), when it last
 * moved, and how many more. A case's row opens the case; a run's row opens nothing here. Capped in height and scrolled on its own,
 * so the thread stays in view. As the Mac's `HandlingBlock`.
 */
@Composable
fun HandlingBlock(tafId: String, modifier: Modifier = Modifier) {
  val draw = LocalHandling.current
  val list = draw.lists[tafId]?.takeIf { !it.isEmpty } ?: return
  val scope = rememberCoroutineScope()
  Column(
    modifier.widthIn(max = bot.tafs.app.design.PageWidth.Reading).fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp)
      .clip(RoundedCornerShape(12.dp)).background(Theme.ink.copy(alpha = 0.04f)).padding(12.dp)
      .heightIn(max = 220.dp).verticalScroll(rememberScrollState()).testTag("handling"),
    verticalArrangement = Arrangement.spacedBy(6.dp),
  ) {
    Text(Words.Chat.Handling.title, style = scaled(13, FontWeight.SemiBold, Theme.ink), modifier = Modifier.semantics { heading() })
    list.rows.forEach { row ->
      val open = if (row.kind == Handling.Kind.case) Modifier.tapping { scope.launch { draw.openCase(tafId, row.item) } } else Modifier
      Row(
        Modifier.fillMaxWidth().then(open).testTag("handling.row." + row.item),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
      ) {
        val tone = if (row.state == Handling.State.waitingOnYou) Theme.amberText else Theme.dim
        Text(
          row.line, style = scaled(11, FontWeight.SemiBold, tone),
          modifier = Modifier.clip(RoundedCornerShape(50)).background(tone.copy(alpha = 0.12f)).padding(horizontal = 7.dp, vertical = 2.dp),
        )
        Handling.name(row)?.let {
          Text(it, style = scaled(13, color = Theme.ink), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        } ?: androidx.compose.foundation.layout.Spacer(Modifier.weight(1f))
        row.since?.let { runCatching { java.time.Instant.parse(it) }.getOrNull() }?.let {
          Text(bot.tafs.app.model.endsWords(it), style = scaled(11, color = Theme.dim))
        }
      }
    }
    if (list.more > 0) Text(Words.Chat.Handling.more(list.more), style = scaled(12, color = Theme.dim), modifier = Modifier.testTag("handling.more"))
  }
}
