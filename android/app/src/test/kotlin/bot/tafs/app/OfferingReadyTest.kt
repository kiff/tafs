package bot.tafs.app

import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.OfferItem
import bot.tafs.app.kiff.Offering
import bot.tafs.app.kiff.OfferingWords
import bot.tafs.app.kiff.Ready
import java.io.File
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * KIFF's offering on Google Play and tafs cloud's "Get tafs ready" steps, read from their contracts as the server writes them
 * (contracts/kiff-offering-*.json, contracts/tafs-ready*.json). The app draws them as sent: it decides no plan, price, change or
 * step of its own.
 */
class OfferingReadyTest {
  private fun answer(name: String) = File("../../contracts/$name.json").readText().let { KiffClient.json.parseToJsonElement(it).jsonObject["answer"]!! }
  private fun offering(name: String) = KiffClient.json.decodeFromJsonElement(Offering.serializer(), answer(name))
  private fun ready(name: String) = KiffClient.json.decodeFromJsonElement(Ready.serializer(), answer(name))

  @Test fun playsOfferingIsReadWithKiffsChangeAndReplacementAndNoPrice() {
    val o = offering("kiff-offering-google")
    assertEquals("google", o.store)
    assertEquals(listOf("solo", "solo_plus", "solo_max"), o.plans.map { it.id })
    assertEquals(listOf("credits-500", "credits-1500"), o.packs.map { it.id })
    // The plan this account is on, and the two it can change to, each with Play's mode in KIFF's word.
    assertTrue(o.plans.single { it.current }.id == "solo")
    val plus = o.plans.single { it.id == "solo_plus" }
    assertEquals("upgrade", plus.change)
    assertEquals("charge_full_price", plus.googleReplacement)
    assertEquals("bot.tafs.soloplus.monthly", plus.product)
    assertTrue(plus.buy)
    // KIFF's bar share, never computed here: Solo 4, Plus 25, Max 100 against the largest plan listed.
    assertEquals(listOf(4, 25, 100), o.plans.map { it.barPct })
    // The card that opens first is the one KIFF features.
    assertEquals("solo_plus", o.opening?.id)
    // With none featured, the first plan listed (the contract, iOS), never the current one ahead of it.
    val unfeatured = o.items.map { it.copy(featured = false) }
    val maxFirst = o.copy(items = unfeatured.filter { it.id == "solo_max" } + unfeatured.filterNot { it.id == "solo_max" })
    assertEquals("solo_max", maxFirst.opening?.id)
    // Play's own subscriptions page, only because Play bills this plan; and Play's own renewal line.
    assertEquals("google", o.billedBy)
    assertTrue(o.manageUrl!!.startsWith("https://play.google.com/"))
    assertFalse(o.billedElsewhere)
    assertTrue(o.words.renews!!.contains("Google Play"))
    // KIFF doesn't sell the First month pack on Google Play (its google switch is off), so no pack here is bought once.
    assertFalse(o.packs.any { it.once })
    // No price anywhere: Play's local price fills each button.
    assertFalse(File("../../contracts/kiff-offering-google.json").readText().contains("\"price\""))
  }

  @Test fun whetherVatIsIncludedIsKiffsWordForTheCountry() {
    // A US buyer on Play, where tax is added at checkout: "a month". An FR buyer on the App Store: "a month, VAT included".
    val google = offering("kiff-offering-google")
    assertEquals("US", google.country)
    assertEquals("a month", google.words.perMonth)
    val apple = offering("kiff-offering-apple")
    assertEquals("FR", apple.country)
    assertEquals("a month, VAT included", apple.words.perMonth)
  }

  @Test fun onlyAPlayCountryOfTwoCapitalsIsSent() {
    assertEquals("/v1/offering?channel=google&country=FR", OfferingWords.path("FR"))
    assertEquals("/v1/offering?channel=google", OfferingWords.path(null))
    assertEquals("/v1/offering?channel=google", OfferingWords.path("fr"))
    assertEquals("/v1/offering?channel=google", OfferingWords.path("FR&channel=web"))
  }

  @Test fun nothingOnSaleIsKiffsLineAndNoBuy() {
    val o = offering("kiff-offering-none")
    assertTrue(o.items.isEmpty())
    assertNull(o.opening)
    assertTrue(o.words.none!!.isNotBlank())
  }

  @Test fun aPlanAnotherStoreBillsIsChangedThereNeverBoughtHere() {
    val o = offering("kiff-offering-apple-billed-elsewhere")
    assertTrue(o.billedElsewhere)
    assertTrue(o.words.billedElsewhere!!.isNotBlank())
    // The plans stay listed, the current one marked, and none can be changed from here.
    assertTrue(o.plans.any { it.current })
    assertTrue(o.plans.none { it.change != null || it.googleReplacement != null })
    assertNull(o.manageUrl)
  }

  @Test fun anItemOfAKindTheAppDoesntKnowIsNeitherAPlanNorAPack() {
    val o = Offering(items = listOf(OfferItem(id = "x", kind = "seat", name = "X"), OfferItem(id = "solo", kind = OfferItem.PLAN, name = "Solo")))
    assertEquals(listOf("solo"), o.plans.map { it.id })
    assertTrue(o.packs.isEmpty())
  }

  @Test fun aNewAccountHasEveryStepToDo() {
    val r = ready("tafs-ready")
    assertEquals(listOf("plan", "alerts", "app", "job", "card"), r.required.map { it.id })
    assertEquals(listOf("chrome", "computer", "watch"), r.shown.filter { it.optional }.map { it.id })
    assertEquals(0, r.done)
    assertFalse(r.complete)
  }

  @Test fun anUnreadableStepIsToDoNeverDone() {
    val r = ready("tafs-ready-some")
    val app = r.shown.single { it.id == "app" }
    assertEquals("unknown", app.state)
    assertFalse(app.done)
    // plan, alerts and card done; app unknown and job to do: 3 of 5, whatever the hint says.
    assertEquals(3, r.done)
    assertEquals(5, r.required.size)
    assertFalse(r.complete)
  }

  @Test fun aStepIdTheAppDoesntKnowIsLeftOutAndNotCounted() {
    val r = KiffClient.json.decodeFromString(Ready.serializer(), """{"steps":[{"id":"plan","state":"done"},{"id":"brand","state":"todo"},{"id":"alerts","state":"done"},{"id":"app","state":"done"},{"id":"job","state":"done"},{"id":"card","state":"done"}],"left":1}""")
    assertEquals(listOf("plan", "alerts", "app", "job", "card"), r.shown.map { it.id })
    assertEquals(5, r.done)
    assertTrue("every required step it knows is done, whatever the hint", r.complete)
  }
}
