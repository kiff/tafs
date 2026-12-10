package bot.tafs.app

import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.TafItem
import bot.tafs.app.kiff.TafItemCard
import bot.tafs.app.kiff.TafItemPage
import bot.tafs.app.kiff.TafsCloud
import java.io.File
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A taf's items on Android, against tafs cloud's own contract (contracts/taf-item.json) and its one fixture set
 * (contracts/items-fixtures.json, written by tafs cloud from a fixed seed): every served item reads and makes a generic card; the
 * same item with its kind and look renamed makes the same card; a newer tafs cloud's item falls back; a link opens only as checked;
 * and no source reads an item's kind or look to choose a drawing. The same checks as the iPhone's `TafItemsTests`, Windows' and
 * Linux's. Fails when a link with user info opens (plant: the user info check removed), or when More draws an id twice.
 */
class TafItemsTest {
  private data class Fixture(val name: String, val served: JsonObject, val expect: String)

  private fun json(file: String) = KiffClient.json.parseToJsonElement(File("../../contracts/$file").readText()).jsonObject

  private fun JsonObject.s(name: String) = (this[name] as? JsonPrimitive)?.takeIf { it.isString }?.content
  private fun JsonObject.list(name: String) = (this[name] as? JsonArray).orEmpty()
  private fun JsonObject.with(name: String, value: JsonElement?) = JsonObject(if (value == null) this - name else this + (name to value))

  /**
   * Every item tafs cloud served in the fixtures, with its name and what it expects: the scenarios, the generated and hostile calls
   * that were kept, the newer tafs cloud's items, and the right-to-left viewer's.
   */
  private val fixtures: List<Fixture> by lazy {
    val f = json("items-fixtures.json")
    val all = mutableListOf<Fixture>()
    for (group in listOf("scenarios", "generated", "hostile", "served_only")) {
      for (x in f.list(group).map { it.jsonObject }) {
        (x["served"] as? JsonObject)?.let { all += Fixture("$group: ${x.s("name")}", it, x.s("expect") ?: "served") }
      }
    }
    for (viewer in f.list("right_to_left").map { it.jsonObject }) {
      for (x in viewer.list("items").map { it.jsonObject }) {
        (x["served"] as? JsonObject)?.let { all += Fixture("right_to_left: ${x.s("name")}", it, "served") }
      }
    }
    all
  }

  private fun item(served: JsonObject, name: String = "item"): TafItem = TafItem.read(served).also { assertNotNull(name, it) }!!

  private fun displays(served: JsonObject) = served.list("facts").mapNotNull { (it as? JsonObject)?.s("display") }

  private fun by(e: JsonElement?) = (e as? JsonObject)?.s("by") == "them"

  @Test fun everyServedFixtureReadsAndMakesACardWithAnIconAndAToneTheContractNames() {
    assertTrue("the fixture set", fixtures.size >= 15)
    for ((name, served) in fixtures) {
      val card = TafItemCard.of(item(served, name))
      assertTrue("$name: icon ${card.icon}", card.icon in TafItem.icons)
      assertTrue("$name: tone ${card.tone}", card.tone in TafItem.tones)
      assertFalse("$name: a title and a source line", card.title.text.isEmpty() || card.source.isEmpty())
    }
  }

  @Test fun eachScenarioDrawsEveryPartItServes() {
    val scenarios = fixtures.filter { it.name.startsWith("scenarios") }
    assertTrue(scenarios.size >= 10)
    for ((name, served) in scenarios) {
      val card = TafItemCard.of(item(served, name))
      assertEquals(name, served["headline"] == null, card.headline == null)
      assertEquals(name, served.list("facts").size, card.facts.size)
      assertEquals(name, served.list("steps").size, card.steps.size)
      assertEquals(name, served.list("links").size, card.links.size)
      assertEquals("$name: preview", served["preview"] == null, card.preview == null)
      // Every display is the one tafs cloud served, character for character.
      assertEquals(name, displays(served), card.facts.map { it.display })
    }
  }

