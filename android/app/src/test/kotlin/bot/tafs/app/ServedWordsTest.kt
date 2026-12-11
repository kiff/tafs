package bot.tafs.app

import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.model.ServedWords
import java.io.File
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Whether Android shows a served words line, against the apps' shared vector (vectors/served-words.json), which tafs cloud's
 * reference (app/strings/served.py) and every other app's reader run too.
 */
class ServedWordsTest {
  private val vector: JsonObject = KiffClient.json.parseToJsonElement(File("../../vectors/served-words.json").readText()).jsonObject

  @Test fun everyCaseOfTheSharedVectorReadsAsTheReferenceDoes() {
    val cases = vector.getValue("cases").jsonArray.map { it.jsonObject }
    assertTrue("the vector has its cases", cases.size >= 40)
    val wrong = cases.filter { case ->
      val built = case["built"].takeUnless { it == null || it is JsonNull }?.let(ServedWords::line)
      val held = case["held"]?.jsonPrimitive?.boolean ?: false
      ServedWords.usable(built, ServedWords.line(case["served"]), held) != case.getValue("use").jsonPrimitive.boolean
    }.map { it.getValue("name").jsonPrimitive.content }
    assertEquals("cases read otherwise than the reference", emptyList<String>(), wrong)
  }

  @Test fun aCountWhoseFormIsNotTextIsNoLine() {
    val sent = KiffClient.json.parseToJsonElement("""{"one": "{count} request", "other": 2}""")
    assertEquals(null, ServedWords.line(sent))
    val built = ServedWords.Line.Count(mapOf("one" to "{count} request", "other" to "{count} requests"))
    assertFalse(ServedWords.usable(built, ServedWords.line(sent)))
  }

  @Test fun heldRulesHoldAFileAPrefixAndAKey() {
    val held = ServedWords.Held(files = setOf("approval"), prefixes = listOf("settings.devices."), keys = setOf("voice.no_microphone"))
    assertTrue(held.holds("approval.approve_once"))
    assertTrue(held.holds("settings.devices.remove"))
    assertTrue(held.holds("voice.no_microphone"))
    assertFalse(held.holds("approvals.list"))
    assertFalse(held.holds("settings.devices"))
    assertFalse(held.holds("voice.no_microphone_yet"))
  }
}
