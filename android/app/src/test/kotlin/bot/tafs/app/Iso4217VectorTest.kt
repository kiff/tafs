package bot.tafs.app

import bot.tafs.app.kiff.Iso4217
import bot.tafs.app.kiff.KiffClient
import java.io.File
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * Android's ISO 4217 digits against the apps' shared table (vectors/currency-digits.json, which iOS, the Mac, Linux, Windows and
 * tafs cloud's tests read too), so a spend limit is drawn at the same digits on every app, and not at all where the table has none.
 */
class Iso4217VectorTest {
  private val vector: JsonObject =
    KiffClient.json.parseToJsonElement(File("../../vectors/currency-digits.json").readText()).jsonObject

  @Test fun everyCodeTheTableListsHasItsDigits() {
    val digits = vector["digits"]!!.jsonObject
    digits.forEach { (code, d) -> assertEquals(code, d.jsonPrimitive.int, Iso4217.minorDigits(code)) }
  }

  @Test fun aCodeWithNoMinorUnitDrawsNothing() {
    vector["no_digits"]!!.jsonArray.forEach { assertNull(it.jsonPrimitive.content, Iso4217.minorDigits(it.jsonPrimitive.content)) }
  }

  @Test fun eachCaseIsWhatTheTableSays() {
    vector["cases"]!!.jsonArray.forEach { c ->
      val case = c.jsonObject
      val code = case["code"]!!.jsonPrimitive.content
      val want = case["digits"]!!.let { if (it is JsonNull) null else it.jsonPrimitive.int }
      assertEquals("$code: ${case["why"]!!.jsonPrimitive.content}", want, Iso4217.minorDigits(code))
    }
  }

  @Test fun aCodeTheTableDoesntListDrawsNothing() {
    // Withdrawn codes the platform still knows, one that was never a currency, and lower case.
    for (code in listOf("HRK", "SLL", "CUC", "ZZZ", "eur", "")) assertNull(code, Iso4217.minorDigits(code))
  }
}
