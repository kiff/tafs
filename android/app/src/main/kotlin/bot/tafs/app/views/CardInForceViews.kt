package bot.tafs.app.views

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import bot.tafs.app.app.AppState
import bot.tafs.app.design.OutlineButton
import bot.tafs.app.design.Text
import bot.tafs.app.design.Theme
import bot.tafs.app.design.eyebrowCase
import bot.tafs.app.design.ideographic
import bot.tafs.app.design.scaled
import bot.tafs.app.design.tapping
import bot.tafs.app.kiff.CardInForce
import bot.tafs.app.kiff.KiffMapping
import bot.tafs.app.model.Taf
import bot.tafs.app.model.Words
import bot.tafs.app.model.shownDate

/**
 * Each taf's Card tab as KIFF said it (AppModel.cardsInForce): asked with nothing to draw is null, not asked yet isn't there. Null
 * where nothing provides it (a screen drawn alone, as in a test): there's nobody to ask, so the tab draws as before, and never waits.
 */
val LocalCardsInForce = compositionLocalOf<Map<String, CardInForce?>?> { null }

internal const val CARD_BAND = "card-band"
internal const val CARD_METER = "card-meter"
internal const val CARD_FOOT = "card-foot"
internal const val CARD_MORE = "card-more"
internal const val CARD_DETAILS = "card-details"
internal const val CARD_DETAILS_LINES = "card-details-lines"
internal const val CARD_UNREAD = "card-unread"

/** What goes ahead shows this many lines, and folds the rest behind "N more". */
private const val AHEAD_SHOWN = 4

/** From this width the band and what goes ahead stand side by side. */
private val WideFrom = 640.dp

/**
 * A taf's Card tab as its person reads it: the job and its hours; what's theirs to answer, in one band, with what's left of each
 * limit; under it what the taf does by itself; then, small, what it can't, its accounts and who issued it. Every sentence and figure
 * is KIFF's, as it came ([CardInForce]).
 */
@Composable
internal fun CardInForceTab(taf: Taf, state: AppState, actions: TafActions, card: CardInForce, manages: Boolean) {
  LaunchedEffect(taf.id) { actions.doors.loadKnob(taf.id) }
  Column(Modifier.fillMaxWidth().padding(horizontal = 4.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
    if (KiffMapping.shows(taf.job)) Text(taf.job, style = scaled(15, FontWeight.SemiBold, Theme.ink))
    startsSummary(taf, state.knobs[taf.id]).forEach { Text(it, style = scaled(14, color = Theme.soft)) }
  }
  // Halt's own row, just below this one, is drawn for whoever may halt it: only they read that they can.
  val halts = state.canHalt(taf.id) && manages
  BoxWithConstraints(Modifier.fillMaxWidth()) {
    val rest: @Composable () -> Unit = {
      Ahead(card)
      Foot(taf, state, card)
      LocalImproveInCoach.current?.takeIf { manages }?.let { improve ->
        OutlineButton(Words.Taf.changeWithCoach, { improve(taf.id) }, Modifier.fillMaxWidth())
      }
    }
    if (maxWidth >= WideFrom) {
      Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(20.dp)) {
        Column(Modifier.weight(1f)) { Band(card, halts) }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(12.dp)) { rest() }
      }
    } else {
      Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Band(card, halts)
        rest()
      }
    }
  }
  taf.shownCards.forEach { CardNotes(taf, it, manages) }
}

/** What waits for its person first: warm where something does, calm where KIFF says that nothing does, or why it can't say. */
@Composable
private fun Band(card: CardInForce, halts: Boolean) {
  val yours = card.groups.filter { it.id == "asks_first" || it.id == "hands_to_you" }
  if (card.unread == null && card.asksNone == null && card.onlyReads == null && yours.isEmpty() && card.left.isEmpty()) return
  val calm = card.unread != null || card.asksNone != null || yours.isEmpty()
  val shape = RoundedCornerShape(18.dp)
  Column(
    Modifier.fillMaxWidth().testTag(CARD_BAND).clip(shape)
      .background(if (calm) Theme.raised else Theme.yours)
      .border(BorderStroke(1.dp, if (calm) Theme.line else Theme.yoursLine), shape)
      .padding(14.dp),
    verticalArrangement = Arrangement.spacedBy(8.dp),
  ) {
    card.unread?.let { Text(it, style = scaled(15, color = Theme.ink)); return@Column }
    val small = mutableListOf<String>()
    card.asksNone?.let { Heading(it, Theme.soft) }
    yours.forEach { group ->
      // KIFF's word that nothing asks names its own stop already, the one thing it would list here: it isn't said twice.
      val (terms, asks) = group.lines.partition { it.term }
      if (card.asksNone != null) {
        if (group.id != "asks_first") small += group.lines.map { it.words }
      } else {
        Heading(group.heading, Theme.amberText)
        asks.ifEmpty { terms }.forEach { Text(it.words, style = scaled(18, FontWeight.SemiBold, Theme.ink)) }
        if (asks.isNotEmpty()) small += terms.map { it.words }
      }
    }
    card.onlyReads?.let { Text(it, style = scaled(16, FontWeight.Medium, Theme.ink)) }
    card.left.forEach { LeftOf(it) }
    small.forEach { Text(it, style = scaled(12, color = Theme.soft)) }
    if (card.asksNone != null && halts) Text(Words.Taf.haltAnyTimeBelow, style = scaled(12, color = Theme.soft))
  }
}