  @Test fun theSameItemWithItsKindAndLookRenamedMakesTheSameCard() {
    for ((i, f) in fixtures.withIndex()) {
      val (name, served) = f
      val card = TafItemCard.of(item(served, name))
      var renamed = served.with("kind", JsonPrimitive("k${i}x7q2"))
      if (served["look"] != null) renamed = renamed.with("look", JsonPrimitive("l${i}x7q2"))
      assertEquals(name, card, TafItemCard.of(item(renamed, name)))
      // A look set on every item, of any length, or taken off every one, changes nothing: a read keyed on whether a look is there
      // would show here, not only in the source scan.
      for (look in listOf("x", "look-" + "z".repeat(40))) assertEquals("$name: with a look", card, TafItemCard.of(item(served.with("look", JsonPrimitive(look)))))
      assertEquals("$name: with no look", card, TafItemCard.of(item(served.with("look", null))))
    }
  }

  @Test fun aNewerTafsCloudsItemDrawsAsTheGenericCardsFallback() {
    val newer = fixtures.filter { it.expect == "generic" }
    assertTrue(newer.isNotEmpty())
    for ((name, served) in newer) {
      val it = item(served, name); val card = TafItemCard.of(it)
      if (it.icon !in TafItem.icons) assertEquals(name, "item", card.icon)
      if (it.state.tone !in TafItem.tones) assertEquals(name, "neutral", card.tone)
    }
  }

  @Test fun theIconsAndTonesAndroidKnowsAreExactlyTheContractsLists() {
    val c = json("taf-item.json")
    assertEquals(c.list("icons").map { it.jsonPrimitive.content }.toSet(), TafItem.icons)
    assertEquals(c.list("tones").map { it.jsonPrimitive.content }.toSet(), TafItem.tones)
  }

  @Test fun anActionIdThisAppDoesntKnowDrawsNoButton() {
    for ((name, served) in fixtures) assertTrue(name, TafItemCard.of(item(served, name)).actions.all { it.id in TafItem.knownActions })
    val with = fixtures.first().served.with(
      "actions", JsonArray(listOf(JsonObject(mapOf("id" to JsonPrimitive("refund_everything"), "label" to JsonPrimitive("Refund everything"))))),
    )
    assertEquals(1, item(with).actions.size)
    assertTrue(TafItemCard.of(item(with)).actions.isEmpty())
  }

  @Test fun aValueTheTafQuotedStaysMarkedAsQuoted() {
    val quoted = fixtures.flatMap { item(it.served, it.name).facts }.filter { it.by == "them" }
    assertTrue(quoted.isNotEmpty())
    assertTrue(quoted.all { it.quoted })
  }

  /** Someone else's words the taf quoted stay marked wherever the card draws them: the title, the note, a step and a text preview. */
  @Test fun wordsTheTafQuotedStayMarkedInEveryPartTheCardDraws() {
    var titles = 0
    for ((name, served) in fixtures) {
      val card = TafItemCard.of(item(served, name))
      assertEquals("$name: title", by(served["title"]), card.title.quoted)
      if (card.title.quoted) titles += 1
      card.note?.let { assertEquals("$name: note", by((served["state"] as? JsonObject)?.get("note")), it.quoted) }
      served.list("steps").zip(card.steps).forEach { (s, step) -> assertEquals("$name: step", by(s), step.by == "them") }
      (card.preview as? TafItem.Preview.Text)?.let { assertEquals("$name: preview", by(served["preview"]), it.line.quoted) }
    }
    assertTrue("a scenario whose title the taf quoted", titles > 0)
  }

  @Test fun aRightToLeftViewersDisplaysKeepTheirMarksAsServed() {
    var checked = 0
    for (viewer in json("items-fixtures.json").list("right_to_left").map { it.jsonObject }) {
      for (x in viewer.list("items").map { it.jsonObject }) {
        val served = x.getValue("served").jsonObject
        val it = item(served)
        assertEquals(displays(served), it.facts.map { f -> f.display })
        (served["headline"] as? JsonObject)?.s("display")?.let { h -> assertEquals(h, it.headline?.display) }
        checked += displays(served).size
      }
    }
    assertTrue("the right-to-left fixtures' displays", checked > 0)
  }

