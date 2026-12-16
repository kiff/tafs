package bot.tafs.app.views

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import bot.tafs.app.design.Eyebrow
import bot.tafs.app.design.Panel
import bot.tafs.app.design.Text
import bot.tafs.app.design.Theme
import bot.tafs.app.design.scaled
import bot.tafs.app.design.tapping
import bot.tafs.app.kiff.ActivitySection
import bot.tafs.app.kiff.KiffMapping
import bot.tafs.app.kiff.SectionEntry
import bot.tafs.app.kiff.SectionOpen
import bot.tafs.app.kiff.SectionRead
import bot.tafs.app.model.Taf
import bot.tafs.app.model.Words
import kotlinx.coroutines.launch

/** A section of the record, by its kind ("record-section-cases"). */
const val RECORD_SECTION = "record-section-"

/** A row of the record, by its id. */
const val RECORD_ROW = "record-row-"

/** A case's one link to where it's answered ("Answer in Refunds's chat"), by its row's id. */
const val RECORD_LINK = "record-link-"

/** A row's state, as a chip in tafs cloud's words. */
const val RECORD_STATE = "record-state"

/** More, under a section that has more rows than it has shown. */
const val RECORD_MORE = "record-more-"

/**
 * Activity as the record (the support taf's frames, frame 5): its served sections, cases then senders the door doesn't know,
 * each under its own title and grouped by the served day, 20 rows a page with More for the next. No buttons: a row opens its
 * case or its door, and a case waiting on the person carries the one link to where it's answered. Every word is tafs cloud's;
 * the app only lays them out. Where tafs cloud serves no sections yet, [fallback] draws the case list as it's served today.
 */
@Composable
internal fun RecordSections(
  taf: Taf,
  load: suspend (String, String, String?) -> SectionRead,
  open: (SectionOpen) -> Unit,
  openChat: () -> Unit,
  fallback: @Composable () -> Unit,
) {
  val scope = rememberCoroutineScope()
  var pages by remember(taf.id) { mutableStateOf<Map<String, List<ActivitySection>>>(emptyMap()) }
  var unserved by remember(taf.id) { mutableStateOf(false) }
  var error by remember(taf.id) { mutableStateOf<String?>(null) }
  suspend fun first() {
    error = null
    val read = ActivitySection.KINDS.map { it to load(taf.id, it, null) }
    read.firstNotNullOfOrNull { it.second.error }?.let { error = it; return }
    // Sections come together or not at all: one tafs cloud doesn't serve yet leaves the case list as it's drawn today.
    if (read.any { it.second.section == null }) { unserved = true; return }
    unserved = false
    pages = read.associate { (kind, r) -> kind to listOf(r.section!!) }
  }
  LaunchedEffect(taf.id, taf.cloudId) { first() }
  if (unserved) { fallback(); return }
  Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
    error?.let { words ->
      Text(words, style = scaled(13, color = Theme.no))
      TextButton({ scope.launch { first() } }) { Text(Words.Common.tryAgain, color = Theme.amberText) }
    }
    ActivitySection.KINDS.forEach { kind ->
      val shown = pages[kind].orEmpty()
      val entries = shown.flatMap { it.entries }
      if (entries.isNotEmpty()) {
        Column(Modifier.testTag(RECORD_SECTION + kind), verticalArrangement = Arrangement.spacedBy(8.dp)) {
          Eyebrow(shown.first().title)
          var day: String? = null
          entries.forEach { entry ->
            if (entry.dayTitle.isNotBlank() && entry.dayTitle != day) {
              day = entry.dayTitle
              Text(entry.dayTitle, style = scaled(12, FontWeight.SemiBold, Theme.dim))
            }
            RecordRow(entry, { entry.open?.let(open) }, openChat)
          }
          shown.last().next?.let { cursor ->
            TextButton({
              scope.launch {
                val more = load(taf.id, kind, cursor)
                more.section?.let { page -> pages = pages + (kind to pages[kind].orEmpty() + page) }
                more.error?.let { error = it }
              }
            }, Modifier.testTag(RECORD_MORE + kind)) { Text(Words.Common.more, color = Theme.amberText) }
          }
        }
      }
    }
  }
}

/** One row of the record: what happened, when, and where its answer is; a tap opens its case or its door. */
@Composable
internal fun RecordRow(entry: SectionEntry, open: () -> Unit, openChat: () -> Unit) {
  Panel(Modifier.testTag(RECORD_ROW + entry.id).tapping(onClick = open)) {
    Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
      Text(KiffMapping.visible(entry.title), style = scaled(15, FontWeight.SemiBold, Theme.ink), maxLines = 2, modifier = Modifier.weight(1f))
      if (entry.time.isNotBlank()) Text(entry.time, style = scaled(12, color = Theme.dim))
    }
    entry.subject?.trim()?.takeIf { it.isNotEmpty() && it != entry.title }?.let {
      Text(KiffMapping.visible(it), style = scaled(13, color = Theme.soft), maxLines = 2)
    }
    // Its state as a chip, in tafs cloud's words (a row's `line`), then where it came from (`source_line`).
    entry.line?.trim()?.takeIf { it.isNotEmpty() }?.let {
      Text(
        KiffMapping.visible(it), style = scaled(12, FontWeight.SemiBold, Theme.soft),
        modifier = Modifier.clip(RoundedCornerShape(50)).background(Theme.soft.copy(alpha = 0.12f)).padding(horizontal = 7.dp, vertical = 2.dp).testTag(RECORD_STATE),
      )
    }
    entry.sourceLine?.trim()?.takeIf { it.isNotEmpty() }?.let { Text(KiffMapping.visible(it), style = scaled(13, color = Theme.dim)) }
    entry.link?.trim()?.takeIf { it.isNotEmpty() }?.let {
      Text(it, style = scaled(13, FontWeight.SemiBold, Theme.amberText), modifier = Modifier.testTag(RECORD_LINK + entry.id).tapping(onClick = openChat))
    }
  }
}
