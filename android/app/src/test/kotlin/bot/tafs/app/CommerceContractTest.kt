package bot.tafs.app

import bot.tafs.app.kiff.Commerce
import bot.tafs.app.kiff.CommerceCart
import bot.tafs.app.kiff.CommerceCheckout
import bot.tafs.app.kiff.CommerceEvent
import bot.tafs.app.kiff.CommerceOrder
import bot.tafs.app.kiff.CommerceProduct
import bot.tafs.app.kiff.CommerceRefusal
import bot.tafs.app.kiff.CommerceSearch
import bot.tafs.app.kiff.KiffClient
import java.io.File
import kotlinx.serialization.KSerializer
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The commerce contract (contracts/commerce-v1.json, docs/commerce.md): every example fixture, read with the app's own decoder,
 * as the screens draw it. A fixture whose shape changed fails here first.
 */
class CommerceContractTest {
  private fun fixture(name: String): JsonObject =
    KiffClient.json.parseToJsonElement(File("../../contracts/commerce-v1-fixtures/$name").readText()).jsonObject

  private fun <T> read(s: KSerializer<T>, e: JsonElement?): T = KiffClient.json.decodeFromJsonElement(s, e!!)

  private fun events(o: JsonObject) = read(ListSerializer(CommerceEvent.serializer()), o["events"])

  @Test fun everyFixtureIsExampleData() {
    File("../../contracts/commerce-v1-fixtures").listFiles()!!.filter { it.extension == "json" }.forEach {
      assertEquals(it.name, "true", fixture(it.name)["example_data"]!!.jsonPrimitive.content)
    }
  }

  @Test fun theCurrencyTableIsTheContracts() {
    val contract = KiffClient.json.parseToJsonElement(File("../../contracts/commerce-v1.json").readText()).jsonObject
    val table = contract["money"]!!.jsonObject["minor_unit_digits"]!!.jsonObject.mapValues { it.value.jsonPrimitive.int }
    assertEquals(table, Commerce.MINOR_DIGITS)
    table.forEach { (code, digits) -> assertEquals(code, digits, Commerce.minorDigits(code)) }
    assertNull("three minor digits are refused in v1", Commerce.money(1000, "KWD"))
    assertNull("not a currency", Commerce.money(1000, "EURO"))
    assertNull("no currency", Commerce.money(1000, null))
    assertEquals("JPY has none", 0, Commerce.money(15000, "JPY")!!.scale)
  }

  @Test fun theSearchAndItsShopLinesEndHonestly() {
    val f = fixture("search-shop-lines.json")
    val search = read(CommerceSearch.serializer(), f["search"])
    assertTrue(search.ack.isNotBlank())
    val lines = events(f).mapNotNull { it.shopLine }
    assertEquals(setOf("searching", "found", "slow", "stopped", "timed_out", "none"), lines.map { it.state }.toSet())
    lines.forEach { assertTrue(it.shopDomain, it.words.isNotBlank()) }
    val stopped = lines.single { it.state == "stopped" }
    assertEquals("bot_check", stopped.reason)
    assertTrue("a bot check is final", stopped.final)
    assertEquals("and offers the person's own Chrome", listOf("open_in_your_chrome"), stopped.nextSteps.map { it.kind })
    lines.filter { it.state == "none" }.forEach { assertTrue("none only for a shop that answered", it.final && it.reason == null) }
  }

  @Test fun resultsAreNumberedCardsWithTheirPrices() {
    val cards = events(fixture("results-cards.json")).mapNotNull { it.product }
    assertEquals(listOf(1, 2, 3), cards.map { it.rank })
    cards.forEach { card ->
      assertNotNull(card.id, card.price)
      assertTrue("the link is the shop's own", card.url.startsWith("https://") && card.url.contains(card.shop.domain))
    }
  }