  /**
   * A product search (contracts/items-products.json, as tafs cloud serves it) draws its picks in the served order, each price as
   * the shop's `display`, "from" and the shop's earlier price only where served; a pick that doesn't read is left out, never the
   * list, and a list with none that read is drawn as nothing.
   */
  @Test fun aProductSearchDrawsItsPicksAsServed() {
    val served = json("items-products.json").getValue("served").jsonObject
    val products = item(served).preview as TafItem.Preview.Products
    assertEquals(listOf("prd_ex_a1", "prd_ex_b2", "prd_ex_a3"), products.picks.map { it.product })
    assertEquals(TafItem.Said("From the shops that answered, by price with delivery, delivery time and returns.", "tafs"), products.how)
    val a = products.picks[0]
    assertEquals(TafItem.Said("55\" 4K LED TV, model A", "them"), a.title)
    assertEquals(listOf("€379", "tv-shop-a.example", "€399"), listOf(a.price, a.shop, a.was))
    assertEquals(1, a.rank)
    assertFalse(a.from)
    assertTrue("a lowest-of-several price says from", products.picks[1].from)
    assertNull("no earlier price unless the shop states one", products.picks[1].was)
    assertEquals(products, TafItemCard.of(item(served)).preview)

    val items = served.getValue("preview").jsonObject.getValue("items").jsonArray
    val broken = items[1].jsonObject.with("price", JsonObject(emptyMap()))
    val one = served.with("preview", served.getValue("preview").jsonObject.with("items", JsonArray(listOf(items[0], broken))))
    assertEquals(listOf("prd_ex_a1"), (item(one).preview as TafItem.Preview.Products).picks.map { it.product })
    val none = served.with("preview", served.getValue("preview").jsonObject.with("items", JsonArray(listOf(broken))))
    assertEquals(TafItem.Preview.Unknown, item(none).preview)
  }

  /**
   * The picks as the contract allows them (contracts/taf-item.json, the `products` preview), read as the other apps read them:
   * no shop, a rank outside 1 to 8, both a rank and `late` or neither leaves that pick out; an earlier price in another currency
   * isn't drawn; the ranked picks come by rank, then the late finds.
   */
  @Test fun aProductSearchKeepsOnlyThePicksTheContractAllows() {
    val served = json("items-products.json").getValue("served").jsonObject
    val preview = served.getValue("preview").jsonObject
    val items = preview.getValue("items").jsonArray.map { it.jsonObject }
    fun picks(vararg list: JsonObject) =
      (item(served.with("preview", preview.with("items", JsonArray(list.toList())))).preview as? TafItem.Preview.Products)?.picks.orEmpty()
    val a = items[0]
    assertEquals("no shop", emptyList<TafItem.Preview.Pick>(), picks(a.with("shop_domain", null)))
    assertEquals("rank 9", emptyList<TafItem.Preview.Pick>(), picks(a.with("rank", JsonPrimitive(9))))
    assertEquals("rank 0", emptyList<TafItem.Preview.Pick>(), picks(a.with("rank", JsonPrimitive(0))))
    assertEquals("a rank and late", emptyList<TafItem.Preview.Pick>(), picks(a.with("late", JsonPrimitive(true))))
    assertEquals("neither", emptyList<TafItem.Preview.Pick>(), picks(a.with("rank", null)))
    val late = picks(a.with("rank", null).with("late", JsonPrimitive(true)).with("product", JsonPrimitive("prd_late"))).single()
    assertTrue(late.late)
    assertNull(late.rank)
    // An earlier price in another currency isn't the shop's claim about this price.
    val usd = a.getValue("was").jsonObject.let { w -> w.with("value", w.getValue("value").jsonObject.with("currency", JsonPrimitive("USD"))) }
    assertNull(picks(a.with("was", usd)).single().was)
    assertEquals("€399", picks(a).single().was)
    // By rank, then the late finds, whatever order they were served in.
    val lateFind = a.with("rank", null).with("late", JsonPrimitive(true)).with("product", JsonPrimitive("prd_late"))
    assertEquals(listOf("prd_ex_a1", "prd_ex_b2", "prd_ex_a3", "prd_late"), picks(lateFind, items[2], items[0], items[1]).map { it.product })
    // A rank drawn once: a second product with it is left out.
    assertEquals(listOf("prd_ex_a1"), picks(a, a.with("product", JsonPrimitive("prd_twin")).with("rank", JsonPrimitive(1))).map { it.product })
    // At most 12 read, as the contract's maxItems: the 13th is never drawn.
    val many = (1..13).map { n -> a.with("rank", null).with("late", JsonPrimitive(true)).with("product", JsonPrimitive("prd_$n")) }
    assertEquals(12, picks(*many.toTypedArray()).size)
    // `how` is required: without it the preview reads as unknown.
    assertEquals(TafItem.Preview.Unknown, item(served.with("preview", preview.with("how", null))).preview)
  }

