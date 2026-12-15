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
import bot.tafs.app.model.ToolKind
import bot.tafs.app.model.ToolKindRow
import bot.tafs.app.model.ToolKinds
import bot.tafs.app.model.Words

/**
 * What this taf may do, by kind (design/coach-tool-kinds.md §2), under Coach's drafted Card: reads, changes, can't be undone, deletes
 * and money, each with how it runs. A tool is marked ? guessed where KIFF's floor is below its class, and ✓ known only where KIFF
 * says review covers it; a tap on a mark says why, in KIFF's terms. Nothing here changes the Card: a kind is changed only on the
 * sheet that signs it. As the iPhone's `ToolKindsSection`.
 */
/** The change sheet's picks and its pick, from the app's root (AppModel.kindPicks). */
val LocalKindPicking = androidx.compose.runtime.compositionLocalOf { bot.tafs.app.model.KindPicking() }

@Composable
fun ToolKindsSection(
  rows: List<ToolKindRow>,
  app: String,
  /** The person's picks for this draft, by tool. */
  picks: Map<String, ToolKind> = emptyMap(),
  /** The change sheet's pick; null where nothing may be changed (signed, or the sheet's switch off). */
  onPick: ((String, ToolKind) -> Unit)? = null,
) {
  if (rows.isEmpty()) return
  // A tool KIFF doesn't know whose app marks it read-only starts open while it's unpicked and may still be picked: its why and its
  // choices show before any tap, with the drafted kind still chosen until the person picks. A tap closes it, as any open row.
  val startsOpen = rows.filter { onPick != null && it.notKnown && it.mayBeSaidToRead && !it.saidReads && it.choices.size > 1 && picks[it.action] == null }.map { it.action }
  var open by rememberSaveable(rows.joinToString { it.action }) { mutableStateOf(ArrayList(startsOpen)) }
  Column(Modifier.padding(top = 6.dp).testTag("approval.kinds"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
    Eyebrow(Words.Taf.App.whatItMayDo)
    // How many tools KIFF says it doesn't know, before the groups, as iOS draws it.
    rows.count { it.notKnown }.takeIf { it > 0 }?.let { n ->
      Text("? " + Words.MayDo.Kind.unknownCount(n), style = scaled(13, FontWeight.Medium, Theme.amberText), modifier = Modifier.testTag("kinds.unknownCount"))
    }
    // Grouped by the drafted kind: a tool the person says only reads stays where KIFF put it, with its mark, never under "Reads ·
    // always allowed" (it runs on its own only within the Card's count).
    ToolKinds.groups(rows).forEach { (kind, these) ->
      Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        // The group's rule is what KIFF serves for its calls (its gate), and for an access gate what the tool's other calls get.
        Text(ToolKinds.name(kind) + " · " + ToolKinds.rule(these.first()), style = scaled(13, FontWeight.SemiBold, Theme.ink),
          modifier = Modifier.testTag("kinds.rule." + kind.wire + "." + these.first().gate.name))
        ToolKinds.accessLines(these.first()).forEach { Text(it, style = scaled(12, color = Theme.soft)) }
        these.forEach { row ->
          val drafted = row
          // A tool already signed "only reads" (KIFF's mark) has nothing to pick or take back, and no why: it doesn't open.
          val changeable = onPick != null && drafted.choices.size > 1 && !drafted.saidReads
          val opens = !drafted.saidReads &&
            (changeable || row.sureness != ToolKindRow.Sureness.unmarked || drafted.notKnown || drafted.gateNotKnown)
          Row(
            Modifier.fillMaxWidth().heightIn(min = 36.dp)
              // A tap opens this row alone, as before; a row that started open closes when another opens.
              .then(if (opens) Modifier.tapping { open = ArrayList(if (row.action in open) open - row.action else listOf(row.action)) } else Modifier)
              .testTag("kinds.row." + row.action),
            horizontalArrangement = Arrangement.SpaceBetween,
          ) {
            Text(row.title, style = scaled(13, color = Theme.ink), modifier = Modifier.weight(1f))
            when {
              drafted.saidReads -> Text(Words.MayDo.Kind.youSaidReads, style = scaled(12, color = Theme.blue), modifier = Modifier.testTag("kinds.saidReads." + row.action))
              picks[row.action] == ToolKind.read && drafted.readFloor -> Text(Words.MayDo.Kind.youSaidReads, style = scaled(12, color = Theme.blue))
              picks[row.action] != null -> Text(Words.MayDo.Kind.youChanged, style = scaled(12, color = Theme.blue))
              drafted.notKnown || drafted.gateNotKnown -> Text("? " + Words.MayDo.Kind.unknown, style = scaled(12, color = Theme.amberText))
              row.sureness == ToolKindRow.Sureness.known -> Text("✓ " + Words.MayDo.Kind.known, style = scaled(12, color = Theme.ok))
              row.sureness == ToolKindRow.Sureness.guessed -> Text("? " + Words.MayDo.Kind.guessed, style = scaled(12, color = Theme.amberText))
              else -> Unit
            }
          }
          if (row.action in open && opens) {
            val why = when {
              // A tool KIFF doesn't know: why, by the gate KIFF serves for it (asks, closed, can't say yet, or none served).
              // "you can say so" only where this card offers the pick: a card that can't change just asks each time.
              drafted.notKnown || drafted.gateNotKnown -> ToolKinds.unknownWhy(drafted, app, offersReads = changeable)
              row.sureness == ToolKindRow.Sureness.known -> Words.MayDo.Kind.knownWhy(app)
              row.sureness == ToolKindRow.Sureness.guessed -> Words.MayDo.Kind.guessedWhy
              else -> null
            }
            why?.let { Text(it, style = scaled(12, color = Theme.soft)) }
            // The change sheet (§3): the kinds this row may take, from KIFF's floor up; a kind it may not take isn't drawn.
            if (changeable) {
              drafted.choices.forEach { k ->
                val label = if (k == ToolKind.read && drafted.mayBeSaidToRead) Words.MayDo.Kind.sayReads else ToolKinds.name(k)
                val chosen = (picks[row.action] ?: row.kind) == k
                Text(
                  (if (chosen) "● " else "○ ") + label,
                  style = scaled(13, if (chosen) FontWeight.SemiBold else FontWeight.Normal, Theme.ink),
                  modifier = Modifier.fillMaxWidth().heightIn(min = 40.dp).tapping { onPick?.invoke(row.action, k) }
                    .testTag("kinds.pick." + row.action + "." + k.wire),
                )
              }
            }
          }
        }
      }
    }
    // What a pick lowers is said before the fingerprint, in the person's words: it's part of what they sign.
    ToolKinds.lowered(rows, picks).filter { (r, k) -> k == ToolKind.read && r.readFloor }.forEach { (r, _) ->
      Text(Words.MayDo.Kind.youSayReads(r.title), style = scaled(13, FontWeight.Medium, Theme.ink), modifier = Modifier.testTag("kinds.said." + r.action))
    }
  }
}