  /** The contract's `links` rule: a product is drawn only when its link is a clean https address on its own shop. */
  @Test fun aProductIsDrawnOnlyWithItsLinkOnItsShop() {
    val cards = events(fixture("results-cards.json")).mapNotNull { it.product }
    cards.forEach { assertTrue(it.url, bot.tafs.app.views.commerceLinkOnShop(it)) }
    val card = cards.first()
    val on = { url: String -> bot.tafs.app.views.commerceLinkOnShop(card.copy(url = url)) }
    assertTrue("a subdomain of the shop", on("https://m.${card.shop.domain}/p/1"))
    assertFalse("another shop", on("https://other-shop.example/p/1"))
    assertFalse("a look-alike that only contains the name", on("https://${card.shop.domain}.evil.example/p/1"))
    assertFalse("plain http", on("http://${card.shop.domain}/p/1"))
    assertFalse("a tracking redirect elsewhere", on("https://track.example/r?u=https://${card.shop.domain}"))
  }

  @Test fun aLateLowerPriceNamesTheCardItBeatsAndHasNoRank() {
    val shown = events(fixture("results-cards.json")).mapNotNull { it.product }.associateBy { it.id }
    val late = events(fixture("late-lower-price.json")).mapNotNull { it.late }
    val lower = late.single { it.kind == "lower_price" }
    assertNull(lower.product.rank)
    val beaten = shown[lower.beatsProductId]!!
    assertEquals("was is the beaten card's price", beaten.priceMinor, lower.wasMinor)
    assertTrue(lower.product.priceMinor < beaten.priceMinor)
    val more = late.single { it.kind == "more_found" }
    assertNull(more.beatsProductId)
    assertNull(more.wasMinor)
  }

  @Test fun theProductDetailAndItsLinkSheet() {
    val f = fixture("product-detail.json")
    val p = read(CommerceProduct.serializer(), f["product"])
    assertTrue(p.imageRefs.isNotEmpty())
    assertTrue(p.seller!!.legalName.isNotBlank() && !p.returnsPolicy.isNullOrBlank())
    val sheet = f["link_sheet"]!!.jsonObject
    assertEquals(p.shop.domain, sheet["domain"]!!.jsonPrimitive.content)
    assertEquals(p.url, sheet["address"]!!.jsonPrimitive.content)
  }

  /**
   * A shop may not state who sells or its returns (`rules.seller_unstated`): both read as null, and Approve stays allowed, the
   * guard being KIFF's merchant check at authorization, not page text. The delivery address is still required.
   */
  @Test fun aShopThatDoesntStateItsSellerOrReturnsStillReads() {
    val p = read(CommerceProduct.serializer(), fixture("product-detail.json")["seller_unstated"])
    assertNull(p.seller)
    assertNull(p.returnsPolicy)
    val c = read(CommerceCheckout.serializer(), fixture("approval.json")["seller_unstated"])
    assertNull(c.seller)
    assertNull(c.returnsPolicy)
    assertTrue("every word drawn, delivery there: Approve", c.wordsMatch && c.drawn != null && c.approvable)
  }

  @Test fun anEstimateOffersNoApproveAndASignedCartDoes() {
    val estimate = read(CommerceCart.serializer(), fixture("cart-estimate.json")["cart"])
    assertFalse(estimate.signed)
    val priced = read(CommerceCart.serializer(), fixture("cart-priced.json")["cart"])
    assertTrue(priced.signed)
    listOf(estimate, priced).forEach { c ->
      val lines = c.lines.sumOf { it.unitMinor * it.qty }
      assertEquals("lines plus delivery minus discounts", lines + (c.deliveryMinor ?: 0) - c.discountsMinor, c.totalMinor)
    }
  }