  @Test fun aPreviewOfATypeThisAppDoesntKnowIsDrawnAsNothingAndTheItemStillReads() {
    val served = fixtures.first().served.with("preview", JsonObject(mapOf("type" to JsonPrimitive("hologram"), "src" to JsonPrimitive("x"))))
    val it = item(served)
    assertEquals(TafItem.Preview.Unknown, it.preview)
    assertNull(TafItemCard.of(it).preview)
  }

  @Test fun aLinkOpensOnlyOverHttpsToTheHostTheItemNames() {
    fun link(url: String) = TafItem.Link("Open", "admin.shopify.com", url)
    assertEquals("https://admin.shopify.com/store/x/orders/1?a=1#b", TafItem.opened(link("https://admin.shopify.com/store/x/orders/1?a=1#b")))
    // The host is compared as a host, whatever its case on either side.
    assertTrue(TafItem.opens(TafItem.Link("Open", "Booking.example.com", "https://booking.example.com/x")))
    assertTrue(TafItem.opens(link("https://ADMIN.Shopify.com/x")))
    // An escaped path opens as it was served, never escaped again.
    assertEquals("https://admin.shopify.com/a%20b", TafItem.opened(link("https://admin.shopify.com/a%20b")))
    for (refused in listOf(
      "http://admin.shopify.com/store", "https://evil.example/admin.shopify.com", "https://user@admin.shopify.com/",
      "https://user:pw@admin.shopify.com/", "https://admin.shopify.com:8443/", "https://admin.shopify.com:443/", "not a url",
      "javascript:alert(1)", "https:///x", "",
    )) assertFalse(refused, TafItem.opens(link(refused)))
    for ((name, served) in fixtures) for (l in item(served, name).links) assertTrue("$name: ${l.url}", TafItem.opens(l))
    // What opens is the address as it was checked: a served string another reader could take for another host either doesn't open
    // or opens as admin.shopify.com's own address.
    for (odd in listOf(
      "https://admin.shopify.com\\@evil.example/", "https://admin.shopify.com\\evil.example/", "https:admin.shopify.com/x",
      " https://admin.shopify.com/x", "https://admin.shopify.com\t/x", "https://evil.example#@admin.shopify.com/",
      "https://admin.shopify.com.evil.example/",
    )) {
      TafItem.opened(link(odd))?.let { assertTrue("$odd opens $it", it.startsWith("https://admin.shopify.com/")) }
    }
  }

  @Test fun itemsAreReadByTheTafsIdAPageAtATime() {
    assertEquals("/v1/tafs/taf%201/items", TafsCloud.itemsPathFor("taf 1"))
    assertEquals("/v1/tafs/taf_2/items?cursor=trip%3Ax", TafsCloud.itemsPathFor("taf_2", "trip:x"))
    val first = fixtures.first().served
    val one = TafItemPage.read(JsonObject(mapOf("items" to JsonArray(listOf(first)), "next" to JsonPrimitive("trip:x"))))
    assertEquals(1, one.items.size)
    assertEquals("trip:x", one.next)
    assertEquals("no items is an empty page", TafItemPage(), TafItemPage.read(JsonObject(emptyMap())))
    assertEquals("an empty next is none", null, TafItemPage.read(JsonObject(mapOf("next" to JsonPrimitive("")))).next)
  }

  /** More adds the next page under what's drawn; an item that changed between the reads and comes back on it is drawn once, where it already was. */
  @Test fun moreLeavesOutAnItemAlreadyDrawn() {
    val all = fixtures.filter { it.name.startsWith("scenarios") }.take(3).map { item(it.served, it.name) }
    assertEquals(3, all.size)
    val first = TafItemPage(listOf(all[0], all[1]), "c")
    val second = TafItemPage(listOf(all[1], all[2]))
    val drawn = second.after(first.items)
    assertEquals(listOf(all[0].id, all[1].id, all[2].id), drawn.map { it.id })
    assertEquals("no id twice", drawn.size, drawn.map { it.id }.toSet().size)
  }

  @Test fun anItemMissingWhatEveryCardNeedsIsLeftOutNeverThePage() {
    val good = fixtures.first().served
    val page = TafItemPage.read(JsonObject(mapOf("items" to JsonArray(listOf(
      good, good.with("title", null), good.with("id", JsonPrimitive("")), good.with("state", null), good.with("source", null),
      JsonPrimitive("not an item"),
    )))))
    assertEquals(1, page.items.size)
    assertNull(page.next)
  }

