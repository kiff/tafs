package bot.tafs.app.views

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import bot.tafs.app.design.Eyebrow
import bot.tafs.app.design.Text
import bot.tafs.app.design.Theme
import bot.tafs.app.design.scaled
import bot.tafs.app.design.tapping
import bot.tafs.app.model.ToolKindRow
import bot.tafs.app.model.ToolKinds
import bot.tafs.app.model.Words

/**
 * What this taf may do, by kind (design/coach-tool-kinds.md §2), under Coach's drafted Card: reads, changes, can't be undone, deletes
 * and money, each with how it runs. A tool is marked ? guessed where KIFF's floor is below its class, and ✓ known only where KIFF
 * says review covers it; a tap on a mark says why, in KIFF's terms. Nothing here changes the Card: a kind is changed only on the
 * sheet that signs it. As the iPhone's `ToolKindsSection`.
 */
@Composable
fun ToolKindsSection(rows: List<ToolKindRow>, app: String) {
  if (rows.isEmpty()) return
  var explained by rememberSaveable { mutableStateOf<String?>(null) }
  Column(Modifier.padding(top = 6.dp).testTag("approval.kinds"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
    Eyebrow(Words.Taf.App.whatItMayDo)
    ToolKinds.groups(rows).forEach { (kind, these) ->
      Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(ToolKinds.name(kind) + " · " + ToolKinds.rule(kind), style = scaled(13, FontWeight.SemiBold, Theme.ink))
        these.forEach { row ->
          val marked = row.sureness != ToolKindRow.Sureness.unmarked
          Row(
            Modifier.fillMaxWidth().heightIn(min = 36.dp)
              .then(if (marked) Modifier.tapping { explained = if (explained == row.action) null else row.action } else Modifier)
              .testTag("kinds.row." + row.action),
            horizontalArrangement = Arrangement.SpaceBetween,
          ) {
            Text(row.title, style = scaled(13, color = Theme.ink), modifier = Modifier.weight(1f))
            when (row.sureness) {
              ToolKindRow.Sureness.known -> Text("✓ " + Words.MayDo.Kind.known, style = scaled(12, color = Theme.ok))
              ToolKindRow.Sureness.guessed -> Text("? " + Words.MayDo.Kind.guessed, style = scaled(12, color = Theme.amberText))
              ToolKindRow.Sureness.unmarked -> Unit
            }
          }
          if (explained == row.action && marked) {
            Text(
              if (row.sureness == ToolKindRow.Sureness.known) Words.MayDo.Kind.knownWhy(app) else Words.MayDo.Kind.guessedWhy,
              style = scaled(12, color = Theme.soft),
            )
          }
        }
      }
    }
  }
}
