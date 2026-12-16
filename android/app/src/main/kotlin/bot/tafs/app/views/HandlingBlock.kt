package bot.tafs.app.views

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.DialogProperties
import bot.tafs.app.app.AppModel
import bot.tafs.app.design.Caret
import bot.tafs.app.design.Directions
import bot.tafs.app.design.Text
import bot.tafs.app.design.Theme
import bot.tafs.app.design.scaled
import bot.tafs.app.design.tapping
import bot.tafs.app.model.Handling
import bot.tafs.app.model.HandlingPage
import bot.tafs.app.model.Words
import kotlinx.coroutines.launch

/**
 * The running list as the chat draws it: each taf's one line as its latest thread read
 * served it, the full page while it's open, and what a row opens. Every word is tafs cloud's; the app works out no group or date.
 */
data class HandlingDraw(
  val counts: Map<String, HandlingPage.Count> = emptyMap(),
  val pages: Map<String, AppModel.HandlingPages> = emptyMap(),
  /** The taf's cloud id, which a row's target must name, by the app's taf id. */
  val cloudId: (tafId: String) -> String? = { null },
  val open: suspend (tafId: String) -> Unit = {},
  val more: suspend (tafId: String) -> Unit = {},
  val close: (tafId: String) -> Unit = {},
  /**
   * A case's row: the taf's Activity with that case open. Not suspending: the page closes and the chat under it gives way to
   * Activity, so whoever provides this launches the read on a scope that outlives both.
   */
  val openCase: (tafId: String, caseId: String) -> Unit = { _, _ -> },
  /** A run's row: the taf's Activity at that run, launched the same way. */
  val openRun: (tafId: String, run: String) -> Unit = { _, _ -> },
  /** A run waiting on the person: Needs you, where its answer is (the held call's id, when tafs cloud names one). */
  val openNeedsYou: (tafId: String, hold: String?) -> Unit = { _, _ -> },
)

val LocalHandling = compositionLocalOf { HandlingDraw() }

/**
 * The taf's running list in its chat: one line in tafs cloud's words ("Handling 11 · 2 need you"), drawn only while something is
 * open, at least 48 dp tall; a tap opens the full page. Never in Coach's chat (the caller's rule).
 */
@Composable
fun HandlingBlock(tafId: String, modifier: Modifier = Modifier) {
  val draw = LocalHandling.current
  val count = draw.counts[tafId] ?: return
  val line = count.line ?: return
  val scope = rememberCoroutineScope()
  val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
  var open by rememberSaveable(tafId) { mutableStateOf(false) }
  Row(
    modifier.widthIn(max = bot.tafs.app.design.PageWidth.Reading).fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp)
      .clip(RoundedCornerShape(12.dp)).background(Theme.ink.copy(alpha = 0.04f)).heightIn(min = 48.dp)
      .tapping { open = true; scope.launch { draw.open(tafId) } }.padding(horizontal = 12.dp).testTag(HANDLING_LINE),
    verticalAlignment = Alignment.CenterVertically,
  ) {
    Text(line, style = scaled(14, FontWeight.SemiBold, if (count.needYou > 0) Theme.amberText else Theme.ink), modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
    Caret(Directions.forward(rtl), style = scaled(15, color = Theme.dim))
  }
  if (open) HandlingPageSheet(tafId) { open = false; draw.close(tafId) }
}

/**
 * The full page, covering the screen as Coach's sheet does: Back (the app's own arrow, pointing left in every
 * language) and the title, tafs cloud's groups in their order with their titles, each row its state's words, what names it and
 * a chevron, and the next page read as the end nears. The system back closes it, and the chat under it doesn't move.
 */
