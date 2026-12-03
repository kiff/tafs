package bot.tafs.app

import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.AppModel
import bot.tafs.app.billing.PlanChange
import bot.tafs.app.billing.Purchases
import bot.tafs.app.billing.Replacement
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.Offering
import bot.tafs.app.model.Res
import java.io.File
import java.time.Instant
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * The shared buy vector (vectors/offering-buy.json), Google Play's cases: what the plan cards draw for each item KIFF lists, and
 * what tapping one buys through Play, from KIFF's answer (a contract file with the case's pointers set and removed) and what
 * this Play account holds for this KIFF account. So Android never starts a second subscription beside the one it should replace.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class OfferingBuyVectorTest {
  @Before fun words() = Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))

  private val vector = KiffClient.json.parseToJsonElement(File("../../vectors/offering-buy.json").readText()).jsonObject
  private val cases = vector.getValue("cases").jsonArray.map { it.jsonObject }.filter {
    contract(it).getValue("answer").jsonObject["channel"]?.jsonPrimitive?.content == "google"
  }

  private fun contract(c: JsonObject) = KiffClient.json.parseToJsonElement(File("../../" + c.getValue("contract").jsonPrimitive.content).readText()).jsonObject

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

  /** The case's answer: the contract's, its pointers set first, then removed in the order given. */
  private fun answer(c: JsonObject): JsonElement {
    var doc: JsonElement = contract(c).getValue("answer")
    c["set"]?.jsonObject?.forEach { (pointer, value) -> doc = at(doc, tokens(pointer), value) }
    c["remove"]?.jsonArray?.forEach { doc = at(doc, tokens(it.jsonPrimitive.content), null) }
    return doc
  }

  /** What a card draws for an item, as PlanCards does: Current plan, Choose, or no button. */
  private fun draw(o: Offering) = o.items.associate { it.id to (if (it.current) "current" else if (o.buyable(it)) "choose" else "none") }

  private suspend fun model(answer: JsonElement, owns: String?, trial: Boolean, play: FakePlayStore): AppModel {
    val transport = FakeTransport()
    val secrets = InMemorySecretStore()
    val signer = softwareSigner(FakeAuthenticator())
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme"}""")
    transport.answer("GET /v1/home", 200, """{"tafs":[],"others":[],"removing":[]}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/access", 200, """{"agents":{}}""")
    transport.answer("GET /v1/me/usage", 200, """{"plan":"solo","billing":{"source":"google"},
      "store":{"app_account_token":"acct_1","google_solo_product":"bot.tafs.solo.monthly","plans":[]}}""")
    transport.answer("GET /v1/usage/balance", 200, """{"balance":{"state":"ok","words":"Solo","buy":{"packs":true,"tiers":true}},"plan_line":"Solo"}""")
    transport.answer("GET /v1/offering", 200, answer.toString())
    transport.answer("POST /v1/me/billing/google/purchases", 200, "{}")
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    secrets.save(KiffClient.fingerprint(signer.approvalPublicKeyDER), AppModel.APPROVAL_KEYED)
    // Play's offers: with a free trial for this person where the case says the store offers one.
    if (trial) play.listed = { ids -> ids.map { bot.tafs.app.billing.StoreProduct(it, it, "€4.99", period = "month", freeTrial = "1 week") } }
    // What this Play account holds: for this KIFF account when the case says so, and the current plan for another one besides.
    owns?.let { play.subscriptions += Triple(it, "acct_1", "tok_owned") }
    play.subscriptions += Triple("bot.tafs.solo.monthly", "acct_other", "tok_other")
    val m = AppModel(
      null, signer, KiffClient(transport), bot.tafs.app.kiff.TafsCloud(transport), secrets,
      clock = { Instant.parse("2026-12-03T09:00:00Z") }, sampleReplyDelayMs = 0, purchases = Purchases(play), playBilling = true,
    )
    m.restore()
    m.refreshUsage()
    return m
  }

  @Test fun everyGooglePlayCaseDrawsAndBuysAsTheVectorSays() = runTest {
    // Every Google Play case runs: an exact count, so a case added to the vector is never skipped here unseen.
    assertEquals(17, cases.size)
    assertTrue("a case with a free trial is among them", cases.any { it.getValue("store").jsonObject["trial"]?.jsonPrimitive?.content == "true" })
    assertEquals(listOf("charge_full_price", "deferred"), vector.getValue("google_modes").jsonArray.map { it.jsonPrimitive.content })
    vector.getValue("google_modes").jsonArray.forEach { assertTrue(Replacement.mode(it.jsonPrimitive.content) != null) }
    for (c in cases) {
      val name = c.getValue("name").jsonPrimitive.content
      val a = answer(c)
      val o = KiffClient.json.decodeFromJsonElement(Offering.serializer(), a)
      val expect = c.getValue("expect").jsonObject
      assertEquals(name, expect.getValue("draw").jsonObject.mapValues { it.value.jsonPrimitive.content }, draw(o))

      val store = c.getValue("store").jsonObject
      val owns = store["owns"]?.takeIf { it !is JsonNull }?.jsonPrimitive?.content
      val play = FakePlayStore()
      val trial = store["trial"]?.jsonPrimitive?.content == "true"
      val m = model(a, owns, trial, play)
      if (trial) assertTrue(name, m.state.value.storeProducts.values.any { it.freeTrial != null })
      m.buyOffered(c.getValue("tap").jsonPrimitive.content)
      val tap = expect.getValue("tap").jsonObject
      when (tap.getValue("do").jsonPrimitive.content) {
        "purchase" -> {
          assertEquals(name, listOf(tap.getValue("product").jsonPrimitive.content to "acct_1"), play.asked)
          assertEquals(name, listOf<PlanChange?>(null), play.changes)
        }
        "replace" -> {
          assertEquals(name, listOf(tap.getValue("to").jsonPrimitive.content to "acct_1"), play.asked)
          val mode = Replacement.mode(tap.getValue("mode").jsonPrimitive.content)!!
          assertEquals(name, listOf<PlanChange?>(PlanChange("tok_owned", mode)), play.changes)
          assertEquals(name, tap.getValue("from").jsonPrimitive.content, owns)
        }
        else -> assertTrue("$name: nothing is bought", play.asked.isEmpty())
      }
    }
  }
}