/** A heading of this tab, as drawn: bold in the app's own face, since the two of them carry the page's order. Capitals as [eyebrowCase] writes them; no spacing where it would pull letters apart. */
@Composable
private fun Heading(text: String, color: Color) = Text(
  eyebrowCase(text, LocalConfiguration.current.locales[0]),
  style = if (ideographic(text)) scaled(12, FontWeight.Bold, color) else scaled(12, FontWeight.Bold, color, tracking = 0.6.sp),
)

/** What's left of one limit: KIFF's words, a meter where it read the use, and of what it is. */
@Composable
private fun LeftOf(left: CardInForce.Left) {
  Column(
    Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Theme.panel).padding(horizontal = 12.dp, vertical = 10.dp),
    verticalArrangement = Arrangement.spacedBy(6.dp),
  ) {
    Text(left.words, style = scaled(20, FontWeight.Bold, Theme.ok).copy(fontFeatureSettings = "tnum"))
    left.share?.let { share ->
      // The words above say it, so it's drawn and not read out. It fills from the line's start, so from the right in right to left.
      Box(Modifier.fillMaxWidth().height(8.dp).clip(CircleShape).background(Theme.line).testTag(CARD_METER).clearAndSetSemantics {}) {
        if (share > 0f) Box(Modifier.fillMaxWidth(share).height(8.dp).clip(CircleShape).background(Theme.ok))
      }
    }
    left.of?.let { Text(it, style = scaled(12, color = Theme.soft)) }
  }
}

/** What it does by itself, a plain list in KIFF's order: the first lines, and the rest behind "N more". */
@Composable
private fun Ahead(card: CardInForce) {
  val group = card.groups.firstOrNull { it.id == "goes_ahead" } ?: return
  var open by rememberSaveable { mutableStateOf(false) }
  val rest = (group.lines.size - AHEAD_SHOWN).coerceAtLeast(0)
  Column(Modifier.fillMaxWidth().padding(horizontal = 4.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
    Heading(group.heading, Theme.soft)
    (if (open) group.lines else group.lines.take(AHEAD_SHOWN)).forEach { line ->
      Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text("•", style = scaled(14, color = Theme.dim), modifier = Modifier.clearAndSetSemantics {})
        Text(line.words, style = scaled(14, color = Theme.ink), modifier = Modifier.weight(1f))
      }
    }
    if (!open && rest > 0) Text(
      Words.Card.more(count = rest),
      style = scaled(14, FontWeight.SemiBold, Theme.amberText),
      modifier = Modifier.heightIn(min = 44.dp).testTag(CARD_MORE).tapping { open = true }.padding(vertical = 10.dp),
    )
  }
}

/** Small: what it can't, the accounts it works in, who issued its Cards and until when. */
@Composable
private fun Foot(taf: Taf, state: AppState, card: CardInForce) {
  val accounts = state.connections(taf.id).map { KiffMapping.visible(it.title ?: it.vendor) }.filter(KiffMapping::shows).distinct()
  val ends = taf.shownCards.map { c -> c.expires?.let { Words.Card.untilDate(shownDate(it)) } ?: Words.Card.noEndDate }.distinct()
  Column(Modifier.fillMaxWidth().padding(horizontal = 4.dp).testTag(CARD_FOOT), verticalArrangement = Arrangement.spacedBy(4.dp)) {
    HorizontalDivider(Modifier.padding(bottom = 4.dp), color = Theme.line)
    card.lines("cant").forEach { Text(it.words, style = scaled(12, color = Theme.soft)) }
    if (accounts.isNotEmpty()) Text(accounts.joinToString(" · "), style = scaled(12, color = Theme.soft))
    Text((listOf(Words.Card.issuedByNamed(state.issuer(taf))) + ends).joinToString(" · "), style = scaled(12, color = Theme.soft))
    // What KIFF folds, word for word, under Details, as on the card before the yes: closed until opened.
    if (card.details.isNotEmpty()) {
      var open by rememberSaveable(taf.id) { mutableStateOf(false) }
      Text(
        if (open) Words.Coach.detailsOpen else Words.Coach.detailsClosed,
        style = scaled(12, FontWeight.SemiBold, Theme.soft),
        modifier = Modifier.heightIn(min = 44.dp).testTag(CARD_DETAILS).tapping { open = !open }.padding(vertical = 10.dp),
      )
      if (open) Column(Modifier.testTag(CARD_DETAILS_LINES), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        card.details.forEach { Text(it, style = scaled(12, color = Theme.soft)) }
      }
    }
  }
}

/**
 * KIFF's answer for the Card tab couldn't be read, and none was read before: said in the shared words, with Try again, above the
 * Cards this phone keeps, so the tab never reads as KIFF having nothing to say.
 */
@Composable
internal fun CardInForceUnread(onRetry: () -> Unit) {
  Column(Modifier.fillMaxWidth().padding(horizontal = 4.dp).testTag(CARD_UNREAD), verticalArrangement = Arrangement.spacedBy(6.dp)) {
    Text(Words.Home.couldntLoadFromKiff, style = scaled(14, FontWeight.SemiBold, Theme.ink))
    OutlineButton(Words.Common.tryAgain, onRetry, Modifier.fillMaxWidth())
  }
}
