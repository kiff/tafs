package bot.tafs.app.views

import androidx.annotation.DrawableRes
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.Image
import androidx.compose.runtime.produceState
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.border
import bot.tafs.app.drive.DriveSheet
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import bot.tafs.app.design.Text
import androidx.compose.runtime.Composable
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import bot.tafs.app.R
import bot.tafs.app.app.AppModel
import bot.tafs.app.design.Panel
import bot.tafs.app.design.Theme
import bot.tafs.app.design.scaled
import bot.tafs.app.design.tapping
import bot.tafs.app.kiff.KiffMapping
import bot.tafs.app.kiff.TafItem
import bot.tafs.app.kiff.TafItemCard
import bot.tafs.app.model.Words
import kotlinx.coroutines.launch

/** Each taf's items as last read, by the taf's id (the app provides them; none in a preview or a test that gives none). */
val LocalTafItems = compositionLocalOf<Map<String, AppModel.TafItems>> { emptyMap() }

internal const val ITEMS_MORE = "items-more"
internal const val ITEM_LINK = "item-link"
internal const val ITEM_QUOTE = "item-quote"
internal const val ITEM_CARD = "item-card"
internal const val ITEM_WAITING = "item-waiting"
internal const val ITEM_OPENED = "item-opened"
internal const val ITEM_HEADLINE = "item-headline"
internal const val ITEM_STEPS_BAR = "item-steps-bar"
internal const val ITEM_FACTS = "item-facts"
internal const val ITEM_READ_ROW = "item-read-row"
internal const val ITEM_PICTURE = "item-picture"
internal const val ITEM_PICK = "item-pick"

/**
 * What a taf made and keeps up to date, on its Activity: one generic card each ([TafItemCardView]), newest change first, drawn
 * from what tafs cloud served and nothing else, as the iPhone's, the Mac's and Windows' panels; More while tafs cloud names a next
 * page. Where tafs cloud keeps none, nothing is drawn. It reads nothing on its own: the Activity reads the first page once as it
 * opens ([TafActivityList]), so scrolling this lazy item away and back never reads page 1 again over the pages More read.
 */
@Composable
internal fun TafItemsPanel(tafId: String, load: suspend (String, Boolean) -> Unit) {
  val kept = LocalTafItems.current[tafId] ?: return
  if (kept.items.isEmpty() && kept.next == null) return
  val scope = rememberCoroutineScope()
  Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
    kept.items.forEach { item -> TafItemCardView(TafItemCard.of(item)) }
    // A short or empty page that still names a next keeps More: the cursor decides, never a count.
    if (kept.next != null) {
      Text(
        Words.Common.more,
        style = scaled(14, FontWeight.SemiBold, if (kept.loading) Theme.dim else Theme.amberText),
        modifier = Modifier.sizeIn(minHeight = 48.dp).testTag(ITEMS_MORE)
          .tapping { if (!kept.loading) scope.launch { load(tafId, true) } }
          .padding(vertical = 12.dp),
      )
    }
  }
}

/**
 * One item's card, laid out by the fields it fills and never by its kind (design/typed-items-mockup, frame 2): its icon, kind and
 * state pill; its title and the state's note; a picture preview right there, at full width; the headline large; any other preview
 * at full width; the steps folded into a bar with tafs cloud's `steps_line` and the current step; the facts in two columns; the
 * links; and the line saying where it comes from, last and small. An item that waits on the person (`waiting_on_you`) is outlined.
 * Tapping it opens the whole item ([ItemOpened], frame 3). Every word is tafs cloud's, drawn as the app draws tafs cloud's words
 * ([KiffMapping.visible]); each value's `display` is drawn exactly as served. Words the taf quoted from someone else (`by: them`)
 * are set apart by a bar, in italics. Nothing on it is a link but a link that passed [TafItem.opened].
 */
