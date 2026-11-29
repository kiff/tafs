package bot.tafs.app.kiff

import bot.tafs.app.model.Money
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject

/**
 * Shopping in a taf's chat, as contracts/commerce-v1.json writes it (docs/commerce.md): what a search, its events, a product,
 * a cart, a checkout, an order and a refusal answer. M1 draws every screen from the contract's example data; no route is
 * served yet and nothing here moves money. Every word the person reads comes in `words` or a `label`; the app draws them as
 * sent, acts on a refusal's `code` (never its words), and derives nothing from an order's states.
 *
 * Enums stay strings: a value this app doesn't know yet is drawn by its words and offers nothing, rather than failing the read.
 */
object Commerce {
  /**
   * An amount in a currency's minor units, at that currency's ISO 4217 exponent. Null for a currency the app can't place, or
   * one with three minor digits (refused in v1 until its reading rule is settled): never shown at a guessed scale.
   */
  fun money(minor: Long, currency: String?): Money? {
    val digits = minorDigits(currency ?: return null) ?: return null
    return Money.of(minor, currency, digits)
  }

  /**
   * The currencies v1 reads, with their minor digits (the contract's `money.minor_unit_digits`, held to it by
   * CommerceContractTest). A currency outside it is refused.
   */
  val MINOR_DIGITS = mapOf(
    "EUR" to 2, "GBP" to 2, "USD" to 2, "CHF" to 2, "SEK" to 2, "PLN" to 2, "JPY" to 0, "KRW" to 0, "AED" to 2, "ILS" to 2,
  )

  /** The currency's minor digits when v1 reads it and ISO 4217 agrees; else null. */
  fun minorDigits(currency: String): Int? {
    val digits = MINOR_DIGITS[currency] ?: return null
    val iso = runCatching { java.util.Currency.getInstance(currency).defaultFractionDigits }.getOrNull()
    return digits.takeIf { it == iso }
  }

  /** SHA-256, hex, of [words]' canonical JSON (RFC 8785): what the device computes from the words it drew. */
  fun wordsSha256(words: JsonObject): String =
    java.security.MessageDigest.getInstance("SHA-256").digest(Jcs.canonical(words).toByteArray())
      .joinToString("") { "%02x".format(it) }

  /** The approval's labels: the buttons' words, never a line of the purchase. */
  val APPROVAL_LABELS = setOf("show_more", "show_less", "prompt")

  /** The order the approval's lines are drawn in; a key KIFF adds later comes after these, never left off. */
  val APPROVAL_ORDER = listOf(
    "title", "subtitle", "lines", "charges", "total", "total_note", "delivery", "price_rule", "card_total", "seller", "bought_for",
    "statement", "grant", "returns", "card", "reason", "buys_now", "nothing_until",
  )

  /** The refusal codes the app acts on (the contract's `refusal_codes`); any other is drawn by its words with no action. */
  val CODES = setOf(
    "shop_bot_check", "total_changed", "over_card_limit", "approval_expired",
    "pay_not_described", "out_of_stock", "currency_not_card", "merchant", "payment_unknown", "test_mode",
  )
}

@Serializable
data class CommerceSearch(
  val id: String,
  val words: String,
  val photo: Boolean = false,
  @SerialName("photo_note") val photoNote: String? = null,
  val shops: List<String> = emptyList(),
  val country: String,
  val currency: String,
  val locale: String,
  val ack: String,
  @SerialName("started_at") val startedAt: String,
)

@Serializable
data class CommerceEvent(
  val id: String,
  val kind: String,
  @SerialName("shop_line") val shopLine: ShopLine? = null,
  val product: CommerceProduct? = null,
  val late: LateFind? = null,
)

@Serializable
data class CommerceNextStep(val kind: String, val label: String)

@Serializable
data class Seller(
  @SerialName("legal_name") val legalName: String,
  val address: String,
  val contact: String,
)

@Serializable
data class UnitPrice(val minor: Long, val currency: String, val per: Per) {
  @Serializable
  data class Per(val qty: Int, val unit: String)
}

@Serializable
data class Delivery(val minor: Long? = null, val words: String)

@Serializable
data class ShopOf(val name: String, val domain: String, val country: String)