  /**
   * Approve signs KIFF's purchase answer for the checkout's tenant, hold and case, exactly the contract's vector; only when the
   * words the app draws hash to `words_sha256`. A phone-only checkout and a key-only one say who approves.
   */
  @Test fun approveSignsKiffsPurchaseAnswerForTheWordsDrawn() {
    val f = fixture("approval.json")
    val checkout = read(CommerceCheckout.serializer(), f["checkout"])
    assertTrue(checkout.wordsMatch)
    val answer = f["answer"]!!.jsonObject
    val message = checkout.answerMessage(answer["signed_at"]!!.jsonPrimitive.content)
    assertEquals(answer["message"]!!.jsonPrimitive.content, message!!.decodeToString())

    val otherWords = checkout.copy(approval = checkout.approval.copy(words = JsonObject(checkout.approval.words + ("total" to kotlinx.serialization.json.JsonPrimitive("€1.00")))))
    assertFalse("words that aren't the ones hashed", otherWords.wordsMatch)
    assertNull("sign nothing", otherWords.answerMessage("2026-11-29T15:31:01Z"))
    assertNull("a digest that isn't one", checkout.copy(caseDigest = "nope").answerMessage("2026-11-29T15:31:01Z"))

    val phoneOnly = read(CommerceCheckout.serializer(), f["phone_only"])
    assertTrue(phoneOnly.phoneApproves && phoneOnly.wordsMatch)
  }

  /**
   * The approval screen draws every line it would sign: each string key of KIFF's words but the labels, and every row of lines
   * and charges. A key it can't draw, a missing delivery address or another currency than the Card's leaves no Approve.
   */
  @Test fun everyWordSignedIsDrawnAndOnlyThenApproved() {
    val f = fixture("approval.json")
    listOf("checkout", "phone_only").forEach { name ->
      val c = read(CommerceCheckout.serializer(), f[name])
      val drawn = c.drawn!!.map { it.second }
      c.approval.words.forEach { (key, value) ->
        if (key in Commerce.APPROVAL_LABELS) return@forEach
        when (value) {
          is kotlinx.serialization.json.JsonPrimitive -> assertTrue("$name: $key drawn", value.content.isBlank() || value.content in drawn)
          is kotlinx.serialization.json.JsonArray -> value.forEach { row ->
            val amount = row.jsonObject["amount"]!!.jsonPrimitive.content
            assertTrue("$name: a row of $key drawn", drawn.any { it.contains(amount) && it.contains(row.jsonObject["name"]!!.jsonPrimitive.content) })
          }
          else -> throw AssertionError("$name: $key is neither a line nor rows")
        }
      }
      assertTrue(name, c.approvable)
    }
    val c = read(CommerceCheckout.serializer(), f["checkout"])
    fun with(words: JsonObject) = c.copy(approval = c.approval.copy(words = words, wordsSha256 = Commerce.wordsSha256(words)))
    val noDelivery = with(JsonObject(c.approval.words - "delivery"))
    assertTrue("hashes still match", noDelivery.wordsMatch)
    assertFalse("no delivery, no Approve", noDelivery.approvable)
    assertNull(noDelivery.answerMessage("2026-11-29T15:31:01Z"))
    val undrawable = with(JsonObject(c.approval.words + ("extra" to kotlinx.serialization.json.buildJsonObject { put("x", kotlinx.serialization.json.JsonPrimitive("y")) })))
    assertNull("a key the screen can't draw", undrawable.drawn)
    assertFalse(undrawable.approvable)
    // A row of lines is drawn whole or not at all: only name, quantity and amount, and a quantity, when there is one, as text.
    fun row(vararg fields: Pair<String, kotlinx.serialization.json.JsonElement>) =
      with(JsonObject(c.approval.words + ("lines" to kotlinx.serialization.json.JsonArray(listOf(JsonObject(mapOf(*fields)))))))
    val tv = "name" to kotlinx.serialization.json.JsonPrimitive("TV")
    val price = "amount" to kotlinx.serialization.json.JsonPrimitive("€379.00")
    assertTrue("a clean row", row(tv, "quantity" to kotlinx.serialization.json.JsonPrimitive("1"), price).approvable)
    assertTrue("a row without a quantity", row(tv, price).approvable)
    assertNull("a field the screen doesn't draw", row(tv, price, "note" to kotlinx.serialization.json.JsonPrimitive("non-refundable")).drawn)
    assertNull("a quantity as a number", row(tv, "quantity" to kotlinx.serialization.json.JsonPrimitive(2), price).drawn)
    assertNull("a quantity as null", row(tv, "quantity" to kotlinx.serialization.json.JsonNull, price).drawn)
    assertNull("a quantity as an object", row(tv, "quantity" to JsonObject(mapOf("n" to kotlinx.serialization.json.JsonPrimitive("3"))), price).drawn)
    assertFalse(row(tv, "quantity" to JsonObject(emptyMap()), price).approvable)
    val later = with(JsonObject(c.approval.words + ("new_line" to kotlinx.serialization.json.JsonPrimitive("A line KIFF adds later"))))
    assertTrue("a string KIFF adds later is drawn, not dropped", later.drawn!!.any { it.second == "A line KIFF adds later" } && later.approvable)
    assertFalse("another currency than the Card's isn't served", c.copy(cardCurrency = "GBP").approvable)
    assertFalse("a Card's currency not stated fails closed", c.copy(cardCurrency = null).approvable)
    assertNull(c.copy(cardCurrency = null).answerMessage("2026-11-29T15:31:01Z"))
    val other = read(CommerceCheckout.serializer(), f["other_currency"]!!.jsonObject["checkout"] ?: f["other_currency"])
    assertFalse("the fixture's GBP shop on a EUR Card", other.approvable)
  }