@Composable
internal fun TafItemCardView(card: TafItemCard) {
  var open by remember { mutableStateOf(false) }
  val waiting = card.tone == "waiting_on_you"
  Panel(
    Modifier.clip(RoundedCornerShape(18.dp)).testTag(if (waiting) ITEM_WAITING else ITEM_CARD).tapping { open = true },
    stroke = if (waiting) Theme.amberText else Theme.line,
  ) { ItemParts(card, opened = false) }
  if (open) ItemOpened(card) { open = false }
}

/** The whole item, opened from its card (frame 3): every step with its time and every fact, then its links and its source. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun ItemOpened(card: TafItemCard, onDismiss: () -> Unit) {
  DriveSheet(
    onDismissRequest = onDismiss,
    sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
    containerColor = Theme.background,
  ) {
    Column(
      Modifier.fillMaxWidth().navigationBarsPadding().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 8.dp)
        .testTag(ITEM_OPENED),
      verticalArrangement = Arrangement.spacedBy(10.dp),
    ) { ItemParts(card, opened = true) }
  }
}

@Composable
private fun ItemParts(card: TafItemCard, opened: Boolean) {
  val tone = toneColor(card.tone)
  Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
    Box(Modifier.size(28.dp).background(tone.copy(alpha = 0.12f), RoundedCornerShape(8.dp)), contentAlignment = Alignment.Center) {
      Icon(painterResource(iconOf(card.icon)), contentDescription = null, tint = tone, modifier = Modifier.size(16.dp))
    }
    Text(KiffMapping.visible(card.kindLabel.text), style = scaled(13, FontWeight.SemiBold, Theme.dim), modifier = Modifier.weight(1f))
    card.stateLabel?.let { label ->
      Text(
        KiffMapping.visible(label),
        style = scaled(12, FontWeight.SemiBold, tone),
        modifier = Modifier.background(tone.copy(alpha = 0.14f), RoundedCornerShape(50)).padding(horizontal = 8.dp, vertical = 3.dp),
      )
    }
  }
  ItemSaid(card.title, size = if (opened) 20 else 17, weight = FontWeight.Bold)
  card.note?.let { ItemSaid(it, size = 14, color = Theme.soft) }
  // A picture (a file's first page) leads; a quote or a table follows the headline.
  val picture = card.preview as? TafItem.Preview.Picture
  picture?.let { ItemPreview(it) }
  card.headline?.let { headline ->
    Column(Modifier.testTag(ITEM_HEADLINE), verticalArrangement = Arrangement.spacedBy(2.dp)) {
      ItemSaid(headline.label, size = 13, color = Theme.soft)
      ItemQuotation(headline.quoted) {
        Text(
          headline.display,
          style = scaled(28, FontWeight.Bold, Theme.ink).copy(fontStyle = if (headline.quoted) FontStyle.Italic else FontStyle.Normal),
        )
      }
    }
  }
  if (picture == null) card.preview?.let { ItemPreview(it) }
  // On the card the steps' bar comes before the facts (frame 2); opened, every fact, then every step with its time (frame 3).
  if (opened) {
    if (card.facts.isNotEmpty()) ItemFacts(card.facts)
    if (card.steps.isNotEmpty()) ItemStepList(card)
  } else {
    if (card.steps.isNotEmpty()) ItemStepBar(card)
    if (card.cardFacts.isNotEmpty()) ItemFacts(card.cardFacts)
  }
  card.links.forEach { link -> ItemLinkRow(link) }
  Text(KiffMapping.visible(card.source), style = scaled(12, color = Theme.dim))
}

/**
 * An item an answer read, as a row under it (frame 4): its icon, its title, and at the end its state while it's under way or
 * waiting, else its headline ("€1,250.00"), else its state. Tapping it opens the whole item ([ItemOpened]).
 */
