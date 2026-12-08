package bot.tafs.app.views

import androidx.annotation.DrawableRes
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
 * One item as the generic card, in the Mac's order: its icon, kind and state pill; its title; the state's note; the headline; the
 * facts; the preview; the steps; the links; and the line saying where it comes from, last. Every word is tafs cloud's, drawn as
 * the app draws tafs cloud's words ([KiffMapping.visible]); each value's `display` is drawn exactly as served, the marks tafs cloud
 * put inside a date or an amount kept. Words the taf quoted from someone else (`by: them`) are set apart by a bar, in italics.
 * Nothing on it is a link but a link that passed [TafItem.opened].
 */
@Composable
internal fun TafItemCardView(card: TafItemCard) {
  val tone = toneColor(card.tone)
  Panel {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
      Icon(painterResource(iconOf(card.icon)), contentDescription = null, tint = tone, modifier = Modifier.size(16.dp))
      Text(KiffMapping.visible(card.kindLabel.text), style = scaled(12, FontWeight.SemiBold, Theme.dim), modifier = Modifier.weight(1f))
      card.stateLabel?.let { label ->
        Text(
          KiffMapping.visible(label),
          style = scaled(12, FontWeight.SemiBold, tone),
          modifier = Modifier.background(tone.copy(alpha = 0.14f), RoundedCornerShape(50)).padding(horizontal = 8.dp, vertical = 3.dp),
        )
      }
    }
    ItemSaid(card.title, size = 16, weight = FontWeight.SemiBold)
    card.note?.let { ItemSaid(it, size = 13, color = Theme.soft) }
    card.headline?.let { ItemValueRow(it, size = 18, weight = FontWeight.Bold) }
    card.facts.forEach { ItemValueRow(it, size = 13, weight = FontWeight.Normal) }
    card.preview?.let { ItemPreview(it) }
    if (card.steps.isNotEmpty()) {
      Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        card.stepsLine?.let { Text(KiffMapping.visible(it), style = scaled(12, FontWeight.SemiBold, Theme.dim)) }
        card.steps.forEach { step ->
          Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Box(Modifier.size(7.dp).background(toneColor(TafItem.drawnTone(step.state.tone)), CircleShape))
            Box(Modifier.weight(1f)) { ItemSaid(TafItem.Said(step.text, step.by), size = 13) }
            step.atDisplay?.let { Text(it, style = scaled(12, color = Theme.dim)) }
          }
        }
      }
    }
    card.links.forEach { link -> ItemLinkRow(link) }
    Text(KiffMapping.visible(card.source), style = scaled(12, color = Theme.dim))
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

/** A labelled value: the label at the start, the `display` at the end exactly as served, as a quotation when the taf quoted it. */
@Composable
private fun ItemValueRow(value: TafItem.Value, size: Int, weight: FontWeight) {
  Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
    Box(Modifier.weight(1f)) { ItemSaid(value.label, size = 13, color = Theme.soft) }
    ItemQuotation(value.quoted) {
      Text(
        value.display,
        style = scaled(size, weight, Theme.ink).copy(fontStyle = if (value.quoted) FontStyle.Italic else FontStyle.Normal),
        textAlign = TextAlign.End,
      )
    }
  }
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
private fun ItemPreview(preview: TafItem.Preview) {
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
    // The picture's bytes come through tafs cloud's preview route; until it's read here, its words stand for it.
    is TafItem.Preview.Picture -> Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
      Icon(painterResource(R.drawable.ic_photo), contentDescription = null, tint = Theme.soft, modifier = Modifier.size(14.dp))
      Text(KiffMapping.visible(preview.alt), style = scaled(13, color = Theme.soft))
    }
    is TafItem.Preview.Products -> Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
      preview.picks.forEach { ItemPick(it) }
      // How they were picked, under the picks, as frame 2 has it.
      ItemSaid(preview.how, size = 12, color = Theme.dim)
    }
    TafItem.Preview.Unknown -> Spacer(Modifier.size(0.dp))
  }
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
