package bot.tafs.watchlink

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The shared vector (`vectors/watch-amounts.json`), which the iPhone's and Apple Watch's `WatchAmount` runs too: Wear's lists
 * are the vector's, and every case comes out as the vector says.
 */
class AmountsVectorTest {
  private val vector: JsonObject = Json.parseToJsonElement(File("../../vectors/watch-amounts.json").readText()).jsonObject

  private fun list(key: String): List<String> = vector.getValue(key).jsonArray.map { it.jsonPrimitive.content }

  @Test fun theListsAreTheVectors() {
    assertEquals(list("codes"), Amounts.CODES)
    assertEquals(list("marks"), Amounts.MARKS)
    assertEquals(list("words"), Amounts.WORDS)
    assertEquals(list("words_after"), Amounts.WORDS_AFTER)
    assertEquals(list("joined_after"), Amounts.JOINED_AFTER)
    assertEquals(list("multipliers"), Amounts.MULTIPLIERS)
    for (left in vector.getValue("codes_left_out").jsonObject.keys) assertFalse(left, left in Amounts.CODES)
    assertEquals(vector.getValue("codes_left_out").jsonObject.keys, Amounts.CODES_LEFT_OUT.toSet())
    assertEquals(vector.getValue("codes_capitals_only").jsonObject.keys, Amounts.CODES_CAPITALS_ONLY.toSet())
  }

  @Test fun everyCaseComesOutAsTheVectorSays() {
    for (case in vector.getValue("cases").jsonArray) {
      val said = case.jsonObject.getValue("in").jsonPrimitive.content
      val kept = case.jsonObject.getValue("out").jsonPrimitive.content
      // The person's app language, for a currency written with one or two Latin letters; English when the case names none.
      val language = case.jsonObject["language"]?.jsonPrimitive?.content ?: "en"
      assertEquals("$said ($language)", kept, Amounts.strip(said, language))
    }
  }

  /**
   * The vector's `platform` part: Wear joins the lists with java.util.Currency's data (every country's code, symbol and name), and
   * a currency of one or two Latin letters counts only in a language spoken where it's used, right against its figure.
   */
  @Test fun everyPlatformCaseComesOutAsTheVectorSays() {
    val platform = vector.getValue("platform").jsonObject
    assertEquals(platform.getValue("marks").jsonArray.map { it.jsonPrimitive.content }, Amounts.PLATFORM_MARKS)
    for (case in platform.getValue("cases").jsonArray) {
      val said = case.jsonObject.getValue("in").jsonPrimitive.content
      val kept = case.jsonObject.getValue("out").jsonPrimitive.content
      val language = case.jsonObject["language"]?.jsonPrimitive?.content ?: "en"
      assertEquals("$said ($language)", kept, Amounts.strip(said, language))
    }
  }

  @Test fun hasAmountAsTheVectorSays() {
    val has = vector.getValue("has_amount").jsonObject
    for (yes in has.getValue("yes").jsonArray.map { it.jsonPrimitive.content }) assertTrue(yes, Amounts.hasAmount(yes, "en"))
    for (no in has.getValue("no").jsonArray.map { it.jsonPrimitive.content }) assertFalse(no, Amounts.hasAmount(no, "en"))
  }
}