@Composable
internal fun ItemReadRow(card: TafItemCard) {
  var open by remember { mutableStateOf(false) }
  val tone = toneColor(card.tone)
  val headline = card.headline?.takeIf { card.tone == "done" || card.tone == "neutral" || card.stateLabel == null }
  Row(
    Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Theme.panel).border(BorderStroke(1.dp, Theme.line), RoundedCornerShape(14.dp))
      .testTag(ITEM_READ_ROW).tapping { open = true }.sizeIn(minHeight = 48.dp).padding(horizontal = 12.dp, vertical = 10.dp),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(8.dp),
  ) {
    Icon(painterResource(iconOf(card.icon)), contentDescription = null, tint = tone, modifier = Modifier.size(16.dp))
    Box(Modifier.weight(1f)) { ItemSaid(card.title, size = 15, weight = FontWeight.SemiBold) }
    when {
      headline != null -> Text(headline.display, style = scaled(15, FontWeight.Bold, Theme.ink))
      card.stateLabel != null -> Text(
        KiffMapping.visible(card.stateLabel),
        style = scaled(12, FontWeight.SemiBold, tone),
        modifier = Modifier.background(tone.copy(alpha = 0.14f), RoundedCornerShape(50)).padding(horizontal = 8.dp, vertical = 3.dp),
      )
    }
  }
  if (open) ItemOpened(card) { open = false }
}

/** On the card, the steps fold into a bar, one segment each in its tone, with `steps_line` and the current step's words. */
@Composable
private fun ItemStepBar(card: TafItemCard) {
  Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
    Row(Modifier.fillMaxWidth().testTag(ITEM_STEPS_BAR), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
      card.steps.forEach { step ->
        Box(Modifier.weight(1f).height(4.dp).background(toneColor(TafItem.drawnTone(step.state.tone)), RoundedCornerShape(2.dp)))
      }
    }
    val line = listOfNotNull(card.stepsLine, card.currentStep?.text).joinToString(" · ") { KiffMapping.visible(it) }
    if (line.isNotEmpty()) Text(line, style = scaled(13, color = Theme.soft))
  }
}

/** Opened, every step: done ones ticked, the others a dot in their tone, each with its time. */
@Composable
private fun ItemStepList(card: TafItemCard) {
  Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
    card.stepsLine?.let { Text(KiffMapping.visible(it), style = scaled(13, FontWeight.SemiBold, Theme.dim)) }
    card.steps.forEach { step ->
      val stepTone = TafItem.drawnTone(step.state.tone)
      Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Box(Modifier.size(16.dp), contentAlignment = Alignment.Center) {
          if (stepTone == "done") {
            Icon(painterResource(R.drawable.ic_item_check), contentDescription = null, tint = Theme.ok, modifier = Modifier.size(14.dp))
          } else {
            Box(Modifier.size(7.dp).background(toneColor(stepTone), CircleShape))
          }
        }
        Box(Modifier.weight(1f)) { ItemSaid(TafItem.Said(step.text, step.by), size = 14) }
        step.atDisplay?.let { Text(it, style = scaled(13, color = Theme.dim)) }
      }
    }
  }
}

/** The facts in two columns, each its label over its `display`. */
@Composable
internal fun ItemFacts(facts: List<TafItem.Value>) {
  Column(Modifier.testTag(ITEM_FACTS), verticalArrangement = Arrangement.spacedBy(8.dp)) {
    facts.chunked(2).forEach { pair ->
      Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        pair.forEach { fact ->
          Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            ItemSaid(fact.label, size = 12, color = Theme.soft)
            ItemQuotation(fact.quoted) {
              Text(
                fact.display,
                style = scaled(15, color = Theme.ink).copy(fontStyle = if (fact.quoted) FontStyle.Italic else FontStyle.Normal),
              )
            }
          }
        }
        if (pair.size == 1) Spacer(Modifier.weight(1f))
      }
    }
  }
}

/** A link: opened only as [TafItem.opened] checked it (https, to the host the item names); anything else is its words alone. */
@Composable
private fun ItemLinkRow(link: TafItem.Link) {
  val opened = TafItem.opened(link)
  if (opened == null) {
    Text(KiffMapping.visible(link.text), style = scaled(13, color = Theme.soft))
    return
  }
  val uri = LocalUriHandler.current
  Text(
    KiffMapping.visible(link.text),
    style = scaled(13, FontWeight.SemiBold, Theme.amberText),
    modifier = Modifier.sizeIn(minHeight = 48.dp).testTag(ITEM_LINK)
      .semantics { contentDescription = KiffMapping.visible(link.text) + ", " + link.host }
      .tapping { runCatching { uri.openUri(opened) } }
      .padding(vertical = 12.dp),
  )
}