@Composable
internal fun HandlingPageSheet(tafId: String, onClose: () -> Unit) {
  val draw = LocalHandling.current
  val state = draw.pages[tafId]
  val page = state?.page
  val scope = rememberCoroutineScope()
  val list = rememberLazyListState()
  bot.tafs.app.drive.DriveDialog(onDismissRequest = onClose, properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
    BackHandler(onBack = onClose)
    Column(Modifier.fillMaxSize().background(Theme.background).statusBarsPadding().navigationBarsPadding().testTag(HANDLING_PAGE)) {
      Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(
          Modifier.heightIn(min = 48.dp).tapping(onClick = onClose).padding(14.dp).semantics { contentDescription = Words.Common.back }.testTag(HANDLING_BACK),
        ) { androidx.compose.material3.Icon(painterResource(bot.tafs.app.R.drawable.ic_back), contentDescription = null, tint = Theme.ink, modifier = Modifier.size(20.dp)) }
        Text(Words.Chat.Handling.title, style = scaled(17, FontWeight.SemiBold, Theme.ink), modifier = Modifier.semantics { heading() })
      }
      LazyColumn(Modifier.fillMaxSize(), state = list) {
        page?.groups.orEmpty().forEach { group ->
          item(key = "g|" + group.group) {
            Text(
              group.title, style = scaled(13, FontWeight.SemiBold, Theme.dim),
              modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 16.dp, bottom = 4.dp).semantics { heading() },
            )
          }
          items(group.items, key = { "i|" + it.row.item }) { item -> HandlingRow(tafId, item, draw, onClose) }
        }
        if (state?.loading == true) item(key = "loading") {
          Text(Words.Common.loading, style = scaled(13, color = Theme.dim), modifier = Modifier.padding(16.dp))
        }
        // Why a read failed, with Try again: the head read again when none was, else the next page (the end's read won't fire
        // again by itself, since nothing it watches has moved).
        state?.error?.let { why ->
          item(key = "error") {
            Column(Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
              Text(why, style = scaled(13, color = Theme.no))
              androidx.compose.material3.TextButton(
                { scope.launch { if (state.pages.isEmpty()) draw.open(tafId) else draw.more(tafId) } },
                Modifier.heightIn(min = 48.dp).testTag(HANDLING_RETRY),
              ) { Text(Words.Common.tryAgain, color = Theme.amberText) }
            }
          }
        }
      }
    }
    // The next page as the last rows come into view: one read at a time (the model refuses another while one is under way).
    val nearEnd by remember { derivedStateOf { list.layoutInfo.visibleItemsInfo.lastOrNull()?.index?.let { it >= list.layoutInfo.totalItemsCount - 3 } == true } }
    LaunchedEffect(nearEnd, page?.next) { if (nearEnd && page?.next != null) draw.more(tafId) }
  }
}

@Composable
private fun HandlingRow(tafId: String, item: HandlingPage.Item, draw: HandlingDraw, onClose: () -> Unit) {
  val row = item.row
  val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
  // A row opens only what names this taf: anything else, or a target this build doesn't know, opens nothing and has no chevron.
  val target = item.open?.takeIf { o -> draw.cloudId(tafId)?.let { id -> handlingTaf(o) == id } == true }
  // The page closes, and what a row opens is drawn on the taf's Activity, under it, or is Needs you. Its read isn't this page's:
  // the provider runs it where closing the page (or leaving the chat) can't cancel it.
  val tap = target?.let { o -> Modifier.tapping {
    onClose()
    when (o) {
      is HandlingPage.Open.Case -> draw.openCase(tafId, o.case)
      is HandlingPage.Open.Activity -> draw.openRun(tafId, o.run)
      is HandlingPage.Open.NeedsYou -> draw.openNeedsYou(tafId, o.hold)
    }
  } } ?: Modifier
  Row(
    Modifier.fillMaxWidth().heightIn(min = 48.dp).then(tap).padding(horizontal = 16.dp, vertical = 6.dp).testTag(HANDLING_ROW + row.item),
    horizontalArrangement = Arrangement.spacedBy(10.dp),
    verticalAlignment = Alignment.CenterVertically,
  ) {
    // The support frames' row (design/kiff-support-mockup, frame 2): its title (the served handle, else its door or run words),
    // one grey line under it (the door) when the handle took the title, and its state as a pill at the end, all as served.
    val title = item.handle ?: Handling.name(row) ?: row.line
    Column(Modifier.weight(1f)) {
      Text(title, style = scaled(15, FontWeight.SemiBold, Theme.ink), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.testTag(HANDLING_TITLE))
      item.handle?.let { Handling.name(row) }?.let { Text(it, style = scaled(13, color = Theme.dim), maxLines = 1, overflow = TextOverflow.Ellipsis) }
    }
    val tone = if (row.state == Handling.State.waitingOnYou) Theme.amberText else Theme.dim
    Text(
      row.line, style = scaled(11, FontWeight.SemiBold, tone),
      modifier = Modifier.clip(RoundedCornerShape(50)).background(tone.copy(alpha = 0.12f)).padding(horizontal = 7.dp, vertical = 2.dp).testTag(HANDLING_PILL),
    )
    if (target != null) Caret(Directions.forward(rtl), style = scaled(15, color = Theme.dim))
  }
}

/** The taf a row's target names. */
internal fun handlingTaf(o: HandlingPage.Open): String = when (o) {
  is HandlingPage.Open.Case -> o.taf
  is HandlingPage.Open.Activity -> o.taf
  is HandlingPage.Open.NeedsYou -> o.taf
}

/** The chat's running-list line, its full page, its back and each row (with the item's id after it), for tests. */
internal const val HANDLING_LINE = "handling-line"
internal const val HANDLING_PAGE = "handling-page"

/** Try again, under why a read of the running list's page failed. */
internal const val HANDLING_RETRY = "handling-retry"
internal const val HANDLING_BACK = "handling-back"
internal const val HANDLING_ROW = "handling-row-"
internal const val HANDLING_TITLE = "handling-title"
internal const val HANDLING_PILL = "handling-pill"
