package bot.tafs.app.views

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import bot.tafs.app.design.ChatLinks
import bot.tafs.app.design.Dot
import bot.tafs.app.design.OutlineButton
import bot.tafs.app.design.Panel
import bot.tafs.app.design.PrimaryButton
import bot.tafs.app.design.Theme
import bot.tafs.app.kiff.Commerce
import bot.tafs.app.kiff.CommerceCart
import bot.tafs.app.kiff.CommerceCheckout
import bot.tafs.app.kiff.CommerceNextStep
import bot.tafs.app.kiff.CommerceOrder
import bot.tafs.app.kiff.CommerceProduct
import bot.tafs.app.kiff.CommerceRefusal
import bot.tafs.app.kiff.LateFind
import bot.tafs.app.kiff.ShopLine
import bot.tafs.app.model.Words
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject

/*
 * Shopping in a taf's chat (docs/commerce.md), drawn from contracts/commerce-v1.json's shapes. Every sentence is the server's
 * (`words`, `label`, `ack`, an approval's words), drawn as sent; the app writes only amounts, from minor units at the
 * currency's digits, in the app's language. It acts on a refusal's `code` and a step's `kind`, never their words, and derives
 * nothing from an order's states. M1 draws these on the contract's example data; nothing here calls a route or moves money.
 */

/** An amount in its own currency, or nothing: a currency v1 doesn't read is never shown at a guessed scale. */
internal fun commerceAmount(minor: Long?, currency: String?): String? =
  minor?.let { Commerce.money(it, currency)?.formatted }

/**
 * Whether a product's link is on its own shop (the contract's `links` rule): a clean https address whose host has the shop's
 * registrable domain. tafs cloud drops any other; one that arrives anyway isn't drawn.
 */
fun commerceLinkOnShop(product: CommerceProduct): Boolean {
  if (!ChatLinks.clean(product.url)) return false
  val host = ChatLinks.host(product.url) ?: return false
  val shop = product.shop.domain.lowercase().removePrefix("www.").takeIf { it.isNotEmpty() } ?: return false
  return ChatLinks.registrable(host) == ChatLinks.registrable(shop)
}

/** One line per shop searched, live, each ending honestly; a stopped shop offers its next step as the one button. */
@Composable
fun CommerceShopLines(lines: List<ShopLine>, onStep: (ShopLine, CommerceNextStep) -> Unit = { _, _ -> }) {
  Panel(Modifier.testTag("commerce-shop-lines")) {
    lines.forEach { line ->
      Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Dot(shopLineColor(line.state))
        Column(Modifier.weight(1f)) {
          Text(line.shopDomain, color = Theme.ink, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
          Text(line.words, color = Theme.soft, fontSize = 13.sp)
        }
      }
      line.nextSteps.forEach { step -> OutlineButton(step.label, { onStep(line, step) }, Modifier.fillMaxWidth()) }
    }
  }
}

/** The dot for a shop's line: amber while it still works, green with finds, grey with none, red when it stopped or timed out. */
internal fun shopLineColor(state: String) = when (state) {
  "found" -> Theme.ok
  "searching", "slow" -> Theme.amber
  "stopped", "timed_out" -> Theme.no
  else -> Theme.dim
}

/** A product as a light card in the chat: its number (fixed once shown), title, price and shop. */
@Composable
fun CommerceProductCard(product: CommerceProduct, onOpen: (CommerceProduct) -> Unit = {}) {
  if (!commerceLinkOnShop(product)) return
  Panel(Modifier.testTag("commerce-card-${product.id}")) {
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Top) {
      // The thumbnail comes only through tafs cloud's thumb_ref; in M1 its place is kept.
      Box(Modifier.size(64.dp).clip(RoundedCornerShape(12.dp)).background(Theme.raised), contentAlignment = Alignment.Center) {
        product.rank?.let { Text(it.toString(), color = Theme.soft, fontWeight = FontWeight.Bold, fontSize = 18.sp) }
      }
      Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(product.title, color = Theme.ink, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
        commerceAmount(product.priceMinor, product.currency)?.let { Text(it, color = Theme.ink, fontWeight = FontWeight.Bold, fontSize = 17.sp) }
        Text(product.shop.domain, color = Theme.dim, fontSize = 13.sp)
      }
    }
    OutlineButton(product.shop.domain, { onOpen(product) }, Modifier.fillMaxWidth())
  }
}