/** Someone else's words, set apart by a bar; anything else as it is. */
@Composable
private fun ItemQuotation(quoted: Boolean, content: @Composable () -> Unit) {
  if (!quoted) return content()
  Row(Modifier.height(IntrinsicSize.Min).testTag(ITEM_QUOTE), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
    Box(Modifier.width(2.dp).fillMaxHeight().background(Theme.line, RoundedCornerShape(1.dp)))
    content()
  }
}

/** A line as its words are: the taf's own plainly, someone else's (`them`) as a quotation. */
@Composable
private fun ItemSaid(line: TafItem.Said, size: Int, weight: FontWeight = FontWeight.Normal, color: Color = Theme.ink) {
  ItemQuotation(line.quoted) {
    Text(
      KiffMapping.visible(line.text),
      style = scaled(size, weight, color).copy(fontStyle = if (line.quoted) FontStyle.Italic else FontStyle.Normal),
    )
  }
}

@Composable
internal fun ItemPreview(preview: TafItem.Preview) {
  when (preview) {
    is TafItem.Preview.Text -> ItemSaid(preview.line, size = 13, color = Theme.soft)
    is TafItem.Preview.Table -> ItemQuotation(preview.by == "them") {
      Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
          preview.columns.forEach { Text(KiffMapping.visible(it), style = scaled(12, FontWeight.SemiBold, Theme.dim), modifier = Modifier.weight(1f)) }
        }
        preview.rows.forEach { row ->
          Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            row.forEach { Text(KiffMapping.visible(it), style = scaled(13, color = Theme.ink), modifier = Modifier.weight(1f)) }
          }
        }
      }
    }
    // The picture's bytes come through tafs cloud's preview route ([LocalItemPicture]): drawn at full width once read, its words
    // until then, and in its place if it doesn't read.
    is TafItem.Preview.Picture -> {
      val read = LocalItemPicture.current
      val picture by produceState<ImageBitmap?>(null, preview.src, read) {
        // Decoded off the main thread: a page can be large, and the list keeps scrolling while it's read.
        value = read?.invoke(preview.src)?.let { kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.Default) { itemBitmap(it) } }
      }
      val shown = picture
      if (shown != null) {
        Image(
          shown,
          contentDescription = KiffMapping.visible(preview.alt),
          contentScale = ContentScale.FillWidth,
          modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).border(BorderStroke(1.dp, Theme.line), RoundedCornerShape(10.dp))
            .testTag(ITEM_PICTURE),
        )
      } else {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
          Icon(painterResource(R.drawable.ic_photo), contentDescription = null, tint = Theme.soft, modifier = Modifier.size(14.dp))
          Text(KiffMapping.visible(preview.alt), style = scaled(13, color = Theme.soft))
        }
      }
    }
    is TafItem.Preview.Products -> Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
      preview.picks.forEach { ItemPick(it) }
      // How they were picked, under the picks, as frame 2 has it.
      ItemSaid(preview.how, size = 12, color = Theme.dim)
    }
    TafItem.Preview.Unknown -> Spacer(Modifier.size(0.dp))
  }
}

/** Reads an item's picture (`preview.src`) for its card: the app's own, through tafs cloud. None in a preview or a test: its words stand. */
internal val LocalItemPicture = compositionLocalOf<(suspend (String) -> ByteArray?)?> { null }

/**
 * A picture's bytes as a bitmap, read down to at most [maxSide] pixels a side (2,048 unless a smaller one is asked, as a chat's
 * photo tile does); null if they aren't a picture.
 */
