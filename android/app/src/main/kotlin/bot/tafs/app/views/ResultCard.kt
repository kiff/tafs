package bot.tafs.app.views

import android.speech.tts.TextToSpeech
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.HorizontalDivider
import bot.tafs.app.design.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import bot.tafs.app.design.Eyebrow
import bot.tafs.app.design.Panel
import bot.tafs.app.design.Theme
import bot.tafs.app.design.scaled
import bot.tafs.app.design.tapping
import bot.tafs.app.kiff.RunResult
import bot.tafs.app.kiff.TafResult
import bot.tafs.app.model.Words
import java.util.Locale
import kotlinx.coroutines.launch

/** Each taf chat's run result cards, by the taf's id (the app provides them; none in a preview or a test that gives none). */
val LocalChatResults = compositionLocalOf<Map<String, List<RunResult>>> { emptyMap() }

/** What reads a card aloud: none where the phone has no voice for the app's language, and the card then shows no ▶. */
val LocalReadAloud = compositionLocalOf<ReadAloud?> { null }

internal const val RESULT_READ = "result-read"
internal const val RESULT_MORE = "result-more"
internal const val RESULT_COUNTED = "result-counted"
internal const val RESULT_OPEN_FILE = "result-open-file"

/**
 * Reads a card's words aloud with Android's own voice, in the app's language. Nothing read is acted on. A new ask stops what
 * was being read; [stop] stops it.
 */
class ReadAloud(private val say: (List<String>) -> Unit, private val hush: () -> Unit) {
  fun read(lines: List<String>) = say(lines.filter { it.isNotBlank() })
  fun stop() = hush()
}

/** Android's TextToSpeech as [ReadAloud], or none while it starts and when it has no voice for [locale]. */
@Composable
fun rememberReadAloud(locale: Locale): ReadAloud? {
  val context = LocalContext.current
  var ready by remember { mutableStateOf<ReadAloud?>(null) }
  DisposableEffect(locale) {
    // The engine answers its start later, on the main thread; it's read from here then, never before it exists.
    val holder = arrayOfNulls<TextToSpeech>(1)
    val tts = TextToSpeech(context.applicationContext) { status ->
      val engine = holder[0] ?: return@TextToSpeech
      val voiced = status == TextToSpeech.SUCCESS && engine.setLanguage(locale) >= TextToSpeech.LANG_AVAILABLE
      ready = if (!voiced) null else ReadAloud(
        say = { lines ->
          engine.stop()
          lines.forEachIndexed { i, line -> engine.speak(line, if (i == 0) TextToSpeech.QUEUE_FLUSH else TextToSpeech.QUEUE_ADD, null, "result-$i") }
        },
        hush = { engine.stop() },
      )
    }
    holder[0] = tts
    onDispose { ready = null; tts.stop(); tts.shutdown() }
  }
  return ready
}

/**
 * A run's result in the taf's chat (docs/chat.md, "A run's result"): where it came from, then
 * the card by kind. Every word is drawn as plain text: no link is made, no markup drawn, nothing it names loaded. The only
 * thing it opens is the file tafs cloud made from a long result, through Files.
 */
@Composable
fun ResultCard(item: RunResult, voice: ReadAloud? = LocalReadAloud.current) {
  // A done run that brought back nothing draws nothing: never an empty card.
  if (item.empty) return
  val result = item.result
  Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
    if (item.from.isNotEmpty()) Text(item.from, style = scaled(12, color = Theme.dim))
    Panel {
      Row(verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.weight(1f)) { eyebrow(result)?.let { Eyebrow(it) } }
        // ▶ reads what the taf said first (then a list's items, or where a file is); not while it's working, never with no voice.
        if (result != null && voice != null && item.readsAloud) {
          Text(
            "▶",
            style = scaled(18, FontWeight.SemiBold, Theme.amberText),
            modifier = Modifier.sizeIn(minWidth = 48.dp, minHeight = 48.dp).testTag(RESULT_READ)
              .semantics { contentDescription = Words.Result.readAloud }
              .tapping { voice.read(spoken(result) + listOfNotNull(item.counted)) }
              .padding(12.dp),
          )
        }
      }
      result?.let { Text(it.title, style = scaled(16, FontWeight.SemiBold, Theme.ink)) }
      when {
        item.state == RunResult.State.working -> Text(Words.Result.reading, style = scaled(14, color = Theme.dim))
        item.state == RunResult.State.waiting && result == null ->
          Text(if (item.waitsOnApp) Words.Taf.State.waiting else Words.Chat.waitingForYou, style = scaled(14, color = Theme.dim))
        result != null -> Body(result)
        item.answer != null -> Text(item.answer + if (item.answerCut) "…" else "", style = scaled(15, color = Theme.ink))
        item.state == RunResult.State.stopped -> Text(Words.Coach.stoppedPartWayBeforeFinished, style = scaled(14, color = Theme.dim))
      }
      // "Want more?" reads what the taf wrote past its first line, only when it wrote more.
      if (result?.more != null && voice != null && item.readsAloud) {
        Text(
          Words.Result.wantMore,
          style = scaled(14, FontWeight.SemiBold, Theme.amberText),
          modifier = Modifier.sizeIn(minHeight = 48.dp).testTag(RESULT_MORE).tapping { voice.read(listOf(result.more)) }
            .padding(vertical = 12.dp),
        )
      }
    }
    // The record's count, in tafs cloud's words, under the card and never inside the taf's: a total the taf got wrong never reads
    // as the run's (docs/api.md, "A run's result").
    item.counted?.let { Text(it, style = scaled(13, color = Theme.dim), modifier = Modifier.testTag(RESULT_COUNTED)) }
  }
}