@Serializable
data class CommerceProduct(
  val id: String,
  /** The number its card shows, fixed once shown; a late find has none. */
  val rank: Int? = null,
  val title: String,
  @SerialName("thumb_ref") val thumbRef: String,
  @SerialName("image_refs") val imageRefs: List<String> = emptyList(),
  @SerialName("price_minor") val priceMinor: Long,
  val currency: String,
  @SerialName("price_from") val priceFrom: Boolean = false,
  @SerialName("prior_30d_minor") val prior30dMinor: Long? = null,
  @SerialName("unit_price") val unitPrice: UnitPrice? = null,
  val shop: ShopOf,
  val seller: Seller? = null,
  @SerialName("returns_policy") val returnsPolicy: String? = null,
  val delivery: Delivery? = null,
  /** The shop's own address: the app names its domain and the full address before opening it. */
  val url: String,
  @SerialName("read_at") val readAt: String,
  val source: String,
) {
  val price: Money? get() = Commerce.money(priceMinor, currency)
}

@Serializable
data class ShopLine(
  @SerialName("search_id") val searchId: String,
  @SerialName("shop_domain") val shopDomain: String,
  val source: String,
  val state: String,
  val count: Int = 0,
  val ms: Long = 0,
  val reason: String? = null,
  val words: String,
  val final: Boolean = false,
  @SerialName("next_steps") val nextSteps: List<CommerceNextStep> = emptyList(),
)

@Serializable
data class LateFind(
  @SerialName("search_id") val searchId: String,
  val kind: String,
  val product: CommerceProduct,
  @SerialName("beats_product_id") val beatsProductId: String? = null,
  @SerialName("was_minor") val wasMinor: Long? = null,
  val words: String,
)

@Serializable
data class CartLine(
  @SerialName("product_id") val productId: String,
  val title: String,
  val qty: Int,
  @SerialName("unit_minor") val unitMinor: Long,
)

@Serializable
data class CommerceCart(
  val id: String,
  val version: Int,
  val hash: String? = null,
  @SerialName("shop_domain") val shopDomain: String,
  val seller: Seller? = null,
  val currency: String,
  val lines: List<CartLine>,
  @SerialName("delivery_minor") val deliveryMinor: Long? = null,
  @SerialName("discounts_minor") val discountsMinor: Long = 0,
  @SerialName("total_minor") val totalMinor: Long,
  @SerialName("total_is_estimate") val totalIsEstimate: Boolean,
  @SerialName("max_hold_minor") val maxHoldMinor: Long? = null,
  @SerialName("returns_policy") val returnsPolicy: String? = null,
  @SerialName("priced_at") val pricedAt: String? = null,
  @SerialName("expires_at") val expiresAt: String? = null,
  val words: String,
) {
  /** Approve is offered only on a cart the shop signed: not an estimate, with KIFF's case digest and the card's hold. */
  val signed: Boolean get() = !totalIsEstimate && hash != null && maxHoldMinor != null
}

@Serializable
data class CommerceApproval(
  val words: JsonObject,
  @SerialName("words_sha256") val wordsSha256: String,
  @SerialName("approve_on") val approveOn: List<String> = emptyList(),
)

@Serializable
data class CommerceHold(
  @SerialName("exception_id") val exceptionId: String,
  @SerialName("hold_version") val holdVersion: Int,
)

/**
 * A KIFF purchase case as the app draws it. [id] is the case's id (`pc_…`); [hold] the hold KIFF opened for it, which the
 * person answers. Approving signs KIFF's own purchase answer ([answerMessage]), never a format of tafs's.
 */