  /** A fact, step, link or action that doesn't read is left out of its list, never the item. */
  @Test fun aPartThatDoesntReadIsLeftOutOfItsListNeverTheItem() {
    val good = fixtures.first { it.served.list("facts").size >= 2 && it.served.list("steps").isNotEmpty() }.served
    val broken = good
      .with("facts", JsonArray(good.list("facts") + JsonPrimitive("x") + JsonObject(mapOf("display" to JsonPrimitive("no label")))))
      .with("steps", JsonArray(good.list("steps") + JsonObject(mapOf("text" to JsonPrimitive("no state")))))
      .with("links", JsonArray(listOf(JsonObject(mapOf("text" to JsonPrimitive("no url")))) + good.list("links")))
    val read = item(broken)
    assertEquals(good.list("facts").size, read.facts.size)
    assertEquals(good.list("steps").size, read.steps.size)
    assertEquals(good.list("links").size, read.links.size)
  }

  /**
   * tafs cloud's two marks for the card: `facts[].card` (the facts the card shows) and `steps[].current` (the step under way). Only a
   * JSON `true` is a mark. While tafs cloud marks no fact, the card shows every fact, as before; it never picks a step itself.
   */
  @Test fun theCardDrawsTheFactsAndTheStepTafsCloudMarks() {
    val fact = { label: String, card: String? ->
      """{"label":{"text":"$label","by":"taf"},"value":{"type":"text","text":"x"},"display":"x"${if (card == null) "" else ""","card":$card"""}}"""
    }
    val step = { text: String, tone: String, current: String? ->
      """{"text":"$text","by":"taf","state":{"code":"c","tone":"$tone"}${if (current == null) "" else ""","current":$current"""}}"""
    }
    val base = """"schema":1,"id":"i1","kind":"k","kind_label":{"text":"K","by":"taf"},"icon":"item","taf":"t",""" +
      """"title":{"text":"T","by":"taf"},"state":{"code":"done","tone":"done"},"source":{"line":"S"}"""
    fun read(facts: List<String>, steps: List<String>) = TafItemCard.of(
      item(KiffClient.json.parseToJsonElement("{" + base + ""","facts":[${facts.joinToString(",")}],"steps":[${steps.joinToString(",")}]}""").jsonObject),
    )

    // Marked: the card shows those; the opened item keeps every fact.
    val marked = read(listOf(fact("a", "true"), fact("b", "true"), fact("c", null), fact("d", "false")), emptyList())
    assertEquals(listOf("a", "b"), marked.cardFacts.map { it.label.text })
    assertEquals(4, marked.facts.size)
    // None marked (before tafs cloud serves the mark): every fact. A string "true" is no mark.
    assertEquals(3, read(listOf(fact("a", null), fact("b", "\"true\""), fact("c", "false")), emptyList()).cardFacts.size)

    // The step tafs cloud marks is the one named; with no mark, none, even while steps are under way.
    assertEquals("b", read(emptyList(), listOf(step("a", "done", null), step("b", "in_progress", "true"), step("c", "neutral", null))).currentStep?.text)
    assertNull(read(emptyList(), listOf(step("a", "done", null), step("b", "in_progress", null))).currentStep)
    assertNull(read(emptyList(), listOf(step("a", "in_progress", "\"true\""))).currentStep)
  }

  /**
   * No source reads an item's kind or look: the card is drawn from what was served, the same for every kind. Only the items' own
   * files are read; a door's or a run's kind elsewhere is another thing. Comments are not a read.
   */
  @Test fun noSourceReadsAnItemsKindOrLook() {
    val found = mutableListOf<String>()
    for (file in listOf("src/main/kotlin/bot/tafs/app/kiff/TafItem.kt", "src/main/kotlin/bot/tafs/app/views/TafItemViews.kt")) {
      File(file).readLines().forEachIndexed { n, line ->
        val code = line.substringBefore("//").let { if (it.trimStart().startsWith("*")) "" else it }
        for (word in listOf(".kind", ".look")) {
          var at = code.indexOf(word)
          while (at >= 0) {
            val after = code.getOrNull(at + word.length)
            if (after == null || !(after.isLetterOrDigit() || after == '_')) found += "$file:${n + 1}"
            at = code.indexOf(word, at + word.length)
          }
        }
      }
    }
    assertEquals(emptyList<String>(), found)
  }
}