/**
 * What ▶ reads, as every app reads it: the taf's short line, never the title; then a list's items one by one, or for a file where
 * it is. A table is its short line alone, never cell by cell.
 */
internal fun spoken(result: TafResult): List<String> = when (result.kind) {
  TafResult.Kind.list -> listOf(result.short) + result.items
  TafResult.Kind.file -> listOf(result.short, Words.Result.inChatAsFile)
  else -> listOf(result.short)
}

private fun eyebrow(result: TafResult?): String? = when (result?.kind) {
  TafResult.Kind.summary -> Words.Result.Kind.summary
  TafResult.Kind.list -> Words.Result.Kind.list + " · " + Words.Result.items(result.items.size)
  TafResult.Kind.table -> Words.Result.Kind.table + " · " + Words.Result.rows(result.rows.size)
  TafResult.Kind.file -> Words.Result.Kind.file
  // A kind this app doesn't know, or no result yet: no kind is named.
  TafResult.Kind.other, null -> null
}

@Composable
private fun Body(result: TafResult) {
  when (result.kind) {
    TafResult.Kind.summary -> {
      result.text?.let { Text(it, style = scaled(15, color = Theme.ink)) }
      if (result.fields.isNotEmpty()) {
        if (result.text != null) HorizontalDivider(Modifier.padding(vertical = 4.dp), color = Theme.line)
        result.fields.forEach { (label, value) ->
          Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(label, style = scaled(13, color = Theme.dim), modifier = Modifier.width(96.dp))
            Text(value, style = scaled(14, color = Theme.ink), modifier = Modifier.weight(1f))
          }
        }
      }
    }
    TafResult.Kind.list -> result.items.forEachIndexed { i, line ->
      Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(bot.tafs.app.model.Res.number(i + 1), style = scaled(14, FontWeight.SemiBold, Theme.dim))
        Text(line, style = scaled(15, color = Theme.ink), modifier = Modifier.weight(1f))
      }
    }
    TafResult.Kind.table -> Box(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState())) {
      Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        TableRow(result.columns, header = true)
        result.rows.forEach { TableRow(it, header = false) }
      }
    }
    TafResult.Kind.file -> {
      Text(result.short, style = scaled(15, color = Theme.ink))
      result.file?.let { file -> FileRow(file) }
    }
    TafResult.Kind.other -> Text(result.short, style = scaled(15, color = Theme.ink))
  }
}

@Composable
private fun TableRow(cells: List<String>, header: Boolean) {
  Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
    cells.forEach { cell ->
      Text(cell, style = scaled(14, if (header) FontWeight.SemiBold else FontWeight.Normal, if (header) Theme.dim else Theme.ink), modifier = Modifier.width(120.dp))
    }
  }
}

@Composable
private fun FileRow(file: bot.tafs.app.kiff.ResultFile) {
  val files = LocalFiles.current
  val scope = rememberCoroutineScope()
  Row(verticalAlignment = Alignment.CenterVertically) {
    Text(file.name, style = scaled(14, color = Theme.soft), modifier = Modifier.weight(1f))
    // Opens the file tafs cloud made, in Files' own sheet (its preview, Save and Share): the only thing a card opens.
    if (files != null) {
      Spacer(Modifier.width(12.dp))
      Text(
        Words.Setup.open,
        style = scaled(14, FontWeight.SemiBold, Theme.amberText),
        modifier = Modifier.sizeIn(minHeight = 48.dp).testTag(RESULT_OPEN_FILE).tapping { scope.launch { files.open(file.id) } }
          .padding(vertical = 12.dp),
      )
    }
  }
}