@Serializable
data class CommerceCheckout(
  val id: String,
  @SerialName("case_digest") val caseDigest: String,
  val version: Int,
  val tenant: String,
  val hold: CommerceHold,
  /**
   * The Card's currency, required by the contract. A checkout in another one isn't served in v1 (`currency_not_card`), and
   * one that doesn't state it fails closed: either way, no Approve.
   */
  @SerialName("card_currency") val cardCurrency: String? = null,
  @SerialName("signed_total_minor") val signedTotalMinor: Long,
  @SerialName("max_hold_minor") val maxHoldMinor: Long,
  val currency: String,
  @SerialName("shop_domain") val shopDomain: String,
  val seller: Seller? = null,
  @SerialName("returns_policy") val returnsPolicy: String? = null,
  @SerialName("expires_at") val expiresAt: String,
  val approval: CommerceApproval,
) {
  /** Whether this phone may offer Approve: the checkout lets a phone's fingerprint approve it. */
  val phoneApproves: Boolean get() = "phone_biometric" in approval.approveOn

  /** Whether the words this app draws are the words KIFF hashed: else nothing is signed. */
  val wordsMatch: Boolean get() = Commerce.wordsSha256(approval.words) == approval.wordsSha256

  /**
   * Every line of KIFF's words this screen draws, in order, as (key, text): each string key but the labels (`show_more`,
   * `show_less`, `prompt`), and `lines` and `charges` as rows. Null when any key is something the screen can't draw (an
   * object, a number, a malformed row): then the words it would sign aren't all on screen, and there's no Approve.
   */
  val drawn: List<Pair<String, String>>? get() {
    val out = mutableListOf<Pair<String, String>>()
    for ((key, value) in approval.words) {
      when (key) {
        in Commerce.APPROVAL_LABELS -> if ((value as? kotlinx.serialization.json.JsonPrimitive)?.isString != true) return null
        "lines", "charges" -> {
          val rows = value as? kotlinx.serialization.json.JsonArray ?: return null
          rows.forEach { row ->
            val o = row as? JsonObject ?: return null
            val name = (o["name"] as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { it.isString }?.content ?: return null
            val amount = (o["amount"] as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { it.isString }?.content ?: return null
            if (o.keys.any { it !in setOf("name", "quantity", "amount") }) return null
            // A quantity, when there is one, is text: anything else (a number, null, an object) is signed but not drawn as sent.
            val quantity = o["quantity"]?.let { q -> (q as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { it.isString }?.content ?: return null }
            out += key to listOfNotNull(name, quantity, amount).joinToString("  ")
          }
        }
        else -> {
          val text = (value as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { it.isString }?.content ?: return null
          if (text.isNotBlank()) out += key to text
        }
      }
    }
    return out.sortedBy { (key, _) -> Commerce.APPROVAL_ORDER.indexOf(key).let { if (it < 0) Commerce.APPROVAL_ORDER.size else it } }
  }

  /**
   * Whether this phone offers Approve: the checkout lets a phone's fingerprint approve it, the words drawn hash to
   * `words_sha256`, every word is on screen, the Card pays in the checkout's own currency, and the delivery address is there (KIFF signs it with the case; a purchase
   * drawn without it isn't the case approved).
   */
  val approvable: Boolean get() =
    phoneApproves && wordsMatch && drawn != null && cardCurrency == currency &&
      (approval.words["delivery"] as? kotlinx.serialization.json.JsonPrimitive)?.content?.isNotBlank() == true &&
      (approval.words["prompt"] as? kotlinx.serialization.json.JsonPrimitive)?.content?.isNotBlank() == true

  /**
   * What the phone signs to approve, behind the fingerprint: KIFF's purchase answer (contracts/purchase.json `answer`),
   * kiff.answer.v1's lines for this checkout's tenant and hold, then `purchase:<case_id>:<version>:<digest>`. Null when the
   * checkout isn't [approvable] here, or the case's id or digest isn't one: then there's no Approve.
   */
  fun answerMessage(signedAt: String): ByteArray? {
    if (!approvable) return null
    // The case's id, version and digest as PurchaseHold reads a held purchase's: anything else signs nothing.
    if (!Regex("^[A-Za-z0-9_-]{1,128}$").matches(id) || version < 1 || !Regex("^[0-9a-f]{64}$").matches(caseDigest)) return null
    val line = PurchaseHold.line(id, version, caseDigest)
    return KiffClient.answerMessage(
      tenant = tenant, exceptionId = hold.exceptionId, answer = "approve-once", nextStep = "", note = null,
      accountingVersion = hold.holdVersion, signedAt = signedAt, purchase = line,
    )
  }
}

@Serializable
data class TimelineEntry(val at: String, val words: String)

@Serializable
data class CommerceRefusal(
  val code: String,
  val words: String,
  /** Whether money moved: none, settled or unknown. While unknown, nothing is bought again. */
  val money: String,
  @SerialName("can_retry") val canRetry: Boolean = false,
  @SerialName("was_minor") val wasMinor: Long? = null,
  @SerialName("now_minor") val nowMinor: Long? = null,
  val currency: String? = null,
  @SerialName("next_steps") val nextSteps: List<CommerceNextStep> = emptyList(),
  @SerialName("card_window") val cardWindow: String? = null,
  @SerialName("limit_minor") val limitMinor: Long? = null,
) {
  val known: Boolean get() = code in Commerce.CODES
}

@Serializable
data class CommerceOrder(
  val id: String,
  @SerialName("case_digest") val caseDigest: String,
  val state: String,
  val payment: String,
  @SerialName("order_state") val orderState: String,
  val reconciliation: String,
  @SerialName("total_minor") val totalMinor: Long,
  val currency: String,
  val seller: Seller? = null,
  @SerialName("bought_for") val boughtFor: String,
  @SerialName("charged_by") val chargedBy: String? = null,
  @SerialName("statement_name") val statementName: String? = null,
  @SerialName("returns_to") val returnsTo: String? = null,
  @SerialName("disputes_to") val disputesTo: String? = null,
  @SerialName("receipt_url") val receiptUrl: String? = null,
  val timeline: List<TimelineEntry> = emptyList(),
  val words: String,
  val refusal: CommerceRefusal? = null,
)