internal fun itemBitmap(bytes: ByteArray, maxSide: Int = 2048): ImageBitmap? = try {
  val bounds = android.graphics.BitmapFactory.Options().apply { inJustDecodeBounds = true }
  android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
  if (bounds.outWidth <= 0 || bounds.outHeight <= 0) {
    null
  } else {
    var sample = 1
    while (maxOf(bounds.outWidth, bounds.outHeight) / sample > maxSide.coerceIn(1, 2048)) sample *= 2
    val options = android.graphics.BitmapFactory.Options().apply { inSampleSize = sample }
    android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)?.asImageBitmap()
  }
} catch (e: Exception) {
  null
}

/**
 * One pick of a product search, as design/product-cards-mockup frame 2 draws it: its own rounded card, the rank in the viewer's
 * language (`commerce.rank`, none for a late find), the title in plain bold (the shop is named under it), the price as the shop's
 * `display` ("from …" when it's a lowest-of-several), the earlier price only as the shop states it, and the shop. No buy button:
 * what happens next is the taf's offer.
 */
@Composable
private fun ItemPick(pick: TafItem.Preview.Pick) {
  Column(
    // Frame 2: the panel itself, edged with the line, so the earlier price (dim) keeps its contrast, light and dark.
    Modifier.fillMaxWidth().testTag(ITEM_PICK).background(Theme.panel, RoundedCornerShape(12.dp)).border(1.dp, Theme.line, RoundedCornerShape(12.dp)).padding(12.dp),
    verticalArrangement = Arrangement.spacedBy(2.dp),
  ) {
    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
      pick.rank?.let { Text(Words.Commerce.rank(it.toString()), style = scaled(14, FontWeight.Bold, Theme.blue)) }
      Text(KiffMapping.visible(pick.title.text), style = scaled(14, FontWeight.SemiBold, Theme.ink), modifier = Modifier.weight(1f))
    }
    Text(KiffMapping.visible(if (pick.from) Words.Commerce.priceFrom(pick.price) else pick.price), style = scaled(15, FontWeight.Bold, Theme.ink))
    pick.was?.let { Text(KiffMapping.visible(Words.Commerce.priceWas(it)), style = scaled(12, color = Theme.dim)) }
    Text(KiffMapping.visible(pick.shop), style = scaled(12, color = Theme.soft))
  }
}

/** The contract's tones as the app's colours, as the other apps': `neutral` (dim) for any other. */
internal fun toneColor(tone: String): Color = when (tone) {
  "done" -> Theme.ok
  "waiting_on_you" -> Theme.amberText
  "in_progress" -> Theme.blue
  "failed" -> Theme.no
  else -> Theme.dim
}

/** The contract's icons as the app's own drawables; the generic one (`item`) for any other, the card's fallback. */
@DrawableRes
internal fun iconOf(icon: String): Int = when (icon) {
  "receipt" -> R.drawable.ic_item_receipt
  "cart" -> R.drawable.ic_item_cart
  "plane" -> R.drawable.ic_item_plane
  "train" -> R.drawable.ic_item_train
  "car" -> R.drawable.ic_item_car
  "bed" -> R.drawable.ic_item_bed
  "calendar" -> R.drawable.ic_calendar
  "clock" -> R.drawable.ic_item_clock
  "document" -> R.drawable.ic_doc
  "signature" -> R.drawable.ic_item_signature
  "person" -> R.drawable.ic_person
  "people" -> R.drawable.ic_item_people
  "chat" -> R.drawable.ic_item_chat
  "mail" -> R.drawable.ic_item_mail
  "phone" -> R.drawable.ic_item_phone
  "ticket" -> R.drawable.ic_item_ticket
  "chart" -> R.drawable.ic_chart
  "image" -> R.drawable.ic_photo
  "money" -> R.drawable.ic_item_money
  "box" -> R.drawable.ic_item_box
  "truck" -> R.drawable.ic_item_truck
  "pin" -> R.drawable.ic_item_pin
  "star" -> R.drawable.ic_item_star
  "bell" -> R.drawable.ic_bell
  "check" -> R.drawable.ic_item_check
  "flag" -> R.drawable.ic_item_flag
  "tag" -> R.drawable.ic_item_tag
  "link" -> R.drawable.ic_item_link
  "folder" -> R.drawable.ic_item_folder
  else -> R.drawable.ic_stack
}