  @Test fun everyRefusalCodeIsOneTheAppActsOn() {
    val contract = KiffClient.json.parseToJsonElement(File("../../contracts/commerce-v1.json").readText()).jsonObject
    val codes = (contract["refusal_codes"] as kotlinx.serialization.json.JsonArray).map { it.jsonObject["code"]!!.jsonPrimitive.content }.toSet()
    assertEquals("the app's codes are the contract's", codes, Commerce.CODES)
    val refusals = read(ListSerializer(CommerceRefusal.serializer()), fixture("refusals.json")["refusals"])
    assertTrue("every fixture's code is the contract's", codes.containsAll(refusals.map { it.code }))
    refusals.forEach { r ->
      assertTrue(r.code, r.known && r.words.isNotBlank())
      assertTrue(r.code, r.money in setOf("none", "settled", "unknown"))
      r.nextSteps.forEach { assertTrue(r.code, it.label.isNotBlank()) }
    }
    val unknown = refusals.single { it.code == "payment_unknown" }
    assertEquals("while money is unknown, nothing is bought again", "unknown", unknown.money)
    assertFalse(unknown.canRetry)
    val changed = refusals.single { it.code == "total_changed" }
    assertNotNull(Commerce.money(changed.wasMinor!!, changed.currency))
    assertNotNull(Commerce.money(changed.nowMinor!!, changed.currency))
  }

  @Test fun everyOrderReads() {
    val orders = read(ListSerializer(CommerceOrder.serializer()), fixture("orders.json")["orders"])
    assertTrue(orders.size >= 9)
    orders.forEach { o ->
      assertTrue(o.id, o.words.isNotBlank())
      assertNotNull(o.id, Commerce.money(o.totalMinor, o.currency))
    }
  }

  @Test fun theRegionsReadInTheirOwnCurrencyAndLocale() {
    val regions = fixture("regions.json")["regions"]!! as kotlinx.serialization.json.JsonArray
    val read = regions.map { r ->
      val search = read(CommerceSearch.serializer(), r.jsonObject["search"])
      val products = events(r.jsonObject).mapNotNull { it.product }
      products.forEach { assertNotNull(search.locale, it.price) }
      read(CommerceRefusal.serializer(), r.jsonObject["refusal"])
      search.locale to search.currency
    }
    assertEquals(listOf("ja-JP" to "JPY", "ar-AE" to "AED"), read)
  }
}
