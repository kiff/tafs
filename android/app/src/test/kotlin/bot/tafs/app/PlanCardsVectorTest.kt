package bot.tafs.app

import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.billing.StoreProduct
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.Offering
import bot.tafs.app.model.Res
import bot.tafs.app.views.CardSlot
import bot.tafs.app.views.builds
import bot.tafs.app.views.cardLines
import bot.tafs.app.views.cardPrice
import bot.tafs.app.views.cardSlot
import java.io.File
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * The shared plan cards vector (vectors/plan-cards.json), Google Play's cases: what each plan card draws in its button's place, whether
 * it draws Play's price, its "Everything in …, plus:" heading and its lines, from KIFF's answer (vectors/offering-buy.json's case it
 * starts from, then its own pointers) and what Play priced. The same file every app reads, so the five plan screens can't drift.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class PlanCardsVectorTest {
  @Before fun words() = Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))

  private fun read(path: String) = KiffClient.json.parseToJsonElement(File("../../$path").readText()).jsonObject
  private val buy = read("vectors/offering-buy.json").getValue("cases").jsonArray.associate { it.jsonObject.getValue("name").jsonPrimitive.content to it.jsonObject }
  private val cases = read("vectors/plan-cards.json").getValue("cases").jsonArray.map { it.jsonObject }.filter {
    it["app"] == null && read(from(it).getValue("contract").jsonPrimitive.content).getValue("answer").jsonObject["channel"]?.jsonPrimitive?.content == "google"
  }

  private fun from(c: JsonObject) = buy.getValue(c.getValue("from").jsonPrimitive.content)

  /** RFC 6901 tokens of a pointer. */
  private fun tokens(pointer: String) = pointer.split("/").drop(1).map { it.replace("~1", "/").replace("~0", "~") }

  /** [doc] with [value] at [path] (null: removed there), copying only what's on the way. */
  private fun at(doc: JsonElement, path: List<String>, value: JsonElement?): JsonElement {
    val key = path.first()
    return when (doc) {
      is JsonObject -> {
        val rest = doc.toMutableMap()
        if (path.size == 1) { if (value == null) { check(key in rest) { "no $key" }; rest.remove(key) } else rest[key] = value }
        else rest[key] = at(rest.getValue(key), path.drop(1), value)
        JsonObject(rest)
      }
      is JsonArray -> {
        val rest = doc.toMutableList()
        val i = key.toInt()
        if (path.size == 1) { if (value == null) rest.removeAt(i) else rest[i] = value } else rest[i] = at(rest[i], path.drop(1), value)
        JsonArray(rest)
      }
      else -> error("no ${path.joinToString("/")}")
    }
  }

  /** A case's pointers on [doc]: set first, then removed in the order given. */
  private fun apply(doc: JsonElement, c: JsonObject): JsonElement {
    var d = doc
    c["set"]?.jsonObject?.forEach { (pointer, value) -> d = at(d, tokens(pointer), value) }
    c["remove"]?.jsonArray?.forEach { d = at(d, tokens(it.jsonPrimitive.content), null) }
    return d
  }

  /** The case's answer: offering-buy's case on its contract, then this case's own pointers. */
  private fun answer(c: JsonObject): Offering {
    val base = from(c)
    val doc = apply(apply(read(base.getValue("contract").jsonPrimitive.content).getValue("answer"), base), c)
    return KiffClient.json.decodeFromJsonElement(Offering.serializer(), doc)
  }

  /** What Play priced: the case's `priced` ids (absent: every product KIFF names), each with Play's period unless in `no_period`. */
  private fun products(c: JsonObject, o: Offering): Map<String, StoreProduct> {
    val ids = c["priced"]?.jsonArray?.map { it.jsonPrimitive.content } ?: o.items.mapNotNull { it.product }
    val noPeriod = c["no_period"]?.jsonArray?.map { it.jsonPrimitive.content }.orEmpty()
    return ids.associateWith { StoreProduct(it, it, "$9.99", period = if (it in noPeriod) null else "month") }
  }

  private val slots = mapOf(
    CardSlot.CHOOSE to "choose", CardSlot.CURRENT to "current", CardSlot.SCHEDULED to "scheduled", CardSlot.BILLED_ELSEWHERE to "billed_elsewhere",
    CardSlot.NOT_PRICED to "not_priced", CardSlot.NOT_AVAILABLE to "not_available",
  )

  @Test fun everyGooglePlayCaseDrawsItsCardsAsTheVectorSays() {
    // An exact count, so a case added to the vector is never skipped here unseen.
    assertEquals(19, cases.size)
    for (c in cases) {
      val name = c.getValue("name").jsonPrimitive.content
      val o = answer(c)
      val products = products(c, o)
      val expect = c.getValue("expect").jsonObject
      val plans = o.plans
      val want = expect.getValue("cards").jsonArray.map { card ->
        val k = card.jsonObject
        listOf(
          k.getValue("id").jsonPrimitive.content,
          k.getValue("slot").jsonPrimitive.content,
          k["price"]?.takeIf { it !is JsonNull }?.jsonPrimitive?.content,
          k["everything_in"]?.takeIf { it !is JsonNull }?.jsonPrimitive?.content,
          k.getValue("lines").jsonArray.map { it.jsonPrimitive.content },
        )
      }
      val got = plans.mapIndexed { i, plan ->
        val before = plans.getOrNull(i - 1)
        listOf(
          plan.id,
          slots.getValue(cardSlot(plan, o, products)),
          cardPrice(plan, o, products)?.let { "store" },
          before?.takeIf { builds(plan, it) }?.id,
          cardLines(plan, before),
        )
      }
      assertEquals(name, want, got)
      expect["none"]?.let { assertEquals(name, it.jsonPrimitive.content.toBoolean(), plans.isEmpty() && o.words.none != null) }
    }
  }
}