/** A find after the reply: its own card below, the server's line above it; the cards shown stay as they are. */
@Composable
fun CommerceLateFind(late: LateFind, onOpen: (CommerceProduct) -> Unit = {}) {
  Column(verticalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.testTag("commerce-late-${late.product.id}")) {
    Text(late.words, color = Theme.amberText, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
    CommerceProductCard(late.product, onOpen)
  }
}

/**
 * The ask-first sheet before a shop's link opens: the server's question and line, the shop's domain and its full address,
 * then Open or Cancel. Nothing opens before the person says so.
 */
@Composable
fun CommerceLinkSheet(sheet: JsonObject, onOpen: (String) -> Unit, onCancel: () -> Unit) {
  fun say(key: String) = (sheet[key] as? JsonPrimitive)?.content.orEmpty()
  AlertDialog(
    onDismissRequest = onCancel,
    title = { Text(say("title")) },
    text = {
      Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(say("domain"), fontWeight = FontWeight.SemiBold, color = Theme.ink)
        Text(say("address"), color = Theme.soft, fontSize = 13.sp, modifier = Modifier.testTag("commerce-link-address"))
        Text(say("words"), color = Theme.soft)
      }
    },
    confirmButton = { TextButton({ onOpen(say("address")) }) { Text(Words.Chat.linkConfirmOpen) } },
    dismissButton = { TextButton(onCancel) { Text(Words.Common.cancel, color = Theme.soft) } },
  )
}

/** A product's detail: the seller apart from the shop, delivery and the shop's returns, as the shop wrote them. */
@Composable
fun CommerceProductDetail(product: CommerceProduct, onOpen: (CommerceProduct) -> Unit = {}) {
  if (!commerceLinkOnShop(product)) return
  Column(verticalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.testTag("commerce-detail")) {
    Text(product.title, color = Theme.ink, fontWeight = FontWeight.Bold, fontSize = 20.sp)
    commerceAmount(product.priceMinor, product.currency)?.let { Text(it, color = Theme.ink, fontWeight = FontWeight.Bold, fontSize = 22.sp) }
    Panel {
      Text(product.seller.legalName, color = Theme.ink, fontWeight = FontWeight.SemiBold)
      Text(product.seller.address, color = Theme.soft, fontSize = 13.sp)
      Text(product.seller.contact, color = Theme.soft, fontSize = 13.sp)
    }
    product.delivery?.let { Text(it.words, color = Theme.soft) }
    Text(product.returnsPolicy, color = Theme.soft)
    OutlineButton(product.shop.domain, { onOpen(product) }, Modifier.fillMaxWidth())
  }
}

/** A cart for one shop: its lines, delivery, discounts and total; Approve only once planque's read signed it. */
@Composable
fun CommerceCartView(cart: CommerceCart, approveLabel: String? = null, onApprove: (CommerceCart) -> Unit = {}) {
  Panel(Modifier.testTag("commerce-cart")) {
    Text(cart.shopDomain, color = Theme.dim, fontSize = 13.sp)
    cart.lines.forEach { line ->
      Row {
        Text("${line.title}  \u00d7 ${line.qty}", color = Theme.ink, modifier = Modifier.weight(1f))
        commerceAmount(line.unitMinor * line.qty, cart.currency)?.let { Text(it, color = Theme.ink) }
      }
    }
    commerceAmount(cart.deliveryMinor, cart.currency)?.let { Row { Spacer(Modifier.weight(1f)); Text(it, color = Theme.soft) } }
    commerceAmount(cart.totalMinor, cart.currency)?.let {
      Text(it, color = Theme.ink, fontWeight = FontWeight.Bold, fontSize = 20.sp, modifier = Modifier.testTag("commerce-cart-total"))
    }
    Text(cart.words, color = Theme.soft, fontSize = 13.sp)
    Text(cart.returnsPolicy, color = Theme.dim, fontSize = 13.sp)
    if (cart.signed && approveLabel != null) PrimaryButton(approveLabel, { onApprove(cart) }, Modifier.fillMaxWidth().testTag("commerce-cart-approve"))
  }
}

