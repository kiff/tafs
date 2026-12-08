package bot.tafs.app.views

import android.graphics.BitmapFactory
import androidx.compose.foundation.Image
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import bot.tafs.app.design.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import bot.tafs.app.app.Mode
import bot.tafs.app.design.OutlineButton
import bot.tafs.app.design.Theme
import bot.tafs.app.design.scaled
import bot.tafs.app.drive.DriveSheet
import bot.tafs.app.kiff.RunWatchFrame
import bot.tafs.app.model.ErrorWords
import bot.tafs.app.model.Words
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay

/**
 * Watching a run (Coach step 4b), as iOS's `RunWatch`: offered only while [ON], only for a connection in planque's hosted
 * browser, only on KIFF, and only to whoever manages the taf (planque refuses anyone else). On from Android 182, on the owner's
 * yes (iPhone and iPad follow); planque's own switch (`PLANQUE_WATCH`) still decides whether a link is given, and a refused one
 * is said in planque's words.
 */
object RunWatch {
  const val ON = true

  fun offered(way: String?, mode: Mode, manages: Boolean, on: Boolean = ON): Boolean = on && way == "cloud" && mode == Mode.kiff && manages

  /** How often the sheet asks for the latest picture, in milliseconds. */
  const val EVERY_MS = 1500L

  /** Polls that may fail in a row before the sheet says so. */
  const val FAILURES_SHOWN = 3
}

/** What the watch sheet asks of the model: a link for a grant, and one poll of it. */
class RunWatchActions(
  val start: suspend (String) -> String,
  val frame: suspend (String) -> RunWatchFrame,
)

private sealed interface WatchPhase {
  data object Starting : WatchPhase
  data class Watching(val frame: RunWatchFrame?) : WatchPhase
  data object Ended : WatchPhase
  data class Failed(val why: String) : WatchPhase
}

/**
 * A taf's run in planque's hosted browser, as it goes (iOS's `RunWatchView`): the page its latest step ended on, refreshed
 * while the sheet is open, with the step under it in planque's words. View only: nothing here acts on the page. Every
 * password, card and code field and every other site's frame is covered, a page that takes a payment is never shown, and
 * nothing is kept, here or at planque. Opened from a hosted connection on the taf's page.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun RunWatchSheet(grant: String, actions: RunWatchActions, onClose: () -> Unit) {
  // The watched page is the person's signed-in page, covered fields and all: never in the recents screen's snapshot, a
  // screenshot or a shared screen, since nothing of it is kept. Secure on the activity, and on the sheet's own window below,
  // for as long as the sheet is open (as Chrome's pairing code, ChromesView).
  val activity = androidx.compose.ui.platform.LocalContext.current as? android.app.Activity
  androidx.compose.runtime.DisposableEffect(activity) {
    activity?.window?.addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE)
    onDispose { activity?.window?.clearFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE) }
  }
  var phase by remember { mutableStateOf<WatchPhase>(WatchPhase.Starting) }
  // Bumped by Watch again or Try again, which restarts the poll with a new link.
  var round by remember { mutableIntStateOf(0) }
  LaunchedEffect(grant, round) {
    phase = WatchPhase.Starting
    val link = try {
      actions.start(grant)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      phase = WatchPhase.Failed(ErrorWords.of(e))
      return@LaunchedEffect
    }
    phase = WatchPhase.Watching(null)
    var failures = 0
    while (true) {
      try {
        val frame = actions.frame(link)
        failures = 0
        if (frame == RunWatchFrame.Ended) {
          phase = WatchPhase.Ended
          return@LaunchedEffect
        }
        phase = WatchPhase.Watching(frame)
      } catch (e: CancellationException) {
        throw e
      } catch (e: Exception) {
        // A failed poll in between keeps the last picture; enough in a row says so.
        if (++failures >= RunWatch.FAILURES_SHOWN) {
          phase = WatchPhase.Failed(ErrorWords.of(e))
          return@LaunchedEffect
        }
      }
      delay(RunWatch.EVERY_MS)
    }
  }
  DriveSheet(onDismissRequest = onClose, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = Theme.background, secure = true) {
    Column(
      Modifier.fillMaxWidth().navigationBarsPadding().verticalScroll(rememberScrollState()).padding(16.dp).testTag(RUN_WATCH_SHEET),
      verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
      Text(Words.WatchRun.title, style = scaled(22, FontWeight.Bold, Theme.ink, display = true))
      when (val p = phase) {
        WatchPhase.Starting, is WatchPhase.Watching -> when (val f = (p as? WatchPhase.Watching)?.frame) {
          null -> CircularProgressIndicator(Modifier.align(Alignment.CenterHorizontally).padding(vertical = 60.dp), color = Theme.amber)
          is RunWatchFrame.Picture -> {
            val bitmap = remember(f) { BitmapFactory.decodeByteArray(f.jpeg, 0, f.jpeg.size)?.asImageBitmap() }
            bitmap?.let {
              Image(
                it, contentDescription = null, contentScale = ContentScale.FillWidth,
                modifier = Modifier.fillMaxWidth().border(1.dp, Theme.dim.copy(alpha = 0.3f), RoundedCornerShape(6.dp))
                  .semantics { contentDescription = f.step }.testTag(RUN_WATCH_PICTURE),
              )
            }
            StepLine(f.step, f.at)
          }
          is RunWatchFrame.Held -> {
            Text(if (f.why == "look_payment") Words.WatchRun.payment else Words.WatchRun.held, style = scaled(15, color = Theme.ink), modifier = Modifier.testTag(RUN_WATCH_HELD))
            f.step?.let { StepLine(it, null) }
          }
          RunWatchFrame.Idle -> Text(Words.WatchRun.idle, style = scaled(15, color = Theme.dim), modifier = Modifier.testTag(RUN_WATCH_IDLE))
          RunWatchFrame.Ended -> Unit
        }
        WatchPhase.Ended -> {
          Text(Words.WatchRun.ended, style = scaled(15, color = Theme.dim))
          OutlineButton(Words.WatchRun.again, { round++ }, Modifier.fillMaxWidth().testTag(RUN_WATCH_AGAIN))
        }
        is WatchPhase.Failed -> {
          Text(p.why, style = scaled(15, color = Theme.no))
          OutlineButton(Words.Common.tryAgain, { round++ }, Modifier.fillMaxWidth())
        }
      }
      Text(Words.WatchRun.covered, style = scaled(13, color = Theme.dim))
      OutlineButton(Words.Common.done, onClose, Modifier.fillMaxWidth().heightIn(min = 44.dp))
    }
  }
}

@Composable
private fun StepLine(step: String, at: java.time.Instant?) {
  Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
    if (step.isNotEmpty()) Text(step, style = scaled(14, FontWeight.SemiBold, Theme.ink), modifier = Modifier.testTag(RUN_WATCH_STEP))
    at?.let { Text(bot.tafs.app.model.shortTime(it), style = scaled(13, color = Theme.dim)) }
  }
}

const val RUN_WATCH_SHEET = "watch_run.sheet"
const val RUN_WATCH_PICTURE = "watch_run.picture"
const val RUN_WATCH_HELD = "watch_run.held"
const val RUN_WATCH_IDLE = "watch_run.idle"
const val RUN_WATCH_STEP = "watch_run.step"
const val RUN_WATCH_AGAIN = "watch_run.again"
