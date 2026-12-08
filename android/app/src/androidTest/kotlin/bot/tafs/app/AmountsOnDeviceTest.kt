package bot.tafs.app

import androidx.test.platform.app.InstrumentationRegistry
import bot.tafs.app.model.Money
import bot.tafs.app.watch.WatchRelay
import bot.tafs.watchlink.Amounts
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Amounts on the phone's own regex engine (ICU), not the JVM's: the unit tests run `java.util.regex`, Robolectric too, and it
 * takes patterns Android's engine refuses. Once a `(?U)` flag compiled on the JVM and stopped the app on a phone where `Amounts`
 * was first touched. Here every pattern compiles on the device and every case of the shared vector
 * (`vectors/watch-amounts.json`) comes out as it says, so a pattern that compiles but reads differently on ICU fails too.
 */
class AmountsOnDeviceTest {
  private val vector: JsonObject by lazy {
    val assets = InstrumentationRegistry.getInstrumentation().context.assets
    Json.parseToJsonElement(assets.open("watch-amounts.json").bufferedReader().use { it.readText() }).jsonObject
  }

  @Test fun everyPatternCompilesOnThisEngine() {
    // The first touch builds every pattern Amounts keeps; the relay's own-amount pattern is built per call.
    assertEquals("Paid", Amounts.strip("Paid 50 €"))
    assertEquals("Paid today", Amounts.tidy("Paid\u00a0\u00a0today ,"))
    assertEquals("Refund to Ana", WatchRelay.withoutAmount("Refund 1.234,56 to Ana", Money.eur(1234.56)))
  }

  @Test fun everyCaseComesOutAsTheVectorSays() {
    for (case in vector.getValue("cases").jsonArray) {
      val said = case.jsonObject.getValue("in").jsonPrimitive.content
      val kept = case.jsonObject.getValue("out").jsonPrimitive.content
      assertEquals(said, kept, Amounts.strip(said, "US"))
    }
  }

  @Test fun hasAmountAsTheVectorSays() {
    val has = vector.getValue("has_amount").jsonObject
    for (yes in has.getValue("yes").jsonArray.map { it.jsonPrimitive.content }) assertTrue(yes, Amounts.hasAmount(yes, "US"))
    for (no in has.getValue("no").jsonArray.map { it.jsonPrimitive.content }) assertFalse(no, Amounts.hasAmount(no, "US"))
  }

  /**
   * The platform cases with the device's own currency data (ICU's, not the JVM's CLDR): a currency the shared lists don't
   * have is taken out, a short symbol only for its country, as the vector says.
   */
  @Test fun everyPlatformCaseComesOutAsTheVectorSaysWithTheDevicesData() {
    for (case in vector.getValue("platform").jsonObject.getValue("cases").jsonArray) {
      val said = case.jsonObject.getValue("in").jsonPrimitive.content
      val kept = case.jsonObject.getValue("out").jsonPrimitive.content
      val region = case.jsonObject["region"]?.jsonPrimitive?.content ?: "US"
      assertEquals("$said ($region)", kept, Amounts.strip(said, region))
    }
  }

  /** The call's own amount, however the title writes it, as the relay's unit test has it (WatchRelayTest). */
  @Test fun theCallsOwnAmountGoesOnThisEngine() {
    val amount = Money.eur(1234.56)
    for ((title, kept) in listOf(
      "Refund 1234.56 to Ana" to "Refund to Ana",
      "Refund 1 234,56 to Ana" to "Refund to Ana",
      "Refund 1\u00a0234,56 to Ana" to "Refund to Ana",
      "Refund 1,234.56 QQQ-ish to Ana" to "Refund QQQ-ish to Ana",
      "Refund 1234.567 to Ana" to "Refund 1234.567 to Ana",
      "Order 51234.56 refunded" to "Order 51234.56 refunded",
    )) {
      assertEquals(title, kept, WatchRelay.withoutAmount(title, amount))
    }
  }
}