/**
 * KIFF's approval for a checkout, every line drawn as sent. The prompt is the button only where this phone may approve (the
 * checkout's `approve_on`) and the words it drew are the words KIFF hashed; otherwise the shared words take the prompt's
 * place and there's no button. Approving itself (KIFF's purchase answer behind the fingerprint) isn't wired in M1.
 */
@Composable
fun CommerceApprovalView(checkout: CommerceCheckout, cannotSign: String, onApprove: ((CommerceCheckout) -> Unit)? = null) {
  val w = checkout.approval.words
  fun say(key: String) = (w[key] as? JsonPrimitive)?.content?.takeIf { it.isNotBlank() }
  Panel(Modifier.testTag("commerce-approval")) {
    say("title")?.let { Text(it, color = Theme.ink, fontWeight = FontWeight.Bold, fontSize = 18.sp) }
    say("subtitle")?.let { Text(it, color = Theme.dim, fontSize = 13.sp) }
    (w["lines"] as? JsonArray).orEmpty().forEach { e ->
      val l = e.jsonObject
      Row {
        Text(listOfNotNull((l["name"] as? JsonPrimitive)?.content, (l["quantity"] as? JsonPrimitive)?.content).joinToString("  "), color = Theme.ink, modifier = Modifier.weight(1f))
        (l["amount"] as? JsonPrimitive)?.content?.let { Text(it, color = Theme.ink) }
      }
    }
    (w["charges"] as? JsonArray).orEmpty().forEach { e ->
      val c = e.jsonObject
      Row {
        Text((c["name"] as? JsonPrimitive)?.content.orEmpty(), color = Theme.soft, modifier = Modifier.weight(1f))
        (c["amount"] as? JsonPrimitive)?.content?.let { Text(it, color = Theme.soft) }
      }
    }
    say("total")?.let { Text(it, color = Theme.ink, fontWeight = FontWeight.Bold, fontSize = 22.sp) }
    listOf("total_note", "delivery", "seller", "bought_for", "grant", "returns", "card", "buys_now", "nothing_until").forEach { key ->
      say(key)?.let { Text(it, color = Theme.soft, fontSize = 13.sp) }
    }
    val canApprove = onApprove != null && checkout.phoneApproves && checkout.wordsMatch
    if (canApprove) {
      PrimaryButton(say("prompt").orEmpty(), { onApprove?.invoke(checkout) }, Modifier.fillMaxWidth().testTag("commerce-approve"))
    } else {
      Text(cannotSign, color = Theme.amberText, fontWeight = FontWeight.SemiBold, modifier = Modifier.testTag("commerce-cannot-sign"))
    }
  }
}

/** A refusal, plainly: the server's words, and its next steps as buttons with their labels. Acted on by code, never words. */
@Composable
fun CommerceRefusalView(refusal: CommerceRefusal, onStep: (CommerceRefusal, CommerceNextStep) -> Unit = { _, _ -> }) {
  Panel(Modifier.testTag("commerce-refusal-${refusal.code}"), stroke = if (refusal.money == "unknown") Theme.amber else Theme.line) {
    Text(refusal.words, color = Theme.ink)
    if (refusal.known) refusal.nextSteps.forEach { step -> OutlineButton(step.label, { onStep(refusal, step) }, Modifier.fillMaxWidth()) }
  }
}

/** An order as KIFF keeps it: its words and timeline as sent. Nothing is read from its states. */
@Composable
fun CommerceOrderView(order: CommerceOrder) {
  Panel(Modifier.testTag("commerce-order-${order.id}")) {
    Text(order.words, color = Theme.ink, fontWeight = FontWeight.SemiBold)
    commerceAmount(order.totalMinor, order.currency)?.let { Text(it, color = Theme.ink, fontWeight = FontWeight.Bold, fontSize = 18.sp) }
    order.timeline.forEach { entry ->
      Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(6.dp).clip(CircleShape).background(Theme.dim))
        Text(entry.words, color = Theme.soft, fontSize = 13.sp)
      }
    }
    order.refusal?.let { CommerceRefusalView(it) }
  }
}
